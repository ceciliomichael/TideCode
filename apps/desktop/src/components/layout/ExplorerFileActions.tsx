import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { WorkspaceFileIcon } from './WorkspaceFileIcon'
import { Button } from '../ui/components/button/Button'
import { Dialog } from '../ui/components/dialog/Dialog'
import { DropdownMenu, type MenuItem } from '../ui/components/dropdown-menu/DropdownMenu'
import { Input } from '../ui/components/input/Input'
import type { FileExplorerNode, FileExplorerRowProps } from '../ui/components/file-explorer/FileExplorer'
import type { ProjectBatchEntry, ProjectBatchOutcome, ProjectTransferSource, WorkspaceResult } from '../../shared/projectWorkspace'
import { beginExplorerMentionDrag, endExplorerMentionDrag, explorerDragType, readExplorerMentionDrag } from '../../shared/explorerDrag'
import styles from './ExplorerFileActions.module.css'

const renameFocusClass = 'tidecode-rename-focus'

interface FileTarget { relative: string; label: string }
interface BatchSource { entries: FileExplorerNode[]; move: boolean; ticket: Promise<WorkspaceResult<ProjectTransferSource>> }
const maxBatch = 128
function normalizeSelection(nodes: readonly FileExplorerNode[]) {
  const entries = [...new Map(nodes.filter(node=>node.id && !node.id.startsWith(':')).map(node=>[node.id,node])).values()]
  const parents=new Set(entries.filter(node=>node.children!==undefined).map(node=>node.id))
  return entries.filter(node=>{const parts=node.id.split('/'); for(let i=1;i<parts.length;i++) if(parents.has(parts.slice(0,i).join('/')))return false;return true})
}
function batchEntries(nodes: FileExplorerNode[]):ProjectBatchEntry[] { return nodes.map(node=>({path:node.id,folder:node.children!==undefined})) }
function batchLabel(nodes: FileExplorerNode[]) { return nodes.length===1 ? nodes[0].label : `${nodes.length} items` }


type FileMutation = ({ kind: 'rename'; anchor: HTMLElement; parent: HTMLElement; inset: number; blockInset: number; lineBox: number } | { kind: 'delete' }) & {
  node: FileExplorerNode
  ticket: Promise<WorkspaceResult<ProjectTransferSource>>
}

interface ContextMenu {
  node?: FileExplorerNode
  anchor: HTMLElement
  x: number
  y: number
}

interface ExplorerFileActionsProps {
  projectId?: string
  projectName?: string
  projectRoot?: string
  expandFolder: (id: string) => boolean
  onOpen: (id: string) => void
  onSelect: (id: string) => void
  onClearSelection: () => void
  selectedNodes: readonly FileExplorerNode[]
  selectionCleared: boolean
  onTreeKeyDown: (event: KeyboardEvent<HTMLElement>, id?: string) => void
  getRowClass: (id: string, isDropTarget: boolean) => string
  gitStatus: ReadonlyMap<string, 'modified' | 'untracked'>
  onMoved: (source: string, destination: string, folder?: boolean) => void
  onRemoved: (relative: string, folder?: boolean) => void
  onRestored: (relative: string) => void
  onCreated: (relative: string, folder: boolean) => void
  entryLoaded: (parent: string, name: string) => boolean
  onImported: (directory: string) => void
  hasDraft: (relative: string, descendants?: boolean) => boolean
  lockRename: (source: string, destination: string, descendants?: boolean) => (() => void) | undefined
  lockPaths: (paths: string[], descendants?: boolean) => (() => void) | undefined
  renamePending: boolean
  children: (props: (node: FileExplorerNode) => FileExplorerRowProps, draft?: { parent: string; row: FileExplorerNode; pendingRelative?: string }) => ReactNode
}

function existingFolder(relative: string) { return relative.slice(0, Math.max(0, relative.lastIndexOf('/'))) }

