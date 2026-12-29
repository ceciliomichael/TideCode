const { app, BrowserWindow, dialog, shell } = require('electron')
const assert = require('node:assert/strict')
const { mkdirSync, mkdtempSync, writeFileSync, realpathSync, readFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
delete process.env.VITE_DEV_SERVER_URL
const temp = mkdtempSync(path.join(realpathSync(tmpdir()), 'tidecode-markdown-'))
const home = path.join(temp, 'home')
const profile = path.join(temp, 'profile')
const project = path.join(temp, 'project')
mkdirSync(home); mkdirSync(profile); mkdirSync(path.join(project, 'src'), { recursive: true })
app.setPath('home', home); app.setPath('userData', profile)
const filler = Array.from({length: 60}, (_, i) => 'Paragraph of content ' + i).join('\n\n')
writeFileSync(path.join(project, 'src/entry.md'), [
  '---\nname: Fixture\ndescription: Metadata should not become a heading.\ntags:\n  - preview\n---', '# Entry', '[Timeline](../index.md#chapter-two)', '[Jump](#local-section)',
  '[Open source](./file.ts)', '[External](https://example.org/path)',
  '[Blocked](../../outside.md)', '![Local image](pixel.png)',
  '![Remote fixture](https://example.invalid/image.png)', '<img id="unsafe-html">',
  '```ts\nconst sample = 42;\n```', '```diff\n- previous\n+ current\n```', '| A | B |\n|---|---|\n| one | two |',
  '```mermaid\nflowchart TD\n    A[Open] --> B[Preview]\n```',
  '> [!NOTE]\n> sample', 'A paragraph with `inline code`.',
  filler, '## Local section', 'A footnote.[^note]', '[^note]: A note.',
].join('\n\n'))
writeFileSync(path.join(project, 'index.md'), '# Timeline\n\n' + filler + '\n\n## Chapter two\n\n[Back](src/entry.md#local-section)')
writeFileSync(path.join(project, 'src/file.ts'), 'const marker = 42;')
writeFileSync(path.join(project, 'src/pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRaoAAAAASUVORK5CYII=', 'base64'))
const diagramZoomOnly = process.argv.includes('--diagram-zoom-only')
if (diagramZoomOnly) {
  const graph = (name, nodes) => 'flowchart LR\n' + Array.from({length:nodes-1}, (_,i) =>
    name+i+'[Long diagram step '+i+'] --> '+name+(i+1)+'[Long diagram step '+(i+1)+']').join('\n')
  writeFileSync(path.join(project, 'src/entry.md'), '# Entry\n\n```mermaid\n'+graph('a',12)+'\n```\n\n```mermaid\n'+graph('b',18)+'\n```')
}
const imageRetention = process.argv.includes('--image-retention')
if(imageRetention){
  const bytes=readFileSync(process.env.TIDECODE_TEST_MARKDOWN_PNG)
  for(const name of ['first.png','second.png'])writeFileSync(path.join(project,'src',name),bytes)
  writeFileSync(path.join(project,'src/entry.md'),'# Entry\n\n![First memory image](first.png)\n\n'+filler+'\n\n![Second memory image](second.png)')
}
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] })
const external = []
shell.openExternal = async url => { external.push(url) }
app.whenReady().then(async () => {
  const created = new Promise(resolve => app.once('browser-window-created', (_, win) => {
    win.hide()
    const loaded = new Promise((ok, fail) => {
      win.webContents.once('did-finish-load', ok)
      win.webContents.once('did-fail-load', (_, code, desc) => fail(Error(code + ' ' + desc)))
    })
    resolve({win, loaded})
  }))
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const {win, loaded} = await created
  win.setSize(1280, 800); win.webContents.setBackgroundThrottling(false)
  const js = expression => win.webContents.executeJavaScript(expression)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const until = async (expression, message) => {
    for (let i = 0; i < 80; i++) { if (await js(expression)) return; await wait(100) }
    throw Error(message)
  }
  const click = async (selector, text) => {
    await js(`(() => { const items = Array.from(document.querySelectorAll(${JSON.stringify(selector)})); const item = items.find(x=>x.getClientRects().length && (x.getAttribute('aria-label')===${JSON.stringify(text)} || x.textContent.trim()===${JSON.stringify(text)})); if(!item) throw Error('Missing control '+${JSON.stringify(text)}); item.click() })()`)
    await wait(100)
  }
  const area = 'Array.from(document.querySelectorAll(\'[aria-label="Markdown preview"]\')).find(p => p.getClientRects().length)'
  const link = '[aria-label="Markdown preview"] a'
  try {
    await loaded
    // Accelerate only the five-minute view retention timer, keeping all
    // ordinary rendering, IPC and animation timers unmodified.
    await js(`(() => {
      const now = Date.now.bind(Date); let offset = 0
      Date.now = () => now() + offset
      window.advanceRetentionClock = () => { offset += 300100 }
      const timeout = window.setTimeout.bind(window)
      window.setTimeout = (fn, delay, ...args) => timeout(fn, delay >= 290000 && delay <= 300000 ? 80 : delay, ...args)
    })()`)
    await until('!!document.querySelector(\'button[aria-label="Settings"]\')', 'App loaded')
    await click('button', 'Settings'); await click('button', 'Editor View'); await click('button', 'Back to app')
    await click('button', 'Projects'); await click('[data-command-id]', 'Add project')
    await until('document.querySelector(\'[aria-label="Project files"]\')?.innerText.includes("src")', 'Project files opened')
    await click('[aria-label="Project files"] button', 'src')
    await until('document.querySelector(\'[aria-label="Project files"]\')?.innerText.includes("entry.md")', 'Source folder listed')
    await click('[aria-label="Project files"] button', 'entry.md')
    await until('!!document.querySelector(\'[data-tab-id="src/entry.md"]\')', 'Source tab opened')
    await js('document.querySelector(\'[data-tab-id="src/entry.md"]\').focus()')
    win.webContents.debugger.attach('1.3')
    if (diagramZoomOnly) await js(`(() => {
      window.diagramZoomFrames = []
      let active = true
      window.stopDiagramZoomFrames = () => { active = false }
      const sample = () => {
        if (!active) return
        for (const name of ['Markdown preview','Diagram preview']) {
          const panel = document.querySelector('[aria-label="'+name+'"]')
          const readout = panel?.querySelector('[data-diagram-zoom]')
          const svg = panel?.querySelector('svg[data-diagram-kind]')
          if (!readout || !svg || !readout.getClientRects().length) continue
          const expected = Math.round(parseFloat(svg.style.width) / svg.viewBox.baseVal.width * 100) + '%'
          window.diagramZoomFrames.push({name, actual:readout.textContent, expected})
        }
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })()`)
    const params = { key: 'V', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 10 }
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {...params, type: 'rawKeyDown'})
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {...params, type: 'keyUp'})
    await until(`(${area})?.querySelector('h1')?.textContent === 'Entry'`, 'Markdown entry preview rendered')
    if (diagramZoomOnly) {
      const inline = '[aria-label="Markdown preview"]'
      const expanded = '[aria-label="Diagram preview"]'
      const readout = selector => `document.querySelector('${selector} [data-diagram-zoom]')?.textContent`
      const fitted = selector => `(() => {
        const svg = document.querySelector('${selector} svg[data-diagram-kind]')
        const readout = document.querySelector('${selector} [data-diagram-zoom]')
        return !!svg && !!readout && readout.textContent === Math.round(parseFloat(svg.style.width) / svg.viewBox.baseVal.width * 100) + '%' && parseFloat(readout.textContent) < 100
      })()`
      await until(fitted(inline), 'First inline diagram is correctly measured below 100%')
      await click(inline + ' button', 'Expand diagram')
      await until(fitted(expanded), 'Expanded native diagram tab reports its actual fitted zoom')
      const firstFit = await js(readout(expanded))
      await click(expanded + ' button', 'Zoom in')
      await until(`parseFloat(${readout(expanded)}) > ${parseFloat(firstFit)}`, 'Native diagram zoom changes')
      await click(expanded + ' button', 'Fit and center')
      await until(fitted(expanded), 'Fit restores a measured scale')
      assert.equal(await js(readout(expanded)), firstFit)
      await click(expanded + ' button', 'Next diagram')
      await until(`document.querySelector('${expanded} [data-diagram-gallery-navigation] output')?.textContent.trim() === '2 / 2' && ${fitted(expanded)}`, 'Gallery switch measures the second native diagram')
      await wait(100)
      const frames = await js('window.stopDiagramZoomFrames(); window.diagramZoomFrames')
      assert.ok(frames.some(frame => frame.name === 'Markdown preview' && /%$/.test(frame.actual)))
      assert.ok(frames.some(frame => frame.name === 'Diagram preview' && /%$/.test(frame.actual)))
      assert.ok(frames.every(frame => frame.actual === '' || frame.actual === frame.expected && frame.actual !== '100%'), JSON.stringify(frames.filter(frame => frame.actual !== '' && (frame.actual !== frame.expected || frame.actual === '100%'))))
      console.log('PASS: native Markdown and expanded diagram zoom readouts match painted geometry on first mount, zoom, fit and gallery switching; no assumed 100%')
      app.exit(0); return
    }
    if(imageRetention){
      const first=`(${area}).querySelector('img[alt="First memory image"]')`, second=`(${area}).querySelector('img[alt="Second memory image"]')`
      await until(`!!(${first})&&(${first}).complete`,'First image loaded')
      const before=await js(`(()=>{const a=${area},img=${first};return {height:img.getBoundingClientRect().height,scrollHeight:a.scrollHeight}})()`)
      await js(`(${area}).scrollTop=(${area}).scrollHeight`)
      await wait(5700)
      await until(`!(${first})&&!!(${second})&&(${second}).complete`,'Distant decoded image released and budget automatically retried near image')
      const placeholder=await js(`(${area}).querySelector('[role="img"][aria-label="First memory image"]').getBoundingClientRect().height`)
      assert.ok(Math.abs(placeholder-before.height)<1,JSON.stringify({before,placeholder}))
      await js(`(${area}).scrollTop=0`)
      await wait(5700)
      await until(`!!(${first})&&(${first}).complete&&!(${second})`,'First image rehydrates without layout loss')
      console.log('PASS: distant Markdown image memory released, exact aspect reserved, budget reused and image rehydrated')
      app.exit(0);return
    }

    assert.deepEqual(await js(`[...(${area}).querySelectorAll('[aria-label="Document metadata"] tbody tr')].map(row => [row.querySelector('th').textContent, row.querySelector('td').textContent.trim()])`), [['name','Fixture'],['description','Metadata should not become a heading.'],['tags','- preview']])
    assert.ok(await js(`!(${area}).querySelector('h2')?.textContent.includes('description:')`), 'YAML front matter is not styled as a Markdown heading')
    assert.ok(await js(`Boolean((${area}).querySelector('[aria-label="Document properties"][data-density="compact"]'))`), 'Properties render with the actual compact SoftSurfaceUI Table')
    assert.ok(await js(`(() => {
      const root = document.documentElement; const old = root.getAttribute('data-theme')
      const table = (${area}).querySelector('[aria-label="Document properties"]')
      const check = () => {
        const key = getComputedStyle(table.querySelector('tbody th'))
        const value = getComputedStyle(table.querySelector('tbody td'))
        return key.backgroundColor === value.backgroundColor &&
          key.textTransform === 'none' && key.fontWeight === value.fontWeight
      }
      try {
        const result = ['light', 'dark'].every(theme => { root.setAttribute('data-theme', theme); return check() })
        return result
      } finally { if (old === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', old) }
    })()`), 'Metadata keys and values have the same row treatment in dark and light')
    assert.deepEqual(await js(`(() => {
      const p = (${area})
      const header = p.querySelector('[data-code-block] > :has(> [data-language-icon])')
      const sizes = node => getComputedStyle(node).fontSize
      const headers = [...p.querySelectorAll('[data-code-block] > :has(> [data-language-icon])')]
      return [sizes(p.querySelector('p')), sizes(p.querySelector('table[data-density] td')), sizes(p.querySelector('table[data-density]:not([aria-label="Document properties"]) td')), sizes(p.querySelector('p > code')), ...headers.map(h=>Math.round(h.getBoundingClientRect().height)), sizes(header), Math.round(header.querySelector('button').getBoundingClientRect().height)]
    })()`), ['14px', '14px', '14px', '14px', 32, 32, '14px', 24], 'Prose, tables, inline code and code/diff-header controls match the chat scale')
    const flatDetails = await js(`(() => {
      const root = document.documentElement; const old = root.getAttribute('data-theme')
      const p = (${area})
      const tables = [...p.querySelectorAll('table[data-density]')]
      const check = () => {
        const lineColor = getComputedStyle(p).getPropertyValue('--ss-line').trim()
        const dummy = document.createElement('div'); dummy.style.color = lineColor; p.append(dummy)
        const expected = getComputedStyle(dummy).color; dummy.remove()
        const note = getComputedStyle(p.querySelector('[role="note"]'))
        const diagram = getComputedStyle(p.querySelector('[data-diagram-title]').parentElement.parentElement)
        return { expected, dpr: devicePixelRatio, noteShadow: note.boxShadow,
          diagram: { shadow: diagram.boxShadow, border: diagram.borderTopWidth, color: diagram.borderTopColor,
            styles: [diagram.borderTopStyle, diagram.borderRightStyle, diagram.borderBottomStyle, diagram.borderLeftStyle],
            radius: diagram.borderTopLeftRadius },
           tables: tables.map(table => {
          const wrapper = table.parentElement.parentElement
          const css = getComputedStyle(wrapper)
          const row = getComputedStyle(table.querySelector('thead th'))
          const width = wrapper.getBoundingClientRect().width
          return {shadow: css.boxShadow, styles: [css.borderTopStyle, css.borderRightStyle, css.borderBottomStyle, css.borderLeftStyle],
            border: css.borderTopWidth, color: css.borderTopColor, separator: row.borderBottomWidth, font: row.fontSize,
            tableWidth: table.getBoundingClientRect().width, wrapperWidth: width}
        }) }
      }
      try { return ['light', 'dark'].map(theme => { root.setAttribute('data-theme', theme); return check() }) }
      finally { if (old === null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', old) }
    })()`)
    // Chromium snaps CSS borders to physical pixels at non-integer Windows
    // scale factors (e.g. 1 CSS px becomes 0.8 computed px at 125%).
    for (const theme of flatDetails) {
      assert.equal(theme.noteShadow, 'none')
      assert.equal(theme.tables.length, 2)
      assert.equal(theme.diagram.shadow, 'none')
      assert.deepEqual(theme.diagram.styles, ['solid', 'solid', 'solid', 'solid'])
      assert.equal(theme.diagram.color, theme.expected)
      assert.ok(parseFloat(theme.diagram.border) > 0 && parseFloat(theme.diagram.border) <= 1.5)
      assert.ok(parseFloat(theme.diagram.radius) > 0, 'Embedded diagram outline retains rounded corners')
      for (const table of theme.tables) {
        assert.equal(table.shadow, 'none')
        assert.deepEqual(table.styles, ['solid', 'solid', 'solid', 'solid'])
        assert.ok(parseFloat(table.border) > 0 && parseFloat(table.border) <= 1.5,
          'A visible thin outer border surrounds every compact Markdown table')
        assert.equal(table.color, theme.expected)
        assert.equal(table.separator, table.border)
        assert.equal(table.font, '14px')
        assert.ok(Math.abs(table.tableWidth + 2 * parseFloat(table.border) - table.wrapperWidth) <= 2,
          'Table fills the bordered surface without horizontal overflow')
      }
    }
    const overflow = 'button[aria-label="More diagram actions"]'
    await js(`(() => {
      const diagram = (${area}).querySelector('[data-diagram-title]').parentElement.parentElement.parentElement
      window.diagramOverflowFixture = { diagram, width: diagram.style.inlineSize }
      diagram.style.inlineSize = '220px'
      diagram.scrollIntoView({ block: 'center' })
    })()`)
    await until(`!!(${area}).querySelector('${overflow}')?.getClientRects().length`, 'Narrow diagram reveals overflow')
    assert.deepEqual(await js(`(() => {
      const button = (${area}).querySelector('${overflow}')
      const icon = button.querySelector('svg')
      const bounds = button.getBoundingClientRect(), glyph = icon.getBoundingClientRect()
      return [bounds.width, bounds.height, glyph.width, glyph.height, getComputedStyle(icon).strokeWidth, icon.getAttribute('viewBox')]
    })()`), [24, 24, 16, 16, '1.8px', '0 0 24 24'], 'Diagram overflow matches the compact composer button')
    await click(overflow, 'More diagram actions')
    await until('!!document.querySelector(\'[role="menu"][aria-label="More diagram actions"]:popover-open\')', 'Diagram actions still open')
    const menuSize = await js(`(() => {
      const menu = document.querySelector('[role="menu"][aria-label="More diagram actions"]:popover-open')
      const rows = [...menu.querySelectorAll('[role="menuitem"]')]
      return { width: menu.getBoundingClientRect().width, height: menu.getBoundingClientRect().height,
        rows: rows.map(row => [row.getBoundingClientRect().height, getComputedStyle(row).padding, getComputedStyle(row).fontSize]),
        labels: rows.map(row => row.textContent.trim()) }
    })()`)
    assert.deepEqual(menuSize.labels, ['Fit and center', 'Copy as image', 'Save image'])
    assert.ok(menuSize.width < 180 && menuSize.height <= 94, 'Diagram action menu fits its contents: ' + JSON.stringify(menuSize))
    assert.deepEqual(menuSize.rows, Array(3).fill([26, '3px 7px', '14px']))
    await click('[role="menuitem"]', 'Fit and center')
    await js(`window.diagramOverflowFixture.diagram.style.inlineSize = window.diagramOverflowFixture.width`)
    await until(`(${area})?.querySelector('img[alt="Local image"]')?.naturalWidth === 1`, 'Guarded project image rendered')
    assert.ok(await js(`!document.querySelector('#unsafe-html') && !(${area}).querySelector('img[alt="Remote fixture"]')`))
    assert.ok(!await js(`[...(${area}).querySelectorAll('a')].some(a => a.textContent==='Blocked')`))
    assert.equal(await js(`getComputedStyle((${area}).querySelector('a')).textDecorationLine`),'none')
    assert.deepEqual(external, [], 'No auto-launch of external URLs')
    await click(link, 'External')
    assert.deepEqual(external, ['https://example.org/path'])
    await click(link, 'Jump')
    await until(`(${area}).scrollTop > 100`,'Same-document anchor moved preview')
    const before = await js(`(${area}).scrollTop`)
    await click(link, 'Timeline')
    await until(`(${area})?.querySelector('h1')?.textContent === 'Timeline'`, 'Relative link opened destination preview')
    await until(`(${area}).scrollTop > 100`,'Cross-document anchor moved preview')
    await click('button[data-tab-id]', 'entry.md (Preview)')
    await until(`(${area})?.querySelector('h1')?.textContent === 'Entry'`,'Previous preview tab remains accessible')
    assert.ok(Math.abs((await js(`(${area}).scrollTop`)) - before) <= 4, 'Preview scroll retained')
    await click(link, 'Open source')
    await until('!!document.querySelector(\'[data-tab-id="src/file.ts"][aria-pressed="true"]\')','Source link opened source editor')
    await js('window.advanceRetentionClock()')
    await until(`![...document.querySelectorAll('[data-warm-preview]')].some(node => node.textContent.includes('Local section'))`, 'Inactive Markdown preview released after five minutes')
    assert.ok(await js('!!document.querySelector(\'[data-tab-id="markdown-preview:src/entry.md"]\')'), 'Expired preview tab remains in strip')
    await click('button[data-tab-id]', 'entry.md (Preview)')
    await until(`(${area})?.querySelector('h1')?.textContent === 'Entry'`,'Expired preview reconstructs when revisited')
    assert.ok(Math.abs((await js(`(${area}).scrollTop`)) - before) <= 4, 'Cold Markdown preview restores saved scroll')
    console.log('Markdown preview smoke passed: native metadata, flat table/notes and outlined diagrams in both themes, matched compact scale, guarded local images, remote/raw HTML blocked, hover-only underline, explicit web opener, local/cross-document anchors, warm and cold preview scroll restoration, source links.')
    app.exit(0)
  } catch (error) {
    console.error(error)
    console.error(await js('document.body.innerText.slice(0, 1500)').catch(()=> 'Renderer exited'))
    app.exit(1)
  }
}).catch(error => { console.error(error); app.exit(1) })
