const assert = require('node:assert/strict')
const path = require('node:path')

// The harness supplies a production Electron window and disposable project/home.
// All provider traffic uses its synthetic OAuth and Responses fixtures.
module.exports = async ({ js, win, mouse, until, wait, click, clickText, pick, selectView, alpha, errors, holdRevert, advanceFooter }) => {
  const field = label => 'Array.from(document.querySelectorAll(' + JSON.stringify('textarea[aria-label="' + label + '"]') + ')).find(e=>e.getClientRects().length)'
  const main = field('Message'), edit = field('Edit message')
  const users = 'Array.from(document.querySelectorAll(\'[aria-label="You"]\')).filter(e=>e.getClientRects().length)'
  const assistants = 'Array.from(document.querySelectorAll(\'[aria-label="Assistant"]\')).filter(e=>e.getClientRects().length)'
  const revert = user => `document.querySelector('button[data-revert-turn="'+CSS.escape((${user}).dataset.turnId)+'"]')`
  const lastUser = users + '.at(-1)'
  const firstUser = users + '[0]'
  const visibleButton = label => 'Array.from(document.querySelectorAll(' + JSON.stringify('button[aria-label="' + label + '"]') + ')).find(e=>e.getClientRects().length)'
  const savedThreads = async () => (await js('window.tidecodeChatHistory.list()')).value
  const read = async id => (await js('window.tidecodeChatHistory.read(' + JSON.stringify(id) + ')')).value
  const matches = (expression, expected, message) => until(expression + '===' + JSON.stringify(expected), message)
  const marks = el => 'Array.from(' + el + '.querySelectorAll("mark[data-kind]")).map(m=>[m.textContent,m.dataset.kind])'
  const mentionMarks = [['@main.ts', 'file'], ['@src', 'directory']]
  const setText = async (target, value) => {
    await js(`(() => { const field=${target}; field.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,${JSON.stringify(value)}); field.setSelectionRange(field.value.length,field.value.length); field.dispatchEvent(new Event('input',{bubbles:true})) })()`)
    await wait(80)
  }
  const addMention = async (target, query, label) => {
    await js(target + '.focus();' + target + '.setSelectionRange(' + target + '.value.length,' + target + '.value.length)')
    let initialSide
    if (target===edit) {
      await win.webContents.insertText('@')
      await until("document.querySelector('[data-mention-picker]')?.dataset.side", 'Inline mention picker establishes its opening side')
      initialSide = await js("document.querySelector('[data-mention-picker]').dataset.side")
      assert.equal(initialSide,'below','An inline edit near the top has room to prefer below')
      await win.webContents.insertText(query.slice(1))
    } else await win.webContents.insertText(query)
    const option = 'document.querySelector(' + JSON.stringify('[role=option][aria-label="' + label + '"]') + ')'
    await until('!!' + option, 'Scoped picker locates ' + label)
    if (initialSide) assert.equal(await js("document.querySelector('[data-mention-picker]').dataset.side"), initialSide, 'Typing and changed result count keep the inline popup side')
    await js(option + '.click()')
    await wait(80)
  }
  const bindBoth = async (target, prefix) => {
    await setText(target,prefix)
    await addMention(target,'@src/main','File: src/main.ts')
    await addMention(target,'@sr','Folder: src')
  }
  const send = async () => {
    await click('Send message')
    await until('!!' + visibleButton('Stop response'), 'Send starts a generation')
  }
  const awaitDone = () => until('!!' + visibleButton('Send message') + ' && !' + visibleButton('Stop response'),'Generation reaches terminal state',120)
  const newThread = async () => {
    await click('New chat')
    if (await js(`!!document.querySelector('[data-command-id="choose-project"]')`)) {
      await clickText('[data-command-id]','New thread in...')
      await clickText('[data-command-id]','Alpha')
    }
    await until('!!' + main + ' && ' + users + '.length===0','New thread has its own empty message list')
  }
  const hoverRevert = async target => {
    await until('!!' + revert(target),'Each turn has its Revert action')
    const owner = revert(target) + '.closest("article")'
    assert.equal(await js(owner + '.getAttribute("aria-label")'),'Assistant','Revert lives in the assistant turn footer')
    await js(revert(target) + '.scrollIntoView({block:"center"})')
    await wait(100)
    await mouse('mouseMoved',1,1)
    await until(`getComputedStyle(${revert(target)}.closest('[class*="responseActions"]')).opacity==='0'`,'Revert is hidden when not hovering')
    const rect = await js(owner + '.getBoundingClientRect().toJSON()')
    const button = await js(revert(target) + '.getBoundingClientRect().toJSON()')
    await mouse('mouseMoved',rect.left+rect.width/2,button.top+button.height/2)
    await until(`getComputedStyle(${revert(target)}.closest('[class*="responseActions"]')).opacity==='1'`,'Assistant turn hover reveals Revert')
    await wait(180) // Let the previous pointer's ghost hover transition settle.
    const baseStyle = await js(`(() => { const s=getComputedStyle(${revert(target)}); return {color:s.color, background:s.backgroundColor, shadow:s.boxShadow, transform:s.transform} })()`)
    await mouse('mouseMoved',button.left+button.width/2,button.top+button.height/2)
    try { await until(`getComputedStyle(${revert(target)}).color!==${JSON.stringify(baseStyle.color)}`,'Undo icon changes foreground on direct hover') }
    catch(error) { throw new Error(error.message+' '+JSON.stringify(await js(`(() => { const b=${revert(target)},r=b.getBoundingClientRect();return { hovered:b.matches(':hover'),hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,300),color:getComputedStyle(b).color,base:${JSON.stringify(baseStyle)},animations:b.getAnimations().map(a=>[a.playState,a.currentTime])} })()`))) }
    await js(`${revert(target)}.getAnimations().forEach(animation=>{if(Number.isFinite(animation.effect.getComputedTiming().endTime))animation.finish()})`)
    await until(`getComputedStyle(${revert(target)}).backgroundColor!==${JSON.stringify(baseStyle.background)}`,'Revert uses the same animated ghost hover as Copy')
    const hoverStyle = await js(`(() => { const s=getComputedStyle(${revert(target)}); return {background:s.backgroundColor,shadow:s.boxShadow,transform:s.transform} })()`)
    assert.notEqual(hoverStyle.background,baseStyle.background,'Revert uses the shared ghost-action hover background')
    assert.equal(hoverStyle.shadow,baseStyle.shadow); assert.equal(hoverStyle.transform,baseStyle.transform)
    await mouse('mousePressed',button.left+button.width/2,button.top+button.height/2,true)
    await mouse('mouseReleased',button.left+button.width/2,button.top+button.height/2)
  }
  const clickChatOutside=async()=>{
    const point=await js(`(()=>{const area=document.querySelector('[aria-label="Conversation"]'),r=area.getBoundingClientRect();for(const x of [r.left+18,r.right-18,r.left+r.width/2])for(const y of [r.bottom-16,r.top+16,r.top+r.height/2]){const el=document.elementFromPoint(x,y);if(el&&area.contains(el)&&!el.closest('form,button'))return {x,y}}})()`)
    assert.ok(point,'Blank chat point outside the inline editor')
    await mouse('mousePressed',point.x,point.y,true);await mouse('mouseReleased',point.x,point.y)
  }
  const awaitReasoning = async (verifyHover=true) => {
    const reasoning = assistants + '.at(-1)?.querySelector("[data-worked-steps] button")'
    await until('!!' + reasoning,'Actual provider reasoning has arrived',100)
    if (await js(reasoning+'.getAttribute("aria-expanded") === "false"')) await js(reasoning+'.click()')
    await until(assistants + '.at(-1)?.textContent.includes("Reviewing the request") && !' + assistants + '.at(-1)?.querySelector("[data-response-body]")?.textContent?.trim()','Nonempty reasoning without assistant answer',100)
    if (!verifyHover) return
    // The live reasoning row and the eventual text response share one
    // in-flow footer; hovering activity must expose its allowed actions.
    const owner=assistants+'.at(-1)'
    const actionRow=owner+`.querySelector('[class*="responseActions"]')`
    await js(reasoning+'.scrollIntoView({block:"center"})')
    await wait(80)
    const point=await js(reasoning+'.getBoundingClientRect().toJSON()')
    await mouse('mouseMoved',point.x+point.width/2,point.y+point.height/2)
    await until('!!'+actionRow+' && getComputedStyle('+actionRow+').opacity==="1"','Hovering Thinking reveals the message footer')
    assert.ok(await js(`(()=>{const article=${owner},row=${actionRow};return getComputedStyle(row).position==='static'&&Math.abs(article.getBoundingClientRect().bottom-row.getBoundingClientRect().bottom)<1})()`),'Live footer shares the exact bottom edge of the actual message')
    await mouse('mouseMoved',1,1)
  }

  await until('!!'+visibleButton('Settings'),'Chat view is ready')
  await click('Settings')
  await js(`[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(item=>item.textContent.startsWith('Providers')).click()`)
  await clickText('[aria-label="Settings content"] button','Continue with ChatGPT')
  await until("document.querySelector('[aria-label=\"Settings content\"]')?.innerText.includes('fixture@example.invalid')",'Synthetic OAuth completes')
  await clickText('dialog[open] button','Got it')
  await js(`[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(item=>item.textContent.startsWith('General')).click()`)
  await click('Back to app')
  if(process.argv.includes('--revert-footer-smoke-only')){
    const runFooter=async label=>{
      await setText(main,'EDIT footer fixture '+label)
      await send()
      const button=revert(lastUser), area=`document.querySelector('[aria-label="Conversation"]')`
      const geometry=()=>js(`(()=>{const area=${area},b=${button},article=b.closest('article'),row=b.parentElement,rect=b.getBoundingClientRect(),bounds=area.getBoundingClientRect();return {x:rect.x,y:rect.y,bottom:bounds.bottom-rect.bottom,overflow:area.scrollHeight-area.clientHeight,scrollTop:area.scrollTop,following:area.dataset.chatFollowing,position:getComputedStyle(row).position,gap:article.getBoundingClientRect().bottom-row.getBoundingClientRect().bottom}})()`)
      await until(`!!${button} && !!document.querySelector('[data-live-footer=true]')`,'Live footer reserved')
      const initial=await geometry()
      assert.equal(initial.overflow,0,label+' initial chat fits viewport')
      const check=async phase=>{
        await wait(150)
        const next=await geometry()
        assert.ok(Math.abs(next.x-initial.x)<1&&Math.abs(next.bottom-initial.bottom)<1,label+' '+phase+' footer stays at its anchored bottom: '+JSON.stringify({initial,next}))
        assert.equal(next.position,'static');assert.ok(Math.abs(next.gap)<1)
        return next
      }
      await advanceFooter();await until(`!!${assistants}.at(-1)?.querySelector('[data-worked-steps]')`,'Reasoning rendered');await check('reasoning')
      await advanceFooter();await until(`${assistants}.at(-1)?.textContent.includes('Short answer.')`,'Short answer rendered');await check('short text')
      await advanceFooter();await until(`${area}.scrollHeight>${area}.clientHeight+100`,'Long answer overflows');await check('overflowing text');await until(`${assistants}.at(-1)?.textContent.includes('FOOTER STREAM END')`,'Smoothed stream finishes painting',120);const long=await check('fully painted text');assert.ok(long.scrollTop>0)
      // Detached readers keep the ordinary in-flow footer rather than an overlay.
      await js(`${area}.dispatchEvent(new WheelEvent('wheel',{deltaY:-400,bubbles:true}));${area}.scrollTop-=200`)
      await until(`${area}.dataset.chatFollowing==='false' && !document.querySelector('[data-live-footer=true]')`,'Detached follow releases the reservation')
      await wait(150);const detached=await geometry();assert.ok(detached.y>long.y+100,JSON.stringify({detached,long}))
      await js(`${area}.scrollTop+=100`);await wait(100);const moved=await geometry();assert.ok(Math.abs((detached.y-moved.y)-(moved.scrollTop-detached.scrollTop))<1,JSON.stringify({detached,moved}))
      await advanceFooter();await awaitDone();assert.equal(await js("!!document.querySelector('[data-live-footer=true]')"),false)
      console.log('PASS: '+label+' Revert stable through spinner, reasoning, short and overflowing text; manual scroll remains attached to message.')
    }
    await runFooter('Chat View')
    await selectView('Editor View','editor');await click('Projects');await pick(alpha)
    await runFooter('Editor View')
    assert.deepEqual(errors,[])
    return
  }
  // Stop before any assistant activity restores the unsent standalone draft.
  const silent = 'EDIT hold silent standalone'
  await setText(main,silent)
  await send()
  await click('Stop response')
  await awaitDone()
  await matches(main+'.value',silent,'Early Stop returns the original standalone draft')
  assert.equal(await js(users+'.length'),0)
  assert.equal((await savedThreads()).length,0)
  // Standalone Chat View Stop retains the first reasoning-only turn.
  await setText(main,'EDIT hold early standalone')
  await send()
  await awaitReasoning()
  await click('Stop response')
  await awaitDone()
  await matches(main+'.value','','Standalone Stop leaves the composer empty')
  const standalone=(await savedThreads())[0]
  assert.equal((await read(standalone.id)).at(-1).live.status,'cancelled')
  assert.equal(await js(users+'.length'),1,'Stopped first turn remains visible')
  // Stopping an unstarted follow-up leaves the earlier saved response intact.
  const existing=await read(standalone.id)
  await setText(main,'EDIT hold silent follow-up')
  await send()
  await click('Stop response')
  await awaitDone()
  await matches(main+'.value','EDIT hold silent follow-up','Early Stop restores an existing-thread draft')
  assert.deepEqual(await read(standalone.id),existing)
  // Remove only this disposable standalone fixture so project-scoped tests
  // start with an empty project rather than inheriting its unassigned thread.
  assert.ok((await js('window.tidecodeChatHistory.update('+JSON.stringify(standalone.id)+',{archived:true})')).ok)
  assert.ok((await js('window.tidecodeChatHistory.deleteArchived('+JSON.stringify(standalone.id)+')')).ok)
  await win.webContents.reload()
  await until('!!'+main,'Blank standalone composer after fixture cleanup')
  await selectView('Editor View','editor')
  await click('Projects')
  await pick(alpha)

  // An empty editor tab recovers its draft and mentions on early Stop.
  await bindBoth(main,'EDIT hold silent editor ')
  const silentEditor=await js(main+'.value')
  await send()
  await click('Stop response')
  await awaitDone()
  await matches(main+'.value',silentEditor,'Early Stop restores the editor draft')
  assert.deepEqual(await js(marks(main+'.parentElement')),mentionMarks)
  assert.equal(await js(users+'.length'),0)
  assert.equal((await savedThreads()).length,0)
  console.log('PASS: early Stop restores standalone, existing-thread and Editor drafts including mentions; reasoning-only responses stay saved.')
  if(process.argv.includes('--early-stop-only'))return

  // Editor Stop during reasoning must retain the sent message and partial work.
  const pending = 'EDIT hold early literal @main.ts '
  await bindBoth(main,pending)
  const original = await js(main+'.value')
  await send()
  await awaitReasoning()
  const previewTurn=await js(lastUser+'.dataset.turnId')
  await js(lastUser+'.querySelector("[data-user-surface]").click()')
  await until('!!'+edit,'Clicking user bubble opens a non-destructive inline draft')
  assert.equal(await js('!!'+visibleButton('Stop response')),true,'Opening edit preview does not stop live generation')
  assert.ok(await js(`!!document.querySelector('button[data-revert-turn="${previewTurn}"]')`),'Revert stays in its original action row while editing')
  await js("document.querySelector('[aria-label=\x22Explorer background\x22]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}))")
  assert.equal(await js('!!'+edit),true,'Other workspace panels do not dismiss the edit preview')
  await clickChatOutside()
  await until('!'+edit,'Outside click within the chat dismisses only the preview')
  assert.equal(await js('!!'+visibleButton('Stop response')),true,'Generation continues after editing is cancelled')
  await click('Stop response')
  await awaitDone()
  await matches(main+'.value','','Editor Stop leaves the composer empty')
  assert.deepEqual(await js(marks(lastUser)),mentionMarks)
  const stoppedCount=(await savedThreads()).length
  assert.equal((await read((await savedThreads())[0].id)).at(-1).live.status,'cancelled')
  assert.equal(await js(users+'.length'),1)

  // A later Revert must not remove the older reasoning-only turn's action
  // footer during the asynchronous preparation, before the editor opens.
  await setText(main,'EDIT second turn layout')
  await send()
  await awaitDone()
  await until(users+'.length===2','Second message follows the stopped first message')
  await js(revert(lastUser)+'.scrollIntoView({block:"center"})')
  await wait(100)
  const previousFooter=revert(firstUser)+`.closest('[class*="responseActions"]')`
  const priorPositions=`(()=>{const r=${previousFooter},u=${lastUser};return {footerTop:r.getBoundingClientRect().top,footerHeight:r.getBoundingClientRect().height,userTop:u.getBoundingClientRect().top}})()`
  const beforeLayout=await js(priorPositions)
  const releaseRevert=holdRevert()
  try {
    const point=await js(revert(lastUser)+'.getBoundingClientRect().toJSON()')
    const x=point.x+point.width/2,y=point.y+point.height/2
    await mouse('mouseMoved',x,y)
    await mouse('mousePressed',x,y,true)
    await mouse('mouseReleased',x,y)
    await until(revert(firstUser)+'.disabled && '+revert(lastUser)+'.disabled','Existing action slots remain disabled during preparation')
    assert.deepEqual(await js(priorPositions),beforeLayout,'A pending second-turn Revert does not remove the previous footer or move the selected message')
    assert.equal(await js('!!'+edit),false,'Editor does not open before the workspace preview finishes')
  } finally { releaseRevert() }
  await until('!!'+edit,'Second-turn Revert opens its own inline composer')
  await clickChatOutside()
  await until('!'+edit,'Cancel restores the second turn without truncating history')
  assert.equal(await js(users+'.length'),2)

  // Explicit early Revert still returns the exact draft.
  await newThread()
  await bindBoth(main,pending)
  await send()
  await awaitReasoning()
  await hoverRevert(lastUser)
  await awaitDone()
  await matches(main+'.value',original,'Pending Revert restores original draft to main composer')
  assert.equal(await js('!!'+edit),false,'Pending Revert must not open inline edit')
  assert.equal((await savedThreads()).length,stoppedCount)
  assert.deepEqual(await js(marks(main+'.parentElement')),mentionMarks)

  // Completed bound references remain distinguished from manually typed @text.
  await bindBoth(main,'EDIT original literal @main.ts ')
  await send()
  const workingStatus = assistants + `.at(-1)?.querySelector('[aria-label="Assistant is working"]')`
  await until('!!' + workingStatus, 'Pre-reasoning loading status is visible')
  assert.equal(await js('getComputedStyle(' + workingStatus + ').userSelect'),'none','Animated loading text cannot be selected')
  await awaitReasoning(false)
  assert.equal(await js('getComputedStyle(' + assistants + '.at(-1).querySelector("[data-worked-steps] button")).userSelect'),'none','Thinking control cannot be selected')
  assert.notEqual(await js('getComputedStyle(' + assistants + '.at(-1).querySelector("[data-worked-steps] strong")).userSelect'),'none','Reasoning content remains selectable')
  await awaitDone()
  assert.notEqual(await js('getComputedStyle(' + assistants + '.at(-1).querySelector("[data-response-body]")).userSelect'),'none','Final answer remains selectable')
  assert.deepEqual(await js(marks(lastUser)),mentionMarks)
  const [thread] = await savedThreads()
  const originalMessages = await read(thread.id)
  assert.equal(originalMessages.length,2)
  const absoluteReferences = '@' + path.join(alpha,'src','main.ts') + ' @' + path.join(alpha,'src')
  assert.equal(originalMessages[0].text,'EDIT original literal @main.ts ' + absoluteReferences)
  assert.ok(!(await js(lastUser+'.innerText')).includes(alpha),'Rendered bubble uses compact labels rather than expanded absolute paths')
  assert.deepEqual(originalMessages[0].draft.mentions.map(m=>[m.label,m.kind,m.path]),[
    ['@main.ts','file','src/main.ts'],['@src','directory','src'],
  ])
  await setText(main,'EDIT following turn')
  await send()
  await awaitDone()
  assert.equal((await read(thread.id)).length,4)

  // Reload real saved chat and open from History to prove marks are durable.
  await win.webContents.reload()
  await until('!!'+visibleButton('Chat history'),'Editor restored after renderer reload')
  await click('Chat history')
  await until(`!!document.querySelector('[data-command-id^="thread-"]')`,'Persisted thread appears in History')
  await js(`document.querySelector('[data-command-id^="thread-"]').click()`)
  await until(users+'.length===2','Saved chat bodies restored')
  assert.deepEqual(await js(marks(firstUser)),mentionMarks)
  assert.ok(!(await js(firstUser+'.innerText')).includes(alpha),'Reload renders compact labels, never expanded paths')
  assert.equal(await js('!!'+edit),false,'Restored history renders read-only user bubbles')
  const beforeCancel = await read(thread.id)
  await hoverRevert(firstUser)
  await until('!!'+edit,'Completed message opens inline editor')
  assert.ok((await js(edit+'.value')).includes('literal @main.ts'))
  assert.deepEqual(await js(marks(edit+'.parentElement')),mentionMarks)
  await mouse('mouseMoved',1,1)
  await wait(160) // Inline editor and scroll position settle before measuring the hover target.
  const indicator = await js(edit+'.closest("form").querySelector("[data-context-indicator]").getBoundingClientRect().toJSON()')
  await mouse('mouseMoved',indicator.x+indicator.width/2,indicator.y+indicator.height/2)
  const contextTooltip = "Array.from(document.querySelectorAll('[role=tooltip]:popover-open')).find(t=>t.querySelector('[data-context-breakdown]'))"
  await until(contextTooltip+"?.dataset.side==='bottom' && "+contextTooltip+"?.dataset.ssPlacement==='bottom'",'Inline context tooltip requests and uses bottom placement when it fits')
  assert.equal(await js('!!'+visibleButton('Cancel edit')),false,'Inline editor has no Cancel button')
  await clickChatOutside()
  await until('!'+edit,'Click outside cancels inline edit and restores original user bubble')
  assert.deepEqual(await js(marks(firstUser)),mentionMarks)
  assert.deepEqual(await read(thread.id),beforeCancel,'Cancel makes no durable changes')
  await hoverRevert(firstUser)
  await until('!!'+edit,'Inline editor can be reopened after outside cancellation')
  await js(edit+'.focus()')
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
  win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})
  await until('!'+edit,'Escape cancels inline edit')

  // Submitting an edited turn first requests confirmation and does not mutate
  // the stored transcript until accepted. Subsequent turns are then discarded.
  await hoverRevert(firstUser)
  await until('!!'+edit,'Open retained message again')
  await bindBoth(edit,'EDIT replacement ')
  await click('Send edited message')
  await until('!!document.querySelector(\'[role=alertdialog]\')','Destructive replacement requires explicit confirmation')
  assert.deepEqual(await read(thread.id),beforeCancel,'Confirmation precedes database truncation')
  await clickText('[role=alertdialog] button','Cancel')
  await until('!document.querySelector(\'[role=alertdialog]\') && !!'+edit,'Cancelling confirmation keeps inline edit')
  assert.deepEqual(await read(thread.id),beforeCancel,'Cancelled confirmation leaves durable transcript unchanged')
  await click('Send edited message')
  await clickText('[role=alertdialog] button','Replace and send')
  await until('!!'+visibleButton('Stop response'),'Confirmed edit begins replacement generation')
  await awaitDone()
  await until(users+'.length===1','Confirmed replacement removes subsequent turns')
  const replaced = await read(thread.id)
  assert.equal(replaced.length,2)
  assert.equal(replaced[0].text,'EDIT replacement ' + absoluteReferences)
  assert.deepEqual(await js(marks(firstUser)),mentionMarks)

  // Existing-thread Stop retains the reasoning-only tail.
  await bindBoth(main,pending)
  await send()
  await awaitReasoning()
  await click('Stop response')
  await awaitDone()
  await matches(main+'.value','','Existing-thread Stop leaves draft empty')
  const stopped=await read(thread.id)
  assert.deepEqual(stopped.slice(0,2),replaced,'Prior messages stay intact')
  assert.equal(stopped.length,4)
  assert.equal(stopped.at(-1).live.status,'cancelled')
  await setText(main,'EDIT hold partial')
  await send()
  await until(assistants+'.at(-1)?.querySelector("[data-response-body]")?.textContent.includes("Hello from ChatGPT")','Actual assistant answer starts')
  await click('Stop response')
  await awaitDone()
  const partial = await read(thread.id)
  assert.equal(partial.length,6)
  assert.equal(partial.at(-1).live.status,'cancelled')
  assert.ok(partial.at(-1).text.includes('Hello from ChatGPT'))
  assert.equal(await js(main+'.value'),'','Partial response Stop retains turn rather than restoring draft')

  // The newest user message can be edited near the lower end of the viewport.
  // Move that inline textarea close to the scroll viewport's bottom, then open
  // @ while the small window cannot fit a full list below the trigger.
  await js(revert(lastUser)+'.click()')
  await until('!!'+edit,'A retained stopped partial turn can be edited normally')
  await setText(edit,'Near bottom ')
  win.setSize(1280,480)
  await wait(250)
  const conversation = "document.querySelector('[aria-label=Conversation]')"
  await js(`(() => { const scroller=${conversation}, field=${edit}; field.focus(); field.setSelectionRange(field.value.length,field.value.length); scroller.scrollTop += field.getBoundingClientRect().top-(scroller.getBoundingClientRect().bottom-50) })()`)
  await wait(120)
  const actionScroll=await js(`(()=>{const area=${conversation},article=[...area.querySelectorAll('article[aria-label="Assistant"]')].at(-1),row=article.querySelector('[class*="responseActions"]');if(!row)return null;const initial=area.scrollTop,before=row.getBoundingClientRect().top,articleBefore=article.getBoundingClientRect().bottom;area.scrollTop=initial>30?initial-30:initial+30;const delta=area.scrollTop-initial,after=row.getBoundingClientRect().top,articleAfter=article.getBoundingClientRect().bottom;area.scrollTop=initial;return {delta,shift:after-before,anchor:articleAfter-articleBefore}})()`)
  assert.ok(actionScroll&&Math.abs(actionScroll.delta)>1&&Math.abs(actionScroll.shift+actionScroll.delta)<1&&Math.abs(actionScroll.anchor-actionScroll.shift)<1,'Response footer scrolls with the actual article: '+JSON.stringify(actionScroll))
  const anchorRoom = await js(`(() => { const field=${edit}, rect=field.getBoundingClientRect(); return {below:innerHeight-rect.bottom, above:rect.top, vh:innerHeight} })()`)
  assert.ok(anchorRoom.above>anchorRoom.below && anchorRoom.below<Math.min(216,anchorRoom.vh*.33)+34,'Fixture positions inline edit near the bottom: '+JSON.stringify(anchorRoom))
  await win.webContents.insertText('@')
  await until("document.querySelector('[data-mention-picker]')?.dataset.side==='above'",'Inline picker flips above when viewport lacks space below')
  await win.webContents.insertText('src/main')
  await until("!!document.querySelector('[role=option][aria-label=\"File: src/main.ts\"]')",'Narrow above-open picker to one file')
  assert.equal(await js("document.querySelector('[data-mention-picker]').dataset.side"),'above','Above-open picker does not flip below as the list shrinks')
  await js("document.querySelector('[role=option][aria-label=\"File: src/main.ts\"]').click()")
  await until('!!'+edit,'Selecting from portal does not cancel inline edit')
  win.setSize(1280,800)
  await wait(150)
  await clickChatOutside()
  await until('!'+edit,'Discard near-bottom test edit')
  assert.deepEqual(await read(thread.id),partial,'Popup placement and dismissal do not modify retained turn')
  assert.ok(await js(`(() => { const form=(${main}).closest('form'); const picker=form.querySelector('input[type="file"][accept*="image"]'); const buttons=form.querySelectorAll('button[aria-label="Attach images"]'); return picker?.multiple && buttons.length===1 && !buttons[0].disabled })()`),'Composer retains one functional image attachment action')

  const currentTab = () => js(`document.querySelector('[aria-label="Open chats"] [data-active=true] [data-tab-id]').dataset.tabId`)
  const selectTab = id => js(`document.querySelector('[data-tab-id=' + JSON.stringify(${JSON.stringify(id)}) + ']').click()`)
  const originalTab = await currentTab()
  await newThread()
  assert.equal(await js(main+'.value'),'','New tab does not inherit the stopped thread')
  const otherTab = await currentTab()
  await setText(main,'Unrelated tab draft')
  await selectTab(originalTab)
  await until(users+'.length===3','Return to the existing chat')
  await bindBoth(main,pending)
  await send()
  await awaitReasoning()
  await setText(main,'Newer composer draft ')
  await addMention(main,'@sr','Folder: src')
  const newer = await js(main+'.value')
  // Queue navigation immediately after Stop, before terminal IPC completion.
  await js(visibleButton('Stop response')+'.click();document.querySelector('+JSON.stringify('[data-tab-id="'+otherTab+'"]')+').click()')
  await matches(main+'.value','Unrelated tab draft','Stop must not replace another active tab draft')
  await wait(300)
  assert.equal(await currentTab(),otherTab,'Terminal Stop must not change selected tab')
  await selectTab(originalTab)
  await awaitDone()
  await matches(main+'.value',newer,'Stop preserves the newly typed input without reinserting the sent message')
  assert.deepEqual(await js(marks(main+'.parentElement')),[['@src','directory']])
  const afterStop=await read(thread.id)
  assert.deepEqual(afterStop.slice(0,6),partial)
  assert.equal(afterStop.length,8)
  assert.equal(afterStop.at(-1).live.status,'cancelled')
  assert.deepEqual(errors,[])
  console.log('PASS: durable bound user mentions, confirmed inline replacement, cancelled edit, retained Stop and explicit early Revert with reasoning, retained partial turn, and isolated Editor drafts in Windows Electron')
}