export function ExplorerFileActions({
  projectId, projectName, projectRoot, expandFolder, onOpen, onSelect, onClearSelection, selectedNodes, selectionCleared, onTreeKeyDown, getRowClass, onMoved, onRemoved, onRestored, onCreated, entryLoaded,
  hasDraft, lockRename, lockPaths, renamePending, onImported, gitStatus, children,
}: ExplorerFileActionsProps) {
  const bridge = window.tidecodeProjects
  const [clipboard, setClipboard] = useState<BatchSource>()
  const [menu, setMenu] = useState<ContextMenu>()
  const [dropTarget, setDropTarget] = useState<string>()
  const [pending, setPending] = useState<{ source: BatchSource; target: FileTarget }>()
  const [pendingDelete, setPendingDelete] = useState<BatchSource>()
  const [error, setError] = useState<string>()
  const [errorTitle, setErrorTitle] = useState('File transfer unavailable')
  const [creation, setCreation] = useState<{ parent: string; folder: boolean; anchor: HTMLElement; pendingRelative?: string }>()
  const creationInput = useRef<HTMLInputElement>(null)
  const cancelingCreation = useRef(false)
  const creationErrorId = useId()
  const [mutation, setMutation] = useState<Extract<FileMutation, { kind: 'rename' }>>()
  const [mutating, setMutating] = useState(false)
  const [mutationError, setMutationError] = useState<string>()
  const [name, setName] = useState('')
  const [renameName, setRenameName] = useState('')
  const [focusAfterRename, setFocusAfterRename] = useState<string>()
  const explorer = useRef<HTMLDivElement>(null)
  const renameInput = useRef<HTMLInputElement>(null)
  const restoreRenameFocus = useRef(false)
  const renameErrorId = useId()
  const latestHasDraft = useRef(hasDraft)
  const [createError, setCreateError] = useState<string>()
  const [creating, setCreating] = useState(false)
  const drag = useRef<BatchSource>(undefined)
  const nativeDrag = useRef<BatchSource>(undefined)
  const dragScroll = useRef({ frame: 0, speed: 0 })
  const busy = useRef(false)
  const capture = useRef(0)

  useEffect(() => {
    const scrolling = dragScroll.current
    return () => { cancelAnimationFrame(scrolling.frame); scrolling.frame = 0; scrolling.speed = 0 }
  }, [])

  useLayoutEffect(() => { latestHasDraft.current = hasDraft }, [hasDraft])

  useLayoutEffect(() => {
    if (mutation?.kind === 'rename') renameInput.current?.focus({ preventScroll: true })
  }, [mutation])

  // A live refresh can remove the host row while a rename is open or in flight.
  useLayoutEffect(() => {
    if (mutation?.kind !== 'rename' || mutation.anchor.isConnected || mutating) return
    const frame = requestAnimationFrame(() => {
      if (mutation.anchor.isConnected || busy.current) return
      setMutation(current => current === mutation ? undefined : current)
    })
    return () => cancelAnimationFrame(frame)
  }, [children, mutation, mutating])

  useLayoutEffect(() => {
    if (!focusAfterRename) return
    const target = explorer.current?.querySelector<HTMLElement>('.' + renameFocusClass)
    if (!target) return
    const frame = requestAnimationFrame(() => {
      if (target.isConnected && (document.activeElement === document.body || document.activeElement === renameInput.current)) {
        target.focus({ preventScroll: true })
      }
      setFocusAfterRename(current => current === focusAfterRename ? undefined : current)
    })
    return () => cancelAnimationFrame(frame)
  }, [children, focusAfterRename])

  function selectionFor(node?: FileExplorerNode) {
    return node && !selectedNodes.some(entry=>entry.id===node.id) ? [node] : [...selectedNodes]
  }
  function checkBatch(nodes: FileExplorerNode[]) {
    const entries=normalizeSelection(nodes)
    if (!entries.length) return undefined
    if (entries.length>maxBatch) {setErrorTitle('Too many items');setError(`Select up to ${maxBatch} independent items at a time.`);return undefined}
    if (entries.some(node=>hasDraft(node.id,node.children!==undefined))) {setErrorTitle('Save your edits first');setError('One or more selected items have unsaved edits. Save them before continuing.');return undefined}
    return entries
  }
  function remember(nodes: FileExplorerNode[], move: boolean) {
    if (!bridge || !projectId || busy.current || renamePending) return
    const entries=checkBatch(nodes)
    if (!entries) return
    const source:BatchSource={entries,move,ticket:bridge.captureEntries(projectId,batchEntries(entries),'clipboard').catch(()=>({ok:false,message:'The items could not be selected.'}))}
    setClipboard(source)
    const request = ++capture.current
    void source.ticket.then(result => {
      if (capture.current !== request) return
      if (!result.ok) { setClipboard(undefined); setErrorTitle('File selection unavailable'); setError(result.message) }
    })
  }
  function reportBatch(outcome:ProjectBatchOutcome,verb:string) {
    if (outcome.error) {setErrorTitle('File operation incomplete');setError(`${outcome.completed.length} item(s) ${verb}. ${outcome.error}`)}
  }
  async function transferBatch(source:BatchSource,target:FileTarget) {
    if(!bridge||!projectId||busy.current) return
    const paths=source.entries.flatMap(node=>[node.id,[target.relative,node.label].filter(Boolean).join('/')])
    if(source.entries.some(node=>hasDraft(node.id,node.children!==undefined)||hasDraft([target.relative,node.label].filter(Boolean).join('/'),node.children!==undefined))) {setErrorTitle('Save your edits first');setError('Resolve pending edits before transferring the selected items.');return}
    const unlock=lockPaths(paths,source.entries.some(node=>node.children!==undefined))
    if(!unlock){setErrorTitle('File transfer unavailable');setError('Wait for the current file operation to finish.');return}
    busy.current=true
    try {
      const ticket=await source.ticket
      if(!ticket.ok){setError(ticket.message);return}
      if(source.entries.some(node=>latestHasDraft.current(node.id,node.children!==undefined))){setError('Save the pending edits first.');return}
      const result=await bridge.transferEntries(projectId,ticket.value.token,target.relative,source.move)
      if(!result.ok){setErrorTitle('File transfer unavailable');setError(result.message);return}
      const completed=new Set(result.value.completed.map(item=>item.path))
      if(source.move){
        for(const item of result.value.completed) if(item.destination) onMoved(item.path,item.destination,item.folder)
        setClipboard(previous=>previous===source ? (source.entries.some(node=>!completed.has(node.id)) ? {...source,entries:source.entries.filter(node=>!completed.has(node.id))}:undefined):previous)
      }
      if(result.value.completed.length) onImported(target.relative)
      reportBatch(result.value,source.move?'moved':'copied')
    } catch {setErrorTitle('File transfer unavailable');setError('The selected items could not be transferred.')}
    finally {unlock();busy.current=false}
  }
  function beginDelete(nodes:FileExplorerNode[]) {
    if(!bridge||!projectId||busy.current||renamePending) return
    const entries=checkBatch(nodes)
    if(!entries) return
    if(entries.length===1 && entries[0].children===undefined){beginMutation(entries[0],'delete');return}
    setPendingDelete({entries,move:true,ticket:bridge.captureEntries(projectId,batchEntries(entries),'mutation').catch(()=>({ok:false,message:'The selection could not be captured.'}))})
  }
  async function deleteBatch(source:BatchSource) {
    if(!bridge||!projectId||busy.current) return
    if(source.entries.some(node=>hasDraft(node.id,node.children!==undefined))){setErrorTitle('Save your edits first');setError('Save pending edits before deleting these items.');return}
    const unlock=lockPaths(source.entries.map(node=>node.id),source.entries.some(node=>node.children!==undefined))
    if(!unlock){setErrorTitle('Delete unavailable');setError('Wait for the current file operation.');return}
    busy.current=true
    try{
      const ticket=await source.ticket
      if(!ticket.ok){setError(ticket.message);return}
      if(source.entries.some(node=>latestHasDraft.current(node.id,node.children!==undefined))){setError('Save pending edits first.');return}
      const result=await bridge.recycleEntries(projectId,ticket.value.token)
      if(!result.ok){setErrorTitle('Delete unavailable');setError(result.message);return}
      for(const item of result.value.completed) onRemoved(item.path,item.folder)
      setClipboard(previous=>previous&&result.value.completed.some(item=>previous.entries.some(node=>node.id===item.path||(item.folder&&node.id.startsWith(item.path+'/'))))?undefined:previous)
      reportBatch(result.value,'moved to the Recycle Bin')
      explorer.current?.focus({preventScroll:true})
    } catch {setErrorTitle('Delete unavailable');setError('The selected items could not be recycled.')}
    finally {unlock();busy.current=false}
  }

  async function paste(target: FileTarget) {
    if (!bridge || !projectId || busy.current || renamePending) return
    const source = clipboard
    let internal = false
    busy.current = true
    try {
      const ticket = source ? await source.ticket : undefined
      const result = await bridge.pasteClipboard(projectId, target.relative, ticket?.ok ? ticket.value.token : undefined)
      if (!result.ok) { setErrorTitle('Paste unavailable'); setError(result.message); return }
      internal = result.value.kind === 'internal'
      if (!internal) {
        setClipboard(current => current === source ? undefined : current)
        if (result.value.kind === 'imported' && result.value.count) onImported(target.relative)
      }
    } catch {
      setErrorTitle('Paste unavailable')
      setError('The clipboard items could not be pasted.')
    } finally { busy.current = false }
    if (!internal || !source) return
    if (source.entries.some(node => node.children !== undefined && (target.relative === node.id || target.relative.startsWith(node.id + '/')))) {
      setErrorTitle('File transfer unavailable'); setError('A folder cannot be transferred inside itself.'); return
    }
    if (source.move && source.entries.some(node => existingFolder(node.id) === target.relative)) {
      setErrorTitle('File transfer unavailable'); setError('One or more items are already in this folder.'); return
    }
    if (source.move) setPending({ source, target })
    else void transferBatch(source, target)
  }

  function targetFor(node: FileExplorerNode): FileTarget {
    if (node.children !== undefined) return { relative: node.id, label: node.label }
    const relative = existingFolder(node.id)
    return { relative, label: relative.split('/').at(-1) || projectName || 'project root' }
  }

  function closeMenu(restoreFocus: boolean) {
    setMenu(undefined)
    if (restoreFocus && menu) requestAnimationFrame(() => menu.anchor.isConnected && menu.anchor.focus())
  }

  function beginCreate(parent: string, folder: boolean, anchor: HTMLElement) {
    if (!bridge || !projectId || busy.current || renamePending || !expandFolder(parent)) return
    cancelingCreation.current = false
    setName('')
    setCreateError(undefined)
    setCreation({ parent, folder, anchor })
  }

  function beginMutation(node: FileExplorerNode, kind: FileMutation['kind'], anchor?: HTMLElement) {
    const folder = node.children !== undefined
    if (!bridge || !projectId || !node.id || (folder && kind === 'delete') ||
        hasDraft(node.id, folder) || busy.current || renamePending) return
    setMutationError(undefined)
    const captureSource = () => (folder ? bridge.captureFolder(projectId, node.id) : bridge.captureFile(projectId, node.id, 'mutation'))
      .catch(() => ({ ok: false as const, message: 'This file could not be selected again.' }))
    if (kind === 'delete') {
      const request = { kind, node, ticket: captureSource() }
      void submitMutation(request)
      return
    }
    const parent = anchor?.parentElement
    const label = anchor?.lastElementChild
    if (!anchor?.isConnected || !parent || !label) return
    const bounds = anchor.getBoundingClientRect()
    const text = label.getBoundingClientRect()
    const inset = getComputedStyle(anchor).direction === 'rtl' ? bounds.right - text.right : text.left - bounds.left
    setFocusAfterRename(undefined)
    setRenameName(node.label)
    setMutation({
      kind, node, ticket: captureSource(), anchor, parent, inset,
      blockInset: text.top - parent.getBoundingClientRect().top, lineBox: text.height,
    })
  }

  function cancelRename(restoreFocus: boolean) {
    if (mutation?.kind !== 'rename' || busy.current) return
    setMutation(undefined)
    if (restoreFocus && mutation.anchor.isConnected) mutation.anchor.focus({ preventScroll: true })
  }

  async function submitMutation(next: FileMutation | undefined = mutation) {
    const request = next
    if (!bridge || !projectId || !request || busy.current) return
    const immediate = request.kind === 'delete'
    const basename = renameName.trim()
    const folder = request.node.children !== undefined
    if (request.kind === 'rename') {
      if (!request.anchor.isConnected) return
      if (!basename) { setMutationError('Enter a file name.'); return }
      if (basename === request.node.label) { cancelRename(true); return }
    }
    const destination = [existingFolder(request.node.id), basename].filter(Boolean).join('/')
    const reportError = (message: string) => {
      if (!immediate && explorer.current?.isConnected) setMutationError(message)
    }
    if (hasDraft(request.node.id, folder) || (request.kind === 'rename' && hasDraft(destination, folder))) {
      reportError('Resolve the file edits before changing this file.')
      return
    }
    const lockNeeded = request.kind === 'rename' || immediate
    const unlock = lockNeeded ? lockRename(request.node.id, request.kind === 'rename' ? destination : request.node.id, folder) : undefined
    if (lockNeeded && !unlock) {
      reportError('Another file change is still finishing in this project.')
      return
    }
    busy.current = true
    setMutating(true)
    setMutationError(undefined)
    try {
      const ticket = await request.ticket
      if (!ticket.ok) { reportError(ticket.message); return }
      if (request.kind === 'rename') {
        if (latestHasDraft.current(request.node.id, folder) || latestHasDraft.current(destination, folder)) {
          reportError('Resolve the file edits before changing this file.')
          return
        }
        const result = await (folder ? bridge.renameFolder(projectId, ticket.value.token, basename)
          : bridge.renameFile(projectId, ticket.value.token, basename))
        if (!result.ok) { reportError(result.message); return }
        if (result.value !== request.node.id) {
          if (document.activeElement === renameInput.current ||
            (restoreRenameFocus.current && !request.anchor.isConnected && document.activeElement === document.body)) {
            setFocusAfterRename(result.value)
          }
          onMoved(request.node.id, result.value, folder)
        }
      } else {
        if (latestHasDraft.current(request.node.id)) {
          reportError('Resolve the file edits before changing this file.')
          return
        }
        const result = await bridge.recycleFile(projectId, ticket.value.token, request.node.label)
        if (!result.ok) { reportError(result.message); return }
        const focus = document.activeElement
        if (focus === document.body || (focus && explorer.current?.contains(focus))) {
          explorer.current?.focus({ preventScroll: true })
        }
        onRemoved(request.node.id)
      }
      setClipboard(previous => previous && previous.entries.some(node=>node.id===request.node.id || (folder && node.id.startsWith(request.node.id+'/'))) ? undefined : previous)
      setMutation(undefined)
    } catch {
      reportError('The file operation could not be completed.')
    } finally {
      unlock?.()
      busy.current = false
      setMutating(false)
    }
  }

  async function copyPath(node: FileExplorerNode, relative: boolean) {
    if (!bridge || !projectId) return
    setErrorTitle('Could not copy path')
    try {
      const result = await bridge.copyPath(projectId, node.id, relative)
      if (!result.ok) setError(result.message)
    } catch { setError('The path could not be copied.') }
  }

  async function submitCreation() {
    if (!bridge || !projectId || !creation || busy.current || cancelingCreation.current || !name.trim()) return
    busy.current = true
    const basename = name.trim()
    const pendingRelative = entryLoaded(creation.parent, basename) ? undefined : [creation.parent, basename].filter(Boolean).join('/')
    setCreation({ ...creation, pendingRelative })
    setCreating(true)
    setCreateError(undefined)
    try {
      const result = await bridge.createEntry(projectId, creation.parent, basename, creation.folder)
      if (!result.ok) {
        setCreateError(result.message)
        return
      }
      onCreated(result.value, creation.folder)
      setCreation(undefined)
    } catch {
      setCreateError('The item could not be created. Try again.')
    } finally {
      busy.current = false
      setCreating(false)
    }
  }

  function cancelCreation(restoreFocus: boolean) {
    if (!creation || busy.current) return
    cancelingCreation.current = true
    setCreation(undefined)
    if (restoreFocus && creation.anchor.isConnected) creation.anchor.focus({ preventScroll: true })
  }

  function undoDelete(event: KeyboardEvent<HTMLElement>) {
    if (event.defaultPrevented || event.repeat || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
        event.key.toLowerCase() !== 'z' || !bridge || !projectId || busy.current || menu || mutation || pending || pendingDelete || creation || error) return false
    event.preventDefault()
    busy.current = true
    void (async()=>{
      const paths=await bridge.listUndoEntries(projectId)
      if(!paths.ok||!paths.value.length)return
      if(paths.value.some(relative=>latestHasDraft.current(relative))){setErrorTitle('Undo unavailable');setError('Save the affected editor drafts before restoring files.');return}
      const unlock=lockPaths(paths.value)
      if(!unlock)return
      try{const result=await bridge.undoRecycleEntries(projectId,paths.value)
        if(result.ok){for(const item of result.value.completed)onRestored(item.path);if(paths.value.length>1||result.value.completed.length)reportBatch(result.value,'restored')}
      }finally{unlock()}
    })().catch(()=>undefined).finally(()=>{busy.current=false})
    return true
  }

  function keyboard(event: KeyboardEvent<HTMLElement>, node?: FileExplorerNode) {
    if (undoDelete(event) || event.defaultPrevented) return
    if (busy.current || mutation || creation || menu || pending || pendingDelete || error) return
    if (event.key === 'Escape' && clipboard?.move) {capture.current++;setClipboard(undefined);return}
    if (node && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault()
      if(!selectedNodes.some(entry=>entry.id===node.id)) onSelect(node.id)
      const anchor=event.currentTarget,position=anchor.getBoundingClientRect()
      setMenu({node,anchor,x:position.left+12,y:position.bottom});return
    }
    const ctrl=event.ctrlKey||event.metaKey
    const items=selectionCleared ? [] : selectedNodes.length>1 ? [...selectedNodes] : node ? [node] : [...selectedNodes]
    if (event.key==='F2' && !ctrl && !event.shiftKey && !event.altKey && !event.repeat) {
      event.preventDefault()
      if(node && items.length===1 && items[0].id===node.id && node.id && !hasDraft(node.id,node.children!==undefined) && !renamePending) {onSelect(node.id);beginMutation(node,'rename',event.currentTarget)}
      return
    }
    if(event.key==='Delete' && !ctrl && !event.shiftKey && !event.altKey && !event.repeat){event.preventDefault();beginDelete(items);return}
    if(event.key==='Enter' && !ctrl && !event.shiftKey && !event.altKey && items.length>1){
      event.preventDefault();const files=items.filter(entry=>entry.id&&entry.children===undefined&&!entry.id.startsWith(':'))
      if(files.length>maxBatch){setErrorTitle('Too many files');setError(`Open up to ${maxBatch} selected files at a time.`);return}
      for(const file of files)onOpen(file.id);return
    }
    if (!ctrl || event.shiftKey || event.altKey) return
    const key=event.key.toLowerCase()
    if(key==='c'||key==='x'){event.preventDefault();remember(items,key==='x')}
    else if(key==='v'){event.preventDefault();void paste(node?targetFor(node):{relative:'',label:projectName||'project root'})}
  }

  function dropDestination(event: DragEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element) || event.target.closest('[data-inline-create], [data-inline-rename]')) return
    const row = event.target.closest<HTMLButtonElement>('[data-explorer-entry]')
    if (!row) return event.target.closest('button') ? undefined : { relative: '', label: projectName || 'project root' }
    const entry = row.dataset.explorerEntry!
    const folder = row.dataset.explorerFolder !== undefined
    const relative = folder ? entry : existingFolder(entry)
    return { relative, label: relative.split('/').at(-1) || projectName || 'project root' }
  }

  function stopDragScroll() {
    cancelAnimationFrame(dragScroll.current.frame)
    dragScroll.current.frame = 0
    dragScroll.current.speed = 0
  }

  function scrollWhileDragging(event: DragEvent<HTMLDivElement>) {
    const list = event.currentTarget.querySelector<HTMLElement>('[aria-label="Project files"] > [data-empty]')
    if (!list || !projectId) return
    const bounds = list.getBoundingClientRect()
    const edge = 32
    const above = Math.max(0, edge - (event.clientY - bounds.top))
    const below = Math.max(0, edge - (bounds.bottom - event.clientY))
    const scrolling = dragScroll.current
    scrolling.speed = event.clientY < bounds.top || event.clientY >= bounds.bottom
      ? 0 : Math.max(-12, Math.min(12, (below - above) / 3))
    if (!scrolling.speed) { stopDragScroll(); return }
    if (scrolling.frame) return
    const frame = () => {
      const before = list.scrollTop
      list.scrollTop += scrolling.speed
      scrolling.frame = list.isConnected && list.scrollTop !== before ? requestAnimationFrame(frame) : 0
    }
    scrolling.frame = requestAnimationFrame(frame)
  }

  function routeDrop(event: DragEvent<HTMLDivElement>, dropping: boolean) {
    const transfer = event.dataTransfer
    const nativeFiles = transfer.types.includes('Files')
    const tagged = transfer.types.includes(explorerDragType)
    if (!nativeFiles && !tagged) return
    event.preventDefault()
    const files = dropping && nativeFiles ? Array.from(transfer.files) : []
    const matched = readExplorerMentionDrag(transfer, projectId, dropping ? 'drop' : 'over',
      files.length ? bridge?.getDroppedPaths(files) ?? [] : [])
    const source = matched ? drag.current : undefined
    const external = !source && !tagged && !drag.current && nativeFiles
    const target = dropDestination(event)
    const valid = Boolean(bridge && projectId && !busy.current && !renamePending && target &&
      (external || (source && source.entries.every(node => existingFolder(node.id) !== target.relative &&
        !(node.children !== undefined && (target.relative === node.id || target.relative.startsWith(node.id + '/')))))))
    if (!dropping) {
      scrollWhileDragging(event)
      // The Windows native drag offers Copy/Link; an internal drop performs
      // a separate guarded move without asking the operating system to move.
      transfer.dropEffect = valid ? (nativeFiles ? 'copy' : 'move') : 'none'
      setDropTarget(valid ? target?.relative : undefined)
      return
    }
    stopDragScroll()
    setDropTarget(undefined)
    drag.current = undefined
    endExplorerMentionDrag()
    if (!valid || !target) return
    if (source) void transferBatch(source, target)
    else void importDrop(target.relative, files)
  }

  async function importDrop(directory: string, files: File[]) {
    if (!bridge || !projectId || !files.length) return
    busy.current = true
    try {
      const result = await bridge.importDroppedEntries(projectId, directory, files)
      if (!result.ok) { setErrorTitle('File transfer unavailable'); setError(result.message) }
    } catch {
      setErrorTitle('File transfer unavailable')
      setError('The dropped items could not be imported.')
    } finally {
      onImported(directory)
      busy.current = false
    }
  }

  function getRowProps(node: FileExplorerNode): FileExplorerRowProps & {
    'data-explorer-entry': string; 'data-explorer-folder': '' | undefined; 'data-explorer-git': 'modified' | 'untracked' | undefined
  } {
    const folder = node.children !== undefined
    const landing = dropTarget !== undefined &&
      (!dropTarget || node.id === dropTarget || node.id.startsWith(dropTarget + '/'))
    const cut = clipboard?.move && clipboard.entries.some(entry=>node.id===entry.id || (entry.children!==undefined&&node.id.startsWith(entry.id+'/')))
    const renaming = mutation?.kind === 'rename' && mutation.node.id === node.id
    return {
      'data-explorer-entry': node.id,
      'data-explorer-folder': folder ? '' : undefined,
      'data-explorer-git': gitStatus.get(node.id),
      className: [getRowClass(node.id, landing || renaming), landing ? styles.dropTarget : '',
        cut ? styles.cutRow : '', renaming ? styles.renameRow : '',
        focusAfterRename === node.id ? renameFocusClass : ''].filter(Boolean).join(' '),
      draggable: !renaming && Boolean(node.id && !node.id.startsWith(':') && bridge && projectId && !hasDraft(node.id, folder)),
      onContextMenu: event => {
        event.preventDefault()
        event.stopPropagation()
        if(!selectedNodes.some(entry=>entry.id===node.id)) onSelect(node.id)
        setMenu({ node, anchor: event.currentTarget, x: event.clientX, y: event.clientY })
      },
      onKeyDown: event => {
        keyboard(event, node)
        if (!event.defaultPrevented) onTreeKeyDown(event, node.id)
      },
      onDragStart: event => {
        if (!bridge || !projectId || busy.current || renamePending || nativeDrag.current) { event.preventDefault(); return }
        const entries = checkBatch(selectionFor(node))
        if (!entries) { event.preventDefault(); return }
        const source: BatchSource = { entries, move: true,
          ticket: bridge.captureEntries(projectId, batchEntries(entries), 'drag')
            .catch(() => ({ ok: false, message: 'The items could not be selected.' })) }
        drag.current = source
        event.dataTransfer.effectAllowed = 'copyMove'
        const separator = projectRoot?.startsWith('/') ? '/' : '\\'
        const absolute = projectRoot ? entries.map(entry => projectRoot + (projectRoot.endsWith(separator) ? '' : separator) +
          entry.id.split('/').join(separator)) : []
        beginExplorerMentionDrag(projectId, entries.map(entry => ({ path: entry.id, kind: entry.children === undefined ? 'file' : 'directory' })),
          event.dataTransfer, bridge.nativeFileDragSupported ? absolute : [])
        // Test/DOM-only drag events retain the same guarded HTML drag path.
        // Actual desktop gestures start the OS drag instead of a second HTML drag.
        if (!event.nativeEvent.isTrusted || !bridge.nativeFileDragSupported || !absolute.length) return
        event.preventDefault()
        event.stopPropagation()
        nativeDrag.current = source
        void source.ticket.then(async ticket => {
          if (!ticket.ok) throw new Error(ticket.message)
          const result = await bridge.startNativeDrag(projectId, ticket.value.token)
          if (!result.ok) throw new Error(result.message)
        }).catch(error => {
          setErrorTitle('File transfer unavailable')
          setError(error instanceof Error ? error.message : 'The items could not be dragged.')
        }).finally(() => {
          // Windows posts the drop to the renderer while its native drag loop
          // unwinds. Keep the ticket briefly until the queued drop can run.
          window.setTimeout(() => {
            if (nativeDrag.current !== source) return
            nativeDrag.current = undefined
            if (drag.current === source) { drag.current = undefined; endExplorerMentionDrag() }
            stopDragScroll()
            setDropTarget(undefined)
          }, 100)
        })
      },
      onDragEnd: () => {
        if (nativeDrag.current) return
        stopDragScroll(); drag.current = undefined; endExplorerMentionDrag(); setDropTarget(undefined)
      },
    }
  }

  function menuItems(): MenuItem[] {
    if (!menu) return []
    const { node } = menu
    function item(id: string, label: string, run: () => void, disabled?: boolean, restoreFocus = true): MenuItem {
      return { id, label, disabled, onSelect: () => { closeMenu(restoreFocus); run() } }
    }
    const items=selectionFor(node).filter(entry=>entry.id)
    const selected=normalizeSelection(items)
    if(node && items.length>1) return [
      item('open','Open',()=>{for(const entry of items.filter(entry=>entry.children===undefined).slice(0,maxBatch))onOpen(entry.id)},!items.some(entry=>entry.children===undefined)||items.length>maxBatch),
      item('cut','Cut',()=>remember(items,true),selected.some(entry=>hasDraft(entry.id,entry.children!==undefined))),
      item('copy','Copy',()=>remember(items,false),selected.some(entry=>hasDraft(entry.id,entry.children!==undefined))),
      item('paste','Paste',()=>paste(targetFor(node)),!projectId),
      {...item('delete','Delete',()=>beginDelete(items),selected.some(entry=>hasDraft(entry.id,entry.children!==undefined))||renamePending,false),danger:true,separatorBefore:true},
    ]
    const paths = node ? [
      { ...item('copy-path', 'Copy Path', () => { void copyPath(node, false) }), separatorBefore: true },
      item('copy-relative-path', 'Copy Relative Path', () => { void copyPath(node, true) }),
    ] : []
    if (!node || node.children !== undefined) {
      const target = node ? targetFor(node) : { relative: '', label: projectName || 'project root' }
      return [
        item('new-file', 'New File', () => beginCreate(target.relative, false, menu.anchor), !projectId, false),
        item('new-folder', 'New Folder', () => beginCreate(target.relative, true, menu.anchor), !projectId, false),
        { ...item('paste', 'Paste', () => paste(target), !projectId), separatorBefore: true },
        ...(node?.id ? [
          item('rename', 'Rename', () => beginMutation(node, 'rename', menu.anchor), hasDraft(node.id, true) || renamePending, false),
          item('cut', 'Cut', () => remember([node], true), hasDraft(node.id, true)),
          item('copy', 'Copy', () => remember([node], false), hasDraft(node.id, true)),
          {...item('delete','Delete',()=>beginDelete([node]),hasDraft(node.id,true)||renamePending,false),danger:true},
        ] : []),
        ...paths,
      ]
    }
    return [
      item('open', 'Open', () => onOpen(node.id)),
      { ...item('delete', 'Delete', () => beginMutation(node, 'delete'), hasDraft(node.id) || renamePending, false), danger: true, separatorBefore: true },
      item('rename', 'Rename', () => beginMutation(node, 'rename', menu.anchor), hasDraft(node.id) || renamePending, false),
      item('cut', 'Cut', () => remember([node], true), hasDraft(node.id)),
      item('copy', 'Copy', () => remember([node], false)),
      item('paste', 'Paste', () => paste(targetFor(node)), !projectId),
      ...paths,
    ]
  }

  function renderCreation(depth: number, folder: boolean) {
    const creationIndent = 8 + 12 * depth
    return <div data-inline-create className={styles.creationRow}>
        <form className={styles.inlineRename} aria-busy={creating}
          style={{ '--rename-inset': creationIndent + 18 + 'px', '--creation-indent': creationIndent + 'px' } as CSSProperties}
          onSubmit={event => { event.preventDefault(); void submitCreation() }}>
          <span aria-hidden="true" className={styles.creationIcon}>
            {folder ? <ChevronDown size={14} strokeWidth={1.333333} className={styles.creationChevron} /> : <WorkspaceFileIcon filename={name} />}
          </span>
          <Input ref={creationInput} autoFocus size="sm" aria-label={folder ? 'Folder name' : 'File name'}
            className={styles.renameInput} readOnly={creating} spellCheck={false} autoComplete="off"
            placeholder={folder ? 'folder-name' : 'file-name'} value={name}
            aria-invalid={Boolean(createError)} aria-describedby={createError ? creationErrorId : undefined}
            onValueChange={value => { setName(value); setCreateError(undefined) }}
            onBlur={() => {
              if (cancelingCreation.current || busy.current) return
              if (!name.trim()) cancelCreation(false)
              else if (!createError) void submitCreation()
            }}
            onKeyDown={event => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.stopPropagation()
              cancelCreation(true)
            }} />
          {createError && <p id={creationErrorId} role="alert" className={styles.renameError}>{createError}</p>}
        </form>
      </div>
  }

  const inlineCreation = creation && {
    parent: creation.parent,
    pendingRelative: creating ? creation.pendingRelative : undefined,
    row: { id: ':inline-create:', label: '', renderInline: (depth: number) => renderCreation(depth, creation.folder) },
  }

  return <>
    <div ref={explorer} className={styles.explorer} aria-label="Explorer background" role="region" tabIndex={projectId ? 0 : undefined}
      data-root-drop-target={dropTarget === '' || undefined}
      data-explorer-menu-open={Boolean(menu?.node)}
      onMouseDown={event => {
        if (!projectId || event.button !== 0 || !(event.target instanceof Element) || !event.currentTarget.contains(event.target) ||
            event.target.closest('button, input, textarea, [contenteditable], [data-inline-create], [data-inline-rename], [role="scrollbar"], [data-ss-scrollbar-layer]')) return
        // The empty scroll surface is part of Explorer, not page text.
        event.preventDefault()
        const pageSelection = window.getSelection()
        if (pageSelection && !pageSelection.isCollapsed) pageSelection.removeAllRanges()
        event.currentTarget.focus({ preventScroll: true })
        if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onClearSelection()
      }}
      onKeyDownCapture={event => {
        if (!projectId || event.defaultPrevented || event.shiftKey || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'a') return
        if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target) ||
            event.target.closest('input, textarea, [contenteditable], [data-inline-create], [data-inline-rename]')) return
        const pageSelection = window.getSelection()
        if (pageSelection && !pageSelection.isCollapsed) pageSelection.removeAllRanges()
        const row = event.target.closest<HTMLElement>('[data-explorer-entry]')
        onTreeKeyDown(event, row?.dataset.explorerEntry)
      }}
      onContextMenu={event => {
        if (!projectId || (event.target instanceof Element && event.target.closest('button'))) return
        event.preventDefault()
        setMenu({ anchor: event.currentTarget, x: event.clientX, y: event.clientY })
      }} onKeyDown={event => {
        if (!projectId || event.target !== event.currentTarget) return
        keyboard(event)
        if (event.defaultPrevented) return
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
          event.preventDefault()
          const area = event.currentTarget.getBoundingClientRect()
          setMenu({ anchor: event.currentTarget, x: area.left + 12, y: area.top + 44 })
        }
        if (!event.defaultPrevented) onTreeKeyDown(event)
      }} onDragOver={event => routeDrop(event, false)}
      onDragLeave={event => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        const bounds = event.currentTarget.getBoundingClientRect()
        if (!event.relatedTarget && event.clientX >= bounds.left && event.clientX < bounds.right &&
            event.clientY >= bounds.top && event.clientY < bounds.bottom) return
        stopDragScroll()
        setDropTarget(undefined)
      }}
      onDrop={event => routeDrop(event, true)}>
      {children(getRowProps, inlineCreation)}
    </div>
    {menu && <DropdownMenu open label="Explorer actions" items={menuItems()}
      className={styles.menuAnchor} style={{ position: 'fixed', left: menu.x, top: Math.max(0, menu.y - 7) }}
      triggerProps={{ tabIndex: -1, 'aria-hidden': true, className: styles.menuTrigger }}
      onKeyDownCapture={event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        closeMenu(true)
      }} onOpenChange={open => { if (!open) closeMenu(false) }} />}
    {mutation?.kind === 'rename' && createPortal(
      <form className={styles.inlineRename} data-inline-rename aria-busy={mutating}
        style={{ '--rename-inset': mutation.inset + 'px', '--rename-top': mutation.blockInset + 'px',
          '--rename-line-box': mutation.lineBox + 'px' } as CSSProperties}
        onSubmit={event => { event.preventDefault(); void submitMutation() }}>
        <Input ref={renameInput} size="sm" aria-label={mutation.node.children ? 'Folder name' : 'File name'} value={renameName} readOnly={mutating}
          className={styles.renameInput} spellCheck={false} autoComplete="off"
          aria-invalid={Boolean(mutationError)} aria-describedby={mutationError ? renameErrorId : undefined}
          onValueChange={value => { setRenameName(value); setMutationError(undefined) }}
          onFocus={event => {
            restoreRenameFocus.current = true
            const extension = mutation.node.children ? -1 : mutation.node.label.lastIndexOf('.')
            const field = event.currentTarget
            // Keep the leading edge visible when the selected stem is wider than the row.
            field.setSelectionRange(0, extension > 0 ? extension : mutation.node.label.length, 'backward')
            field.scrollLeft = 0
          }}
          onBlur={event => {
            if (event.relatedTarget) restoreRenameFocus.current = false
            else queueMicrotask(() => {
              if (mutation.anchor.isConnected && document.activeElement !== renameInput.current) restoreRenameFocus.current = false
            })
            cancelRename(false)
          }}
          onKeyDown={event => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
            event.preventDefault()
            event.stopPropagation()
            cancelRename(true)
          }} />
        {mutationError && <p id={renameErrorId} role="alert" className={styles.renameError}>{mutationError}</p>}
      </form>, mutation.parent,
    )}
    {pending && <Dialog open title={pending.source.entries.length===1 ? (pending.source.entries[0].children!==undefined ? 'Move folder?' : 'Move file?') : 'Move selected items?'} role="alertdialog" size="sm" hideClose
      description={`Move ${batchLabel(pending.source.entries)} to ${pending.target.label}? Existing files will not be replaced.`}
      onOpenChange={open => { if (!open) setPending(undefined) }}
      actions={<><Button autoFocus onClick={() => setPending(undefined)}>Cancel</Button>
        <Button variant="primary" onClick={() => { setPending(undefined); void transferBatch(pending.source, pending.target) }}>Move</Button></>} />}
    {pendingDelete && <Dialog open title={pendingDelete.entries.length===1?'Delete folder?':'Delete selected items?'} role="alertdialog" size="sm" hideClose
      description={`Move ${batchLabel(pendingDelete.entries)} to the Windows Recycle Bin? Selected folders include their contents. Recent small files can be undone in TideCode; use the Recycle Bin for folders and larger selections.`}
      onOpenChange={open=>{if(!open)setPendingDelete(undefined)}} actions={<><Button autoFocus onClick={()=>setPendingDelete(undefined)}>Cancel</Button><Button variant="destructive" onClick={()=>{setPendingDelete(undefined);void deleteBatch(pendingDelete)}}>Delete</Button></>} />}
    {error && <Dialog open title={errorTitle} role="alertdialog" size="sm" hideClose description={error}
      onOpenChange={open => { if (!open) setError(undefined) }}
      actions={<Button autoFocus onClick={() => setError(undefined)}>OK</Button>} />}
  </>
}
