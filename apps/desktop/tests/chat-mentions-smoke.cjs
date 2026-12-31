const assert = require('node:assert/strict')

// Called from the production Electron smoke harness with disposable home/projects.
module.exports = async ({ js, win, mouse, until, wait, click, clickText, pick, selectView, alpha, errors }) => {
  const input = "document.querySelector('textarea[aria-label=Message]')"
  const checkPadding = async expected => {
    assert.equal(await js(input + ".closest('form') && getComputedStyle(" + input + ".closest('form')).padding"), expected)
    assert.equal(await js('getComputedStyle(' + input + ').padding'), '0px')
    assert.equal(await js('getComputedStyle(' + input + ').borderRadius'), '0px')
  }
  await checkPadding('8px 11px')
  const mark = input + ".parentElement.querySelector('mark')"
  const options = "Array.from(document.querySelectorAll('[role=listbox][aria-label=\"Mention project item\"] [role=option]'))"
  const key = async keyCode => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
    await wait(35)
  }
  const insert = async text => { await win.webContents.insertText(text); await wait(50) }
  await js(input + '.focus()')
  await insert('@')
  await until("document.body.innerText.includes('Choose a project to mention files or folders.')", 'No project cannot search a project')
  await key('Backspace')
  await click('Projects (All threads)')
  await pick(alpha)
  // Adding via the project menu may leave the project list open (native chooser return).
  if (await js("!!document.querySelector('dialog[open]')")) {
    const projectRow = await js("Array.from(document.querySelectorAll('dialog[open] [data-command-id]')).find(e=>e.querySelector('[data-command-label]')?.textContent==='Alpha')?.dataset.commandId")
    if (projectRow) await js("document.querySelector('[data-command-id=" + JSON.stringify(projectRow) + "]').click()")
    else await key('Escape')
  }
  await js(input + '.focus()')
  await insert('literal @main.ts and @src/main')
  await until(options + ".some(el=>el.getAttribute('aria-label')==='File: src/main.ts')", 'Nested filename query resolves without reading file content')
  const anchorMatches = "(() => { const n=document.querySelector('[data-mention-trigger]'), p=document.querySelector('[data-mention-picker]'), t=" +input+ "; if (!n||!p) return false; const r=document.createRange();r.setStart(n.firstChild,0);r.setEnd(n.firstChild,1);const a=r.getBoundingClientRect(), m=p.getBoundingClientRect(), expected=Math.max(6, Math.min(a.left,document.documentElement.clientWidth-m.width-6));return Math.abs(m.left-expected)<1.2 && Math.abs(m.bottom+5-a.top)<1.2 && m.width>=250 && m.width<=381 })()"
  await until(anchorMatches, 'Picker anchors to actual @ character right of preceding prose')
  const option = `document.querySelector('[role=listbox][aria-label="Mention project item"] [role=option]')`
  const hovered = await js(option+'.getBoundingClientRect().toJSON()')
  await mouse('mouseMoved',hovered.left+hovered.width/2,hovered.top+hovered.height/2)
  await until(option+'.matches(":hover") && getComputedStyle('+option+').backgroundColor!=="rgba(0, 0, 0, 0)"','Mention row highlights while hovered')
  await mouse('mouseMoved',1,1)
  await until('getComputedStyle('+option+').backgroundColor==="rgba(0, 0, 0, 0)"','Mention row loses its pointer highlight off-list')

  await key('Down'); await key('Up'); await key('Return')
  await until(mark + "?.textContent === '@main.ts'", 'Enter binds a native textarea mention')
  assert.equal(await js(input + '.value'), 'literal @main.ts and @main.ts ')
  assert.equal(await js(input + ".parentElement.querySelectorAll('mark').length"), 1)
  assert.equal(await js("document.activeElement === " + input), true)
  const theme = await js('document.documentElement.dataset.theme')
  for (const value of ['light','dark']) {
    await js('document.documentElement.dataset.theme='+JSON.stringify(value))
    const style = await js("(() => {const m="+mark+",t="+input+";return [getComputedStyle(m).color,getComputedStyle(t).color,getComputedStyle(t).caretColor,getComputedStyle(m.parentElement).color]})()")
    assert.equal(style[0],'rgba(0, 0, 0, 0)'); assert.notEqual(style[1],style[0]); assert.equal(style[2],style[1])
    const bounds = await js(mark + '.getBoundingClientRect().toJSON()')
    const shot = await win.webContents.capturePage({x:Math.ceil(bounds.x), y:Math.ceil(bounds.y), width:Math.max(1,Math.floor(bounds.width)-2), height:Math.max(1,Math.floor(bounds.height)-2)})
    const pixels=shot.toBitmap(); let ink=0, fill=0
    for (let i=0;i<pixels.length;i+=4) {if(value==="dark" ? Math.min(...pixels.subarray(i,i+3))>135 : Math.max(...pixels.subarray(i,i+3))<110) ink++; if(value==="dark" ? Math.max(...pixels.subarray(i,i+3))<160 : Math.min(...pixels.subarray(i,i+3))>160) fill++}
    assert.ok(ink>2 && fill>20, 'Readable native glyphs painted beneath a translucent mention surface in '+value)
  }
  await js('document.documentElement.dataset.theme='+JSON.stringify(theme))
  await key('Left'); await key('Left')
  assert.equal(await js(input + '.selectionStart'), 'literal @main.ts and '.length, 'Left traverses selected file atomically')
  await key('Delete')
  await until('!' + mark, 'Delete removes only the selected occurrence')
  assert.ok((await js(input + '.value')).includes('literal @main.ts'))
  await js(input + '.select()'); await insert('@sr')
  await until(options + ".some(el=>el.getAttribute('aria-label')==='Folder: src')", 'Folders selectable with an accessible kind')
  await key('Tab')
  await until(mark + "?.dataset.kind==='directory' && "+mark+"?.textContent==='@src'", 'Folder has its own badge with no trailing slash')
  // Clear Chat draft before switching view, leaving project association intact.
  await js(input + '.select()'); await key('Backspace')
  await selectView('Editor View', 'editor')
  await checkPadding('8px 11px')
  await js(input + '.focus()')
  await insert('target @src/main')
  await until(options + ".some(el=>el.getAttribute('aria-label')==='File: src/main.ts')", 'Editor project mention resolves')
  const pos = await js("(() => {const r=" + options + ".find(el=>el.getAttribute('aria-label')==='File: src/main.ts').getBoundingClientRect();return [r.left+12,r.top+r.height/2]})()")
  await mouse('mousePressed', ...pos, true); await mouse('mouseReleased', ...pos)
  await until(mark + "?.textContent==='@main.ts'", 'Pointer selection retains focus and highlight')
  const originalTab = await js("document.querySelector('[aria-label=\"Open chats\"] [data-active=true] [data-tab-id]').dataset.tabId")
  await click('New chat')
  await until(input + ".value === '' && !" + mark, 'New tab does not inherit bound mentions')
  await js("document.querySelector('[data-tab-id=" + JSON.stringify(originalTab) + "]').click()")
  await until(mark + "?.textContent === '@main.ts'", 'Editor tab restores its selected mention with the draft')

  await js(input + '.focus();' + input + '.setSelectionRange(0,0)')
  await insert(('wrapped source '.repeat(8) + '\n').repeat(15))
  await js(input + '.scrollTop=' + input + '.scrollHeight')
  await until("(() => {const t=" + input + ", b=" + mark + ".parentElement; return t.scrollTop>0 && Math.abs(b.scrollTop-t.scrollTop)<=1 && t.clientWidth===b.clientWidth && Math.abs(b.scrollHeight-t.scrollHeight)<=1})()", 'Overlay wraps and scrolls with native multiline field')
  await js(input + '.setSelectionRange('+input+'.value.length,'+input+'.value.length)')
  await insert('@src/main')
  await until(anchorMatches, 'Wrapped, internally scrolled Editor composer anchors popup to visible trigger')
  assert.deepEqual(errors, [])
  console.log('PASS: native Windows Chat + Editor file mentions, unassigned state, pointer/keyboard, draft isolation, exact selected ranges, multiline overlay and scroll geometry.')
}
