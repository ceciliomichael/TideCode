const electron = require('electron')
const { app, BrowserWindow, dialog, ipcMain } = typeof electron === 'string' ? {} : electron
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

delete process.env.VITE_DEV_SERVER_URL
const tempRoot = realpathSync(tmpdir())
const stage = process.env.TIDECODE_RESTART_STAGE
const primary = 'Fixture Project'
const secondary = 'Other Project'
const primaryText = 'Persisted project fixture'
const secondaryText = 'Same filename, different project'
const ignoredText = 'Inactive file should not load'
const readme = 'README.txt'
const note = 'notes.txt'
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

function validateFixture(location) {
  assert.ok(location && path.isAbsolute(location))
  const candidate = realpathSync(location)
  assert.equal(path.dirname(candidate), tempRoot)
  assert.match(path.basename(candidate), /^tidecode-restart-/)
  return candidate
}

function statePath(location) {
  return path.join(location, 'home/.tidecode/workspace-state.json')
}

function launch(location, stageName, metadata) {
  return new Promise((resolve, reject) => {
    const child = spawn(electron, [__filename], {
      env: {
        ...process.env, TIDECODE_RESTART_STAGE: stageName,
        TIDECODE_RESTART_FIXTURE: location,
        TIDECODE_RESTART_PROJECT_IDS: JSON.stringify(metadata?.projects.map(item => item.id) ?? []),
      },
      windowsHide: true,
      stdio: 'inherit',
    })
    const timeout = setTimeout(() => {
      child.kill()
      reject(new Error('Restart ' + stageName + ' Electron did not exit within 35 seconds'))
    }, 35_000)
    child.once('error', error => { clearTimeout(timeout); reject(error) })
    child.once('exit', code => {
      clearTimeout(timeout)
      if (code === 0) resolve()
      else reject(new Error('Restart ' + stageName + ' Electron exited ' + code))
    })
  })
}

async function waitFor(check, message) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return
    await wait(50)
  }
  throw new Error(message)
}

