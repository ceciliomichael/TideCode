import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import path from 'node:path'
import type { WorkspaceProject } from '../../src/shared/projectWorkspace'
import { canonicalProjectRoot, WorkspaceAccessError } from './projectFilesystem'
import { isMissing, readProfileFile, writeProfileFile } from './profileStorage'

interface StoredProject {
  id: string
  root: string
}

const catalogName = 'projects.json'
const maxCatalogBytes = 1024 * 1024
const maxProjects = 512
const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

export function publicProject(project: StoredProject): WorkspaceProject {
  return {
    id: project.id,
    name: path.basename(project.root) || project.root,
    locationHint: path.dirname(project.root),
    rootPath: project.root,
  }
}

function invalidCatalog() {
  return new WorkspaceAccessError('The saved projects file could not be read. It has not been changed.')
}

function parseCatalog(text: string): StoredProject[] {
  const parsed = JSON.parse(text) as { version?: unknown; projects?: unknown }
  if (parsed?.version !== 1 || !Array.isArray(parsed.projects) || parsed.projects.length > maxProjects) throw invalidCatalog()
  const ids = new Set<string>()
  const roots = new Set<string>()
  for (const entry of parsed.projects) {
    if (!entry || typeof entry.id !== 'string' || !idPattern.test(entry.id) || ids.has(entry.id) ||
        typeof entry.root !== 'string' || entry.root.length > 4096 || entry.root.includes('\0') ||
        !path.isAbsolute(entry.root) || path.normalize(entry.root) !== entry.root || roots.has(entry.root)) throw invalidCatalog()
    ids.add(entry.id)
    roots.add(entry.root)
  }
  return parsed.projects as StoredProject[]
}

async function readCatalog(home: string) {
  try {
    const contents = await readProfileFile(home, catalogName, maxCatalogBytes)
    return contents === null ? [] : parseCatalog(contents)
  } catch {
    throw invalidCatalog()
  }
}

async function writeCatalog(home: string, projects: StoredProject[]) {
  const contents = JSON.stringify({ version: 1, projects }, null, 2) + '\n'
  if (Buffer.byteLength(contents) > maxCatalogBytes) throw new WorkspaceAccessError('The saved project list has reached its size limit.')
  try {
    await writeProfileFile(home, catalogName, maxCatalogBytes, contents)
  } catch {
    throw invalidCatalog()
  }
}

async function existingRoot(projects: StoredProject[], root: string) {
  const exact = projects.find(project => project.root === root)
  if (exact || process.platform !== 'win32') return exact
  // Don't conflate different folders on Windows case-sensitive volumes.
  for (const candidate of projects) {
    if (candidate.root.toLowerCase() !== root.toLowerCase()) continue
    try {
      const [existing, selected] = await Promise.all([lstat(candidate.root), lstat(root)])
      if (existing.ino && existing.ino === selected.ino && existing.dev === selected.dev) return candidate
    } catch (error) {
      if (!isMissing(error)) throw error
    }
  }
  return undefined
}

export function createProjectStore(home: string) {
  let catalog: StoredProject[] | undefined
  let loading: Promise<StoredProject[]> | undefined
  let pendingSave = Promise.resolve()

  function list() {
    if (catalog) return Promise.resolve(catalog)
    loading ??= readCatalog(home).then(projects => {
      catalog = projects
      return projects
    }).finally(() => { loading = undefined })
    return loading
  }

  function save(root: string) {
    const task = pendingSave.then(async () => {
      if (root !== await canonicalProjectRoot(root)) throw new WorkspaceAccessError('The selected folder changed. Choose it again.')
      const projects = await list()
      const existing = await existingRoot(projects, root)
      if (existing) return existing
      if (projects.length >= maxProjects) throw new WorkspaceAccessError('The project list has reached its limit.')
      const next = { id: randomUUID(), root }
      const updated = [...projects, next]
      await writeCatalog(home, updated)
      catalog = updated
      return next
    })
    pendingSave = task.then(() => undefined, () => undefined)
    return task
  }

  return {
    list,
    save,
    async findByRoot(root: string) { return existingRoot(await list(), root) },
    async rootFor(projectId: unknown) {
      if (typeof projectId !== 'string' || !idPattern.test(projectId)) throw new WorkspaceAccessError('Choose a saved project first.')
      const project = (await list()).find(item => item.id === projectId)
      if (!project) throw new WorkspaceAccessError('Choose a saved project first.')
      return project.root
    },
  }
}