async function runStage(location) {
  const home = path.join(location, 'home')
  const profile = path.join(location, 'profile-' + stage)
  const filename = statePath(location)
  const roots = [primary, secondary].map(name => path.join(location, name))
  const picks = [...roots]
  app.setPath('home', home)
  app.setPath('userData', profile)
  dialog.showOpenDialog = async (owner, options) => {
    assert.equal(stage, 'write', 'Reloaded projects do not require another picker')
    assert.ok(owner instanceof BrowserWindow)
    assert.deepEqual(options.properties, ['openDirectory'])
    const root = picks.shift()
    assert.ok(root)
    return { canceled: false, filePaths: [root] }
  }

  await app.whenReady()
  const docReads = []
  const directoryReads = []
  let releaseSlow
  const slowGate = new Promise(resolve => { releaseSlow = resolve })
  let releaseGit
  const gitGate = new Promise(resolve => { releaseGit = resolve })
  let gitReads = 0
  let releaseRoot
  const rootGate = new Promise(resolve => { releaseRoot = resolve })
  let releaseWorkspace
  let workspaceReleasedAt
  const workspaceGate = new Promise(resolve => { releaseWorkspace = resolve })
  const stateSaves = []
  const originalHandle = ipcMain.handle
  ipcMain.handle = function (channel, handler) {
    return originalHandle.call(this, channel, (event, ...args) => {
      if (channel === 'tidecode:projects:read-workspace-state' && stage === 'visible') {
        return workspaceGate.then(() => handler(event, ...args))
      }
      if (channel === 'tidecode:projects:document') docReads.push(args)
      if (channel === 'tidecode:projects:directory') {
        directoryReads.push(args)
        if (stage === 'visible' && args[1] === '') return rootGate.then(() => handler(event, ...args))
        if (stage === 'visible' && args[1] === 'slow') return slowGate.then(() => handler(event, ...args))
      }
      if (channel === 'tidecode:projects:save-workspace-state') stateSaves.push(args[0])
      if (channel === 'tidecode:projects:git-snapshot' && stage === 'visible') {
        gitReads++
        return gitGate.then(() => handler(event, ...args))
      }
      return handler(event, ...args)
    })
  }
  const opened = new Promise(resolve => app.once('browser-window-created', (_event, win) => {
    win.hide()
    win.setSize(1280, 800)
    win.webContents.setBackgroundThrottling(false)
    const loaded = new Promise((done, reject) => {
      win.webContents.once('did-finish-load', done)
      win.webContents.once('did-fail-load', (_event, code, description) => reject(new Error(code + ': ' + description)))
    })
    resolve({ win, loaded })
  }))
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const { win, loaded } = await opened
  await loaded
  const js = (fn, ...args) => win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  if (stage === 'visible') {
    await waitFor(() => js(() => Boolean(document.querySelector('main[aria-busy="true"]'))), 'Restore uses a quiet startup surface')
    assert.ok(!await js(() => document.body.innerText.includes('Opening workspace')))
    workspaceReleasedAt = performance.now()
    releaseWorkspace()
  }
  const list = () => js(() => window.tidecodeProjects.listProjects())
  const isEditor = () => js(() => Boolean(document.querySelector('nav[aria-label="Workspace activity"]')))
  const click = async (selector, text) => {
    const clicked = await js((query, label) => {
      const item = [...document.querySelectorAll(query)].find(el =>
        el.getClientRects().length && (label === null || el.textContent.trim() === label))
      item?.click()
      return Boolean(item)
    }, selector, text ?? null)
    assert.ok(clicked, 'Missing control ' + selector + ' ' + (text ?? ''))
  }
  const label = name => click('button[aria-label="' + name + '"]')
  const file = async name => {
    const selector = '[aria-label="Project files"] button'
    await waitFor(() => js((query, title) => [...document.querySelectorAll(query)]
      .some(el => el.textContent.trim() === title), selector, name), 'Missing Explorer entry ' + name)
    await click(selector, name)
  }
  const tabs = () => js(() => [...document.querySelectorAll('[aria-label="Open files"] button[aria-pressed]')]
    .map(button => [button.dataset.tabId, button.getAttribute('aria-pressed') === 'true']))
  const preview = text => waitFor(() => js(value =>
    document.querySelector('main .monaco-editor .view-lines')?.textContent.replace(/\u00a0/g, ' ').includes(value), text),
  'Missing file preview ' + text)
  const selectView = async view => {
    await click('button', view)
    await click('button', 'Back to app')
  }
  const selectProject = async name => {
    await label('Projects')
    await click('dialog[open] [data-command-id]', name)
  }
  const resizeByKey = async (selector, key) => {
    await js((query, command) => document.querySelector(query).dispatchEvent(
      new KeyboardEvent('keydown', { key: command, bubbles: true, cancelable: true })), selector, key)
  }
  const measure = selector => js(query => Math.round(document.querySelector(query).getBoundingClientRect().width), selector)
  const measureEditorPanels = () => js(() => [...document.querySelector('nav[aria-label="Workspace activity"]').parentElement.children]
    .filter(element => element.getAttribute('role') === 'separator')
    .map(element => Math.round(document.getElementById(element.getAttribute('aria-controls')).getBoundingClientRect().width)))
  const explorer = '[aria-label="Project files"]'
  const hasEntry = name => js((selector, text) => [...document.querySelectorAll(selector + ' button')]
    .some(button => button.textContent.trim() === text), explorer, name)
  const shell = '[data-sidebar-panel]'
  const waitForProject = name => waitFor(() => js((selector, value) =>
    document.querySelector(selector)?.innerText.includes(value), explorer, name), 'Project did not switch to ' + name)
  await waitFor(() => js(() => Boolean(document.querySelector('textarea[aria-label="Message"]'))), 'Workspace did not initialize')

  if (stage === 'write') {
    assert.deepEqual(await list(), { ok: true, value: [] })
    assert.ok(!existsSync(path.join(home, '.tidecode')))
    await resizeByKey('[role="separator"][aria-label="Resize sidebar"]', 'End')
    await label('Collapse sidebar')
    await label('New chat')
    await click('[data-command-id="settings"]')
    await selectView('Editor View')
    assert.ok(await isEditor())

    await label('Projects')
    await click('[data-command-id="add-project"]')
    await waitForProject(primary)
    await file('source')
    await file('feature')
    await waitFor(() => hasEntry('nested.txt'), 'Nested fixture did not expand')
    await file(readme)
    await preview(primaryText)
    await file(note)
    await click('[aria-label="Open files"] button[data-tab-id="README.txt"]')
    await preview(primaryText)
    await label('Projects')
    await click('[data-command-id="add-project"]')
    await waitForProject(secondary)
    await file(readme)
    await preview(secondaryText)
    await file(secondary)
    await selectProject(primary)
    await preview(primaryText)
    assert.deepEqual(await tabs(), [[readme, true], [note, false]])

    await resizeByKey('nav[aria-label="Workspace activity"] ~ [role=separator][aria-label="Resize sidebar"]', 'End')
    await resizeByKey('[role="separator"][aria-label="Resize AI chat"]', 'ArrowLeft')
    await label('Explorer')
    await waitFor(() => stateSaves.at(-1)?.layout.editorSection === null, 'Renderer did not send the collapsed Explorer state')
    await waitFor(() => existsSync(filename) && JSON.parse(readFileSync(filename, 'utf8')).layout.editorSection === null,
      'Layout changes were not debounced to disk during normal use')
    assert.equal(JSON.parse(readFileSync(filename, 'utf8')).layout.editorChatOpen, true)
    await label('Collapse AI chat')
    await waitFor(() => stateSaves.at(-1)?.layout.editorChatOpen === false, 'Renderer did not send final panel visibility')
    assert.equal(JSON.parse(readFileSync(filename, 'utf8')).layout.editorChatOpen, true, 'Last layout change must still be pending at exit')
    // run() now uses app.quit(); dropping the debounce on exit would lose this change.
    return
  }

  const catalog = await list()
  const ids = JSON.parse(process.env.TIDECODE_RESTART_PROJECT_IDS)
  assert.ok(catalog.ok)
  assert.deepEqual(catalog.value.map(project => [project.id, project.name]), [[ids[0], primary], [ids[1], secondary]])

  if (stage === 'read') {
    const state = JSON.parse(readFileSync(filename, 'utf8'))
    const layout = state.layout
    assert.ok(await isEditor(), 'Native workspace view must restore into a new Chromium profile')
    assert.deepEqual(await tabs(), [[readme, true], [note, false]])
    assert.ok(await js(() => document.querySelector('[data-editor-chat="true"]').hidden))
    assert.ok(await js(() => document.querySelector('nav[aria-label="Workspace activity"] button[aria-label="Explorer"]').getAttribute('aria-pressed') === 'false'))
    await preview(primaryText)
    assert.ok(docReads.length > 0 && docReads.every(([id, file]) => id === ids[0] && file === readme),
      'Only the selected file may be read on startup')
    assert.deepEqual(stateSaves, [], 'Loading the workspace must not trigger a write')
    assert.ok(directoryReads.every(([, relative]) => relative === ''), 'A hidden Explorer must not restore directory contents yet')
    await label('Explorer')
    await waitFor(() => hasEntry('nested.txt'), 'Remembered nested folder did not restore automatically')
    assert.ok(directoryReads.every(([id, relative]) => id === ids[0] && ['', 'source', 'source/feature'].includes(relative)),
      'Only the active project root and its remembered open directories should be read')
    await label('Open AI chat')
    const preferredWidthsRestored = async () => {
      const [left, chat] = await measureEditorPanels()
      return left === layout.editorSidebarWidth && chat === layout.editorChatWidth
    }
    assert.deepEqual(await measureEditorPanels(), [layout.editorSidebarWidth, layout.editorChatWidth])
    win.setSize(700, 760)
    await waitFor(() => js(() => window.innerWidth <= 700), 'Test did not enter the narrow layout')
    const [left, chat] = await measureEditorPanels()
    assert.ok(left > 0 && chat > 0 && left < layout.editorSidebarWidth && chat < layout.editorChatWidth)
    win.setSize(1280, 800)
    await waitFor(preferredWidthsRestored, 'A narrow window must not erase preferred panel widths')

    await selectProject(secondary)
    assert.deepEqual(await tabs(), [[readme, true]])
    await preview(secondaryText)
    assert.equal(await hasEntry(readme), false, 'The second project must remember its own collapsed root')
    await selectProject(primary)
    await preview(primaryText)
    assert.deepEqual(await tabs(), [[readme, true], [note, false]])
    await label('Settings')
    await selectView('Chat View')
    assert.equal(await isEditor(), false)
    assert.equal(await measure(shell), 0, 'Chat sidebar should initially be collapsed')
    await label('Open sidebar')
    await waitFor(async () => await measure(shell) === layout.chatSidebarWidth, 'Desktop Chat sidebar width did not restore')
    await label('New chat')
    await click('[data-command-id="settings"]')
    await selectView('Editor View')
    await waitForProject(primary)
    await file('slow')
    await waitFor(() => stateSaves.at(-1)?.projectTabs[0]?.expanded?.includes('slow'), 'Expansion change was not sent')
    assert.ok(!JSON.parse(readFileSync(filename, 'utf8')).projectTabs[0].expanded.includes('slow'),
      'The final expansion should still be pending when the app quits')
    await label('Source Control')
    await waitFor(() => stateSaves.at(-1)?.layout.editorSection === 'source-control',
      'Quit the app with Source Control actively selected')
    return
  }

  if (stage === 'visible') {
    assert.ok(await js(() => document.querySelector('button[aria-label="Explorer"]')?.getAttribute('aria-pressed') === 'true'),
      'A legacy saved Source Control selection must open Explorer on launch')
    await waitFor(() => js(name => {
      const panel = document.querySelector('[aria-label="Project files"]')
      const skeleton = panel?.querySelector('[data-explorer-skeleton]')
      return Boolean(skeleton?.querySelector('svg') && skeleton.getBoundingClientRect().height === 32 &&
        !panel.querySelector('[data-explorer-entry]') && !panel.textContent.includes(name))
    }, primary), 'A root-row skeleton, not an uncolored title, appears while disk and Git are pending')
    console.log('Startup root skeleton visible in ' + Math.round(performance.now() - workspaceReleasedAt) +
      ' ms after releasing workspace metadata, with directory and Git reads still blocked.')
    releaseRoot()
    await preview(primaryText)
    assert.ok(gitReads === 1, 'One Git snapshot starts alongside workspace restoration')
    assert.ok(!(await hasEntry(readme)), 'No undecorated rows appear while initial Git status is pending')
    const initialTab = await js(() => {
      const tab = document.querySelector('[aria-label="Open files"] [data-tab-id="README.txt"]')
      return { color: getComputedStyle(tab.lastElementChild).color, width: tab.getBoundingClientRect().width }
    })
    assert.equal(initialTab.color, 'rgba(0, 0, 0, 0)', 'The restored tab does not flash uncolored text')
    await js(() => {
      window.firstExplorerColors = new Promise(resolve => {
        const observer = new MutationObserver(() => {
          const root = document.querySelector('[data-explorer-entry=""]')
          const modified = document.querySelector('[data-explorer-entry="README.txt"]')
          const untracked = document.querySelector('[data-explorer-entry="new.txt"]')
          if (!root || !modified || !untracked) return
          observer.disconnect()
          resolve([root.dataset.explorerGit, modified.dataset.explorerGit, untracked.dataset.explorerGit])
        })
        observer.observe(document.body, { childList: true, subtree: true })
      })
    })
    releaseGit()
    assert.deepEqual(await js(() => window.firstExplorerColors), ['modified', 'modified', 'untracked'], 'The root and files already have Git colors on their first paint')
    const settledTab = await js(() => {
      const tab = document.querySelector('[aria-label="Open files"] [data-tab-id="README.txt"]')
      const rowLabel = document.querySelector('[data-explorer-entry="README.txt"]').lastElementChild
      return { color: getComputedStyle(tab.lastElementChild).color, expected: getComputedStyle(rowLabel).color,
        width: tab.getBoundingClientRect().width }
    })
    assert.equal(settledTab.color, settledTab.expected, 'The restored tab uses Explorer’s validated Git color')
    assert.equal(settledTab.width, initialTab.width, 'Replacing the tab label skeleton does not shift the tab strip')
    assert.equal(await js(() => document.querySelector('[data-explorer-entry=""]').dataset.explorerGit), 'modified',
      'The project root takes the project Git color once it is known')
    await waitFor(() => hasEntry('nested.txt'), 'One blocked optional folder must not stall the editor or other restored folders')
    assert.ok(!(await hasEntry('later.txt')))
    assert.ok(await js(() => [...document.querySelectorAll('[aria-label="Project files"] button[aria-expanded=true]')]
      .some(button => button.textContent.trim() === 'slow')), 'Pending directory should already render expanded')
    assert.ok(!await js(() => document.body.innerText.includes('Loading project folder.')))
    assert.ok(directoryReads.every(([id, relative]) => id === ids[0] && ['', 'source', 'source/feature', 'slow'].includes(relative)))
    releaseSlow()
    await waitFor(() => hasEntry('later.txt'), 'Slow remembered directory never finished')
    await selectProject(secondary)
    await preview(secondaryText)
    await label('Close ' + readme)
    await waitFor(() => stateSaves.at(-1)?.projectTabs.some(item =>
      item.projectId === ids[1] && item.tabs.length === 0 && item.expanded?.length === 0), 'Expansion-only project state was lost')
    return
  }

  if (stage === 'stale') {
    assert.ok(await isEditor())
    assert.deepEqual(await tabs(), [])
    assert.ok(await js(() => document.body.innerText.includes('No project selected')))
    assert.deepEqual(docReads, [], 'Unknown active project must not read any files')
    await selectProject(primary)
    const normalized = await js(() => window.tidecodeProjects.readWorkspaceState())
    assert.ok(normalized.ok)
    assert.deepEqual(normalized.value.projectTabs.find(p => p.projectId === ids[0]).expanded,
      ['', 'source', 'source/feature'], 'Invalid, duplicate and orphaned folder refs must not be restored')
    assert.deepEqual(await tabs(), [['missing.txt', true], [readme, false]], 'Invalid saved refs and duplicates must be dropped')
    await waitFor(() => js(() => document.body.innerText.includes('no longer available')), 'Missing tab did not fail safely')
    assert.ok(docReads.length > 0 && docReads.every(([id, file]) => id === ids[0] && file === 'missing.txt'))
    await label('Close missing.txt')
    await preview(primaryText)
    await selectProject(secondary)
    await waitFor(() => js(() => document.body.innerText.includes('Folder unavailable')), 'Missing root did not fail safely')
    assert.deepEqual(await tabs(), [[readme, true]])
    assert.ok(!docReads.some(args => args[0] === ids[1]))
    renameSync(path.join(location, 'Other Project (offline)'), roots[1])
    await click('button', 'Retry')
    await preview(secondaryText)
    return
  }

  assert.equal(await isEditor(), false, 'Unsupported or unreadable metadata must fall back to the default view')
  assert.ok(await measure(shell) > 0)
  assert.deepEqual(docReads, [])
  assert.deepEqual(stateSaves, [])
  await label('Collapse sidebar')
  await waitFor(() => stateSaves.at(-1)?.layout.chatSidebarOpen === false, 'Fallback layout must remain usable')
}

async function run() {
  const stages = ['write', 'read', 'visible', 'stale', 'oversized', 'future']
  if (stage) {
    assert.ok(app && stages.includes(stage), 'Valid restart stage must run in Electron')
    await runStage(validateFixture(process.env.TIDECODE_RESTART_FIXTURE))
    return
  }
  assert.equal(typeof electron, 'string', 'Run this parent test with Node; it starts fresh Electron processes.')
  const location = mkdtempSync(path.join(tempRoot, 'tidecode-restart-'))
  try {
    for (const directory of ['home', primary, secondary, ...stages.map(name => 'profile-' + name)]) {
      mkdirSync(path.join(location, directory))
    }
    writeFileSync(path.join(location, primary, readme), primaryText)
    writeFileSync(path.join(location, primary, note), ignoredText)
    writeFileSync(path.join(location, secondary, readme), secondaryText)
    for (const folder of ['source/feature', 'source/never-open', 'closed', 'slow']) {
      mkdirSync(path.join(location, primary, folder), { recursive: true })
    }
    writeFileSync(path.join(location, primary, 'source/feature/nested.txt'), 'nested')
    writeFileSync(path.join(location, primary, 'slow/later.txt'), 'late')
    await launch(location, 'write')
    const metadata = JSON.parse(readFileSync(path.join(location, 'home/.tidecode/projects.json'), 'utf8'))
    assert.equal(metadata.version, 1)
    assert.deepEqual(metadata.projects.map(item => item.root), [primary, secondary].map(name => realpathSync(path.join(location, name))))
    const filename = statePath(location)
    const source = readFileSync(filename, 'utf8')
    const state = JSON.parse(source)
    const [first, second] = metadata.projects
    assert.equal(state.version, 1)
    assert.equal(state.view, 'editor')
    assert.equal(state.projectId, first.id)
    assert.equal(state.layout.editorSection, null)
    assert.equal(state.layout.editorChatOpen, false, 'Graceful quit must flush the pending AI panel collapse')
    assert.equal(state.layout.chatSidebarOpen, false)
    assert.ok(state.layout.editorSidebarWidth > 248 && state.layout.editorChatWidth > 460 && state.layout.chatSidebarWidth > 352,
      'Resized widths must persist: ' + JSON.stringify(state.layout))
    assert.deepEqual(state.projectTabs, [
      { projectId: first.id, tabs: [readme, note], active: readme, expanded: ['', 'source', 'source/feature'] },
      { projectId: second.id, tabs: [readme], active: readme, expanded: [] },
    ])
    for (const value of [primaryText, secondaryText, ignoredText, first.root, second.root]) assert.ok(!source.includes(value))
    assert.deepEqual(Object.keys(state).sort(), ['layout', 'projectId', 'projectTabs', 'version', 'view'])
    await launch(location, 'read', metadata)
    const reopened = JSON.parse(readFileSync(filename, 'utf8'))
    assert.ok(reopened.projectTabs[0].expanded.includes('slow'),
      'Graceful quit should flush the last expanded folder without waiting for the debounce')
    assert.equal(reopened.layout.editorSection, 'explorer', 'Save Explorer instead of a transient Source Control tab')
    writeFileSync(filename, JSON.stringify({ ...reopened, layout: { ...reopened.layout, editorSection: 'source-control' } }))
    const repository = path.join(location, primary)
    const git = (...args) => execFileSync('git', args, { cwd: repository, windowsHide: true, stdio: 'pipe' })
    git('init', '-b', 'main')
    git('add', '.')
    git('-c', 'user.name=TideCode test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
      '-c', 'core.hooksPath=NUL', 'commit', '-m', 'Initial startup decoration fixture')
    writeFileSync(path.join(repository, readme), primaryText + '\nModified externally')
    writeFileSync(path.join(repository, 'new.txt'), 'Untracked before launch')
    await launch(location, 'visible', metadata)
    assert.ok(JSON.parse(readFileSync(filename, 'utf8')).projectTabs.some(item =>
      item.projectId === second.id && !item.tabs.length && item.expanded.length === 0))

    const unknown = 'fefefefe-fefe-fefe-fefe-fefefefefefe'
    writeFileSync(filename, JSON.stringify({
      ...state, layout: { ...state.layout, editorSection: 'explorer' }, projectId: unknown,
      projectTabs: [
        { projectId: unknown, tabs: [readme], active: readme },
        { projectId: first.id, tabs: ['../README.txt', 'C:\\outside.txt', 'missing.txt', readme, readme], active: 'missing.txt',
          expanded: ['', 'source', '../escape', 'C:\\outside', 'missing/ancestor', 'source/feature', 'source'] },
        { projectId: second.id, tabs: [readme], active: readme },
      ],
    }))
    renameSync(path.join(location, secondary), path.join(location, 'Other Project (offline)'))
    await launch(location, 'stale', metadata)

    for (const [test, data] of [['oversized', 'x'.repeat(256 * 1024 + 1)], ['future', JSON.stringify({ ...state, version: 2 })]]) {
      writeFileSync(filename, data)
      await launch(location, test, metadata)
      assert.equal(readFileSync(filename, 'utf8'), data, 'Unsupported state must not be overwritten')
    }
  } finally {
    rmSync(validateFixture(location), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  }
  console.log('PASS: Fresh production Electron launches restore per-project expanded folders, ordered tabs, panel layout and only the active preview. Hidden/slow/collapsed folders, quit-time saves and invalid/legacy state handled safely.')
}

function finish(code) {
  if (app) {
    if (code === 0) app.quit()
    else app.exit(code)
  } else process.exitCode = code
}

void run().then(() => finish(0), error => { console.error(error); finish(1) })
