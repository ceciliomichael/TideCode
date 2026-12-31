const {wrap,addSection,updateSection,addPatch,updatePatch,pythonPatchCall}=require('./patch-fixtures.cjs')
const { app, BrowserWindow, clipboard, dialog, ipcMain, shell, nativeImage } = require('electron')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
// Provider-visible output is Markdown; inspect metadata without relying on the
// storage / sandbox JSON representation.
const markdownValues=(text,name)=>text.split('\n').filter(line=>line.startsWith('- '+name+': ')).map(line=>JSON.parse(line.slice(name.length+4)))
const markdownValue=(text,name)=>markdownValues(text,name)[0]
delete process.env.VITE_DEV_SERVER_URL
const tempRoot = realpathSync(tmpdir())
const temp = mkdtempSync(path.join(tempRoot, 'tidecode-workspace-'))
const home = path.join(temp, 'home')
const profile = path.join(temp, 'profile')
mkdirSync(home)
mkdirSync(profile)
app.setPath('home', home)
app.setPath('userData', profile)

function makeProject(relative, source) {
  const root = path.join(temp, relative)
  mkdirSync(path.join(root, 'src'), { recursive: true })
  writeFileSync(path.join(root, 'src/main.ts'), source)
  return root
}

const alpha = makeProject('Alpha', 'const answer = 42;')
const beta = makeProject('Beta', 'const answer = 73;')
const twin = makeProject('nested/Alpha', '')
const simulatedBin = path.join(temp, 'recycle-fixture')
mkdirSync(simulatedBin)
const largeDirectory = path.join(alpha, 'many-files')
mkdirSync(largeDirectory)
mkdirSync(path.join(alpha, 'transfer-target'))
const iconDirectory = path.join(alpha, 'icon-cases')
mkdirSync(iconDirectory)
mkdirSync(path.join(iconDirectory, 'sibling-folder'))
const longWorkspaceName = 'very-long-workspace-file-name-'.repeat(4) + 'example.ts'
const iconCases = {
  '.env': 'env', '.env copy 1': 'env', 'env copy 1': 'env', '.ENV.local': 'env', 'backup.env.production.json': 'env',
  '.envoy': 'file', 'envoy copy 1': 'file', 'notes.TS copy 1': 'ts', 'settings.json (1)': 'json',
  'notes.ts copy 1.JSON': 'json', '.gitignore': 'gitignore', 'DOCKERFILE': 'dockerfile', 'Makefile': 'makefile',
  'report.qwerty': 'file', 'archive.tar.gz': 'gz', [longWorkspaceName]: 'ts',
  'notes.ts': 'ts', 'gyp.ts': 'ts', '.env.example': 'env',
  '.dockerignore': 'dockerfile', 'Dockerfile.dev': 'dockerfile', 'compose.prod.yml': 'dockerfile',
  'tsconfig.app.tsbuildinfo': 'ts', '.tsbuildinfo': 'ts', 'tsconfig.node.json': 'ts',
  'package.json': 'node', 'package-lock.json': 'npm', 'pnpm-lock.yaml': 'pnpm',
  'bun.lockb': 'bun', 'yarn.lock': 'yarn', 'go.mod': 'gomod', 'Cargo.lock': 'rs',
  '.editorconfig': 'editorconfig', 'vite.config.ts': 'vite', '.prettierrc.json': 'prettier',
  'unrelated.config.ts': 'ts', 'backup.dockerignore.txt': 'txt',
  'output.js.map': 'map', 'theme.css.map': 'map', '.map': 'map', 'build.mts': 'mts', 'config.cts': 'cts',
  'copy.MTS (1)': 'mts', 'settings.json5': 'json5', 'events.ndjson': 'ndjson', 'notes.markdown': 'markdown',
  'config.properties': 'properties', 'protocol.proto': 'proto', 'page.astro': 'astro', 'module.cljs': 'cljs', 'template.hbs': 'hbs',
  'terrain.wgsl': 'wgsl', 'audio.m4a': 'm4a', 'workbook.xlsm': 'xlsm', 'compressed.tar.zst': 'zst', 'src.mts.backup': 'file',
}
for (const filename of Object.keys(iconCases)) writeFileSync(path.join(iconDirectory, filename), '')
writeFileSync(path.join(alpha, 'src/move-me.txt'), 'drag destination fixture')
const longBreadcrumbName = 'long-editor-breadcrumb-segment-'.repeat(5) + 'preview.md'
writeFileSync(path.join(alpha, 'src', longBreadcrumbName), '# Long breadcrumb fixture')
const cacheFixture = Array.from({ length: 140 }, (_, index) => 'const cached' + index + ' = ' + index + ';').join('\n') + '\n// retained tab comment'
writeFileSync(path.join(alpha, 'src/cache-a.ts'), cacheFixture)
writeFileSync(path.join(alpha, 'src/cache-b.ts'), 'const otherCachedFile = true;')
const foldingSource = 'function demo() {\n    if (true) {\n        const foldTarget = 42;\n        return foldTarget;\n    }\n    return 0;\n}\nconst stillVisible = demo();'
writeFileSync(path.join(alpha, 'src/folding.ts'), foldingSource)
writeFileSync(path.join(alpha, 'src/.env'), '# fixture comment\nDOT_SAMPLE_KEY=sample-value\n')
writeFileSync(path.join(alpha, 'src/.env.local'), '# Sample only\nEXAMPLE_COLOR="blue"\n')
writeFileSync(path.join(alpha, 'src/syntax-sample.toml'), '# Sample only\n[settings]\ncolor = "blue"\n')
const imageFixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRaoAAAAASUVORK5CYII=', 'base64')
writeFileSync(path.join(alpha, 'src/preview.png'), process.argv.includes('--workspace-mentions-only') ? nativeImage.createFromBitmap(Buffer.alloc(64*64*4,255),{width:64,height:64}).toPNG() : imageFixture)
writeFileSync(path.join(alpha, 'src/bad.png'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
writeFileSync(path.join(alpha, 'src/preview.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12"><rect id="fixture-svg-shape" width="16" height="12" fill="green"/></svg>')
writeFileSync(path.join(alpha, 'src/second.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="18"/>')
writeFileSync(path.join(alpha, 'outside.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>')
mkdirSync(path.join(alpha, 'src/nested-svg'))
writeFileSync(path.join(alpha, 'src/nested-svg/inside.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"/>')
writeFileSync(path.join(alpha, 'src/preview.md'), '# Preview fixture\n\n- One\n- Two\n\n<img id="fixture-raw-html">\n\n![Remote fixture](https://example.invalid/image.png)')
writeFileSync(path.join(alpha, 'src/too-large.png'), Buffer.alloc(12 * 1024 * 1024 + 1))
writeFileSync(path.join(alpha, 'src/stale.txt'), 'selected source fixture')
writeFileSync(path.join(alpha, 'src/format.txt'), '\uFEFFfirst\r\nsecond\r\n')
writeFileSync(path.join(alpha, 'src/conflict.txt'), 'before conflict')
writeFileSync(path.join(alpha, 'src/mixed.txt'), 'first\r\nsecond\n')
writeFileSync(path.join(alpha, 'src/legacy-cr.txt'), '\uFEFFfirst\rsecond\r')
writeFileSync(path.join(alpha, 'src/first-edit.txt'), 'first base')
writeFileSync(path.join(alpha, 'src/second-edit.txt'), 'second base')
writeFileSync(path.join(alpha, 'src/deleted-edit.txt'), 'deletion base')
writeFileSync(path.join(alpha, 'src/rename-clean.txt'), 'preserve the clean editor tab')
writeFileSync(path.join(alpha, 'src/rename-stale.txt'), 'original rename bytes')
writeFileSync(path.join(alpha, 'src/name-taken.txt'), 'keep this name untouched')
writeFileSync(path.join(alpha, 'src/recycle-me.txt'), 'recycle fixture contents')
writeFileSync(path.join(alpha, 'src/recycle-refused.txt'), 'not recyclable fixture contents')
writeFileSync(path.join(alpha, 'src/recycle-stale.txt'), 'replaced during confirmation')
writeFileSync(path.join(alpha, 'scroll-fixture.txt'), Array.from({ length: 250 }, (_, index) => 'line ' + index).join('\n'))
const crashFolder = path.join(alpha, 'src', '.tidecode-save-' + createHash('sha256').update('interrupted.txt').digest('hex').slice(0, 24))
mkdirSync(crashFolder)
writeFileSync(path.join(crashFolder, 'original.txt'), 'interrupted original')
writeFileSync(path.join(crashFolder, 'edited.txt'), 'interrupted edit')
for (let index = 0; index < 520; index++) writeFileSync(path.join(largeDirectory, `${index}.txt`), '')
writeFileSync(path.join(largeDirectory, 'zzz-last.txt'), 'last directory entry')
writeFileSync(path.join(alpha, 'src/binary.dat'), Buffer.from([0, 17, 2]))
writeFileSync(path.join(alpha, 'src/another-binary.dat'), Buffer.from([0, 21, 3]))
writeFileSync(path.join(alpha, 'src/large.txt'), 'largePreviewStartsHere\n' + ('sample text '.repeat(8) + '\n').repeat(22000))
symlinkSync(path.join(beta, 'src'), path.join(alpha, 'linked-folder'), 'junction')
const catalog = path.join(home, '.tidecode/projects.json')
const folderPicks = []
const directoryRequests = []
const watchRequests = []
const stoppedSubscriptions = []
let copiedText = ''
clipboard.writeText = value => { copiedText = value }
// Fixture-only clipboard adapter exercises the real CF_HDROP decoder/paste
// IPC without replacing Michael's active system clipboard.
const nativeExplorerTransferSmoke=process.argv.includes('--native-explorer-transfer-only')
const nativeClipboardFixture=new Map()
const clipboardMarker='web application/x.tidecode-explorer-selection'
if(nativeExplorerTransferSmoke){
  clipboard.read=async()=>[{types:[...nativeClipboardFixture.keys()],getType:async type=>nativeClipboardFixture.get(type)}]
  clipboard.write=async items=>{nativeClipboardFixture.clear();for(const item of items)for(const type of item.types)nativeClipboardFixture.set(type,await item.getType(type))}
}

const simulatedRecycles = []
let recyclePowerShellLaunches = 0
if (process.argv.includes('--explorer-mutation-only')) {
  const childProcess = require('node:child_process')
  const invoke = childProcess.execFile
  childProcess.execFile = function (executable, ...args) {
    if (/powershell\.exe$/i.test(executable)) recyclePowerShellLaunches++
    return invoke.call(this, executable, ...args)
  }
}
shell.trashItem = async filename => {
  const absolute = realpathSync(filename)
  if(process.argv.includes('--code-mutation-only')){
    const name=path.basename(absolute)
    if(/^snapshot-[abc]\.txt$/.test(name)&&absolute===path.join(realpathSync(alpha),'src',name)){
      const content=readFileSync(absolute,'utf8')
      assert.ok(content==='A '+name||content==='B '+name)
      return renameSync(absolute,path.join(simulatedBin,content[0]+'-'+name))
    }
    if(absolute===path.join(realpathSync(alpha),'src','main.ts')){
      assert.equal(readFileSync(absolute,'utf8'),'const answer = 99;')
      return renameSync(absolute,path.join(simulatedBin,'redo-displaced-main.ts'))
    }
    assert.equal(absolute,path.join(realpathSync(alpha),'src','ai-created.txt'))
    return renameSync(absolute,path.join(simulatedBin,'ai-created.txt'))
  }
  if (process.argv.includes('--source-control-only')) {
    assert.equal(absolute, path.join(realpathSync(path.join(temp, 'GitProject')), '-literal.txt'))
    return renameSync(absolute, path.join(simulatedBin, '-literal.txt'))
  }
  const relative = path.relative(realpathSync(alpha), absolute)
  assert.ok(relative.startsWith('src' + path.sep) && !path.isAbsolute(relative) && !relative.split(path.sep).includes('..'))
  const name = path.basename(absolute)
  simulatedRecycles.push(name)
  if (name === 'recycle-refused.txt') throw new Error('Synthetic Recycle Bin denial')
  if (process.argv.includes('--explorer-mutation-only') || process.argv.includes('--explorer-undo-only')) assert.match(name, /^quick-\d+\.md$/)
  else if(process.argv.includes('--explorer-multi-only')) assert.match(name,/^multi-(?:a|b|partial)\.txt$|^multi-folder$/)
  else assert.equal(name, 'recycle-me.txt')
  const restoreTarget = path.join(simulatedBin, name)
  assert.ok(!existsSync(restoreTarget))
  renameSync(absolute, restoreTarget)
}
let commitActionHold, rejectCommitAction = false, receivedCommitAction = 0
let sidebarGitReads = 0
let sidebarGitCompleted = 0
let sidebarSearchReads = 0
let sidebarSnapshotHold
let directoryHold
let creationAckHold
let creationRelistSeen
let historyListHold
let revertPreviewHold
let attachmentHoverHold
let attachmentHoverRequests=0
let modelRefreshHold
let rejectNextRedo=false
let documentReads = 0
let holdImage
let workspaceImageReads=0
let delayPreview = false
let releasePreview
let delaySave = false
let releaseSave
let delayRename = false
let releaseRename
let renameRequests = 0
let delayRecycle = false
let releaseRecycle
const explorerReplies = new Map()
dialog.showOpenDialog = async (owner, options) => {
  assert.ok(owner instanceof BrowserWindow, 'Native picker must be parented to TideCode')
  assert.deepEqual(options.properties, ['openDirectory'])
  assert.ok(folderPicks.length, 'Unexpected extra native folder chooser')
  const folder = folderPicks.shift()
  return { canceled: !folder, filePaths: folder ? [folder] : [] }
}
const register = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, listener) => register(channel, async (event, ...args) => {
  if (channel === 'tidecode:projects:git-action' && args[1]?.kind === 'commit' && commitActionHold) {
    receivedCommitAction++
    await commitActionHold
    if (rejectCommitAction) return {ok:false,message:'Synthetic commit refusal'}
  }
  if (channel === 'tidecode:chat:list' && historyListHold) await historyListHold
  if (channel === 'tidecode:ai:preview-revert' && revertPreviewHold) await revertPreviewHold
  if(channel==='tidecode:chat:attachment-preview'){attachmentHoverRequests++;if(attachmentHoverHold)await attachmentHoverHold}
  if(channel==='tidecode:ai:redo-revert'&&rejectNextRedo){rejectNextRedo=false;return {ok:false,message:'Synthetic redo refusal'}}
  if (channel === 'tidecode:ai:start' && process.argv.includes('--code-mutation-only') && args[0]?.text==='Notification fixture') {
    return {ok:false,message:'Resolve the pending workspace revert before sending another message.'}
  }
  if (channel === 'tidecode:projects:directory') {
    directoryRequests.push(args)
    if (args[1] === 'src' && directoryHold) await directoryHold
  }
  if (channel === 'tidecode:projects:document') documentReads++
  if (channel === 'tidecode:projects:search') sidebarSearchReads++
  if (channel === 'tidecode:projects:git-snapshot') {
    sidebarGitReads++
    if (sidebarSnapshotHold) await sidebarSnapshotHold
  }
  if (channel === 'tidecode:projects:watch') watchRequests.push(args)
  if (channel === 'tidecode:projects:unwatch') stoppedSubscriptions.push(args[0])
  if (channel === 'tidecode:projects:save-document' && delaySave) {
    delaySave = false
    await new Promise(resolve => { releaseSave = resolve })
  }
  if (channel === 'tidecode:projects:rename-file') {
    renameRequests++
    if (delayRename) {
      delayRename = false
      await new Promise(resolve => { releaseRename = resolve })
    }
  }
  if (channel === 'tidecode:projects:recycle-file' && delayRecycle) {
    delayRecycle = false
    await new Promise(resolve => { releaseRecycle = resolve })
  }
  const result = await listener(event, ...args)
  if (channel === 'tidecode:projects:create-entry' && creationAckHold) await creationAckHold.promise
  if (channel === 'tidecode:projects:directory' && creationAckHold && args[1] === 'src' &&
      result.ok && result.value.entries.some(entry => entry.name === creationAckHold.name)) creationRelistSeen = true
  if (['tidecode:projects:recycle-file', 'tidecode:projects:undo-recycle', 'tidecode:projects:undo-recycle-entries', 'tidecode:projects:transfer', 'tidecode:projects:transfer-entries', 'tidecode:projects:recycle-entries', 'tidecode:projects:capture-entries', 'tidecode:projects:rename-file'].includes(channel)) {
    explorerReplies.set(channel, { count: (explorerReplies.get(channel)?.count ?? 0) + 1, result })
  }
  if (channel === 'tidecode:projects:git-snapshot') sidebarGitCompleted++
  if(channel==='tidecode:projects:image'){workspaceImageReads++;if(holdImage)await holdImage}
  if (channel === 'tidecode:projects:document' && delayPreview) {
    delayPreview = false
    await new Promise(resolve => { releasePreview = resolve })
  }
  return result
})
app.whenReady().then(async () => {
  const terminalSmoke=process.argv.includes('--ai-terminal-only')
  const terminalRequests=[]
  let persistentTerminalId
  const contextRevertSmoke=process.argv.includes('--revert-context-only')
  const serviceTierSmoke=process.argv.includes('--service-tier-only')
  let releaseTierStep
  const chatLinksSmoke=process.argv.includes('--chat-links-only')
  const externalChatLinks=[]
  const externalAccessSmoke=process.argv.includes('--external-access-only')
  const workspaceMentionSmoke=process.argv.includes('--workspace-mentions-only')
  const mutationSmoke=workspaceMentionSmoke||externalAccessSmoke||serviceTierSmoke||chatLinksSmoke||contextRevertSmoke||process.argv.includes('--code-mutation-only')
  const mutationRequests=[]
  const attachmentSmoke = process.argv.includes('--image-attachments-only')
  const attachmentRequests = []
  const codeModeSmoke = process.argv.includes('--code-mode-only')
  const codeModeRequests = []
  let releaseCodeModeStart, releaseCodeModeTool
  const gitCommitSmoke = process.argv.includes('--ai-commit-only')
  const gitRequests = []
  let gitTaskMode = 'normal', releaseGitTask
  const editingSmoke = process.argv.includes('--chat-edit-smoke-only')
  let advanceFooterStream
  const customProviderDesignSmoke = process.argv.includes('--custom-provider-design-only')
  const customProviderIntegrationSmoke = process.argv.includes('--custom-provider-integration-only')
  const providerComposerSmoke = process.argv.includes('--provider-composer-only') || customProviderDesignSmoke || customProviderIntegrationSmoke
  const customRequests = []
  let customCatalogReads = 0, customCatalogHold
  if (terminalSmoke || mutationSmoke || codeModeSmoke || attachmentSmoke || process.argv.includes('--chatgpt-integration-only') || editingSmoke || providerComposerSmoke) {
    const { generateKeyPair, exportJWK, SignJWT } = await import('jose')
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    const jwk = { ...await exportJWK(publicKey), kid: 'fixture-key', alg: 'RS256' }
    const originalFetch = global.fetch
    const json = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
    let auth, authAttempts = 0
    shell.openExternal = async target => {
      if ((chatLinksSmoke || terminalSmoke) && !target.startsWith('https://auth.openai.com/')) { externalChatLinks.push(target); return }
      authAttempts++
      auth = new URL(target)
      assert.equal(auth.origin, 'https://auth.openai.com')
      assert.equal(auth.searchParams.get('agent_name_hint'), 'TideCode')
      const cb = new URL(auth.searchParams.get('redirect_uri'))
      cb.search = new URLSearchParams({ code: 'fixture-code', state: auth.searchParams.get('state'), client_id: 'oaiapp_fixture' })
      assert.equal((await originalFetch(cb)).status, 200)
    }
    global.fetch = async (input, init) => {
      const href = String(input)
      if (href === 'https://custom-fixture.invalid/v1/models') {
        customCatalogReads++
        if (customCatalogHold) await customCatalogHold
        assert.equal(new Headers(init.headers).get('authorization'),'Bearer custom-fixture-key')
        assert.equal(init.redirect,'error')
        return json({data:[{id:'fixture/model',display_name:'Fixture model'}, ...Array.from({length:8},(_,i)=>({id:'fixture/long-model-'+i,display_name:'Very long model name for checking the capped picker width '+i}))]})
      }
      if (href === 'https://custom-fixture.invalid/v1/chat/completions' || href === 'http://127.0.0.1:5555/v1/chat/completions') {
        const body=JSON.parse(init.body), remote=href.startsWith('https:')
        assert.equal(new Headers(init.headers).get('authorization'), remote?'Bearer custom-fixture-key':null)
        assert.equal(init.redirect,'error')
        assert.equal(body.model,'fixture/model')
        assert.equal(body.stream,true)
        assert.ok(Array.isArray(body.messages))
        if (gitCommitSmoke && /Staged Git (?:diff:|changes \()/u.test(JSON.stringify(body.messages))) {
          gitRequests.push({provider:'custom',body})
          const chunk = (delta,finish_reason=null) => ({id:'git-fixture',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta,finish_reason}]})
          return new Response([chunk({role:'assistant',content:'feat: update staged fixture\n\n- Record staged fixture changes'}),chunk({},'stop')].map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
        }
        if (remote) assert.equal(body.think,true,'Selected toggle maps to a boolean request field')
        else assert.equal(body.reasoning_effort,'high','Selected effort maps to provider wire value')
        customRequests.push({href,body})
        const chunk = (delta,finish_reason=null) => ({id:'fixture-chat',object:'chat.completion.chunk',created:1,model:body.model,choices:[{index:0,delta,finish_reason}]})
        const thought = body.messages.at(-1)?.content === 'Switch provider in this chat'
          ? Array.from({length:24},(_,index)=>index<2?'**Reasoning heading '+index+'**':'Reasoning paragraph '+index+' with enough text to require a scrollable conversation.').join('\n\n') : 'Fixture thought'
        const markdownEdges = {
          'Verify Markdown heading edge':'# Heading boundary\n\nA normal paragraph follows.',
          'Verify Markdown list edge':'- List boundary\n- Second item',
          'Verify Markdown code edge':'```ts\nconst boundary = true;\n```',
          'Verify Markdown table edge':'| Name | Value |\n| --- | --- |\n| Boundary | 1 |',
          'Verify Markdown quote edge':'> Quote boundary',
        }
        const reply=markdownEdges[body.messages.at(-1)?.content] ?? 'Custom provider reply.'
        const events=[chunk({role:'assistant',reasoning_content:thought}),chunk({content:reply}),chunk({},'stop'),
          {id:'fixture-chat',object:'chat.completion.chunk',created:1,model:body.model,choices:[],usage:{prompt_tokens:8,completion_tokens:5,total_tokens:13}}]
        return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
      }
      if (href === 'https://auth.openai.com/.well-known/jwks.json') return json({ keys: [jwk] })
      if (href === 'https://auth.openai.com/api/accounts/oauth/token') {
        const form = new URLSearchParams(init.body)
        if (authAttempts === 2) return new Response(JSON.stringify({error:'invalid_grant'}), {status:400,headers:{'content-type':'application/json'}})
        assert.equal(form.get('client_id'), 'oaiapp_fixture')
        const signed = await new SignJWT({ nonce: auth.searchParams.get('nonce'), email: 'fixture@example.invalid', email_verified: true }).setProtectedHeader({alg:'RS256',kid:'fixture-key'}).setIssuer('https://auth.openai.com').setAudience('oaiapp_fixture').setSubject('fixture-account').setExpirationTime('1h').sign(privateKey)
        return json({access_token:'fixture-access-token',refresh_token:'fixture-refresh-token',id_token:signed,expires_in:3600,token_type:'Bearer',scope:'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'})
      }
      if (href === 'https://api.openai.com/v1/models') {
        assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-access-token')
        if (modelRefreshHold) await modelRefreshHold
        return json({ models: [{slug:'gpt-6.1-sol',display_name:'GPT-6.1 Sol',visibility:'list'},{slug:'gpt-6.2-astra',display_name:'GPT-6.2 Astra',visibility:'list'},{slug:'fixture-hidden',display_name:'Hidden',visibility:'hide'}] })
      }
      if (href === 'https://api.openai.com/v1/responses') {
        const body=JSON.parse(init.body)
        if(terminalSmoke){
          terminalRequests.push(body)
          assert.equal(body.tools[0].name,'exec')
          assert.match(JSON.stringify(body.input.filter(item=>item.type==='function_call_output'&&item.call_id.startsWith('call_tidecode_preflight_'))),/terminal: Run a shell command/)
          const userIndex=body.input.findLastIndex(item=>item.role==='user')
          const latest=JSON.stringify(body.input[userIndex])
          const outputs=body.input.slice(userIndex+1).filter(item=>item.type==='function_call_output')
          const denied=latest.includes('Deny terminal fixture'),optional=latest.includes('Optional terminal fixture'),interactive=latest.includes('Interact terminal fixture')
          const natural=latest.includes('Natural terminal fixture'),keepSecond=latest.includes('Keep second terminal fixture'),keep=latest.includes('Keep terminal fixture')||keepSecond,check=latest.includes('Check terminal fixture')||latest.includes('Check reloaded terminal fixture'),reloaded=latest.includes('Check reloaded terminal fixture')
          const scenario=interactive?'interactive':denied?'deny':optional?'optional':natural?'natural':keep?(keepSecond?'keep2':'keep'):check?(reloaded?'reload':'check'):'run'
          const begin={type:'response.created',response:{id:'resp_terminal_'+terminalRequests.length,created_at:1,model:body.model}}
          const end={type:'response.completed',response:{usage:{input_tokens:300,output_tokens:30,total_tokens:330}}}
          const call=(code,index)=>{
            const args=JSON.stringify({code}),id='call_terminal_'+scenario+'_'+index,itemId='fc_'+id
            return [begin,{type:'response.output_item.added',output_index:0,item:{type:'function_call',id:itemId,call_id:id,name:'exec',arguments:'',status:'in_progress'}},{type:'response.function_call_arguments.delta',item_id:itemId,output_index:0,delta:args},{type:'response.function_call_arguments.done',item_id:itemId,output_index:0,arguments:args},{type:'response.output_item.done',output_index:0,item:{type:'function_call',id:itemId,call_id:id,name:'exec',arguments:args,status:'completed'}},end]
          }
          const reply=text=>[begin,{type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_terminal',role:'assistant',status:'in_progress',content:[]}},{type:'response.output_text.delta',item_id:'msg_terminal',output_index:0,delta:text},{type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_terminal',role:'assistant',status:'completed',content:[{type:'output_text',text,annotations:[]}]}},end]
          let events
          if(interactive){
            if(!outputs.length)events=call('return tools.terminal(command="node interactive.cjs",waitMs=1000)',0)
            else if(outputs.some(item=>item.output.includes('Confirmed:y'))){
              events=reply('Interactive prompt answered.')
            }else{
              assert.ok(outputs.length<10,'Interactive command produced confirmation')
              const last=outputs.at(-1).output
              assert.equal(markdownValue(last,'status'),'running')
              const inputSent=body.input.slice(userIndex+1).some(item=>item.type==='function_call'&&item.arguments?.includes('tools.terminal_input'))
              if(!inputSent&&outputs.some(item=>item.output.includes('Continue? (y/n)'))){
                events=call('return tools.terminal_input(id='+JSON.stringify(markdownValue(last,'id'))+',text="y",key="Enter",cursor='+JSON.stringify(markdownValue(last,'nextCursor'))+',waitMs=1000)',outputs.length)
              }else{
                events=call('return tools.monitor(id='+JSON.stringify(markdownValue(last,'id'))+',cursor='+JSON.stringify(markdownValue(last,'nextCursor'))+',waitMs=1000)',outputs.length)
              }
            }
          }else if(check){
            if(!outputs.length)events=call('return tools.monitor(id='+JSON.stringify(persistentTerminalId)+',waitMs=0)',0)
            else{
              assert.equal(markdownValue(outputs[0].output,'status'),reloaded?'stopped':'running',reloaded?'Actual reload must stop the managed process':'External link must preserve the managed process')
              events=reply(reloaded?'Reload stopped terminal.':'Persistent terminal still running.')
            }
          }else if(natural&&outputs.length){
            assert.equal(markdownValue(outputs[0].output,'status'),'running')
            events=reply('Natural terminal started.')
          }else if(keep&&outputs.length){
            assert.equal(markdownValue(outputs[0].output,'status'),'running')
            persistentTerminalId=markdownValue(outputs[0].output,'id')
            events=reply(keepSecond?'Second persistent terminal started.':'Persistent terminal started. [Open local fixture](http://127.0.0.1:48571/)')
          }else if(!outputs.length){
            const command=natural?'node -e "setTimeout(()=>process.exit(7),6000)"':denied?'node -e "require(\'fs\').writeFileSync(\'denied-terminal.txt\',\'NOT ALLOWED\')"':'node -e "console.log(process.cwd()+\' TERMINAL_OK\');setInterval(()=>{},1000)"'
            events=call('return tools.terminal(command='+JSON.stringify(command)+',cwd="@workspace/src",waitMs=800'+(!denied?',_options={"requireApproval":True}':'')+')',0)
          }else if(denied){
            assert.equal(markdownValue(outputs[0].output,'status'),'denied')
            events=reply('Terminal denied.')
          }else if(outputs.length===1){
            const value=outputs[0].output
            assert.equal(!!markdownValue(value,'scriptInterrupted'),optional,'Only requested approval creates a deferred terminal result')
            assert.equal(markdownValue(value,'status'),'running',value)
            assert.equal(markdownValue(value,'cwd'),path.join(realpathSync(alpha),'src'))
            events=call('return tools.monitor(id='+JSON.stringify(markdownValue(value,'id'))+',cursor='+JSON.stringify(markdownValue(value,'nextCursor'))+',waitMs=3000)',1)
          }else if(outputs.length===2){
            const value=outputs[1].output
            assert.equal(markdownValue(value,'status'),'running')
            const combined=outputs[0].output+'\n'+value
            assert.match(combined,/TERMINAL_OK/); // Current screen may also contain the same visible text.
            events=call('return tools.terminate(id='+JSON.stringify(markdownValue(value,'id'))+',cursor='+JSON.stringify(markdownValue(value,'nextCursor'))+')',2)
          }else{
            assert.equal(markdownValue(outputs[2].output,'status'),'stopped')
            events=reply(optional?'Terminal optional complete.':'Terminal run complete.')
          }
          return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
        }
        if(mutationSmoke){
          mutationRequests.push(body)
          assert.equal(body.store,false);assert.equal(body.tools[0].name,'exec')
          const userIndex=body.input.findLastIndex(item=>item.role==='user')
          const latest=JSON.stringify(body.input[userIndex])
          const outputs=body.input.slice(userIndex+1).filter(item=>item.type==='function_call_output')
          const begin={type:'response.created',response:{id:'resp_mutation',created_at:1,model:body.model}}
          const end={type:'response.completed',response:{usage:{input_tokens:300,output_tokens:30,total_tokens:330}}}
          let events
          const instructions=latest.match(/(Patch fixture|Deny fixture|Write fixture|Delete fixture|Stale fixture|Dirty fixture|Stop fixture|Read restored fixture|Other chat write fixture|Snapshot A fixture|Snapshot B fixture|Tier tool fixture|External access fixture|Main composer ordinary fixture|Main composer redo fixture)/)?.[1]
          const call=(code,index,name='exec')=>{
            const args=JSON.stringify(name==='exec'&&typeof code==='string'?{code}:code),id='call_'+instructions.replaceAll(' ','_')+'_'+index,itemId='fc_'+id
            return [begin,{type:'response.output_item.added',output_index:0,item:{type:'function_call',id:itemId,call_id:id,name,arguments:'',status:'in_progress'}},{type:'response.function_call_arguments.delta',item_id:itemId,output_index:0,delta:args},{type:'response.function_call_arguments.done',item_id:itemId,output_index:0,arguments:args},{type:'response.output_item.done',output_index:0,item:{type:'function_call',id:itemId,call_id:id,name,arguments:args,status:'completed'}},end]
          }
          const reply=text=>[begin,{type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_mutation',role:'assistant',status:'in_progress',content:[]}},{type:'response.output_text.delta',item_id:'msg_mutation',output_index:0,delta:text},{type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_mutation',role:'assistant',status:'completed',content:[{type:'output_text',text,annotations:[]}]}},end]
          if(serviceTierSmoke){
            end.response.service_tier=body.service_tier==='fast'?'fast':'default'
            if(instructions==='Tier tool fixture'&&!outputs.length){
              await new Promise(resolve=>{releaseTierStep=resolve})
              events=call('return tools.list(path=".")',0)
            }else events=reply(instructions==='Tier tool fixture'?'Fast tool complete.':'Standard reply.')
          }
          else if(instructions==='Read restored fixture'){
            if(!outputs.length)events=call('return tools.read(path="src/main.ts")',0)
            else{assert.match(outputs.at(-1).output,/const answer = 42;/,'Resent model reads restored workspace bytes');events=reply('Read restored fixture complete.')}
          }
          else if(chatLinksSmoke)events=reply('[Documentation](https://example.org/docs?q=one#start)\n\nhttp://example.org/plain\n\n[Email](mailto:test@example.org)\n\n[Blocked](file:///C:/Windows/)')
          else if(instructions?.startsWith('Main composer '))events=reply(instructions+' complete.')
          else if(!instructions)events=reply('Hello.')
          else if(outputs.length===0)events=call('return tools.list(path="src")',0)
          else if(outputs.length===1){
            assert.equal(markdownValue(outputs[0].output,'runtime'),undefined)
            if(instructions==='Write fixture')assert.match(latest,/<tool_options>.*"requireApproval": True/)
            const code={
              'Patch fixture':{code:'return '+pythonPatchCall(updatePatch('src/main.ts','const answer = 42;','const answer = 43;'))},
              'Deny fixture':{code:'return '+pythonPatchCall(addPatch('src/denied.txt','denied'))},
              'Write fixture':{code:'return '+pythonPatchCall(addPatch('src/ai-created.txt','created'),true)},
              'Delete fixture':'return tools.delete(path="src/ai-created.txt")',
              'Stale fixture':{code:'return '+pythonPatchCall(updatePatch('src/main.ts','const answer = 43;','const answer = 44;'))},
              'Dirty fixture':{code:'return '+pythonPatchCall(updatePatch('src/guard.txt','original','AI edit'))},
              'Stop fixture':{code:'return '+pythonPatchCall(addPatch('src/stopped.txt','stopped'))},
              'Other chat write fixture':{code:'return '+pythonPatchCall(addPatch('src/other-chat.txt','other chat'))},
              'Snapshot A fixture':{code:'return '+pythonPatchCall(wrap(...['snapshot-a.txt','snapshot-b.txt','snapshot-c.txt'].map(name=>addSection('src/'+name,'A '+name))))},
              'External access fixture':{code:'return '+pythonPatchCall(wrap(addSection('src/external-smoke.txt','workspace'),addSection(path.join(beta,'external-smoke.txt'),'outside'),updateSection('src/main.ts','const answer = 42;','const answer = 43;')),true)},
              'Snapshot B fixture':{code:'return '+pythonPatchCall(wrap(...['snapshot-a.txt','snapshot-b.txt','snapshot-c.txt'].map(name=>addSection('src/'+name,'B '+name))))},
            }[instructions]
            assert.ok(code);events=call(code,1)
          }else{
            const value=outputs.at(-1).output
            const statuses=markdownValues(value,'status')
            if(instructions==='External access fixture')assert.deepEqual(statuses,['applied','applied','applied'])
            else if(instructions.startsWith('Snapshot '))assert.deepEqual(statuses,['applied','applied','applied'])
            else assert.equal(statuses[0],instructions==='Deny fixture'?'denied':(instructions==='Stale fixture'||instructions==='Dirty fixture')?'error':'applied',value)
            events=reply(instructions+' complete.')
          }
          return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
        }
        if (attachmentSmoke) {
          attachmentRequests.push(body)
          const round=attachmentRequests.length
          const begin={type:'response.created',response:{id:'resp_attachment_'+round,created_at:1,model:body.model}}
          const end={type:'response.completed',response:{usage:{input_tokens:300,output_tokens:30,total_tokens:330}}}
          const wire=JSON.stringify(body)
          const images=wire.match(/data:image\/[a-z]+;base64,/g)||[]
          let events
          if(round%2===1){
            assert.equal(images.length,0,'New attachment is only a text alias until Read')
            const alias=JSON.stringify(body.input.filter(item=>item.role==='user').at(-1)).match(/@attachments\/[A-Za-z0-9_.-]+\.png/)?.[0]
            assert.equal(alias,round===1?'@attachments/clipboard.png':'@attachments/second.png','Provider sees the correct chat-local attachment alias')
            const args=JSON.stringify({code:'return tools.read(path='+JSON.stringify(alias)+')'})
            const item={type:'function_call',id:'fc_attachment_'+round,call_id:'call_attachment_'+round,name:'exec',status:'completed',arguments:args}
            events=[begin,{type:'response.output_item.added',output_index:0,item:{...item,arguments:'',status:'in_progress'}},
              {type:'response.function_call_arguments.delta',item_id:item.id,output_index:0,delta:args},
              {type:'response.function_call_arguments.done',item_id:item.id,output_index:0,arguments:args},
              {type:'response.output_item.done',output_index:0,item},end]
          }else{
            assert.ok(images.length>=1,'Actual native image pixels are supplied only after Read')
            const message={type:'message',id:'msg_attachment_'+round,role:'assistant',status:'completed',content:[{type:'output_text',text:'Image inspected.',annotations:[]}]}
            events=[begin,{type:'response.output_item.added',output_index:0,item:{...message,content:[],status:'in_progress'}},
              {type:'response.output_text.delta',item_id:message.id,output_index:0,delta:'Image inspected.'},
              {type:'response.output_item.done',output_index:0,item:message},end]
          }
          return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
        }
        if (codeModeSmoke) {
          codeModeRequests.push(body)
          assert.match(body.input[1].content[0].text,/<workspace_context_update>/)
          assert.doesNotMatch(body.input[1].content[0].text,/PRIVATE PROJECT RULE|<workspace_functions>/)
          const startup=body.input.filter(item=>item.type==='function_call_output'&&item.call_id.startsWith('call_tidecode_preflight_'))
          assert.equal(startup.length,4)
          assert.ok(startup.some(item=>/create_file: Create a new text file/.test(item.output)))
          assert.ok(startup.slice(0,-1).every(item=>!/Params:|return tools[.]/.test(item.output)))
          assert.match(startup.at(-1).output,/AGENTS.md[\s\S]*PRIVATE PROJECT RULE/)
          assert.deepEqual(body.input.filter(item=>item.type==='function_call'&&item.call_id.startsWith('call_tidecode_preflight_')).map(item=>item.call_id),startup.map(item=>item.call_id))
          assert.equal(body.store,false); assert.equal(body.stream,true); assert.deepEqual(body.tools.map(tool=>tool.name),['exec'])
          const round=codeModeRequests.length
          const inFlight=round<=3
          assert.equal(body.model,inFlight?'gpt-6.1-sol':'gpt-6.2-astra','Model stays pinned until next turn')
          assert.equal(body.reasoning.effort,inFlight?'medium':'xhigh','Reasoning effort stays pinned until next turn')
          assert.match(JSON.stringify({instructions:body.instructions,input:body.input.filter(item=>item.role==='system'||item.role==='developer')}),/Answer or act as asked/)
          if(round===1)await new Promise(resolve=>{releaseCodeModeStart=resolve})
          const begin={type:'response.created',response:{id:'resp_code_mode_'+round,created_at:1,model:body.model}}
          const end={type:'response.completed',response:{usage:{input_tokens:300,output_tokens:20,total_tokens:320}}}
          const thought=text=>{
            const id='rs_code_'+round
            return [{type:'response.output_item.added',output_index:0,item:{type:'reasoning',id,summary:[]}},
              {type:'response.reasoning_summary_text.delta',item_id:id,output_index:0,summary_index:0,delta:text},
              {type:'response.output_item.done',output_index:0,item:{type:'reasoning',id,summary:[{type:'summary_text',text}]}}]
          }
          const call=(code,call_id,name='exec',index=1)=>{
            const args=JSON.stringify(name==='exec'&&typeof code==='string'?{code}:code),id='fc_'+call_id
            return [{type:'response.output_item.added',output_index:index,item:{type:'function_call',id,call_id,name,arguments:'',status:'in_progress'}},
              {type:'response.function_call_arguments.delta',item_id:id,output_index:index,delta:args},
              {type:'response.function_call_arguments.done',item_id:id,output_index:index,arguments:args},
              {type:'response.output_item.done',output_index:index,item:{type:'function_call',id,call_id,name,arguments:args,status:'completed'}}]
          }
          const progress=(text,index)=> {
            const id='msg_progress_'+round
            return [{type:'response.output_item.added',output_index:index,item:{type:'message',id,role:'assistant',status:'in_progress',content:[]}},{type:'response.output_text.delta',item_id:id,output_index:index,delta:text},{type:'response.output_item.done',output_index:index,item:{type:'message',id,role:'assistant',status:'completed',content:[{type:'output_text',text,annotations:[]}]}}]
          }
          let events
          if(round===1) {
            events=[begin,...thought('Finding the tools'),...progress('I will inspect the project.',1),...call('return tools.discover(query="read file")','code_mode_hidden_list','exec',2),...call('return tools.describe(name="read")','code_mode_hidden_describe','exec',3),...call('return tools.list(path="@workspace")','code_mode_read_contract','exec',4),end]
          } else if(round===2) {
            const output=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='code_mode_read_contract')
            assert.match(output.output,/Directory listing/)
            assert.match(body.input.find(item=>item.call_id==='code_mode_hidden_list'&&item.type==='function_call_output').output,/^- read: Read text or images\.$/)
            assert.match(body.input.find(item=>item.call_id==='code_mode_hidden_describe'&&item.type==='function_call_output').output,/return tools\.read/)
            assert.equal(markdownValue(output.output,'runtime'),undefined,'No approval mode metadata in results')
            events=[begin,...thought('Reading the project file'),...progress('Now reading the file.',1),...call({code:'return tools.read(path="@workspace/src/main.ts")'},'code_mode_read', 'exec',2),end]
          } else if(round===4) {
            const output=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='code_mode_read')
            assert.match(output.output,/const answer = 42/)
            events=[begin,...thought('Checking current tools'),...call('return tools.read(path="transfer-target")','code_mode_next_discovery','exec'),end]
          } else if(round===6){
            events=[begin,...thought('Finding MCP functions'),...call('return tools.discover(category="mcp",query="routes.check_subdomain")','mcp_hidden_list','exec'),end]
          } else if(round===7){
            const result=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='mcp_hidden_list')
            assert.match(result.output,/mcp[.]Fixture.*routes[.]check_subdomain/)
            events=[begin,...thought('Reading the MCP contract'),...call('return tools.describe(name='+JSON.stringify('mcp.Fixture["routes.check_subdomain"]')+')','mcp_hidden_describe','exec'),end]
          } else if(round===8){
            const result=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='mcp_hidden_describe')
            assert.match(result.output,/return tools[.]mcp\["Fixture"\]/)
            assert.doesNotMatch(result.output,/inputSchema|"properties"|"code":/)
            assert.doesNotMatch(result.output,/- server:|- tool:/)
            events=[begin,...thought('Calling the route function'),...call({code:'return tools.mcp.Fixture["routes.check_subdomain"](text="route-list")'},'mcp_route_result'),end]
          } else if(round===9){
            const result=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='mcp_route_result')
            assert.match(result.output,/result: [(]1 item[)][\s\S]*subdomain:.*fixture-route[\s\S]*enabled:.*true/)
            assert.doesNotMatch(result.output,/"result":\[/)
            events=[begin,...progress('The route was found.',0),end]
          } else if(round===10){
            events=[begin,...thought('Trying the existing file'),...call('return tools.create_file(path="src/main.ts",content="not allowed")','failed_create'),end]
          } else if(round===11){
            const result=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='failed_create')
            assert.match(result.output,/error/i,'Hidden failure remains available to the model')
            events=[begin,...thought('Recovering from the failure'),...call('return [tools.read(path="src/main.ts"),tools.list(path="src")]','recovered_batch'),end]
          } else if(round===12){
            const result=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='recovered_batch')
            assert.match(result.output,/const answer = 42/)
            events=[begin,...thought('Verified the file and directory'),...progress('Recovered successfully.',1),end]
          } else if(round===13){
            events=[begin,...call('return [tools.create_file(path="nested-feature/sub/a.txt",content="A"),tools.create_file(path="nested-feature/sub/b.txt",content="B")]','nested_create'),end]
          } else if(round===14){
            const result=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='nested_create')
            assert.equal(markdownValues(result.output,'status').filter(status=>status==='applied').length,2)
            events=[begin,...progress('Nested files created.',0),end]
          } else {
            if(round===5){const next=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='code_mode_next_discovery');assert.equal(markdownValue(next.output,'runtime'),undefined,'No approval mode metadata in results')}
            const output=body.input.find(item=>item.type==='function_call_output'&&item.call_id==='code_mode_read')
            assert.match(output.output,/const answer = 42/)
            if(round===3) await new Promise(resolve=>setTimeout(resolve,1500))
            const reply=round===3?'The answer is 42.':'The saved result is 42.'
            const index=round===3?1:0
            events=[begin,...(round===3?thought('Preparing the answer'):[]),{type:'response.output_item.added',output_index:index,item:{type:'message',id:'msg_code_mode',role:'assistant',status:'in_progress',content:[]}},{type:'response.output_text.delta',item_id:'msg_code_mode',output_index:index,delta:reply},{type:'response.output_item.done',output_index:index,item:{type:'message',id:'msg_code_mode',role:'assistant',status:'completed',content:[{type:'output_text',text:reply,annotations:[]}]}},end]
          }
          if(round===4){
            const split=events.findIndex(event=>event.type==='response.function_call_arguments.delta')
            const delta=events[split].delta
            const encode=items=>new TextEncoder().encode(items.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''))
            return new Response(new ReadableStream({start(stream){
              stream.enqueue(encode([...events.slice(0,split),{...events[split],delta:delta.slice(0,10)}]))
              releaseCodeModeTool=()=>{stream.enqueue(encode([{...events[split],delta:delta.slice(10)},...events.slice(split+1)]));stream.close()}
            }}),{headers:{'content-type':'text/event-stream'}})
          }
          return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
        }
        if (gitCommitSmoke && /Staged Git (?:diff:|changes \()/u.test(JSON.stringify(body.input))) {
          gitRequests.push({provider:'chatgpt',body})
          assert.equal(body.model,'gpt-6.1-sol'); assert.equal(body.reasoning.effort,'medium'); assert.ok(!body.reasoning.summary)
          assert.equal(body.store,false); assert.equal(body.stream,true)
          if (gitTaskMode === 'fail') return new Response(JSON.stringify({error:{message:'fixture failure'}}),{status:500,headers:{'content-type':'application/json'}})
          if (gitTaskMode === 'hold') await new Promise((resolve,reject)=>{
            releaseGitTask=resolve
            const abort=()=>reject(new DOMException('Aborted','AbortError'))
            if(init.signal?.aborted) abort()
            else init.signal?.addEventListener('abort',abort,{once:true})
          })
          const reply='feat: update staged fixture\n\n- Record the staged change'
          const events=[{type:'response.created',response:{id:'resp_git',created_at:1,model:body.model}},{type:'response.output_item.added',output_index:0,item:{type:'message',id:'msg_git',role:'assistant',status:'in_progress',content:[]}},{type:'response.output_text.delta',item_id:'msg_git',output_index:0,delta:reply},{type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_git',role:'assistant',status:'completed',content:[{type:'output_text',text:reply,annotations:[]}]}},{type:'response.completed',response:{usage:{input_tokens:12,output_tokens:8,total_tokens:20}}}]
          return new Response(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}})
        }
        assert.equal(body.model,editingSmoke?'gpt-6.1-sol':'gpt-6.2-astra'); assert.equal(body.reasoning.effort,editingSmoke?'medium':'xhigh'); assert.equal(body.reasoning.summary,'auto'); assert.equal(body.store,false); assert.equal(body.stream,true)
        const latest = JSON.stringify(body.input.filter(message => message.role === 'user').at(-1))
        const boundFile = JSON.stringify('@' + path.join(alpha,'src','main.ts')).slice(1,-1)
        const boundFolder = JSON.stringify('@' + path.join(alpha,'src')).slice(1,-1)
        if (!editingSmoke) assert.ok(JSON.stringify(body.input).includes('Hello from TideCode'))
        if (editingSmoke && latest.includes('EDIT original literal')) {
          assert.ok(latest.includes('EDIT original literal @main.ts ' + boundFile + ' ' + boundFolder), 'Only the selected mentions expand to trusted absolute paths; identical typed @ text remains literal')
        }
        if (editingSmoke && latest.includes('EDIT replacement')) {
          assert.ok(!JSON.stringify(body.input).includes('EDIT following turn'), 'Replacement must not send the discarded subsequent turn')
          assert.ok(latest.includes(boundFile + ' ' + boundFolder), 'Replacement transmits canonical absolute bound paths')
        }
        if (JSON.stringify(body.input).includes('Hello from TideCode editor history')) {
          assert.ok(JSON.stringify(body.input).includes(boundFile + ' ' + boundFolder) && !JSON.stringify(body.input).includes(boundFile + ' ' + boundFolder + '/'), 'Bound file and folder arrive as exact absolute paths with no trailing slash')
          assert.ok(!JSON.stringify(body.input).includes('const answer = 42;') && !JSON.stringify(body.input).includes('src/cache-a.ts'), 'Mentioning a file or directory does not silently attach content or listings')
        }
        const reply = 'Hello from ChatGPT. ' + 'This is a large streamed burst. '.repeat(JSON.stringify(body.input).includes('Stop scroll test') ? 350 : 20) + 'END OF RESPONSE'
        const events=[{type:'response.created',response:{id:'resp_test',created_at:1,model:body.model}},{type:'response.output_item.added',output_index:0,item:{type:'reasoning',id:'rs_test',summary:[]}},{type:'response.reasoning_summary_text.delta',item_id:'rs_test',output_index:0,summary_index:0,delta:'**Reviewing the request** and `context`'},{type:'response.output_item.done',output_index:0,item:{type:'reasoning',id:'rs_test',summary:[{type:'summary_text',text:'**Reviewing the request** and `context`'}]}},{type:'response.output_item.added',output_index:1,item:{type:'message',id:'msg_test',role:'assistant',status:'in_progress',content:[]}},{type:'response.output_text.delta',item_id:'msg_test',output_index:1,delta:reply},{type:'response.output_item.done',output_index:1,item:{type:'message',id:'msg_test',role:'assistant',status:'completed',content:[{type:'output_text',text:reply,annotations:[]}]}},{type:'response.completed',response:{usage:{input_tokens:2,output_tokens:3,total_tokens:5}}}]
        const noSummary = JSON.stringify(body.input).includes('No summary requested')
        if (noSummary) { events.splice(2, 1); events[2].item.summary = [] }
        else { events[3].item.summary.push({type:'summary_text',text:'**Checking another idea**'}); events.splice(3,0,{type:'response.reasoning_summary_part.done',item_id:'rs_test',output_index:0,summary_index:0},{type:'response.reasoning_summary_part.added',item_id:'rs_test',output_index:0,summary_index:1},{type:'response.reasoning_summary_text.delta',item_id:'rs_test',output_index:0,summary_index:1,delta:'**Checking another idea**'},{type:'response.reasoning_summary_part.done',item_id:'rs_test',output_index:0,summary_index:1}) }
        const stream = new ReadableStream({async start(controller) {
          const emit = e => controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`))
          if (editingSmoke && latest.includes('EDIT footer fixture')) {
            const deltaIndex=events.findIndex(event=>event.type==='response.output_text.delta')
            const short='Short answer. '
            const long='More streamed content. '.repeat(700)+'FOOTER STREAM END'
            const delta={...events[deltaIndex]}
            const full=short+long
            const phases=[
              ()=>events.slice(0,3).forEach(emit),
              ()=>{events.slice(3,deltaIndex).forEach(emit);emit({...delta,delta:short})},
              ()=>emit({...delta,delta:long}),
              ()=>{emit({...events[deltaIndex+1],item:{...events[deltaIndex+1].item,content:[{type:'output_text',text:full,annotations:[]}]}});emit(events.at(-1));controller.close()},
            ]
            advanceFooterStream=()=>{const next=phases.shift();if(!next)return false;next();if(!phases.length)advanceFooterStream=undefined;return true}
            init.signal?.addEventListener('abort',()=>{advanceFooterStream=undefined;try{controller.error(new DOMException('Aborted','AbortError'))}catch{}},{once:true})
            return
          }
          if (editingSmoke && latest.includes('EDIT hold')) {
            if (!latest.includes('EDIT hold silent')) {
              events.slice(0,3).forEach(emit)
              if (!latest.includes('EDIT hold early')) events.slice(3,-1).forEach(emit)
            }
            // Stay open until the app aborts. Never allow this fixture to send
            // a completion between observing a phase and pressing Stop/Revert.
            const abort = () => { try { controller.error(new DOMException('Aborted','AbortError')) } catch {} }
            if (init.signal?.aborted) abort()
            else init.signal?.addEventListener('abort',abort,{once:true})
            return
          }
          await new Promise(resolve => setTimeout(resolve, 700))
          events.slice(0,2).forEach(emit)
          await new Promise(resolve => setTimeout(resolve, 500))
          emit(events[2])
          await new Promise(resolve => setTimeout(resolve, 700))
          if (JSON.stringify(body.input).includes('Stop scroll test')) {
            events.slice(3, -1).forEach(emit)
            await new Promise(resolve => setTimeout(resolve, 2000))
            emit(events.at(-1))
          } else events.slice(3).forEach(emit)
          controller.close()
        }})
        return new Response(stream,{headers:{'content-type':'text/event-stream'}})
      }
      if (href === 'https://auth.openai.com/.well-known/openid-configuration') return json({revocation_endpoint:'https://auth.openai.com/api/accounts/oauth/revoke'})
      if (href === 'https://auth.openai.com/api/accounts/oauth/revoke') return new Response(null,{status:200})
      throw new Error('Unexpected external request in synthetic integration test')
    }
  }
  const created = new Promise(resolve => {
    const observe = (_event, window) => {
      window.hide()
      window.webContents.once('did-finish-load', () => {
        if(!window.webContents.getURL().includes('index.html'))return // Skip the tray popup.
        app.removeListener('browser-window-created',observe)
        resolve({win:window,loaded:Promise.resolve()})
      })
    }
    app.on('browser-window-created',observe)
  })
  await import(pathToFileURL(path.join(__dirname, '../dist-electron/main.cjs')).href)
  const { win, loaded } = await created
  win.setSize(1280, 800)
  win.webContents.setBackgroundThrottling(false)
  const errors = []
  win.webContents.on('console-message', details => { if (details.level === 'error') errors.push(details.message) })
  win.webContents.on('render-process-gone', (_event, details) => errors.push(JSON.stringify(details)))
  const js = code => win.webContents.executeJavaScript(code).catch(error=>{throw new Error(error.message+' Renderer script: '+code.slice(0,260))})
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const explorerReplyCount = operation => explorerReplies.get('tidecode:projects:' + operation)?.count ?? 0
  const waitForExplorerReply = async (operation, previous) => {
    for (let i = 0; i < 100; i++) {
      if (explorerReplyCount(operation) > previous) return explorerReplies.get('tidecode:projects:' + operation).result
      await wait(25)
    }
    throw new Error('No Explorer reply for ' + operation)
  }
  const click = async label => {
    await js(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(label)} && b.getClientRects().length); if (!b) throw new Error('Missing button: ' + ${JSON.stringify(label)}); b.click() })()`)
    await wait(100)
  }
  const until = async (expression, message, attempts = 60) => {
    for (let i = 0; i < attempts; i++) {
      if (await js(expression)) return
      await wait(100)
    }
    throw new Error(message)
  }
  const clickText = async (selector, label) => {
    await js(`(() => {
      const item = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el =>
        (el.textContent.trim() === ${JSON.stringify(label)} || el.querySelector("[data-model-name]")?.textContent.trim() === ${JSON.stringify(label)}) && el.getClientRects().length)
      if (!item) throw new Error('Missing item: ' + ${JSON.stringify(label)})
      item.click()
    })()`)
    await wait(120)
  }
  const mouse = async (type, x, y, pressed = false) => {
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
      type, x: Math.round(x), y: Math.round(y), buttons: pressed ? 1 : 0,
      button: pressed || type === 'mouseReleased' ? 'left' : 'none',
      ...(type === 'mouseMoved' ? {} : { clickCount: 1 }),
    })
  }
  const checkTransientHover = async (selector, name) => {
    const bounds=await js(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
    const fill=`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).backgroundColor`
    await mouse('mouseMoved',bounds.left+bounds.width/2,bounds.top+bounds.height/2)
    await until(`document.querySelector(${JSON.stringify(selector)}).matches(':hover') && ${fill}!=='rgba(0, 0, 0, 0)'`,name+' paints actual hover')
    await mouse('mouseMoved',1,1)
    await until(`!document.querySelector(${JSON.stringify(selector)}).matches(':hover') && ${fill}==='rgba(0, 0, 0, 0)'`,name+' clears pointer hover after leaving')
  }
  const dragMouse = async (x, y, dx, dy) => {
    await mouse('mouseMoved', x, y)
    await wait(35)
    await mouse('mousePressed', x, y, true)
    await wait(35)
    await mouse('mouseMoved', x + dx / 3, y + dy / 3, true)
    await wait(35)
    await mouse('mouseMoved', x + dx, y + dy, true)
    await wait(35)
    await mouse('mouseReleased', x + dx, y + dy)
    await wait(60)
  }
  const dragEditorScrollbarToEnd = async selector => {
    const bounds = await js(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
    await mouse('mouseMoved', bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
    const thumb = `[...document.querySelectorAll('[data-ss-scrollbar-thumb="vertical"]')].find(el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && Math.abs(r.right - ${bounds.right}) < 16
    })`
    await until(`Boolean(${thumb})`, 'The editor vertical scrollbar is visible')
    const r = await js(`(${thumb}).getBoundingClientRect().toJSON()`)
    const y = r.top + r.height / 2
    await dragMouse(r.left + r.width / 2, y, 0, bounds.bottom - y - 1)
  }
  const dividerGeometry = label => js("(() => {\n" +
    "const divider = document.querySelector('[role=separator][aria-label=\"' + " + JSON.stringify(label) + " + '\"]:not([aria-disabled=true])');\n" +
    "const panel = document.getElementById(divider.getAttribute('aria-controls')).getBoundingClientRect();\n" +
    "const rect = divider.getBoundingClientRect();\n" +
    "const boundary = divider.getAttribute('aria-label') === 'Resize AI chat' ? panel.left : panel.right;\n" +
    "const y = Math.round(rect.top + rect.height * 0.48);\n" +
    "const x = Math.round(boundary + 4);\n" +
    "return { x, y, boundary, hitEdge: document.elementFromPoint(Math.round(boundary - 3), y) === divider,\n" +
    "  hitDivider: document.elementFromPoint(x, y) === divider, width: panel.width };\n" +
    "})()")
  const checkResizeDivider = async (label, direction) => {
    const before = await dividerGeometry(label)
    assert.ok(!before.hitEdge && before.hitDivider, label + ' must leave the neighboring scrollbar edge free')
    await dragMouse(before.x, before.y, direction * 13, 0)
    const enlarged = await dividerGeometry(label)
    assert.ok(enlarged.width > before.width + 8, label + ' should still resize with the mouse')
    const selector = '[role=separator][aria-label="' + label + '"]:not([aria-disabled=true])'
    const key = direction === 1 ? 'ArrowLeft' : 'ArrowRight'
    await js("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(" +
      "new KeyboardEvent('keydown', { key: " + JSON.stringify(key) + ", bubbles: true, cancelable: true }))")
    const restored = await dividerGeometry(label)
    assert.ok(Math.abs(restored.width - before.width) <= 1, label + ' should still resize via the keyboard')
  }
  const checkScrollbar = async (selector, moved, divider) => {
    const area = await js("(() => {const el=document.querySelector(" + JSON.stringify(selector) + ");el.scrollTop=0;" +
      "const r=el.getBoundingClientRect();return {x:r.right-20,y:r.top+50,right:r.right};})()")
    await mouse('mouseMoved', area.x, area.y)
    const point = "(() => {const t=document.querySelector('[data-ss-scrollbar-thumb=vertical]');if(!t)return null;" +
      "const r=t.getBoundingClientRect();const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);" +
      "return Math.abs(r.right-" + area.right + ")<12 && document.elementFromPoint(x,y)===t ? {x,y} : null;})()"
    await until(point, selector + ' scrollbar thumb should get pointer hit-testing')
    const thumb = await js(point)
    const before = await dividerGeometry(divider)
    await dragMouse(thumb.x, thumb.y, 0, 45)
    await until(moved, selector + ' should scroll when dragging its scrollbar')
    assert.equal((await dividerGeometry(divider)).width, before.width)
  }
  const type = async (label, value) => {
    await js(`(() => {
      const field = document.querySelector('[aria-label="' + ${JSON.stringify(label)} + '"]')
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set
      setter.call(field, ${JSON.stringify(value)})
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await wait(80)
  }
  const projectRows = '[data-command-id]:not([data-command-id="add-project"]):not([data-command-id="all"]):not([data-command-id="archived"])'
  const projectNames = () => js(`[...document.querySelectorAll('${projectRows} [data-command-label]')]
    .map(label => label.textContent)`)
  const currentProject = async () => js(`[...document.querySelectorAll('${projectRows}')].find(row =>
    row.textContent.includes('Current project'))?.querySelector('[data-command-label]')?.textContent`)
  const switchProject = async (from, to) => {
    await click('Projects')
    assert.equal(await currentProject(), from)
    const row = await js(`[...document.querySelectorAll('${projectRows}')].find(item =>
      item.querySelector('[data-command-label]')?.textContent === ${JSON.stringify(to)})?.getAttribute('data-command-id')`)
    assert.ok(row, 'Missing project: ' + to)
    await js(`document.querySelector('[data-command-id="' + ${JSON.stringify(row)} + '"]').click()`)
    await wait(120)
  }
  const closeDialog = async () => {
    await win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    await wait(150)
    assert.ok(await js("!document.querySelector('dialog[open]')"))
  }
  const verifyCommitResult = async (...parts) => {
    const selector = 'dialog[open][data-commit-result]'
    await until(`!!document.querySelector('${selector}')`, 'Commit receipt dialog opens')
    const content = await js(`document.querySelector('${selector}').textContent`)
    for (const expected of parts) { const part = typeof expected === 'function' ? expected() : expected; assert.ok(content.includes(part), 'Missing commit receipt detail: ' + part + ' in ' + content) }
    assert.equal(await js("document.querySelectorAll('dialog[open]').length"),1,'Commit result replaces any Advanced dialog')
    await clickText(selector+' button','Done')
    await until("!document.querySelector('dialog[open]')",'Done dismisses receipt')
  }
  const launcherRecent = () => js(`[...document.querySelectorAll('[data-command-id^="thread-"] [data-command-label]')]
    .map(row => row.textContent)`)
  const pressPaletteKey = async key => {
    await js(`document.querySelector('dialog[open] [role=combobox]').dispatchEvent(
      new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`)
    await wait(100)
  }
  const paletteRow = selector => `document.querySelector(${JSON.stringify('dialog[open] ' + selector)})`
  const waitForRowLayout = selector => until(`(() => {
    const row = ${paletteRow(selector)}
    return row && Math.abs(row.getBoundingClientRect().height - row.offsetHeight) < 0.1
  })()`, 'Palette row should settle after its opening animation')
  const rowSize = async selector => {
    await waitForRowLayout(selector)
    return js(`(() => {
      const row = ${paletteRow(selector)}
      return [Math.round(row.getBoundingClientRect().height), getComputedStyle(row).borderRadius]
    })()`)
  }
  const threadRowMetrics = async () => {
    const selector = '[data-command-id^="thread-"]'
    await waitForRowLayout(selector)
    return js(`(() => {
      const row = ${paletteRow(selector)}
      const bounds = row.getBoundingClientRect()
      const label = row.querySelector('[data-command-label]')
      const range = document.createRange()
      range.selectNodeContents(label)
      const line = range.getBoundingClientRect()
      const font = getComputedStyle(label)
      const rowCenter = bounds.top + bounds.height / 2
      const round = value => Math.round(value * 100) / 100
      return {
        icon: !!row.querySelector('[data-command-icon]'),
        leftPadding: getComputedStyle(row).paddingLeft,
        textInset: round(line.left - bounds.left),
        textCenter: round(line.top + line.height / 2 - rowCenter),
        font: [font.fontFamily, font.fontWeight, font.fontSize, font.lineHeight, font.color],
      }
    })()`)
  }
  const matchesThreadRow = async expected => {
    const actual = await threadRowMetrics()
    for (const key of ['icon', 'leftPadding', 'font']) assert.deepEqual(actual[key], expected[key])
    for (const key of ['textInset', 'textCenter']) {
      assert.ok(Math.abs(actual[key] - expected[key]) < 0.08, `${key}: ${actual[key]} vs ${expected[key]}`)
    }
  }
  const historyActionCenters = () => js(`[...document.querySelectorAll(
    'dialog[open] [data-command-id^="pin-thread-"] svg, dialog[open] [data-command-id^="archive-thread-"] svg'
  )].map(icon => {
    const row = icon.closest('[role=option]').getBoundingClientRect()
    const iconBox = icon.getBoundingClientRect()
    const ink = icon.getBBox()
    const matrix = icon.getScreenCTM()
    const center = row.top + row.height / 2
    return [iconBox.top + iconBox.height / 2 - center, matrix.f + matrix.d * (ink.y + ink.height / 2) - center]
  })`)
  const assertHistoryActionCenter = async mode => {
    const centers = await historyActionCenters()
    assert.equal(centers.length, 2)
    assert.ok(centers.flat().every(delta => Math.abs(delta) < 1),
      `History ${mode} action glyphs must be vertically centered: ${JSON.stringify(centers)}`)
  }
  const activePaletteOption = () => js(`
    document.getElementById(document.activeElement.getAttribute('aria-activedescendant')).getAttribute('data-command-id')`)
  const clickHistoryAction = async label => {
    await js(`[...document.querySelectorAll('dialog[open] [role=option]')]
      .find(row => row.getAttribute('aria-label') === ${JSON.stringify(label)}).click()`)
    await wait(160)
  }
  const selectView = async (label, value) => {
    await click('Settings')
    await clickText('button', label)
    assert.equal(await js("(async()=>(await window.tidecodeSettings.read()).value.workspaceView )()"), value)
    await clickText('button', 'Back to app')
  }
  const dialogTextHas = value => js(`document.querySelector('dialog[open]').textContent.includes(${JSON.stringify(value)})`)
  const hasExplorerText = value => `document.querySelector('[aria-label="Project files"]')?.innerText.includes(${JSON.stringify(value)})`
  const editorControlsRect = (chatOpen) => js(`['Terminal', '${chatOpen ? 'Collapse' : 'Open'} AI chat'].map(label => {
    const button = [...document.querySelectorAll('button[aria-label="' + label + '"]')]
      .find(candidate => candidate.getClientRects().length > 0)
    const { x, y, width, height } = button.getBoundingClientRect()
    return [x, y, width, height]
  })`)
  const assertEditorControlPositions = async (openRects, message) => {
    const closedRects = await editorControlsRect(false)
    assert.ok(closedRects.every((rect, i) => rect.every((value, axis) =>
      Math.abs(value - openRects[i][axis]) < 0.5)), message + ': ' + JSON.stringify({ openRects, closedRects }))
  }
  const hasEmptyEditorSurface = () => js(`(() => {
    const editor = document.querySelector('main[data-empty="true"]')
    if (!editor || !editor.innerText.includes('No file open') || editor.querySelector('header, [aria-label="Open files"]')) return false
    const frame = editor.parentElement
    return editor.getBoundingClientRect().top <= frame.getBoundingClientRect().top &&
      parseFloat(getComputedStyle(frame).borderTopWidth) > 0
  })()`)
  const explorerRow = label => `[...document.querySelectorAll('[aria-label="Project files"] button')].find(button => button.textContent.trim() === ${JSON.stringify(label)})`
  const rowSurface = label => js(`(() => {
    const row = ${explorerRow(label)}
    const css = getComputedStyle(row)
    const glyph = row.querySelector('svg')?.getBoundingClientRect()
    const text = row.lastElementChild.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    return { h: rect.height, labelOffset: text.left - rect.left, iconSize: glyph?.width,
      iconSlot: row.querySelector('[data-file-icon]')?.parentElement.getBoundingClientRect().width,
      svgCount: row.querySelectorAll('svg').length, font: css.fontSize, radius: css.borderRadius,
      background: css.backgroundColor, focused: row === document.activeElement,
      expanded: row.getAttribute('aria-expanded'), openChevron: row.querySelector('[data-open]').dataset.open,
      outline: css.outlineStyle, nativeFocusVisible: row.matches(':focus-visible'),
      ssInput: document.documentElement.dataset.ssInput, currentFile: row.getAttribute('aria-current') }
  })()`)
  const clickExplorerPoint = async label => {
    const position = await js(`(() => {
      const node = ${label ? explorerRow(label) : `document.querySelector('[aria-label="Project files"] > [data-empty="false"]')`}
      const r = node.getBoundingClientRect()
      const x = Math.round(r.left + r.width / 2)
      const y = Math.round(${Boolean(label)} ? r.top + r.height / 2 : r.bottom - 16)
      const hit = document.elementFromPoint(x, y)
      return { x, y, matches: ${Boolean(label)} ? hit?.closest('button') === node : hit === node }
    })()`)
    assert.ok(position.matches, label ? 'Expected genuine row hit: ' + label : 'Expected genuinely empty Explorer space')
    await mouse('mouseMoved', position.x, position.y)
    await mouse('mousePressed', position.x, position.y, true)
    await mouse('mouseReleased', position.x, position.y)
    await wait(120)
  }
  const pressExplorerKey = async (key, code) => {
    const parameters = { key, code: key, windowsVirtualKeyCode: code }
    const down = key === 'Enter' ? { type: 'keyDown', text: '\r', unmodifiedText: '\r' } : { type: 'rawKeyDown' }
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...parameters, ...down })
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...parameters, type: 'keyUp' })
    await wait(100)
  }
  const fileTab = label => `document.querySelector('[aria-label="Open files"] button[aria-pressed][aria-label="' + ${JSON.stringify(label)} + '"]')`
  const fileTabPaint = label => js(`(() => {
    const tab = ${fileTab(label)}
    return { focused: document.activeElement === tab, pressed: tab.getAttribute('aria-pressed'),
      outline: getComputedStyle(tab).outlineStyle, top: getComputedStyle(tab.closest('[data-active]')).borderTopColor,
      input: document.documentElement.dataset.ssInput, nativeFocusVisible: tab.matches(':focus-visible') }
  })()`)
  const clickFileTab = async (label, nearTop = false) => {
    const point = await js(`(() => {
      const tab = ${fileTab(label)}
      const rect = tab.getBoundingClientRect()
      const x = Math.round(rect.left + rect.width / 2)
      const y = ${nearTop} ? Math.ceil(rect.top + 0.1) : Math.round(rect.top + rect.height / 2)
      return { x, y, hits: document.elementFromPoint(x, y)?.closest('button') === tab }
    })()`)
    assert.ok(point.hits, 'The physical pointer must hit the file tab title')
    await mouse('mouseMoved', point.x, point.y)
    await mouse('mousePressed', point.x, point.y, true)
    await mouse('mouseReleased', point.x, point.y)
    await wait(100)
  }
  const contextMenu = async (label, keyboard = false) => {
    await js(`(() => {
      const row = ${explorerRow(label)}
      row.focus()
      row.dispatchEvent(${keyboard ? 'new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })' :
        'new MouseEvent("contextmenu", { clientX: 100, clientY: 180, bubbles: true, cancelable: true })'})
    })()`)
    await until("!!document.querySelector('[role=menu][aria-label=\"Explorer actions\"]')", 'Explorer context menu should open')
  }
  const menuAction = label => clickText('[aria-label="Explorer actions"] [role=menuitem]', label)
  const renameField = '[data-inline-rename] input'
  const inlineRename = async label => {
    await contextMenu(label)
    await menuAction('Rename')
    await until(`document.querySelector(${JSON.stringify(renameField)}) === document.activeElement`,
      'Inline Rename should focus the field in Explorer')
    assert.ok(!await js("document.querySelector('dialog[open]')"), 'Rename no longer opens a modal')
  }
  const renameSelection = () => js(`(() => {
    const field = document.querySelector(${JSON.stringify(renameField)})
    return [field.value, field.selectionStart, field.selectionEnd]
  })()`)
  const fileMetrics = label => js(`(() => {
    const row = ${explorerRow(label)}
    const button = ${fileTab(label)}
    const tab = button?.closest('[data-active]')
    const rename = document.querySelector(${JSON.stringify(renameField)})
    const box = el => {
      const r = el.getBoundingClientRect()
      return { left: r.left, top: r.top, width: r.width, height: r.height }
    }
    const type = el => {
      const s = getComputedStyle(el)
      return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight]
    }
    const glyph = row.querySelector('svg')
    return { row: box(row), label: box(row.lastElementChild), type: type(row.lastElementChild),
      glyph: { ...box(glyph), color: getComputedStyle(glyph).color, outline: glyph.querySelector('path')?.getAttribute('d') }, tab: tab && {
        outer: box(tab), type: type(button.lastElementChild), glyph: box(button.querySelector('svg')),
        label: box(button.lastElementChild), iconSlot: box(button.firstElementChild),
        hit: box(button), strip: box(tab.parentElement), header: box(tab.closest('header')),
        activeTop: getComputedStyle(tab).borderTopColor, divider: getComputedStyle(tab).borderInlineEndColor,
        fill: getComputedStyle(tab).backgroundColor, pseudo: getComputedStyle(tab, '::before').content,
      }, rename: rename && { box: box(rename), type: type(rename), scrollLeft: rename.scrollLeft,
        clipped: rename.scrollWidth > rename.clientWidth } }
  })()`)
  const fileInk = async (label, inTab) => {
    const regions = await js(`(() => {
      const button = ${inTab ? fileTab(label) : explorerRow(label)}
      const icon = button.querySelector('svg')
      const text = button.lastElementChild
      const rgb = el => getComputedStyle(el).color.match(/[0-9]+/g).slice(0, 3).map(Number)
      const bg = getComputedStyle(${inTab} ? button.closest('[data-active]') : button).backgroundColor.match(/[0-9]+/g).slice(0, 3).map(Number)
      const bounds = el => {
        const r = el.getBoundingClientRect()
        return { x: Math.floor(r.left), y: Math.floor(r.top), width: Math.ceil(r.right) - Math.floor(r.left),
          height: Math.ceil(r.bottom) - Math.floor(r.top) }
      }
      return { regions: [icon, text].map(el => ({ bounds: bounds(el), color: rgb(el), bg })), dpr: devicePixelRatio }
    })()`)
    const heights = []
    for (const { bounds, color, bg } of regions.regions) {
      const image = await win.webContents.capturePage(zoomedCapture(bounds), { stayHidden: true })
      const { width, height } = image.getSize()
      const bytes = image.toBitmap()
      const difference = [bg[2] - color[2], bg[1] - color[1], bg[0] - color[0]]
      const distance = difference.reduce((sum, value) => sum + value * value, 0)
      let first = height
      let last = -1
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = 4 * (width * y + x)
        const coverage = difference.reduce((sum, value, channel) => sum + (bg[2 - channel] - bytes[i + channel]) * value, 0)
        if (coverage < distance * 0.45 || bytes[i + 3] < 160) continue
        first = Math.min(first, y)
        last = Math.max(last, y)
      }
      assert.ok(last >= first, 'Native capture must contain file icon and text ink: ' + label)
      heights.push(last - first + 1)
    }
    return { dpr: regions.dpr, icon: heights[0], text: heights[1] }
  }
  const zoomedCapture = ({ x, y, width, height }) => {
    const zoom = win.webContents.getZoomFactor()
    const left = Math.floor(x * zoom)
    const top = Math.floor(y * zoom)
    return { x: left, y: top, width: Math.ceil((x + width) * zoom) - left, height: Math.ceil((y + height) * zoom) - top }
  }
  const inkBaseline = async (label, row) => {
    const rect = { x: Math.floor(label.left), y: Math.floor(row.top) + 3, width: Math.min(54, Math.floor(label.width) - 2),
      height: Math.floor(row.height) - 6 }
    const image = await win.webContents.capturePage(zoomedCapture(rect), { stayHidden: true })
    const { width, height } = image.getSize()
    const pixels = image.toBitmap()
    let first = width
    let baseline = 0
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = 4 * (width * y + x)
      if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) >= 155 || pixels[i + 3] <= 100) continue
      first = Math.min(first, x)
      baseline = Math.max(baseline, y)
    }
    assert.ok(first < width && baseline > 0, 'Native capture must contain the filename ink')
    return [first, baseline]
  }
  const paintedTabLine = async ({ outer }) => {
    const rect = { x: Math.floor(outer.left + 5), y: Math.floor(outer.top), width: 3, height: Math.floor(outer.height) }
    const image = await win.webContents.capturePage(rect, { stayHidden: true })
    const { width, height } = image.getSize()
    const pixels = image.toBitmap()
    const at = []
    for (let y = 0; y < height; y++) {
      const i = 4 * (width * y + Math.floor(width / 2))
      if ([89, 95, 49].every((channel, index) => Math.abs(channel - pixels[i + index]) < 4)) at.push(y)
    }
    const expected = (outer.top - rect.y) * height / rect.height
    assert.ok(at.length >= 1 && Math.abs(at[0] - expected) < 2,
      'The active indicator must paint at the original tab top edge: ' + JSON.stringify([at, expected]))
  }
  const renameAlert = value => `document.querySelector('[data-inline-rename] [role=alert]')?.innerText.includes(${JSON.stringify(value)})`
  const blankMenu = async () => {
    await js(`document.querySelector('[aria-label="Explorer background"]').dispatchEvent(
      new MouseEvent('contextmenu', { clientX: 105, clientY: 160, bubbles: true, cancelable: true }))`)
    await until("!!document.querySelector('[role=menu][aria-label=\"Explorer actions\"]')", 'Explorer blank-area context menu should open')
  }
  const menuPaint = () => js(`(() => {
    const menu = document.querySelector('[role="menu"][aria-label="Explorer actions"]')
    const row = menu.querySelector('[role="menuitem"]')
    const surface = getComputedStyle(menu)
    const item = getComputedStyle(row)
    const wrapper = getComputedStyle(menu.firstElementChild)
    return { width: Math.round(menu.getBoundingClientRect().width), left: Math.round(menu.getBoundingClientRect().left),
      radius: surface.borderRadius, borderMatchesDeviceSnap: Math.round(parseFloat(surface.borderTopWidth) * devicePixelRatio) === Math.max(1, Math.floor(devicePixelRatio)),
      outlineColor: surface.borderTopColor, surface: surface.backgroundColor,
      padding: wrapper.padding, height: row.offsetHeight, itemRadius: item.borderRadius, itemPadding: item.paddingLeft,
      fontSize: item.fontSize, icons: menu.querySelectorAll('svg').length }
  })()`)
  const editMonaco = async value => {
    const sourceInput = 'main [data-code-editor][data-ready="true"][data-read-only="false"] .monaco-editor :is(.native-edit-context, textarea, [role=code] [contenteditable])'
    const query = JSON.stringify(sourceInput)
    await until(`!!document.querySelector(${query})`, 'Expected an editable Monaco input')
    assert.ok(await js(`(() => {
      const input = document.querySelector(${query})
      input.focus()
      return document.activeElement === input || input.contains(document.activeElement)
    })()`), 'The editable Monaco input owns focus before keyboard input')
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
    const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 }
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...selectAll })
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...selectAll })
    await win.webContents.debugger.sendCommand('Input.insertText', { text: value })
  }
  const untilDisk = async (filePath, expected, message) => {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (existsSync(filePath) && readFileSync(filePath, 'utf8') === expected) return
      await wait(100)
    }
    throw new Error(`${message}: ${await js("document.querySelector('main')?.innerText.slice(-300)")}`)
  }
  const explorerShortcut = async (label, key) => {
    await js(`(() => { const row = ${explorerRow(label)}; row.focus(); row.dispatchEvent(
      new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, ctrlKey: true, bubbles: true, cancelable: true })) })()`)
    await wait(100)
  }
  const dropOnFolder = async (source, folder) => {
    const highlight = await js(`(async () => {
      const item = [...document.querySelectorAll('[data-explorer-entry]')].find(
        row => row.dataset.explorerEntry === 'src/' + ${JSON.stringify(source)})
      const target = ${explorerRow(folder)}
      const dataTransfer = new DataTransfer()
      const drag = (node, event) => node.dispatchEvent(new DragEvent(event, { dataTransfer, bubbles: true, cancelable: true }))
      drag(item, 'dragstart')
      const idle = getComputedStyle(target).backgroundColor
      drag(target, 'dragover')
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const style = getComputedStyle(target)
      const highlight = { visible: style.backgroundColor !== idle, shadow: style.boxShadow,
        fullRow: target.getBoundingClientRect().width === target.parentElement.getBoundingClientRect().width }
      drag(target, 'drop')
      drag(item, 'dragend')
      return highlight
    })()`)
    assert.deepEqual(highlight, { visible: true, shadow: 'none', fullRow: true })
    assert.ok(!await js("document.querySelector('dialog[open]')"), 'Internal file drag has no confirmation')
  }
  const openProjectFile = async name => {
    await until(hasExplorerText('src'), 'Expected root contents immediately after choosing a project')
    const open = await js(`[...document.querySelectorAll('[aria-label="Project files"] button')].find(button => button.textContent.trim() === 'src')?.getAttribute('aria-expanded') === 'true'`)
    if (!open) await clickText('[aria-label="Project files"] button', 'src')
    await until(hasExplorerText(name), 'Expected an expanded directory to show ' + name)
    await clickText('[aria-label="Project files"] button', name)
  }
  const pick = async (folder, keyboard = false) => {
    folderPicks.push(folder)
    if (keyboard) await pressPaletteKey('Enter')
    else await clickText('[data-command-id]', 'Add project')
    for (let attempt = 0; folderPicks.length && attempt < 30; attempt++) await wait(100)
    assert.equal(folderPicks.length, 0, 'The Add Project action must call the native picker')
  }
  const chooseNewThreadProject = async () => {
    if (!await js(`!!document.querySelector('dialog[open] [data-command-id="choose-project"]')`)) return
    await clickText('[data-command-id]', 'New thread in...')
    const names=await projectNames()
    if(names.length) await clickText('[data-command-id]', names.includes('Alpha') ? 'Alpha' : names[0])
    else await pick(alpha)
    await until("!document.querySelector('dialog[open]')", 'Real project selected for new Chat View thread')
  }
  const verifyFirstSyntaxPaint = async (open, probe, description) => {
    await js(`(() => {
      const frames = window.firstTidecodeSyntaxFrames = [];
      function inspect() {
        const lines = [...document.querySelectorAll('main .monaco-editor .view-line')];
        if (lines.some(line => line.textContent.replaceAll('\\u00a0', ' ').includes(${JSON.stringify(probe)}))) {
          frames.push(lines.slice(0, 12).map(line => [...line.querySelectorAll('span[class]')]
            .filter(token => token.textContent.trim())
            .map(token => [token.textContent, getComputedStyle(token).color])));
        }
        if (frames.length < 10) requestAnimationFrame(inspect);
      }
      requestAnimationFrame(inspect);
    })()`)
    await open()
    await until('window.firstTidecodeSyntaxFrames.length === 10', description + ' renders', 120)
    const frames = await js('window.firstTidecodeSyntaxFrames')
    assert.ok(new Set(frames[0].flat().map(([, color]) => color)).size > 1, description + ' starts colored')
    for (const frame of frames.slice(1)) assert.deepEqual(frame, frames[0], description + ' does not recolor after first paint')
  }
  const previewHas = value => `[...document.querySelectorAll('main .monaco-editor .view-lines')].some(el =>
    !el.closest('[aria-label="AI conversation"]') && el.textContent.includes(${JSON.stringify(value)}))`
  const checkDocumentLineEndings = async () => {
    for (const [file, original, edited] of [
      ['format.txt', '\uFEFFfirst\r\nsecond\r\n', '\uFEFFedited first\r\nnext line\r\n'],
      ['mixed.txt', 'first\r\nsecond\n', 'edited first\nnext line\n'],
      ['legacy-cr.txt', '\uFEFFfirst\rsecond\r', '\uFEFFedited first\r\nnext line\r\n'],
    ]) {
      const disk = path.join(alpha, 'src', file)
      await openProjectFile(file)
      await until(previewHas('second'), file + ' should open as normal text')
      await until("!!document.querySelector('main [data-code-editor][data-ready=true][data-read-only=false]')", file + ' must be editable')
      assert.equal(readFileSync(disk, 'utf8'), original, 'Opening preserves original bytes')
      await click('Close ' + file)
      assert.equal(readFileSync(disk, 'utf8'), original, 'Closing without edits preserves original bytes')
      await openProjectFile(file)
      await editMonaco('edited first\nnext line\n')
      await untilDisk(disk, edited, 'Autosave chooses the predominant supported ending and keeps the BOM')
      await click('Close ' + file)
      await openProjectFile(file)
      await until(previewHas('next'), file + ' reopens after saving')
      assert.equal(readFileSync(disk, 'utf8'), edited)
      await click('Close ' + file)
    }
  }
  const waitForThread = async title => {
    await until(`document.querySelector('[aria-label="You"]')?.textContent === ${JSON.stringify(title)}`,
      'Expected selected thread: ' + title)
    // Wait for both async mock diff calculations before unmounting the thread.
    await until(`[...document.querySelectorAll('[data-diff-viewer]')].filter(viewer =>
      viewer.querySelector('.line-insert, .char-insert')).length === 2`, 'Mock file diffs did not finish rendering', 130)
  }
  const historyTitles = launcherRecent
  const noMockComposerControls = () => js(`!document.querySelector(
    '[aria-label="Terminal execution mode (UI only)"], [aria-label="Git branch (UI preview)"]')`)
  const composerHasHint = () => js(`document.querySelector('textarea[aria-label="Message"]').closest('footer').textContent.includes('Enter to send')`)
  try {
    await loaded
    await wait(500)
    if(mutationSmoke){
      console.log('mutation fixture: select view');await selectView('Editor View','editor')
      if(externalAccessSmoke){await click('Projects');await pick(beta);await until(hasExplorerText('src'),'Other registered project loaded')}
      await click('Projects');await pick(alpha)
      await until(hasExplorerText('src'),'Mutation project loaded')
      console.log('mutation fixture: connect');const connected=await js('(async()=>{const signed=await window.tidecodeAi.signIn();if(!signed.ok)return signed;return window.tidecodeAi.refreshModels()})()')
      assert.ok(connected.ok,JSON.stringify(connected))
      await until("(async()=>!!(await window.tidecodeProjects.readWorkspaceState()).value?.projectId)()", 'Project selection persisted')
      console.log('mutation fixture: reload');await win.webContents.reload()
      await until("!!document.querySelector('textarea[aria-label=Message]') && !![...document.querySelectorAll('[role=combobox][aria-label=Model]')].find(el=>el.textContent.includes('GPT-6'))",'Mutation model restored')
      const answer=async(prompt)=>{
        await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes("+JSON.stringify(prompt+' complete.')+") && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'Mutation answer: '+prompt,100)
      }
      const send=async prompt=>{await type('Message',prompt);await click('Send message')}
      const pending=()=>until("!!document.querySelector('[data-approval-dock][data-expanded=true]') && !!document.querySelector('[aria-label=\x22Approval request\x22]')",'Actual approval visible',100)
      const decide=async label=>clickText('[aria-label="Approval request"] button',label)
      if(externalAccessSmoke){
        await click('Approval mode');await clickText('[role=option]','Full access')
        await send('External access fixture');await answer('External access fixture')
        const local=path.join(alpha,'src','external-smoke.txt'),outside=path.join(beta,'external-smoke.txt')
        assert.equal(readFileSync(local,'utf8'),'workspace')
        assert.equal(readFileSync(outside,'utf8'),'outside')
        assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;')
        assert.ok(!await js("!!document.querySelector('[data-approval-dock]')"))
        await js("document.querySelector('[aria-label=\\x22Agent activity\\x22] button')?.click()")
        await until("[...document.querySelectorAll('[data-activity-kind=change]')].filter(el=>el.getClientRects().length).length===3",'One mixed patch renders three applied file receipts')
        assert.ok(await js("Array.from(document.querySelectorAll('[data-activity-kind=change]')).some(el=>el.textContent.includes('Edited src/main.ts'))"))
        assert.ok(await js("Array.from(document.querySelectorAll('[data-activity-kind=change]')).some(el=>el.textContent.includes('Created src/external-smoke.txt'))"))
        await js("Array.from(document.querySelectorAll('[data-chat-diff-action]')).find(el=>el.textContent.includes('Edited src/main.ts')).click()")
        await until("!!document.querySelector('button[aria-label=\x22main.ts (chat diff)\x22]')",'Edited receipt opens a diff tab')
        const turn=await js("[...document.querySelectorAll('[aria-label=You]')].at(-1).dataset.turnId")
        await js('document.querySelector('+JSON.stringify('button[data-revert-turn="'+turn+'"]')+').click()')
        await until("!!document.querySelector('[data-revert-preview=true]')",'Mixed-scope revert preview')
        assert.equal(require('node:fs').existsSync(local),false);assert.equal(require('node:fs').existsSync(outside),false);assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
        await until("!document.querySelector('button[aria-label=\x22main.ts (chat diff)\x22]')",'Reverting edit closes its diff even though main.ts still exists')

        await js("document.querySelector('textarea[aria-label=\\x22Edit message\\x22]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
        await until("!document.querySelector('[data-revert-preview=true]')",'Mixed-scope redo')
        assert.equal(readFileSync(local,'utf8'),'workspace');assert.equal(readFileSync(outside,'utf8'),'outside');assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;')
        // Ordinary inline editing must not swallow a new main-composer send.
        await js('document.querySelector('+JSON.stringify('[aria-label=You][data-turn-id="'+turn+'"] [data-user-surface]')+').click()')
        await until("!!document.querySelector('textarea[aria-label=\\x22Edit message\\x22]')",'Ordinary edit open')
        await send('Main composer ordinary fixture');await answer('Main composer ordinary fixture')
        await until("!document.querySelector('textarea[aria-label=\\x22Edit message\\x22]') && document.querySelector('textarea[aria-label=Message]').value===''",'New main message exits ordinary edit and clears sent draft')
        assert.equal(readFileSync(local,'utf8'),'workspace')
        await selectView('Chat View','chat')
        const visible="([...document.querySelectorAll('[aria-label=Conversation]')].filter(el=>el.getClientRects().length).at(-1))"
        await until(visible+"?.textContent.includes('Main composer ordinary fixture complete.')",'Chat shares existing thread')
        await js(visible+".querySelector('[data-activity-kind=work] > button').click()")
        await until(visible+".querySelector('[data-chat-diff-action]')!==null",'Restored historical receipt can be reopened')
        await js("Array.from("+visible+".querySelectorAll('[data-chat-diff-action]')).find(el=>el.textContent.includes('Edited src/main.ts')).click()")
        await until("!!document.querySelector('button[aria-label=\x22main.ts (chat diff)\x22]')",'Chat View edit diff opens')
        await js(visible+'.querySelector('+JSON.stringify('button[data-revert-turn="'+turn+'"]')+').click()')
        await until("!!document.querySelector('[data-revert-preview=true]')",'Revert in Chat View')
        await until("!document.querySelector('button[aria-label=\x22main.ts (chat diff)\x22]')",'Chat View reverted diff closes')

        assert.equal(require('node:fs').existsSync(local),false);assert.equal(require('node:fs').existsSync(outside),false)
        rejectNextRedo=true
        await send('Main composer redo fixture')
        await until("Array.from(document.querySelectorAll('[role=alertdialog]')).some(el=>el.textContent.includes('Synthetic redo refusal'))",'Failed redo leaves send blocked')
        assert.equal(require('node:fs').existsSync(local),false)
        assert.equal(require('node:fs').existsSync(outside),false)
        assert.equal(await js(visible+".querySelectorAll('[aria-label=You]').length"),2,'Failed redo did not send')
        assert.equal(await js("Array.from(document.querySelectorAll('textarea[aria-label=Message]')).find(el=>el.getClientRects().length).value"),'Main composer redo fixture','Failed redo preserves main draft')
        await clickText('[role=alertdialog] button','Close')
        await click('Send message')
        await until(visible+"?.textContent.includes('Main composer redo fixture complete.') && !document.querySelector('[data-revert-preview=true]')",'Restored workspace before new main send')
        assert.equal(readFileSync(local,'utf8'),'workspace');assert.equal(readFileSync(outside,'utf8'),'outside')
        assert.equal(await js(visible+".querySelectorAll('[aria-label=You]').length"),3,'Main send preserves original turns')
        assert.deepEqual((await js("window.tidecodeAi.pendingReverts()")).value,[])
        assert.deepEqual(errors,[])
        console.log('PASS: cross-project Revert/Redo, ordinary edit main send, failed redo preserves draft, successful redo before main send')
        app.exit(0);return
      }
      if(workspaceMentionSmoke){
        const visible="([...document.querySelectorAll('[aria-label=Conversation]')].filter(el=>el.getClientRects().length).at(-1))"
        const visibleInput="([...document.querySelectorAll('textarea[aria-label=Message]')].find(el=>el.getClientRects().length))"
        const waitReply=async count=>until(visible+".querySelectorAll('[aria-label=You]').length==="+count+" && [...document.querySelectorAll('button[aria-label=\\x22Send message\\x22]')].some(el=>el.getClientRects().length)",'New mention message complete',120)
        // A real attachment and project image of the same extension must use
        // the same file glyph. Use in-page clipboard events; no OS clipboard.
        await js("(()=>{const field="+visibleInput+";field.focus();const bytes=Uint8Array.from(atob("+JSON.stringify(imageFixture.toString('base64'))+"),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'preview.png',{type:'image/png'}));field.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}))})()")
        await until(visibleInput+".value.includes('@preview.png')",'Attached image mention staged')
        await click('Send message');await waitReply(1)
        console.log('Workspace mention fixture: sent attached image')
        await type('Message','@preview')
        const attachmentOption='[role=option][aria-label="Attachment: @attachments/preview.png"]',fileOption='[role=option][aria-label="File: src/preview.png"]'
        await until("!!document.querySelector("+JSON.stringify(attachmentOption)+")&&!!document.querySelector("+JSON.stringify(fileOption)+")",'Workspace image and attachment discoverable')
        const icon=selector=>js("(()=>{const svg=document.querySelector("+JSON.stringify(selector)+").querySelector('svg[data-file-icon]');return [svg.dataset.fileIcon,svg.innerHTML]})()")
        assert.deepEqual(await icon(attachmentOption),await icon(fileOption),'Both image references use the same Explorer icon')
        console.log('Workspace mention fixture: icon match')
        await js("document.querySelector("+JSON.stringify(fileOption)+").click()")
        const mark="document.querySelector('mark[data-image-path=\\x22src/preview.png\\x22]')"
        await until("!!"+mark,'Workspace image is bound in the composer')
        await wait(150)
        const beforeHover=workspaceImageReads
        const bounds=await js(mark+".getBoundingClientRect().toJSON()")
        await mouse('mouseMoved',1,1)
        await mouse('mouseMoved',bounds.left+5,bounds.top+bounds.height/2)
        await wait(120)
        if(workspaceImageReads===beforeHover){
        await js("(()=>{const r="+mark+".getBoundingClientRect();"+visibleInput+".dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',bubbles:true,clientX:r.left+4,clientY:r.top+r.height/2}))})()")
        }
        for(let i=0;i<30&&workspaceImageReads===beforeHover;i++)await wait(50)
        assert.ok(workspaceImageReads>beforeHover,'Workspace mention hover requested its guarded image')
        const imageTip="([...document.querySelectorAll('[role=tooltip] img')].find(el=>el.getClientRects().length&&el.src.startsWith('blob:')))"
        try{await until("!!"+imageTip,'Workspace draft image preview appears',80)}catch(error){
          console.log('Workspace image hover:',await js("(()=>{const r="+mark+".getBoundingClientRect(),field="+visibleInput+";return {rect:r.toJSON(),hit:document.elementFromPoint(r.left+4,r.top+r.height/2)?.outerHTML.slice(0,160),value:field.value,tooltips:[...document.querySelectorAll('[role=tooltip]')].map(e=>({text:e.textContent,html:e.outerHTML.slice(0,350)}))}})()"))
          throw error
        }
        assert.equal(await js(imageTip+".naturalWidth"),64)
        console.log('Workspace mention fixture: workspace draft hover')
        await js(visibleInput+".dispatchEvent(new PointerEvent('pointerout',{pointerType:'mouse',bubbles:true,relatedTarget:document.body}))")
        await until("!"+imageTip,'Workspace preview leaves and releases URL')
        await click('Send message');await waitReply(2)
        console.log('Workspace mention fixture: sent workspace image')
        const stored=(await js("window.tidecodeChatHistory.list()")).value[0]
        const messages=(await js("window.tidecodeChatHistory.read("+JSON.stringify(stored.id)+")")).value
        assert.equal(messages.filter(message=>message.role==='user').at(-1).draft.mentions[0].path,'src/preview.png')
        const sent=visible+".querySelector('[data-image-reference=\\x22src/preview.png\\x22]')"
        await js(sent+".focus({preventScroll:true})")
        await until("!!"+imageTip,'Sent workspace image preview appears')
        console.log('Workspace mention fixture: sent image hover')
        await js(sent+".blur()")
        await until("!"+imageTip,'Sent image preview closes')
        // File and folder drag via the actual Explorer/compose handlers,
        // with the synthetic event avoiding a native shell drag in the fixture.
        await openProjectFile('main.ts')
        await type('Message','before after')
        const dragToChat=async(row,caret)=>js("(()=>{const source=document.querySelector("+JSON.stringify('[data-explorer-entry="'+row+'"]')+"),field="+visibleInput+";field.focus();field.setSelectionRange("+caret+","+caret+");const dataTransfer=new DataTransfer();const event=(element,type)=>element.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}));event(source,'dragstart');event(field,'dragover');event(field,'drop');event(source,'dragend');return field.value})()")
        await dragToChat('src/main.ts',7)
        await until(visibleInput+".value.includes('@main.ts')",'Explorer file dropped into chat as a mention')
        assert.equal(await js(visibleInput+".value"),"before @main.ts after")
        console.log('Workspace mention fixture: file drop')
        await dragToChat('src',(await js(visibleInput+".value")).length)
        await until(visibleInput+".value.includes('@src')",'Explorer folder dropped into chat as a mention')
        console.log('Workspace mention fixture: folder drop')
        assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','Mention drop does not move or edit source')
        await click('Send message');await waitReply(3)
        console.log('Workspace mention fixture: sent dropped mentions')
        const after=(await js("window.tidecodeChatHistory.read("+JSON.stringify(stored.id)+")")).value
        assert.deepEqual(after.filter(message=>message.role==='user').at(-1).draft.mentions.map(item=>[item.path,item.kind]),[['src/main.ts','file'],['src','directory']])
        await selectView('Chat View','chat')
        console.log('Workspace mention fixture: switched view')
        await until("!!"+sent,'Historical workspace image appears in Chat View too')
        await js(sent+".focus({preventScroll:true})")
        await until("!!"+imageTip,'Historical image preview uses its chat project in Chat View')
        await js(sent+".blur()")
        assert.deepEqual(errors,[])
        console.log('PASS: same attachment/workspace icon, draft and historical image preview, bound file/folder drag, no disk changes, both views')
        app.exit(0);return
      }
      if(serviceTierSmoke){
        const verifySelectorFonts=async()=>{
          const typography=await js("(()=>{const labels=['Approval mode','Model','Reasoning effort'];return labels.map(label=>{const el=[...document.querySelectorAll('button[role=combobox]')].find(b=>b.getAttribute('aria-label')===label&&b.getClientRects().length);const css=getComputedStyle(el);return [css.fontFamily,css.fontSize,css.fontWeight,css.lineHeight]})})()")
          assert.deepEqual(typography[1],typography[0],'Model and approval trigger typography')
          assert.deepEqual(typography[2],typography[0],'Reasoning and approval trigger typography')
          await click('Approval mode')
          const selectedWeight=await js("getComputedStyle(document.querySelector('[role=listbox][aria-label=\\x22Approval mode\\x22] [aria-selected=true]')).fontWeight")
          const regularWeight=await js("getComputedStyle(document.querySelector('[role=listbox][aria-label=\\x22Approval mode\\x22] [aria-selected=false]')).fontWeight")
          const rowCss="el=>{const css=getComputedStyle(el);return [css.paddingTop,css.paddingRight,css.borderRadius,css.minHeight,css.fontWeight,css.lineHeight,css.backgroundColor]}"
          const approvalSelected=await js("("+rowCss+")(document.querySelector('[role=listbox][aria-label=\\x22Approval mode\\x22] [aria-selected=true]'))")
          const approvalNormal=await js("("+rowCss+")(document.querySelector('[role=listbox][aria-label=\\x22Approval mode\\x22] [aria-selected=false]'))")
          await click('Approval mode')
          await click('Model')
          const modelWeights=await js("(()=>{const list=document.querySelector('[role=listbox][aria-label=Model]');return [getComputedStyle(list.querySelector('[aria-selected=true] [data-model-name]')).fontWeight,getComputedStyle(list.querySelector('[aria-selected=false] [data-model-name]')).fontWeight,getComputedStyle(list.querySelector('[aria-selected=true] small')).fontWeight]})()")
          assert.deepEqual(modelWeights,[selectedWeight,regularWeight,typography[0][2]],'Model row selection weight and provider subtitle')
          const panelSize=await js("(()=>{const list=document.querySelector('[role=listbox][aria-label=Model]');return [Math.round(list.getBoundingClientRect().width),getComputedStyle(list).maxHeight,getComputedStyle(list.querySelector('[role=option]')).minHeight]})()")
          assert.ok(panelSize[0]>=250&&panelSize[0]<=260,'Model panel is slightly wider: '+panelSize)
          assert.deepEqual(panelSize.slice(1),['180px','38px'],'Model list and rows are compact')
          // Model names never display a tooltip, even if clipped.
          const name="document.querySelector('[role=listbox][aria-label=Model] [data-model-name]')"
          const rect=await js(name+".getBoundingClientRect().toJSON()")
          const modelName=await js(name+".textContent")
          await mouse('mouseMoved',rect.left+10,rect.top+8)
          await wait(220)
          assert.equal(await js("Array.from(document.querySelectorAll('[role=tooltip]')).some(e=>e.textContent==="+JSON.stringify(modelName)+")"),false,'Unclipped name has no tooltip')
          await js(name+".style.maxWidth='28px'")
          await mouse('mouseMoved',rect.left+9,rect.top+7)
          await wait(220)
          assert.equal(await js("Array.from(document.querySelectorAll('[role=tooltip]')).some(e=>e.textContent==="+JSON.stringify(modelName)+")"),false,'Clipped model name has no tooltip')
          await mouse('mouseMoved',1,1)
          await js(name+".style.removeProperty('max-width')")

          await click('Model')
          await click('Reasoning effort')
          const reasonSelected=await js("("+rowCss+")(document.querySelector('[role=listbox][aria-label=\\x22Reasoning effort\\x22] [aria-selected=true]'))")
          const reasonNormal=await js("("+rowCss+")(document.querySelector('[role=listbox][aria-label=\\x22Reasoning effort\\x22] [aria-selected=false]'))")
          assert.deepEqual(reasonSelected,approvalSelected,'Reasoning selected option exactly matches approval')
          assert.deepEqual(reasonNormal.slice(0,6),approvalNormal.slice(0,6),'Reasoning regular option geometry and typography match approval')
          await click('Reasoning effort')
        }
        await verifySelectorFonts()
        const group='[aria-label="Service Tier options"]'
        const checkTier=async expected=>{
          await click('Reasoning effort')
          await until("!!document.querySelector("+JSON.stringify(group+' [role="option"][aria-selected="true"]')+")",'Tier group shown')
          assert.equal(await js("document.querySelector("+JSON.stringify(group+' [role="option"][aria-selected="true"]')+").textContent.trim()"),expected)
        }
        await checkTier('Standard')
        const geometry=await js("(()=>{const group=document.querySelector("+JSON.stringify(group)+"),list=group.querySelector('[role=listbox]');return {width:list.getBoundingClientRect().width,rows:[...list.querySelectorAll('button')].map(b=>b.getBoundingClientRect().toJSON())}})()")
        for(const row of geometry.rows)assert.ok(Math.abs(row.width-geometry.width)<=1,'Full-width tier row: '+JSON.stringify(geometry))
        const fastRow=geometry.rows[1]
        const fastButton="document.querySelector("+JSON.stringify(group+' [role="option"]:last-child')+")"
        await mouse('mouseMoved',1,1)
        await wait(180)
        const neutral=await js("getComputedStyle("+fastButton+").backgroundColor")
        await mouse('mouseMoved',fastRow.right-6,fastRow.top+fastRow.height/2)
        await until(fastButton+".matches(':hover')",'Fast hover reaches right edge')
        await until("getComputedStyle("+fastButton+").backgroundColor!=="+JSON.stringify(neutral),'Fast row paints a hover fill')
        await mouse('mouseMoved',1,1)
        await until("getComputedStyle("+fastButton+").backgroundColor==="+JSON.stringify(neutral),'Fast hover clears when leaving')
        await clickText(group+' [role="option"]','Fast')
        await until("(async()=>(await window.tidecodeSettings.read()).value.chatServiceTier==='fast' )()",'Fast selection saved')
        await win.webContents.reload()
        await until("!!document.querySelector('button[aria-label=\"Reasoning effort\"]')",'Reasoning restores on reload')
        await checkTier('Fast')
        await clickText(group+' [role="option"]','Fast')
        await send('Tier tool fixture')
        for(let i=0;i<150&&!releaseTierStep;i++)await wait(100)
        assert.ok(releaseTierStep,'Fast request started')
        assert.equal(mutationRequests[0].service_tier,'fast')
        await checkTier('Fast')
        await clickText(group+' [role="option"]','Standard')
        await type('Message','Queued standard fixture');await click('Queue message')
        await until("(async()=>((await window.tidecodeAi.followUps()).value??[]).length===1)()",'Standard follow-up persisted')
        const queue=await js("(async()=>(await window.tidecodeAi.followUps()).value)()")
        assert.equal(queue[0].serviceTier,'standard')
        releaseTierStep()
        await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Standard reply.') && !!document.querySelector('button[aria-label=\"Send message\"]')",'Fast tool and queued Standard complete',150)
        assert.deepEqual(mutationRequests.map(request=>request.service_tier),['fast','fast',undefined])
        await selectView('Chat View','chat')
        await verifySelectorFonts()
        await checkTier('Standard')
        await clickText(group+' [role="option"]','Fast')
        await click('Reasoning effort')
        await clickText('[role=listbox][aria-label="Reasoning effort"] [role=option]','High')
        await checkTier('Fast')
        assert.equal(await js("document.querySelector('[role=listbox][aria-label=\"Reasoning effort\"] [aria-selected=true]').textContent.trim()"),'High')
        assert.deepEqual(errors,[])
        console.log('PASS: grouped service tier, full-width hover, separate reasoning, preference reload, Fast tool continuation and queued Standard in both views')
        app.exit(0);return
      }
      if(chatLinksSmoke){
        await send('Show links')
        const linkSelector='[aria-label="Conversation"] [data-response-body] a'
        const clickLink=label=>clickText(linkSelector,label)
        await until("Array.from(document.querySelectorAll("+JSON.stringify(linkSelector)+")).some(el=>el.textContent==='Documentation')", 'Assistant Markdown link rendered')
        const appUrl=win.webContents.getURL()
        assert.deepEqual(externalChatLinks, [], 'Links do not auto-launch')
        await clickLink('Documentation')
        assert.deepEqual(externalChatLinks, ['https://example.org/docs?q=one#start'])
        assert.equal(win.webContents.getURL(),appUrl,'Main window stays in TideCode')
        await selectView('Chat View','chat')
        await until("Array.from(document.querySelectorAll("+JSON.stringify(linkSelector)+")).some(el=>el.textContent==='http://example.org/plain' && el.getClientRects().length)", 'Chat View URL rendered')
        await clickLink('http://example.org/plain')
        assert.deepEqual(externalChatLinks, ['https://example.org/docs?q=one#start','http://example.org/plain'])
        // A new-window request must also be sent to the OS, not create an Electron window.
        await js("window.open('https://example.org/new-window','_blank')")
        await wait(150)
        assert.deepEqual(externalChatLinks, ['https://example.org/docs?q=one#start','http://example.org/plain','https://example.org/new-window'])
        await js("window.open('mailto:test@example.org','_blank')")
        await js("window.open('file:///C:/Windows/','_blank')")
        await wait(150)
        assert.equal(externalChatLinks.length,3,'Non-web protocols never reach the OS opener')
        assert.equal(win.webContents.getURL(),appUrl)
        assert.equal(BrowserWindow.getAllWindows().length,1)
        assert.deepEqual(errors,[])
        console.log('PASS: Chat and Editor Markdown URLs use the OS browser; new-window requests and unsafe protocols cannot navigate Electron')
        app.exit(0);return
      }
      if(contextRevertSmoke){
        await send('Hi')
        await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Hello.') && !!document.querySelector('button[aria-label=\"Send message\"]')",'First answer completed',150)
        await send('Patch fixture');await pending();await decide('Approve');await answer('Patch fixture')
        const history=await js('(async()=>{const threads=(await window.tidecodeChatHistory.list()).value;return (await window.tidecodeChatHistory.read(threads[0].id)).value})()')
        const previous=history.at(-3).live.contextEstimate.usedTokens,full=history.at(-1).live.contextEstimate.usedTokens
        assert.ok(full>previous,'Later tool results increase context')
        const indicators="Array.from(document.querySelectorAll('[data-context-indicator]')).filter(el=>el.getClientRects().length)"
        const expectContext=(tokens,count=1)=>until("("+indicators+").length>="+count+" && ("+indicators+").every(el=>Number(el.dataset.contextUsed)==="+tokens+")",'Visible context indicators reflect '+tokens+' tokens')
        await expectContext(full)
        const revert=async turn=>{
          await js('document.querySelector('+JSON.stringify('button[data-revert-turn="'+turn+'"]')+').click()')
          await until("!!document.querySelector('[data-revert-preview=true]') && !!document.querySelector('textarea[aria-label=\"Edit message\"]')",'Real Revert preview')
        }
        await revert(history.at(-2).turnId);await expectContext(previous,2)
        assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
        assert.ok(await js("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Patch fixture complete.')"))
        await selectView('Chat View','chat');await expectContext(previous,2)
        await selectView('Editor View','editor');await expectContext(previous,2)
        const owningTab=await js("document.querySelector('[aria-label=\"Open chats\"] [aria-pressed=true]').dataset.tabId")
        await click('New chat')
        await until("!document.querySelector('[data-revert-preview=true]')",'Other chat independent')
        await js('document.querySelector('+JSON.stringify('button[data-tab-id="'+owningTab+'"]')+').click()')
        await until("!!document.querySelector('[data-revert-preview=true]')",'Owning preview returns')
        await expectContext(previous,2)
        const dismiss=async()=>{
          await js("document.querySelector('textarea[aria-label=\"Edit message\"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
          await until("!document.querySelector('[data-revert-preview=true]')",'Redo restores original context')
          await expectContext(full)
          assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;')
        }
        await dismiss()
        await revert(history[0].turnId)
        // With no surviving turns, history usage is zero and only the system remains.
        await until("("+indicators+").length>=2 && ("+indicators+").every(el=>Number(el.dataset.contextUsed)>0 && Number(el.dataset.contextUsed)<"+previous+")",'First-turn revert removes all conversation context')
        await dismiss()
        assert.deepEqual(errors,[])
        console.log('PASS: context indicator reverts to saved prefix in both views and restores on Redo, without truncating history')
        app.exit(0);return
      }
      console.log('mutation fixture: error notice')
      await send('Notification fixture')
      await until("!!document.querySelector('[data-chat-history-notice]')",'Blocked send notice rendered')
      const noticeGeometry=await js(`(()=>{const n=document.querySelector('[data-chat-history-notice]'),b=n.querySelector('button'),footer=n.parentElement,input=footer.querySelector('textarea');const nr=n.getBoundingClientRect(),br=b.getBoundingClientRect();return {font:getComputedStyle(n).fontSize,button:br.width,buttonText:b.textContent,buttonHeight:br.height,fit:br.right<=nr.right && br.left>=nr.left,spacing:parseFloat(getComputedStyle(n).marginBottom),input:input.getBoundingClientRect().top>nr.bottom}})()`)
      assert.ok(noticeGeometry.fit && noticeGeometry.spacing>=6 && noticeGeometry.input && noticeGeometry.font==='13px' && noticeGeometry.buttonText==='Dismiss' && noticeGeometry.buttonHeight<=28,'Compact, untruncated notification with composer clearance: '+JSON.stringify(noticeGeometry))
      await clickText('[data-chat-history-notice] button','Dismiss')
      await until("!document.querySelector('[data-chat-history-notice]')",'Dismiss clears notification')
      await openProjectFile('main.ts')
      await until("!!document.querySelector('main .monaco-editor .view-line')",'Source editor renders')
      const editorTypography=await js(`(()=>{const line=document.querySelector('main .monaco-editor .view-line');const css=getComputedStyle(line);return [css.fontSize,css.lineHeight,css.fontFamily]})()`)
      console.log('mutation fixture: short prompt');await send('Hi')
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Hello.') && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'Short message completes')
      const short=await js(`(()=>{const user=document.querySelector('[aria-label=You]'),bubble=user.querySelector('[data-user-surface]'),reply=document.querySelector('[aria-label=Assistant]'),button=reply.querySelector('button[aria-label="Revert and edit this message"]'),row=button.closest('[class*="responseActions"]'),b=bubble.getBoundingClientRect(),r=row.getBoundingClientRect();return {width:b.width,userGap:user.getBoundingClientRect().bottom-b.bottom,shared:!!row.querySelector('button[aria-label="Copy response"]')&&!!row.querySelector('button[aria-label="Branch in new chat"]'),rightTurn:button.dataset.revertTurn===user.dataset.turnId,right:Math.abs(button.querySelector('svg').getBoundingClientRect().right-reply.querySelector('[data-response-body]').getBoundingClientRect().right)<1 && button===[...row.querySelectorAll('button')].at(-1),hidden:getComputedStyle(row).opacity==='0',noDuplicate:!user.querySelector('button[aria-label="Revert and edit this message"]')}})()`)
      assert.ok(short.width<50 && Math.abs(short.userGap)<1 && short.shared && short.rightTurn && short.right && short.noDuplicate,'Short user bubble keeps natural width; Revert shares the correct reply action row: '+JSON.stringify(short))
      await mouse('mouseMoved',1,1)
      const bubbleBefore=await js(`(()=>{const b=document.querySelector('[aria-label=You] [data-user-surface]');return {rect:b.getBoundingClientRect().toJSON(),background:getComputedStyle(b).backgroundColor}})()`)
      await mouse('mouseMoved',bubbleBefore.rect.x+bubbleBefore.rect.width/2,bubbleBefore.rect.y+bubbleBefore.rect.height/2)
      await until(`getComputedStyle(document.querySelector('[aria-label=You] [data-user-surface]')).backgroundColor!==${JSON.stringify(bubbleBefore.background)}`,'User bubble has subtle hover feedback')
      assert.deepEqual(await js(`document.querySelector('[aria-label=You] [data-user-surface]').getBoundingClientRect().toJSON()`),bubbleBefore.rect,'Hover does not change bubble geometry')
      await mouse('mouseMoved',1,1)
      console.log('mutation fixture: patch');await send('Patch fixture');await pending()
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
      console.log('mutation fixture: inspect approval');await js("document.querySelector('[aria-label=\x22Approval request\x22] [data-approval-inspect]').click()")
      await until("!!document.querySelector('[data-editor-chat-diff]')",'Proposed diff opens before approval')
      await until("!!document.querySelector('[data-editor-chat-diff] .modified .view-line')",'Proposed diff renders code line')
      const aiDiffTypography=await js(`(()=>{const line=document.querySelector('[data-editor-chat-diff] .modified .view-line');const css=getComputedStyle(line);return [css.fontSize,css.lineHeight,css.fontFamily]})()`)
      assert.deepEqual(aiDiffTypography,editorTypography,'AI full-file diff matches workspace editor typography')

      console.log('mutation fixture: approve patch');await decide('Approve');await answer('Patch fixture')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;')
      console.log('mutation fixture: reversible rollback')
      const beforeRevert=(await js('(async()=>{const threads=(await window.tidecodeChatHistory.list()).value;return (await window.tidecodeChatHistory.read(threads[0].id)).value})()'))
      const revertTurn=beforeRevert.at(-2).turnId
      await js(`document.querySelector('button[data-revert-turn="${revertTurn}"]').click()`)
      await until("!!document.querySelector('[data-revert-preview=true]') && !!document.querySelector('textarea[aria-label=\x22Edit message\x22]')",'True Revert shows reversible preview')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','The applied patch was actually undone')
      assert.ok(await js("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Patch fixture complete.')"),'Revert preview keeps succeeding assistant replies visible')
      const unchanged=(await js('(async()=>{const threads=(await window.tidecodeChatHistory.list()).value;return (await window.tidecodeChatHistory.read(threads[0].id)).value})()'))
      assert.deepEqual(unchanged,beforeRevert,'Preview does not truncate durable history')
      const otherPanel=await js("document.querySelector('[data-editor-chat-diff]').getBoundingClientRect().toJSON()")
      assert.ok(otherPanel.width>0,'The inspected change is available in a separate panel')
      await mouse('mousePressed',otherPanel.left+otherPanel.width/2,otherPanel.top+16,true);await mouse('mouseReleased',otherPanel.left+otherPanel.width/2,otherPanel.top+16)
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','Other panel click preserves reverted workspace')
      const activeTab=await js(`document.querySelector('[aria-label="Open chats"] [aria-pressed=true]').getBoundingClientRect().toJSON()`)
      await mouse('mousePressed',activeTab.left+activeTab.width/2,activeTab.top+activeTab.height/2,true);await mouse('mouseReleased',activeTab.left+activeTab.width/2,activeTab.top+activeTab.height/2)
      await wait(150)
      assert.ok(await js("!!document.querySelector('[data-revert-preview=true]')"),'Active tab header click preserves revert preview')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','Header click does not redo changes')
      const owningTab=await js("document.querySelector('[aria-label=\x22Open chats\x22] [aria-pressed=true]').dataset.tabId")
      await type('Edit message','Retained revert draft')
      await click('New chat')
      await until("!document.querySelector('[data-revert-preview=true]') && document.querySelector('[aria-label=\x22Open chats\x22] [aria-pressed=true]').dataset.tabId!=="+JSON.stringify(owningTab),'New chat action switches to a separate tab')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','New chat button and tab switch do not redo changes')
      assert.equal((await js('window.tidecodeAi.pendingReverts()')).value.length,1,'The revert journal remains pending on the other tab')
      await send('Hi')
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Hello.') && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'New chat answers normally during stable revert')
      await js("document.querySelector('[aria-label=Conversation] [aria-label=You] [data-user-surface]').click()")
      await until("!!document.querySelector('[aria-label=Conversation] textarea[aria-label=\x22Edit message\x22]')",'Other chat has ordinary inline editing despite pending revert')
      await type('Edit message','Hi, revised')
      await click('Send edited message');await clickText('[role=alertdialog] button','Replace and send')
      await until("!document.querySelector('[aria-label=Conversation] textarea[aria-label=\x22Edit message\x22]') && document.querySelector('[aria-label=Conversation]')?.textContent.includes('Hi, revised') && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'Other chat ordinary edit and resend succeeds')
      assert.equal((await js('window.tidecodeAi.pendingReverts()')).value.length,1,'Other chat edit never consumes original revert')
      await send('Other chat write fixture');await pending();await decide('Approve');await answer('Other chat write fixture')
      assert.equal(readFileSync(path.join(alpha,'src','other-chat.txt'),'utf8'),'other chat','Another chat can send and mutate during stable preview')
      assert.equal((await js('window.tidecodeAi.pendingReverts()')).value.length,1,'Other chat operation did not finalize the revert')

      await js("document.querySelector('[aria-label=\x22Open chats\x22] button[data-tab-id='+JSON.stringify("+JSON.stringify(owningTab)+")+']').click()")
      await until("!!document.querySelector('[data-revert-preview=true]') && document.querySelector('textarea[aria-label=\x22Edit message\x22]')?.value==='Retained revert draft'",'Returning to the owning tab restores the inline preview and draft')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','Returning did not redo or repeat undo')
      await selectView('Chat View','chat')
      await until("!!document.querySelector('[data-revert-preview=true]')",'Switching views retains the revert preview')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
      await selectView('Editor View','editor')
      await until("!!document.querySelector('[data-revert-preview=true]')",'Switching back to Editor retains the preview')

      writeFileSync(path.join(alpha,'src','main.ts'),'const answer = 99;')
      await wait(150)
      const chatBlank=await js(`(()=>{const area=document.querySelector('[aria-label="Conversation"]'),r=area.getBoundingClientRect();for(const x of [r.left+18,r.right-18,r.left+r.width/2])for(const y of [r.bottom-16,r.top+16,r.top+r.height/2]){const el=document.elementFromPoint(x,y);if(el&&area.contains(el)&&!el.closest('form,button'))return {x,y}}})()`)
      assert.ok(chatBlank,'A real empty point in AI conversation is available')
      await mouse('mousePressed',chatBlank.x,chatBlank.y,true);await mouse('mouseReleased',chatBlank.x,chatBlank.y)
      await until("!document.querySelector('textarea[aria-label=\x22Edit message\x22]') && document.querySelector('[aria-label=Conversation]')?.textContent.includes('Patch fixture complete.')",'Click outside within chat redoes and restores conversation')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;','Redo restores exact patch bytes')
      assert.equal(readFileSync(path.join(simulatedBin,'redo-displaced-main.ts'),'utf8'),'const answer = 99;','Displaced newer file is recoverable')
      assert.equal(readFileSync(path.join(alpha,'src','other-chat.txt'),'utf8'),'other chat','Redo preserves unrelated work')

      assert.deepEqual((await js("window.tidecodeAi.pendingReverts()")).value,[],'Successful redo clears journal session')
      console.log('mutation fixture: edit and resend commits rollback')
      await js(`document.querySelector('[aria-label=You][data-turn-id="${revertTurn}"] [data-user-surface]').click()`)
      await until("!!document.querySelector('textarea[aria-label=\x22Edit message\x22]')",'Ordinary bubble click opens edit, not rollback')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;','Ordinary edit preview does not touch project files')
      const editRevertButton=await js(`document.querySelector('button[data-revert-turn="${revertTurn}"]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved',editRevertButton.left+editRevertButton.width/2,editRevertButton.top+editRevertButton.height/2)
      await mouse('mousePressed',editRevertButton.left+editRevertButton.width/2,editRevertButton.top+editRevertButton.height/2,true)
      await mouse('mouseReleased',editRevertButton.left+editRevertButton.width/2,editRevertButton.top+editRevertButton.height/2)
      await until("!!document.querySelector('[data-revert-preview=true]')",'One real Revert click from ordinary edit enters workspace preview')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
      await js("document.querySelector('textarea[aria-label=\x22Edit message\x22]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
      await until("!document.querySelector('[data-revert-preview=true]')",'Dismiss test preview restores original')
      await js(`document.querySelector('[aria-label=You][data-turn-id="${revertTurn}"] [data-user-surface]').click()`)
      await until("!!document.querySelector('textarea[aria-label=\x22Edit message\x22]')",'Reopened normal inline edit')
      await type('Edit message','Read restored fixture')
      await click('Send edited message')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;','Confirmation precedes rollback')
      await clickText('[role=alertdialog] button','Replace and send')
      await until("!document.querySelector('textarea[aria-label=\x22Edit message\x22]') && document.querySelector('[aria-label=Conversation]')?.textContent.includes('Read restored fixture complete.') && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'Confirmed replacement sends and commits rollback',100)
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;','Resend actually rolls the old tool change back')
      assert.deepEqual((await js("window.tidecodeAi.pendingReverts()")).value,[])
      assert.ok(!(await js(`!!document.querySelector('[aria-label=You][data-turn-id="${revertTurn}"]')`)),'Old chat turn removed only after successful rollback')
      // Finalize an existing preview from Chat View without repeating undo.
      await send('Patch fixture');await pending();await decide('Approve');await answer('Patch fixture')
      await selectView('Chat View','chat')
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Patch fixture complete.')",'Existing thread is visible in Chat View')
      const previewTurn=await js("[...document.querySelectorAll('[aria-label=You]')].at(-1).dataset.turnId")
      await js(`document.querySelector('button[data-revert-turn="${previewTurn}"]').click()`)
      await until("!!document.querySelector('[data-revert-preview=true]')",'Chat View Revert preview is active')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
      await type('Edit message','Read restored fixture');await click('Send edited message');await clickText('[role=alertdialog] button','Replace and send')
      await until("!document.querySelector('textarea[aria-label=\x22Edit message\x22]') && !!document.querySelector('button[aria-label=\x22Send message\x22]') && !document.querySelector('[aria-label=Conversation]')?.textContent.includes('Patch fixture complete.')",'Chat View preview finalizes and sends',100)
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 42;')
      assert.deepEqual((await js("window.tidecodeAi.pendingReverts()")).value,[])
      await selectView('Editor View','editor')
      // Apply the patch again for the independent subsequent mutation tests.
      await send('Patch fixture');await pending();await decide('Approve');await answer('Patch fixture')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 43;')
      assert.equal(await js("getComputedStyle([...document.querySelectorAll('[aria-label=Assistant]')].filter(el=>el.getClientRects().length).at(-1)).marginBlockEnd"),'8px','Final assistant reply has extra bottom clearance')
      const thread=(await js('window.tidecodeChatHistory.list()')).value[0]
      const history=(await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value
      const patched=history.at(-1).live.toolReceipts.find(r=>r.kind==='mutation')
      assert.equal(patched.action,'edit');assert.equal(patched.addedLines,1);assert.equal(patched.removedLines,1)
      const diff=(await js('window.tidecodeAi.readToolDiff('+JSON.stringify(history.at(-1).live.id)+','+JSON.stringify(patched.id)+',"src/main.ts")')).value
      assert.equal(diff.oldContent,'const answer = 42;');assert.equal(diff.newContent,'const answer = 43;')
      console.log('mutation fixture: deny');await send('Deny fixture');await pending();await decide('Deny');await answer('Deny fixture')
      assert.ok(!existsSync(path.join(alpha,'src','denied.txt')))
      await click('Approval mode');await clickText('[role=option]','Approve for me')
      console.log('mutation fixture: write');await send('Write fixture');await pending()
      assert.ok(!existsSync(path.join(alpha,'src','ai-created.txt')))
      await decide('Approve');await answer('Write fixture')
      assert.equal(readFileSync(path.join(alpha,'src','ai-created.txt'),'utf8'),'created')
      await click('Approval mode');await clickText('[role=option]','Full access')
      console.log('mutation fixture: delete');await send('Delete fixture');await answer('Delete fixture')
      assert.ok(!existsSync(path.join(alpha,'src','ai-created.txt')));assert.equal(readFileSync(path.join(simulatedBin,'ai-created.txt'),'utf8'),'created')
      assert.ok(!await js("!!document.querySelector('[data-approval-dock]')"))
      await click('Approval mode');await clickText('[role=option]','Manual')
      writeFileSync(path.join(alpha,'src','guard.txt'),'original')
      await openProjectFile('guard.txt')
      await until(previewHas('original'),'Draft guard fixture opens')
      delaySave=true
      await editMonaco('my unsaved draft')
      for(let attempt=0;!releaseSave&&attempt<50;attempt++)await wait(100)
      assert.ok(releaseSave,'Editor draft save is held')
      await send('Dirty fixture');await pending();await decide('Approve');await answer('Dirty fixture')
      assert.equal(readFileSync(path.join(alpha,'src','guard.txt'),'utf8'),'original')
      releaseSave();await until("!document.querySelector('main [role=alert]')",'Editor remains usable')
      for(let attempt=0;attempt<50;attempt++){
        try{if(readFileSync(path.join(alpha,'src','guard.txt'),'utf8')==='my unsaved draft')break}
        catch(error){if(error.code!=='ENOENT')throw error} // guarded Windows publication may be between renames
        await wait(100)
      }
      assert.equal(readFileSync(path.join(alpha,'src','guard.txt'),'utf8'),'my unsaved draft')
      console.log('mutation fixture: stale');await send('Stale fixture');await pending()
      writeFileSync(path.join(alpha,'src','main.ts'),'const answer = 99;')
      await decide('Approve');await answer('Stale fixture')
      assert.equal(readFileSync(path.join(alpha,'src','main.ts'),'utf8'),'const answer = 99;')
      // The completed historical diff must not follow the subsequently saved file.
      const stored=(await js('window.tidecodeAi.readToolDiff('+JSON.stringify(history.at(-1).live.id)+','+JSON.stringify(patched.id)+',"src/main.ts")')).value
      assert.deepEqual(stored,diff)
      console.log('mutation fixture: stop');await send('Stop fixture');await pending()
      await click('Stop response')
      await until("!!document.querySelector('button[aria-label=\x22Send message\x22]') && !document.querySelector('[data-approval-dock]')",'Stop clears pending proposal')
      assert.ok(!existsSync(path.join(alpha,'src','stopped.txt')))
      await win.webContents.reload()
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Patch fixture complete.')",'Saved change history reloads')
      const recovered=(await js('window.tidecodeAi.readToolDiff('+JSON.stringify(history.at(-1).live.id)+','+JSON.stringify(patched.id)+',"src/main.ts")')).value
      assert.deepEqual(recovered,diff)
      // Two real AI chats create identical paths, with the first preview retained.
      console.log('mutation fixture: independent chat snapshots')
      const names=['snapshot-a.txt','snapshot-b.txt','snapshot-c.txt']
      const expectSnapshots=prefix=>{for(const name of names){const file=path.join(alpha,'src',name);if(prefix===null)assert.ok(!existsSync(file),name);else assert.equal(readFileSync(file,'utf8'),prefix+' '+name)}}
      const activeTabId=()=>js("document.querySelector('[aria-label=\x22Open chats\x22] [aria-pressed=true]').dataset.tabId")
      const selectTabId=id=>js("document.querySelector('[aria-label=\x22Open chats\x22] button[data-tab-id='+JSON.stringify("+JSON.stringify(id)+")+']').click()")
      const revertActive=async()=>{
        await js("document.querySelector('[aria-label=Conversation] button[data-revert-turn]').click()")
        await until("!!document.querySelector('[data-revert-preview=true]')",'Own snapshot revert is active')
      }
      const redoActive=async()=>{
        await js("document.querySelector('[aria-label=Conversation] textarea[aria-label=\x22Edit message\x22]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
        await until("!document.querySelector('[data-revert-preview=true]')",'Own snapshot redo completes')
      }
      await click('Approval mode');await clickText('[role=option]','Full access')
      await click('New chat');await send('Snapshot A fixture');await answer('Snapshot A fixture')
      expectSnapshots('A');const aTab=await activeTabId()
      await revertActive();expectSnapshots(null)
      for(const name of names)assert.ok(!existsSync(path.join(simulatedBin,'A-'+name)),'Ordinary undo is not a Recycle Bin operation')
      await win.webContents.reload()
      await until("!!document.querySelector('[data-revert-preview=true]')",'Snapshot A preview restored after reload')
      expectSnapshots(null)
      await click('New chat');await send('Snapshot B fixture');await answer('Snapshot B fixture')
      expectSnapshots('B');const bTab=await activeTabId()
      await selectTabId(aTab);await until("!!document.querySelector('[data-revert-preview=true]')",'A retains preview after B creation')
      await redoActive();expectSnapshots('A')
      await selectTabId(bTab);await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Snapshot B fixture complete.')",'B restored from history')
      await revertActive();expectSnapshots(null)
      await redoActive();expectSnapshots('B')
      for(const name of names){assert.equal(readFileSync(path.join(simulatedBin,'A-'+name),'utf8'),'A '+name);assert.equal(readFileSync(path.join(simulatedBin,'B-'+name),'utf8'),'B '+name)}
      assert.deepEqual(errors,[])
      console.log('PASS: Windows real Code Mode Patch/Write/Delete, Manual/Approve for me/Full access, denial, stale approval, Stop, persistent diffs, short user bubble')
      app.exit(0);return
    }
    if(terminalSmoke){
      await selectView('Editor View','editor')
      await click('Projects');await pick(alpha)
      await until(hasExplorerText('src'),'Terminal project loaded')
      const connected=await js('(async()=>{const signed=await window.tidecodeAi.signIn();if(!signed.ok)return signed;return window.tidecodeAi.refreshModels()})()')
      assert.ok(connected.ok,JSON.stringify(connected))
      await until("(async()=>!!(await window.tidecodeProjects.readWorkspaceState()).value?.projectId)()",'Project selection persisted')
      await win.webContents.reload()
      await until("!!document.querySelector('textarea[aria-label=Message]')&&[...document.querySelectorAll('[role=combobox][aria-label=Model]')].some(el=>el.textContent.includes('GPT-6'))",'Connected model ready')
      if(!await js("Array.from(document.querySelectorAll('[role=combobox][aria-label=\"Approval mode\"]')).some(el=>el.getClientRects().length&&el.textContent.trim()==='Manual')")){await click('Approval mode');await clickText('[role=option]','Manual')}
      const request=async()=>{try{await until("!!document.querySelector('[data-approval-dock][data-expanded=true] [aria-label=\"Approval request\"]')",'Command requests explicit approval')}catch(error){console.log('Terminal fixture:',terminalRequests.length,await js("document.querySelector('[aria-label=Conversation]')?.innerText"));throw error}}
      const answer=async text=>{try{await until("[...document.querySelectorAll('[aria-label=Conversation]')].filter(el=>el.getClientRects().length).at(-1)?.textContent.includes("+JSON.stringify(text)+") && [...document.querySelectorAll('button[aria-label=\"Send message\"]')].some(el=>el.getClientRects().length)",'Terminal response completed',200)}catch(error){console.log('Terminal fixture:',text,terminalRequests.length,await js("document.querySelector('[aria-label=Conversation]')?.innerText"));throw error}}
      await type('Message','Deny terminal fixture');await click('Send message');await request()
      assert.ok(await js("document.querySelector('[aria-label=\"Approval request\"]').textContent.includes('denied-terminal.txt')"))
      assert.equal(require('node:fs').existsSync(path.join(alpha,'src','denied-terminal.txt')),false)
      await clickText('[aria-label="Approval request"] button','Deny');await answer('Terminal denied.')
      assert.equal(require('node:fs').existsSync(path.join(alpha,'src','denied-terminal.txt')),false)
      writeFileSync(path.join(alpha,'interactive.cjs'),"const r=require('node:readline').createInterface({input:process.stdin,output:process.stdout});r.question('Continue? (y/n) ',a=>{console.log('Confirmed:'+a);r.close()})")
      await type('Message','Interact terminal fixture');await click('Send message');await request()
      await clickText('[aria-label="Approval request"] button','Approve')
      await until("document.querySelector('[aria-label=\"Approval request\"]')?.textContent.includes('Send terminal input')",'Interactive input approval')
      assert.ok(await js("document.querySelector('[aria-label=\"Approval request\"]')?.textContent.includes('Press Enter')"))
      await clickText('[aria-label="Approval request"] button','Approve');await answer('Interactive prompt answered.')
      const interactiveThread=(await js('window.tidecodeChatHistory.list()')).value[0]
      const interactiveReceipts=(await js('window.tidecodeChatHistory.read('+JSON.stringify(interactiveThread.id)+')')).value.at(-1).live.toolReceipts
      assert.ok(interactiveReceipts.some(r=>r.kind==='terminal'&&r.label==='Sent terminal input'&&!r.command))
      assert.ok(interactiveReceipts.some(r=>r.kind==='terminal'&&r.process.output.some(c=>c.text.includes('Confirmed:y'))))
      await click('Approval mode');await clickText('[role=option]','Approve for me')
      await type('Message','Optional terminal fixture');await click('Send message');await request()
      assert.ok(await js("document.querySelector('[aria-label=\"Approval request\"]').textContent.includes('outside workspace isolation and Revert')"))
      await clickText('[aria-label="Approval request"] button','Approve')
      await answer('Terminal optional complete.')
      await click('Approval mode');await clickText('[role=option]','Full access')
      await type('Message','Run terminal fixture');await click('Send message')
      await answer('Terminal run complete.')
      assert.ok(!await js("!!document.querySelector('[data-approval-dock]')"),'Full access does not require approval even with stale optional signal')
      const thread=(await js('window.tidecodeChatHistory.list()')).value[0]
      const messages=(await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value
      const receipts=messages.at(-1).live.toolReceipts
      assert.deepEqual(receipts.map(r=>r.kind),['terminal','terminal','terminal'])
      assert.deepEqual(receipts.map(r=>r.process.status),['running','running','stopped'])
      await js("([...document.querySelectorAll('[data-activity-kind=work] > button')].at(-1)).click()")
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Monitored terminal')",'Terminal tool receipts displayed')
      await js("([...document.querySelectorAll('[data-activity-kind=work]')].at(-1)).querySelectorAll('button[aria-expanded=false]').forEach(b=>{if(b.textContent.includes('Monitored terminal')||b.textContent.includes('Ran '))b.click()})")
      const launchSnapshot="([...document.querySelectorAll('[data-activity-kind=work]')].at(-1).querySelector('[data-terminal-snapshot-status=running]'))"
      await until("!!"+launchSnapshot+"&&"+launchSnapshot+".closest('[data-terminal-status]').dataset.terminalStatus==='stopped'","Launch snapshot retains running while live process is stopped")
      assert.ok(await js(launchSnapshot+".textContent.includes('Running at capture')"))
      assert.ok(await js(launchSnapshot+".parentElement.textContent.includes('Now: Stopped')"))
      const monitorSnapshot="([...document.querySelectorAll('[data-terminal-snapshot-status=running]')].at(-1))"
      await until("!!"+monitorSnapshot+"&&"+monitorSnapshot+".closest('[data-terminal-status]').dataset.terminalStatus==='stopped'",'Monitor snapshot retains running while live process is stopped')
      assert.ok(await js(monitorSnapshot+".textContent.includes('Running at capture')"))
      assert.ok(await js(monitorSnapshot+".parentElement.textContent.includes('Now: Stopped')"))
      assert.deepEqual((await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value.at(-1).live.toolReceipts,receipts,'Monitor live display does not rewrite saved results')
      assert.deepEqual(errors,[])
      await type('Message','Keep terminal fixture');await click('Send message')
      await answer('Persistent terminal started.')
      const rendererUrl=win.webContents.getURL()
      await clickText('[data-response-body] a','Open local fixture')
      assert.deepEqual(externalChatLinks,['http://127.0.0.1:48571/'])
      assert.equal(win.webContents.getURL(),rendererUrl)
      await type('Message','Check terminal fixture');await click('Send message')
      await answer('Persistent terminal still running.')
      // A real reload must still stop processes scoped to the previous document.
      await win.webContents.reload()
      await until("!!document.querySelector('textarea[aria-label=Message]')",'Reloaded composer')
      await type('Message','Check reloaded terminal fixture');await click('Send message')
      await answer('Reload stopped terminal.')
      const lastWork="([...document.querySelectorAll('[data-activity-kind=work]')].filter(el=>el.getClientRects().length).at(-1))"
      const lastResult=lastWork+".querySelector('[aria-label=\"Terminal result\"]')"
      const openLastResult=async()=>{
        await js(lastWork+".querySelector(':scope > button').click()")
        await js("[..."+lastWork+".querySelectorAll('button[aria-expanded=false]')].find(b=>b.textContent.includes('Ran ')||b.textContent.includes('Monitored terminal')).click()")
        await until("!!"+lastResult,'Latest terminal result opened')
      }
      const liveStatus=lastResult+".querySelector('[data-terminal-status]').dataset.terminalStatus"
      await type('Message','Natural terminal fixture');await click('Send message')
      await answer('Natural terminal started.')
      await openLastResult()
      await until(liveStatus+"==='running'",'Current live process is running')
      await until(liveStatus+"==='exited'",'Natural exit pushes realtime UI update',120)
      assert.ok(await js(lastResult+".querySelector('[data-terminal-snapshot-status=running]').textContent.includes('Running at capture')"),'Natural exit preserves the captured launch status')
      assert.ok(!await js(lastResult+".textContent.includes('Stop process')"),'Natural exit removes stop action')
      await type('Message','Keep second terminal fixture');await click('Send message')
      await answer('Second persistent terminal started.')
      await openLastResult()
      await until(liveStatus+"==='running'",'Second managed process running')
      assert.ok(await js(lastResult+".firstElementChild.querySelector('button')?.textContent==='Stop process'"),'Stop action is in top status row')
      assert.ok(await js(lastResult+".firstElementChild.querySelector('[data-terminal-status]')!==null"),'Status is in top row')
      const readSaved=async()=> (await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value
      const before=(await readSaved()).at(-1).live.toolReceipts
      assert.equal(before[0].process.status,'running')
      const missing=await js('window.tidecodeAi.terminalStatus("other-thread",'+JSON.stringify(before[0].process.id)+')')
      assert.equal(missing.value.status,'unavailable','Other threads cannot inspect process state')
      await js("[..."+lastResult+".querySelectorAll('button')].find(b=>b.textContent==='Stop process').click()")
      await until(liveStatus+"==='stopped'",'Stop updates live status')
      assert.deepEqual((await readSaved()).at(-1).live.toolReceipts,before,'Original tool receipt remains immutable')
      await js(lastWork+".querySelector(':scope > button').click()")
      await openLastResult()
      await until(liveStatus+"==='stopped'",'Reopening the receipt fetches current status instead of historical running')
      assert.deepEqual(errors,[])
      console.log('PASS: Windows terminal approval, cwd, cursors, termination, external links, reload cleanup, live natural exit and Stop without rewriting history')
      app.exit(0);return
    }
    if(attachmentSmoke){
      await selectView('Editor View','editor')
      await click('Projects');await pick(alpha)
      await until(hasExplorerText('src'),'Attachment project loaded')
      const connected=await js('(async()=>{const signed=await window.tidecodeAi.signIn();if(!signed.ok)return signed;return window.tidecodeAi.refreshModels()})()')
      assert.ok(connected.ok,JSON.stringify(connected))
      await until("(async()=>!!(await window.tidecodeProjects.readWorkspaceState()).value?.projectId)()", 'Project selection persisted')
      await win.webContents.reload()
      await until("!!document.querySelector('textarea[aria-label=Message]')&&[...document.querySelectorAll('[role=combobox][aria-label=Model]')].some(el=>el.textContent.includes('GPT-6'))",'Connected model ready')
      const hoverImage=nativeImage.createFromBitmap(Buffer.alloc(100*240*4,255),{width:100,height:240}).toPNG()
      const paste=async name=>js(`(()=>{const field=document.querySelector('textarea[aria-label="Message"]');field.focus();const bytes=Uint8Array.from(atob(${JSON.stringify(hoverImage.toString('base64'))}),c=>c.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],${JSON.stringify(name)},{type:'image/png'}));field.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));return true})()`)
      const waitAlias=name=>until(`document.querySelector('textarea[aria-label="Message"]')?.value.includes(${JSON.stringify('@'+name)})`,'Image pasted as a mention')
      const waitAnswer=()=>until(`[...document.querySelectorAll('[aria-label=Conversation]')].filter(el=>el.getClientRects().length).at(-1)?.textContent.includes('Image inspected.') && [...document.querySelectorAll('button[aria-label="Send message"]')].some(el=>el.getClientRects().length)`,'Image read and inspected by provider',150)
      const waitRequests=async count=>{
        for(let i=0;attachmentRequests.length<count&&i<160;i++)await wait(50)
        assert.equal(attachmentRequests.length,count,'Expected image continuation; current conversation: '+await js(`[...document.querySelectorAll('[aria-label=Conversation]')].filter(el=>el.getClientRects().length).at(-1)?.innerText`))
      }
      await until(`!!document.querySelector('button[aria-label="Attach images"]')`,'Paperclip exists in Editor composer')
      const beforeThreads=(await js('window.tidecodeChatHistory.list()')).value.length
      const composerRect=()=>js(`(()=>{const r=document.querySelector('textarea[aria-label=Message]').closest('form').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`)
      const beforePaste=await composerRect()
      await paste('removed.png');await waitAlias('removed.png')
      assert.deepEqual(await composerRect(),beforePaste,'Single-line paste keeps composer geometry')
      assert.equal(require('node:fs').existsSync(path.join(home,'.tidecode','attachments')),false,'Unsent images have no attachment folder')
      await type('Message','')
      await until("!document.querySelector('textarea[aria-label=Message]').value",'Removed attachment from composer')
      await paste('clipboard.png');await waitAlias('clipboard.png')
      assert.deepEqual(await composerRect(),beforePaste,'Composer still has same geometry')
      assert.equal(require('node:fs').existsSync(path.join(home,'.tidecode','attachments')),false,'No files before send')
      assert.equal((await js('window.tidecodeChatHistory.list()')).value.length,beforeThreads,'Pasting does not manufacture a saved chat')
      const verifyImageHover=async(selector,expected)=>{
        const find="Array.from(document.querySelectorAll("+JSON.stringify(selector)+")).find(el=>el.getClientRects().length)"
        const anchor=await js(find+".getBoundingClientRect().toJSON()")
        const preview="Array.from(document.querySelectorAll('[role=tooltip]')).find(el=>el.querySelector('img')&&el.matches(':popover-open'))"
        let release
        const requestsBefore=attachmentHoverRequests
        attachmentHoverHold=new Promise(resolve=>{release=resolve})
        try{
          // The mention's keyboard focus uses the same AttachmentHoverPreview
          // as mouse hover, without competing with the user's physical cursor.
          await js(find+".focus({preventScroll:true})")
          for(let i=0;i<40&&attachmentHoverRequests===requestsBefore;i++)await wait(25)
          assert.ok(attachmentHoverRequests>requestsBefore,'Mention requested image from host')
          await wait(180)
          assert.equal(await js("Array.from(document.querySelectorAll('[role=tooltip]')).some(el=>el.matches(':popover-open')&&el.textContent.includes('Loading image'))"),false,'No undersized placeholder chooses the wrong side')
          assert.equal(await js("!!"+preview),false,'Image preview waits for real dimensions')
        }finally{attachmentHoverHold=undefined;release()}
        await until("!!"+preview,'Actual image tooltip appears')
        const getPosition=()=>js("(()=>{const tip="+preview+",r=tip.getBoundingClientRect(),i=tip.querySelector('img');return {side:tip.dataset.ssPlacement,top:r.top,bottom:r.bottom,height:i.getBoundingClientRect().height}})()")
        const firstPosition=await getPosition()
        assert.equal(firstPosition.side,expected,JSON.stringify({firstPosition,anchor}))
        assert.ok(firstPosition.height>=175,'Tall image measures before placement')
        assert.ok(expected==='top'?firstPosition.bottom<=anchor.top:firstPosition.top>=anchor.bottom,'Preview does not overlap the anchor')
        await wait(220)
        assert.deepEqual(await getPosition(),firstPosition,'No placement or height jump after first paint')
        await js(find+".blur()")
        await until("!"+preview,'Preview is dismissed')
      }
      await click('Send message');await waitRequests(2);await waitAnswer()
      const first=(await js('window.tidecodeChatHistory.list()')).value[0]
      const firstAttachments=(await js('window.tidecodeChatHistory.listAttachments('+JSON.stringify(first.id)+')')).value
      assert.equal(firstAttachments.length,1)
      assert.equal(firstAttachments[0].path,'@attachments/clipboard.png')
      const firstMessages=(await js('window.tidecodeChatHistory.read('+JSON.stringify(first.id)+')')).value
      assert.equal(firstMessages[0].draft.mentions[0].path,firstAttachments[0].path)
      assert.equal(firstMessages[1].live.toolReceipts[0].kind,'image')
      // Place the actual sent mention near both viewport edges in the
      // disposable fixture. The focus/hover path shares the real image tooltip.
      const sentSelector='[data-attachment-reference="@attachments/clipboard.png"]'
      await js("(()=>{const el=document.querySelector("+JSON.stringify(sentSelector)+"),r=el.getBoundingClientRect();el.style.position='fixed';el.style.left=r.left+'px';el.style.top='76px';el.style.zIndex='10'})()")
      await verifyImageHover(sentSelector,'bottom')
      await js("document.querySelector("+JSON.stringify(sentSelector)+").style.top=(innerHeight-90)+'px'")
      await verifyImageHover(sentSelector,'top')
      await js("document.querySelector("+JSON.stringify(sentSelector)+").removeAttribute('style')")
      const turn=firstMessages[0].turnId
      await js('document.querySelector('+JSON.stringify('button[data-revert-turn="'+turn+'"]')+').click()')
      await until("!!document.querySelector('[data-revert-preview=true]')",'Attachment-only revert is durable')
      assert.deepEqual((await js('window.tidecodeChatHistory.listAttachments('+JSON.stringify(first.id)+')')).value,[],'Reverted attachment hidden from picker')
      assert.equal((await js('window.tidecodeChatHistory.attachmentPreview('+JSON.stringify(first.id)+',"@attachments/clipboard.png")')).ok,true,'Reverted history and edit still have pixels')
      await js("document.querySelector('textarea[aria-label=\\x22Edit message\\x22]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
      await until("!document.querySelector('[data-revert-preview=true]')",'Attachment redo completes')
      assert.deepEqual((await js('window.tidecodeChatHistory.listAttachments('+JSON.stringify(first.id)+')')).value,firstAttachments,'Redo restores attachment membership')

      const dbFile=path.join(home,'.tidecode','chats.sqlite')
      const db=new (require('node:sqlite').DatabaseSync)(dbFile,{readOnly:true})
      try{
        const stored=db.prepare('SELECT provider_json FROM turns WHERE thread_id=?').get(first.id)
        assert.doesNotMatch(stored.provider_json,/data:image\/|iVBORw0KGgo/,'No raw base64 persisted in SQLite')
      }finally{db.close()}
      const branched=(await js('window.tidecodeChatHistory.branch('+JSON.stringify(first.id)+','+JSON.stringify(firstMessages[1].live.id)+')')).value
      assert.deepEqual((await js('window.tidecodeChatHistory.listAttachments('+JSON.stringify(branched.id)+')')).value,firstAttachments)
      await win.webContents.reload()
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('Image inspected.')",'Image chat restores on reload')
      await js(`document.querySelector('textarea[aria-label="Message"]').focus()`)
      await type('Message','@clip')
      await until("!![...document.querySelectorAll('[role=option]')].find(el=>el.textContent.includes('clipboard.png'))",'Existing attachment discoverable by @ mention')
      await js("([...document.querySelectorAll('[role=option]')].find(el=>el.textContent.includes('clipboard.png'))).click()")
      await waitAlias('clipboard.png')
      await selectView('Chat View','chat')
      await click('New chat');await chooseNewThreadProject()
      await until(`![...document.querySelectorAll('[aria-label="Assistant"]')].some(el=>el.getClientRects().length) && !!document.querySelector('button[aria-label="Attach images"]')`,'Paperclip exists in a new Chat View thread')
      const chatComposerRect=await composerRect()
      const pickedImage=path.join(temp,'second.png')
      writeFileSync(pickedImage,imageFixture)
      if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
      const {root:{nodeId:rootNode}}=await win.webContents.debugger.sendCommand('DOM.getDocument')
      const {nodeId:fileInput}=await win.webContents.debugger.sendCommand('DOM.querySelector',{nodeId:rootNode,selector:'input[type=file][accept*="image"]'})
      assert.ok(fileInput,'Paperclip has a native image picker')
      await win.webContents.debugger.sendCommand('DOM.setFileInputFiles',{nodeId:fileInput,files:[pickedImage]})
      await waitAlias('second.png')
      assert.deepEqual(await composerRect(),chatComposerRect,'Single-line file attachment keeps Chat View composer geometry')
      await click('Send message');await waitRequests(4);await waitAnswer()
      const second=(await js('window.tidecodeChatHistory.list()')).value.find(thread=>thread.id!==first.id&&thread.id!==branched.id)
      assert.ok(second)
      const secondAttachments=(await js('window.tidecodeChatHistory.listAttachments('+JSON.stringify(second.id)+')')).value
      assert.deepEqual(secondAttachments.map(a=>a.path),['@attachments/second.png'])
      const leaked=await js('window.tidecodeChatHistory.attachmentPreview('+JSON.stringify(second.id)+',"@attachments/clipboard.png")')
      assert.equal(leaked.ok,false,'Another chat cannot resolve first chat image')
      console.log('PASS: image paste, attachment aliases, on-demand provider image, per-chat scope, branch and reopen in both Windows views')
      app.exit(0);return
    }
    if (codeModeSmoke) {
      writeFileSync(path.join(alpha,'AGENTS.md'),'PRIVATE PROJECT RULE')
      await selectView('Editor View','editor')
      await click('Projects'); await pick(alpha)
      await until(hasExplorerText('src'),'Code Mode project loaded')
      const connected=await js('(async()=>{const signed=await window.tidecodeAi.signIn(); if(!signed.ok)return signed; return window.tidecodeAi.refreshModels()})()')
      assert.ok(connected.ok,JSON.stringify(connected))
      await until("(async()=>!!(await window.tidecodeProjects.readWorkspaceState()).value?.projectId)()", 'Project selection persisted')
      await win.webContents.reload()
      await until("!!document.querySelector('textarea[aria-label=Message]') && !![...document.querySelectorAll('[role=combobox][aria-label=Model]')].find(el=>el.textContent.includes('GPT-6'))",'Connected model restored')
      assert.equal(await js("!!document.querySelector('[data-code-mode-example]')"),false,'Project-specific primer is not rendered in chat')
      const chooseSetting=async(label,value)=>{
        const trigger=`[role=combobox][aria-label="${label}"]`
        if(await js(`[...document.querySelectorAll(${JSON.stringify(trigger)})].some(el=>el.getClientRects().length&&el.textContent.trim()===${JSON.stringify(value)})`))return
        await click(label)
        await until(`[...document.querySelectorAll('[role=option]')].some(el=>el.getClientRects().length&&(el.textContent.trim()===${JSON.stringify(value)}||el.querySelector('[data-model-name]')?.textContent.trim()===${JSON.stringify(value)}))`,'Setting option is visible: '+value)
        await clickText('[role=option]',value)
        await wait(130)
      }
      await chooseSetting('Model','GPT-6.1 Sol')
      await chooseSetting('Reasoning effort','Medium')
      await chooseSetting('Approval mode','Manual')
      await type('Message','Read the answer in my project.')
      await click('Send message')
      for(let attempt=0;!releaseCodeModeStart&&attempt<320;attempt++)await wait(25)
      assert.ok(releaseCodeModeStart,'First provider request is held while changing settings: '+JSON.stringify(codeModeRequests.map(body=>({model:body.model,reasoning:body.reasoning,instructions:!!body.instructions,roles:body.input.map(item=>item.role)})))+' '+(await js("document.querySelector('[aria-label=\x22AI conversation\x22]')?.innerText")))
      await chooseSetting('Model','GPT-6.2 Astra')
      await chooseSetting('Reasoning effort','Extra High')
      await chooseSetting('Approval mode','Full access')
      await js("window.receiptBatchSizes=[];window.tidecodeAi.onRunEvent(event=>{if(event.type==='tool')window.receiptBatchSizes.push(event.receipts.length)});true")
      releaseCodeModeStart()
      await until("[...document.querySelectorAll('[aria-label=\x22Agent activity\x22] button')].some(button=>button.textContent.includes('Read src/main.ts')) && !!document.querySelector('[aria-label=\x22Assistant is working\x22]')", 'Completed tool receipt is visible while waiting for continuation',100)
      assert.equal(await js("getComputedStyle(document.querySelector('[aria-label=\x22Assistant is working\x22]')).userSelect"),'none','Post-tool loading cannot be selected')
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('The answer is 42.') && !!document.querySelector('button[aria-label=\x22Send message\x22]')", 'Real Code Mode answer arrives',100)
      assert.equal(codeModeRequests.length,3)
      assert.equal(await js("!!document.querySelector('[aria-label=\x22Assistant is working\x22]')"),false,'Loading disappears when generation finishes')
      assert.ok(await js("Number(document.querySelector('[data-context-indicator]').dataset.contextUsed)>100"))
      const thread=(await js('window.tidecodeChatHistory.list()')).value[0]
      const saved=(await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value
      assert.deepEqual(saved[1].live.toolReceipts.map(receipt=>receipt.kind),['discovery','discovery','list','read'],'Hidden discovery is retained in durable history')
      assert.equal((await js('window.receiptBatchSizes')).reduce((sum,count)=>sum+count,0),4,'All actual receipts are published and saved')
      assert.equal(saved[1].live.toolReceipts[3].text,'const answer = 42;')
      assert.deepEqual(saved[1].live.reasoningSegments.map(block=>block.receiptIndex),[0,3,4])
      assert.deepEqual(saved[1].live.reasoningSegments.map(block=>saved[1].live.reasoning.slice(block.start,block.end)),['Finding the tools','Reading the project file','Preparing the answer'])
      assert.ok(saved[1].live.contextEstimate.systemTokens>0)
      const replySelector='[aria-label="Conversation"] article[aria-label="Assistant"]'
      const actionRow=`document.querySelector('${replySelector} [class*="responseActions"]')`
      const workToggle=`document.querySelector('${replySelector} [data-activity-kind="work"] > button')`
      await js(workToggle+'.click()')
      const toolRow=`[...document.querySelectorAll('${replySelector} [data-worked-steps] button')].find(button=>button.textContent.includes('Read src/main.ts'))`
      await until('!!'+toolRow,'Completed Read receipt is visible')
      await js(toolRow+'.scrollIntoView({block:"center"})')
      await wait(100)
      const toolBounds=await js(toolRow+'.getBoundingClientRect().toJSON()')
      await mouse('mouseMoved',toolBounds.x+toolBounds.width/2,toolBounds.y+toolBounds.height/2)
      await until(`getComputedStyle(${actionRow}).opacity==='1'`,'Hovering an actual tool receipt reveals the completed response footer')
      assert.ok(await js(`(()=>{const a=document.querySelector('${replySelector}'),r=${actionRow};return getComputedStyle(r).position==='static'&&Math.abs(a.getBoundingClientRect().bottom-r.getBoundingClientRect().bottom)<1&&!!r.querySelector('button[aria-label="Copy response"]')})()`),'Completed footer is anchored below the response, with Copy')
      await mouse('mouseMoved',1,1)
      await js(workToggle+'.click()')
      const inkGaps=async(expanded)=>{
        const visual=await js(`(()=>{const area=document.querySelector('[aria-label="Conversation"]');area.scrollTop=area.scrollHeight;const article=area.querySelector('article[aria-label="Assistant"]'),answer=article.querySelector('[data-response-body] p');const labels=[...article.querySelectorAll('[aria-label="Agent activity"] button > span, [data-activity-kind="message"] p')].filter(el=>el.getClientRects().length);return {rects:[...(${expanded}?labels:labels.slice(0,1)),answer].map(el=>el.getBoundingClientRect().toJSON()),viewport:innerWidth}})()`)
        await wait(100)
        let shot
        try { shot=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true}) }
        catch (error) {
          // Hidden Windows windows can lose their Viz surface; capture the
          // same rendered page through DevTools rather than skipping the ink check.
          if(!String(error).includes('UnknownVizError'))throw error
          if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
          const {data}=await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true})
          shot=nativeImage.createFromBuffer(Buffer.from(data,'base64'))
        }
        const {width,height}=shot.getSize(),bitmap=shot.toBitmap(),scale=width/visual.viewport
        const ink=rect=>{
          const x0=Math.max(0,Math.ceil(rect.left*scale)),x1=Math.min(width,Math.floor(rect.right*scale)),y0=Math.max(0,Math.floor(rect.top*scale)),y1=Math.min(height,Math.ceil(rect.bottom*scale))
          let top=y1,bottom=-1;const palette=new Map()
          for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=4*(y*width+x),c=bitmap[i]+256*bitmap[i+1]+65536*bitmap[i+2];palette.set(c,(palette.get(c)||0)+1)}
          const bg=[...palette].sort((a,b)=>b[1]-a[1])[0]?.[0]??0
          for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=4*(y*width+x);if(Math.abs(bitmap[i]-(bg&255))+Math.abs(bitmap[i+1]-((bg>>8)&255))+Math.abs(bitmap[i+2]-((bg>>16)&255))>110){top=Math.min(top,y);bottom=Math.max(bottom,y)}}
          assert.ok(bottom>=top,'Activity or answer contains visible text ink')
          return {top:top/scale,bottom:(bottom+1)/scale}
        }
        const lines=visual.rects.map(ink);return lines.slice(1).map((line,index)=>line.top-lines[index].bottom)
      }
      const collapsedGap=(await inkGaps(false))[0]
      await js("document.querySelector('[aria-label=\x22Agent activity\x22] button').click()")
      await until("[...document.querySelectorAll('[aria-label=\x22Agent activity\x22] button')].some(button=>button.textContent.includes('Read src/main.ts'))",'Read row rendered')
      const timeline=await js(`[...document.querySelector('[data-activity-kind="work"] [data-worked-steps]').children].map(row=>row.dataset.activityKind??'read')`)
      assert.deepEqual(timeline,['reasoning','message','read','reasoning','message','read','reasoning'],'Only real workspace receipts, not internal List/Describe, are visible in chronological timeline')
      // Compare the actual painted capital-letter and chevron centers, not just
      // the flex boxes (the full font line box is not the visible glyph box).
      async function activityChevronInk() {
        const activity='[aria-label="Agent activity"] button[aria-expanded]'
        const originalZoom=win.webContents.getZoomFactor()
        const results=[]
        try{
          for(const zoom of [1,1.2]){
            win.webContents.setZoomFactor(zoom)
            await wait(150)
            for(const text of ['Worked for ','Thought for ','Read src/main.ts']){
              const target=`[...document.querySelectorAll('${activity}')].find(b=>b.textContent.startsWith(${JSON.stringify(text)}))`
              if(!await js(`!!(${target})`))continue
              await js(`(${target}).scrollIntoView({block:'center',inline:'nearest'})`)
              await wait(70)
              const geometry=await js(`(()=>{const button=(${target}),label=button.querySelector('span'),icon=button.querySelector('svg'),range=document.createRange();range.setStart(label.firstChild,0);range.setEnd(label.firstChild,1);return {letter:range.getBoundingClientRect().toJSON(),icon:icon.getBoundingClientRect().toJSON(),row:button.getBoundingClientRect().toJSON(),viewport:innerWidth}})()`)
              let shot
              try{shot=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})}
              catch(error){if(!String(error).includes('UnknownVizError'))throw error;if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');const {data}=await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true});shot=nativeImage.createFromBuffer(Buffer.from(data,'base64'))}
              const {width,height}=shot.getSize(),bitmap=shot.toBitmap(),scale=width/geometry.viewport
              const inkCenter=rect=>{
                const x0=Math.max(0,Math.ceil(rect.left*scale)),x1=Math.min(width,Math.floor(rect.right*scale)),y0=Math.max(0,Math.floor(rect.top*scale)),y1=Math.min(height,Math.ceil(rect.bottom*scale))
                const palette=new Map()
                for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=4*(y*width+x),c=bitmap[i]+256*bitmap[i+1]+65536*bitmap[i+2];palette.set(c,(palette.get(c)||0)+1)}
                const bg=[...palette].sort((a,b)=>b[1]-a[1])[0]?.[0]??0
                let top=y1,bottom=-1
                for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=4*(y*width+x);if(Math.abs(bitmap[i]-(bg&255))+Math.abs(bitmap[i+1]-((bg>>8)&255))+Math.abs(bitmap[i+2]-((bg>>16)&255))>100){top=Math.min(top,y);bottom=Math.max(bottom,y)}}
                assert.ok(bottom>=top,'Expected actual glyph pixels for '+text)
                return (top+bottom+1)/(2*scale)
              }
              const delta=inkCenter(geometry.icon)-inkCenter(geometry.letter)
              results.push({text,zoom,delta:Number(delta.toFixed(2)),rowHeight:geometry.row.height})
            }
          }
        }finally{win.webContents.setZoomFactor(originalZoom);await wait(150)}
        console.log('Activity chevron optical centers:',JSON.stringify(results))
        assert.ok(results.length>=6,'Expected multiple real disclosure rows across zooms')
        return results
      }
      const chevronAlignment=await activityChevronInk()
      assert.ok(chevronAlignment.every(result=>Math.abs(result.delta)<=1 && Math.abs(result.rowHeight-20)<0.1),'Chevron ink is centered with the label, preserving the 20px tool row: '+JSON.stringify(chevronAlignment))
      assert.equal(await js("document.querySelector('article[aria-label=Assistant] > [data-response-body]')?.textContent"),'The answer is 42.','Only the final reply is outside Worked for')
      assert.deepEqual(saved[1].live.textSegments.map(segment=>saved[1].text.slice(segment.start,segment.end)),['I will inspect the project.','Now reading the file.','The answer is 42.'])
      assert.deepEqual(saved[1].live.textSegments.map(segment=>!!segment.intermediate),[true,true,false])
      assert.deepEqual(await js("[...document.querySelectorAll('[data-activity-kind=message]')].map(el=>el.textContent)"),['I will inspect the project.','Now reading the file.'])
      const branched=(await js('window.tidecodeChatHistory.branch('+JSON.stringify(thread.id)+','+JSON.stringify(saved[1].live.id)+')')).value
      const branchMessages=(await js('window.tidecodeChatHistory.read('+JSON.stringify(branched.id)+')')).value
      assert.deepEqual(branchMessages[1].live.textSegments,saved[1].live.textSegments)
      const expandedGaps=await inkGaps(true)
      const inside=expandedGaps.slice(0,-1).sort((a,b)=>a-b)
      const median=inside[Math.floor(inside.length/2)]
      console.log('Painted final-answer clearance: collapsed',collapsedGap,'expanded',expandedGaps.at(-1),'internal median',median)
      // The collapsed header is a different painted row from the expanded median.
      // Its measured clearance remains the existing 16.8px, even when hidden preflight removes visible rows.
      assert.ok(Math.abs(collapsedGap-16.8)<=3 && Math.abs(expandedGaps.at(-1)-median)<=3,'Final answer spacing retains collapsed clearance and matches expanded activity spacing')
      await js("[...document.querySelectorAll('[aria-label=\x22Agent activity\x22] button')].find(button=>button.textContent.includes('Read src/main.ts')).click()")
      await until("document.querySelector('[aria-label=\x22Agent activity\x22] pre')?.textContent.includes('const answer = 42;')",'Actual read content visible')
      await win.webContents.reload()
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('The answer is 42.')", 'Code Mode history restores')
      await js("document.querySelector('[data-activity-kind=work] > button').click()")
      await until("document.querySelector('[data-activity-kind=message]')?.textContent==='I will inspect the project.'",'Intermediate text restored in original timeline')
      await js("window.receiptBatchSizes=[];window.tidecodeAi.onRunEvent(event=>{if(event.type==='tool')window.receiptBatchSizes.push(event.receipts.length)});true")
      await type('Message','Follow up without reading again.')
      await click('Send message')
      const currentThought="[...document.querySelectorAll('article[aria-label=Assistant]')].at(-1)?.querySelector('[data-activity-kind=reasoning] > button')"
      await until(`!!(${currentThought}) && (${currentThought}).textContent.trim()==='Thinking' && (${currentThought}).getAttribute('aria-expanded')==='true' && !document.querySelector('[aria-label="Assistant is working"]')`,'Open Thinking replaces waiting indicator while tool arguments are pending',100)
      assert.ok(releaseCodeModeTool)
      await js(`(${currentThought}).click()`)
      await until(`(${currentThought}).getAttribute('aria-expanded')==='false'&&!!document.querySelector('[aria-label="Assistant is working"]')`,'Collapsed Thinking shows pending indicator',100)
      await js(`(${currentThought}).click()`)
      await until(`(${currentThought}).getAttribute('aria-expanded')==='true'&&!document.querySelector('[aria-label="Assistant is working"]')`,'Expanded Thinking hides pending indicator',100)
      assert.deepEqual(await js('window.receiptBatchSizes'),[],'No tool receipt before completed call')
      const duration=await js(`(${currentThought}).textContent`)
      await wait(1250)
      assert.equal(await js(`(${currentThought}).textContent`),duration,'Pending reasoning label stays stable without a receipt')
      releaseCodeModeTool()
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('The saved result is 42.') && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'Prior tool result available in next turn',100)
      assert.equal(codeModeRequests.length,5)
      assert.deepEqual(await js('window.receiptBatchSizes'),[1],'Directory read emits its receipt')
      await js("[...document.querySelectorAll('[data-activity-kind=work] > button')].at(-1).click()")
      await clickText('[data-worked-steps] button','Listed transfer-target')
      await until("document.querySelector('[aria-label=Conversation]')?.innerText.includes('Directory is empty.')",'Empty directory has visible verification text')
      const setup={name:'Fixture',type:'stdio',command:process.env.TIDECODE_MCP_TEST_NODE||'node',args:[path.join(__dirname,'fixtures','mcp-server.mjs'),'--stdio']}
      const remote=await js(`window.tidecodeMcp.save(${JSON.stringify(setup)})`)
      assert.ok(remote.ok)
      const serverId=remote.value.servers.find(server=>server.name==='Fixture').id
      const started=await js(`window.tidecodeMcp.connect(${JSON.stringify(serverId)})`)
      assert.ok(started.ok&&started.value.servers.find(server=>server.id===serverId).status==='connected')
      await type('Message','List the fixture route.')
      await click('Send message')
      await until("document.querySelector('[aria-label=Conversation]')?.textContent.includes('The route was found.') && !!document.querySelector('button[aria-label=\x22Send message\x22]')",'MCP response produced')
      assert.equal(codeModeRequests.length,9)
      await js("[...document.querySelectorAll('[data-activity-kind=work] > button')].at(-1).click()")
      const lastActivity="([...document.querySelectorAll('article[aria-label=Assistant]')].at(-1))"
      await until(`${lastActivity}.querySelector('[data-worked-steps]')?.textContent.includes('Fixture: routes.check_subdomain')`,'MCP receipt visible')
      assert.equal(await js(`${lastActivity}.querySelectorAll('[data-activity-kind=reasoning]').length`),1,'Reasoning merges across hidden native discovery')
      assert.ok(!await js(`${lastActivity}.innerText.includes('Found tools')||${lastActivity}.innerText.includes('Described mcp')`),'Internal discovery is not displayed')
      const mcpButton=`[...${lastActivity}.querySelectorAll('[data-worked-steps] button')].find(button=>button.textContent.includes('Fixture: routes.check_subdomain'))`
      await js(`(${mcpButton}).click()`)
      await until(`${lastActivity}.innerText.includes('subdomain:')&&${lastActivity}.innerText.includes('fixture-route')`,'MCP JSON is rendered as readable field lists')
      assert.ok(!await js(`${lastActivity}.innerText.includes('MCP result')`),'No redundant MCP result title')
      const debugSetting=async value=>{
        await click('Settings')
        await js(`[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Debug')).click()`)
        await until(`!!document.querySelector('[aria-label="Show internal discovery"]')`,'Debug settings available')
        await clickText('[aria-label="Show internal discovery"] button',value?'On':'Off')
        await until(`(async()=>(await window.tidecodeSettings.read()).value.debugShowDiscovery===${value} )()`,'Debug toggle persists')
        await clickText('button','Back to app')
        await until(`!!${lastActivity}.querySelector('[data-activity-kind=work] > button')`,'Return to chat')
        await js(`(()=>{const button=${lastActivity}.querySelector('[data-activity-kind=work] > button');if(button.getAttribute('aria-expanded')!=='true')button.click()})()`)
      }
      await debugSetting(true)
      await until(`${lastActivity}.querySelectorAll('[data-activity-kind=discovery]').length===2`,'Debug reveals List and Describe')
      assert.equal(await js(`${lastActivity}.querySelectorAll('[data-activity-kind=reasoning]').length`),3,'Visible discovery separates thinking spans')
      const discoveryRows=`${lastActivity}.querySelectorAll('[data-activity-kind=discovery]')`
      await js(`${discoveryRows}[0].querySelector('button').click()`)
      await js(`${discoveryRows}[1].querySelector('button').click()`)
      await until(`${discoveryRows}[0].innerText.includes('routes.check_subdomain')&&${discoveryRows}[1].innerText.includes('return tools.mcp')`,'Debug displays the actual concise discovery results')
      const listed=await js(`${discoveryRows}[0].innerText`)
      const described=await js(`${discoveryRows}[1].innerText`)
      assert.doesNotMatch(listed,/· mcp|\(mcp\)|Available functions/)
      assert.doesNotMatch(described,/inputSchema|"properties"|"required":|"code":/)
      assert.match(described,/text \(required\): string/)
      assert.match(described,/wait \(optional\): integer/)

      await win.webContents.reload()
      await until(`document.querySelector('[aria-label=Conversation]')?.textContent.includes('The route was found.')`,'History restored with debug enabled')
      assert.equal(await js("(async()=>(await window.tidecodeSettings.read()).value.debugShowDiscovery )()"),true)
      await js(`${lastActivity}.querySelector('[data-activity-kind=work] > button').click()`)
      await until(`${lastActivity}.querySelectorAll('[data-activity-kind=discovery]').length===2`,'Discovery visibility restores on reload')
      await debugSetting(false)
      await until(`${lastActivity}.querySelectorAll('[data-activity-kind=discovery]').length===0&&${lastActivity}.querySelectorAll('[data-activity-kind=reasoning]').length===1`,'Turning Debug off hides discovery and merges thinking again')
      await js(`window.tidecodeMcp.remove(${JSON.stringify(serverId)})`)
      await type('Message','Test a recoverable failed call.')
      await click('Send message')
      await until(`${lastActivity}.textContent.includes('Recovered successfully.')&&!!document.querySelector('button[aria-label="Send message"]')`,'Recovery completed')
      assert.equal(codeModeRequests.length,12)
      await js(`${lastActivity}.querySelector('[data-activity-kind=work] > button').click()`)
      await until(`${lastActivity}.querySelectorAll('[data-activity-kind=reasoning]').length===2`,'Hidden failed call joins reasoning; successful receipts separate thinking')
      assert.ok(!await js(`${lastActivity}.textContent.includes('Create_file failed')`))
      const receiptOrder=await js(`[...${lastActivity}.querySelector('[data-worked-steps]').children].map(row=>row.dataset.activityKind??row.querySelector('button')?.textContent)`)
      assert.deepEqual(receiptOrder.map(label=>label==='reasoning'?label:'tool'),['reasoning','tool','tool','reasoning'],'Successful completed tool batch precedes next reasoning')
      const savedRecovery=(await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value.at(-1).live
      assert.equal(savedRecovery.toolReceipts[0].kind,'error')
      const failedSetting=async value=>{
        await click('Settings')
        await js(`[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('Debug')).click()`)
        await until(`!!document.querySelector('[aria-label="Show failed tool calls"]')`,'Failed-call debug setting available')
        await clickText('[aria-label="Show failed tool calls"] button',value?'On':'Off')
        await until(`(async()=>(await window.tidecodeSettings.read()).value.debugShowFailedCalls===${value} )()`,'Failed-call setting persists')
        await clickText('button','Back to app')
        await until(`!!${lastActivity}.querySelector('[data-activity-kind=work] > button')`,'Return from Debug')
        await js(`(()=>{const b=${lastActivity}.querySelector('[data-activity-kind=work] > button');if(b.getAttribute('aria-expanded')!=='true')b.click()})()`)
      }
      await failedSetting(true)
      await until(`${lastActivity}.textContent.includes('Create_file failed')&&${lastActivity}.querySelectorAll('[data-activity-kind=reasoning]').length===3`,'Debug reveals failed call in correct chronological slot')
      await win.webContents.reload()
      await until(`${lastActivity}?.textContent.includes('Recovered successfully.')`,'Recovery history restored')
      await js(`${lastActivity}.querySelector('[data-activity-kind=work] > button').click()`)
      await until(`${lastActivity}.textContent.includes('Create_file failed')`,'Failed-call visibility survives reload')
      await failedSetting(false)
      await until(`!${lastActivity}.textContent.includes('Create_file failed')&&${lastActivity}.querySelectorAll('[data-activity-kind=reasoning]').length===2`,'Debug hides failed calls again')
      assert.deepEqual((await js('window.tidecodeChatHistory.read('+JSON.stringify(thread.id)+')')).value.at(-1).live,savedRecovery,'Debug does not alter history')
      await type('Message','Create two files in a missing nested directory.')
      await click('Send message')
      await until(`${lastActivity}.textContent.includes('Nested files created.')&&!!document.querySelector('button[aria-label="Send message"]')`,'Nested files created through actual Code Mode IPC')
      assert.equal(codeModeRequests.length,14)
      const nested=path.join(alpha,'nested-feature'),nestedSub=path.join(nested,'sub')
      assert.equal(readFileSync(path.join(nestedSub,'a.txt'),'utf8'),'A');assert.equal(readFileSync(path.join(nestedSub,'b.txt'),'utf8'),'B')
      await until(hasExplorerText('nested-feature'),'New parent directory appears in Explorer')
      await clickText('[aria-label="Project files"] button','nested-feature')
      await until(hasExplorerText('sub'),'Nested folder appears in Explorer')
      await clickText('[aria-label="Project files"] button','sub')
      await until(hasExplorerText('a.txt'),'Nested file appears in Explorer')
      const nestedTurn=await js("[...document.querySelectorAll('[aria-label=You]')].at(-1).dataset.turnId")
      const undoNested=async()=>{
        await js('document.querySelector('+JSON.stringify('button[data-revert-turn="'+nestedTurn+'"]')+').click()')
        await until("!!document.querySelector('[data-revert-preview=true]')",'Nested create revert preview')
      }
      const redoNested=async()=>{
        await js("document.querySelector('textarea[aria-label=\x22Edit message\x22]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
        await until("!document.querySelector('[data-revert-preview=true]')",'Nested create redo')
        assert.equal(readFileSync(path.join(nestedSub,'a.txt'),'utf8'),'A');assert.equal(readFileSync(path.join(nestedSub,'b.txt'),'utf8'),'B')
      }
      await undoNested();assert.equal(existsSync(nested),false)
      await until(`!(${hasExplorerText('nested-feature')})`,'Reverted empty directories disappear from Explorer')
      await redoNested()
      await until(hasExplorerText('nested-feature'),'Redo restores nested directory in Explorer')
      writeFileSync(path.join(nestedSub,'peer.txt'),'keep unrelated content')
      await undoNested()
      assert.equal(existsSync(path.join(nestedSub,'a.txt')),false);assert.equal(existsSync(path.join(nestedSub,'b.txt')),false)
      assert.equal(readFileSync(path.join(nestedSub,'peer.txt'),'utf8'),'keep unrelated content')
      await until(hasExplorerText('nested-feature'),'Revert preserves a directory with unrelated content')
      await redoNested();assert.equal(readFileSync(path.join(nestedSub,'peer.txt'),'utf8'),'keep unrelated content')
      console.log('PASS: nested create_file, Explorer update, empty-only revert and redo preserves unrelated sibling')
      // The selected thread, not the sidebar's All/other project filter,
      // determines the destination of the restored direct action.
      await click('Settings')
      await js(`[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(el=>el.textContent.startsWith('General')).click()`)
      await clickText('button','Chat View')
      await clickText('button','Back to app')
      await click('Filter threads')
      await clickText('[role=menuitem]','All threads')
      await click('New chat')
      assert.ok(await js(`!!document.querySelector('[data-command-id="new-thread"]')`),'All threads offers a projectless New thread')
      await clickText('[data-command-id]','New thread')
      await until(`!!document.querySelector('button[aria-label="Projects (All threads)"]') && document.body.innerText.includes("Start a conversation") && !document.body.innerText.includes("Start a conversation in ") && ![...document.querySelectorAll('[aria-label="You"]')].some(el=>el.getClientRects().length)`,'Direct New thread creates a projectless draft and preserves the All threads filter')
      assert.deepEqual(errors,[])
      console.log('PASS: Code Mode real Windows UI, chronological receipts, hidden discovery with merged Thinking, readable MCP field lists, provider loop and history')
      app.exit(0);return
    }
    if (process.argv.includes('--editor-wrap-default-only')) {
      const stored=()=>js("(async()=>(await window.tidecodeSettings.read()).value )()")
      assert.equal((await stored()).editorWordWrap,true,'Fresh launch wraps by default before any file opens')
      // The old renderer-local setting must never override the canonical fresh profile.
      await js("localStorage.setItem('tidecode.app-settings.v1',JSON.stringify({editorWordWrap:false,editorWordWrapPreferenceVersion:1}))")
      await win.webContents.reload()
      await until("(async()=>(await window.tidecodeSettings.read()).value.editorWordWrap===true )()",'Legacy localStorage cannot override the fresh profile before opening a file')
      await until("!!Array.from(document.querySelectorAll('button[aria-label=\x22Settings\x22]')).find(el=>el.getClientRects().length)",'Workspace ready after migration')
      await selectView('Editor View','editor')
      writeFileSync(path.join(alpha,'wrap-fixture.ts'),'const value = "'+'wrap text '.repeat(180)+'end";')
      await click('Projects');await pick(alpha)
      const row='[data-ss-explorer-row="wrap-fixture.ts"]'
      await until("!!document.querySelector("+JSON.stringify(row)+")",'Wrap fixture visible')
      assert.equal((await stored()).editorWordWrap,true)
      await js("document.querySelector("+JSON.stringify(row)+").click()")
      const rendered='main[data-workspace-editor] [data-code-editor][data-ready=true] .monaco-editor .view-lines > .view-line'
      await until("document.querySelectorAll("+JSON.stringify(rendered)+").length>1",'First mounted code editor wraps the long logical line')
      await click('Settings')
      await clickText('[aria-label="Word wrap"] button','Off')
      await until("(async()=>(await window.tidecodeSettings.read()).value.editorWordWrap===false )()",'Explicit Off saved')
      await clickText('button','Back to app')
      await until("document.querySelectorAll("+JSON.stringify(rendered)+").length===1",'Turning Off unwraps the open editor')
      await win.webContents.reload()
      await until("(async()=>(await window.tidecodeSettings.read()).value.editorWordWrap===false )()",'Explicit Off persists after restart')
      await until("!!Array.from(document.querySelectorAll('button[aria-label=\x22Settings\x22]')).find(el=>el.getClientRects().length)",'Workspace ready after restart')
      await until("!!document.querySelector("+JSON.stringify(row)+")",'Project after reload')
      if(!await js("!!document.querySelector("+JSON.stringify(rendered)+")"))await js("document.querySelector("+JSON.stringify(row)+").click()")
      await until("document.querySelectorAll("+JSON.stringify(rendered)+").length===1",'Reopened editor initially honors saved Off')
      await click('Settings')
      await clickText('[aria-label="Word wrap"] button','On')
      await clickText('button','Back to app')
      await until("document.querySelectorAll("+JSON.stringify(rendered)+").length>1",'Turning On wraps again')
      assert.deepEqual(errors,[])
      console.log('PASS: default word wrap before first file, legacy migration, and explicit Off persistence')
      app.exit(0);return
    }
    if (process.argv.includes('--chat-launch-only')) {
      const strip = '[aria-label="Open chats"] button[data-tab-id]'
      const count = () => js(`document.querySelectorAll('${strip}').length`)
      await selectView('Editor View','editor')
      await until(`document.querySelectorAll('${strip}').length === 1`, 'First Editor entry has exactly one chat')
      await click('Projects'); await pick(alpha)
      await until(hasExplorerText('src'),'Selected project loaded before checking tabs')
      await until(`document.querySelectorAll('${strip}').length === 1`, 'New project has exactly one chat')
      await until("(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.view === 'editor' && !!(await window.tidecodeProjects.readWorkspaceState()).value?.projectId)()", 'Editor project workspace saved')
      await win.webContents.reload()
      await until(`document.querySelectorAll('${strip}').length === 1`, 'Cold Editor launch has exactly one default chat')
      await wait(300); assert.equal(await count(),1)
      await click('New chat')
      assert.ok(await js(`!document.querySelector('dialog[open]')`),'New chat creates a tab without the palette')
      assert.equal(await count(),1,'New chat reuses the active unused tab')
      await type('Message', 'Keep this unsent draft')
      await click('New chat')
      assert.equal(await count(),2,'An unsent draft is not reused')
      const originalChatTabTheme=await js('document.documentElement.dataset.theme')
      for(const theme of ['dark','light']) for(const zoom of [1,1.2]) {
        await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`)
        win.webContents.setZoomFactor(zoom)
        await wait(150)
        const seam=await js(`(()=>{
          const strip=document.querySelector('[aria-label="Open chats"]'),tab=strip.querySelector('[data-active="true"]')
          const outer=strip.closest('header'),a=tab.getBoundingClientRect(),b=outer.getBoundingClientRect(),c=strip.getBoundingClientRect()
          return {x:(Math.max(a.left,c.left)+Math.min(a.right,c.right))/2,tabBottom:a.bottom,headerBottom:b.bottom,viewport:innerWidth,scale:devicePixelRatio}
        })()`)
        let shot
        for(let attempt=0;attempt<4;attempt++){
          try {shot=await win.webContents.capturePage(undefined,{stayHidden:true});break}
          catch(error){if(attempt===3)throw error;await wait(200)}
        }
        const {width,height}=shot.getSize(), pixels=shot.toBitmap()
        const scale=width/seam.viewport, x=Math.round(seam.x*scale), y=Math.round(seam.headerBottom*scale)
        assert.ok(y>3 && y+3<height && x>=0 && x<width)
        const colors=[-3,-2,-1,0,1,2,3].map(offset=>Array.from(pixels.subarray(4*((y+offset)*width+x),4*((y+offset)*width+x)+3)).join(','))
        console.log('Active chat tab bottom seam:',JSON.stringify({theme,seam,colors}))
        assert.ok(Math.abs(seam.tabBottom-seam.headerBottom)<.06 && colors.every(color=>color===colors[0]),'Active chat tab must touch its panel with no painted bottom seam')
      }
      await js(`document.documentElement.dataset.theme=${JSON.stringify(originalChatTabTheme)}`)
      win.webContents.setZoomFactor(1)
      await wait(100)
      assert.ok(await js(`[...document.querySelectorAll('[aria-label="Open chats"] > [data-active]')].every(tab=>getComputedStyle(tab).borderInlineEndColor!=='rgba(0, 0, 0, 0)')`),'The original vertical tab separators remain intact')
      await selectView('Chat View','chat'); await selectView('Editor View','editor')
      assert.equal(await count(),2,'Switching views retains explicit session tabs')
      const tabIds=await js(`[...document.querySelectorAll('${strip}')].map(button=>button.dataset.tabId)`)
      const selectedTab=await js(`document.querySelector('${strip}[aria-pressed=true]').dataset.tabId`)
      await until(`(async()=>{const state=(await window.tidecodeProjects.readWorkspaceState()).value;return state?.view==='editor' && state?.editorChatTabs?.some(deck=>deck.active===${JSON.stringify(selectedTab)} && deck.tabs.length===2)})()`,'Tab deck is durably saved')
      await win.webContents.reload()
      await wait(650)
      await until(`document.querySelectorAll('${strip}').length===2`,'Relaunch restores all blank chat tabs')
      assert.deepEqual(await js(`[...document.querySelectorAll('${strip}')].map(button=>button.dataset.tabId)`),tabIds)
      assert.equal(await js(`document.querySelector('${strip}[aria-pressed=true]').dataset.tabId`),selectedTab,'Previously selected tab restored')

      const staleId = require('node:crypto').randomUUID()
      await js(`(async()=> {const saved=await window.tidecodeProjects.readWorkspaceState(); return window.tidecodeProjects.saveWorkspaceState({...saved.value,view:'editor',activeChatId:${JSON.stringify(staleId)},editorChatTabs:[{projectId:saved.value.projectId??'chats',tabs:[{id:${JSON.stringify(staleId)},draft:false}],active:${JSON.stringify(staleId)}}]})})()`)
      await until(`(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.activeChatId === ${JSON.stringify(staleId)})()`, 'Stale chat reference saved as fixture')
      await win.webContents.reload()
      await until(`document.querySelectorAll('${strip}').length === 1 && document.querySelector('${strip}').dataset.tabId !== ${JSON.stringify(staleId)}`, 'Missing chat falls back to one blank tab')
      await until("(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.activeChatId === null)()", 'Missing chat reference is cleared')
      const last = await js(`document.querySelector('${strip}').dataset.tabId`)
      await js(`document.querySelector('[data-tab-id="${last}"]').parentElement.closest('[data-active]').querySelector('button[aria-label^="Close"]').click()`)
      await until(`!!document.querySelector('button[aria-label="Open AI chat"]') && document.querySelectorAll('${strip}').length===0`,'Closing last chat collapses the side panel without an extra tab')
      await until(`(async()=>{const state=(await window.tidecodeProjects.readWorkspaceState()).value;return state.layout.editorChatOpen===false && !state.editorChatTabs?.some(deck=>deck.tabs.some(tab=>tab.id===${JSON.stringify(last)}))})()`,'Closed panel and empty deck are saved')
      await win.webContents.reload()
      await until(`!!document.querySelector('button[aria-label="Open AI chat"]') && document.querySelectorAll('${strip}').length===0`,'Relaunch retains closed side panel')
      await click('Open AI chat')
      await until(`document.querySelectorAll('${strip}').length===1`,'Reopening panel creates one fresh tab')
      assert.deepEqual(errors,[])
      console.log('PASS: one default chat on Editor launch; explicit tabs retained')
      app.exit(0); return
    }
    if (process.argv.includes('--cross-view-retention-only')) {
      const repo = (...args) => require('node:child_process').execFileSync('git',args,{cwd:alpha,windowsHide:true,stdio:'pipe'})
      repo('init','-b','main'); repo('config','user.email','fixture@example.test'); repo('config','user.name','Fixture'); repo('add','src/main.ts'); repo('commit','-m','Initial fixture')
      writeFileSync(path.join(alpha,'src/main.ts'),'const answer = 900;')
      await js(`(() => { const now=Date.now.bind(Date), later=window.setTimeout.bind(window); let offset=0; Date.now=()=>now()+offset; window.advanceRetentionClock=()=>{offset+=300100}; window.setTimeout=(callback,delay,...args)=>later(callback,delay>=290000&&delay<=300000?80:delay,...args) })()`)
      await selectView('Editor View','editor'); await click('Projects'); await pick(alpha)
      await selectView('Chat View','chat')
      const headerActionCoordinates = panelLabel => js(`(()=>{const labels=[${JSON.stringify(panelLabel)}==='Open side panel'?'Terminal':'Open panels',${JSON.stringify(panelLabel)}];return labels.map(label=>{const el=document.querySelector('button[aria-label='+JSON.stringify(label)+']');const box=el.getBoundingClientRect(), glyph=el.querySelector('svg').getBoundingClientRect();return {x:box.x,y:box.y,w:box.width,h:box.height,gx:glyph.x,gy:glyph.y,gw:glyph.width,gh:glyph.height}})})()`)
      assert.ok(await js(`!document.querySelector('button[aria-label="Open Source Control"]')`),'No separate Source Control shortcut in the Chat header')
      const closedSideActions=await headerActionCoordinates('Open side panel')

      await click('Open side panel')
      await until(`!!document.querySelector('[aria-label="Source Control panel"] button[aria-label="Preview src/main.ts"]')`,'Git change available in Chat')
      assert.ok(await js(`(()=>{const tab=document.querySelector('button[aria-label="Source Control tab"]');const label=[...tab.querySelectorAll('span')].find(item=>item.textContent==='Source Control');const icon=tab.querySelector('svg');const close=tab.closest('[data-active]').querySelector('button[aria-label="Close Source Control tab"]');return label && getComputedStyle(label).display!=='none' && label.getBoundingClientRect().width>0 && icon.getBoundingClientRect().width>0 && close.getBoundingClientRect().width>0 && document.getElementById(tab.getAttribute('aria-describedby'))?.textContent==='Source Control'})()`),'Source Control tab restores its visible icon, label, close control and tooltip')

      await click('Collapse side panel')
      await until('!!document.querySelector(\'button[aria-label="Open side panel"]\')','Close warmed Source Control panel')
      const retainedClosedActions=await headerActionCoordinates('Open side panel')
      assert.ok(closedSideActions.every((button,i)=>Object.keys(button).every(key=>Math.abs(button[key]-retainedClosedActions[i][key])<.06)),'Closing a retained side panel must not shift the toolbar: '+JSON.stringify({closedSideActions,retainedClosedActions}))
      await click('Open side panel')
      await until(`!!document.querySelector('[aria-label="Source Control panel"] button[aria-label="Preview src/main.ts"]')`,'Reopen retained Source Control panel')

      await type('Commit message','Retain draft across expiry')
      await js(`void(window.savedSourcePanel=document.querySelector('[aria-label="Source Control panel"] [aria-label="Source Control"]'))`)
      await click('Preview src/main.ts')
      await until(`!!document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')`,'Chat diff opens')
      assert.ok(await js(`!document.querySelector('button[aria-label="Open Source Control"]')`),'No separate Source Control shortcut in the open panel header')
      const openSideActions=await headerActionCoordinates('Collapse side panel')
      // A fractional device-pixel header border can differ by 0.1 CSS px; neither icon moves a visible pixel.
      const sameHeaderPositions=(before,after)=>before.every((button,index)=>Object.keys(button).every(key=>Math.abs(button[key]-after[index][key])<.5))
      assert.ok(sameHeaderPositions(closedSideActions,openSideActions),'Open and closed toolbar controls and glyphs remain at the same coordinates: '+JSON.stringify({closedSideActions,openSideActions}))
      const sideDivider=await dividerGeometry('Resize Chat side panel')
      await dragMouse(sideDivider.x,sideDivider.y,48,0)
      assert.ok(sameHeaderPositions(closedSideActions,await headerActionCoordinates('Collapse side panel')),'Resizing the open panel does not move the right-hand controls')

      await click('Source Control tab')
      await until(`!!document.querySelector('[aria-label="Source Control panel"]') && document.querySelectorAll('[data-tab-id="chat-source-control"]').length===1`,'Selecting the existing Source Control tab does not duplicate it')
      await click('Source Control tab')
      assert.ok(await js(`document.querySelector('[aria-label="Source Control panel"]') && document.querySelectorAll('[data-tab-id="chat-source-control"]').length===1`),'Selecting Source Control again does not collapse or duplicate it')
      await js(`[...document.querySelectorAll('[aria-label="Source Control panel"] [data-tab-id]')].find(tab=>tab.dataset.tabId!=='chat-source-control').click()`)
      await until(`!!document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')`,'Existing diff remains available after opening Source Control')

      assert.ok(await js(`[...document.querySelectorAll('[aria-label="Diff panel"] [data-tab-id]')].some(tab=>tab.dataset.tabId!=='chat-source-control' && [...tab.querySelectorAll('span')].some(label=>label.textContent.includes('main.ts') && getComputedStyle(label).display!=='none'))`),'Adjacent diff tab still displays its filename')

      await click('Collapse side panel')
      await until('!!document.querySelector(\'button[aria-label="Open side panel"]\')','Close panel while retaining source and diff')
      assert.ok(sameHeaderPositions(closedSideActions,await headerActionCoordinates('Open side panel')),'Closing after viewing and resizing a retained diff does not shift the controls')
      await click('Open side panel')
      await until('!!document.querySelector(\'button[aria-label="Collapse side panel"]\')','Reopen the retained side panel')
      await js(`[...document.querySelectorAll('[aria-label="Source Control panel"] [data-tab-id]')].find(tab=>tab.dataset.tabId!=='chat-source-control').click()`)
      await until(`!!document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')`,'Retained diff reopens without dropping the toolbar alignment')
      assert.ok(sameHeaderPositions(closedSideActions,await headerActionCoordinates('Collapse side panel')),'Reopened toolbar stays aligned')

      await js(`void(window.savedModeDiff=document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor'))`)
      await selectView('Editor View','editor')
      await until(`document.querySelector('main [data-editor-git-diff] .monaco-diff-editor')===window.savedModeDiff`,'Editor rehosts exact viewer')
      await selectView('Chat View','chat')
      await until(`document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')===window.savedModeDiff`,'Chat rehosts exact viewer')
      assert.ok(await js('window.savedSourcePanel.isConnected'),'Source Control stayed warm behind diff')
      await js('window.advanceRetentionClock()')
      await until('!window.savedSourcePanel.isConnected','Source Control expires independently')
      assert.ok(await js(`document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')===window.savedModeDiff`),'Selected diff remains warm')
      await click('Source Control tab')
      await until(`document.querySelector('[aria-label="Commit message"]')?.value==='Retain draft across expiry'`,'Expired Source Control restores draft')
      await click('Close Source Control tab')
      await until(`!document.querySelector('[data-tab-id="chat-source-control"]') && !!document.querySelector('[aria-label="Diff panel"]')`,'Close Source Control without affecting the diff')

      assert.deepEqual(errors,[])
      console.log('PASS: exact Git viewer identity across Chat/Editor mode changes; Source Control expiry retains draft')
      app.exit(0); return
    }
    if (process.argv.includes('--editor-chat-tabs-only')) {
      // Accelerate just the shared five-minute deadline, then advance the
      // renderer wall clock explicitly when the test requests expiration.
      await js(`(() => { const now=Date.now.bind(Date), later=window.setTimeout.bind(window); let offset=0; Date.now=()=>now()+offset; window.advanceRetentionClock=()=>{offset+=300100}; window.setTimeout=(callback,delay,...args)=>later(callback,delay>=290000&&delay<=300000?80:delay,...args) })()`)
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      const strip = '[aria-label="Open chats"]'
      const controlMetrics = label => js(`(() => ['Terminal', '${label}'].map(name => {
        const button = document.querySelector('button[aria-label="' + name + '"]')
        const box = button.getBoundingClientRect(), icon = button.querySelector('svg').getBoundingClientRect()
        return [box.width, box.height, icon.width, icon.height, getComputedStyle(button).borderRadius, box.y]
      }))()`)
      const openControls = await controlMetrics('Collapse AI chat')
      await click('Collapse AI chat')
      const closedControls = await controlMetrics('Open AI chat')
      assert.ok(closedControls.every((values, i) => values.slice(0,5).every((v, j) => v === openControls[i][j]) && Math.abs(values[5] - openControls[i][5]) < 1),
        'Editor chat header controls retain alignment: ' + JSON.stringify({openControls, closedControls}))
      await click('Open AI chat')
      const tabs = () => js(`[...document.querySelectorAll('${strip} button[data-tab-id]')].map(button => ({id: button.dataset.tabId, active: button.getAttribute('aria-pressed') === 'true', label: button.textContent.trim()}))`)
      const openNew = async () => {
        await click('New chat')
        assert.ok(await js(`!document.querySelector('dialog[open]')`),'New chat bypasses the command menu')
      }
      const selectTab = async id => {
        await js(`document.querySelector('${strip} button[data-tab-id="${id}"]').click()`)
        await until(`document.querySelector('${strip} button[data-tab-id="${id}"]')?.getAttribute('aria-pressed') === 'true'`, 'Chat tab becomes active')
      }
      const closeTab = async id => {
        await js(`document.querySelector('${strip} button[data-tab-id="${id}"]').parentElement.closest('[data-active]').querySelector('button[aria-label^="Close"]').click()`)
        await wait(150)
      }
      const inputValue = "document.querySelector('textarea[aria-label=Message]').value"
      await until(`document.querySelectorAll('${strip} button[data-tab-id]').length === 1`, 'A new project starts with a blank chat tab')
      assert.ok(await js(`(() => {
        const strip = document.querySelector('[aria-label="Open chats"]')
        const active = strip.querySelector('[data-active=true]')
        return Math.abs(strip.closest('header').getBoundingClientRect().height - 40) < 1 &&
          getComputedStyle(active).backgroundColor === getComputedStyle(strip.closest('[data-editor-chat=true]')).backgroundColor
      })()`), 'The attached chat tab matches its panel surface and compact header')
      const first = (await tabs())[0].id
      const titleButton = `${strip} button[data-tab-id="${first}"]`
      const tabControls = await js(`(() => {
        const tab = document.querySelector(${JSON.stringify(titleButton)})
        const tip = document.getElementById(tab.getAttribute('aria-describedby'))
        const close = tab.closest('[data-active]').querySelector('button[aria-label^="Close"]')
        const newChat = document.querySelector('button[aria-label="New chat"]')
        const box = close.getBoundingClientRect(), control = newChat.getBoundingClientRect()
        return { tip: tip?.getAttribute('role'), title: tip?.textContent, closeTip: document.getElementById(close.getAttribute('aria-describedby'))?.getAttribute('role'),
          close: [box.width, box.height, getComputedStyle(close).borderRadius], control: [control.width, control.height, getComputedStyle(newChat).borderRadius] }
      })()`)
      assert.ok(tabControls.tip === 'tooltip' && tabControls.title === 'New conversation' && tabControls.closeTip === 'tooltip' &&
        tabControls.close.every((value, i) => value === tabControls.control[i]), 'Chat tab title and close button match shared controls: ' + JSON.stringify(tabControls))
      await type('Message', 'First chat draft')
      assert.ok(await js(`!!document.querySelector(${JSON.stringify(titleButton)}).closest('[data-active]').querySelector('button[aria-label^="Close"] svg')`), 'Typing retains the X instead of an unsaved-file dot')
      await openNew()
      const second = (await tabs()).find(tab => tab.active).id
      assert.notEqual(first, second)
      assert.equal(await js(inputValue), '', 'New chat tab has a separate empty draft')
      await type('Message', 'Second chat draft')
      await selectTab(first)
      assert.equal(await js(inputValue), 'First chat draft', 'Switching tabs preserves the first unsent draft')
      await click('Approval mode')
      await clickText('[role=option]', 'Full access')
      await click('Send message')
      await until(`document.querySelector('${strip} button[data-tab-id="${first}"]')?.textContent.includes('First chat draft')`, 'Sending turns the blank tab into the conversation without changing its identity')
      await until(`!!document.querySelector('${strip} button[data-tab-id="${first}"] [data-chat-tab-running]')`, 'In-progress chat shows a spinner in place of the chat icon')
      await selectTab(second)
      assert.equal(await js(inputValue), 'Second chat draft', 'The second draft remains separate')
      await click('Send message')
      await until(`document.querySelector('[aria-label=Conversation] [aria-label=You]')?.textContent === 'Second chat draft'`, 'Each tab owns its own conversation')
      await selectTab(first)
      await until(`document.querySelector('[aria-label=Conversation] [aria-label=You]')?.textContent === 'First chat draft'`, 'The other conversation remains available')
      await until(`[...document.querySelectorAll('[aria-label=Conversation] button')].some(button => button.textContent.startsWith('Worked for '))`, 'The mock finishes even after switching tabs')
      await until(`!document.querySelector('${strip} button[data-tab-id="${first}"] [data-chat-tab-running]')`, 'Completed chat returns to its normal icon without changing tab size')
      await js("document.querySelector('[aria-label=Conversation]').scrollTop = 80")
      await until(`[...document.querySelectorAll('[data-chat-tab-content="${first}"] button')].some(b => b.textContent.trim() === 'Jump to latest')`, 'First chat has an independent scroll position')
      await js("window.cachedChat = document.querySelector('[aria-label=Conversation]'); window.cachedChatScroll = window.cachedChat.scrollTop")
      const firstPaint = await js(`new Promise(resolve => {
        document.querySelector('${strip} button[data-tab-id="${second}"]').click()
        const inspect = () => {
          const area = document.querySelector('[aria-label=Conversation]')
          if (area?.closest('[data-chat-tab-content]')?.dataset.chatTabContent !== '${second}') return requestAnimationFrame(inspect)
          const before = area.scrollHeight - area.clientHeight - area.scrollTop
          requestAnimationFrame(() => resolve({ before, remaining: area.scrollHeight - area.clientHeight - area.scrollTop,
            following: area.dataset.chatFollowing, top: area.scrollTop, height: area.scrollHeight }))
        }
        requestAnimationFrame(inspect)
      })`)
      assert.ok(firstPaint.remaining <= 2 && firstPaint.following === 'true', 'Switching to a following thread paints at the bottom: ' + JSON.stringify(firstPaint))
      await selectTab(first)
      const restoredWarm = await js("({same:document.querySelector('[aria-label=Conversation]') === window.cachedChat, expected:window.cachedChatScroll, got:document.querySelector('[aria-label=Conversation]')?.scrollTop})")
      assert.ok(restoredWarm.same && Math.abs(restoredWarm.got-restoredWarm.expected)<1, 'Warm tabs retain actual conversation DOM and scroll: '+JSON.stringify(restoredWarm))
      await openNew()
      const third = (await tabs()).find(tab => tab.active).id
      await type('Message', 'Temporary draft to reserve the third tab')
      await openNew()
      const fourth = (await tabs()).find(tab => tab.active).id
      assert.equal((await tabs()).length, 4)
      await selectTab(third)
      await type('Message', '')
      await selectTab(fourth)
      assert.ok(await js(`${JSON.stringify([first,second,third,fourth])}.every(id=>!!document.querySelector('[data-chat-tab-content="'+id+'"]'))`), 'All four visited chat surfaces remain warm before expiry')
      assert.ok(await js('window.cachedChat.isConnected'), 'The first chat stays warm beyond the previous fixed cap')
      await js('window.advanceRetentionClock()')
      await until("document.querySelectorAll('[data-chat-tab-content]').length===1 && !window.cachedChat.isConnected", 'Idle chat DOM expires, active surface remains')
      assert.equal((await tabs()).length, 4, 'Expiration keeps the tab deck')
      await selectTab(first)
      await until("Math.abs(document.querySelector('[aria-label=Conversation]').scrollTop - window.cachedChatScroll) < 1", 'An expired conversation restores its scroll position')
      await until(`!!document.querySelector('[aria-label="Conversation"] button[aria-label="Expand diagram"]')`, 'Conversation has a diagram')
      await js(`document.querySelector('[aria-label="Conversation"] button[aria-label="Expand diagram"]').click()`)
      await until(`!!document.querySelector('[aria-label="Diagram preview"] svg')`, 'Independent diagram tab opens')
      const diagramId=await js(`document.querySelector('[aria-label="Open files"] button[data-tab-id^="diagram-preview:"]').dataset.tabId`)
      await js(`document.querySelector('[aria-label="Diagram preview"] button[aria-label="Zoom in"]').click()`)
      await wait(200)
      const diagramState=await js(`(() => { const canvas=document.querySelector('[aria-label="Diagram preview"] [aria-label="Diagram canvas; scroll to pan"]'); const svg=canvas.querySelector('svg'); return {width:svg.getBoundingClientRect().width} })()`)
      await js(`void(window.oldDiagram=document.querySelector('[aria-label="Diagram preview"]'))`)
      await selectTab(second)
      await openProjectFile('main.ts')
      await until(previewHas('answer'), 'Source tab hides diagram')
      assert.ok(await js('window.oldDiagram.isConnected'), 'Inactive diagram preview stays warm')
      await js('window.advanceRetentionClock()')
      await until('!window.oldDiagram.isConnected', 'Diagram expires without its tab disappearing')
      await js(`document.querySelector('[aria-label="Open files"] button[data-tab-id="${diagramId}"]').click()`)
      await until(`!!document.querySelector('[aria-label="Diagram preview"] [aria-label="Diagram canvas; scroll to pan"] svg')`, 'Expired diagram reopens without its original chat DOM')
      await until(`Math.abs(document.querySelector('[aria-label="Diagram preview"] [aria-label="Diagram canvas; scroll to pan"] svg').getBoundingClientRect().width-${diagramState.width})<2`, 'Diagram retains zoom after expiration')
      await selectTab(first)
      await type('Message', 'A saved draft in the first thread')
      await click('Projects')
      await pick(beta)
      await until(`document.querySelectorAll('${strip} button[data-tab-id]').length === 1`, 'Another project has a separate deck')
      await switchProject('Beta', 'Alpha')
      await until(`document.querySelectorAll('${strip} button[data-tab-id]').length === 4`, 'Switching back restores all of the original project tabs')
      assert.equal(await js(inputValue), 'A saved draft in the first thread')
      await closeTab(first)
      await until("!!document.querySelector('dialog[open]')", 'A dirty chat tab asks before discarding its draft')
      await clickText('dialog[open] button', 'Cancel')
      assert.equal((await tabs()).length, 4, 'Cancel keeps the draft and the tab')
      await closeTab(first)
      await clickText('dialog[open] button', 'Discard')
      await until(`!document.querySelector('${strip} button[data-tab-id="${first}"]')`, 'Closing removes the tab, not the saved conversation')
      assert.equal((await tabs()).find(tab => tab.active).id, second, 'Closing an active tab focuses its next neighbor')
      await click('Chat history')
      await clickText('[data-command-id]', 'First chat draft')
      await until(`!!document.querySelector('${strip} button[data-tab-id="${first}"][aria-pressed=true]')`, 'History reopens the closed conversation')
      assert.equal((await tabs()).length, 4)
      await click('Chat history')
      await clickText('[data-command-id]', 'First chat draft')
      assert.equal((await tabs()).length, 4, 'Reopening the same chat does not duplicate its tab')
      await js(`document.querySelector('${strip} button[data-tab-id="${first}"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))`)
      await until("!!document.querySelector('dialog[open] input[aria-label=\"Thread title\"]')", 'Tab rename is available through F2')
      await type('Thread title', 'Renamed editor chat')
      await clickText('dialog[open] button', 'Rename')
      await until(`document.querySelector('${strip} button[data-tab-id="${first}"]')?.textContent.includes('Renamed editor chat')`, 'Renaming the tab updates the conversation title')
      await closeTab(first)
      await closeTab(second)
      await closeTab(third)
      await closeTab(fourth)
      await until(`document.querySelectorAll('${strip} button[data-tab-id]').length === 1`, 'Closing the final tab returns to a blank composer')
      assert.equal((await tabs())[0].label, 'New conversation')
      const pending = (await tabs())[0].id
      await click('Approval mode')
      await clickText('[role=option]', 'Manual')
      await type('Message', 'Pending approval restoration')
      await click('Send message')
      await until("document.querySelector('[data-approval-dock]')?.dataset.expanded === 'true'", 'The new approval automatically expands')
      await until("!document.querySelector('[data-approval-dock]').getAnimations({subtree:true}).some(a => a.playState === 'running')", 'The first approval animation settles')
      await openNew()
      const other = (await tabs()).find(tab => tab.active).id
      await selectTab(pending)
      assert.ok(await js("document.querySelector('[data-approval-dock]')?.dataset.expanded === 'true' && !document.querySelector('[data-approval-dock]').getAnimations({subtree:true}).some(a => a.playState === 'running')"), 'An expanded pending tray restores immediately, without animation')
      await js("document.querySelector('[aria-label=Conversation]').click()")
      await until("document.querySelector('[data-approval-dock]')?.dataset.expanded === 'false'", 'A conversation click collapses the tray')
      await selectTab(other)
      await selectTab(pending)
      await wait(450)
      assert.ok(await js("document.querySelector('[data-approval-dock]')?.dataset.expanded === 'false' && !document.querySelector('[data-approval-dock]').getAnimations({subtree:true}).some(a => a.playState === 'running')"), 'A collapsed pending tray stays collapsed after switching tabs')
      await click('Approvals needed')
      await until("document.querySelector('[data-approval-dock]')?.dataset.expanded === 'true'", 'The pending tray is still clickable after returning')
      await selectView('Chat View', 'chat')
      assert.equal(await js(`!!document.querySelector('${strip}')`), false, 'Standalone Chat View retains its existing layout')
      assert.deepEqual(errors, [])
      console.log('PASS: project-scoped Editor chat tabs, drafts, warm cache, scroll, History, and closing')
      app.exit(0)
      return
    }
    if (process.argv.includes('--document-endings-only')) {
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('src'), 'Project opened')
      await checkDocumentLineEndings()
      const searchFile = path.join(alpha, 'src/mixed-search.txt')
      writeFileSync(searchFile, '\uFEFFEOLPROBE-ALPHA-1\r\nEOLPROBE-BETA-2\rEOLPROBE-GAMMA-3\n')
      await click('Search')
      await click('Use regular expression')
      await type('Search project files', '^EOLPROBE-(?<name>[A-Z]+)-(\\d+)$')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 3", 'Search finds every mixed-ending line')
      await click('src/mixed-search.txt, line 3, column 1: EOLPROBE-GAMMA-3')
      await until("document.querySelector('[aria-label=\"Editor status\"]').textContent.includes('Ln 3')", 'Search opens the correct logical line after bare CR')
      await click('Close mixed-search.txt')
      await click('Show replace')
      await type('Replace', '$<name>:$2')
      await click('Replace all matches')
      await clickText('dialog[open] button', 'Replace all')
      await untilDisk(searchFile, '\uFEFFALPHA:1\r\nBETA:2\r\nGAMMA:3\r\n', 'Regex Replace uses normalized line coordinates and keeps BOM')
      assert.deepEqual(errors, [])
      console.log('PASS: CRLF, mixed and legacy CR documents edit, save, close and reopen; Search and Replace agree')
      app.exit(0)
      return
    }
    if (process.argv.includes('--chat-scrollbar-only')) {
      await selectView('Chat View','chat')
      await until("document.documentElement.hasAttribute('data-ss-overlay-scrollbars')",'Shared overlay is ready')
      const area='[aria-label="Conversation"]'
      const install=async()=>js(`(()=>{const area=document.querySelector('${area}'); if(!area.querySelector('[data-chat-scroll-probe]')){const probe=document.createElement('div');probe.dataset.chatScrollProbe='';probe.style.height='2400px';probe.textContent='Overflow fixture';area.append(probe)}area.style.setProperty('--ss-scrollbar-thumb','#fff');area.style.setProperty('--ss-scrollbar-thumb-hover','#fff');area.scrollTop=400;return area.scrollHeight>area.clientHeight+1})()`)
      const results=[]
      await js("document.documentElement.dataset.theme='dark'")
      if(await js("!!document.querySelector('[aria-label=\x22Collapse sidebar\x22]')"))await click('Collapse sidebar')
      for(const zoom of [1,1.2]){
        win.webContents.setZoomFactor(zoom)
        for(const width of [1280,1638]){
          win.setSize(width,883)
          await wait(90)
          for(const open of [false,true,false]){
            const label=open?'Open side panel':'Collapse side panel'
            if(await js(`!!document.querySelector('button[aria-label="${label}"]')`))await click(label)
            await wait(120)
            assert.equal(await install(),true)
            const geometry=await js(`(()=>{const a=document.querySelector('${area}'),r=a.getBoundingClientRect();return {width:innerWidth,root:document.documentElement.clientWidth,rootRect:document.documentElement.getBoundingClientRect().right,visual:visualViewport.width,dpr:devicePixelRatio,right:r.right,x:r.left+r.width/2,y:r.top+r.height/2,clip:[...function*(e){for(;e&&e!==document.body;e=e.parentElement)yield {n:e.className,right:e.getBoundingClientRect().right,overflow:getComputedStyle(e).overflowX}}(a)]}})()`)
            await mouse('mouseMoved',geometry.x,geometry.y);await wait(160)
            const bar=await js(`(()=>{const thumb=document.querySelector('[data-ss-scrollbar-thumb="vertical"]');if(!thumb)return null;const r=thumb.getBoundingClientRect();return {left:r.left,top:r.top,bottom:r.bottom,right:r.right,width:r.width,hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===thumb}})()`)
            let painted=false
            if(bar){
              let shot
              try{shot=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})}
              catch(error){if(!String(error).includes('UnknownVizError'))throw error;if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');const {data}=await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true});shot=nativeImage.createFromBuffer(Buffer.from(data,'base64'))}
              const size=shot.getSize(),bitmap=shot.toBitmap(),scale=size.width/geometry.visual
              const x=Math.min(size.width-1,Math.round(bar.right*scale)-1),y=Math.floor((bar.top+bar.bottom)*scale/2)
              const offset=(y*size.width+x)*4
              painted=bitmap[offset]>240&&bitmap[offset+1]>240&&bitmap[offset+2]>240
            }
            results.push({zoom,width,open,root:geometry.root,rootRect:geometry.rootRect,visual:geometry.visual,right:geometry.right,bar,painted})
            if(!bar||Math.abs(bar.right-geometry.right)>1.1||!bar.hit)console.log('Missing Chat scrollbar:',JSON.stringify({zoom,width,open,geometry,bar}))
          }
        }
      }
      console.log('Chat scrollbar geometries:',JSON.stringify(results))
      assert.ok(results.every(r=>r.bar&&Math.abs(r.bar.right-r.right)<=1.1&&r.bar.hit&&r.painted),'Chat scrollbar is visible and hittable with side panel closed/open at every measured geometry')
      assert.deepEqual(errors,[])
      console.log('PASS: Chat scrollbar at window and internal panel edges')
      app.exit(0);return
    }
    if (process.argv.includes('--scrollbar-edges-only')) {
      await until("document.documentElement.hasAttribute('data-ss-overlay-scrollbars')", 'Shared overlay is ready')
      await js(`(() => {
        const scroller = document.createElement('div')
        scroller.id = 'scrollbar-edge-fixture'
        scroller.style.cssText = 'position:fixed;left:100.4px;top:100.4px;width:200.6px;height:180.6px;overflow:auto;background:#000;border:1px solid #f00;z-index:10;--ss-scrollbar-thumb:#fff;--ss-scrollbar-thumb-hover:#fff'
        const content = document.createElement('div')
        content.style.height = '720px'
        scroller.append(content)
        document.body.append(scroller)
      })()`)
      const fixture = "document.querySelector('#scrollbar-edge-fixture')"
      for (const zoom of [1, 1.2]) {
        win.webContents.setZoomFactor(zoom)
        await wait(200)
        for (const [axis, thickness] of [['vertical', 4], ['horizontal', 4], ['horizontal', 3]]) {
          await js(`(() => {
            const el = ${fixture}
            el.firstElementChild.style.width = '${axis === 'vertical' ? '100%' : '720px'}'
            el.firstElementChild.style.height = '${axis === 'vertical' ? '720px' : '100%'}'
            el.style.setProperty('--ss-scrollbar-size', '${thickness === 3 ? 'var(--ss-tab-scrollbar-size)' : '4px'}')
            el.scrollTop = el.scrollLeft = 0
          })()`)
          await mouse('mouseMoved', 200, 120)
          const selector = "[data-ss-scrollbar-thumb=" + axis + "]"
          await until(`!!document.querySelector('${selector}')`, 'The shared thumb is visible')
          for (const end of [false, true]) {
            if (end) await js(fixture + (axis === 'vertical' ? '.scrollTop' : '.scrollLeft') + ' = 1e6')
            await wait(100)
            const geometry = await js(`(() => {
              const el = ${fixture}, thumb = document.querySelector('${selector}')
              const box = el.getBoundingClientRect(), style = getComputedStyle(el), bar = thumb.getBoundingClientRect()
              const snap = value => Math.round(value * devicePixelRatio) / devicePixelRatio
              const wall = {
                top: snap(box.top + parseFloat(style.borderTopWidth)),
                bottom: snap(box.bottom - parseFloat(style.borderBottomWidth)),
                left: snap(box.left + parseFloat(style.borderLeftWidth)),
                right: snap(box.right - parseFloat(style.borderRightWidth)),
              }
              return { bar: bar.toJSON(), wall, ratio: devicePixelRatio,
                edge: '${axis}' === 'vertical' ? bar.right - wall.right : bar.bottom - wall.bottom,
                endpoint: '${axis}' === 'vertical'
                  ? (${end} ? bar.bottom - wall.bottom : bar.top - wall.top)
                  : (${end} ? bar.right - wall.right : bar.left - wall.left),
                hit: document.elementFromPoint(bar.x + bar.width / 2, bar.y + bar.height / 2) === thumb }
            })()`)
            assert.ok(Math.abs(geometry.edge) < 0.07 && Math.abs(geometry.endpoint) < 0.07 && geometry.hit,
              'The overlay touches its inner wall and track endpoint: ' + JSON.stringify({ axis, end, geometry }))
            const crossSize = axis === 'vertical' ? geometry.bar.width : geometry.bar.height
            assert.ok(Math.abs(crossSize * geometry.ratio - Math.round(thickness * geometry.ratio)) < 0.1,
              'Normal and compact tab thumbs have consistent physical thickness: ' + JSON.stringify({ axis, thickness, geometry, crossSize }))
            const shot = await win.webContents.capturePage()
            const { width } = shot.getSize()
            const bitmap = shot.toBitmap()
            const pixel = value => Math.round(value * geometry.ratio)
            const x = axis === 'vertical' || end ? pixel(geometry.wall.right) - 1 : pixel(geometry.wall.left)
            const y = axis === 'horizontal' || end ? pixel(geometry.wall.bottom) - 1 : pixel(geometry.wall.top)
            const offset = (y * width + x) * 4
            assert.ok(bitmap[offset] >= 220 && bitmap[offset + 1] >= 220 && bitmap[offset + 2] >= 220,
              'The physical corner pixel is painted without a dark seam: ' + JSON.stringify({ ratio: geometry.ratio, axis, end, color: [...bitmap.subarray(offset, offset + 3)] }))
          }
        }
      }
      // The same geometry must work within nested content and Chromium's top layer,
      // not only the main workspace. Use real native scrollers in each context.
      for (const tag of ['textarea', 'pre', 'div', 'dialog', 'popover']) {
        await js(`(() => {
          document.querySelector('#scrollbar-edge-fixture')?.remove()
          document.querySelector('#nested-scroll-fixture')?.remove()
          const host = document.createElement('${tag === 'dialog' ? 'dialog' : 'div'}')
          host.id = 'nested-scroll-fixture'
          host.style.cssText = 'position:fixed;inset:auto;left:100.4px;top:100.4px;margin:0;padding:0;border:0;width:200.6px;height:180.6px;overflow:hidden;z-index:20;background:#000'
          if ('${tag}' === 'popover') host.setAttribute('popover', 'manual')
          const scroll = document.createElement('${tag === 'textarea' || tag === 'pre' ? tag : 'div'}')
          scroll.id = 'nested-scroll-target'
          scroll.style.cssText = 'display:block;box-sizing:border-box;margin:0;width:100%;height:100%;padding:8px;border:1px solid #f00;overflow:auto;resize:none;white-space:pre;--ss-scrollbar-thumb:#fff;--ss-scrollbar-thumb-hover:#fff'
          scroll.textContent = Array.from({length:100}, () => 'wide nested content '.repeat(30)).join('\\n')
          host.append(scroll); document.body.append(host)
          if ('${tag}' === 'dialog') host.showModal()
          if ('${tag}' === 'popover') host.showPopover()
        })()`)
        await mouse('mouseMoved', 150, 150)
        for (const end of [false, true]) {
          await js(`document.querySelector('#nested-scroll-target').scrollTop = ${end ? '1e6' : '0'}`)
          await wait(125)
          const metrics = await js(`(() => {
            const target = document.querySelector('#nested-scroll-target')
            const thumb = document.querySelector('[data-ss-scrollbar-thumb="vertical"]')
            const rect = target.getBoundingClientRect(), style = getComputedStyle(target)
            if (!thumb || !thumb.getBoundingClientRect().width) return null
            const bar = thumb.getBoundingClientRect(), snap = n => Math.round(n*devicePixelRatio)/devicePixelRatio
            return {edge: bar.right - snap(rect.right-parseFloat(style.borderRightWidth)),
              endpoint: ${end} ? bar.bottom - snap(rect.bottom-parseFloat(style.borderBottomWidth)) : bar.top - snap(rect.top+parseFloat(style.borderTopWidth)),
              thick: bar.width*devicePixelRatio, ratio:devicePixelRatio,
              hit: document.elementFromPoint(bar.x+bar.width/2,bar.y+bar.height/2)===thumb}
          })()`)
          assert.ok(metrics && Math.abs(metrics.edge)<0.08 && Math.abs(metrics.endpoint)<0.08 && Math.abs(metrics.thick-Math.round(4*metrics.ratio))<0.1 && metrics.hit,
            'Nested '+tag+' scrollbar reaches its walls: '+JSON.stringify(metrics))
        }
      }
      await js("document.querySelector('#nested-scroll-fixture')?.remove()")
      assert.deepEqual(errors, [])
      console.log('PASS: vertical and horizontal scrollbar edges at Windows fractional scales, including nested fields, code, dialogs and popovers')
      app.exit(0)
      return
    }
    if (process.argv.includes('--fit-diff-wheel-only')) {
      await click('Approval mode')
      await clickText('[role=option]', 'Full access')
      await type('Message', 'Show file change preview')
      await click('Send message')
      const small=`document.querySelector('[aria-label="Mock file changes"]')?.querySelectorAll('[data-viewer-label]')[1]`
      await until(`!!(${small})`, 'The short file diff is present', 300)
      await js(`(${small}).scrollIntoView({block:"center",behavior:"instant"})`)
      await until(`!!(${small})?.querySelector('.monaco-diff-editor .editor.modified .view-line')`, 'The short file diff is rendered', 300)
      for(const [size,zoom] of [[1440,1],[1180,1],[960,1],[820,1],[1180,1.2],[960,1.2]]) {
        win.setSize(size,900)
        win.webContents.setZoomFactor(zoom)
        await wait(400)
        await js(`(${small}).scrollIntoView({block:'center',behavior:'instant'})`)
        await wait(350)
        const read=()=>js(`(() => { const host=${small}, area=host.closest('[aria-label=Conversation]'), box=host.getBoundingClientRect(), line=host.querySelector('.editor.modified .view-line').getBoundingClientRect(); return {host:box.toJSON(), left:line.x-box.x, top:line.y-box.y, outer:area.scrollTop, scrolled:host.hasAttribute('data-diff-scrolled'), ahead:host.hasAttribute('data-diff-scroll-ahead')} })()`)
        const before=await read(), point={x:Math.round(before.host.x+before.host.width/2),y:Math.round(before.host.y+before.host.height/2)}
        await mouse('mouseMoved',point.x,point.y)
        for (const [dx,dy] of [[40,0],[0,-40],[0,40]]) {
          await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:dx,deltaY:dy})
          await wait(200)
          const after=await read()
          assert.ok(Math.abs(after.left-before.left)<.1 && Math.abs(after.top-before.top)<.1 && !after.scrolled && !after.ahead,
            'Fitting short diff does not scroll internally: '+JSON.stringify({size,zoom,dx,dy,before,after}))
          if(dy<0) assert.ok(after.outer<before.outer, 'Wheel scrolls the containing conversation instead')
        }
      }
      // Deterministically reproduce the phantom range when the rounded
      // virtual viewport falls one CSS pixel below the short diff's content.
      win.setSize(1440,900)
      win.webContents.setZoomFactor(1)
      await wait(400)
      const inspectFit=()=>js(`(() => { const h=${small}, area=h.closest('[aria-label=Conversation]'), box=h.getBoundingClientRect(), line=h.querySelector('.editor.modified .view-line').getBoundingClientRect(); return {host:box.toJSON(), top:line.y-box.y, outer:area.scrollTop, scrolled:h.hasAttribute('data-diff-scrolled'), ahead:h.hasAttribute('data-diff-scroll-ahead')} })()`)
      const originalHeight=(await inspectFit()).host.height
      async function resizeAndWheel(height) {
        await js(`(() => { const h=${small}; h.style.setProperty('height', ${JSON.stringify(height+'px')}, 'important'); const area=h.closest('[aria-label=Conversation]'); area.scrollTop=area.scrollHeight-area.clientHeight-60 })()`)
        await wait(300)
        const before=await inspectFit(), point={x:Math.round(before.host.x+before.host.width/4),y:Math.round(before.host.y+10)}
        await mouse('mouseMoved',point.x,point.y)
        await wait(900)
        assert.ok(await js(`(${small}).contains(document.elementFromPoint(${point.x},${point.y}))`), 'Wheel point must hit code, not floating composer')
        await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',...point,deltaX:0,deltaY:40})
        await wait(250)
        return {before,after:await inspectFit()}
      }
      const fitting=await resizeAndWheel(originalHeight-1)
      assert.ok(Math.abs(fitting.after.top-fitting.before.top)<.1 && !fitting.after.scrolled, 'One-pixel phantom range is pinned')
      assert.ok(fitting.after.outer>fitting.before.outer, 'Fitting viewer passes wheel to conversation')
      const overflowing=await resizeAndWheel(originalHeight-40)
      assert.ok(overflowing.after.scrolled, 'Actual overflow retains wheel input after fitting')
      assert.equal(overflowing.after.outer,overflowing.before.outer, 'Actual overflow consumes its own wheel')
      const fittingAgain=await resizeAndWheel(originalHeight-1)
      assert.ok(!fittingAgain.after.scrolled && Math.abs(fittingAgain.after.top-fittingAgain.before.top)<.1, 'Fitting after overflow resets phantom scroll')
      assert.ok(fittingAgain.after.outer>fittingAgain.before.outer, 'Fitting after overflow passes wheel to conversation')
      assert.deepEqual(errors, [])
      console.log('PASS: short example.ts diff stays fixed, wheel scrolls its outer conversation at six viewport/scales; forced phantom and real overflow verified')
      app.exit(0); return
    }
    if (process.argv.includes('--diff-scrollbar-only')) {
      await click('Approval mode')
      await clickText('[role=option]', 'Full access')
      await type('Message', 'Show file change preview')
      await click('Send message')
      const host = `document.querySelector('[aria-label="Mock file changes"]')?.querySelector('[data-viewer-label]')`
      await until(`!!(${host})`, 'The inline file diff is present', 300)
      await js(`(${host}).scrollIntoView({block:"center",behavior:"instant"})`)
      await until(`!!(${host})?.querySelector('.monaco-diff-editor .editor.modified .monaco-editor')`, 'The inline file diff is rendered', 300)
      await js(`(${host}).style.setProperty('--ss-scrollbar-thumb','#fff'); (${host}).style.setProperty('--ss-scrollbar-thumb-hover','#fff')`)
      for (const zoom of [1, 1.2]) {
        win.webContents.setZoomFactor(zoom)
        await wait(300)
        await js(`(${host}).scrollIntoView({block:'center',behavior:'instant'})`)
        await wait(250)
        const box = await js(`(${host}).getBoundingClientRect().toJSON()`)
        await mouse('mouseMoved',Math.round(box.left+box.width/2),Math.round(box.top+Math.min(40,box.height/2)))
        await wait(250)
        const getGeometry = () => js(`(() => {
          const host=${host}, thumb=document.querySelector('[data-ss-scrollbar-thumb=vertical]')
          const bounds=el=>el?.getBoundingClientRect().toJSON()
          return {ratio:devicePixelRatio, host:bounds(host), thumb:bounds(thumb)}
        })()`)
        let geometry = await getGeometry()
        assert.ok(geometry.thumb?.width>0, 'The real diff scrollbar is visible')
        // Drag to the beginning, then to the end, without moving the outer chat.
        for(const bottom of [false,true]) {
          const bar=geometry.thumb
          await dragMouse(bar.left+bar.width/2, bar.top+bar.height/2, 0, bottom ? 150 : -150)
          await wait(200)
          geometry=await getGeometry()
          const snap=n=>Math.round(n*geometry.ratio)/geometry.ratio
          const wall=geometry.host, thumb=geometry.thumb
          const endpoint=bottom?thumb.bottom-wall.bottom:thumb.top-wall.top
          assert.ok(Math.abs(thumb.right-snap(wall.right))<.07 && Math.abs(endpoint)<1 && Math.abs(thumb.width*geometry.ratio-Math.round(4*geometry.ratio))<.1,
            'Real diff scrollbar has flush wall and endpoints: '+JSON.stringify({zoom,bottom,geometry}))
          const shot=await win.webContents.capturePage(), pixels=shot.toBitmap(), {width}=shot.getSize()
          const x=Math.round(wall.right*geometry.ratio)-1, y=Math.round((bottom?wall.bottom:wall.top)*geometry.ratio)-(bottom?1:0)
          const at=(y*width+x)*4
          assert.ok(pixels[at]>=220 && pixels[at+1]>=220 && pixels[at+2]>=220, 'Real diff edge pixel is painted: '+JSON.stringify({zoom,bottom,color:[...pixels.subarray(at,at+3)],geometry}))
        }
      }
      assert.deepEqual(errors, [])
      console.log('PASS: actual file change preview scrollbar reaches the outer viewer at 125% and 150%')
      app.exit(0)
      return
    }
    if (process.argv.includes('--chat-mentions-only')) {
      await require('./chat-mentions-smoke.cjs')({ js, win, mouse, until, wait, click, clickText, pick, selectView, alpha, beta, errors })
      app.exit(0)
      return
    }
    if (process.argv.includes('--command-menu-scale-only')) {
      const contextTrigger = `document.querySelector('[data-context-indicator]').closest('[data-ss-tooltip-trigger]')`
      const contextTip = `Array.from(document.querySelectorAll('[role=tooltip]')).find(el => el.textContent.includes('Context estimate'))`
      await js(`(() => {const el=${contextTrigger}; const r=el.getBoundingClientRect(); el.style.transform='translateY('+(160-r.top)+'px)'})()`)
      const anchor = await js(`${contextTrigger}.getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved',anchor.x+anchor.width/2,anchor.y+anchor.height/2)
      await until(`${contextTip}?.matches(':popover-open') && ${contextTip}.dataset.ssPlacement==='top'`, 'Context tooltip initially opens above when room is available')
      assert.ok(await js(`Math.abs(((${contextTrigger}.getBoundingClientRect().top+${contextTrigger}.getBoundingClientRect().bottom)/2)-${contextTip}.getBoundingClientRect().bottom)<1`), 'Context tooltip lower edge meets the ring center')
      assert.ok(await js(`Math.abs(((${contextTrigger}.getBoundingClientRect().left+${contextTrigger}.getBoundingClientRect().right)/2)-${contextTip}.getBoundingClientRect().right)<1`), 'Context tooltip lower-right corner aligns horizontally with the ring center')
      await js(`(() => {const t=${contextTip};t.style.paddingBlockEnd='180px';window.dispatchEvent(new Event('resize'))})()`)
      await wait(150)
      assert.equal(await js(`${contextTip}.dataset.ssPlacement`),'top','Growing tooltip retains its original side during this hover')
      await mouse('mouseMoved',1,1); await until(`!${contextTip}?.matches(':popover-open')`, 'Context tooltip hides on leave')
      await mouse('mouseMoved',anchor.x+anchor.width/2,anchor.y+anchor.height/2)
      await until(`${contextTip}?.matches(':popover-open') && ${contextTip}.dataset.ssPlacement==='bottom'`, 'New hover chooses the available downward side')
      await mouse('mouseMoved',1,1)
      await js(`(() => {${contextTip}.style.removeProperty('padding-block-end');${contextTrigger}.style.removeProperty('transform')})()`)
      async function checkPalette(selector) {
        assert.deepEqual(await rowSize(selector), [36, '10px'])
        await checkTransientHover(selector,'Command palette '+selector)
        assert.ok(await js(`(() => { const panel = document.querySelector('dialog[open]'); const row = panel.querySelector(${JSON.stringify(selector)}); const search = panel.querySelector('[data-command-search] input'); return panel.getBoundingClientRect().width <= 720.5 && Math.abs(search.getBoundingClientRect().height - 40) < 1 && getComputedStyle(row).fontSize === '14px' })()`), 'Shared compact command palette geometry')
        assert.ok(await js(`(() => { const row=document.querySelector(${JSON.stringify(selector)}); const css=getComputedStyle(row); return css.paddingInlineStart==='14px' && css.paddingInlineEnd==='14px' })()`), 'Entire clickable row has equal larger inner padding')
      }
      await click('Filter threads')
      for (const zoom of [1, 1.25, 1.5]) {
        win.webContents.setZoomFactor(zoom)
        await wait(150)
        const geometry = await js(`(() => {
          const menu = document.querySelector('[role="menu"][aria-label="Filter threads"]')
          const scroll = menu.firstElementChild
          return { width: menu.getBoundingClientRect().width, height: menu.getBoundingClientRect().height,
            scrollHeight: scroll.scrollHeight, clientHeight: scroll.clientHeight, scrollTop: scroll.scrollTop,
            rows: [...menu.querySelectorAll('[role="menuitem"]')].map(row => ({ height: row.getBoundingClientRect().height, font: getComputedStyle(row).fontSize })) }
        })()`)
        assert.ok(geometry.width <= 195 && geometry.height <= 195 && geometry.rows.length === 4 &&
          geometry.rows.every(row => row.height >= 28 && row.height <= 30 && row.font === '13px') &&
          geometry.scrollHeight <= geometry.clientHeight + 1 && geometry.scrollTop === 0,
          'Compact filter shows all options without clipping at zoom ' + zoom + ': ' + JSON.stringify(geometry))
      }
      win.webContents.setZoomFactor(1)
      await wait(150)
      await checkTransientHover('[role=menu][aria-label="Filter threads"] [role=menuitem]','Thread filter menu')
      await js(`document.querySelector('[role=menu][aria-label="Filter threads"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))`)
      await until(`document.querySelector('[role=menu][aria-label="Filter threads"]').dataset.navigation==='keyboard'`,'Action menu retains keyboard focus navigation')
      await click('Filter threads')
      await click('Projects (All threads)')
      await checkPalette('[data-command-id="add-project"]')
      assert.ok(await js(`!!document.querySelector('[data-command-id="all"][aria-current="true"]') && !!document.querySelector('[data-command-id="archived"]')`),'Chat project picker includes All threads and Archived')
      await clickText('[data-command-id]','Archived')
      await click('Projects (Archived)')
      assert.ok(await js(`!!document.querySelector('[data-command-id="archived"][aria-current="true"]')`),'Archived filter is visibly current')
      await clickText('[data-command-id]','All threads')
      await click('New chat')
      await checkPalette('[data-command-id="choose-project"]')
      assert.ok(await js(`!!document.querySelector('[data-command-id="new-thread"]')`),'New thread is available without projects')
      await clickText('[data-command-id]','New thread in...')
      assert.deepEqual(await projectNames(),[])
      assert.ok(await js(`!!document.querySelector('[data-command-id="add-project"]')`),'Empty project picker offers folder creation')
      await pick(alpha)
      await closeDialog()
      await click('New chat')
      assert.ok(await js(`!!document.querySelector('[data-command-id="new-thread"]')`),'A selected real project can create a new thread directly')
      await clickText('[data-command-id]','New thread in...')
      assert.deepEqual(await projectNames(),['Alpha'])
      assert.ok(await js(`!document.querySelector('[data-command-id="all"],[data-command-id="archived"]')`),'Thread destination list contains real projects only')
      await clickText('[data-command-id]','Alpha')
      await until(`!!document.querySelector('button[aria-label="Projects (All threads)"]') && document.body.innerText.includes('Start a conversation in Alpha') && !document.querySelector('dialog[open]') && !!document.querySelector('textarea[aria-label="Message"]')`,'New thread in project retains its path and selects All threads')
      await selectView('Editor View','editor')
      await click('Explorer')
      const railHover = []
      for (const label of ['Explorer','Search','Source Control','Projects','Settings']) {
        const selector = 'nav[aria-label="Workspace activity"] button[aria-label="' + label + '"]'
        const box = await js(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
        await mouse('mouseMoved',box.x+box.width/2,box.y+box.height/2)
        await wait(200)
        railHover.push(await js(`(() => {const el=document.querySelector(${JSON.stringify(selector)}), css=getComputedStyle(el), rect=el.getBoundingClientRect(); return {width:rect.width,height:rect.height,radius:css.borderRadius,background:css.backgroundColor,color:css.color,icon:getComputedStyle(el.querySelector('svg')).width}})()`))
      }
      assert.ok(railHover.every(style=>style.width===38 && style.height===38 && JSON.stringify(style)===JSON.stringify(railHover[3])), 'All five rail hover surfaces match: '+JSON.stringify(railHover))
      await mouse('mouseMoved',1,1)
      await click('Explorer')
      await click('Projects')
      await checkPalette('[data-command-id="add-project"]')
      assert.ok(await js(`!document.querySelector('[data-command-id="all"],[data-command-id="archived"]')`),'Editor project picker has no chat-only filters')
      await closeDialog()
      await win.webContents.sendInputEvent({type:'keyDown', keyCode:'P', modifiers:['control','alt']})
      await until(`!!document.querySelector('dialog[open] [aria-label="Search projects"]')`, 'Project search shortcut opens command menu')
      await closeDialog()
      await click('Chat history')
      await checkPalette('[data-command-id="history-view"],[data-command-id="history-project"]')
      await closeDialog()
      await click('New chat')
      assert.ok(await js(`!document.querySelector('dialog[open]')`),'Editor New chat bypasses the menu')
      assert.deepEqual(errors, [])
      console.log('PASS: Compact shared command menus for Chat, Editor, Projects and History')
      app.exit(0)
      return
    }

    if (editingSmoke) {
      await require('./chat-edit-smoke.cjs')({ js, win, mouse, until, wait, click, clickText, pick, selectView, alpha, errors,
        advanceFooter:async()=>{for(let i=0;i<100;i++){if(advanceFooterStream?.())return;await wait(50)}throw new Error('Footer fixture did not start')},
        holdRevert:()=>{let release;revertPreviewHold=new Promise(resolve=>{release=resolve});return ()=>{release();revertPreviewHold=undefined}} })
      app.exit(0)
      return
    }
    if (process.argv.includes('--chatgpt-integration-only') || providerComposerSmoke) {
      const compactAppearance = selector => js(`(() => {const field=document.querySelector(${JSON.stringify(selector)}), style=getComputedStyle(field); return [field.getBoundingClientRect().height,style.borderRadius,style.backgroundColor,style.boxShadow,style.fontSize,style.lineHeight,style.borderTopWidth,style.borderTopColor]})()`)
      await until(`getComputedStyle(document.querySelector('[aria-label="Search threads and projects"]')).backgroundColor !== 'rgba(0, 0, 0, 0)'`,'Sidebar search has its painted theme surface')
      const sidebarField = await compactAppearance('[aria-label="Search threads and projects"]')
      const searchPadding = await js(`(()=>{const style=getComputedStyle(document.querySelector('[aria-label="Search threads and projects"]'));return {inline:style.paddingRight,top:style.paddingTop,bottom:style.paddingBottom}})()`)
      const textFieldPadding = selector => js(`(()=>{const style=getComputedStyle(document.querySelector(${JSON.stringify(selector)}));return {inline:style.paddingLeft,top:style.paddingTop,bottom:style.paddingBottom}})()`)

      await click('Settings')
      const nav = name => js(`[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')].find(item => item.textContent.startsWith(${JSON.stringify(name)})).click()`)
      const rememberedTheme = await js('document.documentElement.dataset.theme')
      await js("document.documentElement.dataset.theme='light'")
      for (const name of ['General','Providers','Models','Configurations']) {
        await nav(name)
        await until(`(()=>{const items=[...document.querySelectorAll('[aria-label="Settings navigation"] [data-sidebar-item]')];const active=items.find(item=>item.dataset.active==='true');return active?.textContent.startsWith(${JSON.stringify(name)}) && getComputedStyle(active).boxShadow.includes('inset') && items.filter(item=>item!==active).every(item=>getComputedStyle(item).boxShadow==='none')})()`,name+' has a selected-only light-mode inset border')
      }
      assert.ok(await js(`(()=>{const selected=document.querySelector('[aria-label="Settings navigation"] [data-sidebar-item][data-active="true"]');const probe=document.createElement('div');probe.style.borderColor='var(--workspace-active-border)';selected.append(probe);const color=getComputedStyle(probe).borderTopColor;probe.remove();return getComputedStyle(selected).boxShadow.includes(color)})()`),'Settings border uses the same workspace active color as Chat threads')
      await js("document.documentElement.dataset.theme='dark'")
      await until(`getComputedStyle(document.querySelector('[aria-label="Settings navigation"] [data-sidebar-item][data-active="true"]')).boxShadow==='none'`,'Dark mode selected Settings item remains borderless')
      await js(`document.documentElement.dataset.theme=${JSON.stringify(rememberedTheme)}`)
      const selectHoverAppearance = async label => {
        const selector = '[role=combobox][aria-label='+JSON.stringify(label)+']'
        await mouse('mouseMoved', 5, 5)
        await wait(180)
        const base = await compactAppearance(selector)
        const rect = await js(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`)
        await mouse('mouseMoved',rect.left+rect.width/2,rect.top+rect.height/2)
        await wait(220)
        const hover=await compactAppearance(selector)
        assert.notEqual(hover[2],base[2],label+' has a visible hover fill')
        return {base:base[2],hover:hover[2],radius:base[1],border:base[7]}
      }
      await nav('General')
      await until(`!!document.querySelector('[role=combobox][aria-label="Language"]')`,'General language select visible')
      const languageSelectAppearance=await selectHoverAppearance('Language')
      await click('Language')
      await until(`document.querySelector('[role=listbox][aria-label="Language"]')?.matches(':popover-open')`,'Language dropdown opens')
      assert.ok(await js(`[...document.querySelectorAll('[role=listbox][aria-label="Language"] [role=option]')].every(row=>Math.abs(row.getBoundingClientRect().height-28)<1 && getComputedStyle(row).fontSize==='13px')`),'Language uses the same compact 28px menu rows as the dialogs')
      await click('Language')

      await nav('Configurations')
      await click('Configure Git commit and pull request')
      await until("document.querySelector('dialog[open]')?.textContent.includes('Connect a provider')", 'Empty task setup uses real provider availability')
      assert.ok(await js("document.querySelector('dialog[open] [aria-label=Model]').disabled && [...document.querySelectorAll('dialog[open] button')].some(button=>button.textContent.trim()==='Save'&&button.disabled)"))
      await click('Close dialog')
      await nav('Providers')
      const panel = '[aria-label="Settings content"]'
      await until(`document.querySelector('${panel}')?.innerText.includes('Not connected')`, 'Providers shows disconnected state')
      assert.deepEqual(await js(`[...document.querySelectorAll('${panel} [data-provider]')].map(card=>[card.dataset.provider, card.querySelector('h2').textContent, !!card.querySelector('svg'), getComputedStyle(card).boxShadow])`), [
        ['openai','OpenAI',true,'none'], ['deepseek','DeepSeek',true,'none'], ['anthropic','Anthropic',true,'none'], ['google','Google Gemini',true,'none']
      ],'Providers uses consistent, flat branded cards')
      assert.ok(await js(`[...document.querySelectorAll('${panel} [data-provider]')].every(card=>{
        const logo=card.querySelector('svg').parentElement.getBoundingClientRect(), title=card.querySelector('h2').getBoundingClientRect(), subtitle=card.querySelector('p').getBoundingClientRect();
        return Math.abs(logo.top-title.top)<1 && Math.abs(logo.bottom-subtitle.bottom)<1 && Math.abs(title.bottom-subtitle.top)<1;
      })`),'Provider logo box exactly spans the two text rows')
      assert.equal(await js(`[...document.querySelectorAll('${panel} [data-provider]:not([data-provider=openai])')].filter(card=>card.textContent.includes('Not available yet')&&!card.querySelector('button')).length`),2,'Future integrations have no misleading Connect action')
      assert.ok(await js(`!document.querySelector('${panel}').innerText.includes('Credentials stay encrypted on this device')`),'Removed standalone disclosure text')
      await clickText('${panel} button'.replace('${panel}',panel),'Add custom provider')
      await until(`document.querySelector('dialog[open]')?.textContent.includes('Add custom provider')`, 'Custom provider design opens in shared dialog')
      assert.ok(await js(`(() => {const dialog=document.querySelector('dialog[open]');return dialog.querySelector('input[placeholder="My provider"]') && dialog.querySelector('input[type=url]') && !dialog.querySelector('input[type=password]').disabled && [...dialog.querySelectorAll('button')].some(b=>b.textContent.trim()==='Add provider'&&b.disabled)})()`),'Custom provider cannot submit before required fields are entered')
      await until(`document.querySelector('dialog[open] input[placeholder="My provider"]')?.getBoundingClientRect().height===36`, 'Custom provider dialog settles at compact dimensions')
      assert.deepEqual(await compactAppearance('dialog[open] input[placeholder="My provider"]'),sidebarField,'Custom provider field reuses exact sidebar search styling')
      for(const label of ['Provider name','Base URL','API key']) assert.deepEqual(await textFieldPadding('dialog[open] input[aria-label='+JSON.stringify(label)+']'),searchPadding,'Provider text inset matches search padding')
      assert.equal(await js(`getComputedStyle(document.querySelector('[role=combobox][aria-label="Model discovery"]')).paddingLeft`),searchPadding.inline,'Dialog dropdown aligns with text inputs')

      assert.deepEqual(await selectHoverAppearance('Model discovery'),languageSelectAppearance,'Provider dropdown matches General language hover and outline')
      await click('Model discovery')
      await until(`document.querySelector('[role=listbox][aria-label="Model discovery"]')?.matches(':popover-open')`, 'Dropdown opens')
      const menuGeometry = await js(`(() => {const menu=document.querySelector('[role=listbox][aria-label="Model discovery"]');return {width:menu.getBoundingClientRect().width, anchor:document.querySelector('[role=combobox][aria-label="Model discovery"]').getBoundingClientRect().width, rows:[...menu.querySelectorAll('[role=option]')].map(row=>row.getBoundingClientRect().height)}})()`)
      assert.ok(Math.abs(menuGeometry.width-menuGeometry.anchor)<1 && menuGeometry.rows.every(height=>Math.abs(height-28)<1),'Custom dropdown stays compact: '+JSON.stringify(menuGeometry))
      const optionBounds=await js(`document.querySelector('[role=listbox][aria-label="Model discovery"] [role=option][aria-selected="false"]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved',optionBounds.left+optionBounds.width/2,optionBounds.top+optionBounds.height/2)
      await wait(220)
      assert.equal(await js(`getComputedStyle(document.querySelector('[role=listbox][aria-label="Model discovery"] [role=option][aria-selected="false"]')).backgroundColor`),languageSelectAppearance.hover,'Menu row visibly highlights on pointer hover')
      await checkTransientHover('[role=listbox][aria-label="Model discovery"] [role=option][aria-selected="false"]','Custom provider dropdown')
      assert.ok(await js(`getComputedStyle(document.querySelector('[role=listbox][aria-label="Model discovery"] [role=option][aria-selected="true"]')).backgroundColor!=='rgba(0, 0, 0, 0)'`),'Actual selected dropdown value remains highlighted')
      await js(`document.querySelector('[role=listbox][aria-label="Model discovery"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true,cancelable:true}))`)
      await until(`document.querySelector('[role=listbox][aria-label="Model discovery"]').dataset.navigation==='keyboard'`,'Keyboard navigation still has distinct active feedback')

      await clickText('[role=option]','Enter model IDs manually')
      await until(`!!document.querySelector('dialog[open] textarea[placeholder="One model ID per line"]')`, 'Manual model IDs layout can be previewed')
      await type('Model IDs','custom/model-one\ncustom/model-two')
      assert.ok(await js(`!document.querySelector('dialog[open] [data-custom-reasoning]') && ![...document.querySelectorAll('dialog[open] button')].some(button=>button.textContent.includes('Configure'))`),'Provider setup stays separate from reasoning configuration')
      await clickText('dialog[open] button','Cancel')
      await until(`!document.querySelector('dialog[open]')`, 'Preview closes without adding a provider')
      assert.deepEqual((await js('window.tidecodeAi.state()')).value.profiles,[],'Preview does not add fake connections')
      if (customProviderDesignSmoke) {
        assert.deepEqual(errors, [])
        console.log('PASS: compact custom provider setup keeps model configuration separate')
        app.exit(0); return
      }
      if (customProviderIntegrationSmoke) {
        const providerState = async () => (await js('window.tidecodeAi.state()')).value
        async function openCustom(name, url, key, manual=false) {
          await clickText(`${panel} button`,'Add custom provider')
          await type('Provider name',name); await type('Base URL',url); await type('API key',key)
          if (manual) {
            await click('Model discovery'); await clickText('[role=option]','Enter model IDs manually')
            await type('Model IDs','fixture/model')
          }
        }
        await openCustom('Custom gateway','https://custom-fixture.invalid/v1','custom-fixture-key')
        await clickText('dialog[open] button','Add provider')
        await until(`!document.querySelector('dialog[open]') && document.querySelector('${panel}').innerText.includes('Custom gateway')`,'Automatic catalog discovery saves the provider')
        let state = await providerState()
        const remote = state.customProviders[0]
        assert.equal(remote.models[0].id,'fixture/model')
        assert.ok(remote.models.every(model=>!model.enabled),'New automatically discovered models are unchecked')
        assert.ok(remote.models.every(model=>model.contextWindowTokens===16384),'Discovered custom models default to a 16384-token context')
        assert.ok(!JSON.stringify(state).includes('custom-fixture-key'),'Renderer never receives stored API key')
        const tokenFile=path.join(home,'.tidecode','ai','chatgpt.enc')
        assert.ok(existsSync(tokenFile) && !readFileSync(tokenFile).includes(Buffer.from('custom-fixture-key')),'Custom key is encrypted on disk')
        await clickText(`[data-provider="${remote.id}"] button`,'Edit')
        assert.ok(await js(`document.querySelector('dialog[open] input[aria-label="Base URL"]').readOnly && !document.querySelector('dialog[open] [data-custom-reasoning]')`),'Provider editing remains compact and endpoint identity immutable')
        await clickText('dialog[open] button','Cancel')
        await nav('Models')
        await click('Configure Fixture model from Custom gateway')
        assert.deepEqual(await selectHoverAppearance('Reasoning control'),languageSelectAppearance,'Model dialog dropdown matches General language hover and outline')
        await click('Reasoning control'); await clickText('[role=option]','On / Off')
        await click('Thinking request format'); await clickText('[role=option]','Reasoning effort (high / none)')
        await clickText('[data-custom-reasoning] button','Request mapping')
        assert.deepEqual(await js(`[...document.querySelectorAll('[data-custom-reasoning] input')].map(input=>input.value)`),['reasoning_effort','"high"','"none"'],'Reasoning effort preset supplies exact LM Studio on/off string values')
        await click('Default thinking'); assert.deepEqual(await js(`[...document.querySelectorAll('[role=listbox][aria-label="Default thinking"] [role=option]')].map(option=>option.textContent.trim().replace(/\u2713$/, ""))`),['Off','On']); await click('Default thinking')
        assert.equal(await js(`document.querySelector('input[aria-label="Max context window"]').value`),'16384','Custom model editor starts at 16384 tokens')
        await type('Max context window','32768')
        assert.deepEqual(await textFieldPadding('input[aria-label="Max context window"]'),searchPadding,'Numeric field text matches the search field padding')
        assert.equal(await js(`getComputedStyle(document.querySelector('[role=combobox][aria-label="Reasoning control"]')).paddingLeft`),searchPadding.inline,'Model dropdown aligns with numeric input text')

        await js(`(()=>{const field=document.querySelector('input[aria-label="Max context window"]');field.focus();field.setSelectionRange(field.value.length,field.value.length)})()`)
        await win.webContents.insertText('e')
        await wait(50)
        assert.equal(await js(`document.querySelector('input[aria-label="Max context window"]').value`),'32768','Exponent text cannot enter a token-count field')
        await win.webContents.insertText('1.5')
        await wait(50)
        assert.equal(await js(`document.querySelector('input[aria-label="Max context window"]').value`),'32768','Invalid pasted decimal is rejected rather than silently reinterpreted')
        await win.webContents.sendInputEvent({type:'keyDown',keyCode:'Up'})
        await win.webContents.sendInputEvent({type:'keyUp',keyCode:'Up'})
        await until(`document.querySelector('input[aria-label="Max context window"]').value==='32769'`,'Keyboard increases numeric field')
        await win.webContents.sendInputEvent({type:'keyDown',keyCode:'Down'})
        await win.webContents.sendInputEvent({type:'keyUp',keyCode:'Down'})
        await until(`document.querySelector('input[aria-label="Max context window"]').value==='32768'`,'Keyboard decreases numeric field')

        const spinGeometry=await js(`(()=>{const field=document.querySelector('input[aria-label="Max context window"]');const stepper=field.parentElement.querySelector('[data-number-stepper]');const a=field.getBoundingClientRect(), b=stepper.getBoundingClientRect();return {radius:getComputedStyle(stepper).borderRadius,width:b.width,buttonRadii:[...stepper.querySelectorAll('button')].map(button=>getComputedStyle(button).borderRadius),right:a.right-b.right,left:parseFloat(getComputedStyle(field).paddingLeft)+parseFloat(getComputedStyle(field).borderLeftWidth),top:b.top-a.top,bottom:a.bottom-b.bottom,appearance:getComputedStyle(field).appearance,spinAppearance:getComputedStyle(field,'::-webkit-inner-spin-button').webkitAppearance}})()`)
        assert.ok(spinGeometry.radius==='5px' && spinGeometry.width===16 && spinGeometry.buttonRadii.join(',')==='5px 5px 0px 0px,0px 0px 5px 5px' && Math.abs(spinGeometry.left-(parseFloat(searchPadding.inline)+1))<1 && Math.abs(spinGeometry.right-spinGeometry.left)<1 && Math.abs(spinGeometry.top-7)<1 && Math.abs(spinGeometry.bottom-spinGeometry.top)<1,'Rounded stepper matches text inline inset and has balanced vertical insets: '+JSON.stringify(spinGeometry))
        assert.ok(await js(`(()=>{const field=document.querySelector('input[aria-label="Max context window"]');const stepper=field.parentElement.querySelector('[data-number-stepper]');const original=stepper.getBoundingClientRect();field.parentElement.style.setProperty('--compact-field-height','44px');const larger=stepper.getBoundingClientRect();field.parentElement.style.removeProperty('--compact-field-height');return larger.height>original.height && larger.width>original.width && Math.abs(larger.width/larger.height-8/11)<.05})()`),'Stepper scales proportionally with the input height')
        await click('Increase max context window')
        assert.equal(await js(`document.querySelector('input[aria-label="Max context window"]').value`),'32769')
        await click('Decrease max context window')
        assert.equal(await js(`document.querySelector('input[aria-label="Max context window"]').value`),'32768')

        await clickText('dialog[open] button','Save changes')
        await until(`!document.querySelector('dialog[open]')`,'High/none preset saves')
        const effortToggle= (await providerState()).customProviders.find(p=>p.id===remote.id).models[0].reasoning
        assert.equal(effortToggle.format,'reasoning_effort'); assert.equal(effortToggle.defaultValue,'off')
        assert.equal(effortToggle.enabled,'"high"'); assert.equal(effortToggle.disabled,'"none"')
        assert.equal((await providerState()).customProviders.find(p=>p.id===remote.id).models[0].contextWindowTokens,32768)
        await click('Configure Fixture model from Custom gateway')
        await click('Thinking request format'); await clickText('[role=option]','Boolean (think)')
        const mappingButton = `[...document.querySelectorAll('[data-custom-reasoning] button')].find(button=>button.textContent.trim()==='Request mapping')`
        assert.ok(await js(`(()=>{const button=${mappingButton}; const group=document.querySelector('[data-custom-reasoning]');return button.getAttribute('aria-expanded')==='false' && Math.abs(button.getBoundingClientRect().width-group.getBoundingClientRect().width)<1 && document.getElementById(button.getAttribute('aria-controls')).hidden})()`),'Mapping uses a collapsed full-width shared toggle')
        await clickText('[data-custom-reasoning] button','Request mapping')
        assert.ok(await js(`(()=>{const button=${mappingButton};return button.getAttribute('aria-expanded')==='true' && !document.getElementById(button.getAttribute('aria-controls')).hidden})()`),'Request mapping opens from its button')
        const originalTheme = await js('document.documentElement.dataset.theme')
        for (const [theme,fill] of [['dark','rgb(59, 59, 59)'],['light','rgb(222, 222, 222)']]) {
          await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`)
          await until(`getComputedStyle(${mappingButton}).backgroundColor===${JSON.stringify(fill)}`,'Mapping uses exact Replace selected fill in '+theme)
        }
        await js(`document.documentElement.dataset.theme=${JSON.stringify(originalTheme)}`)

        await clickText('[data-custom-reasoning] button','Request mapping')
        assert.ok(await js(`(()=>{const button=${mappingButton};return button.getAttribute('aria-expanded')==='false' && document.getElementById(button.getAttribute('aria-controls')).hidden})()`),'Request mapping can collapse again')
        await click('Default thinking'); await clickText('[role=option]','On')
        await clickText('dialog[open] button','Save changes')
        await until('!document.querySelector(\'dialog[open]\')','Saved automatic model reasoning')
        const rejected = await js(`window.tidecodeAi.saveCustomProvider({id:${JSON.stringify(remote.id)},name:'Custom gateway',baseURL:'https://different.invalid/v1',apiKey:'different-key',discovery:'manual',models:['fixture/model']})`)
        assert.ok(!rejected.ok && rejected.message.includes('original connection'),'Editing cannot redirect a saved provider identity to a different endpoint')
        await nav('Providers')
        assert.ok(await js(`![...document.querySelectorAll('[data-provider="${remote.id}"] button')].some(button=>button.textContent.includes('Refresh models'))`),'No manual model refresh button')
        const beforeRefresh=customCatalogReads
        let releaseRefresh
        customCatalogHold=new Promise(resolve=>{releaseRefresh=resolve})
        const refreshing=js(`window.tidecodeAi.refreshCustomProvider(${JSON.stringify(remote.id)})`)
        try {
          for(let i=0;i<40&&customCatalogReads===beforeRefresh;i++) await wait(50)
          assert.ok(customCatalogReads>beforeRefresh,'Background discovery started')
          const toggled=await js(`window.tidecodeAi.setModelEnabled("fixture/model",false,${JSON.stringify(remote.id)})`)
          assert.ok(toggled.ok,'Slow discovery does not block a model toggle')
          const reenabled=await js(`window.tidecodeAi.setModelEnabled("fixture/model",true,${JSON.stringify(remote.id)})`)
          assert.ok(reenabled.ok)
        } finally { customCatalogHold=undefined; releaseRefresh() }
        assert.ok((await refreshing).ok)
        assert.equal((await providerState()).customProviders[0].models[0].reasoning.type,'toggle','Refresh preserves configured reasoning')
        assert.equal((await providerState()).customProviders[0].models[0].contextWindowTokens,32768,'Refresh preserves context window')
        assert.ok((await js(`window.tidecodeAi.setModelEnabled("fixture/model",false,${JSON.stringify(remote.id)})`)).ok)
        await openCustom('Local gateway','http://127.0.0.1:5555/v1','',true)
        await clickText('dialog[open] button','Add provider')
        await until(`!document.querySelector('dialog[open]') && document.querySelector('${panel}').innerText.includes('Local gateway')`,'Manual provider saves independently')
        state=await providerState()
        const local=state.customProviders.find(p=>p.name==='Local gateway')
        assert.ok(local.models.every(model=>!model.enabled),'Manually added models are unchecked too')
        assert.ok(local.models.every(model=>model.contextWindowTokens===16384),'Manually added models also default to 16384 tokens')
        assert.equal(state.models.filter(m=>m.id==='fixture/model').length,2,'Duplicate raw model IDs across providers remain distinct')
        await nav('Models')
        await click('Configure fixture/model from Local gateway')
        await click('Reasoning control'); await clickText('[role=option]','Token budget')
        assert.equal(await js(`document.querySelectorAll('[data-custom-reasoning] input[role=spinbutton]').length`),3,'Budget configuration is isolated in model editor')
        await click('Reasoning control'); await clickText('[role=option]','Effort levels')
        await click('Default effort'); assert.deepEqual(await js(`[...document.querySelectorAll('[role=listbox][aria-label="Default effort"] [role=option]')].map(option=>option.textContent.trim().replace(/\u2713$/, ""))`),['low','medium','high']); await clickText('[role=option]','high')
        await type('Max context window','65536')
        await clickText('dialog[open] button','Save changes')
        await until(`!document.querySelector('dialog[open]')`,'Manual model reasoning is saved independently from provider')
        const row = name => `[...document.querySelectorAll('[data-model-row]')].find(row=>row.textContent.includes(${JSON.stringify(name)}))`
        await until(`!!(${row('Custom gateway')}) && !!(${row('Local gateway')})`,'Unified catalog renders both providers')
        await js(`(${row('Custom gateway')}).querySelector('h3').click()`)
        await until(`(${row('Custom gateway')}).querySelector('input').checked && !(${row('Local gateway')}).querySelector('input').checked`,'Whole row enables only its own provider model')
        await js(`(${row('Local gateway')}).querySelector('input').click()`)
        await until(`(${row('Local gateway')}).querySelector('input').checked`,'Checkbox itself toggles exactly once')
        for (const model of remote.models.slice(1)) {
          const catalogRow = `[...document.querySelectorAll('[data-model-row]')].find(row=>row.textContent.includes(${JSON.stringify(model.name)}))`
          await js(`(${catalogRow}).querySelector('input').click()`)
          await until(`(${catalogRow}).querySelector('input').checked`,'Explicitly enable a long model for geometry testing')
        }

        await click('Back to app')
        await click('Model')
        await checkTransientHover('[role=listbox][aria-label="Model"] [role=option][aria-selected="false"]','Searchable model picker')
        assert.ok(await js(`getComputedStyle(document.querySelector('[role=listbox][aria-label="Model"] [role=option][aria-selected="true"]')).backgroundColor!=='rgba(0, 0, 0, 0)'`),'Model picker retains the real selected value')

        assert.ok(await js(`(()=>{const list=document.querySelector('[role=listbox][aria-label="Model"]');const panel=list.closest('[popover]');const rect=list.getBoundingClientRect();const wall=panel.getBoundingClientRect();const label=[...list.querySelectorAll('[data-model-name]')].find(el=>el.textContent.startsWith('Very long'));return list.scrollHeight>list.clientHeight && Math.abs(rect.right-wall.right)<1 && Math.abs(rect.bottom-wall.bottom)<1 && label.scrollWidth>label.clientWidth && getComputedStyle(label).textOverflow==='ellipsis'})()`),'Scrollable model rows are truncated and the scroll viewport reaches the right and bottom walls')
        await js(`[...document.querySelectorAll('[role=option]')].find(option=>option.textContent.includes('Custom gateway')).click()`)
        await until(`document.querySelector('[data-context-indicator]')?.dataset.contextMax==='32768'`,'Custom model context indicator uses configured maximum')
        await click('Thinking'); assert.deepEqual(await js(`[...document.querySelectorAll('[role=listbox][aria-label="Thinking"] [role=option]')].map(option=>option.textContent.trim().replace(/\u2713$/, ""))`),['Off','On']); await js(`[...document.querySelectorAll('[role=option]')].find(option=>option.textContent.trim().replace(/\u2713$/, "").startsWith('On')).click()`)
        await click('Settings'); await nav('Models')
        await click('Configure Fixture model from Custom gateway')
        await type('Max context window','49152')
        await clickText('dialog[open] button','Save changes')
        await until(`!document.querySelector('dialog[open]')`,'Context-only model edit saves')
        await click('Back to app')
        await until(`document.querySelector('[data-context-indicator]')?.dataset.contextMax==='49152'`,'Selected model context window updates in composer without restart')
        await type('Message','Test the custom toggle')
        await click('Send message')
        await until(`document.querySelector('[aria-label="Assistant"]')?.textContent.includes('Custom provider reply.') && !!document.querySelector('button[aria-label="Send message"]')`,'Custom streamed answer completed')
        const firstCustomBody=customRequests[0].body
        const firstCustomRoom=49152-Buffer.byteLength(JSON.stringify(firstCustomBody))-128
        assert.ok(firstCustomBody.max_tokens>4096&&firstCustomBody.max_tokens<=firstCustomRoom&&firstCustomRoom-firstCustomBody.max_tokens<=6,'Native custom request uses available configured context for output')
        assert.ok(await js(`(()=>{const message=document.querySelector('[aria-label="Assistant"]');const action=message.querySelector('button[aria-label="Copy response"]');const text=[...message.querySelectorAll('p')].find(p=>p.textContent==='Custom provider reply.');return action && text && action.getBoundingClientRect().top-text.getBoundingClientRect().bottom>=4})()`),'Assistant reply has breathing room above Copy and Branch')
        assert.ok(await js(`(()=>{const message=document.querySelector('[aria-label="Assistant"]');const body=message.querySelector('[data-response-body]');const rightmost=message.querySelector('button[data-revert-turn] svg')??message.querySelector('button[aria-label="Branch in new chat"] svg');return Math.abs(body.getBoundingClientRect().right-rightmost.getBoundingClientRect().right)<1})()`),'Visible rightmost response action aligns to the response body right edge')
        const saved=(await js('window.tidecodeChatHistory.list()')).value[0]
        assert.equal(saved.providerProfileId,remote.id)
        const messages=(await js(`window.tidecodeChatHistory.read(${JSON.stringify(saved.id)})`)).value
        assert.equal(messages[1].live.reasoning,'Fixture thought')
        assert.equal(messages[1].live.usage.inputTokens,8)
        const savedEstimate=messages[1].live.contextEstimate.usedTokens
        await click('Model')
        await js(`[...document.querySelectorAll('[role=option]')].find(option=>option.querySelector('[data-model-name]')?.textContent===${JSON.stringify(remote.models[1].name)}).click()`)
        await until(`Number(document.querySelector('[data-context-indicator]').dataset.contextUsed)===${savedEstimate}`,'Same compatible provider keeps the existing context estimate across model selection')
        await click('Model')
        await js(`[...document.querySelectorAll('[role=option]')].find(option=>option.querySelector('[data-model-name]')?.textContent===${JSON.stringify(remote.models[0].name)}&&option.querySelector('small')?.textContent==='Custom gateway').click()`)
        await click('Model')
        assert.ok(await js(`[...document.querySelectorAll('[role=option]')].some(option=>option.querySelector('small')?.textContent==='Local gateway')`),'Existing thread shows enabled models from other providers')
        await type('Search models','Local gateway')
        assert.equal(await js(`document.querySelectorAll('[role=listbox][aria-label="Model"] [role=option]').length`),1,'Search matches provider subtitle')
        assert.ok(await js(`document.querySelector('[role=listbox][aria-label="Model"]').getBoundingClientRect().width<=260.5 && document.querySelector('button[aria-label="Model"]').getBoundingClientRect().width<=160`),'Model dropdown and trigger widths are capped')
        await js(`document.querySelector('[role=listbox][aria-label="Model"] [role=option]').click()`)
        await type('Message','Switch provider in this chat')
        await click('Send message')
        await until(`document.querySelector('dialog[open]')?.textContent.includes('Switch provider?')`,'Cross-provider transfer requires confirmation')
        await clickText('dialog[open] button','Cancel')
        assert.equal(customRequests.length,1,'Cancelled transfer sends nothing')
        assert.equal(await js(`document.querySelector('textarea[aria-label="Message"]').value`),'Switch provider in this chat')
        await click('Send message'); await clickText('dialog[open] button','Switch and send')
        await until(`document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Switch provider in this chat') && !!document.querySelector('button[aria-label="Send message"]')`,'Confirmed provider switch finishes in same thread')
        const bubbleGeometry = () => js(`(()=>{const bubble=[...document.querySelectorAll('[aria-label="Conversation"] article[aria-label="You"] [data-user-surface]')].at(-1);const style=getComputedStyle(bubble);const prompt=document.querySelector('textarea[aria-label="Message"]');return {height:Math.round(bubble.getBoundingClientRect().height),padding:style.padding,font:style.fontSize,lineHeight:style.lineHeight,composer:getComputedStyle(prompt.closest('form')).padding}})()`)
        const chatBubbleGeometry=await bubbleGeometry()
        assert.deepEqual(chatBubbleGeometry,{height:39,padding:'8px 11px',font:'14px',lineHeight:'21px',composer:'8px 11px'},'Chat View uses the compact single-line message and composer dimensions')
        const equalTurnSpacing = `(()=>{const area=document.querySelector('[aria-label="Conversation"]');const turns=[...area.querySelectorAll('[role=log] > article')];const [first,reply,second,nextReply]=turns.slice(-4);if(!nextReply)return false;const top=element=>element.getBoundingClientRect().top;const bottom=element=>element.getBoundingClientRect().bottom;const activity=reply.querySelector('[aria-label="Agent activity"]');const body=reply.querySelector('[data-response-body]');const actions=reply.querySelector('[class*="responseActions"]');if(!activity||!body||!actions)return false;const gaps=[top(activity)-bottom(first),top(body)-bottom(activity),top(actions)-bottom(body),top(second)-bottom(actions),top(nextReply.firstElementChild)-bottom(second)];return gaps.every((gap,index)=>Math.abs(gap-([6,6,6,11,6][index]))<1)})()`
        await until(equalTurnSpacing,'Chat View uses compact optical spacing and preserves the hover action region')
        assert.equal(customRequests.length,2)
        assert.ok(customRequests[1].href.includes('127.0.0.1') && customRequests[1].body.messages.some(message=>message.content==='Test the custom toggle'),'Confirmed transfer includes prior history at new endpoint')
        const switched=(await js('window.tidecodeChatHistory.list()')).value
        assert.equal(switched.length,1); assert.equal(switched[0].providerProfileId,local.id); assert.equal(switched[0].id,saved.id)
        const scroll = `document.querySelector('[aria-label="Conversation"]')`
        const latestActivity = `[...document.querySelector('[aria-label="Conversation"]').querySelectorAll('[aria-label="Agent activity"]')].at(-1)`
        const thoughtButton = `[...(${latestActivity}).querySelectorAll('button')].find(button=>button.textContent.trim().startsWith('Thought'))`
        const atBottom = `(()=>{const area=${scroll};return area.dataset.chatFollowing==='true' && area.scrollHeight-area.clientHeight-area.scrollTop<2 && ![...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Jump to latest')})()`
        const hasJump = `[...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Jump to latest')`
        const openWithoutScrolling = async (button, description) => {
          const before = await js(`${scroll}.scrollTop`)
          await js(`(${button}).click()`)
          await until(`(${button}).getAttribute('aria-expanded')==='true'`,description)
          await wait(100)
          assert.ok(Math.abs(await js(`${scroll}.scrollTop`)-before)<1,description+' preserves the reading position')
        }

        await js(`(${latestActivity}).querySelector('button').click()`)
        await until(`!!(${thoughtButton})`,'Worked for opens its thinking disclosure')
        assert.ok(await js(`(()=>{const steps=(${latestActivity}).querySelector('[data-worked-steps]');const assistant=steps.closest('article');return [steps,assistant,assistant.parentElement].every(el=>getComputedStyle(el).rowGap==='6px')})()`),'Expanded work, assistant blocks, and message list share the same gap')
        // Compare native glyph ink, not merely the CSS boxes: text has leading
        // on both sides, whereas the user bubble has a visible border.
        await until(atBottom,'Expanded work settles before the native screenshot')
        await wait(100)
        const measureActivityGaps = async (selector, surface = false) => {
          const visual = await js(`(()=>{const activity=${latestActivity};const assistant=activity.closest('article');const worked=activity.querySelector('button span');const thought=(${thoughtButton}).querySelector('span');const answer=assistant.querySelector(${JSON.stringify(selector)});const box=el=>el.getBoundingClientRect().toJSON();return {bubble:box(assistant.previousElementSibling),lines:[worked,thought,answer].map(box),viewport:innerWidth}})()`)
          let shot
          for(let attempt=0;attempt<3;attempt++){
            try { shot=await win.webContents.capturePage(undefined,{stayHidden:true}); break }
            catch(error){ if(attempt===2)throw error; await wait(150) }
          }
          const {width,height}=shot.getSize(), bitmap=shot.toBitmap(), scale=width/visual.viewport
          const lineInk = rect => {
            const x0=Math.max(0,Math.ceil(rect.left*scale)), x1=Math.min(width,Math.floor(rect.right*scale))
            const y0=Math.max(0,Math.floor(rect.top*scale)), y1=Math.min(height,Math.ceil(rect.bottom*scale))
            const palette=new Map()
            for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
              const i=4*(y*width+x), color=bitmap[i]+256*bitmap[i+1]+65536*bitmap[i+2]
              palette.set(color,(palette.get(color)||0)+1)
            }
            const dominant=[...palette].sort((a,b)=>b[1]-a[1])[0]?.[0]??0
            const bg=[dominant&255,(dominant>>8)&255,(dominant>>16)&255]
            let top=y1,bottom=-1
            for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
              const i=4*(y*width+x)
              if(bg.reduce((sum,c,j)=>sum+Math.abs(c-bitmap[i+j]),0)>110){top=Math.min(top,y);bottom=Math.max(bottom,y)}
            }
            assert.ok(bottom>=top,'Native screenshot contains the activity label or reply text')
            return {top:top/scale,bottom:(bottom+1)/scale}
          }
          const glyphs=visual.lines.map((rect,index)=>surface&&index===2?{top:rect.top,bottom:rect.bottom}:lineInk(rect))
          const opticalGaps=[glyphs[0].top-visual.bubble.bottom,glyphs[1].top-glyphs[0].bottom,glyphs[2].top-glyphs[1].bottom]
          console.log('Painted chat gaps:', opticalGaps.map(gap=>gap.toFixed(1)).join(', '))
          return opticalGaps
        }
        const opticalGaps=await measureActivityGaps('[data-response-body] p')
        assert.ok(opticalGaps[0]<=Math.min(...opticalGaps.slice(1)) && Math.abs(opticalGaps[1]-opticalGaps[2])<=4,'Worked for starts closer to the user bubble; internal spacing stays unified: '+JSON.stringify(opticalGaps))
        await openWithoutScrolling(thoughtButton,'Expanding long thinking at the bottom')
        await until(`${scroll}.scrollHeight-${scroll}.clientHeight-${scroll}.scrollTop>80 && ${scroll}.dataset.chatFollowing==='false' && (${hasJump})`,'Long thinking opens in place and offers Jump only because content is now below')
        assert.ok(await js(`(()=>{const activity=${latestActivity};const [a,b]=[...activity.querySelectorAll('p')].filter(p=>p.querySelector('strong'));const gap=b.getBoundingClientRect().top-a.getBoundingClientRect().bottom;return Math.abs(gap-6)<1&&Math.abs((${thoughtButton}).getBoundingClientRect().top-activity.querySelector('button').getBoundingClientRect().bottom-gap)<1})()`),'Worked and Thought use the same vertical gap as consecutive bold reasoning headings')

        await js(`(${thoughtButton}).click()`)
        await until(atBottom,'Closing thinking keeps bottom follow despite scrollTop clamping')
        await openWithoutScrolling(thoughtButton,'Reopening thinking')
        await until(hasJump,'Reopening leaves the reasoning readable')
        await clickText('button','Jump to latest')
        await until(atBottom,'Jump to latest resumes after manual expansion')
        await js(`(()=>{const area=${scroll};area.dispatchEvent(new WheelEvent('wheel',{deltaY:-30,bubbles:true}));area.scrollTop-=30})()`)
        await until(`${scroll}.dataset.chatFollowing==='false'`,'Deliberate upward scroll still detaches follow')
        await js(`(${thoughtButton}).click()`)
        await until(`${scroll}.scrollHeight-${scroll}.clientHeight-${scroll}.scrollTop<2`,'Collapsing the long thought clamps the detached viewport back to the actual bottom')
        await until(atBottom,'Closing a long thought after scrolling up hides Jump and restores follow at the real bottom')
        await openWithoutScrolling(thoughtButton,'Reopening after natural bottom recovery')
        await until(hasJump,'Reopened reasoning stays at the original reading position')
        await clickText('button','Jump to latest')
        await until(atBottom,'Jump resumes the expanded conversation')
        await js(`(()=>{const area=${scroll};area.dispatchEvent(new WheelEvent('wheel',{deltaY:-30,bubbles:true}));area.scrollTop-=30})()`)
        await until(`${scroll}.dataset.chatFollowing==='false'`,'A new deliberate upward scroll still detaches follow')
        await until(`[...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Jump to latest')`,'The measured viewport is away from the edge and Jump is visible')
        await clickText('button','Jump to latest')
        await until(atBottom,'Jump intentionally resumes follow')
        // Native wheel input at the real, fractional bottom must never cause
        // the follow engine to write an earlier, rounded CSS pixel position.
        let fractionalEdgeCases=0
        for (const zoom of [1,1.2]) {
          win.webContents.setZoomFactor(zoom)
          await wait(100)
          const probe=await js(`(()=>{
            const area=${scroll},list=area.querySelector('[role=log]'),base=parseFloat(getComputedStyle(list).paddingBottom)
            const prior=list.style.paddingBottom
            let chosen=null
            for(let offset=0;offset<=4;offset+=.125){
              list.style.paddingBottom=(base+offset)+'px'
              area.scrollTop=area.scrollHeight
              const nominal=area.scrollHeight-area.clientHeight
              const real=area.scrollTop
              if(real-nominal>=.5){chosen={real,nominal,offset};break}
            }
            if(!chosen){list.style.paddingBottom=prior;return null}
            const descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop')
            const writes=[]
            Object.defineProperty(area,'scrollTop',{configurable:true,get(){return descriptor.get.call(this)},set(value){
              const before=descriptor.get.call(this);descriptor.set.call(this,value);const after=descriptor.get.call(this)
              if(after<before-.05)writes.push({before,after,value})
            }})
            window.bottomWheelProbe={writes,prior,area,list}
            const bounds=area.getBoundingClientRect()
            return {...chosen,x:bounds.left+10,y:bounds.top+10,dpr:devicePixelRatio}
          })()`)
          if (!probe) continue
          fractionalEdgeCases++
          if(!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
          const samples=[]
          for(let i=0;i<5;i++){
            await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',x:Math.round(probe.x),y:Math.round(probe.y),deltaX:0,deltaY:80})
            await wait(60)
            samples.push(await js(`${scroll}.scrollTop`))
          }
          const writes=await js(`(()=>{const {writes,prior,area,list}=window.bottomWheelProbe;delete area.scrollTop;list.style.paddingBottom=prior;delete window.bottomWheelProbe;return writes})()`)
          console.log('Fractional wheel edge:',JSON.stringify({probe,writes,samples}))
          assert.deepEqual(writes,[],'Downward wheel input must never programmatically scroll backward at the bottom')
          assert.ok(samples.every(top=>Math.abs(top-probe.real)<.05),'The native scroll position stays exactly at the clamped edge during downward wheel input')
        }
        win.webContents.setZoomFactor(1)
        await wait(100)
        assert.ok(fractionalEdgeCases>0,'Fixture exercised a fractional native scroll boundary')
        await until(atBottom,'Bottom remains followed after the wheel and scaling regression')
        // Geometry and scroll intent can differ briefly (e.g. wheel event
        // before the native scroll, or dragging a thumb without moving it).
        await js(`${scroll}.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,bubbles:true}))`)
        await until(`${scroll}.dataset.chatFollowing==='false' && !(${hasJump})`,'No false Jump at the actual edge before a native scroll')
        await js(`${scroll}.scrollTop-=40`)
        await until(hasJump,'Moving away from the bottom shows Jump')
        await js(`${scroll}.scrollTop=${scroll}.scrollHeight`)
        await until(atBottom,'Scrolling back to the exact previous bottom reattaches without a Jump click')

        win.setSize(1280,650)
        await until(atBottom,'A shorter window retains the followed bottom')
        await js(`(()=>{const area=${scroll};area.dispatchEvent(new WheelEvent('wheel',{deltaY:-30,bubbles:true}));area.scrollTop-=30})()`)
        await until(hasJump,'Detached viewport before growing the window')
        win.setSize(1280,800)
        await until(atBottom,'Growing the window clamps to the bottom and restores follow')

        const olderActivity = `document.querySelector('[aria-label="Conversation"] [aria-label="Agent activity"]')`
        await openWithoutScrolling(`(${olderActivity}).querySelector('button')`,'Open an older work disclosure')
        await js(`(()=>{const area=${scroll};area.dispatchEvent(new WheelEvent('wheel',{deltaY:-200,bubbles:true}));area.scrollTop=0})()`)
        await until(hasJump,'Reading older content detaches follow')
        await js(`(${olderActivity}).querySelector('button').click()`)
        await until(`${scroll}.scrollHeight-${scroll}.clientHeight-${scroll}.scrollTop>80 && ${scroll}.dataset.chatFollowing==='false' && (${hasJump})`,'Collapsing an older block away from the bottom does not steal scroll position')
        await clickText('button','Jump to latest')
        try { await until(atBottom,'Jump still resumes after an unrelated collapse') } catch (error) {
          console.log('Jump state:',await js(`(()=>{const area=${scroll};return {top:area.scrollTop,client:area.clientHeight,height:area.scrollHeight,follow:area.dataset.chatFollowing,jump:${hasJump}}})()`)); throw error
        }

        await click('New chat'); await chooseNewThreadProject()
        await until(`!document.querySelector('[aria-label="Assistant"]')`,'New thread not bound to original provider')
        await click('Model'); await js(`[...document.querySelectorAll('[role=option]')].find(option=>option.textContent.includes('Local gateway')).click()`)
        await click('Reasoning effort'); await js(`[...document.querySelectorAll('[role=option]')].find(option=>option.textContent.trim().startsWith('High')).click()`)
        await type('Message','Test the custom effort')
        await click('Send message')
        await until(`document.querySelector('[aria-label="Assistant"]')?.textContent.includes('Custom provider reply.') && !!document.querySelector('button[aria-label="Send message"]')`,'Second custom provider streams without a key')
        assert.equal(customRequests.length,3)
        const savedLocal=(await js('window.tidecodeChatHistory.list()')).value.find(thread=>thread.id!==saved.id)
        assert.equal(savedLocal.providerProfileId,local.id)
        await until(`(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.activeChatId === ${JSON.stringify(savedLocal.id)})()`,'Custom thread selection is persisted')
        const beforeStartupRefresh=customCatalogReads
        let releaseStartup
        customCatalogHold=new Promise(resolve=>{releaseStartup=resolve})
        try {
          await win.webContents.reload()
          await until(`document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Custom provider reply.')`,'Cached custom conversation restores before network discovery completes')
          for(let i=0;i<40&&customCatalogReads===beforeStartupRefresh;i++) await wait(50)
          assert.ok(customCatalogReads>beforeStartupRefresh,'Automatic provider refreshes quietly on startup')
          assert.ok(await js(`!!document.querySelector('button[aria-label="Send message"]')`),'Composer is available during background custom refresh')
        } finally { customCatalogHold=undefined; releaseStartup() }
        state=await providerState()
        assert.equal(state.customProviders.find(p=>p.id===remote.id).models[0].reasoning.type,'toggle')
        assert.equal(state.customProviders.find(p=>p.id===local.id).models[0].reasoning.type,'effort')
        assert.ok((await js(`window.tidecodeChatHistory.update(${JSON.stringify(savedLocal.id)},{archived:true})`)).ok)
        await win.webContents.reload()
        await until(`!!document.querySelector('[data-archived-thread]') && document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Custom provider reply.')`,'Archived conversation reopens read-only after relaunch')
        assert.ok(await js(`!!document.querySelector('button[aria-label="Projects (Archived)"]')`),'Archive filter and footer are restored')
        assert.ok(await js(`!document.querySelector('textarea[aria-label="Message"]')`),'Archived thread does not show a writable composer')
        assert.ok(await js(`(()=>{const card=document.querySelector('[data-archived-thread]');const box=card.querySelector('[role=status] span');const title=card.querySelector('strong');const subtitle=title.nextElementSibling;return card.dataset.variant==='outline' && Math.abs(box.getBoundingClientRect().height-32)<1 && Math.abs(box.getBoundingClientRect().top-title.getBoundingClientRect().top)<1 && Math.abs(box.getBoundingClientRect().bottom-subtitle.getBoundingClientRect().bottom)<1 && getComputedStyle(card).boxShadow==='none'})()`),'Archived card matches provider icon and two-line identity geometry')
        await clickText('[data-archived-thread] button','Restore thread')
        await until(`!document.querySelector('[data-archived-thread]') && !!document.querySelector('textarea[aria-label="Message"]')`,'Restore returns to the same writable thread')
        await selectView('Editor View','editor')
        await until(`document.querySelector('[aria-label="Open chats"] [data-tab-id="${savedLocal.id}"]')?.getAttribute('aria-pressed')==='true'`,'Saved thread opens as Editor tab')
        await click('New chat')
        const blank=await js(`document.querySelector('[aria-label="Open chats"] [aria-pressed=true][data-tab-id]').dataset.tabId`)
        await js(`document.querySelector('[data-tab-id="${savedLocal.id}"]').click()`)
        await until(`(async()=>{const state=(await window.tidecodeProjects.readWorkspaceState()).value;return state?.activeChatId===${JSON.stringify(savedLocal.id)} && state.editorChatTabs?.some(deck=>deck.tabs.some(tab=>tab.id===${JSON.stringify(blank)} && tab.draft) && deck.tabs.some(tab=>tab.id===${JSON.stringify(savedLocal.id)} && !tab.draft))})()`,'Mixed saved and blank tab deck persists')
        assert.ok((await js(`window.tidecodeChatHistory.update(${JSON.stringify(savedLocal.id)},{archived:true})`)).ok)
        await win.webContents.reload()
        await until(`!!document.querySelector('[data-archived-thread]') && !!document.querySelector('[data-tab-id="${blank}"]')`,'Editor restart restores archived tab and its blank neighbor')
        assert.ok(await js(`document.querySelector('[data-tab-id="${savedLocal.id}"]').getAttribute('aria-pressed')==='true'`),'Archived Editor tab remains selected')
        await clickText('[data-archived-thread] button','Restore thread')
        await until(`!document.querySelector('[data-archived-thread]') && !!document.querySelector('textarea[aria-label="Message"]')`,'Editor restoration keeps same selected thread')
        await type('Message','Verify compact turn spacing')
        await click('Send message')
        await until(`document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Custom provider reply.') && !!document.querySelector('button[aria-label="Send message"]') && document.querySelector('[aria-label="Conversation"]').querySelectorAll('article[aria-label="Assistant"]').length===2`,'Second Editor reply completed')
        await until(equalTurnSpacing,'Editor View uses the same compact boundary rule')
        assert.deepEqual(await bubbleGeometry(),chatBubbleGeometry,'Editor and Chat View single-line user bubbles and composers match')
        await until(`document.querySelector('[data-context-indicator]')?.dataset.contextMax==='65536'`,'Custom model limit restored after restart in Editor')
        const markdownVariants = [
          ['heading','h1 > span:first-child',false],
          ['list','ul > li:first-child',false],
          ['code','[data-code-block]',true],
          ['table','[data-variant] > div[data-variant]:has(> div > table[data-density])',true],
          ['quote','blockquote',true],
        ]
        for(const [kind,selector,surface] of markdownVariants){
          console.log('Verify Markdown boundary:',kind)
          const count=await js(`${scroll}.querySelectorAll('article[aria-label="Assistant"]').length`)
          await type('Message','Verify Markdown '+kind+' edge')
          await click('Send message')
          await until(`${scroll}.querySelectorAll('article[aria-label="Assistant"]').length===${count+1} && !!document.querySelector('button[aria-label="Send message"]')`,'Markdown '+kind+' response completed')
          await openWithoutScrolling(`(${latestActivity}).querySelector('button')`,'Expanded Markdown '+kind+' work disclosure')
          await until(`!!(${thoughtButton}) && (${atBottom} || (${hasJump}))`,'Expanded Markdown '+kind+' boundary')
          if(await js(hasJump)) await clickText('button','Jump to latest')
          await until(atBottom,'Bring the Markdown boundary into the screenshot viewport')
          await wait(100)
          const gaps=await measureActivityGaps('[data-response-body] '+selector,surface)
          assert.ok(gaps[0]<=Math.min(...gaps.slice(1)) && Math.abs(gaps[1]-gaps[2])<=4,'Unified internal painted spacing for '+kind+': '+JSON.stringify(gaps))
        }
        assert.deepEqual(errors,[])
        console.log('PASS: real automatic/manual custom provider setup, encrypted keys, independent same-ID models, row toggles, mapped reasoning, stream/history, and restart restoration')
        app.exit(0); return
      }
      assert.ok(await js(`!document.querySelector('${panel}').parentElement.querySelector('header h1')`))
      assert.equal(await js(`getComputedStyle(document.querySelector('${panel} button')).boxShadow`), 'none')
      await clickText(`${panel} button`, 'Continue with ChatGPT')
      await until(`document.querySelector('${panel}')?.innerText.includes('fixture@example.invalid')`, 'Real OAuth callback updates Providers')
      await clickText('dialog[open] button', 'Got it')
      await clickText(`${panel} button`, 'Add account')
      await until(`document.querySelector('${panel} [role=alert]')?.textContent.includes('authorization could not complete')`, 'Failed additional authorization reported')
      const afterFailure = await js('window.tidecodeAi.state().then(result => result.value)')
      assert.equal(afterFailure.profiles.length,1,'Incomplete registration is not a visible connection')
      assert.equal(afterFailure.models[0].id,'gpt-6.1-sol','Previous connected account and models preserved')
      await nav('Models')
      await until(`document.querySelector('${panel}')?.innerText.includes('GPT-6.1 Sol')`, 'Live account models populate Models page')
      assert.deepEqual(await compactAppearance('[aria-label="Search models"]'),sidebarField,'Models search exactly matches Chat sidebar search')
      assert.ok(await js(`!document.querySelector('${panel}').innerText.includes('Hidden')`))
      await js(`window.retainedModelCheckbox = document.querySelector('[aria-label="Show GPT-6.2 Astra in picker"]'); document.querySelector('[aria-label="Show GPT-6.1 Sol in picker"]').click()`)
      await until(`document.querySelector('[aria-label="Show GPT-6.1 Sol in picker"]').checked === false`, 'Model checkbox updates optimistically')
      assert.ok(await js(`window.retainedModelCheckbox === document.querySelector('[aria-label="Show GPT-6.2 Astra in picker"]') && !window.retainedModelCheckbox.disabled`), 'Untouched model row retains DOM and remains interactive')
      await js(`document.querySelector('[aria-label="Show GPT-6.1 Sol in picker"]').click()`)
      await until(`document.querySelector('[aria-label="Show GPT-6.1 Sol in picker"]').checked`, 'Rapid recheck updates in place')
      assert.ok(await js(`(() => {const panel=document.querySelector('${panel}'); return [...panel.querySelectorAll('h3')].filter(h=>h.textContent.startsWith('GPT-')).every(h=>h.nextElementSibling.textContent.includes('OpenAI (ChatGPT)')) && !panel.innerText.includes('Low, Medium, High') && !panel.querySelector('h2');})()`), 'Unified Models list shows provider metadata and omits reasoning efforts')
      const libraryGeometry = await js(`(() => {
        const catalog=document.querySelector('[aria-label="Model catalog"]');
        const rows=[...catalog.querySelectorAll('[data-model-row]')];
        return {height:rows.map(row=>row.getBoundingClientRect().height), icons:rows.every(row=>!!row.querySelector('svg')), labels:rows.map(row=>row.querySelector('label').textContent.trim()), header:catalog.firstElementChild.textContent};
      })()`)
      assert.ok(libraryGeometry.height.every(height=>Math.abs(height-48)<1) && libraryGeometry.icons && libraryGeometry.labels.every(label=>label==='') && libraryGeometry.header.includes('In picker'), 'Compact model catalog: '+JSON.stringify(libraryGeometry))
      await type('Search models','OpenAI')
      await until(`document.querySelector('${panel}').innerText.includes('GPT-6.1 Sol') && document.querySelector('${panel}').innerText.includes('GPT-6.2 Astra')`, 'Search matches provider name')
      await type('Search models','')
      assert.equal(await js(`getComputedStyle(document.querySelector('${panel}')).paddingTop`), '64px')
      assert.ok(await js(`Array.from(document.querySelectorAll('${panel} input[type=checkbox]')).every(input => getComputedStyle(input.nextElementSibling).boxShadow === 'none')`))
      const tokenFile = path.join(home,'.tidecode','ai','chatgpt.enc')
      assert.ok(existsSync(tokenFile)); assert.ok(!readFileSync(tokenFile).includes(Buffer.from('fixture-access-token')), 'Tokens protected at rest')
      const cached = JSON.parse((await require('electron').safeStorage.decryptStringAsync(readFileSync(tokenFile))).result)
      assert.equal(cached.profiles[0].cachedModels[0].id, 'gpt-6.1-sol', 'Verified model catalog persists per account for warm startup')
      assert.ok(await js(`!Array.from(document.querySelectorAll('${panel} button')).some(button=>button.textContent.trim()==='Refresh')`), 'Models toolbar stays uncluttered')
      const rendererState=await js(`window.tidecodeAi.state().then(JSON.stringify)`)
      assert.ok(!rendererState.includes('fixture-access-token') && !rendererState.includes('fixture-refresh-token'), 'No secrets exposed to renderer')
      await nav('Configurations')
      await click('Configure Git commit and pull request')
      await wait(220)
      const setupBounds = await js("document.querySelector('dialog[open]').getBoundingClientRect().toJSON()")
      await js("document.querySelector('dialog[open] button[aria-label=Model]').click()")
      await until("!!document.querySelector('dialog[open] [role=listbox][aria-label=Model]')", 'Git task model picker opens')
      await type('Search models','6.1')
      await clickText('[role=option]','GPT-6.1 Sol')
      assert.deepEqual(await js("document.querySelector('dialog[open]').getBoundingClientRect().toJSON()"),setupBounds,'Model selection does not resize the dialog')
      await js("document.querySelector('dialog[open] button[aria-label=\"Reasoning effort\"]').click()")
      await until("document.querySelector('dialog[open] [role=listbox][aria-label=\"Reasoning effort\"]')?.matches(':popover-open')", 'Task reasoning choices open')
      await clickText('dialog[open] [role=option]','Medium')
      await clickText('dialog[open] button','Save')
      await until("document.querySelector('[aria-label=\"Configure Git commit and pull request\"]').textContent.includes('ChatGPT · GPT-6.1 Sol · Medium')", 'Configuration card reflects independent model and effort')
      const config = await js("(async()=>(await window.tidecodeSettings.read()).value.gitTaskModel )()")
      assert.deepEqual(config,{profileId:afterFailure.profiles[0].id,modelId:'gpt-6.1-sol',effort:'medium'})
      await nav('Models'); await nav('Configurations')
      await until("document.querySelector('[aria-label=\"Configure Git commit and pull request\"]').textContent.includes('GPT-6.1 Sol')", 'Task choice survives navigating settings')
      if (process.env.TIDECODE_CONFIGURATION_SCREENSHOT) {
        await wait(220)
        writeFileSync(process.env.TIDECODE_CONFIGURATION_SCREENSHOT + '-page.png', (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG())
      }
      await click('Configure Git commit and pull request')
      assert.ok(await js("document.querySelector('dialog[open] [aria-label=Model]').textContent.includes('GPT-6.1 Sol')"))
      await wait(220)
      if (process.env.TIDECODE_CONFIGURATION_SCREENSHOT) {
        await wait(220)
        writeFileSync(process.env.TIDECODE_CONFIGURATION_SCREENSHOT + '-dialog.png', (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG())
      }
      assert.ok(await js("document.querySelector('dialog[open]').getBoundingClientRect().height > 0 && [...document.querySelectorAll('dialog[open] footer button')].map(b=>b.textContent.trim()).join(',')==='Save'"),'Only Save remains in the dialog footer')
      assert.deepEqual(await js("document.querySelector('dialog[open]').getBoundingClientRect().toJSON()"),setupBounds,'Configured and unconfigured dialog geometry matches')
      if (gitCommitSmoke) {
        await click('Close dialog')
        await nav('General')
        await until("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Editor View'&&b.getClientRects().length)",'General settings visible')
        await clickText('button','Editor View')
        await click('Back to app')
        const repo = makeProject('AiGitFixture','base\n')
        const git = (cwd,...args) => require('node:child_process').execFileSync('git',['-c','core.hooksPath=NUL','-c','commit.gpgsign=false','-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{cwd,encoding:'utf8',windowsHide:true}).trim()
        git(repo,'init','-b','main')
        git(repo,'add','src/main.ts');git(repo,'commit','-m','Base')
        const bare=path.join(temp,'ai-commit-remote.git')
        git(temp,'init','--bare','-b','main',bare)
        git(repo,'remote','add','origin',bare)
        git(repo,'push','--set-upstream','origin','main')
        const file=path.join(repo,'src/main.ts')
        const stage = text => {writeFileSync(file,text+'\n');git(repo,'add','src/main.ts')}
        stage('manual staged')
        await click('Projects');await pick(repo)
        await until(hasExplorerText('src'),'Git fixture project opens')
        await click('Source Control')
        const source='section[aria-label="Source Control"]'
        const waitCommit=()=>until("Array.from(document.querySelectorAll('"+source+" button')).some(b=>b.textContent.trim()==='Commit'&&!b.disabled)",'Commit enabled')
        // Manual commit uses the normal Git path without any model call.
        await until("!!document.querySelector('"+source+" [aria-label=\\\"Commit message\\\"]')",'Commit field painted')
        await type('Commit message','Manual checkpoint')
        await waitCommit()
        await clickText(source+' button','Commit')
        await verifyCommitResult('Commit successful','Manual checkpoint','main',()=>git(repo,'rev-parse','HEAD').slice(0,12),'Staged files')
        assert.equal(git(repo,'log','-1','--format=%s'),'Manual checkpoint')
        assert.equal(gitRequests.length,0)
        // Stage one version and keep distinct unstaged and untracked data.
        stage('STAGED_ONLY_FIXTURE')
        writeFileSync(file,'UNSTAGED_ONLY_FIXTURE\n')
        writeFileSync(path.join(repo,'secret.txt'),'UNTRACKED_ONLY_FIXTURE\n')
        await click('Refresh source control');await waitCommit()
        assert.ok(await js("document.querySelector('[aria-label=\\\"Commit message\\\"]').value===''"))
        await clickText(source+' button','Commit')
        await verifyCommitResult('Commit successful','feat: update staged fixture','main',()=>git(repo,'rev-parse','HEAD').slice(0,12))
        assert.equal(git(repo,'log','-1','--format=%s'),'feat: update staged fixture')
        assert.equal(git(repo,'show','HEAD:src/main.ts'),'STAGED_ONLY_FIXTURE')
        assert.equal(readFileSync(file,'utf8'),'UNSTAGED_ONLY_FIXTURE\n')
        assert.equal(gitRequests.length,1)
        const payload=JSON.stringify(gitRequests[0].body)
        assert.ok(payload.includes('STAGED_ONLY_FIXTURE')&&!payload.includes('UNSTAGED_ONLY_FIXTURE')&&!payload.includes('UNTRACKED_ONLY_FIXTURE')&&payload.includes('untrusted data'))
        assert.deepEqual((await js('window.tidecodeChatHistory.list()')).value,[],'Task inference does not create conversation history')
        // Failure, cancellation and a changed index all prevent a commit.
        stage('CANCEL_FIXTURE');await click('Refresh source control');await waitCommit()
        let head=git(repo,'rev-parse','HEAD')
        const buttonBounds=await js(`(() => {
          const group=document.querySelector('[data-generating="false"]'), a=group.getBoundingClientRect()
          return {width:a.width,left:a.left}
        })()`)
        gitTaskMode='hold'
        await clickText(source+' button','Commit')
        for(let i=0;i<100&&gitRequests.length<2;i++) await wait(40)
        assert.equal(gitRequests.length,2)
        await until(`!!document.querySelector('[data-generating="true"]')`,'AI generation state visible')
        const generatingSurface=await js(`(() => {
          const group=document.querySelector('[data-generating="true"]')
          const stop=group.querySelector('button'), advanced=group.parentElement.querySelector(':scope > button')
          const style=getComputedStyle(stop), box=group.getBoundingClientRect()
          const probe=document.createElement('span');probe.style.color='var(--ss-red)';probe.style.backgroundColor='var(--ss-primary)';group.append(probe)
          const red=getComputedStyle(probe).color, primary=getComputedStyle(probe).backgroundColor;probe.remove()
          return {enabled:!stop.disabled,label:stop.textContent,split:!!group.querySelector('[aria-haspopup="menu"]'),advancedDisabled:advanced.disabled,
            color:style.color,red,background:getComputedStyle(advanced).backgroundColor,primary,opacity:getComputedStyle(advanced).opacity,
            width:box.width,left:box.left,radius:style.borderTopLeftRadius,rightRadius:style.borderTopRightRadius}
        })()`)
        assert.ok(generatingSurface.enabled && generatingSurface.label==='Stop' && !generatingSurface.split && generatingSurface.advancedDisabled &&
          generatingSurface.color===generatingSurface.red && generatingSurface.background===generatingSurface.primary && generatingSurface.opacity==='1' &&
          Math.abs(generatingSurface.width-buttonBounds.width)<1 && Math.abs(generatingSurface.left-buttonBounds.left)<1 &&
          generatingSurface.radius===generatingSurface.rightRadius,'Stop surface: '+JSON.stringify({buttonBounds,generatingSurface}))
        await clickText(source+' button','Stop')
        await waitCommit()
        assert.ok(await js(`!document.querySelector('${source}').textContent.includes('cancelled')`),'Cancellation needs no routine notice')
        assert.equal(git(repo,'rev-parse','HEAD'),head)
        gitTaskMode='fail'
        await waitCommit();await clickText(source+' button','Commit')
        await until("document.querySelector('"+source+"').textContent.includes('request failed')",'Failed generation reported')
        assert.equal(git(repo,'rev-parse','HEAD'),head)
        gitTaskMode='hold'
        releaseGitTask=undefined
        await waitCommit();await clickText(source+' button','Commit')
        for(let i=0;i<100&&!releaseGitTask;i++) await wait(40)
        assert.ok(releaseGitTask)
        stage('CHANGED_DURING_GENERATION')
        releaseGitTask()
        await until("document.querySelector('"+source+"').textContent.includes('repository changed')",'Stale snapshot prevents commit')
        assert.equal(git(repo,'rev-parse','HEAD'),head)
        gitTaskMode='normal'
        // A custom provider may be configured for this task even when not shown in the composer.
        await click('Settings');await nav('Providers')
        await clickText('[aria-label="Settings content"] button','Add custom provider')
        await type('Provider name','Git fixture custom')
        await type('Base URL','http://127.0.0.1:5555/v1')
        await click('Model discovery');await clickText('[role=option]','Enter model IDs manually')
        await type('Model IDs','fixture/model')
        await clickText('dialog[open] button','Add provider')
        await until("!document.querySelector('dialog[open]') && document.querySelector('[aria-label=\\\"Settings content\\\"]').textContent.includes('Git fixture custom')",'Custom provider connected')
        const customId=(await js('window.tidecodeAi.state()')).value.customProviders[0].id
        await nav('Configurations')
        await click('Configure Git commit and pull request')
        await js("document.querySelector('dialog[open] button[aria-label=Model]').click()")
        await until("!!document.querySelector('dialog[open] [role=listbox][aria-label=Model]')",'Custom task picker opens')
        await type('Search models','Git fixture custom')
        await clickText('[role=option]','fixture/model')
        await clickText('dialog[open] button','Save')
        await until("(async()=>(await window.tidecodeSettings.read()).value.gitTaskModel.profileId==="+JSON.stringify(customId)+" )()",'Custom configuration saved')
        await click('Back to app')
        await click('Refresh source control');await waitCommit()
        await click('Commit actions')
        await until("document.querySelector('[role=menu][aria-label=\\\"Commit actions\\\"]')?.matches(':popover-open')",'Compact commit split menu opens')
        assert.ok(await js("(()=>{const menu=document.querySelector('[role=menu][aria-label=\\\"Commit actions\\\"]');return menu.getBoundingClientRect().width<190&&Array.from(menu.querySelectorAll('[role=menuitem]')).every(row=>row.getBoundingClientRect().height<=29)})()"),'Commit menu is compact')
        await click('Commit actions')
        await clickText(source+' button','Advanced')
        await wait(220)
        const geometry=await js("(()=>{const d=document.querySelector('dialog[open]');return {width:d.getBoundingClientRect().width,height:d.querySelector('button[type=submit]').getBoundingClientRect().height}})()")
        assert.ok(Math.abs(geometry.width-520)<1&&geometry.height<=34,'Advanced is wider with compact submit: '+JSON.stringify(geometry))
        await js("(()=>{const field=document.querySelector('dialog[open] input[placeholder=\\\"Optional branch name\\\"]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,'task-branch');field.dispatchEvent(new Event('input',{bubbles:true}))})()")
        // The radio buttons use labels rather than value attributes.
        await clickText('dialog[open] label','Commit and push')
        await clickText('dialog[open] button','Commit and push')
        await verifyCommitResult('Commit and push successful','origin/task-branch','task-branch','feat: update staged fixture',()=>git(repo,'rev-parse','HEAD').slice(0,12))
        assert.equal(git(repo,'branch','--show-current'),'task-branch')
        assert.equal(git(bare,'log','-1','--format=%s','refs/heads/task-branch'),'feat: update staged fixture')
        assert.equal(gitRequests.at(-1).provider,'custom')
        assert.ok(!JSON.stringify(gitRequests.at(-1).body).includes('UNTRACKED_ONLY_FIXTURE'))
        // A failed push must still report the real local commit without restoring the draft.
        const beforeFailedPush=git(repo,'rev-parse','HEAD')
        git(repo,'remote','set-url','origin',path.join(temp,'missing-remote.git'))
        stage('LOCAL_ONLY_AFTER_FAILED_PUSH')
        await click('Refresh source control');await waitCommit()
        await type('Commit message','Local saved fixture')
        await click('Commit actions')
        await clickText('[role=menuitem]','Commit and push')
        await verifyCommitResult('Commit saved locally','Failed','Local saved fixture','task-branch')
        assert.notEqual(git(repo,'rev-parse','HEAD'),beforeFailedPush)
        assert.equal(git(repo,'show','HEAD:src/main.ts'),'LOCAL_ONLY_AFTER_FAILED_PUSH')
        assert.equal(await js("document.querySelector('[aria-label=\\\"Commit message\\\"]').value"),'')
        git(repo,'remote','set-url','origin',bare)
        const count=gitRequests.length
        stage('x'.repeat(1200000))
        writeFileSync(path.join(repo,'zz-late.txt'),'important late change')
        git(repo,'add','--','zz-late.txt')
        await click('Refresh source control');await waitCommit()
        head=git(repo,'rev-parse','HEAD')
        const priorCommitActions=receivedCommitAction
        let releaseLargeCommit
        commitActionHold=new Promise(resolve=>{releaseLargeCommit=resolve})
        await clickText(source+' button','Commit')
        for(let i=0;i<120&&receivedCommitAction===priorCommitActions;i++)await wait(40)
        assert.equal(receivedCommitAction,priorCommitActions+1,JSON.stringify({requests:gitRequests.length-count,source:await js("document.querySelector('"+source+"')?.innerText"),task:gitRequests.at(-1)?.body?.messages?.at(-1)?.content?.slice(0,200)}))
        await until("Array.from(document.querySelectorAll('"+source+" button')).some(b=>b.textContent.trim()==='Stop'&&b.disabled) && !!document.querySelector('button[aria-label=\x22Unstage src/main.ts\x22]')",'Keep disabled Stop and staged rows during Git publication')
        let releaseLargeSnapshot
        sidebarSnapshotHold=new Promise(resolve=>{releaseLargeSnapshot=resolve})
        releaseLargeCommit();commitActionHold=undefined
        for(let i=0;i<120&&git(repo,'rev-parse','HEAD')===head;i++)await wait(40)
        assert.notEqual(git(repo,'rev-parse','HEAD'),head,'Git commit completed before held refresh')
        assert.ok(await js("Array.from(document.querySelectorAll('"+source+" button')).some(b=>b.textContent.trim()==='Stop'&&b.disabled)"),'Stop remains visible while refreshing committed state')
        assert.ok(await js("(()=>{const b=Array.from(document.querySelectorAll('"+source+" button')).find(b=>b.textContent.trim()==='Stop');const probe=document.createElement('span');probe.style.background='var(--ss-red-bg)';probe.style.color='var(--ss-red)';b.parentNode.append(probe);const same=getComputedStyle(b).backgroundColor===getComputedStyle(probe).backgroundColor&&getComputedStyle(b).color===getComputedStyle(probe).color;probe.remove();return same})()"),'Disabled Stop retains destructive surface and text')

        releaseLargeSnapshot();sidebarSnapshotHold=undefined
        await verifyCommitResult('Commit successful','feat: update staged fixture','task-branch',()=>git(repo,'rev-parse','HEAD').slice(0,12))
        assert.equal(gitRequests.length,count+1,'Large staging uses one request')
        const compact=JSON.stringify(gitRequests.at(-1).body)
        assert.match(compact,/All reviewed staged files: 2/)
        assert.match(compact,/important late change/)
        assert.ok(!compact.includes('x'.repeat(40000)))
        assert.notEqual(git(repo,'rev-parse','HEAD'),head)
        assert.equal(Number(git(repo,'cat-file','-s','HEAD:src/main.ts')),require('node:fs').statSync(path.join(repo,'src','main.ts')).size)
        assert.equal(git(repo,'show','HEAD:zz-late.txt'),'important late change')
        stage('CHAT_VIEW_STAGED_FIXTURE')
        await click('Settings');await nav('General');await clickText('button','Chat View');await click('Back to app')
        await click('Open side panel')
        const chatSource='[aria-label="Source Control panel"] section[aria-label="Source Control"]'
        await until("!!document.querySelector('"+chatSource+"')",'Chat View source panel opened')
        await click('Refresh source control')
        await until("Array.from(document.querySelectorAll('"+chatSource+" button')).some(b=>b.textContent.trim()==='Commit'&&!b.disabled)",'Chat View commit uses saved task configuration',120)
        await clickText(chatSource+' button','Commit')
        await verifyCommitResult('Commit successful','feat: update staged fixture','task-branch',()=>git(repo,'rev-parse','HEAD').slice(0,12))
        assert.equal(git(repo,'show','HEAD:src/main.ts'),'CHAT_VIEW_STAGED_FIXTURE')
        assert.equal(gitRequests.at(-1).provider,'custom')
        await click('Settings');await nav('General');await clickText('button','Editor View');await click('Back to app')
        await until("!!document.querySelector('section[aria-label=\\\"Source Control\\\"] button[aria-label=\\\"Refresh source control\\\"]')",'Editor Source Control restored')
        // Both groups need enough rows to scroll into their own sticky header region.
        for(let i=0;i<35;i++) {
          const staged='staged-'+i+'.txt', unstaged='unstaged-'+i+'.txt'
          writeFileSync(path.join(repo,staged),'staged fixture')
          writeFileSync(path.join(repo,unstaged),'unstaged fixture')
          git(repo,'add','--',staged)
        }
        await click('Refresh source control')
        await until("document.querySelector('"+source+"').textContent.includes('staged-34.txt') && document.querySelector('"+source+"').textContent.includes('unstaged-34.txt')",'Both changed-file groups loaded')
        const sticky=await js("(()=>{const list=document.querySelector('section[aria-label=\\\"Source Control\\\"] [aria-label=\\\"Working changes\\\"] [data-workspace-edge-fade]'); const headers=[...list.querySelectorAll('button[aria-controls]')].map(b=>b.parentElement);return {count:headers.length,scrollHeight:list.scrollHeight,clientHeight:list.clientHeight,positions:headers.map(h=>getComputedStyle(h).position)}})()")
        assert.ok(sticky.count===2&&sticky.scrollHeight>sticky.clientHeight&&sticky.positions.every(p=>p==='sticky'),JSON.stringify(sticky))
        const stickyHeaders="(()=>{const list=document.querySelector('section[aria-label=\\\"Source Control\\\"] [aria-label=\\\"Working changes\\\"] [data-workspace-edge-fade]'); const headers=[...list.querySelectorAll('[data-git-file-header]')], starts=[...list.querySelectorAll('[data-git-section-start]')];return {list,headers,starts}})()"
        await js("("+stickyHeaders+").list.scrollTop=100")
        await until("(()=>{const {list,headers}="+stickyHeaders+";return Math.abs(headers[0].getBoundingClientRect().top-list.getBoundingClientRect().top)<1})()",'Staged Changes sticks during its region')
        await js("(()=>{const {list,starts}="+stickyHeaders+";list.scrollTop+=starts[1].getBoundingClientRect().top-list.getBoundingClientRect().top-12})()")
        await until("(()=>{const {list,headers}="+stickyHeaders+";return list.dataset.stickySection==='staged'&&Math.abs(headers[0].getBoundingClientRect().top-list.getBoundingClientRect().top)<1})()",'Staged header remains fixed just before the boundary')
        await js("(()=>{const {list,starts}="+stickyHeaders+";list.scrollTop+=starts[1].getBoundingClientRect().top-list.getBoundingClientRect().top+5})()")
        await until("(()=>{const {list,headers}="+stickyHeaders+";const top=list.getBoundingClientRect().top;return list.dataset.stickySection==='unstaged'&&Math.abs(headers[1].getBoundingClientRect().top-top)<1&&getComputedStyle(headers[1]).zIndex==='2'&&getComputedStyle(headers[1]).borderTopWidth==='0px'})()",'Changes replaces instantly at the section boundary, without a top border')
        assert.deepEqual(errors,[])
        console.log('PASS: manual and generated Git commits; staged-only payload; cancellation, provider failure, stale index, custom Advanced push, context budget, sticky section headers')
        app.exit(0);return
      }
      await click('Clear model')
      assert.deepEqual(await js("(async()=>(await window.tidecodeSettings.read()).value.gitTaskModel )()"),config,'Clear stays a draft until Save')
      assert.deepEqual(await js("document.querySelector('dialog[open]').getBoundingClientRect().toJSON()"),setupBounds,'Clearing model keeps dialog geometry')
      await clickText('dialog[open] button','Save')
      await until("(async()=>(await window.tidecodeSettings.read()).value.gitTaskModel === null )()",'Clear action saves an unconfigured model without Reset')
      if (process.argv.includes('--configuration-preview-only')) {
        assert.deepEqual(errors, [])
        console.log('PASS: Configuration preview with real model catalog, independent saved settings, dialog and no AI generation')
        app.exit(0); return
      }
      await click('Back to app')
      await click('Model'); await clickText('[role=option]','GPT-6.2 Astra')
      await click('Reasoning effort'); await clickText('[role=option]','Extra High')
      await click('Approval mode'); await clickText('[role=option]','Approve for me')
      const savedComposer = `(() => {
        const label = name => [...document.querySelectorAll('[role=combobox][aria-label="'+name+'"]')].find(button=>button.getClientRects().length)?.textContent.trim();
        return label('Model')==='GPT-6.2 Astra' && label('Reasoning effort')==='Extra High' && label('Approval mode')==='Approve for me';
      })()`
      await until(savedComposer,'Non-default composer choices selected')
      await until(`(async () => {const saved=(await window.tidecodeSettings.read()).value;return saved.chatModelSelection.model==='gpt-6.2-astra'&&saved.chatModelSelection.effort==='xhigh'&&saved.chatApprovalMode==='Approve for me'})()`,'Composer preferences persisted')
      let releaseModels
      modelRefreshHold = new Promise(resolve => { releaseModels=resolve })
      try {
        const loading = new Promise(resolve => win.webContents.once('did-finish-load',resolve))
        win.webContents.reload(); await loading
        // The background model refresh is intentionally blocked; the cached
        // model, effort and approval must already be correct on first render.
        await until("!!document.querySelector('[aria-label=Message]')",'Composer mounts without model refresh')
        assert.ok(await js(savedComposer),'Cached model, reasoning and approval restore without waiting for refresh')
      } finally { modelRefreshHold=undefined; releaseModels() }
      assert.ok(await js(`!!document.querySelector('[data-context-indicator]') && !document.body.innerText.includes('Using ChatGPT plan') && !document.body.innerText.includes('Manage usage')`), 'Context ring without plan notice')
      const contextRect = await js(`document.querySelector('[data-context-indicator]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', contextRect.x + contextRect.width / 2, contextRect.y + contextRect.height / 2)
      await until(`[...document.querySelectorAll('[role=tooltip]')].some(el => el.matches(':popover-open') && el.textContent.includes('/ 272k tokens') && !el.textContent.includes('TideCode default'))`, 'Empty context shows concise used over total tokens')
      await until(`[...document.querySelectorAll('[role=tooltip]')].some(el => el.matches(':popover-open') && el.querySelector('[data-conversation-tokens]')?.textContent === '0' && Number(el.querySelector('[data-system-tokens]')?.textContent.replaceAll(',','')) > 0 && Number(el.querySelector('[data-preflight-tokens]')?.textContent.replaceAll(',','')) > 0)`, 'Empty hover breakdown contains conversation, system and preflight')
      await mouse('mouseMoved',1,1)
      await type('Message','Hello from TideCode ' + 'test width '.repeat(70))
      assert.ok(await js(`(() => { const button = document.querySelector('button[aria-label="Send message"]'); const icon = button.querySelector('svg'); return button.getBoundingClientRect().width === 32 && button.getBoundingClientRect().height === 32 && icon.getBoundingClientRect().width === 16 && getComputedStyle(icon).strokeWidth === '2px' })()`), 'V1 Send button geometry')
      await js("window.admittedContextEstimate=0; window.tidecodeAi.onRunEvent(event=>{if(event.type==='context')window.admittedContextEstimate=event.estimate.usedTokens});true")
      await click('Send message')
      await until(`(() => { const stop = document.querySelector('button[aria-label="Stop response"]'); const icon = stop?.querySelector('svg'); return stop?.getBoundingClientRect().width === 32 && stop?.getBoundingClientRect().height === 32 && icon?.getBoundingClientRect().width === 14 && getComputedStyle(icon).fill === getComputedStyle(icon).color })()`, 'V1 filled Stop button geometry')
      await until(`(() => { const splash = document.querySelector('[aria-label="Assistant is working"]'); return splash?.textContent === 'Working on it' && getComputedStyle(splash).animationName.includes('wave-shine') })()`, 'Real stream uses original waiting shimmer')
      const splashBox = await js(`document.querySelector('[aria-label="Assistant is working"]').getBoundingClientRect().toJSON()`)
      await until(`Number(document.querySelector('[data-context-indicator]')?.dataset.contextUsed) > 100 && !!document.querySelector('button[aria-label="Stop response"]') && !document.querySelector('[data-response-body]')`, 'Local tokenizer counts the sent prompt before the response arrives')
      await until(`window.admittedContextEstimate>0 && Number(document.querySelector('[data-context-indicator]').dataset.contextUsed)===window.admittedContextEstimate`, 'Provider input estimate reconciles the immediate local count')
      const promptTokens = await js(`Number(document.querySelector('[data-context-indicator]').dataset.contextUsed)`)
      await wait(800)
      assert.ok(await js(`!!document.querySelector('[aria-label="Assistant is working"]') && !document.querySelector('[aria-label="Agent activity"] button[data-running=true]')`),'Reasoning without summary text retains the same splash')
      await until(`(() => { const button = document.querySelector('[aria-label="Agent activity"] button[data-running=true]'); return button?.textContent.trim() === 'Thinking' && document.querySelector('[aria-label="Agent activity"] strong')?.textContent === 'Reviewing the request' && document.querySelector('[aria-label="Agent activity"] code')?.textContent === 'context' })()`, 'Real streamed reasoning uses original Thinking disclosure')
      const thinkBox = await js(`document.querySelector('[aria-label="Agent activity"] button[data-running=true]').getBoundingClientRect().toJSON()`)
      assert.ok(Math.abs(splashBox.x-thinkBox.x)<1 && Math.abs(splashBox.y-thinkBox.y)<1 && Math.abs(splashBox.height-thinkBox.height)<1, 'Same waiting/Thinking alignment')
      assert.equal(await js(`getComputedStyle(document.querySelector('[aria-label="Agent activity"] [data-worked-steps]')).paddingInlineStart`), '0px', 'Streaming activity starts flush')
      await until(`(() => { const message = document.querySelector('[aria-label="Assistant"]'); return message?.textContent.includes('Hello from ChatGPT') && !message.textContent.includes('END OF RESPONSE') })()`, 'A single large provider delta renders incrementally')
      assert.ok(await js(`(() => { const assistant = document.querySelector('[aria-label="Assistant"]'); const thought = assistant.querySelector('[data-worked-steps] button'); const response = assistant.querySelector('[data-response-body]'); return Math.abs(thought.getBoundingClientRect().left - response.getBoundingClientRect().left) < 1 })()`), 'Streaming Thought and text share a flat left edge')
      await until(`Number(document.querySelector('[data-context-indicator]')?.dataset.contextUsed)  > ${promptTokens} && !!document.querySelector('button[aria-label="Stop response"]')`, 'The context estimate grows live as output streams')
      await until(`document.querySelector('[aria-label="Assistant"]')?.textContent.includes('END OF RESPONSE')`, 'Actual AI SDK streams the entire reply into Chat')
      await until(`!!document.querySelector('button[aria-label="Send message"]')`, 'Successful terminal event releases running state')
      if (providerComposerSmoke) {
        await selectView('Editor View','editor')
        await until(`!!document.querySelector('[aria-label="Open chats"] [data-active=true]') && !!document.querySelector('[aria-label="Conversation"] [aria-label="Assistant"]')`, 'Editor shares the selected saved chat')
        await type('Message','Verify saved composer choices in Editor')
        await click('Send message')
        await until(`!!document.querySelector('button[aria-label="Stop response"]')`, 'Editor sends using saved selection')
        await until(`!!document.querySelector('button[aria-label="Send message"]') && [...document.querySelectorAll('[aria-label="Conversation"] [aria-label="Assistant"]')].length===2 && [...document.querySelectorAll('[aria-label="Conversation"] [aria-label="Assistant"]')].at(-1).textContent.includes('END OF RESPONSE')`, 'Restored non-default model and reasoning actually complete inference in Editor')
        assert.deepEqual(errors,[])
        console.log('PASS: multi-provider card UI, restored composer preferences before network refresh, and actual selected model/effort in both views')
        app.exit(0); return
      }
      await until(`document.querySelectorAll('button[aria-label="Copy response"]').length === 1`, 'One copy action follows the final reply')
      assert.ok(await js(`(() => {const button=document.querySelector('button[aria-label="Copy response"]'), row=button.closest('[class*="responseActions"]'), article=button.closest('article'), a=article.getBoundingClientRect(), r=row.getBoundingClientRect();return Math.abs(article.querySelector('[data-response-body]').getBoundingClientRect().right-[...row.querySelectorAll('button svg')].at(-1).getBoundingClientRect().right)<5 && Math.abs(a.bottom-r.bottom)<1 && getComputedStyle(row).position === 'static' })()`), 'V1 action row is positioned at the right edge with matching bottom spacing')
      assert.ok(await js(`(() => { const b=document.querySelector('button[aria-label="Copy response"]'), t=b.closest('[class*="responseActions"]').querySelector('time'); return !!t && Number.isFinite(Date.parse(t.dateTime)) && t.getBoundingClientRect().right < b.getBoundingClientRect().left })()`), 'Local completion time precedes the Copy action')
      await mouse('mouseMoved', 1, 1)
      assert.equal(await js(`getComputedStyle(document.querySelector('button[aria-label="Copy response"]').closest('[class*="responseActions"]')).opacity`), '0', 'Response copy is hidden until hover or focus')
      await js(`window.responseCopyFixture = null; Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{window.responseCopyFixture=text}}); document.querySelector('button[aria-label="Copy response"]').focus(); document.querySelector('button[aria-label="Copy response"]').click()`)
      await until(`!!document.querySelector('button[aria-label="Copied"]')`, 'Copy action shows confirmation')
      assert.equal(await js('window.responseCopyFixture'), 'Hello from ChatGPT. ' + 'This is a large streamed burst. '.repeat(20) + 'END OF RESPONSE', 'Copy preserves exact answer without reasoning')
      await js(`delete navigator.clipboard.writeText; document.activeElement.blur()`)
      assert.ok(await js(`(() => { const assistant = document.querySelector('[aria-label="Assistant"]'); const user = document.querySelector('[aria-label="You"]'); return assistant.getBoundingClientRect().width < user.getBoundingClientRect().width && getComputedStyle(assistant).fontSize === getComputedStyle(user).fontSize })()`), 'Assistant maximum width is smaller than a full-width user message')
      assert.ok(await js(`document.querySelector('[aria-label="Agent activity"] button').textContent.startsWith('Worked for ') && document.querySelector('[aria-label="Agent activity"] button').getAttribute('aria-expanded') === 'false'`), 'Reasoning collapses into completed Worked for')
      assert.ok(await js(`(() => { const assistant = document.querySelector('[aria-label="Assistant"]'); const worked = assistant.querySelector('[aria-label="Agent activity"] button'); const response = assistant.querySelector('[data-response-body]'); return Math.abs(response.getBoundingClientRect().left - worked.getBoundingClientRect().left) < 1 })()`), 'Final response stays aligned with Worked for')
      await js(`document.querySelector('[aria-label="Agent activity"] button').click()`)
      assert.ok(await js(`(() => { const assistant = document.querySelector('[aria-label="Assistant"]'); const thought = assistant.querySelector('[data-worked-steps] button'); const response = assistant.querySelector('[data-response-body]'); return Math.abs(thought.getBoundingClientRect().left - response.getBoundingClientRect().left - 6) < 1 })()`), 'Only expanded work history is indented')
      await js(`document.querySelector('[data-worked-steps] button').click()`)
      await until(`(() => { const strong = [...document.querySelectorAll('[aria-label="Agent activity"] strong')]; return strong.length>=2 && strong[0].textContent==='Reviewing the request' && strong[1].textContent==='Checking another idea' && strong[0].closest('p')!==strong[1].closest('p') })()`, 'Separate reasoning summary parts render as separate Markdown paragraphs')
      await js(`document.querySelector('[aria-label="Agent activity"] button').click()`)
      await until(`Number(document.querySelector('[data-context-indicator]')?.dataset.contextUsed) >= 100 && document.querySelector('[data-context-indicator]')?.dataset.contextMax === '272000'`, 'Current request estimate uses the selected model TideCode default context window')
      await mouse('mouseMoved', contextRect.x + contextRect.width / 2, contextRect.y + contextRect.height / 2)
      await until(`[...document.querySelectorAll('[role=tooltip]')].some(el => el.matches(':popover-open') && Number(el.querySelector('[data-conversation-tokens]')?.textContent.replaceAll(',','')) + Number(el.querySelector('[data-system-tokens]')?.textContent.replaceAll(',','')) + Number(el.querySelector('[data-preflight-tokens]')?.textContent.replaceAll(',','')) === Number(document.querySelector('[data-context-indicator]').dataset.contextUsed) && Number(el.querySelector('[data-system-tokens]')?.textContent.replaceAll(',','')) > 0)`, 'Completed hover breakdown reconciles the current input estimate and nonzero system')
      await mouse('mouseMoved',1,1)
      await type('Message','No summary requested')
      await click('Send message')
      await until(`document.querySelectorAll('[aria-label="Agent activity"] button[data-activity-kind]') && [...document.querySelectorAll('[aria-label="Assistant"]')].at(-1)?.textContent.includes('Hello from ChatGPT')`, 'Second real response with no summary')
      await until(`!!document.querySelector('button[aria-label="Send message"]')`, 'Second response completes')
      assert.equal(await js(`document.querySelectorAll('button[aria-label="Copy response"]').length`), 2, 'Each completed response has its own copy action')
      assert.ok(await js(`![...document.querySelectorAll('[aria-label="Assistant"]')].at(-1).querySelector('[aria-label="Agent activity"]')`), 'No empty completed reasoning or Worked for disclosure')
      await type('Message','Stop scroll test')
      await click('Send message')
      await until(`(() => { const area = document.querySelector('[aria-label="Conversation"]'); const message = [...document.querySelectorAll('[aria-label="Assistant"]')].at(-1); return area.scrollHeight > area.clientHeight && area.scrollTop > 5 && message?.textContent.includes('This is a large streamed burst') && !message?.textContent.includes('END OF RESPONSE') })()`, 'Live response is following overflow')
      const scrollRect = await js(`document.querySelector('[aria-label="Conversation"]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved',scrollRect.x + scrollRect.width - 2,scrollRect.y + 20)
      await until(`(() => { const area = document.querySelector('[aria-label="Conversation"]'); return Math.abs(area.scrollHeight - area.clientHeight - area.scrollTop) <= 2 && area.dataset.chatFollowing==='true' })()`, 'V1-style anchor keeps live scrollbar at the bottom')
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseWheel',x:Math.round(scrollRect.x+scrollRect.width/2),y:Math.round(scrollRect.y+100),deltaX:0,deltaY:-8})
      await until(`document.querySelector('[aria-label="Conversation"]').dataset.chatFollowing === 'false'`, 'A small upward gesture detaches live follow even near bottom')
      const readerTop = await js(`document.querySelector('[aria-label="Conversation"]').scrollTop`)
      await new Promise(resolve => setTimeout(resolve, 250))
      assert.ok(await js(`document.querySelector('[aria-label="Conversation"]').scrollTop <= ${readerTop} + 1 && document.querySelector('[aria-label="Conversation"]').dataset.chatFollowing === 'false'`), 'Later streamed chunks do not pull the reader down')
      await js(`window.stopScrollTop = document.querySelector('[aria-label="Conversation"]').scrollTop; document.querySelector('button[aria-label="Stop response"]').click()`)
      await until(`!!document.querySelector('button[aria-label="Send message"]')`, 'Stop completes while stream is in flight')
      await new Promise(resolve => setTimeout(resolve, 350))
      assert.ok(await js(`document.querySelector('[aria-label="Conversation"]').scrollTop <= window.stopScrollTop + 1`), 'Stop cancels follow without scrolling further down')
      const persisted = await js(`window.tidecodeChatHistory.list()`)
      assert.equal(persisted.value.length,1,'One persistent chat thread')
      const savedThread = persisted.value[0]
      const savedMessages = await js(`window.tidecodeChatHistory.read(${JSON.stringify(savedThread.id)})`)
      assert.equal(savedMessages.value.length,6); assert.equal(savedMessages.value.at(-1).live.status,'cancelled')
      await until(`(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.activeChatId === ${JSON.stringify(savedThread.id)})()`, 'Last selected chat saved')
      // Hold startup metadata so the loading layout can be measured before
      // the saved messages mount. Observe the first history DOM commit.
      const openSavedHistory = async (label, ready) => {
        let release
        historyListHold = new Promise(resolve => { release = resolve })
        const loaded = new Promise(resolve => win.webContents.once('did-finish-load',resolve))
        win.webContents.reload()
        await loaded
        const footerAtBottom = `(() => {
          const main = document.querySelector('[aria-label="AI conversation"] main');
          const footer = main?.querySelector(':scope > footer');
          return footer && main.clientHeight > 0 &&
            Math.abs(main.getBoundingClientRect().bottom-footer.getBoundingClientRect().bottom)<=1;
        })()`
        try {
          await until('!!document.querySelector(\'textarea[aria-label="Message"]\')', label+' composer mounts before history')
          assert.ok(await js(footerAtBottom), label+' main composer remains at the bottom during history loading')
          await js(`(() => {
            window.historyFrames=[];
            const record=()=>{
              const users=[...document.querySelectorAll('[aria-label="Conversation"] [aria-label="You"]')];
              if(users.length) window.historyFrames.push(users.map(user=>({
                bubble: !!user.querySelector('[data-message-body]'),
                editor: !!user.querySelector('textarea,form')
              })));
            };
            window.historyObserver=new MutationObserver(record);
            window.historyObserver.observe(document.body,{childList:true,subtree:true});
          })()`)
        } finally { historyListHold=undefined; release() }
        await until(ready, label+' selected history restores automatically')
        await until('window.historyFrames?.length > 0', label+' first committed history layout captured')
        const frames = await js('window.historyObserver.disconnect();window.historyFrames')
        assert.ok(frames.every(frame=>frame.every(user=>user.bubble&&!user.editor)), label+' history never mounts an inline edit form')
        assert.ok(await js(footerAtBottom), label+' main composer remains at the bottom after history loads')
      }
      await openSavedHistory('Chat View',`document.querySelectorAll('[aria-label="Assistant"]').length === 3 && document.querySelector('[aria-label="Conversation"]').textContent.includes('END OF RESPONSE')`)
      await js(`document.querySelector('button[aria-label="Branch in new chat"]').click()`)
      await until(`document.querySelectorAll('[aria-label="Assistant"]').length === 1 && document.querySelector('[aria-label="Conversation"]').textContent.includes('END OF RESPONSE')`, 'Branch opens only the selected conversation prefix')
      const branchedThreads=await js('window.tidecodeChatHistory.list()')
      const branched=branchedThreads.value.find(thread=>thread.id!==savedThread.id)
      assert.ok(branched && branched.projectId===savedThread.projectId && branched.providerProfileId===savedThread.providerProfileId)
      const branchMessages=await js(`window.tidecodeChatHistory.read(${JSON.stringify(branched.id)})`)
      assert.equal(branchMessages.value.length,2); assert.equal(branchMessages.value[1].text,savedMessages.value[1].text)
      assert.notEqual(branchMessages.value[1].live.id,savedMessages.value[1].live.id)
      assert.deepEqual((await js(`window.tidecodeChatHistory.read(${JSON.stringify(savedThread.id)})`)).value,savedMessages.value,'Branch leaves original untouched')
      await js(`Array.from(document.querySelectorAll('[data-sidebar-item]')).find(el => el.textContent.startsWith('Hello from TideCode')).click()`)
      await until(`document.querySelectorAll('[aria-label="Assistant"]').length === 3`, 'Original history remains selectable')
      await js(`window.tidecodeChatHistory.update(${JSON.stringify(branched.id)},{archived:true}).then(()=>window.tidecodeChatHistory.deleteArchived(${JSON.stringify(branched.id)}))`)
      await win.webContents.reload()
      await until(`document.querySelector('[aria-label="Conversation history"]')?.textContent.includes('Hello from TideCode') && !document.querySelector('[aria-label="Conversation history"]').textContent.includes('Branch ·')`, 'Reload fixture history after direct branch cleanup')
      await js(`Array.from(document.querySelectorAll('button')).find(el => el.getAttribute('aria-label')?.startsWith('Archive thread Hello from TideCode')).click()`)
      await until(`!document.querySelector('[aria-label="Conversation history"]').textContent.includes('Hello from TideCode')`, 'Archived thread removed from recent history')
      await click('Filter threads'); await clickText('[role="menu"] [role="menuitem"]', 'Archived')
      await until(`document.querySelector('[aria-label="Conversation history"]').textContent.includes('Hello from TideCode')`, 'Archived thread available in archive')
      await js(`Array.from(document.querySelectorAll('button')).find(el => el.getAttribute('aria-label')?.startsWith('Delete thread Hello from TideCode')).click()`)
      await until(`!!document.querySelector('[role="alertdialog"]')`, 'Permanent delete requests confirmation')
      await clickText('[role="alertdialog"] button','Cancel')
      await until(`!document.querySelector('[role="alertdialog"]')`, 'Cancel keeps archived thread')
      await js(`Array.from(document.querySelectorAll('button')).find(el => el.getAttribute('aria-label')?.startsWith('Delete thread Hello from TideCode')).click()`)
      await clickText('[role="alertdialog"] button','Delete permanently')
      await until(`!document.querySelector('[aria-label="Conversation history"]').textContent.includes('Hello from TideCode')`, 'Permanent deletion removes archived thread')
      assert.deepEqual((await js(`window.tidecodeChatHistory.list()`)).value,[])
      await selectView('Editor View','editor'); await click('Projects'); await pick(alpha)
      await until(`document.querySelector('[aria-label="Conversation"]')?.textContent.includes('Start a conversation in Alpha') && !document.querySelector('dialog[open]')`, 'Project chat is fully activated before typing')
      await js("document.querySelector('textarea[aria-label=Message]').focus()")
      await type('Message','Hello from TideCode editor history @src/main')
      await until("!!document.querySelector('[role=option][aria-label=\"File: src/main.ts\"]')", 'Find fixture file by path')
      await js("document.querySelector('[role=option][aria-label=\"File: src/main.ts\"]').click()")
      await win.webContents.insertText('@sr')
      await until("!!document.querySelector('[role=option][aria-label=\"Folder: src\"]')", 'Find fixture directory by path')
      await js("document.querySelector('[role=option][aria-label=\"Folder: src\"]').click()")
      await click('Send message')
      await until(`!!document.querySelector('button[aria-label="Stop response"]')`, 'Editor sends persisted chat')
      await until(`!!document.querySelector('button[aria-label="Send message"]') && document.querySelector('[aria-label="Conversation"]').textContent.includes('END OF RESPONSE')`, 'Editor chat completes')
      const editorOriginal=(await js('window.tidecodeChatHistory.list()')).value[0]
      await until(`(async()=> (await window.tidecodeProjects.readWorkspaceState()).value?.activeChatId === ${JSON.stringify(editorOriginal.id)})()`, 'Last Editor chat saved')
      await openSavedHistory('Editor',`document.querySelector('[aria-label="Open chats"] [data-active=true] button[data-tab-id="${editorOriginal.id}"]') && document.querySelector('[aria-label="Conversation"]')?.textContent.includes('END OF RESPONSE')`)
      assert.equal(await js(`document.querySelectorAll('[aria-label="Open chats"] button[data-tab-id]').length`),1,'No additional blank chat on restored Editor launch')
      await js(`document.querySelector('[aria-label="Conversation"] button[aria-label="Branch in new chat"]').click()`)
      await until(`document.querySelector('[aria-label="Open chats"] [data-active=true]')?.textContent.includes('Branch ·') && document.querySelector('[aria-label="Conversation"]')?.textContent.includes('END OF RESPONSE')`, 'Editor branch opens a separate active tab')
      const editorBranched=(await js('window.tidecodeChatHistory.list()')).value.find(thread=>thread.id!==editorOriginal.id)
      assert.equal(editorBranched.projectId,editorOriginal.projectId)
      await click('Chat history')
      await js(`document.querySelector('[data-command-id="archive-thread-${editorBranched.id}"]').click()`)
      await clickText('[data-command-id]','Show archived threads')
      await js(`document.querySelector('[data-command-id="delete-thread-${editorBranched.id}"]').click()`)
      await clickText('[role="alertdialog"] button','Delete permanently')
      await until(`!document.querySelector('[data-command-id="delete-thread-${editorBranched.id}"]')`, 'Editor branch can be deleted independently')
      await closeDialog()
      await click('Chat history')
      await until(`!!document.querySelector('[data-command-id^="archive-thread-"]')`, 'Editor recent history has archive action')
      await until(`document.querySelector('[data-command-id^="thread-"]')?.getBoundingClientRect().height > 30`, 'Editor history row is visible')
      await js(`document.querySelector('[data-command-id^="archive-thread-"]').click()`)
      await until(`!document.querySelector('[data-command-id^="archive-thread-"]')`, 'Archive removes Editor history item')
      await clickText('[data-command-id]','Show archived threads')
      await until(`!!document.querySelector('[data-command-id^="delete-thread-"]') && !!document.querySelector('[data-command-id^="restore-thread-"]')`, 'Archived command row exposes restore and permanent delete')
      const actionGeometry = await js(`(() => {const row=document.querySelector('[data-command-id^="thread-"]'), restore=document.querySelector('[data-command-id^="restore-thread-"]'), del=document.querySelector('[data-command-id^="delete-thread-"]'); return {row:row.getBoundingClientRect().height, restore:restore.getBoundingClientRect().height, del:del.getBoundingClientRect().height, gap:del.getBoundingClientRect().left-restore.getBoundingClientRect().right}})()`)
      assert.ok(Math.abs(actionGeometry.row-36)<1 && Math.abs(actionGeometry.restore-36)<1 && Math.abs(actionGeometry.del-36)<1 && actionGeometry.gap>=-1, JSON.stringify(actionGeometry))
      await js(`document.querySelector('[data-command-id^="delete-thread-"]').click()`)
      await until(`!!document.querySelector('[role="alertdialog"]')`, 'Editor archive delete asks for confirmation')
      await clickText('[role="alertdialog"] button','Delete permanently')
      await until(`!document.querySelector('[data-command-id^="delete-thread-"]')`, 'Editor permanent delete updates archive list')
      assert.deepEqual((await js(`window.tidecodeChatHistory.list()`)).value,[])
      await closeDialog(); await selectView('Chat View','chat')
      await click('Settings'); await nav('Providers')
      await clickText(`${panel} button`, 'Disconnect')
      await until(`document.querySelector('${panel}')?.innerText.includes('Not connected')`, 'Disconnect clears provider state')
      await nav('Models'); await until(`document.querySelector('${panel}')?.innerText.includes('No connected providers')`, 'Disconnect clears live catalog')
      assert.deepEqual(errors, [])
      console.log('PASS: Synthetic official OAuth, encrypted credentials, model discovery, real AI SDK streaming and disconnect in Windows Electron')
      app.exit(0)
      return
    }
    if (process.argv.includes('--chat-activity-only')) {
      // Accelerate just the shared five-minute deadline, then advance the
      // renderer wall clock explicitly when the test requests expiration.
      await js(`(() => { const now=Date.now.bind(Date), later=window.setTimeout.bind(window); let offset=0; Date.now=()=>now()+offset; window.advanceRetentionClock=()=>{offset+=300100}; window.setTimeout=(callback,delay,...args)=>later(callback,delay>=290000&&delay<=300000?80:delay,...args) })()`)
      mkdirSync(path.join(alpha, 'examples/obsolete'), { recursive: true })
      writeFileSync(path.join(alpha, 'examples/obsolete/legacy.ts'), 'const fixture = true;')
      await click('Settings')
      await until("!!document.querySelector('[aria-label=\"Settings content\"]')", 'Settings opens')
      assert.ok(await js(`(() => {
        const back = [...document.querySelectorAll('[data-sidebar-item]')].find(item => item.textContent.trim() === 'Back to app')
        const general = [...document.querySelectorAll('[data-sidebar-item]')].find(item => item.textContent.startsWith('General'))
        return [back, general].every(el => el && getComputedStyle(el).fontSize === '14px') &&
          Math.abs(back.getBoundingClientRect().height - 36) < 1 && general.getBoundingClientRect().height <= 48
      })()`), 'Settings navigation uses the compact sidebar scale')
      const settingsGeometry = () => js(`(() => {
        const main = document.querySelector('[aria-label="Settings content"]')
        const section = main.querySelector('section')
        const h2 = section.querySelector('h2'), h3 = section.querySelector('h3'), desc = section.querySelector('p')
        const tab = [...main.querySelectorAll('button')].find(el => el.textContent.trim() === 'Light')
        const language = main.querySelector('button[aria-label="Language"]')
        return {
          fonts: [h2, h3, desc, tab].map(el => getComputedStyle(el).fontSize),
          tabHeight: tab.getBoundingClientRect().height, languageHeight: language.getBoundingClientRect().height,
          fit: main.scrollWidth <= main.clientWidth + 1
        }
      })()`)
      const settingsScale = await settingsGeometry()
      assert.deepEqual(settingsScale.fonts, ['17px', '14px', '13px', '14px'])
      assert.ok(settingsScale.tabHeight >= 26 && settingsScale.tabHeight <= 28 && settingsScale.languageHeight >= 32 && settingsScale.languageHeight <= 34 && settingsScale.fit, 'Settings controls use compact consistent geometry')
      const appearanceBefore = await js("(async()=>(await window.tidecodeSettings.read()).value.appearance || 'system' )()")
      for (const theme of ['Dark', 'Light']) {
        await clickText('[aria-label="Settings content"] button', theme)
        assert.equal(await js("(async()=>(await window.tidecodeSettings.read()).value.appearance )()"), theme.toLowerCase())
        assert.deepEqual(await settingsGeometry(), settingsScale, 'Settings scale is stable across themes')
      }
      await clickText('[aria-label="Settings content"] button', appearanceBefore[0].toUpperCase() + appearanceBefore.slice(1))
      win.setSize(900, 800)
      await until('innerWidth < 1000', 'Narrow Settings viewport')
      assert.ok((await settingsGeometry()).fit, 'Narrow Settings does not overflow horizontally')
      win.setSize(1280, 800)
      await until('innerWidth > 1000', 'Restore workspace viewport')
      await clickText('button', 'Back to app')
      assert.ok(await js(`(() => {
        const search = document.querySelector('[aria-label="Search threads and projects"]')
        const project = document.querySelector('button[aria-label^="Projects ("]')
        const settings = [...document.querySelectorAll('[data-sidebar-item]')].find(item => item.textContent.trim() === 'Settings')
        return [search, project, settings].every(el => el && getComputedStyle(el).fontSize === '14px' && Math.abs(el.getBoundingClientRect().height - 36) < 1)
      })()`), 'Chat sidebar search, project selector and Settings row match the compact scale')
      const chatHeaderGeometry = () => js(`(() => {
        const header = document.querySelector('[class*=chatWorkspaceHeader] header').getBoundingClientRect()
        const toggle = document.querySelector('button[aria-label="Collapse sidebar"],button[aria-label="Open sidebar"]')
        const newChat = document.querySelector('button[aria-label="New chat"]')
        const headerStyle = getComputedStyle(document.querySelector('[class*=chatWorkspaceHeader] header'))
        const contentCenter = (header.top + parseFloat(headerStyle.borderTopWidth) + header.bottom - parseFloat(headerStyle.borderBottomWidth)) / 2
        const center = el => { const r = el.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - contentCenter) }
        const node = document.querySelector('[class*=chatWorkspaceHeader] header')
        const prompt = document.querySelector('textarea[aria-label=Message]')
        const composer = getComputedStyle(prompt.closest('form'))
        return { height: header.height, centers: [center(toggle), center(newChat)], send: document.querySelector('button[aria-label="Send message"]').getBoundingClientRect().height,
          titleInset: getComputedStyle(node).paddingLeft, composer: [composer.paddingTop, composer.paddingLeft, composer.rowGap, getComputedStyle(prompt).fontSize, getComputedStyle(prompt).paddingTop] }
      })()`)
      const openHeader = await chatHeaderGeometry()
      assert.equal(await js(`getComputedStyle(document.querySelector('[class*=chatWorkspaceHeader] header')).borderBottomColor`), 'rgba(0, 0, 0, 0)', 'Chat header divider is invisible')
      assert.deepEqual(openHeader.composer, ['7px', '9px', '5px', '14px', '3px'], 'Standalone composer matches Editor padding and text scale')
      assert.equal(openHeader.titleInset, '24px', 'Expanded Chat header title has breathing room')
      assert.equal(await js(`getComputedStyle(document.querySelector('[class*=chatWorkspaceHeader] header')).paddingRight`), '8px', 'Chat header actions have a balanced right inset')
      assert.ok(await js(`(() => {
        const labels = ['Collapse sidebar', 'New chat', 'Terminal', 'Open side panel']
        const buttons = labels.map(label => document.querySelector('button[aria-label="' + label + '"]'))
        return buttons.every((button, index) => {
          const icon = button?.querySelector('svg')
          const rect = button?.getBoundingClientRect()
          const size = ['Terminal', 'Open side panel'].includes(labels[index]) ? 26 : 32
          return icon && rect.width === size && rect.height === size &&
            icon.getBoundingClientRect().width === 16 && icon.getBoundingClientRect().height === 16 &&
            getComputedStyle(button).borderRadius === '10px' && getComputedStyle(button, '::before').inset === (size === 26 ? '0px' : '2px')
        })
      })()`), 'Chat header icons match, with compact Editor-sized right controls')
      assert.ok(openHeader.height === 40 && openHeader.centers.every(delta => delta <= 0.5) && openHeader.send === 32, 'Chat header and send button have the compact scale: ' + JSON.stringify(openHeader))
      await click('Collapse sidebar')
      await until("!!document.querySelector('button[aria-label=\"Open sidebar\"]')", 'Sidebar closes')
      const closedHeader = await chatHeaderGeometry()
      assert.ok(closedHeader.height === 40 && closedHeader.centers.every(delta => delta <= 0.5), 'Both floating buttons remain vertically centered when sidebar is closed: ' + JSON.stringify(closedHeader))
      await click('Open sidebar')
      for (const panel of ['Source Control']) {
        await click('Open side panel')
        await until(`!!document.querySelector('[aria-label="${panel} panel"]')`, 'Chat side panel opens')
        assert.ok(await js(`(() => {
          const header = document.querySelector('[class*=chatWorkspaceHeader] header').getBoundingClientRect()
          const side = document.querySelector('[aria-label="${panel} panel"]').getBoundingClientRect()
          const layout = document.querySelector('[aria-label="${panel} panel"]').closest('[data-chat-side-open]').getBoundingClientRect()
          const controls = ['Open panels', 'Collapse side panel'].map(label => document.querySelector('button[aria-label="' + label + '"]').getBoundingClientRect())
          return Math.abs(header.top - side.top) < 1 && Math.abs(header.right - side.left) < 1 &&
            Math.abs(side.bottom - layout.bottom) < 1 && controls.every(box => box.left >= side.left && box.right <= side.right && box.top >= side.top && box.bottom <= side.top + 40)
        })()`), 'The side panel fills the workspace vertically and controls move into its tab header')
        assert.ok(await js(`!document.querySelector('[aria-label=\"Close ${panel} panel\"]')`), 'Chat side panels have no extra close button')
        if (panel === 'Source Control') {
          const divider = await dividerGeometry('Resize Chat side panel')
          await dragMouse(divider.x, divider.y, -48, 0)
        }
      }
      assert.ok(await js(`!document.querySelector('button[aria-label="Diff"]')`), 'No separate Diff action remains')
      await click('Collapse side panel')
      await until("!document.querySelector('[data-chat-workspace-panel]')", 'Collapse hides the shared workspace')
      await click('Open side panel')
      await click('Close Source Control tab')
      await until("!!document.querySelector('button[aria-label=\"Collapse sidebar\"]')", 'Sidebar reopens')
      const region = '[aria-label="Conversation"]'
      const latest = label => `[...document.querySelectorAll('${region} article[aria-label="Assistant"] ${label}')].at(-1)`
      const send = async text => { await type('Message', text); await click('Send message') }
      const lastAssistant = region + ' article[aria-label="Assistant"]:last-of-type'
      const checkNoToolSummary = async () => {
        assert.ok(await js('!document.querySelector(' + JSON.stringify(lastAssistant) + ')?.textContent.includes("Explored 3 project items")'), 'Tool rows have no redundant summary')
      }
      const worked = lastAssistant + ' [aria-label="Mock agent activity"] > div > button'
      const queryWorked = 'document.querySelector(' + JSON.stringify(worked) + ')'
      const openWorked = async () => {
        await until(queryWorked + '?.textContent.startsWith("Worked for ")', 'Completed activity collapses below Worked for')
        assert.equal(await js(queryWorked + '.getAttribute("aria-expanded")'), 'false')
        assert.equal(await js('!!(' + latest('[data-worked-steps]') + ') && document.querySelector(' +
          JSON.stringify(lastAssistant + ' [data-worked-steps]') + ') !== null'), false)
        await clickText(worked, await js(queryWorked + '.textContent.trim()'))
      }
      const initialLookup = '[data-approval-dock][data-expanded=true] [aria-label="Mock approval request"]'
      const reviewButton = `document.querySelector('button[aria-label="Approvals needed"]')`
      const ensureReviewOpen = async () => {
        if (!(await js(`!!document.querySelector('${initialLookup}')`))) await click('Approvals needed')
        await until(`!!document.querySelector('${initialLookup}')`, 'Pending approval remains available')
        await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Approval tray settles')
      }
      const openReview = async () => {
        await until(`!!document.querySelector('${initialLookup}')`, 'Approval automatically expands without hovering')
        await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Automatic opening settles')
        await js(`(${reviewButton}).focus()`)
        await js(`(${reviewButton}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`)
        await until(`(${reviewButton}).getAttribute('aria-expanded') === 'false'`, 'Escape collapses but does not decide approval')
        await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Collapse settles')
        assert.equal(await js(`(${reviewButton}).textContent.trim()`), 'Approvals needed', 'The collapsed request has no count badge')
        await js("document.querySelector('textarea[aria-label=Message]').focus()")
        const r = await js(`(${reviewButton}).getBoundingClientRect().toJSON()`)
        const collapsed = await js(`document.querySelector('[data-approval-dock]').getBoundingClientRect().toJSON()`)
        const rightPadding = await js(`(() => {
          const button = ${reviewButton}
          const label = button.querySelector('span:not([aria-hidden])')
          const box = button.getBoundingClientRect()
          return [button.firstElementChild.getBoundingClientRect().left - box.left, box.right - label.getBoundingClientRect().right]
        })()`)
        assert.ok(rightPadding.every(padding => padding >= 9) && Math.abs(rightPadding[0] - rightPadding[1]) < 1,
          `Collapsed approval label needs equal side padding (got ${rightPadding.join(', ')}px)`)
        // A live layout/scroll change can move the chip between focus and a
        // CDP mouse event; use its current bounds and wait for real hover.
        let hoverOK = false
        for (let attempt=0; attempt<4 && !hoverOK; attempt++) {
          const target = await js(`(${reviewButton}).getBoundingClientRect().toJSON()`)
          await mouse('mouseMoved', target.left+target.width/2, target.top-20)
          await mouse('mouseMoved', target.left+target.width/2, target.top+target.height/2)
          await wait(100)
          hoverOK = await js(`(() => { const button = ${reviewButton}; const probe = document.createElement("div"); probe.style.background = getComputedStyle(button).getPropertyValue("--ss-hover"); document.body.append(probe); const matches = button.matches(':hover') && getComputedStyle(button).backgroundColor === getComputedStyle(probe).backgroundColor && getComputedStyle(button).boxShadow === "none"; probe.remove(); return matches })()`)
        }
        assert.equal(await js(`(${reviewButton}).getAttribute('aria-expanded')`), 'false', 'Hover alone does not open collapsed approvals')
        assert.ok(hoverOK, "Collapsed approvals use the same flat hover fill as Jump to latest")
        const frames = await js(`new Promise(resolve => {
          const dock = document.querySelector('[data-approval-dock]')
          const details = dock.querySelector('[aria-label="Mock approval request"]')
          const frames = []
          const sample = () => {
            const box = dock.getBoundingClientRect()
            const detailBox = details.getBoundingClientRect()
            const action = [...details.querySelectorAll('button')].at(-2).getBoundingClientRect()
            frames.push([box.height, box.bottom, detailBox.width, detailBox.top, detailBox.left, action.top, action.left, getComputedStyle(details.parentElement).opacity])
            if (frames.length < 20) requestAnimationFrame(sample)
            else resolve(frames)
          }
          (${reviewButton}).click()
          sample()
        })`)
        assert.ok(frames.every(([height, bottom, detailWidth, detailTop, detailLeft, actionTop, actionLeft, opacity], i) =>
          Math.abs(bottom - collapsed.bottom) < 1 && Math.abs(detailWidth - frames[0][2]) < 1 &&
          Math.abs(detailTop - frames[0][3]) < 1 && Math.abs(detailLeft - frames[0][4]) < 1 &&
          Math.abs(actionTop - frames[0][5]) < 1 && Math.abs(actionLeft - frames[0][6]) < 1 && opacity === '1' &&
          (i === 0 || height >= frames[i - 1][0] - 1)),
        'The dock grows while the details and decision buttons remain stationary')
        assert.ok(new Set(frames.map(([height]) => Math.round(height))).size >= 3,
          'The approval tray grows through intermediate heights rather than jumping')
        await until(`(() => {
          const dock = document.querySelector('[data-approval-dock]').getBoundingClientRect()
          return !!document.querySelector('${initialLookup}') && Math.abs(dock.bottom - ${collapsed.bottom}) < 1 &&
            dock.top < ${collapsed.top} - 40 && dock.left < ${collapsed.left} - 20 && dock.right > ${collapsed.right} + 20
        })()`, 'The same approval surface grows left, right and up from its original bottom edge')
        await until(`(() => {
          const dock = document.querySelector('[data-approval-dock]').getBoundingClientRect()
          const composer = document.querySelector('textarea[aria-label=Message]').closest('form').getBoundingClientRect()
          const expectedWidth = Math.min(composer.width, 420)
          return Math.abs(dock.width - expectedWidth) < 1 && Math.abs((dock.left + dock.right) / 2 - (composer.left + composer.right) / 2) < 1
        })()`, 'Expanded approval tray is centered and capped at 420px in both views')
        return r
      }
      const approvalTrigger = 'button[aria-label="Approval mode"]'
      const contextBox = await js(`document.querySelector('[data-context-indicator]').getBoundingClientRect().toJSON()`)
      assert.ok(await js(`(() => { const context = document.querySelector('[data-context-indicator]'); const send = document.querySelector('button[aria-label="Send message"]'); const box = context.querySelector('svg').getBoundingClientRect(); return context.dataset.pressure === 'normal' && box.width === 18 && box.height === 18 && context.getBoundingClientRect().right < send.getBoundingClientRect().left })()`), 'Compact context ring sits beside Send')
      await mouse('mouseMoved', contextBox.x + contextBox.width / 2, contextBox.y + contextBox.height / 2)
      assert.equal(await js(`getComputedStyle(document.querySelector('[data-context-indicator]')).backgroundColor`), 'rgba(0, 0, 0, 0)', 'Context ring has no hover background')
      await until(`[...document.querySelectorAll('[role=tooltip]')].some(el => el.matches(':popover-open') && el.textContent.includes('Context estimate') && el.textContent.includes('24%') && el.textContent.includes('30.7k / 128k tokens'))`, 'Context tooltip shows only concise estimated usage')
      await mouse('mouseMoved', 1, 1)
      const manualWidth = await js(`(() => {
        const trigger = document.querySelector('${approvalTrigger}')
        const clip = trigger.closest('form').querySelector('.lucide-paperclip')
        const style = getComputedStyle(trigger)
        return clip?.getBoundingClientRect().right < trigger.getBoundingClientRect().left &&
          style.boxShadow === 'none' && style.borderTopWidth === '0px' ? trigger.getBoundingClientRect().width : 0
      })()`)
      assert.ok(manualWidth > 35 && manualWidth < 95, 'Manual is compact and flat with a paperclip to its left')
      assert.ok(await js(`(() => {
        const buttons = ['Approval mode', 'Model', 'Reasoning effort'].map(label => document.querySelector('button[aria-label="' + label + '"]'))
        return buttons.every(button => button && getComputedStyle(button).boxShadow === 'none' && getComputedStyle(button).borderTopWidth === '0px') &&
          buttons[0].getBoundingClientRect().left < buttons[1].getBoundingClientRect().left && buttons[1].getBoundingClientRect().left < buttons[2].getBoundingClientRect().left
      })()`), 'Model and reasoning selectors follow approval mode with the same flat styling')
      await click('Reasoning effort')
      assert.ok(await js(`(() => { const menu = document.querySelector('[role=listbox][aria-label="Reasoning effort"]'); return menu && menu.getBoundingClientRect().width <= 110 && menu.getBoundingClientRect().width >= 100 })()`), 'Reasoning effort uses a compact menu width')
      await clickText('[role=option]', 'High')
      assert.ok(await js(`document.querySelector('button[aria-label="Reasoning effort"]').textContent.includes('High')`))
      await click('Model')
      assert.ok(await js(`(() => { const list = document.querySelector('[role=listbox][aria-label="Model"]'); return list && getComputedStyle(list).minWidth !== '150px' && [...list.querySelectorAll('[role=option] > span:first-child')].every(label => label.scrollWidth <= label.clientWidth + 1) })()`), 'Model menu fits its actual options without clipping')
      const modelMenuWidth = await js(`document.querySelector('[role=listbox][aria-label="Model"]').getBoundingClientRect().width`)
      await clickText('[role=option]', 'Claude Haiku 4.5')
      assert.ok(await js(`!document.querySelector('button[aria-label="Reasoning effort"]')`), 'Non-reasoning model hides the selector')
      await click('Model')
      const secondModelMenuWidth = await js(`document.querySelector('[role=listbox][aria-label="Model"]').getBoundingClientRect().width`)
      assert.ok(Math.abs(secondModelMenuWidth - modelMenuWidth) < 1, 'Model menu reserves longest option independent of selection: ' + modelMenuWidth + ' vs ' + secondModelMenuWidth)
      await clickText('[role=option]', 'gpt-6.1-sol')
      assert.ok(await js(`document.querySelector('button[aria-label="Reasoning effort"]').textContent.includes('Medium')`), 'Reasoning model restores supported default')
      await click('Approval mode')
      const approvalMenuWidth = await js(`document.querySelector('[role=listbox][aria-label="Approval mode"]').getBoundingClientRect().width`)
      await clickText('[role=option]', 'Approve for me')
      await click('Approval mode')
      assert.ok(Math.abs(await js(`document.querySelector('[role=listbox][aria-label="Approval mode"]').getBoundingClientRect().width`) - approvalMenuWidth) < 1, 'Approval menu keeps longest-option width')
      await clickText('[role=option]', 'Manual')
      await send('Review the sample actions')
      assert.ok(await js(`(() => {
        const row = document.querySelector('[aria-label="Conversation history"] [data-sidebar-item]')
        return row && getComputedStyle(row).fontSize === '14px' && Math.abs(row.closest('[data-pinned]').getBoundingClientRect().height - 36) < 1
      })()`), 'Chat thread rows match the compact sidebar scale')
      await until(`document.querySelector('${region}')?.textContent.includes('Working on it')`, 'The mock starts directly with the waiting splash')
      const splashPosition = await js(`document.querySelector('${lastAssistant} [role=status]').getBoundingClientRect().toJSON()`)
      await until(`(() => { const label = document.querySelector('button[data-running=true] > span'); return label?.textContent === 'Thinking' && getComputedStyle(label).animationDuration === '2s' && getComputedStyle(label).backgroundClip === 'text' })()`, 'Thinking uses the V1 text shimmer')
      const thinkingPosition = await js(`document.querySelector('${lastAssistant} button[data-running=true]').getBoundingClientRect().toJSON()`)
      assert.ok(Math.abs(splashPosition.left - thinkingPosition.left) < 1 && Math.abs(splashPosition.top - thinkingPosition.top) < 1 && Math.abs(splashPosition.height - thinkingPosition.height) < 1, 'Working on it occupies the first activity row position')
      await until(`document.querySelector('${region}')?.textContent.includes('Exploring')`, 'The mock progresses from thinking to tool exploration')
      await until(`!!(${reviewButton}) && (${reviewButton}).getAttribute('aria-expanded') === 'false'`, 'The compact approval pill appears before expanding')
      assert.ok(await js(`(() => {
        const button = ${reviewButton}
        const label = button.querySelector('span:not([aria-hidden])').getBoundingClientRect()
        return button.textContent.trim() === 'Approvals needed' &&
          button.getBoundingClientRect().right - label.right >= 9
      })()`), 'The complete pill label fits before automatic expansion')
      const automaticFrames = await js(`new Promise(resolve => {
        const dock = document.querySelector('[data-approval-dock]')
        const frames = []
        const started = performance.now()
        const sample = () => {
          const r = dock.getBoundingClientRect()
          frames.push([r.width, r.bottom])
          if (performance.now() - started < 600) requestAnimationFrame(sample)
          else resolve(frames)
        }
        sample()
      })`)
      assert.ok(automaticFrames.every(([width, bottom], i) =>
        width >= automaticFrames[0][0] - 0.5 && Math.abs(bottom - automaticFrames[0][1]) < 1 &&
        (i === 0 || width >= automaticFrames[i - 1][0] - 0.5)), 'Auto-open grows from the full pill without shrinking or shifting')
      assert.ok(new Set(automaticFrames.map(([width]) => Math.round(width))).size >= 3, 'Auto-open uses intermediate widths')
      await wait(2050)
      assert.equal(await js(`document.querySelector('${lastAssistant} [data-awaiting-approval]')?.textContent.trim()`), 'Waiting for approval')
      assert.ok(await js(`(() => { const waiting = document.querySelector('[data-awaiting-approval]'); const style = getComputedStyle(waiting); return !waiting.children.length && style.animationDuration === '2s' && style.animationIterationCount === 'infinite' && style.backgroundClip === 'text' && style.backgroundSize === '300% 100%' })()`), 'Waiting for approval shimmers without a dot')
      assert.ok(await js(`!document.querySelector('${lastAssistant} [data-streaming]') && !document.querySelector('${lastAssistant} [data-variant=default]')`),
        'Pending approval prevents the next assistant reply even past the normal streaming duration')
      await until(`!!document.querySelector('${initialLookup}')`, 'Manual approval opens automatically while waiting')
      assert.equal(await js(`(${reviewButton}).textContent.trim()`), 'Approvals needed3')
      assert.ok(await js("!document.querySelector('[data-approval-dock]').contains(document.activeElement)"), 'Automatic opening does not steal keyboard focus')
      await checkNoToolSummary()
      await clickText(`${region} button`, 'Listed src/examples')
      assert.deepEqual(await js(`(() => {
        const contents = document.querySelector('${lastAssistant} [aria-label="Directory contents"]')
        return [...contents.children].map(row => [row.textContent.replace(/ \\(\\d+ lines\\)$/,''), row.childElementCount])
      })()`), [['actionCustomizations.tsx', 0], ['example.ts', 0]], 'Directory listing is plain text with one entry per row')
      await clickText(`${region} button`, 'Listed src/examples')
      await clickText(`${region} button`, 'Read actionCustomizations.tsx · Lines 81–84')
      assert.ok(await js(`(() => {
        const trigger = [...document.querySelectorAll('${region} button')].find(el => el.textContent.trim() === 'Read actionCustomizations.tsx · Lines 81–84')
        const body = document.getElementById(trigger.getAttribute('aria-controls'))
        return getComputedStyle(body).borderInlineStartWidth === '0px' &&
          getComputedStyle(body).paddingInlineStart === '0px' &&
          getComputedStyle(body).marginBlockStart === '6px' && getComputedStyle(trigger.parentElement.parentElement).rowGap === '6px' &&
          Math.abs(body.getBoundingClientRect().top - trigger.getBoundingClientRect().bottom - 6) < 1 &&
          Math.abs(body.getBoundingClientRect().left - trigger.getBoundingClientRect().left) < 1
      })()`), 'Expanded activity uses V1’s six-pixel gap without a guide')
      assert.equal(await js(`(() => { const button = [...document.querySelectorAll('${region} button')].find(el => el.textContent.trim() === 'Read actionCustomizations.tsx · Lines 81–84'); return document.getElementById(button.getAttribute('aria-controls')).textContent })()`), "  const [fullWidth, setFullWidth] = useState(true)\n  const [disabled, setDisabled] = useState(false)\n\n  const actionLabel = `Full width`", 'Read result contains only the exact raw text in the reported line range')
      assert.ok(await js(`![...document.querySelectorAll('${lastAssistant} button')].some(button => /^(Edit|Edited|Write|Delete) /.test(button.textContent.trim()))`),
        'Pending manual approval does not render mutation results')
      await ensureReviewOpen()
      const firstReview = await openReview()
      assert.ok(await js(`(() => {
        const details = document.querySelector('${initialLookup}')
        return details.getBoundingClientRect().top < ${firstReview.top} &&
          [...details.querySelectorAll('[data-status]')].map(el => el.textContent).join(',') === 'M,A,D' &&
          parseFloat(getComputedStyle(${reviewButton}).borderBottomWidth) === 0 &&
          Math.abs((${reviewButton}).getBoundingClientRect().height - details.querySelector('[data-change]').getBoundingClientRect().height) < 1 &&
          !details.textContent.includes('Including contents') && details.textContent.includes('examples/obsolete/') &&
          [...details.querySelectorAll('[data-change]')].every(row => parseFloat(getComputedStyle(row).borderTopWidth) === 0) &&
          (${reviewButton}).textContent.includes('3') &&
          getComputedStyle(${reviewButton}).pointerEvents === 'none' &&
          !(${reviewButton}).querySelector('.lucide-chevron-down')
      })()`), 'The reference layout has a count and separate Edit, Create, and Delete rows')
      await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Approval opening animation has settled')
      assert.ok(await js(`(() => {
        const dock = document.querySelector('[data-approval-dock]')
        const header = ${reviewButton}
        const panel = document.querySelector('${initialLookup}')
        const [deny, approve] = [...panel.querySelectorAll('button')].slice(-2)
        const inner = dock.getBoundingClientRect()
        const border = parseFloat(getComputedStyle(dock).borderTopWidth)
        const badge = header.lastElementChild.getBoundingClientRect()
        const left = deny.getBoundingClientRect(), right = approve.getBoundingClientRect()
        const insets = [badge.top - inner.top - border, inner.bottom - left.bottom - border,
          left.left - inner.left - border, inner.right - right.right - border]
        const heading = header.getBoundingClientRect()
        const center = (heading.top + heading.bottom) / 2
        const centered = [...header.children].every(child => {
          const box = child.getBoundingClientRect()
          return Math.abs((box.top + box.bottom) / 2 - center) < 1
        })
        return centered && insets.every(inset => Math.abs(inset - 10) < 1)
      })()`), 'The expanded tray has equal ten-pixel content insets')
      assert.ok(await js(`(() => {
        const dock = document.querySelector('[data-approval-dock]')
        const bounds = dock.getBoundingClientRect()
        const style = getComputedStyle(dock)
        return [...document.querySelectorAll('${initialLookup} [data-change]')].every(row => {
          const box = row.getBoundingClientRect()
          return box.left <= bounds.left + parseFloat(style.borderLeftWidth) + 0.05 &&
            box.right >= bounds.right - parseFloat(style.borderRightWidth) - 0.05
        })
      })()`), 'Approval hover rows meet both inner borders without a subpixel gap')
      for (const change of ['edit', 'create', 'delete']) {
        const selector = initialLookup + ' [data-change="' + change + '"]'
        const row = 'document.querySelector(' + JSON.stringify(selector) + ')'
        const box = await js(row + '.getBoundingClientRect().toJSON()')
        const x = Math.floor(box.right - 4), y = Math.floor(box.top + box.height / 2)
        const hit = await js('document.elementFromPoint(' + x + ',' + y + ')?.outerHTML.slice(0, 180)')
        assert.ok(await js(row + '.contains(document.elementFromPoint(' + x + ',' + y + '))'), change + ' right edge hits row: ' + hit)
        await mouse('mouseMoved', x, y)
        await mouse('mouseMoved', x - 1, y)
        await until(row + '.matches(":hover")', 'Hover highlights the approval row')
        assert.ok(await js('!' + row + '.querySelector("[data-ss-tooltip-trigger], [role=tooltip], [title]")'), 'Approval row has no tooltip: ' + change)
        const left = Math.ceil(box.left + 2)
        await mouse('mouseMoved', left, y)
        assert.ok(await js('document.elementFromPoint(' + left + ',' + y + ')?.closest("[data-change]")?.matches(":hover")'), 'Hover stays active at the left edge: ' + change)
      }
      assert.ok(await js(`!document.querySelector('${initialLookup} [data-change=delete] button')`), 'Standalone folder row is not clickable')
      const checkOutsideApprovalClick = async (label) => {
        await ensureReviewOpen()
        if (!label) {
          await js("document.querySelector('[aria-label=Conversation]').click()")
          await mouse('mouseMoved', 1, 1)
          await wait(300)
          assert.equal(await js(`(${reviewButton}).getAttribute('aria-expanded')`), 'false', 'Ordinary outside clicks collapse approvals')
          return
        }
        await click(label)
        await until(`(${reviewButton}).getAttribute('aria-expanded') === 'false'`, 'Opening a composer menu collapses the approval tray: ' + label)
        assert.ok(await js(`!!(${reviewButton}) && !document.querySelector('${lastAssistant} [data-streaming=true]')`),
          'Outside clicks keep the approval pending without resuming the reply')
        if (label) {
          const selector = 'button[aria-label="' + label + '"]'
          assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-expanded')`), 'true')
          await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Approval collapse settles')
          await mouse('mouseMoved', 1, 1)
          const point = await js(`(() => {
            const dock = document.querySelector('[data-approval-dock]')
            const r = dock.getBoundingClientRect()
            for (const offset of [0.5, 0.15, 0.85, 0.05, 0.95]) {
              const x = r.left + r.width * offset, y = r.top + r.height / 2
              if (dock.contains(document.elementFromPoint(x, y))) return {x, y}
            }
            return null
          })()`)
          assert.ok(point, 'The approval chip remains reachable beside the open ' + label + ' menu')
          await mouse('mouseMoved', point.x, point.y)
          await wait(300)
          assert.equal(await js(`(${reviewButton}).getAttribute('aria-expanded')`), 'false', 'Hover does not expand approvals over the menu')
          assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-expanded')`), 'true', 'Hover leaves the menu open')
          await click(label)
          await wait(300)
          assert.ok(await js(`(${reviewButton}).getAttribute('aria-expanded') === 'false' &&
            document.querySelector(${JSON.stringify(selector)}).getAttribute('aria-expanded') === 'false'`),
            'Closing the ' + label + ' menu leaves approvals collapsed')
          await ensureReviewOpen()
        }
      }
      await ensureReviewOpen()
      await click('Approval mode')
      await until(`(${reviewButton}).getAttribute('aria-expanded') === 'false'`, 'An overlapping menu collapses approvals')
      await click('Approval mode')
      await wait(300)
      assert.equal(await js(`(${reviewButton}).getAttribute('aria-expanded')`), 'false', 'Closing the menu does not reopen approvals')
      for (const label of ['Approval mode', 'Model', 'Reasoning effort']) await checkOutsideApprovalClick(label)
      await checkOutsideApprovalClick()
      await ensureReviewOpen()
      // Force the real approval list to overflow and check its scroll edge.
      await js(`(() => { const list=document.querySelector('[aria-label="Mock approval request"] ul'); for(let i=0;i<15;i++){ const row=list.firstElementChild.cloneNode(true); row.dataset.scrollProbe='true'; list.append(row) } })()`)
      await wait(350)
      const approvalScrollPoint = await js(`(() => { const box=document.querySelector('[aria-label="Mock approval request"]').getBoundingClientRect(); return {x:box.left+box.width/2,y:box.top+70} })()`)
      await mouse('mouseMoved', approvalScrollPoint.x, approvalScrollPoint.y)
      await until(`(() => { const thumb=document.querySelector('[data-ss-scrollbar-thumb=vertical]'); const dock=document.querySelector('[data-approval-dock]'); if(!thumb||!dock) return false; const right=dock.getBoundingClientRect().right-parseFloat(getComputedStyle(dock).borderRightWidth); return Math.abs(thumb.getBoundingClientRect().right-right)<1 && Math.abs(thumb.getBoundingClientRect().width-4)<1 })()`, 'An overflowing approval list uses the normal scroll width and reaches the dock inner wall')
      await js("document.querySelectorAll('[data-scroll-probe]').forEach(row=>row.remove())")
      await wait(350)
      await js("document.querySelector('[aria-label=Conversation]').dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }))")
      await until(`(${reviewButton}).getAttribute('aria-expanded') === 'false'`, 'Starting to scroll collapses the approval tray')
      for (const [file, label] of [['src/examples/actionCustomizations.tsx', 'actionCustomizations.tsx'], ['docs/selectionNotes.md', 'selectionNotes.md']]) {
        await ensureReviewOpen()
        await click('Preview proposed changes to ' + file)
        await until(`document.querySelector('[aria-label="Diff panel"] button[aria-label="${label} (proposed diff)"]')?.getAttribute('aria-pressed') === 'true' && !!document.querySelector('[aria-label="Diff panel"] [data-editor-chat-diff] .monaco-diff-editor')`, 'Standalone proposal opens a read-only diff tab in its full-height panel')
        assert.ok(await js(`!document.querySelector('${lastAssistant} [data-streaming=true]')`), 'Inspecting a proposal does not approve it')
      }
      await js(`(() => {
        const conversation = document.querySelector('[aria-label="Conversation"]')
        const panel = document.querySelector('[aria-label="Diff panel"]')
        const active = panel.querySelector('[data-editor-chat-diff] .monaco-diff-editor')
        const tabs = [...panel.querySelectorAll('[data-tab-id]')]
        window.settingsChatRoundTrip = { conversation, scroll: conversation.scrollTop, panel, active, tabs,
          sidebar: document.querySelector('[aria-label="Conversation history"]'), width: panel.getBoundingClientRect().width }
      })()`)
      await click('Settings')
      await until(`!!document.querySelector('[aria-label="Settings content"]')`, 'Settings opens over Chat workspace')
      assert.ok(await js(`window.settingsChatRoundTrip.active.isConnected && window.settingsChatRoundTrip.panel.isConnected`), 'Settings keeps the Chat diff viewer mounted')
      await clickText('button', 'Back to app')
      assert.ok(await js(`(() => {
        const kept = window.settingsChatRoundTrip
        const panel = document.querySelector('[aria-label="Diff panel"]')
        return panel === kept.panel && panel.querySelector('[data-editor-chat-diff] .monaco-diff-editor') === kept.active &&
          document.querySelector('[aria-label="Conversation"]') === kept.conversation && Math.abs(kept.conversation.scrollTop - kept.scroll) < 1 &&
          document.querySelector('[aria-label="Conversation history"]') === kept.sidebar && kept.tabs.every(tab => tab.isConnected) &&
          Math.abs(panel.getBoundingClientRect().width - kept.width) < 1
      })()`), 'Chat returns from Settings with identical diff, conversation, sidebar, tabs and width')
      await click('actionCustomizations.tsx (proposed diff)')
      await click('Close actionCustomizations.tsx (proposed diff)')
      await until(`document.querySelector('button[aria-label="selectionNotes.md (proposed diff)"]')?.getAttribute('aria-pressed') === 'true'`, 'Closing a Chat diff selects the next tab')
      await click('Close selectionNotes.md (proposed diff)')
      await until("!document.querySelector('[aria-label=\"Diff panel\"]')", 'Closing the final Chat diff tab returns to the restored Source Control tab')
      await until("!!document.querySelector('[aria-label=\"Source Control panel\"]')", 'Source Control is restored when a proposed diff opens')
      await click('Close Source Control tab')
      await ensureReviewOpen()
      await clickText(`${initialLookup} button`, 'Deny')
      await until(`!!document.querySelector('${lastAssistant} [data-streaming=true]')`, 'Deny lets the assistant resume without running rejected tools')
      await openWorked()
      await checkNoToolSummary()
      assert.ok(await js(`!document.querySelector('${lastAssistant} [data-awaiting-approval]')`))
      assert.equal(await js(`[...document.querySelectorAll('${lastAssistant} button')].filter(button => button.querySelector('[data-rejected-label]')).length`), 3)
      assert.ok(await js(`(() => {
        const steps = document.querySelector('${lastAssistant} [data-worked-steps]')
        const previous = steps.style.inlineSize
        steps.style.inlineSize = '220px'
        const rows = [...steps.querySelectorAll('[data-activity-kind=change] > button')].map(item => item.getBoundingClientRect())
        const heading = steps.querySelector('button').getBoundingClientRect()
        const worked = steps.closest('[aria-label="Mock agent activity"]').querySelector('button').getBoundingClientRect()
        const directRows = [...steps.children].map(item => item.getBoundingClientRect())
        const matches = Math.abs(heading.top - worked.bottom - 6) < 1 &&
          directRows.slice(1).every((row, index) => Math.abs(row.top - directRows[index].bottom - 6) < 1) &&
          rows.length === 3 && rows.every((row, index) => Math.abs(row.height - heading.height) < 1 &&
          (index === 0 || Math.abs(row.top - rows[index - 1].bottom - 6) < 1))
        steps.style.inlineSize = previous
        return matches
      })()`), 'Rejected rows keep the same height and six-pixel tool spacing in a narrow panel')
      await clickText(lastAssistant + ' button', 'Delete examples/obsolete — Rejected by user')
      await until(`(${latest('[data-rejected-tool]')})?.textContent.includes('examples/obsolete/') && (${latest('[data-rejected-tool]')})?.textContent.includes('Not run.')`, 'Rejected tools retain a readable request, not a result')
      assert.ok(await js(`!document.querySelector('${lastAssistant} [aria-label="Mock file changes"]') && !document.querySelector('${initialLookup}')`))
      await until(`!!document.querySelector('${lastAssistant} [data-variant=default]')`, 'The Markdown demo still renders after denial')
      assert.ok(await js(`(() => {
        const callouts = [...document.querySelectorAll('${region} [role=note]')]
        return ['Note', 'Warning'].every(title => callouts.some(callout =>
          callout.querySelector('strong')?.textContent.trim() === title &&
          getComputedStyle(callout).boxShadow === 'none' && !!callout.querySelector('svg')))
      })()`), 'Markdown Note and Warning are flat and retain their icons')
      assert.ok(await js(`(() => {
        const markdown = document.querySelector('${region} [data-size=md][data-variant=default]')
        const activity = document.querySelector('${region} [aria-label="Mock agent activity"] button')
        const table = markdown.querySelector('th')
        const badge = [...markdown.querySelectorAll('span[data-variant=soft]')].find(el => el.textContent.trim() === 'Ready')
        const callout = markdown.querySelector('[role=note]')
        const code = markdown.querySelector('[data-code-block] [data-language-icon]')?.parentElement
        const prose = markdown.querySelector('p')
        return [markdown, activity, table, badge, callout, code, prose].every(el => el && getComputedStyle(el).fontSize === '14px') &&
          code.getBoundingClientRect().height === 32
      })()`), 'Standalone Chat text, activity and Markdown components share the 14px scale')
      await wait(350)
      await js(`document.querySelector('${region}').scrollTop = 80`)
      await until(`[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Jump to latest')`, 'Scrolling up disengages follow mode')
      const pausedTop = await js(`document.querySelector('${region}').scrollTop`)
      await send('Show another example')
      await until(`!!(${reviewButton})`, 'The next run reaches approval while reading older content')
      assert.ok(await js(`!document.querySelector('${lastAssistant} [data-streaming]')`), 'The pending run has not started its reply')
      assert.equal(await js(`document.querySelector('${region}').scrollTop`), pausedTop)
      const secondReview = await openReview()
      assert.ok(Math.abs(secondReview.bottom - firstReview.bottom) < 1, 'Approval stays docked while reading earlier messages')
      assert.equal(await js(`[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Jump to latest')`), false,
        'The approval takes the jump button spot while it is pending')
      await clickText(`${initialLookup} button`, 'Approve')
      await until(`!!document.querySelector('${lastAssistant} [data-streaming=true]')`, 'Approve starts the follow-up stream')
      await clickText('button', 'Jump to latest')
      await until(`(() => { const el = document.querySelector('${region}'); return el.scrollHeight - el.clientHeight - el.scrollTop <= 2 })()`,
        'Jump to latest resumes following')
      await openWorked()
      await checkNoToolSummary()
      assert.ok(await js(`[...document.querySelectorAll('${lastAssistant} [data-worked-steps] button')].some(button => button.textContent.trim() === 'Listed src/examples')`))
      await clickText(lastAssistant + ' button', 'Edited actionCustomizations.tsx+1−0')
      await until("!!document.querySelector('[aria-label=\"Diff panel\"] [data-editor-chat-diff] .monaco-diff-editor')", 'Approved change opens the normal Chat diff panel')
      await click('Close actionCustomizations.tsx (chat diff)')
      await until("!document.querySelector('[aria-label=\"Diff panel\"]')", 'Closing last completed diff returns to Source Control')
      await until("!!document.querySelector('[aria-label=\"Source Control panel\"]')", 'Completed tool diff also restores Source Control')
      await click('Close Source Control tab')
      assert.ok(await js(`!document.querySelector('${lastAssistant}')?.textContent.includes('Approved by you') && !document.querySelector('${lastAssistant} [data-rejected-tool]')`))
      await selectView('Editor View', 'editor')
      const aiHeaderButtons = async open => js(`(() => {
        const terminal = document.querySelector('button[aria-label="Terminal"]')
        const toggle = document.querySelector('button[aria-label="' + (${open} ? 'Collapse AI chat' : 'Open AI chat') + '"]')
        return [terminal, toggle].map(button => {
          const box = button.getBoundingClientRect(), icon = button.querySelector('svg').getBoundingClientRect()
          return [box.width, box.height, icon.width, icon.height, getComputedStyle(button).borderRadius, box.y]
        })
      })()`)
      const expandedControls = await aiHeaderButtons(true)
      await click('Collapse AI chat')
      const collapsedControls = await aiHeaderButtons(false)
      assert.ok(collapsedControls.every((metrics, index) => metrics.slice(0,5).every((value,i) => value === expandedControls[index][i]) && Math.abs(metrics[5] - expandedControls[index][5]) < 1), 'Collapsed Editor controls match the AI header geometry and styling')
      await click('Open AI chat')
      await js("document.documentElement.dataset.theme = 'dark'")
      await until(`!!document.querySelector('${region} [data-variant=compact]')`, 'Editor chat uses compact Markdown')
      assert.ok(await js(`(() => {
        const markdown = document.querySelector('${region} [data-variant=compact]')
        const cell = markdown.querySelector('th')
        const badge = [...markdown.querySelectorAll('span[data-variant=soft]')].find(el => el.textContent.trim() === 'Ready')
        const code = markdown.querySelector('[data-code-block] [data-language-icon]')?.parentElement
        const diff = document.querySelector('${region} [aria-label="Mock file changes"] [data-diff-header]')
        return [cell, badge, code, diff].every(el => el && getComputedStyle(el).fontSize === '14px') &&
          cell.getBoundingClientRect().height <= 32 && badge.getBoundingClientRect().height <= 22 &&
          Math.abs(code.getBoundingClientRect().height - 32) < 1 &&
          Math.abs(diff.getBoundingClientRect().height - code.getBoundingClientRect().height) < 1
      })()`), 'Editor Markdown tables, badges and code headers share the compact rhythm')
      await js(`(() => { const area=document.querySelector('${region}'); area.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true})); area.scrollTop=80 })()`)
      await until(`[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Jump to latest')`,
        'Editor chat has a jump control when reading earlier content')
      assert.ok(await js(`(() => {
        const jump = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Jump to latest')
        const style = getComputedStyle(jump)
        return style.boxShadow === 'none' && style.fontSize === '14px' && Math.abs(jump.getBoundingClientRect().height - 28) < 1
      })()`), 'Jump to latest is flat and compact in Editor chat')
      if (await js(queryWorked + '?.getAttribute("aria-expanded") === "false"')) await openWorked()
      await click('Approval mode')
      assert.ok(await js(`(() => {
        const body = document.querySelector('${region} [data-variant=compact]')
        const trigger = document.querySelector('${approvalTrigger}')
        const option = document.querySelector('[role=listbox][aria-label="Approval mode"] [role=option]')
        const tool = [...document.querySelectorAll('${region} button')].find(el => el.textContent.trim() === 'Listed src/examples')
        const steps = tool?.closest('[data-worked-steps]')
        return steps && getComputedStyle(steps).rowGap === '6px' && getComputedStyle(steps).paddingInlineStart === '6px' &&
          [body, trigger, option, tool].every(el => el && getComputedStyle(el).fontSize === '14px')
      })()`), 'Editor chat and controls share the same text size, with a small gap between activity rows')
      if (await js(`document.querySelector('${approvalTrigger}').textContent.includes('Manual')`)) await click('Approval mode')
      else await clickText('[role=option]', 'Manual')
      await send('Check narrow labels')
      await until(`!!document.querySelector('${initialLookup}')`, 'Manual approval is available in the Editor')
      await checkOutsideApprovalClick('Approval mode')
      await checkOutsideApprovalClick()
      await ensureReviewOpen()
      await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Approval open animation settles')
      for (const [file, label] of [['src/examples/actionCustomizations.tsx', 'actionCustomizations.tsx'], ['docs/selectionNotes.md', 'selectionNotes.md']]) {
        await ensureReviewOpen()
        await click('Preview proposed changes to ' + file)
        await until(`document.querySelector('button[aria-label="${label} (proposed diff)"]')?.getAttribute('aria-pressed') === 'true' && !!document.querySelector('[data-editor-chat-diff] .monaco-diff-editor')`, 'Proposed file opens a read-only Editor diff tab')
        assert.ok(await js(`!document.querySelector('${lastAssistant} [data-streaming=true]')`), 'Editor preview does not approve the request')
      }
      await click('actionCustomizations.tsx (proposed diff)')
      await click('Close actionCustomizations.tsx (proposed diff)')
      await until("document.querySelector('button[aria-label=\"selectionNotes.md (proposed diff)\"]')?.getAttribute('aria-pressed') === 'true'", 'Closing active diff selects the next open tab')
      await click('Close selectionNotes.md (proposed diff)')
      await ensureReviewOpen()
      const widthBeforeMinimum = await dividerGeometry('Resize AI chat')
      await js("document.querySelector('[aria-label=\"Resize AI chat\"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))")
      await until(`(() => {
        const composer = document.querySelector('textarea[aria-label=Message]').closest('form').getBoundingClientRect()
        const dock = document.querySelector('[data-approval-dock]').getBoundingClientRect()
        return composer.width > 420 && Math.abs(dock.width - 420) < 1 &&
          Math.abs(dock.left + dock.right - composer.left - composer.right) < 1
      })()`, 'Wide Editor approval is capped at 420px and centered')
      await js("document.querySelector('[aria-label=\"Resize AI chat\"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))")
      await until("Math.abs(document.querySelector('[data-editor-chat=true]').getBoundingClientRect().width - 280) < 1", 'The AI panel stops at 280px')
      assert.ok(await js(`(() => {
        const composer = document.querySelector('textarea[aria-label=Message]').closest('form').getBoundingClientRect()
        const dock = document.querySelector('[data-approval-dock]').getBoundingClientRect()
        return composer.width < 420 && Math.abs(dock.width - composer.width) < 1 &&
          Math.abs(dock.left - composer.left) < 1
      })()`), 'Narrow Editor approval fits the composer')
      assert.ok(await js(`(() => {
        const read = [...document.querySelectorAll('${lastAssistant} button')].find(el => el.textContent.startsWith('Read actionCustomizations.tsx'))
        const path = document.querySelector('${initialLookup} [data-change=edit] [class*=approvalPath]')
        const singleLine = el => getComputedStyle(el).whiteSpace === 'nowrap' && getComputedStyle(el).textOverflow === 'ellipsis' &&
          el.getBoundingClientRect().height <= 20.5 && el.scrollWidth > el.clientWidth
        return singleLine(read.firstElementChild) && singleLine(path) &&
          Math.abs(path.closest('[data-change]').getBoundingClientRect().height - 30) < 1 &&
          path.parentElement.lastElementChild.getBoundingClientRect().width > 0
      })()`), 'The longest Read label and approval path truncate without wrapping or hiding the status')
      await until(`!!document.querySelector('button[aria-label="Chat settings"]') && !!document.querySelector('button[aria-label="Approval mode"]') && !document.querySelector('button[aria-label="Reasoning effort"]')`, 'Narrow composer keeps Approval visible and overflows only controls that do not fit')
      await checkOutsideApprovalClick('Chat settings')
      await click('Chat settings')
      assert.ok(await js(`!!document.querySelector('[aria-label="Model options"]') && !!document.querySelector('[aria-label="Reasoning options"]') && !document.querySelector('[aria-label="Approval options"]')`), 'Only hidden settings are directly selectable inside the popover')
      await clickText('[aria-label="Model options"] [role=option]', 'Claude Haiku 4.5')
      assert.ok(await js(`!document.querySelector('[aria-label="Reasoning options"]')`), 'Unsupported models hide reasoning in the grouped settings')
      await clickText('[aria-label="Model options"] [role=option]', 'gpt-6.1-sol')
      await clickText('[aria-label="Reasoning options"] button', 'High')
      assert.ok(await js(`[...document.querySelectorAll('[aria-label="Reasoning options"] button')].some(button => button.textContent.trim() === 'High' && button.getAttribute('aria-pressed') === 'true')`), 'Reasoning selection is highlighted')
      await click('Chat settings')
      const minimumGeometry = await dividerGeometry('Resize AI chat')
      await dragMouse(minimumGeometry.x, minimumGeometry.y, -(widthBeforeMinimum.width - minimumGeometry.width), 0)
      await until("!!document.querySelector('button[aria-label=\"Approval mode\"]')", 'Wide composer restores original selectors')
      await ensureReviewOpen()
      await clickText(initialLookup + ' button', 'Deny')
      await openWorked()
      await click('Approval mode')
      await clickText('[role=option]', 'Approve for me')
      const approveWidth = await js(`document.querySelector('${approvalTrigger}').getBoundingClientRect().width`)
      assert.ok(approveWidth > manualWidth + 20 && approveWidth < 150, 'Approval mode width follows the selected label')
      await send('Use assistant approval')
      await until(`!!document.querySelector('${initialLookup}')`, 'Editor approval opens before panel resize')
      await until("!document.querySelector('[data-approval-dock]').getAnimations({ subtree: true }).some(animation => animation.playState === 'running')", 'Opening settles before resizing')
      const resizeBefore = await dividerGeometry('Resize AI chat')
      await mouse('mousePressed', resizeBefore.x, resizeBefore.y, true)
      for (const delta of [-16, -32, -48]) {
        await mouse('mouseMoved', resizeBefore.x + delta, resizeBefore.y, true)
        const frame = await js(`new Promise(resolve => requestAnimationFrame(() => {
          const dock = document.querySelector('[data-approval-dock]').getBoundingClientRect()
          const composer = document.querySelector('textarea[aria-label=Message]').closest('form').getBoundingClientRect()
          return resolve([dock.width, composer.width, dock.left - composer.left, dock.right - composer.right])
        }))`)
        assert.ok(Math.abs(frame[0] - Math.min(frame[1], 420)) < 1 && Math.abs(frame[2] + frame[3]) < 1, 'Approval tray follows the capped input width on the next frame: ' + frame)
      }
      await mouse('mouseReleased', resizeBefore.x - 48, resizeBefore.y)
      assert.ok((await dividerGeometry('Resize AI chat')).width > resizeBefore.width + 10, 'The AI panel actually resized')
      await ensureReviewOpen()
      await openReview()
      await until(`document.querySelector('${initialLookup}')?.innerText.includes('examples/obsolete') &&
        !document.querySelector('${initialLookup}')?.innerText.includes('actionCustomizations.tsx') &&
        (${reviewButton})?.textContent.includes('1')`,
        'Approve for me requests only the folder deletion in this mock scenario')
      await clickText(`${initialLookup} button`, 'Deny')
      await openWorked()
      await checkNoToolSummary()
      assert.equal(await js(`[...document.querySelectorAll('${lastAssistant} button')].filter(button => button.querySelector('[data-rejected-label]')).length`), 1)
      const editRow = lastAssistant + ' [data-chat-diff-action]'
      assert.ok(await js(`[...document.querySelectorAll('${editRow}')].some(button => button.textContent.includes('Edited actionCustomizations.tsx') && button.textContent.includes('+1') && button.textContent.includes('−0') && !button.hasAttribute('aria-expanded'))`))
      await js(`(() => {
        window.chatDiffFirstVisible = null
        const observe = () => {
          const host = document.querySelector('[data-editor-chat-diff] [data-viewer-label]')
          if (host && getComputedStyle(host).visibility === 'visible' && host.querySelector('.monaco-diff-editor')) {
            window.chatDiffFirstVisible = !!host.querySelector('.diff-hidden-lines')
          } else requestAnimationFrame(observe)
        }
        requestAnimationFrame(observe)
      })()`)
      await clickText(editRow, 'Edited actionCustomizations.tsx+1−0')
      await until("!!document.querySelector('[data-editor-chat-diff] [data-diff-viewer][data-mode=inline] .monaco-editor')", 'Edited opens the full-file snapshot in the editor')
      await until("!!document.querySelector('[data-editor-chat-diff] .diff-hidden-lines')", 'Unchanged lines are folded by default')
      await until("window.chatDiffFirstVisible !== null", "The first visible diff frame was sampled")
      assert.equal(await js("window.chatDiffFirstVisible"), true, "The first visible frame already has folded unchanged regions")
      const editLine = await js("document.querySelector('[data-editor-chat-diff] .modified-in-monaco-diff-editor .view-line').getBoundingClientRect().toJSON()")
      await mouse('mousePressed', editLine.left + 20, editLine.top + editLine.height / 2, true)
      await mouse('mouseReleased', editLine.left + 20, editLine.top + editLine.height / 2)
      assert.ok(await js(`(() => { const input = document.querySelector('[data-editor-chat-diff] .modified-in-monaco-diff-editor :is(.native-edit-context, textarea, [role=code] [contenteditable])'); input?.focus(); return input && (document.activeElement === input || input.contains(document.activeElement)) })()`), 'Diff editor owns focus before typing')
      await win.webContents.debugger.sendCommand('Input.insertText', { text: 'READ_ONLY_ATTEMPT' })
      await until("document.querySelector('[data-editor-chat-diff] [data-read-only-feedback]')?.textContent === 'This editor is read-only.'", 'Typing displays the shared read-only feedback')
      assert.ok(await js("!document.querySelector('[data-editor-chat-diff] .view-lines').textContent.includes('READ_ONLY_ATTEMPT')"), 'The diff data is unchanged')

      await clickText('main button', 'Show unchanged lines')
      await until("!document.querySelector('[data-editor-chat-diff] .diff-hidden-lines')", 'The entire snapshot can be unfolded')
      await clickText('main button', 'Hide unchanged lines')
      await js("window.warmEditedViewer = document.querySelector('[data-editor-chat-diff] .monaco-diff-editor')")
      assert.ok(await js("!!document.querySelector('button[aria-label=\"actionCustomizations.tsx (chat diff)\"] svg.lucide-file-diff')"), 'Diff tabs use the distinct Diff icon')
      await clickText(editRow, 'Created selectionNotes.md+3−0')
      await until("document.querySelector('button[aria-label=\"selectionNotes.md (chat diff)\"]')?.getAttribute('aria-pressed') === 'true'", 'Created opens its own diff tab')
      await click('actionCustomizations.tsx (chat diff)')
      await until("document.querySelector('button[aria-label=\"actionCustomizations.tsx (chat diff)\"]')?.getAttribute('aria-pressed') === 'true'", 'Both snapshot tabs remain selectable')
      assert.ok(await js("document.querySelector('[data-editor-chat-diff] .monaco-diff-editor') === window.warmEditedViewer && !!document.querySelector('[data-editor-chat-diff] .diff-hidden-lines')"), 'Returning to edited reuses the same folded viewer')
      assert.equal(await js("document.querySelectorAll('[data-warm-diff]').length"), 2)
      await click('Close actionCustomizations.tsx (chat diff)')
      assert.ok(await js("!window.warmEditedViewer.isConnected"), 'Closing releases its cached viewer')
      // Leave the created tab open so the next tool run can exercise eviction.
      await click('selectionNotes.md (chat diff)')
      await until("!!document.querySelector('[data-editor-chat-diff] .monaco-diff-editor')", 'Created viewer is warm')
      await js("window.oldCreatedViewer = document.querySelector('[data-editor-chat-diff] .monaco-diff-editor')")
      await click('Approval mode')
      await clickText('[role=option]', 'Full access')
      await send('Use full access')
      await openWorked()
      await checkNoToolSummary()
      assert.ok(await js(`!document.querySelector('[data-approval-dock]') && [...document.querySelectorAll('${lastAssistant} button')].some(button => button.textContent.trim() === 'Deleted examples/obsolete · 2 files')`),
        'Full access shows the tools without requesting approval')
      await clickText(lastAssistant + ' button', 'Deleted examples/obsolete · 2 files')
      assert.ok(await js(`document.querySelector('${lastAssistant} [aria-label="Deleted files"]')?.textContent.includes('examples/obsolete/preview.png') && !document.querySelector('${lastAssistant} [aria-label="Deleted files"]')?.textContent.includes('(binary)')`))
      await clickText(lastAssistant + ' [data-deleted-file-diff]', 'examples/obsolete/legacy.ts−3')
      await until("document.querySelector('button[aria-label=\"legacy.ts (chat diff)\"]')?.getAttribute('aria-pressed') === 'true' && !!document.querySelector('[data-editor-chat-diff]')", 'Deleted text file opens its own diff')
      await clickText(lastAssistant + ' [data-chat-diff-action]', 'Edited actionCustomizations.tsx+1−0')
      await clickText(lastAssistant + ' [data-chat-diff-action]', 'Created selectionNotes.md+3−0')
      assert.ok(await js("document.querySelectorAll('[data-warm-diff]').length >= 4 && window.oldCreatedViewer.isConnected"), 'All visited diff viewers stay warm before idle expiration')
      await js('window.advanceRetentionClock()')
      await until("document.querySelectorAll('[data-warm-diff]').length===1 && !window.oldCreatedViewer.isConnected", 'Idle diff viewers expire; the selected viewer remains')
      assert.ok(await js("[...document.querySelectorAll('button[aria-label=\"selectionNotes.md (chat diff)\"]')].filter(tab=>tab.getClientRects().length).length === 2"), 'Expiration releases only the old viewer, not its tab')
      await click('Close legacy.ts (chat diff)')
      assert.ok(await js(`(() => {
        const area = document.querySelector('${region}')
        const composer = document.querySelector('button[aria-label="Approval mode"]').closest('form')
        const send = composer.querySelector('button[aria-label="Send message"]')
        return area.clientWidth > 0 && area.scrollWidth <= area.clientWidth + 1 &&
          !!composer.querySelector('[data-context-indicator]') &&
          Math.abs(send.getBoundingClientRect().height - 32) < 1 &&
          getComputedStyle(composer.querySelector('textarea')).fontSize === '14px' &&
          composer.scrollWidth <= composer.clientWidth + 1
      })()`), 'The mock fits the narrow dark Editor panel')
      assert.deepEqual(errors, [])
      const gitPreviewFixture = (...args) => require('node:child_process').execFileSync('git', args, { cwd: alpha, windowsHide: true, stdio: 'pipe' })
      gitPreviewFixture('init', '-b', 'main')
      writeFileSync(path.join(alpha, '.git/info/exclude'), '/*\n!/src/\n/src/*\n!/src/main.ts\n')
      gitPreviewFixture('add', 'src/main.ts')
      gitPreviewFixture('-c', 'user.name=TideCode fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=NUL', 'commit', '-m', 'Base preview')
      writeFileSync(path.join(alpha, 'src/main.ts'), 'const answer = 43;')
      await click('Projects')
      await pick(alpha)
      await until(`!!document.querySelector('[data-ss-explorer-row=""]')`, 'Project Explorer is available')
      await click('Approval mode')
      await clickText('[role=option]', 'Manual')
      await send('Preview proposed folder removal')
      await until(`!!document.querySelector('${initialLookup}')`, 'Folder removal is awaiting approval')
      await ensureReviewOpen()
      await click('Reveal folder examples/obsolete')
      await until(`document.activeElement?.getAttribute('data-ss-explorer-row') === 'examples/obsolete' && document.activeElement?.getAttribute('aria-expanded') === 'true'`, 'Proposed folder deletion reveals and focuses the existing folder')
      assert.ok(existsSync(path.join(alpha, 'examples/obsolete/legacy.ts')), 'Previewing a folder never deletes it')
      if (!(await js(`document.querySelector('[data-ss-explorer-row="src"]')?.getAttribute('aria-expanded') === 'true'`))) await clickExplorerPoint('src')
      await until(`!!document.querySelector('[data-ss-explorer-row="src/main.ts"]')`, 'Tracked source row is mounted')
      await js(`document.querySelector('[data-ss-explorer-row="src/main.ts"]').click()`)
      await until(`!!document.querySelector('main [data-code-editor] .monaco-editor .view-line') && !!document.querySelector('[data-tab-id="src/main.ts"]')`, 'Editor has a syntax-highlighted file before Settings')
      await until(`new Set([...document.querySelectorAll('main [data-code-editor] .view-line span[class]')].map(el => getComputedStyle(el).color)).size > 1`, 'Source syntax highlighting is ready')
      await js(`(() => { const editor = document.querySelector('main [data-code-editor] .monaco-editor'); const tab = document.querySelector('[data-tab-id="src/main.ts"]');
        window.settingsEditorRoundTrip = { editor, tab, tree: document.querySelector('[aria-label="Project files"]'), color: getComputedStyle(tab).color, width: editor.getBoundingClientRect().width } })()`)
      await click('Settings')
      await until(`!!document.querySelector('[aria-label="Settings content"]')`, 'Settings opens over Editor workspace')
      assert.ok(await js(`window.settingsEditorRoundTrip.editor.isConnected && window.settingsEditorRoundTrip.tab.isConnected`), 'Settings keeps the Monaco editor and tab alive')
      await clickText('button', 'Back to app')
      assert.ok(await js(`(() => { const kept = window.settingsEditorRoundTrip; return document.querySelector('main [data-code-editor] .monaco-editor') === kept.editor && document.querySelector('[data-tab-id="src/main.ts"]') === kept.tab && document.querySelector('[aria-label="Project files"]') === kept.tree && getComputedStyle(kept.tab).color === kept.color && Math.abs(kept.editor.getBoundingClientRect().width - kept.width) < 1 && new Set([...kept.editor.querySelectorAll('.view-line span[class]')].map(el => getComputedStyle(el).color)).size > 1 })()`), 'Editor returns from Settings with the same editor, colored tab, Explorer and syntax highlighting')
      await selectView('Chat View', 'chat')
      if (!(await js(`!!document.querySelector('[aria-label="Source Control panel"]')`))) await click('Open side panel')
      await until(`!!document.querySelector('button[aria-label="Preview src/main.ts"]')`, 'Real Git change is visible in Chat Source Control')
      assert.ok(await js(`getComputedStyle(document.querySelector('[aria-label="Source Control panel"] [aria-label="Source Control"]')).backgroundColor === getComputedStyle(document.querySelector('button[aria-label="Source Control tab"]').closest('[data-active]')).backgroundColor`), 'Source Control background matches the selected tab')
      assert.ok(await js(`(() => {
        const tab = document.querySelector('button[aria-label="Source Control tab"]')
        const tip = document.getElementById(tab.getAttribute('aria-describedby'))
        const close = tab.closest('[data-active]').querySelector('button[aria-label^="Close"]')
        return tip?.getAttribute('role') === 'tooltip' && tip.textContent === 'Source Control' &&
          document.getElementById(close.getAttribute('aria-describedby'))?.getAttribute('role') === 'tooltip'
      })()`), 'Chat workspace Source Control tab and its close action have shared tooltips')
      assert.ok(await js(`(() => { const working = document.querySelector('[aria-label="Source Control panel"] [aria-label="Working changes"]'); return working.dataset.open === 'true' && ![...working.querySelectorAll('button')].some(button => button.textContent.trim() === 'Changes') && !!working.querySelector('[aria-label="Commit message"]') && getComputedStyle(working.querySelector('[data-attached=true]')).borderTopWidth === '0px' })()`), 'Chat working changes are permanently visible without the redundant outer dropdown')
      const gitPanelWidth = await js(`document.querySelector('[aria-label="Source Control panel"]').getBoundingClientRect().width`)
      await click('Preview src/main.ts')
      await until(`!!document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')`, 'Chat Source Control file opens in the Diff panel')
      assert.ok(await js(`Math.abs(document.querySelector('[aria-label="Diff panel"]').getBoundingClientRect().width - ${gitPanelWidth}) < 1 && !document.querySelector('dialog[open]') && !!document.querySelector('button[aria-label="Source Control tab"]')`), 'Git diff attaches next to the Source Control tab at the same resized width')
      await until(`!!document.querySelector('[aria-label="Diff panel"] [data-editor-git-diff] .monaco-diff-editor')`, 'Selected Git diff has mounted before mode switch')
      await js(`void(window.crossModeDiff = document.querySelector('[aria-label="Diff panel"] [data-editor-git-diff] .monaco-diff-editor'))`)
      await selectView('Editor View','editor')
      await until(`document.querySelector('main [data-editor-git-diff] .monaco-diff-editor') === window.crossModeDiff`, 'Switching to Editor rehosts the same warm diff')
      await selectView('Chat View','chat')
      await until(`document.querySelector('[aria-label="Diff panel"] [data-editor-git-diff] .monaco-diff-editor') === window.crossModeDiff`, 'Returning to Chat reuses the exact diff viewer')
      await click('Source Control tab')
      await until(`!!document.querySelector('[aria-label="Source Control panel"] button[aria-label="Preview src/main.ts"]')`, 'Returning to Source Control preserves the change list')
      assert.ok(await js(`!document.querySelector('[aria-label="Source Control panel"]').textContent.includes('Checking for Git.')`), 'Chat Source Control returns without loading text')
      await type('Commit message','Retain this commit draft')
      await js(`void(window.oldSourceControl=document.querySelector('[aria-label="Source Control panel"] [aria-label="Source Control"]'))`)
      await click('main.ts (unstaged diff)')
      assert.ok(await js('window.oldSourceControl.isConnected'),'Inactive Source Control stays warm')
      await js('window.advanceRetentionClock()')
      await until('!window.oldSourceControl.isConnected', 'Source Control heavy panel expires but its tab stays open')
      assert.ok(await js(`!!document.querySelector('button[aria-label="Source Control tab"]')`), 'Source Control tab survives expiry')
      await click('Source Control tab')
      await until(`document.querySelector('[aria-label="Commit message"]')?.value === 'Retain this commit draft'`, 'Commit draft survives cold Source Control restoration')
      await click('main.ts (unstaged diff)')
      await click('Close main.ts (unstaged diff)')
      await until(`!!document.querySelector('[aria-label="Source Control panel"]')`, 'Last diff closes back to Source Control when that tab remains')
      await click('Close Source Control tab')
      await until(`!document.querySelector('[data-chat-workspace-panel]')`, 'Closing the final shared tab closes the workspace')
      assert.deepEqual(errors, [])
      console.log('PASS: Mock thinking, streaming, tool results, approval and follow-scroll')
      app.exit(0)
      return
    }
    if (process.argv.includes('--workspace-edge-fades-only')) {
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('many-files'), 'Explorer starts with a short list')
      const list = 'document.querySelector("[data-workspace-fade-tree] > [data-empty=false]")'
      const fade = async top => js("(" + ((list, next) => {
        list.scrollTop = next
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const paint = getComputedStyle(list)
          resolve(['--workspace-edge-top', '--workspace-edge-bottom'].map(prop => parseFloat(paint.getPropertyValue(prop))))
        })))
      }).toString() + ")(" + list + "," + top + ")")
      assert.deepEqual(await fade(0), [0, 0], 'No fades for a list that fits')
      await clickExplorerPoint('many-files')
      await until(hasExplorerText('0.txt'), 'A large directory overflows Explorer')
      assert.deepEqual(await fade(0), [0, 12], 'At the top only the bottom edge fades')
      assert.deepEqual(await fade(180), [12, 12], 'Both edges fade in the middle')
      assert.ok(await js(`(() => {
        const list = ${list}
        const style = getComputedStyle(list)
        return style.maskImage.startsWith('linear-gradient(') &&
          style.maskImage.indexOf('linear-gradient(', 1) === -1 &&
          style.backgroundColor === getComputedStyle(list.parentElement).backgroundColor
      })()`), 'Explorer fades across the whole width into its own surface, without a gutter layer')
      assert.deepEqual(await fade(1_000_000), [12, 0], 'At the bottom only the top edge fades')
      await fade(0)
      await clickExplorerPoint('many-files')
      await openProjectFile('main.ts')
      assert.equal(await js("getComputedStyle(document.querySelector('[aria-label=\"Open files\"]')).getPropertyValue('--ss-scrollbar-size').trim()"), '3px', 'Editor and Chat diff tab strips use the compact scrollbar token')
      await clickText('[aria-label="Project files"] button', 'scroll-fixture.txt')
      const editor = 'document.querySelector("main[data-workspace-editor] .monaco-editor")'
      await until(editor + '?.hasAttribute("data-workspace-scroll-ahead")', 'The code editor starts with a bottom fade')
      const body = await js("(() => { const rect = " + editor + ".getBoundingClientRect(); return [rect.left + rect.width / 2, rect.top + rect.height / 2] })()")
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      const wheel = deltaY => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',
        { type: 'mouseWheel', x: body[0], y: body[1], deltaX: 0, deltaY })
      await wheel(360)
      await until(editor + '?.hasAttribute("data-workspace-scrolled") && ' + editor + '?.hasAttribute("data-workspace-scroll-ahead")',
        'Both fades are active in the middle of the editor')
      await dragEditorScrollbarToEnd('main[data-workspace-editor] .monaco-editor')
      await until('!' + editor + '?.hasAttribute("data-workspace-scroll-ahead")', 'The editor bottom fade clears at the end')
      assert.equal(await js('getComputedStyle(document.querySelector("main [class*=sourcePane]"), "::after").pointerEvents'), 'none')
      await click('Search')
      await type('Search project files', 'line 123')
      await until('!!document.querySelector(\'[aria-label="Workspace search"] [data-workspace-edge-fade]\')', 'Search results use the edge fades')
      assert.ok(await js('document.querySelector(\'[aria-label="Conversation"]\')?.hasAttribute("data-workspace-edge-fade")'))
      assert.deepEqual(errors, [])
      console.log('PASS: Dynamic Explorer and Monaco fades at both edges, Search and Chat connected')
      app.exit(0)
      return
    }
    if(nativeExplorerTransferSmoke){
      const sourceFolder=path.join(temp,'native-clipboard-source')
      mkdirSync(sourceFolder)
      const external=path.join(sourceFolder,'external-native.txt'),folder=path.join(sourceFolder,'external-folder')
      mkdirSync(folder);writeFileSync(external,'native copied file');writeFileSync(path.join(folder,'child.txt'),'native copied folder')
      const destination=path.join(alpha,'transfer-target')
      writeFileSync(path.join(destination,'external-native.txt'),'existing original')
      await selectView('Editor View','editor');await click('Projects');await pick(alpha)
      await until(hasExplorerText('src'),'Native transfer project loaded')
      await openProjectFile('main.ts')
      const row=relative=>"document.querySelector("+JSON.stringify('[data-explorer-entry="'+relative+'"]')+")"
      const key=(relative,letter)=>js("(()=>{const e="+row(relative)+";e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:"+JSON.stringify(letter)+",ctrlKey:true,bubbles:true,cancelable:true}))})()")
      await key('src/main.ts','c')
      for(let i=0;i<50&&!nativeClipboardFixture.has(clipboardMarker);i++)await wait(50)
      assert.ok(nativeClipboardFixture.has(clipboardMarker),'Internal copy writes its own clipboard identity')
      await clickText('[aria-label="Project files"] button','transfer-target')
      await key('transfer-target','v')
      await untilDisk(path.join(destination,'main.ts'),'const answer = 42;','Internal copy and paste preserved')
      nativeClipboardFixture.clear();nativeClipboardFixture.set('text/uri-list',new Blob([[external,folder].map(filename=>pathToFileURL(filename).href).join('\r\n')],{type:'text/uri-list'}))
      await key('transfer-target','v')
      await untilDisk(path.join(destination,'external-native copy.txt'),'native copied file','Native Ctrl+V copied colliding file without overwrite')
      await untilDisk(path.join(destination,'external-folder','child.txt'),'native copied folder','Native Ctrl+V copied folder')
      assert.equal(readFileSync(path.join(destination,'external-native.txt'),'utf8'),'existing original')
      assert.equal(readFileSync(external,'utf8'),'native copied file')
      assert.equal(existsSync(path.join(destination,'main copy.ts')),false,'Stale internal clipboard must not intercept native clipboard')
      await until(hasExplorerText('external-native copy.txt'),'Native paste completed and Explorer refreshed')
      await wait(200)
      // The trusted main bridge resolves exact file and directory targets.
      // Intercept only Electron's final OS startDrag to avoid stealing pointer
      // control or sending files to the user's active Windows Explorer.
      const nativePayloads=[]
      win.webContents.startDrag=details=>{nativePayloads.push(details)}
      const projectId=(await js("window.tidecodeProjects.listProjects()")).value[0].id
      const capture=await js("window.tidecodeProjects.captureEntries("+JSON.stringify(projectId)+",[{path:'src/main.ts',folder:false},{path:'transfer-target',folder:true}],'drag')")
      assert.ok(capture.ok,JSON.stringify(capture))
      const started=await js("window.tidecodeProjects.startNativeDrag("+JSON.stringify(projectId)+","+JSON.stringify(capture.value.token)+")")
      assert.ok(started.ok,JSON.stringify(started))
      assert.equal(nativePayloads.length,1)
      assert.deepEqual(nativePayloads[0].files,[path.join(alpha,'src','main.ts'),destination])
      const invalid=await js("window.tidecodeProjects.startNativeDrag("+JSON.stringify(projectId)+",'stale-token')")
      assert.equal(invalid.ok,false);assert.equal(nativePayloads.length,1)
      await openProjectFile('main.ts')
      const sourceRect=await js(row('src/main.ts')+".getBoundingClientRect().toJSON()")
      const x=sourceRect.left+Math.min(45,sourceRect.width/2),y=sourceRect.top+sourceRect.height/2
      await mouse('mouseMoved',x,y)
      await mouse('mousePressed',x,y,true)
      try{
        await mouse('mouseMoved',x+24,y+5,true)
        for(let i=0;i<40&&nativePayloads.length<2;i++)await wait(50)
      }finally{await mouse('mouseReleased',x+24,y+5)}
      assert.equal(nativePayloads.length,2,'Trusted Explorer pointer gesture invokes native handoff')
      assert.deepEqual(nativePayloads[1].files,[path.join(alpha,'src','main.ts')])
      assert.deepEqual(errors,[])
      console.log('PASS: native clipboard format through Ctrl+V, stale marker arbitration, file/folder copies, collision preservation, validated native startDrag handoff')
      app.exit(0);return
    }
    if (process.argv.includes('--explorer-multi-only')) {
      const src=path.join(alpha,'src'), dest=path.join(alpha,'transfer-target')
      writeFileSync(path.join(src,'multi-a.txt'),'A');writeFileSync(path.join(src,'multi-b.txt'),'B')
      mkdirSync(path.join(src,'multi-folder'),{recursive:true});writeFileSync(path.join(src,'multi-folder','child.txt'),'C')
      await selectView('Editor View','editor');await click('Projects');await pick(alpha)
      await until(hasExplorerText('src'),'Explorer ready');await clickText('[aria-label="Project files"] button','src')
      await until(hasExplorerText('multi-b.txt'),'Fixture files loaded')
      const row=id=>`document.querySelector('[data-explorer-entry="${id}"]')`
      const press=(id,key,opts={})=>js(`(()=>{const e=${row(id)};e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},...${JSON.stringify(opts)},bubbles:true,cancelable:true}))})()`)
      const choose=(id,opts={})=>js(`(()=>{const e=${row(id)};e.focus();e.dispatchEvent(new MouseEvent('click',{...${JSON.stringify(opts)},bubbles:true,cancelable:true}))})()`)
      const selected=()=>js(`[...document.querySelectorAll('[data-explorer-entry][aria-pressed=true]')].map(e=>e.dataset.explorerEntry)`)
      if(process.argv.includes('--recycle-immediate-only')){
        await choose('src/multi-a.txt');await choose('src/multi-b.txt',{ctrlKey:true})
        const before=simulatedRecycles.length
        await press('src/multi-b.txt','Delete')
        assert.equal(await js("Boolean(document.querySelector('dialog[open]'))"),false)
        await until(`!${row('src/multi-a.txt')} && !${row('src/multi-b.txt')}`,'Two recycled files disappear without confirmation')
        assert.equal(simulatedRecycles.length-before,2)
        assert.ok(!existsSync(path.join(src,'multi-a.txt'))&&!existsSync(path.join(src,'multi-b.txt')))
        await wait(150)
        await js(`(()=>{const e=document.querySelector('[aria-label="Explorer background"]');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))})()`)
        await untilDisk(path.join(src,'multi-a.txt'),'A','First undo')
        await untilDisk(path.join(src,'multi-b.txt'),'B','Second undo')
        await until(`!!${row('src/multi-a.txt')} && !!${row('src/multi-b.txt')}`,'Undo restores selected files')
        await wait(150)
        await choose('src/multi-folder')
        await until(`!!${row('src/multi-folder/child.txt')}`,'Folder expands')
        await choose('src/multi-folder/child.txt');await choose('src/multi-folder',{ctrlKey:true})
        const folderStart=simulatedRecycles.length
        await press('src/multi-folder','Delete')
        assert.equal(await js("Boolean(document.querySelector('dialog[open]'))"),false)
        await until(`!${row('src/multi-folder')}`,'Selected folder disappears without confirmation')
        assert.equal(simulatedRecycles.length-folderStart,1)
        assert.ok(!existsSync(path.join(src,'multi-folder')))
        assert.equal(readFileSync(path.join(simulatedBin,'multi-folder','child.txt'),'utf8'),'C')
        assert.deepEqual(errors,[])
        console.log('PASS: immediate guarded batch and folder recycle; no confirmation; grouped Ctrl+Z; descendant deduplication and nested bytes')
        app.exit(0);return
      }
      await choose('src/multi-a.txt');await choose('src/multi-b.txt',{ctrlKey:true})
      assert.deepEqual(await selected(),['src/multi-a.txt','src/multi-b.txt'])
      assert.ok(!(await js(`!!document.querySelector('[data-editor-breadcrumb]')?.textContent.includes('multi-b.txt')`)),'Ctrl-click does not open the toggled file')
      await choose('src/multi-b.txt',{ctrlKey:true});assert.deepEqual(await selected(),['src/multi-a.txt'])
      await choose('src/multi-a.txt');await choose('src/multi-b.txt',{shiftKey:true});assert.deepEqual(await selected(),['src/multi-a.txt','src/multi-b.txt'])
      await press('src/multi-b.txt','Escape');assert.deepEqual(await selected(),[])
      await choose('src/multi-a.txt');await press('src/multi-a.txt','ArrowDown',{shiftKey:true});assert.deepEqual(await selected(),['src/multi-a.txt','src/multi-b.txt'])
      await press('src/multi-b.txt',' ',{ctrlKey:true});assert.deepEqual(await selected(),['src/multi-a.txt'],'Ctrl+Space toggles focused item')
      await press('src/multi-b.txt','a',{ctrlKey:true});assert.ok((await selected()).length>2 && !(await selected()).includes(''),'Ctrl+A selects visible project entries, not root')
      // Root Select All must reopen a collapsed project, select its loaded direct
      // children (without reading collapsed descendants), and paint the selection.
      const painted=id=>js(`(()=>{const e=${row(id)};return !!e&&getComputedStyle(e).backgroundColor!=='rgba(0, 0, 0, 0)'})()`)
      await choose('')
      await until(row('')+".getAttribute('aria-expanded')==='false'",'Project root is collapsed')
      await press('','a',{ctrlKey:true})
      await until(row('')+".getAttribute('aria-expanded')==='true' && "+row('src')+"?.getAttribute('aria-pressed')==='true'",'Ctrl+A reopens and selects root children')
      assert.ok((await selected()).includes('src') && (await selected()).includes('transfer-target') && !(await selected()).includes(''),'Root Select All excludes the root itself')
      assert.equal(await painted('src'),true,'Selected root child actually paints')
      // Exercise real pointer/keyboard input on the empty area of the collapsed
      // root as well; synthetic keyboard events alone cannot test native selection.
      await choose('')
      await until(row('')+".getAttribute('aria-expanded')==='false'",'Project root collapsed again')
      const blankArea=await js(`(()=>{const root=${row('')}.getBoundingClientRect(),list=document.querySelector('[aria-label="Project files"] > [data-empty]').getBoundingClientRect();return {x:list.left+list.width/2,y:Math.min(root.bottom+10,list.bottom-5)}})()`)
      await mouse('mousePressed',blankArea.x,blankArea.y,true);await mouse('mouseReleased',blankArea.x,blankArea.y)
      assert.ok(await js("document.activeElement?.getAttribute('aria-label')==='Explorer background'"),'Actual click in root blank area focuses Explorer')
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'rawKeyDown',modifiers:2,key:'a',code:'KeyA',windowsVirtualKeyCode:65})
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',modifiers:2,key:'a',code:'KeyA',windowsVirtualKeyCode:65})
      await until(row('')+".getAttribute('aria-expanded')==='true' && "+row('src')+"?.getAttribute('aria-pressed')==='true'",'Actual Ctrl+A in empty root area reopens and selects all')
      assert.equal(await painted('src'),true,'Actual blank area selection paints immediately')
      assert.equal(await js("window.getSelection()?.toString()"),'','Actual Ctrl+A does not create native text selection')
      // Open src and click another item: stale selected ids must not persist.
      await choose('src');await until(hasExplorerText('multi-b.txt'),'Fixture files reloaded')
      await choose('src/multi-a.txt');assert.deepEqual(await selected(),['src/multi-a.txt'])
      const background="document.querySelector('[aria-label=\x22Explorer background\x22]')"
      await js(`(()=>{const e=${background}.querySelector('[aria-label="Project files"] > [data-empty]');e.dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}))})()`)
      assert.equal(await js(`document.activeElement===${background}`),true,'Clicking Explorer whitespace owns keyboard focus')
      assert.deepEqual(await selected(),[],'Plain whitespace click clears selection')
      await js(`${background}.dispatchEvent(new KeyboardEvent('keydown',{key:'a',ctrlKey:true,bubbles:true,cancelable:true}))`)
      assert.ok((await selected()).length>2 && !(await selected()).includes(''),'Ctrl+A from whitespace selects visible entries')
      assert.equal(await painted('src/multi-b.txt'),true,'Blank-region focused Select All highlights files visually')
      assert.equal(await js('window.getSelection()?.toString()'),'', 'Explorer Ctrl+A does not select native page text')
      await choose('src/multi-a.txt');assert.deepEqual(await selected(),['src/multi-a.txt'],'Plain click after whitespace Select All replaces selection exactly')
      assert.equal(await painted('src/multi-b.txt'),false,'Unselected sibling loses highlight immediately')
      await press('src/multi-b.txt','Escape');await choose('src/multi-a.txt');await choose('src/multi-b.txt',{ctrlKey:true})
      await press('src/multi-b.txt','c',{ctrlKey:true});await press('transfer-target','v',{ctrlKey:true})
      await untilDisk(path.join(dest,'multi-a.txt'),'A','First copy');await untilDisk(path.join(dest,'multi-b.txt'),'B','Second copy')
      assert.equal(readFileSync(path.join(src,'multi-a.txt'),'utf8'),'A')
      await press('transfer-target','v',{ctrlKey:true});await until("document.querySelector('dialog[open]')?.textContent.includes('already exists')",'Collision is refused before copying')
      assert.equal(readFileSync(path.join(dest,'multi-a.txt'),'utf8'),'A');await clickText('dialog[open] button','OK')
      // Copy a folder independently and verify nested bytes, without opening its children.
      await choose('src/multi-folder');await press('src/multi-folder','c',{ctrlKey:true})
      const beforeFolderCopy=explorerReplyCount('transfer-entries')
      await press('transfer-target','v',{ctrlKey:true})
      await untilDisk(path.join(dest,'multi-folder','child.txt'),'C','Safe folder copy')
      assert.ok((await waitForExplorerReply('transfer-entries',beforeFolderCopy)).ok)
      // Disk publication can complete before the renderer releases the path lock.
      await wait(100)
      await choose('src/multi-a.txt');await choose('src/multi-b.txt',{ctrlKey:true})
      assert.deepEqual(await selected(),['src/multi-a.txt','src/multi-b.txt'])

      await press('src/multi-b.txt','Delete')
      assert.equal(await js("Boolean(document.querySelector('dialog[open]'))"),false,'Bulk recycle does not open a confirmation')
      await until('!('+hasExplorerText('multi-a.txt')+') && !('+hasExplorerText('multi-b.txt')+')','Both deleted rows removed')
      assert.ok(!existsSync(path.join(src,'multi-a.txt'))&&!existsSync(path.join(src,'multi-b.txt')))
      await js(`(()=>{const e=document.querySelector('[aria-label="Explorer background"]');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))})()`)
      await untilDisk(path.join(src,'multi-a.txt'),'A','First undo');await untilDisk(path.join(src,'multi-b.txt'),'B','Second undo')
      await until(hasExplorerText('multi-b.txt'),'Undo rows restored')
      await wait(100) // Wait for the undo's renderer path lock to release.
      await choose('src/multi-folder',{ctrlKey:true});await choose('src/multi-a.txt',{ctrlKey:true})
      // Select folder plus file cleanly before move to an unused directory.
      await press('src/multi-a.txt','Escape');await choose('src/multi-folder');await choose('src/multi-a.txt',{ctrlKey:true})
      mkdirSync(path.join(alpha,'multi-destination'));await until(hasExplorerText('multi-destination'),'New destination appears')
      await press('src/multi-a.txt','x',{ctrlKey:true});await press('multi-destination','v',{ctrlKey:true})
      await clickText('dialog[open] button','Move');await untilDisk(path.join(alpha,'multi-destination','multi-a.txt'),'A','File moved');await untilDisk(path.join(alpha,'multi-destination','multi-folder','child.txt'),'C','Folder moved')
      assert.ok(!existsSync(path.join(src,'multi-a.txt'))&&!existsSync(path.join(src,'multi-folder')))
      await until(`!${row('src/multi-folder')} && !${row('src/multi-a.txt')}`,'Moved source rows removed before recreating folder')
      // Immediately recycle a folder with an expanded, selected child. The parent
      // subsumes the child: exactly one native recycle operation is requested.
      mkdirSync(path.join(src,'multi-folder'),{recursive:true});writeFileSync(path.join(src,'multi-folder','child.txt'),'folder deletion')
      await until(`!!${row('src/multi-folder')}`,'Folder recreated')
      if(!await js(`${row('src/multi-folder')}?.getAttribute('aria-expanded')==='true'`))await choose('src/multi-folder')
      await until(`!!${row('src/multi-folder/child.txt')}`,'Expanded folder child')
      await choose('src/multi-folder/child.txt');await choose('src/multi-folder',{ctrlKey:true})
      assert.ok(await js(`${row('src/multi-folder')}.getAttribute('aria-expanded')==='true'`),'Ctrl-click does not toggle folder')
      const beforeRecycle=simulatedRecycles.length
      await press('src/multi-folder','Delete')
      assert.equal(await js("Boolean(document.querySelector('dialog[open]'))"),false,'Folder recycle does not open a confirmation')
      await until(`!${row('src/multi-folder')}`,'Folder deletion updates tree')
      assert.equal(simulatedRecycles.length-beforeRecycle,1);assert.ok(!existsSync(path.join(src,'multi-folder')))
      // Exercise capture/revision guard directly through the real preload.
      const projectId=(await js('window.tidecodeProjects.listProjects()')).value[0].id
      const captureBatch=async(entries,slot)=>{const result=await js(`window.tidecodeProjects.captureEntries(${JSON.stringify(projectId)},${JSON.stringify(entries)},${JSON.stringify(slot)})`);assert.ok(result.ok,JSON.stringify(result));return result.value.token}
      writeFileSync(path.join(src,'stale-a.txt'),'before');writeFileSync(path.join(src,'stale-b.txt'),'untouched')
      const entries=[{path:'src/stale-a.txt',folder:false},{path:'src/stale-b.txt',folder:false}]
      const staleCopy=await captureBatch(entries,'clipboard');writeFileSync(path.join(src,'stale-a.txt'),'changed length')
      const copied=await js(`window.tidecodeProjects.transferEntries(${JSON.stringify(projectId)},${JSON.stringify(staleCopy)},'transfer-target',false)`)
      assert.equal(copied.ok,false);assert.ok(!existsSync(path.join(dest,'stale-a.txt'))&&!existsSync(path.join(dest,'stale-b.txt')))
      const staleDelete=await captureBatch(entries,'mutation');writeFileSync(path.join(src,'stale-a.txt'),'changed twice and longer')
      const deleted=await js(`window.tidecodeProjects.recycleEntries(${JSON.stringify(projectId)},${JSON.stringify(staleDelete)})`)
      assert.equal(deleted.ok,false);assert.ok(existsSync(path.join(src,'stale-a.txt'))&&existsSync(path.join(src,'stale-b.txt')))
      // If Windows refuses a later item, stop and report exactly the successful prefix.
      writeFileSync(path.join(src,'multi-partial.txt'),'success');writeFileSync(path.join(src,'recycle-refused.txt'),'keep')
      const partial=await captureBatch([{path:'src/multi-partial.txt',folder:false},{path:'src/recycle-refused.txt',folder:false}],'mutation')
      const outcome=await js(`window.tidecodeProjects.recycleEntries(${JSON.stringify(projectId)},${JSON.stringify(partial)})`)
      assert.ok(outcome.ok && outcome.value.error && outcome.value.completed.length===1);assert.equal(outcome.value.completed[0].path,'src/multi-partial.txt')
      assert.equal(readFileSync(path.join(src,'recycle-refused.txt'),'utf8'),'keep');assert.ok(!existsSync(path.join(src,'multi-partial.txt')))
      const undoPaths=await js(`window.tidecodeProjects.listUndoEntries(${JSON.stringify(projectId)})`);assert.deepEqual(undoPaths.value,['src/multi-partial.txt'])
      const undo=await js(`window.tidecodeProjects.undoRecycleEntries(${JSON.stringify(projectId)},${JSON.stringify(undoPaths.value)})`);assert.ok(undo.ok && !undo.value.error)
      assert.equal(readFileSync(path.join(src,'multi-partial.txt'),'utf8'),'success')
      assert.deepEqual(errors,[])
      console.log('PASS: Ctrl/Shift click, Ctrl+A, Shift arrows, Escape, batch Copy, immediate Delete, grouped Undo and mixed folder/file Cut on Windows')
      app.exit(0);return
    }
    if (process.argv.includes('--explorer-undo-only')) {
      const name = 'quick-0.md'
      const source = path.join(alpha, 'src', name)
      writeFileSync(source, 'Undo restores exact bytes.\n')
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('src'), 'Explorer is ready for undo')
      await clickText('[aria-label="Project files"] button', 'src')
      await until(hasExplorerText(name), 'The file is visible before deleting')
      await contextMenu(name)
      await menuAction('Delete')
      await until('!(' + hasExplorerText(name) + ')', 'Context Delete removes the row')
      assert.ok(!existsSync(source))
      assert.ok(!await js("document.querySelector('dialog[open]')"), 'Delete has no confirmation dialog')
      const binFile = path.join(simulatedBin, name)
      assert.equal(readFileSync(binFile, 'utf8'), 'Undo restores exact bytes.\n')
      const undoKey = () => js("(" + (() => {
        const explorer = document.querySelector('[aria-label="Explorer background"]')
        explorer.focus()
        explorer.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
      }).toString() + ")()")
      writeFileSync(source, 'Do not overwrite me.')
      const attempts = explorerReplyCount('undo-recycle-entries')
      await undoKey()
      assert.match((await waitForExplorerReply('undo-recycle-entries', attempts)).value.error, /already exists/i)
      assert.ok(!await js("document.querySelector('[aria-label=\"Explorer background\"] [role=status]')"))
      assert.equal(readFileSync(source, 'utf8'), 'Do not overwrite me.')
      unlinkSync(source)
      await undoKey()
      await untilDisk(source, 'Undo restores exact bytes.\n', 'Ctrl+Z restores the deleted file')
      await until(hasExplorerText(name), 'Ctrl+Z immediately brings the restored row back')
      assert.deepEqual(errors, [])
      console.log('PASS: Context Delete without confirmation, Recycle Bin-only behavior, and Explorer Ctrl+Z restore without overwriting')
      app.exit(0)
      return
    }
    if (process.argv.includes('--explorer-inline-rename-only')) {
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('src'), 'Explorer is ready for inline rename')
      await openProjectFile('main.ts')
      await js("document.documentElement.dataset.theme = 'light'")
      const boxes = label => js("(" + (() => {
        const row = [...document.querySelectorAll('[data-explorer-entry]')].find(node => node.textContent.trim() === NAME)
        const bounds = node => {
          const { left, top, width, height } = node.getBoundingClientRect()
          return { left, top, width, height }
        }
        const input = document.querySelector('[data-inline-rename] input')
        return { row: bounds(row), label: bounds(row.lastElementChild), input: input ? bounds(input) : null }
      }).toString().replace('NAME', JSON.stringify(label)) + ')()')
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
      const samples = []
      for (const zoom of [1, 1.15, 1.25, 1.5]) {
        win.webContents.setZoomFactor(zoom)
        await wait(120)
        for (const label of ['main.ts', 'src']) {
          await js('(' + explorerRow(label) + ').scrollIntoView({block: "nearest"})')
          await wait(60)
          const read = await boxes(label)
          const before = await inkBaseline(read.label, read.row).catch(error => {
            throw new Error('Normal Rename fixture ' + label + ' at zoom ' + zoom + ': ' + JSON.stringify(read), { cause: error })
          })
          await inlineRename(label)
          await js("(() => { const input = document.querySelector('[data-inline-rename] input'); input.setSelectionRange(input.value.length, input.value.length); })()")
          const edit = await boxes(label)
          const after = await inkBaseline({ ...edit.input, width: read.label.width }, edit.row)
          assert.equal(edit.input.top, read.label.top, 'The field uses the same vertical line box')
          samples.push({ zoom, label, baselinePixels: after[1] - before[1] })
          await pressExplorerKey('Escape', 27)
        }
      }
      const drift = samples.filter(sample => Math.abs(sample.baselinePixels) > 1)
      assert.deepEqual(drift, [], 'Rename baseline drift: ' + JSON.stringify(samples))
      assert.deepEqual(errors, [])
      console.log('File and folder Rename baseline changes (physical pixels): ' + JSON.stringify(samples))
      app.exit(0)
      return
    }
    if (process.argv.includes('--deleted-file-tabs-only')) {
      const repo=path.join(temp,'DeletedTabsFixture')
      mkdirSync(path.join(repo,'src'),{recursive:true})
      const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:repo,windowsHide:true,stdio:'pipe'})
      for (const [name, text] of Object.entries({'keep.txt':'Keep me','removed.md':'# Remove preview','diff.txt':'Base diff','dirty.txt':'A dirty file','transient.txt':'Keep transient'})) {
        writeFileSync(path.join(repo,'src',name),text)
      }
      git('init');git('add','.')
      git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=NUL','commit','-m','Initial')
      writeFileSync(path.join(repo,'src','diff.txt'),'Changed diff')
      await selectView('Editor View','editor');await click('Projects');await pick(repo)
      await openProjectFile('keep.txt');await until(previewHas('Keep'),'Keep fixture loaded')
      await openProjectFile('removed.md');await until(previewHas('Remove'),'Markdown source loaded')
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      const params={key:'V',code:'KeyV',windowsVirtualKeyCode:86,modifiers:10}
      await js("document.querySelector('[data-tab-id=\"src/removed.md\"]').focus()")
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{...params,type:'rawKeyDown'})
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{...params,type:'keyUp'})
      await until("!!document.querySelector('[data-tab-id=\"markdown-preview:src/removed.md\"]')",'Opened Markdown preview')
      const projectId=(await js('window.tidecodeProjects.listProjects()')).value[0].id
      const inspected=await js('window.tidecodeProjects.inspectFiles('+JSON.stringify(projectId)+',["src/keep.txt","src/missing.txt"])')
      assert.deepEqual(inspected,{ok:true,value:{present:['src/keep.txt'],missing:['src/missing.txt']}})
      unlinkSync(path.join(repo,'src','removed.md'))
      win.webContents.send('tidecode:ai:workspace-changed',projectId,['src/removed.md'])
      await until("!document.querySelector('[data-tab-id=\"src/removed.md\"]') && !document.querySelector('[data-tab-id=\"markdown-preview:src/removed.md\"]')",'AI mutation closes source and preview')
      assert.ok(await js("!!document.querySelector('[data-tab-id=\"src/keep.txt\"]')"),'Unchanged tab stays open')
      await openProjectFile('transient.txt');await until(previewHas('transient'),'Transient fixture open')
      unlinkSync(path.join(repo,'src','transient.txt'));await wait(90)
      writeFileSync(path.join(repo,'src','transient.txt'),'Recreated safely')
      await wait(650)
      assert.ok(await js("!!document.querySelector('[data-tab-id=\"src/transient.txt\"]')"),'Short-lived absence must not close a tab')
      await openProjectFile('diff.txt');await until(previewHas('Changed'),'Git source loaded')
      await click('Source Control')
      await until("!!document.querySelector('button[aria-label=\"Preview src/diff.txt\"]')",'Git changed-file row')
      await click('Preview src/diff.txt')
      await until("!!document.querySelector('[aria-label=\"diff.txt (unstaged diff)\"]')",'Git diff opens')
      await wait(500)
      unlinkSync(path.join(repo,'src','diff.txt'))
      await until("!document.querySelector('[data-tab-id=\"src/diff.txt\"]') && !document.querySelector('[aria-label=\"diff.txt (unstaged diff)\"]')",'External watcher closes the open clean source and diff')
      await until("!!document.querySelector('button[aria-label=\"Preview src/diff.txt\"]')",'Historical deletion can be reviewed')
      await click('Preview src/diff.txt')
      await until("!!document.querySelector('[aria-label=\"diff.txt (unstaged diff)\"]')",'Reopen historical deletion diff')
      await wait(650)
      assert.ok(await js("!!document.querySelector('[aria-label=\"diff.txt (unstaged diff)\"]')"),'Deliberately opened deletion diff is preserved')
      await click('Close diff.txt (unstaged diff)')
      await selectView('Chat View','chat')
      if (!(await js("!!document.querySelector('[aria-label=\"Source Control panel\"]')"))) await click('Open side panel')
      writeFileSync(path.join(repo,'src','keep.txt'),'Changed keep')
      await until("!!document.querySelector('button[aria-label=\"Preview src/keep.txt\"]')",'Chat Git change visible')
      await click('Preview src/keep.txt')
      await until("!!document.querySelector('[aria-label=\"keep.txt (unstaged diff)\"]')",'Chat diff opens')
      await wait(500)
      unlinkSync(path.join(repo,'src','keep.txt'))
      await until("!document.querySelector('[aria-label=\"keep.txt (unstaged diff)\"]')",'Chat diff closes on confirmed external deletion')
      await selectView('Editor View','editor')
      await until("!document.querySelector('[data-tab-id=\"src/keep.txt\"]')",'File tab closed even while Editor was hidden')
      await click('Explorer')
      await openProjectFile('dirty.txt');await until(previewHas('dirty'),'Dirty fixture opened')
      delaySave=true;releaseSave=undefined
      await editMonaco('Unsaved local content')
      for(let attempt=0;!releaseSave&&attempt<70;attempt++)await wait(100)
      assert.ok(releaseSave,'Save reaches real IPC before removal')
      unlinkSync(path.join(repo,'src','dirty.txt'))
      win.webContents.send('tidecode:ai:workspace-changed',projectId,['src/dirty.txt'])
      await wait(650)
      assert.ok(await js("!!document.querySelector('[data-tab-id=\"src/dirty.txt\"]')"),'Dirty missing file keeps its tab')
      releaseSave()
      await until("document.querySelector('main [role=alert]')?.innerText.includes('removed outside')",'Missing draft retains its conflict')
      await until(previewHas('Unsaved'),'Draft stays editable')
      assert.ok(!existsSync(path.join(repo,'src','dirty.txt')))
      assert.deepEqual(errors,[])
      console.log('PASS: confirmed deleted source/preview/Git diff auto-close in both views; transient absence and dirty draft preserved, historical deletion reopens')
      app.exit(0);return
    }
    if (process.argv.includes('--explorer-quiet-refresh-only')) {
      const repo=path.join(temp,'QuietRefreshFixture')
      mkdirSync(path.join(repo,'src'),{recursive:true})
      const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:repo,windowsHide:true,stdio:'pipe'})
      const tracked=path.join(repo,'src','main.ts'), removed=path.join(repo,'src','quiet-deleted.txt')
      writeFileSync(tracked,'// initial file');writeFileSync(removed,'Delete me')
      git('init');git('add','src/main.ts','src/quiet-deleted.txt')
      git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','core.hooksPath=NUL','commit','-m','Initial')
      await selectView('Editor View','editor');await click('Projects');await pick(repo)
      await until(hasExplorerText('src'),'Explorer initial tree')
      await clickText('[aria-label="Project files"] button','src')
      await until(hasExplorerText('quiet-deleted.txt'),'Nested folder is hydrated')
      const row=id=>`document.querySelector('[data-explorer-entry="${id}"]')`
      await js(row('src/main.ts')+'.click()')
      await until(row('src/main.ts')+"?.getAttribute('aria-pressed')==='true'",'Selected source retained')
      const projectId=(await js('window.tidecodeProjects.listProjects()')).value[0].id
      await js(`(()=>{const tree=document.querySelector('[aria-label="Project files"]'),root=${row('')},folder=${row('src')},file=${row('src/main.ts')};window.quietRefreshViolations=[];window.quietRefreshCommits=0;window.quietRefreshObserver=new MutationObserver(()=>{window.quietRefreshCommits++;if(document.querySelector('[data-explorer-skeleton]')||root!==${row('')}||folder!==${row('src')}||file!==${row('src/main.ts')})window.quietRefreshViolations.push({skeleton:!!document.querySelector('[data-explorer-skeleton]'),root:root===${row('')},folder:folder===${row('src')},file:file===${row('src/main.ts')}})});window.quietRefreshObserver.observe(tree,{subtree:true,childList:true,attributes:true})})()`)
      const directoriesBefore=directoryRequests.filter(([,dir])=>dir==='src').length
      const gitBefore=sidebarGitReads
      let releaseDirectory,releaseGit
      directoryHold=new Promise(resolve=>{releaseDirectory=resolve})
      sidebarSnapshotHold=new Promise(resolve=>{releaseGit=resolve})
      writeFileSync(tracked,'// AI modified file\n')
      writeFileSync(path.join(repo,'src','quiet-created.txt'),'Created')
      unlinkSync(removed)
      // The real preload notification is the same as a Patch/Write/Delete,
      // Revert, or Redo completion. The old implementation called retry().
      win.webContents.send('tidecode:ai:workspace-changed',projectId,['src/main.ts','src/quiet-created.txt','src/quiet-deleted.txt'])
      for(let attempt=0;attempt<60&&(directoryRequests.filter(([,dir])=>dir==='src').length<=directoriesBefore||sidebarGitReads<=gitBefore);attempt++) await wait(30)
      assert.ok(directoryRequests.filter(([,dir])=>dir==='src').length>directoriesBefore,'The directory refresh was actually held')
      assert.ok(sidebarGitReads>gitBefore,'The Git refresh was actually held')
      assert.ok(await js(`!!${row('')} && !!${row('src/quiet-deleted.txt')} && !${row('src/quiet-created.txt')} && !document.querySelector('[data-explorer-skeleton]')`),'Previous tree stays painted while refreshes are delayed')
      assert.equal(await js(row('src/main.ts')+".getAttribute('aria-pressed')"),'true','Selected source remains highlighted during refresh')
      directoryHold=undefined;releaseDirectory();sidebarSnapshotHold=undefined;releaseGit()
      await until(`!!${row('src/quiet-created.txt')} && !${row('src/quiet-deleted.txt')}`,'Affected directory applies new entries only after confirmed read')
      await until(row('src/main.ts')+"?.dataset.explorerGit==='modified' && "+row('src/quiet-created.txt')+"?.dataset.explorerGit==='untracked'",'Git decorations update in place')
      assert.equal(await js(row('src/main.ts')+".getAttribute('aria-pressed')"),'true')
      // Real filesystem watcher refreshes root and nested directories without
      // a backend tool event; both should retain existing DOM rows too.
      writeFileSync(path.join(repo,'quiet-external.txt'),'External')
      await until(`!!${row('quiet-external.txt')}`,'External root create appears')
      writeFileSync(tracked,'// external edit\n')
      unlinkSync(path.join(repo,'quiet-external.txt'))
      await until(`!${row('quiet-external.txt')}`,'External root delete disappears')
      await wait(400)
      // A real watcher sees individually performed filesystem operations over
      // multiple batchDelay intervals. The same guard/release IPC as AI Revert
      // must preserve the old tree until all affected directories are ready.
      const batchPaths=['undo-root.txt','src/undo-nested.txt']
      for(const relative of batchPaths)writeFileSync(path.join(repo,relative),'Batch file')
      await until(batchPaths.map(relative=>'!!'+row(relative)).join(' && '),'Both batch files appear')
      await js(`(()=>{const rows=()=>[${batchPaths.map(relative=>'!!'+row(relative)).join(',')}];window.batchStates=[];window.batchObserver=new MutationObserver(()=>window.batchStates.push(rows()));window.batchObserver.observe(document.querySelector('[aria-label="Project files"]'),{subtree:true,childList:true,attributes:true})})()`)
      for(const redo of [false,true]){
        const id='test-rollback-'+redo
        win.webContents.send('tidecode:ai:mutation-guard',{id,projectId,paths:batchPaths,folder:true,batch:true})
        await wait(150)
        for(const relative of batchPaths){
          if(redo)writeFileSync(path.join(repo,relative),'Batch file');else unlinkSync(path.join(repo,relative))
          await wait(260)
          assert.equal(await js(batchPaths.map(relative=>redo?'!'+row(relative):'!!'+row(relative)).join(' && ')),true,'No intermediate rollback row changes')
        }
        win.webContents.send('tidecode:ai:mutation-guard-release',id)
        win.webContents.send('tidecode:ai:workspace-changed',projectId,batchPaths)
        await until(batchPaths.map(relative=>redo?'!!'+row(relative):'!'+row(relative)).join(' && '),'Entire rollback batch appears')
      }
      const states=await js('window.batchObserver.disconnect();window.batchStates')
      assert.ok(states.length>0)
      assert.ok(states.every(([root,nested])=>root===nested),'No partially removed or restored rows ever painted: '+JSON.stringify(states))
      console.log('Rollback Explorer: all rows published together across root and nested directory, both Undo and Redo')
      const commits=await js('window.quietRefreshObserver.disconnect();window.quietRefreshCommits')
      assert.ok(commits>0,'Actual directory/Git changes updated DOM')
      assert.deepEqual(await js('window.quietRefreshViolations'),[],'Hydrated root, folder and unchanged file row never remount/reskeleton')
      assert.deepEqual(errors,[])
      console.log('PASS: held directory/Git refresh, AI changed notification, and external create/edit/delete kept hydrated root and unchanged rows; '+commits+' DOM commits, no skeleton');app.exit(0);return
    }
    if (process.argv.includes('--explorer-creation-position-only')) {
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      mkdirSync(path.join(alpha,'src','existing-folder'),{recursive:true})
      await selectView('Editor View','editor');await click('Projects');await pick(alpha)
      await until(hasExplorerText('src'),'Explorer ready for creation positioning')
      await clickText('[aria-label="Project files"] button','src')
      await until(hasExplorerText('existing-folder'),'Existing sibling folder loaded')
      const row=id=>`document.querySelector('[data-explorer-entry="${id}"]')`
      const draft='document.querySelector("[data-inline-create]")'
      const geometry=el=>js(`(()=>{const e=${el},r=e.getBoundingClientRect(); return {top:r.top,left:r.left,height:r.height,label:e.querySelector('input,span:last-child')?.getBoundingClientRect().left}})()`)
      // Track frame/commit samples so a row cannot disappear or double-appear
      // temporarily while the real file is acknowledged and relisted.
      async function create(name,folder,stableSibling,delayAck=false) {
        await contextMenu('src');await menuAction(folder?'New Folder':'New File')
        await type(folder?'Folder name':'File name',name)
        const before=await geometry(draft)
        const siblingBefore=await geometry(row(stableSibling))
        const relative='src/'+name
        await js(`(()=>{window.creationFrames=[];let keySeen=false;const selector='[data-explorer-entry="'+${JSON.stringify(relative)}+'"]';function sample(){if(!keySeen)return;const pending=document.querySelector('[data-inline-create]'); const created=document.querySelector(selector);const sibling=${row(stableSibling)};window.creationFrames.push({pending:!!pending,created:!!created,top:(created??pending)?.getBoundingClientRect().top,sibling:sibling?.getBoundingClientRect().top})}const observer=new MutationObserver(sample);observer.observe(document.querySelector('[aria-label="Project files"]'),{subtree:true,childList:true,attributes:true});document.addEventListener('keydown',event=>{if(event.key==='Enter'){keySeen=true;sample()}},{capture:true,once:true});window.creationObserver=observer})()`)
        let releaseAck
        if(delayAck){creationRelistSeen=false;creationAckHold={name,promise:new Promise(resolve=>{releaseAck=resolve})}}
        await pressExplorerKey('Enter',13)
        if(delayAck){
          for(let attempt=0;attempt<100&&!creationRelistSeen;attempt++) await wait(35)
          assert.ok(creationRelistSeen,'Watcher reports the newly created path before its IPC acknowledgement')
          await wait(80)
          assert.ok(await js(`!!${draft} && !${row(relative)}`),'Early watcher listing must not duplicate the pending creation row')
          creationAckHold=undefined; releaseAck()
        }
        await until(`!!${row(relative)} && !${draft}`,'Confirmed row replaces naming slot')
        await wait(250)
        const after=await geometry(row(relative))
        const siblingAfter=await geometry(row(stableSibling))
        const frames=await js("window.creationObserver.disconnect();window.creationFrames")
        assert.ok(frames.length>1,JSON.stringify(frames))
        assert.ok(frames.every(frame=>(frame.pending!==frame.created)&&Math.abs(frame.top-before.top)<=1&&Math.abs(frame.sibling-siblingBefore.top)<=1),'Creation remains in exactly one stable slot at every DOM commit: '+JSON.stringify(frames))
        assert.ok(Math.abs(after.top-before.top)<=1&&Math.abs(after.height-before.height)<=1&&Math.abs(after.label-before.label)<=1,'Confirmed row overlays naming geometry: '+JSON.stringify({name,before,after}))
        assert.ok(Math.abs(siblingAfter.top-siblingBefore.top)<=1,'Unrelated rows do not shift on confirmation')
        assert.equal(folder?statSync(path.join(alpha,relative)).isDirectory():statSync(path.join(alpha,relative)).isFile(),true)
        return {name,before,after,frames:frames.length}
      }
      const samples=[]
      samples.push(await create('aaa-created-folder',true,'src/main.ts',true))
      samples.push(await create('000-created-folder',true,'src/main.ts'))
      samples.push(await create('zzz-created-file.txt',false,'src/main.ts',true))
      samples.push(await create('aaa-created-file.txt',false,'src/zzz-created-file.txt'))
      assert.deepEqual(errors,[])
      console.log('PASS: file/folder creation swaps stable inline row; no gap, duplicate or sibling shift '+JSON.stringify(samples));app.exit(0);return
    }
    if (process.argv.includes('--explorer-mutation-only')) {
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('src'), 'Explorer is ready for mutations')
      await clickText('[aria-label="Project files"] button', 'src')
      await until(hasExplorerText('main.ts'), 'Parent folder listing is loaded')
      const track = async (relative, key, appearing) => js("(" + ((id, input, exists) => {
        window.treeMutationTime = new Promise(resolve => {
          function onKey(event) {
            if (event.key !== input) return
            document.removeEventListener('keydown', onKey, true)
            const start = performance.now()
            const observer = new MutationObserver(() => {
              const row = document.querySelector('[data-explorer-entry="' + id + '"]')
              if (Boolean(row) !== exists) return
              observer.disconnect()
              resolve(Math.round(performance.now() - start))
            })
            observer.observe(document.body, { childList: true, subtree: true })
          }
          document.addEventListener('keydown', onKey, true)
        })
      }).toString() + ')(' + JSON.stringify(relative) + ',' + JSON.stringify(key) + ',' + appearing + ')')
      const samples = []
      let releaseDirectory
      if (process.argv.includes('--hold-directory')) directoryHold = new Promise(resolve => { releaseDirectory = resolve })
      for (let i = 0; i < 3; i++) {
        const name = 'quick-' + i + '.md'
        const relative = 'src/' + name
        const filename = path.join(alpha, relative)
        await contextMenu('src')
        await menuAction('New File')
        await type('File name', name)
        await track(relative, 'Enter', true)
        await pressExplorerKey('Enter', 13)
        await until(hasExplorerText(name), 'Confirmed creation appears without waiting for a directory relist')
        assert.equal(readFileSync(filename, 'utf8'), '')
        const createMs = await js('window.treeMutationTime')
        await js("(" + explorerRow(name) + ").focus()")
        await track(relative, 'Delete', false)
        await pressExplorerKey('Delete', 46)
        await until('!(' + hasExplorerText(name) + ')', 'Confirmed deletion disappears without waiting for a directory relist')
        assert.ok(!existsSync(filename))
        assert.ok(existsSync(path.join(simulatedBin, name)), 'The original was sent to the fixture Recycle Bin')
        samples.push({ createMs, deleteMs: await js('window.treeMutationTime') })
      }
      if (releaseDirectory) {
        assert.ok(directoryRequests.filter(([, dir]) => dir === 'src').length >= 2, 'The reconciliation read was actually blocked')
        releaseDirectory()
      }
      assert.equal(recyclePowerShellLaunches, 0, 'Create and Recycle Bin actions launch no PowerShell, even on the first delete')
      assert.deepEqual(errors, [])
      console.log('Create/Delete key to visible row change (ms, simulated Recycle Bin, no PowerShell): ' + JSON.stringify(samples))
      app.exit(0)
      return
    }
    if (process.argv.includes('--explorer-cut-only')) {
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('src'), 'Explorer is ready for Cut')
      await clickText('[aria-label="Project files"] button', 'src')
      await until(hasExplorerText('main.ts'), 'Children are visible')
      await openProjectFile('main.ts')
      await openProjectFile('folding.ts')
      await clickFileTab('main.ts')
      await until('document.querySelector("main[data-workspace-editor] .monaco-editor")?.contains(document.activeElement)',
        'Switching tabs restores the text cursor to the code editor')
      await until('getComputedStyle(' + explorerRow('main.ts') + ').backgroundColor !== "rgba(0, 0, 0, 0)"',
        'Switching tabs highlights the matching Explorer row')
      assert.ok(!(await rowSurface('main.ts')).focused, 'Tab switching does not move focus into Explorer')
      const sourcePoint = await js("(() => { const rect = document.querySelector('main[data-workspace-editor] .monaco-editor').getBoundingClientRect(); return [rect.left + rect.width / 2, rect.top + 20] })()")
      await mouse('mousePressed', ...sourcePoint, true)
      await mouse('mouseReleased', ...sourcePoint)
      assert.equal((await rowSurface('main.ts')).background, 'rgb(233, 233, 233)', 'Editor focus keeps the same gray Explorer highlight')
      await clickExplorerPoint('main.ts')
      assert.equal((await rowSurface('main.ts')).background, 'rgb(217, 233, 230)', 'Clicking the Explorer row uses the green selection')
      const outside = await js("(() => { const rect = document.querySelector('textarea[aria-label=Message]').getBoundingClientRect(); return [rect.left + rect.width / 2, rect.top + rect.height / 2] })()")
      await mouse('mousePressed', ...outside, true)
      await mouse('mouseReleased', ...outside)
      assert.equal((await rowSurface('main.ts')).background, 'rgba(0, 0, 0, 0)', 'Clicking away clears the row highlight')
      assert.equal(await js(fileTab('main.ts') + '.getAttribute("aria-pressed")'), 'true', 'Clearing the highlight leaves the tab open')
      const opacity = name => js('getComputedStyle(' + explorerRow(name) + ').opacity')
      await explorerShortcut('main.ts', 'x')
      assert.equal(await opacity('main.ts'), '0.55', 'A cut file dims')
      assert.equal(await opacity('src'), '1', 'An uncut parent remains unchanged')
      assert.ok(!await js("document.body.innerText.includes('for paste in this project')"))
      await explorerShortcut('src', 'x')
      assert.equal(await opacity('src'), '0.55', 'A cut folder dims')
      assert.equal(await opacity('main.ts'), '0.55', 'Visible descendants dim with their cut folder')
      await until(hasExplorerText('transfer-target'), 'The destination folder is visible')
      await explorerShortcut('transfer-target', 'v')
      await clickText('dialog[open] button', 'Move')
      await untilDisk(path.join(alpha, 'transfer-target/src/main.ts'), 'const answer = 42;', 'Cut and Paste moves a folder')
      assert.ok(!existsSync(path.join(alpha, 'src')))
      assert.ok(!await js("document.body.innerText.includes('Moved src to')"))
      assert.deepEqual(errors, [])
      console.log('PASS: Tab-to-editor cursor focus, matching Explorer highlight, Cut dimming, guarded folder paste, and no success notifications')
      app.exit(0)
      return
    }
    if (process.argv.includes('--explorer-git-only')) {
      const { execFileSync } = require('node:child_process')
      const repo = makeProject('ExplorerGit', 'const original = true;\n')
      mkdirSync(path.join(repo, 'src', 'a-folder'))
      writeFileSync(path.join(repo, '.gitignore'), 'ignored.md\n')
      const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' })
      git('init', '-b', 'main')
      git('add', '.')
      git('-c', 'user.name=TideCode test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
        '-c', 'core.hooksPath=NUL', 'commit', '-m', 'Initial Explorer decoration fixture')
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(repo)
      await until(hasExplorerText('src'), 'Repository Explorer opens')
      await clickText('[aria-label="Project files"] button', 'src')
      await until(hasExplorerText('main.ts'), 'The tracked file is visible')
      const row = id => 'document.querySelector(' + JSON.stringify('[data-explorer-entry="' + id + '"]') + ')'
      const hasStatus = (id, status) => row(id) + '?.dataset.explorerGit === ' + JSON.stringify(status)
      assert.ok(await js('!' + row('src/main.ts') + '?.dataset.explorerGit'))
      const newFile = path.join(repo, 'src/new.txt')
      writeFileSync(newFile, 'untracked fixture')
      await until(hasStatus('src/new.txt', 'untracked') + ' && ' + hasStatus('src', 'untracked') + ' && ' + hasStatus('', 'untracked'),
        'Untracked colors reach the new file, parent and root')
      const tracked = path.join(repo, 'src/main.ts')
      writeFileSync(tracked, 'const original = false;\n')
      await until(hasStatus('src/main.ts', 'modified') + ' && ' + hasStatus('src', 'modified') + ' && ' + hasStatus('', 'modified'),
        'Tracked modifications take priority in ancestor folders')
      const label = row('src/main.ts') + '.lastElementChild'
      await openProjectFile('main.ts')
      const tabLabel = fileTab('main.ts') + '.lastElementChild'
      await js("document.documentElement.dataset.theme = 'light'")
      assert.equal(await js('getComputedStyle(' + label + ').color'), 'rgb(138, 90, 5)')
      assert.equal(await js('getComputedStyle(' + tabLabel + ').color'), 'rgb(138, 90, 5)')
      await js("document.documentElement.dataset.theme = 'dark'")
      assert.equal(await js('getComputedStyle(' + label + ').color'), 'rgb(232, 197, 106)')
      assert.equal(await js('getComputedStyle(' + tabLabel + ').color'), 'rgb(232, 197, 106)')
      writeFileSync(tracked, 'const original = true;\n')
      unlinkSync(newFile)
      await until('!' + row('src/main.ts') + '.dataset.explorerGit && !' + row('src') + '.dataset.explorerGit && !' + row('') + '.dataset.explorerGit',
        'Reverting the last changes removes all decoration')
      writeFileSync(tracked, 'const original = false;\n')
      writeFileSync(newFile, 'untracked fixture')
      await until(hasStatus('src/main.ts', 'modified') + ' && ' + hasStatus('src/new.txt', 'untracked'), 'External commit fixture is decorated')
      // External commits update only Git metadata; no worktree file changes.
      git('add', '.')
      git('-c', 'user.name=TideCode test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
        '-c', 'core.hooksPath=NUL', 'commit', '-m', 'External change')
      await js("window.dispatchEvent(new Event('focus'))")
      await until('!' + row('src/main.ts') + '.dataset.explorerGit && !' + row('src/new.txt') + '.dataset.explorerGit && !' + row('src') + '.dataset.explorerGit && !' + row('') + '.dataset.explorerGit',
        'External commit clears Explorer colors while Source Control stays closed')
      assert.notEqual(await js('getComputedStyle(' + tabLabel + ').color'), 'rgb(232, 197, 106)', 'External commit clears open-tab color too')
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      await contextMenu('src')
      await menuAction('New File')
      await until('!!document.querySelector("[data-inline-create]")', 'The inline naming row is visible')
      const follows = (first, second) => '(' + first + '.compareDocumentPosition(' + second + ') & 4) !== 0'
      const draft = 'document.querySelector("[data-inline-create]")'
      assert.ok(await js(follows(row('src/a-folder'), draft) + ' && ' + follows(draft, row('src/main.ts'))),
        'The naming row is below folders and above the first file')
      await type('File name', 'zzz-app.md')
      await js("(" + (() => {
        window.createdColorTime = new Promise(resolve => {
          function confirm(event) {
            if (event.key !== 'Enter') return
            document.removeEventListener('keydown', confirm, true)
            const start = performance.now()
            const observer = new MutationObserver(() => {
              if (document.querySelector('[data-explorer-entry="src/zzz-app.md"]')?.dataset.explorerGit !== 'untracked') return
              observer.disconnect()
              resolve(Math.round(performance.now() - start))
            })
            observer.observe(document.body, { subtree: true, childList: true, attributes: true })
          }
          document.addEventListener('keydown', confirm, true)
        })
      }).toString() + ")()")
      await pressExplorerKey('Enter', 13)
      await until(hasStatus('src/zzz-app.md', 'untracked'), 'An app-created file receives the expedited Git color')
      assert.equal(await js('getComputedStyle(' + fileTab('zzz-app.md') + '.lastElementChild).color'),
        'rgb(139, 214, 161)', 'A new file tab inherits the same untracked color as its Explorer row')
      await until('document.querySelector("main .monaco-editor")?.contains(document.activeElement)',
        'The editor accepts keyboard input after confirming the new file name')
      assert.ok(await js(follows(row('src/a-folder'), row('src/zzz-app.md')) + ' && ' +
        follows(row('src/zzz-app.md'), row('src/main.ts'))), 'The confirmed new file occupies the first file position')
      console.log('In-app creation to validated Git color: ' + await js('window.createdColorTime') + ' ms')
      await contextMenu('src')
      await menuAction('New File')
      await type('File name', 'ignored.md')
      const completed = sidebarGitCompleted
      await pressExplorerKey('Enter', 13)
      await until(hasExplorerText('ignored.md'), 'Ignored file is still created and shown')
      for (let attempt = 0; attempt < 50 && sidebarGitCompleted <= completed; attempt++) await wait(50)
      assert.ok(sidebarGitCompleted > completed, 'A Git refresh completed after creating the ignored file')
      assert.ok(!await js(row('src/ignored.md') + '.dataset.explorerGit'), 'Ignored files are never guessed green')
      assert.ok(!await js('!!document.querySelector("section[aria-label=\\"Source Control\\"]")'))
      assert.deepEqual(errors, [])
      console.log('PASS: Explorer updates clean, modified and untracked names live, rolls up folder priority and matches V1 colors in both themes')
      app.exit(0)
      return
    }
    if (process.argv.includes('--explorer-drop-only')) {
      const rendererUrl = win.webContents.getURL()
      const outside = path.join(temp, 'outside-drop')
      const folder = path.join(outside, 'dropped-folder')
      const source = path.join(outside, 'dropped.txt')
      mkdirSync(path.join(folder, 'nested'), { recursive: true })
      writeFileSync(source, 'outside file')
      writeFileSync(path.join(folder, 'nested', 'child.txt'), 'outside folder')
      writeFileSync(path.join(alpha, 'transfer-target/dropped.txt'), 'keep existing')
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('transfer-target'), 'Explorer is ready for file drops')
      await clickText('[aria-label="Project files"] button', 'transfer-target')
      await until(hasExplorerText('dropped.txt'), 'Destination folder is expanded with an existing child')
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      const nativeDrop = async (selector, files, root) => {
        const point = await js('(() => { const box = document.querySelector(' + JSON.stringify(selector) +
          ').getBoundingClientRect(); return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) } })()')
        const data = { items: [], files, dragOperationsMask: 1 }
        const dispatch = type => win.webContents.debugger.sendCommand('Input.dispatchDragEvent', { type, ...point, data })
        const row = 'document.querySelector(' + JSON.stringify(selector) + ')'
        const highlighted = root ? '!!document.querySelector("[data-root-drop-target]")' : row + '.className.includes("dropTarget")'
        await dispatch('dragEnter')
        // Windows sends recurring native drag-over updates. Replay them here so
        // a finished copy can release its transfer slot before the next drop.
        for (let attempt = 0; attempt < 30 && !await js(highlighted); attempt++) {
          await dispatch('dragOver')
          await wait(50)
        }
        assert.ok(await js(highlighted), 'Expected a drop highlight for ' + selector)
        if (!root) {
          assert.ok(await js(row + '.getBoundingClientRect().width === ' + row + '.parentElement.getBoundingClientRect().width'))
          const child = 'document.querySelector("[data-explorer-entry=\\"transfer-target/dropped.txt\\"]")'
          assert.ok(await js(child + '.className.includes("dropTarget")'))
          assert.equal(await js('getComputedStyle(' + row + ').backgroundColor'),
            await js('getComputedStyle(' + child + ').backgroundColor'))
        }
        await dispatch('drop')
      }
      await nativeDrop('[data-explorer-entry="transfer-target"]', [source, folder], false)
      await untilDisk(path.join(alpha, 'transfer-target/dropped copy.txt'), 'outside file', 'Outside file copied without replacing the existing file')
      await untilDisk(path.join(alpha, 'transfer-target/dropped-folder/nested/child.txt'), 'outside folder', 'Outside folder copied recursively')
      assert.equal(readFileSync(path.join(alpha, 'transfer-target/dropped.txt'), 'utf8'), 'keep existing')
      assert.equal(readFileSync(source, 'utf8'), 'outside file', 'The dropped source was not moved')
      await until(hasExplorerText('dropped copy.txt'), 'The imported file is visible in its destination folder')
      await nativeDrop('[data-explorer-entry=""]', [source], true)
      await untilDisk(path.join(alpha, 'dropped.txt'), 'outside file', 'Outside file copied into the project root')
      await until(hasExplorerText('dropped.txt'), 'The root tree refreshes after importing')
      await openProjectFile('move-me.txt')
      await js("(" + (() => {
        const source = document.querySelector('[data-explorer-entry="src/move-me.txt"]')
        const background = document.querySelector('[aria-label="Explorer background"]')
        const transfer = new DataTransfer()
        const drag = (target, type) => target.dispatchEvent(new DragEvent(type, {
          dataTransfer: transfer, bubbles: true, cancelable: true,
        }))
        drag(source, 'dragstart')
        drag(background, 'dragover')
        drag(background, 'drop')
        drag(source, 'dragend')
      }).toString() + ")()")
      await untilDisk(path.join(alpha, 'move-me.txt'), 'drag destination fixture', 'Internal file moved to the project root from the blank area')
      assert.ok(!existsSync(path.join(alpha, 'src/move-me.txt')))
      assert.ok(!await js("document.querySelector('dialog[open]')"))
      assert.ok(!await js("document.body.innerText.includes('Moved move-me.txt')"))
      assert.equal((await js("window.tidecodeProjects.importDroppedEntries(" +
        JSON.stringify(await js("window.tidecodeProjects.listProjects().then(result => result.value[0].id)")) +
        ", '', [new File(['synthetic'], 'synthetic.txt')])")).ok, false)
      assert.ok(!existsSync(path.join(alpha, 'synthetic.txt')))
      assert.equal(win.webContents.getURL(), rendererUrl)
      assert.deepEqual(errors, [])
      console.log('PASS: Native external files/folders, duplicate copies, no prompts, full-width folder target and root drops')
      app.exit(0)
      return
    }
    if (process.argv.includes('--explorer-image-selection-only')) {
      const photos=path.join(alpha,'photos')
      mkdirSync(photos)
      const pixels=nativeImage.createFromBitmap(Buffer.alloc(64*64*4,255),{width:64,height:64})
      for(const name of ['a.png','b.jpg','c.png'])writeFileSync(path.join(photos,name),name.endsWith('.jpg')?pixels.toJPEG(90):pixels.toPNG())
      await selectView('Editor View','editor');await click('Projects');await pick(alpha)
      await until(hasExplorerText('photos'),'Photos folder appears')
      await clickExplorerPoint('photos')
      await until(hasExplorerText('a.png'),'Photo rows visible')
      const checkImage=name=>`document.querySelector('[aria-label="Image preview"] img[alt="${name}"]')?.naturalWidth>0`
      const checkSelected=async name=>{
        const surface=await rowSurface(name)
        assert.equal(surface.currentFile,'true','Image is selected: '+name)
        assert.equal(surface.focused,true,'Opening image must not steal Explorer focus: '+name)
        assert.notEqual(surface.background,'rgba(0, 0, 0, 0)','Selected image row must paint: '+name)
      }
      for(const name of ['a.png','b.jpg','a.png','c.png','b.jpg']){
        await clickExplorerPoint(name)
        await until(checkImage(name),'Image preview has loaded: '+name)
        await checkSelected(name)
      }
      const canvas='[aria-label="image canvas; scroll to pan"]'
      const point=await js(`(()=>{const r=document.querySelector('${canvas}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`)
      await mouse('mousePressed',...point,true);await mouse('mouseReleased',...point)
      await until('getComputedStyle('+explorerRow('b.jpg')+').backgroundColor==="rgb(233, 233, 233)"','Focused viewer uses the same gray highlight as the code editor')
      assert.equal((await rowSurface('b.jpg')).focused,false,'Viewer focus remains on the canvas')
      await js(`document.querySelector('${canvas}').focus()`)
      await pressExplorerKey('ArrowRight',39)
      await until(checkImage('c.png'),'Focused image canvas still supports arrow navigation')
      assert.equal((await rowSurface('c.png')).background,'rgb(233, 233, 233)','Gray selection tracks the displayed image rather than the original tab')
      assert.equal((await rowSurface('b.jpg')).background,'rgba(0, 0, 0, 0)','Prior image loses highlight')
      await js("document.documentElement.dataset.theme='dark'")
      assert.equal((await rowSurface('c.png')).background,'rgb(48, 48, 48)','Dark theme uses editor gray too')
      const outside=await js(`(()=>{const r=document.querySelector('textarea[aria-label="Message"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`)
      await mouse('mousePressed',...outside,true);await mouse('mouseReleased',...outside)
      await until('getComputedStyle('+explorerRow('c.png')+').backgroundColor==="rgba(0, 0, 0, 0)"','Clicking outside viewer clears the gray highlight')
      await js("document.documentElement.dataset.theme='light'")
      await clickExplorerPoint('a.png')
      await until(checkImage('a.png'),'Clicking a row again opens its image')
      await checkSelected('a.png')
      await openProjectFile('preview.svg')
      await until(previewHas('fixture-svg-shape'),'SVG source opens')
      await js(`document.querySelector('[data-tab-id="src/preview.svg"]').focus()`)
      const shortcut={key:'V',code:'KeyV',windowsVirtualKeyCode:86,modifiers:10}
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{...shortcut,type:'rawKeyDown'})
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{...shortcut,type:'keyUp'})
      await until('!!document.querySelector(\'[aria-label="SVG preview"] img\')','SVG viewer is open')
      const svgCanvas=await js(`(()=>{const r=document.querySelector('[aria-label="SVG canvas; scroll to pan"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`)
      await mouse('mousePressed',...svgCanvas,true);await mouse('mouseReleased',...svgCanvas)
      await until('getComputedStyle('+explorerRow('preview.svg')+').backgroundColor==="rgb(233, 233, 233)"','SVG viewer shares editor gray')
      await pressExplorerKey('ArrowRight',39)
      await until('!!document.querySelector(\'[aria-label="SVG preview"] img[alt="second.svg"]\')','SVG gallery advances')
      assert.equal((await rowSurface('second.svg')).background,'rgb(233, 233, 233)','SVG gallery highlight follows its displayed file')
      assert.deepEqual(errors,[])
      console.log('PASS: cold and warm raster selections stay highlighted, viewer focus and paging mirror editor gray; clicking away clears')
      app.exit(0);return
    }
    if (process.argv.includes('--image-pager-only')) {
      await js(`(() => { const now=Date.now.bind(Date), later=window.setTimeout.bind(window); let offset=0; Date.now=()=>now()+offset; window.advanceRetentionClock=()=>{offset+=300100}; window.setTimeout=(callback,delay,...args)=>later(callback,delay>=290000&&delay<=300000?80:delay,...args) })()`)
      const photos = path.join(alpha, 'photos')
      mkdirSync(path.join(photos, 'nested'), { recursive: true })
      // The first image must fit below 100%; a tiny fixture hides the
      // initial readout regression.
      const largePhoto = nativeImage.createFromBitmap(Buffer.alloc(1600 * 1200 * 4, 255), { width: 1600, height: 1200 }).toPNG()
      writeFileSync(path.join(photos, 'a.png'), largePhoto)
      writeFileSync(path.join(photos, 'b.apng'), imageFixture)
      writeFileSync(path.join(photos, 'ignore.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
      writeFileSync(path.join(photos, 'notes.txt'), 'not an image')
      writeFileSync(path.join(photos, 'nested', 'ignore.png'), imageFixture)
      writeFileSync(path.join(alpha, 'outside.png'), imageFixture)
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await until(hasExplorerText('photos'), 'Project lists the photo folder')
      await clickText('[aria-label="Project files"] button', 'photos')
      await until(hasExplorerText('a.png'), 'Photos are visible in Explorer')
      const zoomReadout = '[aria-label="Image preview"] [data-diagram-zoom]'
      await js(`(() => {
        window.initialImageZoomFrames = []
        let active = true
        window.stopInitialImageZoom = () => { active = false }
        function sample() {
          if (!active) return
          const readout = document.querySelector('${zoomReadout}')
          if (readout) window.initialImageZoomFrames.push(readout.textContent)
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })()`)
      let pendingZoomWidth
      let releaseImage
      holdImage = new Promise(resolve => { releaseImage = resolve })
      try {
        await clickText('[aria-label="Project files"] button', 'a.png')
        await until(`Boolean(document.querySelector('[aria-label="Image preview"] [aria-busy="true"]'))`, 'Image is still loading')
        assert.ok(await js(`!document.querySelector('[aria-label="Image preview"]').textContent.includes('Loading image') &&
          !document.querySelector('[aria-label="Image preview"] img')`), 'Pending raster preview stays quiet')
        assert.equal(await js(`document.querySelector('${zoomReadout}').textContent`), '', 'Pending image zoom is blank until measured')
        pendingZoomWidth = await js(`document.querySelector('${zoomReadout}').getBoundingClientRect().width`)
      } finally {
        holdImage = undefined
        releaseImage()
      }
      const pager = '[aria-label="image navigation"]'
      const checkImage = name => `document.querySelector('[aria-label="Image preview"] img[alt="${name}"]')?.naturalWidth > 0`
      await until(checkImage('a.png'), 'Raster opens in its existing preview tab')
      const imageWidth = () => js(`parseFloat(document.querySelector('[aria-label="Image preview"] img').style.width)`)
      const fitWidth = await imageWidth()
      await until(`document.querySelector('${zoomReadout}').textContent === Math.round(parseFloat(document.querySelector('[aria-label="Image preview"] img').style.width) / 1600 * 100) + '%'`, 'Readout matches the fitted image')
      assert.equal(await js(`document.querySelector('${zoomReadout}').getBoundingClientRect().width`), pendingZoomWidth, 'Zoom readout stays the same width')
      assert.ok(fitWidth < 1600, 'Large image fits below 100%')
      await wait(80)
      const initialImageZoomFrames = await js('window.stopInitialImageZoom(); window.initialImageZoomFrames')
      assert.ok(initialImageZoomFrames.some(value => /%$/.test(value)), 'Painted frame samples include the real percentage')
      assert.ok(!initialImageZoomFrames.includes('100%'), 'Large image never paints a false 100% zoom')
      await click('Zoom in')
      await until(`parseFloat(document.querySelector('[aria-label="Image preview"] img').style.width) > ${fitWidth}`, 'Raster reuses zoom controls')
      const viewport = '[aria-label="image canvas; scroll to pan"]'
      const frame = await js(`document.querySelector(${JSON.stringify(viewport)}).getBoundingClientRect().toJSON()`)
      const leftBefore = await js(`document.querySelector('[aria-label="Image preview"] img').getBoundingClientRect().left`)
      await dragMouse(frame.left + frame.width / 2, frame.top + frame.height / 2, 40, 0)
      const leftAfter = await js(`document.querySelector('[aria-label="Image preview"] img').getBoundingClientRect().left`)
      assert.ok(leftAfter > leftBefore, 'Dragging pans the raster image')
      await click('Zoom out')
      await click('Fit and center')
      assert.equal(await imageWidth(), fitWidth)
      await until(`document.querySelector('${pager} output')?.textContent.trim() === '1 / 2'`, 'Pager excludes SVG, text, nested and outside files')
      assert.equal(await js(`getComputedStyle(document.querySelector('${pager} button')).borderTopLeftRadius`), '10px')
      assert.equal(await js('document.querySelector(\'[aria-label="Previous image"]\').disabled'), true)
      const nextImageButton = await js(`document.querySelector('[aria-label="Next image"]').getBoundingClientRect().toJSON()`)
      const nextImageX = nextImageButton.left + nextImageButton.width / 2
      const nextImageY = nextImageButton.top + nextImageButton.height / 2
      await js(`void (window.rasterPager = document.querySelector('${pager}'))`)
      holdImage = new Promise(resolve => { releaseImage = resolve })
      try {
        await mouse('mousePressed', nextImageX, nextImageY, true)
        await mouse('mouseReleased', nextImageX, nextImageY)
        await until(`document.querySelector('${pager} output')?.textContent.trim() === '2 / 2'`, 'Pager updates during a delayed read')
        assert.ok(await js(checkImage('a.png')), 'The previous image stays visible until its replacement is decoded')
        assert.ok(await js(`window.rasterPager === document.querySelector('${pager}')`), 'Pager does not remount')
      } finally {
        holdImage = undefined
        releaseImage()
      }
      await until(checkImage('b.apng'), 'Next loads the sibling image')
      assert.equal(await js(`document.querySelector('[data-tab-id="photos/a.png"]').textContent.trim()`), 'b.apng')
      assert.equal(await js(`[...document.querySelectorAll('[data-editor-breadcrumb] button')].at(-1).textContent`), 'b.apng')
      assert.equal(await js(`document.querySelector('${pager} output').textContent.trim()`), '2 / 2')
      assert.equal(await js('document.querySelector(\'[aria-label="Next image"]\').disabled'), true)
      assert.deepEqual(await js(`[...document.querySelectorAll('[aria-label="Open files"] [data-tab-id]')].map(tab => tab.dataset.tabId)`), ['photos/a.png'])
      assert.equal(await js(`document.activeElement === document.querySelector('${pager}')`), true,
        'Focus stays in the pager when Next becomes disabled')
      await js(`document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {key:'ArrowLeft',bubbles:true,cancelable:true}))`)
      await until(checkImage('a.png'), 'Left returns to the original image')
      await clickText('[aria-label="Project files"] button', 'outside.png')
      await until(checkImage('outside.png'), 'The separate folder opens independently')
      assert.equal(await js(`Boolean(document.querySelector('${pager}'))`), false)
      await openProjectFile('bad.png')
      await until(`document.querySelector('[aria-label="Image preview"] [role="alert"]')?.textContent.includes('does not match')`,
        'Opening an invalid image still displays an error')
      await js(`document.querySelector('[data-tab-id="photos/a.png"]').click()`)
      await until(checkImage('a.png'), 'Returning to the visited raster tab is warm')
      await click('Zoom in')
      await wait(200)
      const rememberedWidth = await imageWidth()
      const rememberedCanvas = await js(`document.querySelector('[aria-label="image canvas; scroll to pan"]').getBoundingClientRect().toJSON()`)
      await dragMouse(rememberedCanvas.x+rememberedCanvas.width/2, rememberedCanvas.y+rememberedCanvas.height/2, 35, 0)
      const rememberedLeft = await js(`document.querySelector('[aria-label="Image preview"] img').getBoundingClientRect().left`)
      await js(`void(window.oldRaster = document.querySelector('[aria-label="Image preview"]'))`)
      await js(`document.querySelector('[data-tab-id="outside.png"]').click()`)
      await until(checkImage('outside.png'), 'Another raster tab stays visible')
      assert.ok(await js('window.oldRaster.isConnected'), 'Previous raster stays mounted while warm')
      await js('window.advanceRetentionClock()')
      await until('!window.oldRaster.isConnected', 'Inactive raster releases its rendered resource')
      assert.ok(await js(`!!document.querySelector('[data-tab-id="photos/a.png"]')`), 'Raster tab label survives expiry')
      await js(`document.querySelector('[data-tab-id="photos/a.png"]').click()`)
      await until(checkImage('a.png'), 'Expired raster reopens')
      await until(`Math.abs(parseFloat(document.querySelector('[aria-label="Image preview"] img').style.width)-${rememberedWidth})<1 && Math.abs(document.querySelector('[aria-label="Image preview"] img').getBoundingClientRect().left-${rememberedLeft})<2`, 'Expired raster restores zoom and pan')
      assert.ok(await js(`document.querySelector('[aria-label="Image preview"]') !== window.oldRaster`), 'Cold raster creates a new viewer')
      console.log('PASS: Raster paging, warm cache, expiry, and restored camera')
      return
    }
    if (process.argv.includes('--viewer-radius-only')) {
      const radius = selector => js(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).borderTopLeftRadius`)
      const checkPagerCenter = selector => js(`(() => {
        const pager = document.querySelector(${JSON.stringify(selector)})
        const count = pager.querySelector('output')
        const a = count.getBoundingClientRect()
        const b = pager.querySelector('button').getBoundingClientRect()
        return getComputedStyle(count).textBoxTrim === 'trim-both' &&
          Math.abs((a.top + a.bottom) - (b.top + b.bottom)) <= 1
      })()`)
      await click('New chat')
      await chooseNewThreadProject()
      await type('Message', 'Diagram preview corners')
      await click('Send message')
      const expand = 'button[aria-label="Expand diagram"]'
      await until(`Boolean(document.querySelector(${JSON.stringify(expand)}))`, 'Chat renders a diagram')
      assert.equal(await radius('[aria-label="Assistant"] button[aria-label="Zoom in"]'), '8px')
      await js(`document.querySelector(${JSON.stringify(expand)}).click()`)
      await until(`Boolean(document.querySelector('dialog[open] [data-diagram-gallery-navigation]'))`, 'Expanded diagram shows pagination')
      assert.equal(await radius('dialog[open] button[aria-label="Zoom in"]'), '10px')
      assert.equal(await radius('dialog[open] [data-diagram-gallery-navigation] button'), '10px')
      assert.ok(await checkPagerCenter('dialog[open] [data-diagram-gallery-navigation]'))
      await closeDialog()
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await openProjectFile('preview.svg')
      await until(previewHas('fixture-svg-shape'), 'SVG source opens')
      await js(`document.querySelector('[data-tab-id="src/preview.svg"]').focus()`)
      if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
      const params = { key: 'V', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 10 }
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' })
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'keyUp' })
      await until(`Boolean(document.querySelector('[aria-label="SVG navigation"] button'))`, 'SVG preview shows its folder pager')
      assert.equal(await radius('[aria-label="SVG preview"] button[aria-label="Zoom in"]'), '10px')
      assert.equal(await radius('[aria-label="SVG navigation"] button'), '10px')
      assert.ok(await checkPagerCenter('[aria-label="SVG navigation"]'))
      const focusAppearance = await js(`(() => {
        const canvas = document.querySelector('[aria-label="SVG canvas; scroll to pan"]')
        document.documentElement.dataset.ssInput = 'keyboard'
        canvas.focus()
        const outline = getComputedStyle(canvas)
        return [getComputedStyle(canvas, '::after').content, outline.outlineStyle, parseFloat(outline.outlineWidth) > 0]
      })()`)
      assert.deepEqual(focusAppearance, ['none', 'solid', true], 'Keyboard focus uses an outline, not a gray dot')
      assert.ok(await js(`[...document.querySelector('[aria-label="SVG preview"]').children].every(child => child.textContent.trim() !== 'SVG')`))
      releasePreview = undefined
      delayPreview = true
      try {
        await click('Next SVG')
        await until(`[...document.querySelectorAll('[data-editor-breadcrumb] button')].at(-1)?.textContent === 'second.svg'`,
          'SVG breadcrumb follows the active page')
        assert.ok(await js(`Boolean(document.querySelector('[aria-label="SVG preview"] [aria-busy="true"]')) &&
          !document.querySelector('[aria-label="SVG preview"]').textContent.includes('Loading SVG')`))
        assert.equal(await js(`document.querySelector('[aria-label="SVG preview"] img')?.alt`), 'preview.svg')
        for (let attempt = 0; !releasePreview && attempt < 30; attempt++) await wait(50)
        assert.ok(releasePreview, 'The sibling SVG read is pending')
      } finally {
        delayPreview = false
        releasePreview?.()
      }
      await until(`document.querySelector('[aria-label="SVG preview"] img')?.naturalWidth === 22`, 'The sibling SVG appears')
      assert.ok(await js(`Boolean(document.querySelector('[aria-label="second.svg (Preview)"][aria-pressed="true"] .lucide-eye'))`))
      releasePreview = undefined
      delayPreview = true
      try {
        await openProjectFile('main.ts')
        await until(`Boolean(document.querySelector('[data-source-loading]'))`, 'Cold source tab shows the editor shell')
        assert.equal(await js(`document.querySelector('[data-source-loading]').textContent`), '', 'The shell does not paint a stray glyph')
        for (let attempt = 0; !releasePreview && attempt < 30; attempt++) await wait(50)
        assert.ok(releasePreview, 'The code file read is pending')
      } finally {
        delayPreview = false
        releasePreview?.()
      }
      await until(previewHas('answer'), 'The new tab still shows its code')
      assert.ok(await js(`[...document.querySelectorAll('main .line-numbers')].some(line => line.textContent === '1')`))
      await openProjectFile('preview.md')
      await until(previewHas('Preview'), 'Markdown source opens')
      const markdownStatus = 'footer[aria-label="Editor status"] [data-editor-status-language]'
      await until(`document.querySelector('${markdownStatus}')?.textContent === 'Markdown'`, 'Markdown status appears')
      await js(`void (window.originalMarkdownStatus = document.querySelector('${markdownStatus}'))`)
      releasePreview = undefined
      delayPreview = true
      try {
        await openProjectFile(longBreadcrumbName)
        await until(`Boolean(document.querySelector('main [data-source-loading]'))`, 'The other Markdown source is still being read')
        assert.ok(await js(`document.querySelector('${markdownStatus}') === window.originalMarkdownStatus &&
          window.originalMarkdownStatus.textContent === 'Markdown'`), 'Markdown status stays mounted during the tab switch')
        for (let attempt = 0; !releasePreview && attempt < 30; attempt++) await wait(50)
        assert.ok(releasePreview, 'The second Markdown read is held for the status check')
      } finally {
        delayPreview = false
        releasePreview?.()
      }
      await until(previewHas('Long'), 'The second Markdown source finishes opening')
      for (const [tabId, marker] of [['src/preview.md', 'Preview'], ['src/' + longBreadcrumbName, 'Long']]) {
        const paint = await js(`(() => {
          const tab = [...document.querySelectorAll('[data-tab-id]')].find(button => button.dataset.tabId === ${JSON.stringify(tabId)})
          tab.click()
          return new Promise(resolve => requestAnimationFrame(() => resolve({
            ready: Boolean(document.querySelector('main [data-code-editor][data-ready="true"]')),
            text: document.querySelector('main .monaco-editor .view-lines')?.textContent.includes(${JSON.stringify(marker)}) ?? false,
            loading: Boolean(document.querySelector('main [data-source-loading]')),
          })))
        })()`)
        assert.deepEqual(paint, { ready: true, text: true, loading: false },
          'The first frame after switching to a warm Markdown tab shows its own content')
      }
      await click('Close ' + longBreadcrumbName)
      await until(previewHas('Preview'), 'The first Markdown tab returns')
      assert.ok(await js(`document.querySelector('${markdownStatus}') === window.originalMarkdownStatus`))
      await js(`document.querySelector('[aria-label="Open files"]').style.maxWidth = '180px'`)
      assert.ok(await js(`![...document.querySelectorAll('[data-editor-breadcrumb] button')].some(button => button.textContent.trim() === 'Preview')`))
      await js(`document.querySelector('[data-tab-id="src/preview.md"]').focus()`)
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' })
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'keyUp' })
      await until(`Boolean(document.querySelector('[aria-label="Markdown preview"] h1'))`, 'Markdown renders in a preview tab')
      assert.ok(await js(`document.querySelector('${markdownStatus}') === window.originalMarkdownStatus &&
        window.originalMarkdownStatus.textContent === ''`), 'A preview leaves the same footer field mounted without a source-language label')
      const mdSourceTab = '[data-tab-id="src/preview.md"]'
      const mdPreviewTab = '[data-tab-id="markdown-preview:src/preview.md"]'
      assert.ok(await js(`Boolean(document.querySelector('${mdSourceTab}') &&
        document.querySelector('${mdPreviewTab}[aria-pressed="true"] .lucide-eye'))`))
      assert.ok(await js(`(() => {
        const preview = document.querySelector('[aria-label="Markdown preview"]')
        const fade = getComputedStyle(preview)
        const tab = document.querySelector('${mdPreviewTab}').closest('[data-active]')
        const strip = tab.closest('[aria-label="Open files"]')
        const a = tab.getBoundingClientRect()
        const b = strip.getBoundingClientRect()
        return strip.scrollLeft > 0 && a.left >= b.left - 1 && a.right <= b.right + 1 &&
          document.activeElement === preview && preview.hasAttribute('data-workspace-edge-fade') &&
          fade.pointerEvents !== 'none' && fade.animationTimeline.includes('scroll')
      })()`), 'Opening Markdown reveals the whole active tab without stealing preview focus, and keeps its fade transparent to input')
      assert.ok(await js(`![...document.querySelectorAll('main button')].some(button => button.textContent.trim() === 'Source')`))
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' })
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'keyUp' })
      await until(`Boolean(document.querySelector('${mdSourceTab}[aria-pressed="true"]'))`, 'Shortcut returns to the original tab')
      await click('preview.md (Preview)')
      await until(`document.querySelectorAll('[data-tab-id^="markdown-preview:"]').length === 1 &&
        Boolean(document.querySelector('${mdPreviewTab}[aria-pressed="true"]'))`, 'Returning to preview reuses its tab')
      await click('Close preview.md (Preview)')
      await until(`Boolean(document.querySelector('${mdSourceTab}[aria-pressed="true"]')) &&
        !document.querySelector('${mdPreviewTab}')`, 'Closing preview leaves the Markdown source tab open')
      await openProjectFile('binary.dat')
      await until("document.querySelector('main').innerText.includes('not supported as a text preview')", 'Unsupported preview reports the real error')
      releasePreview = undefined
      delayPreview = true
      try {
        await openProjectFile('another-binary.dat')
        await until("Boolean(document.querySelector('main [data-source-loading]'))", 'Second unsupported file is still being read')
        assert.ok(await js(`document.querySelector('${markdownStatus}') === window.originalMarkdownStatus &&
          window.originalMarkdownStatus.textContent === ''`), 'Unsupported tabs never paint a provisional language label')
        for (let attempt = 0; !releasePreview && attempt < 30; attempt++) await wait(50)
        assert.ok(releasePreview)
      } finally {
        delayPreview = false
        releasePreview?.()
      }
      await until("document.querySelector('main').innerText.includes('not supported as a text preview')", 'Second unsupported preview reports the error')
      await openProjectFile('large.txt')
      await until(`Boolean(document.querySelector('main [data-code-editor][data-read-only="true"]')) &&
        (${previewHas('largePreviewStartsHere')})`, 'The editor displays the large file in read-only mode')
      assert.ok(await js("document.querySelector('main').innerText.includes('Large text preview is read-only')"))
      console.log('PASS: Viewer controls, warm Markdown frames, stable editor status and large text previews')
      return
    }
    if (process.argv.includes('--code-wrap-only')) {
      await click('New chat')
      await chooseNewThreadProject()
      await type('Message', 'Code wrap test')
      await click('Send message')
      const block = 'document.querySelector(\'[aria-label="Assistant"] [data-code-block]\')'
      await until(`Boolean(${block})`, 'Chat renders a code block')
      await js(`${block}.scrollIntoView({ block: 'center' })`)
      await until(`Boolean(${block}?.querySelector('[data-viewer-status="ready"]'))`, 'Chat code viewer mounts')
      assert.equal(await js(`(() => {
        const wrap = ${block}.querySelector('button[aria-label="Word wrap"]').getBoundingClientRect()
        const copy = ${block}.querySelector('button[aria-label="Copy code"]').getBoundingClientRect()
        return copy.left - wrap.right
      })()`), 2, 'Code block actions have a compact 2px gap')
      await js(`${block}.style.width = '175px'`)
      await wait(250)
      const lines = () => js(`${block}.querySelectorAll('.view-line').length`)
      assert.equal(await js(`getComputedStyle(${block}.querySelector('button[aria-label="Copy code"]')).borderRadius`), '8px')
      assert.equal(await js(`getComputedStyle(document.querySelector('button[aria-label="Send message"]')).borderRadius`), '50%')
      const normal = await lines()
      await js(`${block}.querySelector('button[aria-label="Word wrap"]').click()`)
      await until(`${block}.querySelectorAll('.view-line').length > ${normal}`, 'Long lines wrap in Monaco')
      assert.equal(await js(`${block}.querySelector('button[aria-label="Word wrap"]').getAttribute('aria-pressed')`), 'true')
      for (const [theme, fill] of [['light', 'rgb(222, 222, 222)'], ['dark', 'rgb(59, 59, 59)']]) {
        await js(`document.documentElement.setAttribute('data-theme', '${theme}')`)
        await until(`getComputedStyle(${block}.querySelector('button[aria-label="Word wrap"]')).backgroundColor === '${fill}'`,
          'Word Wrap uses the Match Case active fill in ' + theme)
        assert.equal(await js(`getComputedStyle(${block}.querySelector('button[aria-label="Word wrap"]')).borderRadius`), '8px')
      }
      await js(`${block}.querySelector('button[aria-label="Word wrap"]').click()`)
      await until(`${block}.querySelectorAll('.view-line').length === ${normal}`, 'Turning wrap off restores original lines')
      console.log('PASS: Code block word wrap toggles in the Windows chat viewer')
      return
    }
    if (process.argv.includes('--rename-title-only')) {
      await click('New chat')
      await chooseNewThreadProject()
      await type('Message', 'Rename baseline test')
      await click('Send message')
      await until("document.querySelector('button[aria-label=\"Rename thread\"]')?.textContent.includes('Rename baseline test')", 'Conversation title appears')
      const getTitleBoxes = () => js('(' + (() => {
        const control = document.querySelector('[aria-label="Rename thread"], input[aria-label="Thread title"]')
        const label = control.firstElementChild ?? control
        const read = element => {
          const { left, top, width, height } = element.getBoundingClientRect()
          return { left, top, width, height }
        }
        return { label: read(label), control: read(control), header: read(control.closest('header')) }
      }).toString() + ')()')
      for (const zoom of [1, 1.15]) {
        win.webContents.setZoomFactor(zoom)
        await wait(120)
        const before = await getTitleBoxes()
        const beforeInk = await inkBaseline(before.label, before.header)
        await click('Rename thread')
        await until("document.querySelector('input[aria-label=\"Thread title\"]') === document.activeElement", 'Title input receives focus')
        const during = await getTitleBoxes()
        const duringInk = await inkBaseline(during.label, before.header)
        await js("document.querySelector('input[aria-label=\"Thread title\"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
        await until("Boolean(document.querySelector('[aria-label=\"Rename thread\"]'))", 'Rename cancels')
        const after = await getTitleBoxes()
        const afterInk = await inkBaseline(after.label, before.header)
        console.log(JSON.stringify({ zoom, before, during, beforeInk, duringInk, afterInk }))
        assert.deepEqual(during.header, before.header)
        assert.deepEqual(duringInk, beforeInk, 'Painted title text does not shift when entering rename')
        assert.deepEqual(afterInk, beforeInk)
      }
      assert.deepEqual(errors, [])
      app.exit(0)
      return
    }
    if (process.argv.includes('--sidebar-state-only')) {
      const { execFileSync } = require('node:child_process')
      const repo = makeProject('TabStateRepo', 'const SidebarStateNeedle = 3;\n')
      const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' })
      git('init', '-b', 'main')
      git('add', 'src/main.ts')
      git('-c', 'user.name=TideCode test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
        '-c', 'core.hooksPath=NUL', 'commit', '-m', 'Initial state fixture')
      await selectView('Editor View', 'editor')
      await click('Projects')
      let release
      sidebarSnapshotHold = new Promise(resolve => { release = resolve })
      await pick(repo)
      for (let i = 0; i < 40 && !sidebarGitReads; i++) await wait(100)
      assert.equal(sidebarGitReads, 1, 'One shared Git snapshot starts before the tree is painted')
      assert.ok(!await js(hasExplorerText('src')), 'Explorer does not paint Git rows prematurely')
      assert.ok(!await js("!!document.querySelector('section[aria-label=\"Source Control\"]')"), 'Warm-up does not mount a hidden panel')
      await click('Source Control')
      assert.equal(sidebarGitReads, 1, 'Opening before warm-up finishes shares the outstanding read')
      const sc = "document.querySelector('section[aria-label=\"Source Control\"]')"
      const draft = sc + ".querySelector('textarea[aria-label=\"Commit message\"]')"
      assert.ok(await js(sc + ".getAttribute('aria-busy') === 'true' && !" + sc + ".textContent.includes('Checking for Git')"))
      assert.ok(await js(draft + ".getClientRects().length > 0 && !" + draft + ".disabled"))
      assert.ok(await js("[..."+sc+".querySelectorAll('button')].filter(b => ['Advanced','Commit'].includes(b.textContent.trim()) && b.getClientRects().length).filter(b => b.disabled).length === 2"))
      await type('Commit message', 'Keep my draft')
      await js('void (window.__sidebarDraft = ' + draft + ')')
      release()
      sidebarSnapshotHold = undefined
      await until("!!document.querySelector('[data-source-commit][data-head]')", 'Real Git history arrives')
      assert.ok(await js('window.__sidebarDraft === ' + draft + " && window.__sidebarDraft.value === 'Keep my draft'"))
      await js("document.querySelector('[data-source-commit][data-head]').click()")
      await until("!!document.querySelector('button[aria-label=\"Preview src/main.ts\"]')", 'History initially expanded')
      await click('Explorer')
      await until(hasExplorerText('src'), 'Real project Explorer is ready')
      await clickText('[aria-label="Project files"] button', 'src')
      await until(hasExplorerText('main.ts'), 'Explorer folder expands')
      await click('Search')
      await click('Match case')
      await click('Show replace')
      await type('Replace', 'Preserved replacement')
      await type('Search project files', 'SidebarStateNeedle')
      const result = "document.querySelector('[aria-label=\"Workspace search\"] mark')"
      await until(result + '?.textContent === "SidebarStateNeedle"', 'Search returns fixture result')
      const searches = sidebarSearchReads
      await js("window.__sidebarSearch = document.querySelector('[aria-label=\"Search project files\"]'); document.querySelector('[aria-label=\"Workspace search\"] summary').click()")
      await click('Explorer')
      assert.ok(await js(hasExplorerText('main.ts')), 'Expanded folder did not close')
      await click('Search')
      assert.ok(await js("window.__sidebarSearch === document.querySelector('[aria-label=\"Search project files\"]') && window.__sidebarSearch.value === 'SidebarStateNeedle'"))
      assert.ok(await js("document.querySelector('[aria-label=\"Match case\"]').getAttribute('aria-pressed') === 'true' && document.querySelector('input[aria-label=Replace]').value === 'Preserved replacement'"))
      assert.ok(await js("!document.querySelector('[aria-label=\"Workspace search\"] details').open"))
      await wait(250)
      assert.equal(sidebarSearchReads, searches, 'Revisiting completed Search did not rescan project')
      await click('Explorer')
      const reads = sidebarGitReads
      await js("window.dispatchEvent(new Event('focus'))")
      await wait(250)
      assert.equal(sidebarGitReads, reads + 1, 'One shared visible decoration refresh on focus; hidden Source Control does not duplicate it')
      sidebarSnapshotHold = new Promise(resolve => { release = resolve })
      await click('Source Control')
      assert.ok(await js(draft + ".value === 'Keep my draft' && document.querySelector('[data-source-commit][data-head]').getAttribute('aria-expanded') === 'true'"))
      assert.ok(await js("document.querySelector('button[aria-label=\"Preview src/main.ts\"]').getClientRects().length > 0"))
      release()
      sidebarSnapshotHold = undefined
      await click('Search')
      await click('Replace all matches')
      await clickText('dialog[open] button', 'Replace all')
      await untilDisk(path.join(repo, 'src/main.ts'), 'const Preserved replacement = 3;\n', 'Guarded replace still targets the original retained snapshot')
      await click('Projects')
      await pick(beta)
      await until("document.querySelector('[aria-label=\"Search project files\"]')?.value === ''", 'Project switch never exposes old search results')
      assert.ok(!await js(result))
      await click('Source Control')
      await until(sc + ".textContent.includes('not a Git repository')", 'Confirmed non-repository feedback retained')
      await click('Explorer')
      const completions = sidebarGitCompleted
      await switchProject('Beta', 'TabStateRepo')
      for (let i = 0; i < 40 && sidebarGitCompleted === completions; i++) await wait(100)
      assert.equal(sidebarGitCompleted, completions + 1, 'A new project session can safely warm on its own')
      await wait(1_150)
      sidebarSnapshotHold = new Promise(resolve => { release = resolve })
      await click('Source Control')
      assert.ok(await js("document.querySelector('[data-source-commit][data-head]')?.getClientRects().length > 0"), 'Warm Git history paints before background revalidation completes')
      assert.equal(await js(draft + '.value'), '', 'Draft from previous project session is not exposed')
      release()
      sidebarSnapshotHold = undefined
      assert.deepEqual(errors, [])
      console.log('PASS: Sidebar tab state, guarded Replace, shared idle Git warm-up, draft/history, no hidden polling and project isolation')
      app.exit(0)
      return
    }
    if (process.argv.includes('--chat-side-seam-only')) {
      const { execFileSync } = require('node:child_process')
      const repo = makeProject('SeamProject', 'base\n')
      const git = (...args) => execFileSync('git',args,{cwd:repo,windowsHide:true,stdio:'ignore'})
      git('init','-b','main');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid')
      git('config','commit.gpgsign','false');git('config','core.hooksPath','NUL');git('add','.');git('commit','-m','Fixture')
      writeFileSync(path.join(repo,'src','main.ts'),'changed\n')
      writeFileSync(path.join(repo,'staged.txt'),'staged\n');git('add','staged.txt')
      const checkSectionDivider=async scope=>{
        const staged=scope+' [data-git-file-header="staged"] button[aria-controls]',changes=scope+' [data-git-file-header="unstaged"]'
        const border=()=>js(`getComputedStyle(document.querySelector(${JSON.stringify(changes)})).borderTopWidth`)
        assert.ok(parseFloat(await border())>0,'Expanded staged files have a separator before Changes')
        await js(`document.querySelector(${JSON.stringify(staged)}).click()`)
        assert.equal(await border(),'0px','Collapsed staged section has no doubled divider')
        await js(`document.querySelector(${JSON.stringify(staged)}).click()`)
        assert.ok(parseFloat(await border())>0,'Reopening staged files restores the separator')
      }
      await selectView('Editor View','editor')
      await click('Projects');await pick(repo)
      await until(hasExplorerText('src'),'Seam fixture project opened')
      await click('Source Control')
      await until(`!!document.querySelector('section[aria-label="Source Control"] [data-git-file-header="staged"]')`,'Staged files visible in Editor')
      await checkSectionDivider('section[aria-label="Source Control"]')
      await selectView('Chat View','chat')
      if(!await js(`!!document.querySelector('[aria-label="Source Control panel"]')`))await click('Open side panel')
      await until(`!!document.querySelector('[aria-label="Source Control panel"] button[aria-label="Preview src/main.ts"]')`,'Source Control tab opened')
      await checkSectionDivider('[aria-label="Source Control panel"]')
      const originalTheme=await js('document.documentElement.dataset.theme')
      const check=async panelName=>{
        for(const theme of ['dark','light'])for(const zoom of [1,1.2]){
          await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`)
          win.webContents.setZoomFactor(zoom)
          await mouse('mouseMoved',1,1);await wait(200)
          const seam=await js(`(()=>{
            const panel=document.querySelector('[aria-label="${panelName} panel"]'),strip=panel.querySelector('[role="group"][aria-label="Open files"]')
            const tab=strip.querySelector('[data-active="true"]'),outer=strip.parentElement
            const a=tab.getBoundingClientRect(),b=outer.getBoundingClientRect(),c=strip.getBoundingClientRect()
            return {x:(Math.max(a.left,c.left)+Math.min(a.right,c.right))/2,tabBottom:a.bottom,headerBottom:b.bottom,viewport:innerWidth}
          })()`)
          let shot
          for(let attempt=0;attempt<4;attempt++){
            try{shot=await win.webContents.capturePage(undefined,{stayHidden:true});break}
            catch(error){if(attempt===3)throw error;await wait(200)}
          }
          const {width,height}=shot.getSize(),pixels=shot.toBitmap()
          const scale=width/seam.viewport,x=Math.round(seam.x*scale),y=Math.round(seam.headerBottom*scale)
          assert.ok(y>3&&y+3<height&&x>=0&&x<width)
          const colors=[-3,-2,-1,0,1,2,3].map(offset=>Array.from(pixels.subarray(4*((y+offset)*width+x),4*((y+offset)*width+x)+3)).join(','))
          console.log('Chat side tab seam:',JSON.stringify({panelName,theme,zoom,seam,colors}))
          assert.ok(Math.abs(seam.tabBottom-seam.headerBottom)<.06&&colors.every(color=>color===colors[0]),'Selected tab must blend into its panel')
        }
      }
      await check('Source Control')
      await js(`document.documentElement.dataset.theme=${JSON.stringify(originalTheme)}`)
      win.webContents.setZoomFactor(1)
      await click('Preview src/main.ts')
      await until(`!!document.querySelector('[aria-label="Diff panel"] .monaco-diff-editor')`,'Diff tab opened')
      await check('Diff')
      await js(`document.documentElement.dataset.theme=${JSON.stringify(originalTheme)}`);win.webContents.setZoomFactor(1)
      assert.deepEqual(errors,[])
      console.log('PASS: Chat View side tabs paint seamlessly in dark/light and fractional zoom; staged divider toggles in both views')
      app.exit(0);return
    }
    if (process.argv.includes('--source-control-only')) {
      const { execFileSync } = require('node:child_process')
      const repo = makeProject('GitProject', 'base\n')
      const bare = path.join(temp, 'fixture.git')
      const peer = path.join(temp, 'peer')
      const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
      const identity = cwd => {
        git(cwd, 'config', 'user.name', 'TideCode fixture')
        git(cwd, 'config', 'user.email', 'fixture@example.invalid')
        git(cwd, 'config', 'commit.gpgsign', 'false')
        git(cwd, 'config', 'core.hooksPath', 'NUL')
      }
      git(repo, 'init', '-b', 'main')
      identity(repo)
      const contextLines = Array.from({ length: 80 }, (_, index) => '// unchanged ' + index)
      const contextPath = path.join(repo, 'src', 'context.ts')
      writeFileSync(contextPath, contextLines.join('\n') + '\n')
      git(repo, 'add', '.')
      git(repo, 'commit', '-m', 'Base fixture')
      git(repo, 'switch', '-c', 'topic')
      writeFileSync(path.join(repo, 'topic.txt'), 'topic\n')
      git(repo, 'add', 'topic.txt')
      git(repo, 'commit', '-m', 'Topic fixture')
      git(repo, 'switch', 'main')
      writeFileSync(path.join(repo, 'main.txt'), 'main branch\n')
      git(repo, 'add', 'main.txt')
      git(repo, 'commit', '-m', 'Main fixture')
      git(repo, 'merge', '--no-ff', 'topic', '-m', 'Merge fixture')
      git(temp, 'init', '--bare', '-b', 'main', bare)
      git(repo, 'remote', 'add', 'origin', bare)
      git(repo, 'push', '--set-upstream', 'origin', 'main')
      const file = path.join(repo, 'src', 'main.ts')
      writeFileSync(file, 'staged change\n')
      git(repo, 'add', 'src/main.ts')
      writeFileSync(file, 'working change\n')
      writeFileSync(path.join(repo, '-literal.txt'), 'untracked change\n')
      writeFileSync(contextPath, contextLines.map((line, index) => index === 40 ? '// modified middle' : line).join('\n') + '\n')

      await click('Open side panel')
      await until("document.querySelector('[aria-label=\"Source Control panel\"]')?.textContent.includes('Choose a project')", 'Chat shows no-project state')
      await click('Collapse side panel')
      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(beta)
      await until(hasExplorerText('src'), 'The non-repository project opens')
      await click('Source Control')
      await until("document.querySelector('section[aria-label=\"Source Control\"]')?.textContent.includes('not a Git repository')", 'Non-repository folders show an explicit state')
      assert.ok(await js("(()=>{const panel=document.querySelector('section[aria-label=\\\"Source Control\\\"]');return !!panel.querySelector('[data-source-empty]')&&!panel.querySelector('[aria-label=\\\"Working changes\\\"]')&&!panel.querySelector('[aria-label=History]')})()"),'No repository has one empty state, no Changes or History chrome')
      assert.ok(!await js("document.querySelector('[aria-label=\"Editor status\"] [aria-label^=\"Git branch:\"]')"))
      await click('Projects')
      await pick(repo)
      await until(`window.tidecodeProjects.listProjects().then(result => result.value.some(project => project.name === 'GitProject'))`, 'The Git project is saved')
      await wait(220)
      if (!await js("Boolean(document.querySelector('section[aria-label=\"Source Control\"]'))")) await click('Source Control')
      const panel = 'section[aria-label="Source Control"]'
      await until(`(() => {
        const splitter = document.querySelector('${panel} [aria-label="Resize History section"]')
        if (!splitter) return false
        const grip = splitter.getBoundingClientRect()
        const boundary = splitter.nextElementSibling.getBoundingClientRect().top
        return Math.abs(splitter.previousElementSibling.getBoundingClientRect().bottom - boundary) < 1 &&
          grip.top < boundary && grip.bottom > boundary
      })()`, 'History and Changes meet without a gap and the resize hit area overlaps the divider')
      await until("Boolean(document.querySelector('[data-source-commit][data-head]'))", 'Live Git history appears')
      const assertHistoryTooltipsAbove = async historySelector => {
        assert.equal(await js(`document.querySelectorAll('${historySelector} [data-ss-tooltip-trigger] [role=tooltip][data-side=top]').length`), 5, 'All five History actions prefer upward tooltips')
        for (const label of ['Refresh source control','Go to HEAD commit']) {
          const button = `${historySelector} button[aria-label="${label}"]`
          const bounds = await js(`document.querySelector(${JSON.stringify(button)}).getBoundingClientRect().toJSON()`)
          await mouse('mouseMoved', bounds.left+bounds.width/2,bounds.top+bounds.height/2)
          await until(`(() => { const tip=[...document.querySelectorAll('[role=tooltip]:popover-open')].find(el=>el.textContent===${JSON.stringify(label)}); return tip?.dataset.ssPlacement==='top' && Math.abs(tip.getBoundingClientRect().bottom-${bounds.top}+8)<2 })()`, label + ' tooltip appears above its button')
        }
        await mouse('mouseMoved',1,1)
      }
      await assertHistoryTooltipsAbove('section[aria-label="History"]')
      await until("Boolean(document.querySelector('[aria-label=\"Editor status\"] [aria-label=\"Git branch: main\"]'))", 'Branch appears in the bottom status bar')
      // Switching branches at the same commit must update the shared status without losing History.
      for (const branch of ['same-tip', 'main']) {
        git(repo, 'switch', ...(branch === 'same-tip' ? ['-c', branch] : [branch]))
        await js("window.dispatchEvent(new Event('focus'))")
        await until(`!!document.querySelector('[aria-label="Editor status"] [aria-label="Git branch: ${branch}"]')`,
          'External branch switch updates the status bar: ' + branch)
        assert.equal(await js("document.querySelector('[data-source-commit][data-head]')?.textContent.trim()"), 'Merge fixture')
      }
      git(repo, 'branch', '-d', 'same-tip')
      assert.ok(await js("Number(document.querySelector('[data-source-commit][data-head] [data-source-control-swimlanes]').dataset.lanes) > 1"))
      await js("document.querySelector('[data-source-commit][data-head]').click()")
      assert.ok(await js("!document.querySelector('[aria-label=\"History\"]').textContent.includes('Loading commit')"))
      await until("Boolean(document.querySelector('button[aria-label=\"Preview topic.txt\"]'))", 'Merge expands to actual files')
      const historyFileBounds = await js(`document.querySelector('button[aria-label="Preview topic.txt"]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', historyFileBounds.left + 4, historyFileBounds.top + historyFileBounds.height / 2)
      await until(`(() => {
        const file = document.querySelector('button[aria-label="Preview topic.txt"]')
        const row = file.closest('[data-ss-tooltip-trigger]').parentElement
        const details = row.parentElement
        const a = row.getBoundingClientRect(), b = details.getBoundingClientRect()
        const style = getComputedStyle(row)
        return file.matches(':hover') && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.right - b.right) < 0.5 &&
          style.backgroundColor !== 'rgba(0, 0, 0, 0)' && parseFloat(getComputedStyle(file).paddingInlineStart) >= 24
      })()`, 'Expanded History files highlight across the swimlanes while retaining their indent')
      await click('Preview topic.txt')
      await until("Boolean(document.querySelector('main [aria-label=\"Git file diff\"] [data-diff-viewer]'))", 'History opens a real diff in an editor tab')
      assert.ok(!await js("Boolean(document.querySelector('dialog[open]'))"))
      const historyTabLabel = 'topic.txt (' + git(repo, 'rev-parse', '--short=7', 'HEAD') + ' diff)'
      assert.equal(await js(`document.querySelector('button[aria-label="${historyTabLabel}"]').textContent.trim()`),
        'topic.txt (' + git(repo, 'rev-parse', '--short=7', 'HEAD^1') + ') ↔ topic.txt (' + git(repo, 'rev-parse', '--short=7', 'HEAD') + ')',
        'History tab displays the actual parent and selected commit hashes')
      const historyTabBox = await js(`document.querySelector('button[aria-label="${historyTabLabel}"]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', historyTabBox.left + Math.min(30, historyTabBox.width / 2), historyTabBox.top + historyTabBox.height / 2)
      const shortComparison = 'topic.txt (' + git(repo, 'rev-parse', '--short=7', 'HEAD^1') + ') ↔ topic.txt (' + git(repo, 'rev-parse', '--short=7', 'HEAD') + ')'
      await until(`[...document.querySelectorAll('[role=tooltip]')].some(el => el.getClientRects().length && el.textContent === ${JSON.stringify(shortComparison)})`, 'History tooltip uses short hashes too')
      await click('Close ' + historyTabLabel)

      const id = await js("window.tidecodeProjects.listProjects().then(result => result.value.find(project => project.name === 'GitProject').id)")
      const bridge = (method, ...args) => js("window.tidecodeProjects[" + JSON.stringify(method) + "](..." + JSON.stringify([id, ...args]) + ")")
      const initial = (await bridge('gitSnapshot')).value
      assert.equal(initial.kind, 'repository')
      assert.ok(initial.staged.some(item => item.path === 'src/main.ts'))
      assert.ok(initial.unstaged.some(item => item.path === 'src/main.ts'))
      assert.ok(await js(`(() => {
        const badge = document.querySelector('${panel} [data-multiple-digits]')
        const digits = badge.firstElementChild
        const saved = digits.textContent
        try {
          return ['2','10','100'].every(value => {
            digits.textContent = value
            const frame = badge.getBoundingClientRect()
            const text = digits.getBoundingClientRect()
            return getComputedStyle(digits).textBoxTrim === 'trim-both' &&
              Math.abs((frame.top + frame.bottom) - (text.top + text.bottom)) < 1
          })
        } finally { digits.textContent = saved }
      })()`), 'Count glyphs stay vertically centered for one, two, and three digits')
      assert.deepEqual((await bridge('gitDiff', { kind: 'staged', path: 'src/main.ts' })).value,
        { before: 'base\n', after: 'staged change\n' })
      assert.deepEqual((await bridge('gitDiff', { kind: 'unstaged', path: 'src/main.ts' })).value,
        { before: 'staged change\n', after: 'working change\n' })
      await click('Preview -literal.txt')
      await until("Boolean(document.querySelector('[aria-label=\"-literal.txt (unstaged diff)\"][aria-pressed=\"true\"]'))",
        'Working changes open a named editor diff tab')
      assert.equal(await js("[...document.querySelectorAll('[aria-label=\"Current file path\"] button')].at(-1)?.textContent"), '-literal.txt')
      await click('Close -literal.txt (unstaged diff)')
      await click('Preview src/context.ts')
      await until(`Boolean(document.querySelector('main [aria-label="Git file diff"] [data-viewer-status="ready"]'))`,
        'Editor diff loads the full file')
      await until(`Boolean(document.querySelector('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control[aria-label="Show unchanged region"]:not([title])'))`,
        'Unchanged lines start folded and no native chevron tooltip is registered')
      assert.ok(!await js(`Boolean(document.querySelector('main [aria-label="Git file diff"] .modified .diff-hidden-lines .content-row > span[title]'))`))
      assert.equal(await js(`getComputedStyle(document.querySelector('main [aria-label="Git file diff"] [data-diff-viewer]')).borderBottomWidth`),
        '0px', 'Editor diffs have no bottom border')
      const gitDiffTypography=await js(`(()=>{const line=document.querySelector('main [aria-label="Git file diff"] .modified .view-line');const css=getComputedStyle(line);return [css.fontSize,css.lineHeight]})()`)
      assert.deepEqual(gitDiffTypography,['13px','20px'],'Git full-file diff uses workspace editor typography')

      const foldButton = await js(`[...document.querySelectorAll('[data-editor-breadcrumb] button')]
        .find(button => button.textContent.trim() === 'Show unchanged lines').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', foldButton.left + foldButton.width / 2, foldButton.top + foldButton.height / 2)
      await until(`[...document.querySelectorAll('[data-editor-breadcrumb] button')]
        .some(button => button.textContent.trim() === 'Show unchanged lines' && button.matches(':hover') &&
          getComputedStyle(button).backgroundColor === 'rgba(0, 0, 0, 0)')`, 'Fold hover affects only text')
      assert.ok(await js(`(() => {
        const section = document.querySelector('main [aria-label="Git file diff"]')
        const surface = getComputedStyle(section.querySelector('.monaco-editor-background'))
        return surface.backgroundColor === getComputedStyle(section).backgroundColor
      })()`), 'Diff and workspace editor use the same surface')
      assert.equal(await js(`[...document.querySelectorAll('[data-editor-breadcrumb] button')]
        .find(button => button.textContent.trim() === 'Show unchanged lines').hasAttribute('aria-pressed')`), false)
      assert.ok(await js(`(() => {
        const folds = [...document.querySelectorAll('main [aria-label="Git file diff"] .modified .diff-hidden-lines')];
        return folds.length >= 2 && folds.every(row => {
          const bounds = row.getBoundingClientRect();
          const center = row.querySelector('.center').getBoundingClientRect();
          const handles = [...row.querySelectorAll('.top, .bottom')];
          const icon = row.querySelector('.default-control .codicon').getBoundingClientRect();
          return handles.length === 2 && handles.every(handle => !handle.getClientRects().length) &&
            Math.abs(center.top - bounds.top - (bounds.bottom - center.bottom)) < 0.5 &&
            Math.abs(icon.top + icon.height / 2 - center.top - center.height / 2) < 0.5;
        });
      })()`), 'Fold chevrons are centered with no extra reveal handles')
      const chevron = await js(`document.querySelector('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', chevron.left + chevron.width / 2, chevron.top + chevron.height / 2)
      await until(`[...document.querySelectorAll('main [aria-label="Git file diff"] [role="tooltip"]')]
        .some(tip => tip.textContent === 'Show unchanged region' && getComputedStyle(tip).visibility === 'visible')`,
        'Fold chevron displays the TideCode tooltip')
      assert.equal(await js(`document.querySelector('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control').hasAttribute('title')`), false)
      const foldedCount = await js(`document.querySelectorAll('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control').length`)
      await js(`[...document.querySelectorAll('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control')].find(el => el.getClientRects().length).click()`)
      await until(`document.querySelectorAll('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control').length < ${foldedCount}`,
        'Hidden context can be expanded one region at a time')
      await clickText('[data-editor-breadcrumb] button', 'Show unchanged lines')
      await until(`!document.querySelector('main [aria-label="Git file diff"] .modified .diff-hidden-lines .default-control')`,
        'Show unchanged lines restores all remaining regions')
      const diffPane = 'main [data-editor-git-diff]'
      const margin = await js(`document.querySelector('${diffPane} .original-in-monaco-diff-editor').getBoundingClientRect().toJSON()`)
      const view = await js(`document.querySelector('${diffPane} .modified-in-monaco-diff-editor').getBoundingClientRect().toJSON()`)
      assert.equal(await js(`getComputedStyle(document.querySelector('${diffPane}'), '::after').content`), 'none')
      await mouse('mouseMoved', margin.left + margin.width / 2, margin.top + 70)
      await wait(120)
      assert.ok(await js(`[...document.querySelectorAll('[data-ss-scrollbar-thumb="vertical"]')].every(thumb => {
        const r = thumb.getBoundingClientRect()
        return r.right <= ${margin.left} || r.left >= ${margin.right}
      })`), 'Hovering original line numbers does not paint a scrollbar in the gutter')
      const x = view.left + view.width / 2, y = view.top + 70
      await mouse('mouseMoved', x, y)
      await until(`[...document.querySelectorAll('[data-ss-scrollbar-thumb="vertical"]')].some(thumb => {
        const r = thumb.getBoundingClientRect()
        return r.width > 0 && Math.abs(r.right - ${view.right}) < 16
      })`, 'Inline diff still shows its scrollbar at the right edge')
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',
        { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 180 })
      await until(`(() => {
        const fade = getComputedStyle(document.querySelector('${diffPane}'), '::after')
        return fade.content !== 'none' && fade.pointerEvents === 'none'
      })()`, 'The diff top fades only after scrolling and does not catch input')
      await until(`getComputedStyle(document.querySelector('${diffPane}'), '::before').content !== 'none'`,
        'The diff bottom edge fades when there are more lines below')
      await dragEditorScrollbarToEnd(`${diffPane} .modified-in-monaco-diff-editor`)
      await until(`getComputedStyle(document.querySelector('${diffPane}'), '::before').content === 'none'`,
        'The diff bottom fade clears at the end')
      await js("window.cachedGitViewer = document.querySelector('[data-editor-git-diff] .monaco-diff-editor')")
      assert.ok(await js("!!document.querySelector('button[aria-label=\"context.ts (unstaged diff)\"] svg.lucide-file-diff')"), 'Git diff also uses the Diff icon')
      await click('Preview -literal.txt')
      writeFileSync(contextPath, readFileSync(contextPath, 'utf8') + 'const cacheRefreshMarker = true\n')
      await click('context.ts (unstaged diff)')
      await until("document.querySelector('[data-editor-git-diff] .monaco-diff-editor') === window.cachedGitViewer", 'Returning to Git keeps the original viewer')
      await until("document.querySelector('[data-editor-git-diff] [data-viewer-status=ready]') !== null", 'The cached diff stays ready during refresh')
      await dragEditorScrollbarToEnd(`${diffPane} .modified-in-monaco-diff-editor`)
      await until("document.querySelector('[data-editor-git-diff]')?.textContent.includes('cacheRefreshMarker')", 'Git diff quietly refreshes changed on-disk content')
      await click('Close -literal.txt (unstaged diff)')
      await click('Close context.ts (unstaged diff)')
      assert.ok(await js("!window.cachedGitViewer.isConnected"), 'Closing the Git tab disposes its cached viewer')
      git(repo, 'restore', '--worktree', '--', 'src/context.ts')
      await click('Refresh source control')
      assert.equal((await bridge('gitAction', { kind: 'stage', paths: ['../outside'], version: initial.version })).ok, false)
      await click('Stage -literal.txt')
      await until("Boolean(document.querySelector('button[aria-label=\"Unstage -literal.txt\"]'))", 'Stage updates the real index')
      assert.equal(git(repo, 'show', ':-literal.txt'), 'untracked change')
      assert.ok(await js(`!document.querySelector('section[aria-label="Source Control"] [role=status]')`),'Successful stage is silent')
      await click('Unstage -literal.txt')
      await until("Boolean(document.querySelector('button[aria-label=\"Stage -literal.txt\"]'))", 'Unstage keeps the working file')
      assert.equal(readFileSync(path.join(repo, '-literal.txt'), 'utf8'), 'untracked change\n')
      const discard = (await bridge('prepareGitDiscard', ['src/main.ts'])).value
      writeFileSync(file, 'outside edit after review\n')
      assert.equal((await bridge('gitAction', { kind: 'discard', ...discard })).ok, false)
      assert.equal(readFileSync(file, 'utf8'), 'outside edit after review\n')

      for (const suffix of ['staged', 'unstaged']) {
        const heading = 'section[aria-label="Working changes"] button[aria-controls$="-' + suffix + '"]'
        await js(`document.querySelector('${heading}').scrollIntoView({ block: 'nearest' })`)
        assert.equal(await js(`document.querySelector('${heading}').parentElement.querySelectorAll('svg.lucide-chevron-down').length`), 1,
          'Exactly one visible chevron per changes section')
        const arrow = await js(`document.querySelector('${heading} svg').getBoundingClientRect().toJSON()`)
        const x = arrow.left + arrow.width / 2, y = arrow.top + arrow.height / 2
        for (const expanded of ['false', 'true']) {
          await mouse('mousePressed', x, y, true)
          await mouse('mouseReleased', x, y)
          await until(`document.querySelector('${heading}').getAttribute('aria-expanded') === '${expanded}'`,
            'Clicking the ' + suffix + ' chevron toggles its section')
        }
      }
      const assertActionTooltipBeside = async label => {
        const bounds = await js(`document.querySelector('button[aria-label="${label}"]')?.getBoundingClientRect().toJSON()`)
        assert.ok(bounds?.height, label + ' is visible')
        await mouse('mouseMoved', bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
        await until(`(() => {
          const panel = document.querySelector('${panel}')
          const tip = [...panel.querySelectorAll('[role="tooltip"]:popover-open')].find(el => el.textContent === ${JSON.stringify(label)})
          return Math.abs(tip?.getBoundingClientRect().left - ${bounds.right} - 8) < 2
        })()`, label + ' tooltip opens to the right of the button itself')
      }
      await assertActionTooltipBeside('Unstage src/main.ts')
      assert.ok(await js(`[...document.querySelectorAll('${panel} button')].filter(button =>
        ['Stage all', 'Unstage all', 'Discard all'].includes(button.textContent.trim())
      ).every(button => !button.closest('[data-ss-tooltip-trigger]') && !button.hasAttribute('title'))`),
      'Bulk Stage, Unstage and Discard are plain text buttons without tooltips')
      assert.ok(await js(`(() => {const buttons=[...document.querySelectorAll('${panel} button')], stage=buttons.find(b=>b.textContent.trim()==='Stage all'), discard=buttons.find(b=>b.textContent.trim()==='Discard all'); return !!stage && !!discard && stage.className===discard.className && Math.abs(stage.getBoundingClientRect().height-discard.getBoundingClientRect().height)<1})()`), 'Discard all matches Stage all styling')
      const commitButton = panel + ' button'
      assert.ok(await js("Array.from(document.querySelectorAll(" + JSON.stringify(commitButton) + ")).find(b => b.textContent.trim() === 'Commit').disabled"))
      await type('Commit message', 'Save staged fixture')
      const beforeCommit = git(repo,'rev-parse','HEAD')
      async function beginPendingCommit(reject) {
        const previous = receivedCommitAction
        rejectCommitAction = reject
        let release
        commitActionHold = new Promise(resolve=>{release=resolve})
        await clickText(commitButton, 'Commit')
        // Hold the IPC before Git runs; draft and staged rows must stay visible.
        for(let tries=0;receivedCommitAction===previous&&tries<40;tries++) await wait(25)
        assert.equal(receivedCommitAction,previous+1)
        await until(`!!document.querySelector('[data-committing="true"]') && document.querySelector('textarea[aria-label="Commit message"]').value==='Save staged fixture' && !!document.querySelector('button[aria-label="Unstage src/main.ts"]') && !document.querySelector('dialog[open][data-commit-result]')`,'Commit draft and staged rows stay visible until Git replies')
        assert.equal(git(repo,'rev-parse','HEAD'), beforeCommit)
        assert.equal(git(repo,'show',':src/main.ts'),'staged change')
        assert.ok(await js(`Boolean(document.querySelector('button[aria-label="Discard src/main.ts"]'))`),'Unstaged edit stays visible during commit')
        assert.ok(await js(`(() => {const panel=document.querySelector('section[aria-label="Source Control"]'), advanced=[...panel.querySelectorAll('button')].find(b=>b.textContent.trim()==='Advanced'), chevron=panel.querySelector('button[aria-label="Commit actions"]');return [advanced,chevron].every(b=>b.disabled && getComputedStyle(b).opacity==='1')})()`),'Advance and chevron stay full opacity while actually disabled')
        release()
        commitActionHold=undefined
      }
      await beginPendingCommit(true)
      await until(`!document.querySelector('[data-committing="true"]') && document.querySelector('textarea[aria-label="Commit message"]').value==='Save staged fixture' && !!document.querySelector('button[aria-label="Unstage src/main.ts"]') && document.body.textContent.includes('Synthetic commit refusal')`,'Rejected commit preserves draft and staged files')
      assert.equal(git(repo,'rev-parse','HEAD'), beforeCommit)
      await beginPendingCommit(false)
      await until("document.querySelector('[data-source-commit][data-head]')?.textContent.includes('Save staged fixture')", 'Commit appears in real history')
      await verifyCommitResult('Commit successful','Save staged fixture',()=>git(repo,'rev-parse','HEAD').slice(0,12),'Staged files')
      await until(`document.querySelector('textarea[aria-label="Commit message"]').value==='' && !document.querySelector('button[aria-label="Unstage src/main.ts"]')`,'Confirmed commit clears the draft and staged rows')
      assert.equal(git(repo, 'show', 'HEAD:src/main.ts'), 'staged change')
      assert.equal(readFileSync(file, 'utf8'), 'outside edit after review\n')
      for (const label of ['Discard src/main.ts']) {
        assert.ok(await js(`(() => {
          const discard = document.querySelector('button[aria-label="${label}"]')
          const row = discard.closest('[data-ss-tooltip-trigger]').parentElement
          const bounds = row.getBoundingClientRect()
          const svg = discard.querySelector('svg')
          const glyph = svg.getBBox()
          const visibleCenter = new DOMPoint(glyph.x + glyph.width / 2, glyph.y + glyph.height / 2)
            .matrixTransform(svg.getScreenCTM())
          return Math.abs((bounds.top + bounds.bottom) / 2 - visibleCenter.y) <= 0.5
        })()`), label + ' icon is centered in its row')
      }
      const beforeBulkDiscard = git(repo, 'status', '--porcelain')
      const beforeBulkFile = readFileSync(file, 'utf8')
      for (const label of ['Discard src/main.ts', 'Stage src/main.ts']) await assertActionTooltipBeside(label)
      await clickText(commitButton, 'Discard all')
      await until("document.querySelector('dialog[open]')?.textContent.includes('Discard working changes?')",
        'Bulk Discard Working Changes asks for confirmation')
      assert.ok(await js(`(() => {
        const dialog = document.querySelector('dialog[open][role=alertdialog]')
        const discard = [...dialog.querySelectorAll('button')].find(button => button.textContent.trim() === 'Discard')
        const style = getComputedStyle(discard)
        return !dialog.querySelector('[aria-label="Close dialog"]') &&
          document.activeElement.textContent.trim() === 'Cancel' &&
          style.boxShadow === 'none' && style.borderTopColor === 'rgba(0, 0, 0, 0)'
      })()`), 'The dialog focuses Cancel, has no redundant X, and uses a flat Discard button')
      assert.equal(git(repo, 'status', '--porcelain'), beforeBulkDiscard)
      assert.equal(readFileSync(file, 'utf8'), beforeBulkFile)
      await clickText('dialog[open] button', 'Cancel')
      await until("!document.querySelector('dialog[open]')", 'Cancelling closes the bulk discard dialog')
      assert.equal(git(repo, 'status', '--porcelain'), beforeBulkDiscard)
      assert.equal(readFileSync(file, 'utf8'), beforeBulkFile)
      assert.equal(readFileSync(path.join(repo, '-literal.txt'), 'utf8'), 'untracked change\n')
      await click('Discard src/main.ts')
      await until("Boolean(document.querySelector('dialog[open]'))", 'Discard opens confirmation')
      await clickText('dialog[open] button', 'Discard')
      await until("!document.querySelector('button[aria-label=\"Discard src/main.ts\"]')", 'Confirmed discard restores the index version')
      assert.equal(readFileSync(file, 'utf8'), 'staged change\n')
      await click('Discard -literal.txt')
      await until("Boolean(document.querySelector('dialog[open]'))", 'Untracked discard opens confirmation')
      await clickText('dialog[open] button', 'Discard')
      await until("!document.querySelector('button[aria-label=\"Discard -literal.txt\"]')", 'Untracked file is moved to the test Recycle Bin')
      assert.equal(existsSync(path.join(repo, '-literal.txt')), false)
      assert.equal(readFileSync(path.join(simulatedBin, '-literal.txt'), 'utf8'), 'untracked change\n')

      assert.equal((await bridge('gitAction', { kind: 'push' })).ok, true)
      git(temp, 'clone', bare, peer)
      identity(peer)
      writeFileSync(path.join(peer, 'remote.txt'), 'from the local test remote\n')
      git(peer, 'add', 'remote.txt')
      git(peer, 'commit', '-m', 'Remote fixture')
      git(peer, 'push', 'origin', 'main')
      assert.equal((await bridge('gitAction', { kind: 'fetch' })).ok, true)
      assert.equal((await bridge('gitAction', { kind: 'pull' })).ok, true)
      assert.equal(git(repo, 'log', '-1', '--format=%s'), 'Remote fixture')
      assert.equal(readFileSync(path.join(repo, 'remote.txt'), 'utf8'), 'from the local test remote\n')
      writeFileSync(path.join(repo, 'advanced.txt'), 'branch fixture\n')
      git(repo, 'add', 'advanced.txt')
      await click('Refresh source control')
      await until("Boolean(document.querySelector('button[aria-label=\"Unstage advanced.txt\"]'))", 'Refresh finds an outside stage')
      await clickText(commitButton, 'Advanced')
      await until("Boolean(document.querySelector('dialog[open] input'))", 'Advanced commit is available')
      await js(`(() => {
        const dialog = document.querySelector('dialog[open]')
        for (const [selector, value] of [['input[id$="-branch"]', 'feature/fixture'], ['textarea', 'Advanced fixture']]) {
          const input = dialog.querySelector(selector)
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
          input.dispatchEvent(new Event('input', { bubbles: true }))
        }
      })()`)
      await clickText('dialog[open] button', 'Commit')
      await until("document.querySelector('[data-source-commit][data-head]')?.textContent.includes('Advanced fixture')", 'Advanced creates a branch and commits')
      await verifyCommitResult('Commit successful','feature/fixture','Advanced fixture',()=>git(repo,'rev-parse','HEAD').slice(0,12))
      assert.equal(git(repo, 'branch', '--show-current'), 'feature/fixture')
      await until("Boolean(document.querySelector('[aria-label=\"Editor status\"] [aria-label=\"Git branch: feature/fixture\"]'))", 'Branch name updates after Advanced Commit')
      assert.equal(git(repo, 'status', '--porcelain'), '')
      const cleanState = `${panel} [data-clean=true]`
      await until(`(() => {
        const list = document.querySelector('${cleanState}')
        return !!list && list.children.length === 0 &&
          parseFloat(getComputedStyle(list.previousElementSibling).borderBottomWidth) > 0 &&
          !!document.querySelector('${panel} [aria-label="Commit message"]') &&
          !!document.querySelector('${panel} [data-source-commit][data-head]')
      })()`, 'Clean repository leaves the changes area blank with its commit divider and controls and History remain')
      const longPath = 'src/changed-file-with-a-long-name-' + 'preview-'.repeat(8) + 'example.ts'
      writeFileSync(path.join(repo, longPath), 'changed file tooltip fixture\n')
      await click('Refresh source control')
      const longRow = `button[aria-label="Preview ${longPath}"]`
      await until(`Boolean(document.querySelector('${longRow}'))`, 'A long filename appears under Changes')
      assert.ok(await js(`!document.querySelector('${cleanState}')`), 'The empty state disappears when a new file is detected')
      const longBox = await js(`document.querySelector('${longRow}').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', longBox.left + 5, longBox.top + longBox.height / 2)
      await until(`(() => {
        const panel = document.querySelector('${panel}').getBoundingClientRect()
        const tip = document.querySelector('${panel} [role=tooltip]:popover-open')
        const bounds = tip?.getBoundingClientRect()
        return tip?.textContent.includes(${JSON.stringify(longPath)}) && bounds.width > 240 && bounds.width <= 520 &&
          bounds.left >= panel.right && bounds.right <= document.documentElement.clientWidth
      })()`, 'Changes tooltip widens for long paths and stays outside the panel and within the window')
      const longStage = await js(`document.querySelector('button[aria-label="Stage ${longPath}"]').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', longStage.left + longStage.width / 2, longStage.top + longStage.height / 2)
      await until(`(() => {
        const panel = document.querySelector('${panel}')
        const tip = [...panel.querySelectorAll('[role="tooltip"]:popover-open')].find(el => el.textContent === ${JSON.stringify('Stage ' + longPath)})
        const bounds = tip?.getBoundingClientRect()
        return bounds?.width > 240 && bounds.width <= 520 && Math.abs(bounds.left - ${longStage.right} - 8) < 2
      })()`, 'Stage tooltip has room for a long filename and opens beside the action')
      unlinkSync(path.join(repo, longPath))
      await selectView('Chat View', 'chat')
      await click('Open side panel')
      await until("document.querySelector('[aria-label=\"Source Control panel\"] [data-source-commit][data-head]')?.textContent.includes('Advanced fixture')", 'Chat shows the same repository')
      await assertHistoryTooltipsAbove('[aria-label="Source Control panel"] section[aria-label="History"]')
      assert.deepEqual(errors, [])
      console.log('PASS: Real repository detection, diffs, merge history, staging, guarded discard, commits, and local-remote Git in both views')
      return
    }
    if (process.argv.includes('--search-only')) {
      writeFileSync(path.join(alpha, 'src/search-target.ts'), 'const ignored = 0;\r\nconst term = "Find[Me]";\r\nconst variation = "find[me]";')
      writeFileSync(path.join(alpha, 'src/fixture-lock.json'), '\n'.repeat(42) + '    "NestedLockFixture": "Example"' + 'x'.repeat(100))
      writeFileSync(path.join(alpha, 'src/bounded.txt'), 'CAP_MATCH\n'.repeat(501))
      for (let i = 0; i < 160; i++) writeFileSync(path.join(alpha, 'src', 'search-padding-' + i + '.txt'), 'GROUP_MATCH\n')
      writeFileSync(path.join(alpha, 'src/binary.dat'), Buffer.from('Find[Me]\0binary'))
      mkdirSync(path.join(alpha, 'node_modules'))
      writeFileSync(path.join(alpha, 'node_modules/ignored.txt'), 'Find[Me]')
      writeFileSync(path.join(beta, 'outside.txt'), 'Find[Me]')
      symlinkSync(beta, path.join(alpha, 'outside-link'), 'junction')
      const sidebarSearchGeometry = await js(`(() => {const field=document.querySelector('[aria-label="Search threads and projects"]');return [field.getBoundingClientRect().height,getComputedStyle(field).borderTopLeftRadius]})()`)
      const searchFieldMetrics = label => js(`(() => {
        const field = document.querySelector('[aria-label="' + ${JSON.stringify(label)} + '"]')
        const style = getComputedStyle(field), box = field.getBoundingClientRect(), icon = field.parentElement.querySelector('svg').getBoundingClientRect()
        return { font:style.fontSize, line:style.lineHeight, top:style.paddingTop, bottom:style.paddingBottom, left:style.paddingLeft, height:box.height, iconHeight:icon.height, iconWidth:icon.width, iconY:icon.top+icon.height/2-box.top-box.height/2, iconX:icon.left-box.left }
      })()`)
      // Compare painted glyph positions using the same placeholder in isolated test windows.
      const searchFieldInk = async label => {
        const { bounds, placeholder } = await js(`(() => {
          const field = document.querySelector('[aria-label="' + ${JSON.stringify(label)} + '"]')
          const placeholder = field.placeholder
          field.blur()
          field.placeholder = 'Search files'
          const box = field.getBoundingClientRect()
          return { bounds: { x: Math.round(box.left), y: Math.round(box.top), width: 120, height: Math.round(box.height) }, placeholder }
        })()`)
        await js('document.fonts.ready.then(() => true)')
        await wait(350)
        const shot = await win.webContents.capturePage(zoomedCapture(bounds), { stayHidden: true })
        const pixels = shot.toBitmap(), { width, height } = shot.getSize()
        await js(`document.querySelector('[aria-label="' + ${JSON.stringify(label)} + '"]').placeholder = ${JSON.stringify(placeholder)}`)
        const scale = width / bounds.width
        const inkBox = (left, right) => {
          let minX = width, minY = height, maxX = -1, maxY = -1
          for (let y = Math.ceil(3 * scale); y < height - Math.ceil(3 * scale); y++) {
            const bg = (y * width + Math.floor(115 * scale)) * 4
            for (let x = Math.ceil(left * scale); x < Math.floor(right * scale); x++) {
              const at = (y * width + x) * 4
              if (Math.max(...[0, 1, 2].map(i => Math.abs(pixels[at + i] - pixels[bg + i]))) < 30) continue
              minX = Math.min(minX, x); minY = Math.min(minY, y)
              maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
            }
          }
          assert.ok(maxX >= minX && maxY >= minY, 'Search field screenshot contains glyph ink')
          return [minX, minY, maxX, maxY]
        }
        return { icon: inkBox(8, 30), text: inkBox(32, 110) }
      }
      const sidebarSearchMetrics = await searchFieldMetrics('Search threads and projects')
      const sidebarSearchInk = await searchFieldInk('Search threads and projects')

      await selectView('Editor View', 'editor')
      await click('Projects')
      await pick(alpha)
      await click('Search')
      const field = 'Search project files'
      const queryFocused = `document.activeElement?.getAttribute('aria-label') === 'Search project files'`
      await until(queryFocused, 'Newly opened Search focuses its query')
      await click('Explorer')
      await click('Search')
      await until(queryFocused, 'Retained Search focuses its query on reopening')
      await click('Search')
      await click('Search')
      await until(queryFocused, 'Collapsed Search focuses its query on reopening')
      assert.deepEqual(await searchFieldMetrics(field), sidebarSearchMetrics, 'Search text padding, font, icon size and center match Chat View')
      const workspaceSearchInk = await searchFieldInk(field)
      for (const part of ['icon', 'text']) {
        assert.ok(workspaceSearchInk[part].every((coordinate, i) => Math.abs(coordinate - sidebarSearchInk[part][i]) <= 1),
          'Native painted Search glyph bounds match Chat View: ' + JSON.stringify({ sidebarSearchInk, workspaceSearchInk }))
      }
      assert.ok(await js(`(() => {
        const panel = document.querySelector('[aria-label="Workspace search"]')
        const toolbar = panel.querySelector('[data-search-toolbar]')
        const field = toolbar.querySelector('input')
        const empty = panel.querySelector('[data-search-empty]')
        const content = empty.querySelector('h3').parentElement.getBoundingClientRect()
        const body = empty.getBoundingClientRect()
        const options = toolbar.querySelector('[aria-label="Search options"]').getBoundingClientRect()
        return !!toolbar.querySelector('.lucide-search') && getComputedStyle(field).borderTopLeftRadius === ${JSON.stringify(sidebarSearchGeometry[1])} &&
          Math.abs(field.getBoundingClientRect().height - ${sidebarSearchGeometry[0]}) < 1 && options.top > field.getBoundingClientRect().bottom &&
          Math.abs(content.top + content.bottom - body.top - body.bottom) < 1 &&
          !toolbar.querySelector('[aria-label="Replace"]').getClientRects().length
      })()`), 'Workspace Search matches the Chat View field, with options beneath it and a centered empty state')
      const emptyTop = `document.querySelector('[data-search-empty] h3').getBoundingClientRect().top`
      const beforeReplace = await js(emptyTop)
      await click('Show replace')
      assert.equal(await js(emptyTop), beforeReplace, 'Opening Replace does not move the empty state')
      assert.ok(await js(`(() => {
        const search = document.querySelector('[aria-label="Search project files"]').getBoundingClientRect()
        const replace = document.querySelector('[aria-label="Replace"]').getBoundingClientRect()
        const options = document.querySelector('[aria-label="Search options"]').getBoundingClientRect()
        const buttons = ['Replace current match', 'Replace all matches']
          .map(label => document.querySelector('[aria-label="Workspace search"] button[aria-label="' + label + '"]'))
        return Math.abs(search.left - replace.left) < .1 && Math.abs(search.width - replace.width) < .1 &&
          replace.top > options.bottom && buttons.every(button => button?.disabled)
      })()`), 'Replace opens below the options without narrowing Search or enabling file writes')
      await click('Hide replace')
      const inputBox = `document.querySelector('[aria-label="Search project files"]').getBoundingClientRect()`
      const widthBefore = await js(inputBox + '.width')
      assert.ok(await js(`(async () => {
        const input = document.querySelector('[aria-label="Search project files"]')
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, 'Find[Me]')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise(resolve => requestAnimationFrame(resolve))
        const skeleton = document.querySelector('[data-search-skeleton]')
        return !!skeleton && skeleton.querySelectorAll('[data-shape]').length > 5 && !skeleton.textContent.trim()
      })()`), 'First pending query uses real grouped result skeleton instead of loading text')
      assert.equal(await js(inputBox + '.width'), widthBefore, 'Typing and showing Clear do not shrink the search field')
      assert.ok(await js(`(() => {
        const field = ${inputBox}
        const clear = document.querySelector('[aria-label="Clear search"]').getBoundingClientRect()
        return clear.top > field.top && clear.bottom < field.bottom && clear.right < field.right &&
          field.right - clear.right < 8 && Math.abs(clear.top + clear.bottom - field.top - field.bottom) < .5
      })()`), 'Clear sits inside the trailing edge of the search field')
      await click('Clear search')
      assert.equal(await js("document.activeElement.getAttribute('aria-label')"), field, 'Clear refocuses the search field')
      await type(field, 'Find[Me]')

      const panel = '[aria-label="Workspace search"]'
      await until(`document.querySelector('${panel} [role="status"]').textContent.includes('2 matches in 1 file')`,
        'Search finds literal text but not dependency, binary, or out-of-project matches')
      assert.deepEqual(await js(`[...document.querySelectorAll('${panel} mark')].map(mark => mark.textContent)`), ['Find[Me]', 'find[me]'])
      assert.ok(await js(`(async () => {
        const panel = document.querySelector('${panel}'), input = panel.querySelector('[aria-label="Search project files"]')
        const summary = panel.querySelector('[role="status"] > div').getBoundingClientRect()
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, 'new-query-nonmatch')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise(resolve => requestAnimationFrame(resolve))
        return !!panel.querySelector('[data-search-skeleton][aria-busy="true"]') &&
          !panel.querySelector('details button') && !panel.querySelector('[data-search-skeleton]').textContent.trim() &&
          Math.abs(panel.querySelector('[data-search-status-skeleton]').parentElement.getBoundingClientRect().height - summary.height) < 1 &&
          panel.querySelector('[aria-label="Replace all matches"]').disabled
      })()`), 'Changed query immediately replaces old rows and count with a matching-height skeleton; Replace stays disabled')
      await type(field, 'Find[Me]')
      await until(`document.querySelector('${panel} [role="status"]').textContent.includes('2 matches in 1 file') && !document.querySelector('${panel} [aria-busy="true"]')`,
        'Rapid newer query supersedes the old pending search')
      const resultGroup = `${panel} summary`
      const resultMatch = `${panel} details button`
      assert.equal(await js(`document.querySelector('${resultGroup}').hasAttribute('title')`), false)
      for (const selector of [resultGroup, resultMatch]) {
        const r = await js(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`)
        await mouse('mouseMoved', r.left + 2, r.top + r.height / 2)
        await until(`(() => {
          const panel = document.querySelector('${panel}')
          const list = panel.querySelector('[data-workspace-edge-fade]').getBoundingClientRect()
          const row = document.querySelector('${selector}')
          const bounds = row.getBoundingClientRect()
          const tip = panel.querySelector('[data-open=true] > [role=tooltip]:popover-open')
          return Math.abs(bounds.left - list.left) < 1 && Math.abs(bounds.right - list.right) < 1 &&
            row.matches(':hover') && tip?.getBoundingClientRect().left >= panel.getBoundingClientRect().right
        })()`, 'Search result hover covers the whole row and its shared tooltip opens outside the panel')
      }
      await clickText(`${resultGroup} [tabindex="-1"]`,
        await js(`document.querySelector('${resultGroup} [tabindex="-1"]').textContent.trim()`))
      assert.equal(await js(`document.querySelector('${resultGroup}').parentElement.open`), false, 'The filename header still collapses the group')
      await js(`document.querySelector('${resultGroup}').click()`)
      const background = await js(`getComputedStyle(document.querySelector('${panel}')).backgroundColor`)
      await click('Match case')
      await wait(250)
      assert.ok(await js(`(() => {
        const button = document.querySelector('[aria-label="Workspace search"] button[aria-label="Match case"]')
        const style = getComputedStyle(button)
        return button.getAttribute('aria-pressed') === 'true' &&
          style.backgroundColor === 'rgb(222, 222, 222)' &&
          style.borderTopColor === 'rgba(0, 0, 0, 0)' && style.boxShadow === 'none'
      })()`), 'Active Match case has a plain gray fill with no painted border or shadow')
      await until(`document.querySelectorAll('${panel} mark').length === 1`, 'Case-sensitive search finds only the exact casing')
      await click('src/search-target.ts, line 2, column 15: Find[Me]')
      await until(previewHas('variation'), 'Opening a Search match loads the correct source file')
      await until(`document.querySelector('[aria-label="Editor status"]').textContent.includes('Ln 2, Col 23')`,
        'The selected match sets the cursor on line 2')
      await click('Explorer')
      assert.equal(await js(`getComputedStyle(document.querySelector('[data-empty="false"]:has([data-explorer-entry=""])')).backgroundColor`), background)
      await click('Search')
      await type(field, 'NestedLockFixture')
      await until(`document.querySelector('${panel} mark')?.textContent === 'NestedLockFixture'`, 'Lockfile-style result loads')
      assert.ok(await js(`(() => {
        const row = document.querySelector('${panel} button[aria-label^="src/fixture-lock.json, line 43"]')
        const [line, snippet] = [...row.children].map(node => node.getBoundingClientRect())
        const bounds = row.getBoundingClientRect()
        const center = rect => (rect.top + rect.bottom) / 2
        return Math.abs(center(line) - center(snippet)) < .5 && Math.abs(center(line) - center(bounds)) < .5
      })()`), 'Line 43 and its snippet share the result row center')
      const line43 = `${panel} button[aria-label^="src/fixture-lock.json, line 43"]`
      assert.ok(await js(`(() => {
        const button = document.querySelector(${JSON.stringify(line43)})
        const tooltip = document.getElementById(button.getAttribute('aria-describedby'))
        return button.title === '' && tooltip.getAttribute('role') === 'tooltip' &&
          !tooltip.textContent.includes('Line 43') && tooltip.textContent.startsWith('"NestedLockFixture": "Example"')
      })()`), 'Line results use the shared tooltip with just the line text')
      const lineTooltip = 'document.getElementById(document.querySelector(' + JSON.stringify(line43) + ').getAttribute("aria-describedby"))'
      const lineCenter = await js('(() => { const rect = document.querySelector(' + JSON.stringify(line43) +
        ').getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } })()')
      await mouse('mouseMoved', lineCenter.x, lineCenter.y)
      await until(lineTooltip + '?.matches(":popover-open")', 'Line tooltip opens on hover')
      const tipBounds = await js('(() => { const rect = ' + lineTooltip + '.getBoundingClientRect(); return { width: rect.width, right: rect.right, left: rect.left, viewport: innerWidth, style: getComputedStyle(' + lineTooltip + ').maxWidth } })()')
      assert.ok(tipBounds.width > 300 && tipBounds.right <= tipBounds.viewport && tipBounds.left >= 0, JSON.stringify(tipBounds))
      await type(field, 'CAP_MATCH')
      await until(`document.querySelector('${panel} [role="status"]').textContent.includes('Search limit reached')`, 'Result cap is visible')
      assert.ok(await js(`(() => {const list=document.querySelector('${panel} [data-virtualized]');return list && list.querySelectorAll('mark').length < 60 && list.scrollHeight >= 500 * 28})()`),
        '500 results retain full scroll height but mount only the visible lines')
      await js(`document.querySelector('${panel} [data-virtualized]').scrollTop = 1e9`)
      await until(`!!document.querySelector('${panel} button[aria-label="src/bounded.txt, line 500, column 1: CAP_MATCH"]')`, 'Virtualized Search reaches its final matching line')
      await js(`document.querySelector('${panel} [data-virtualized]').scrollTop = 0`)
      await until(`!!document.querySelector('${panel} button[aria-label="src/bounded.txt, line 1, column 1: CAP_MATCH"]')`, 'Virtualized Search returns to its first matching line')
      await js(`document.querySelector('${panel} summary').click()`)
      await until(`!document.querySelector('${panel} mark')`, 'Collapsed result group frees its matching rows')
      await js(`document.querySelector('${panel} summary').click()`)
      await until(`!!document.querySelector('${panel} mark')`, 'Expanding a group restores its virtual rows')
      await type(field, 'GROUP_MATCH')
      await until(`document.querySelector('${panel} [role="status"]').textContent.includes('160 matches in 160 files')`, 'Many matching file groups retain full result count')
      const groupList = `${panel} [data-virtualized]`
      await until(`!!document.querySelector('${groupList} summary')`, 'Large grouped result list is windowed')
      const firstGroup = await js(`document.querySelector('${groupList} summary').textContent`)
      await js(`document.querySelector('${groupList} summary').click()`)
      await until(`!document.querySelector('${groupList} details').open`, 'Group collapse state is stored')
      await js(`document.querySelector('${groupList}').scrollTop = 1e9`)
      const lastGroup = Array.from({ length: 160 }, (_, i) => 'search-padding-' + i + '.txt').sort((a,b) => a.localeCompare(b)).at(-1)
      await until(`Array.from(document.querySelectorAll('${groupList} summary')).at(-1)?.textContent.includes(${JSON.stringify(lastGroup)})`, 'Windowed groups reach the last file')
      await js(`document.querySelector('${groupList}').scrollTop = 0`)
      await until(`document.querySelector('${groupList} summary').textContent === ${JSON.stringify(firstGroup)} && !document.querySelector('${groupList} details').open`, 'Group collapse survives leaving and returning to the viewport')
      const nextRow = await js(`(() => {const last=Array.from(document.querySelectorAll('${groupList} [data-search-row]')).at(-1);last.focus({preventScroll:true});last.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));return Number(last.dataset.searchRow)+1})()`)
      await until(`Number(document.activeElement?.dataset.searchRow) === ${nextRow}`, 'Keyboard Tab crosses a virtual result window')
      await type(field, 'Find[Me]')
      await type(field, 'nothing-to-find-7db0')
      await until(`document.querySelector('${panel} [role="status"]').textContent.includes('No matches found.')`, 'Latest query wins')
      await click('Projects')
      await pick(beta)
      await until(`document.querySelector('[aria-label="Search project files"]')?.value === ''`, 'Search resets when the project changes')
      await type(field, 'Find[Me]')
      await until(`document.querySelector('${panel} [role="status"]').textContent.includes('1 match in 1 file')`, 'Beta has its own search results')
      assert.equal(await js(`document.querySelector('${panel} summary [role="tooltip"]').textContent`), 'outside.txt')
      const replacePrimary = path.join(beta, 'src/case-replace.txt')
      const replaceSecond = path.join(beta, 'src/case-second.txt')
      writeFileSync(replacePrimary, '\ufeffTIDEWAVEPROBE\r\nTidewaveprobe\r\n')
      writeFileSync(replaceSecond, 'tidewaveprobe\n')
      await click('Show replace')
      await type(field, 'tidewaveprobe')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 3", 'All three case forms are searchable')
      await type('Replace', 'ShoreLine')
      assert.ok(await js(`(() => {
        const groups = ['Replace options', 'Replacement options'].map(label =>
          document.querySelector('[aria-label="Workspace search"] [aria-label="' + label + '"]'))
        return groups.every(left => {
          const row = left.parentElement.getBoundingClientRect()
          const start = left.getBoundingClientRect()
          const end = left.nextElementSibling.getBoundingClientRect()
          return Math.abs(start.left - row.left - 5) < .5 && Math.abs(row.right - end.right - 5) < .5
        })
      })()`), 'Search and replacement action rows are inset on both sides')
      await click('Preserve case')
      await click('src/case-replace.txt, line 2, column 1: Tidewaveprobe')
      await click('Replace current match')
      const replacementStatus = '[aria-label="Replacement status"]'
      await until("document.querySelector('[aria-label=\"Replacement status\"]')?.textContent === 'Replaced 1 match in 1 file.'", 'Only the selected match was replaced')
      assert.equal(readFileSync(replacePrimary, 'utf8'), '\ufeffTIDEWAVEPROBE\r\nShoreline\r\n')
      assert.equal(readFileSync(replaceSecond, 'utf8'), 'tidewaveprobe\n')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 2", 'Search refreshes after a replacement')
      await click('Replace all matches')
      assert.ok(await dialogTextHas('Replace 2 matches in 2 files?'))
      await clickText('dialog[open] button', 'Cancel')
      assert.equal(readFileSync(replaceSecond, 'utf8'), 'tidewaveprobe\n', 'Cancel never writes files')
      await click('Replace all matches')
      await clickText('dialog[open] button', 'Replace all')
      await until("document.querySelector('[aria-label=\"Replacement status\"]')?.textContent === 'Replaced 2 matches in 2 files.'", 'Replace All applies reviewed matches')
      assert.equal(readFileSync(replacePrimary, 'utf8'), '\ufeffSHORELINE\r\nShoreline\r\n')
      assert.equal(readFileSync(replaceSecond, 'utf8'), 'shoreline\n')

      const stale = path.join(beta, 'src/stale-replace.txt')
      const stable = path.join(beta, 'src/stable-replace.txt')
      writeFileSync(stale, 'stalereplaceprobe\n')
      writeFileSync(stable, 'stalereplaceprobe\n')
      await type(field, 'stalereplaceprobe')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 2", 'Both files were in the searched snapshot')
      await type('Replace', 'safe')
      await click('Replace all matches')
      writeFileSync(stale, 'stalereplaceprobe\noutside edit\n')
      await clickText('dialog[open] button', 'Replace all')
      await until('document.querySelector(' + JSON.stringify(replacementStatus) + ')?.textContent.includes("Skipped 1 file")', 'Reports a changed file that was skipped')
      assert.equal(readFileSync(stale, 'utf8'), 'stalereplaceprobe\noutside edit\n', 'Newer disk edits are untouched')
      assert.equal(readFileSync(stable, 'utf8'), 'safe\n')

      const draftTarget = path.join(beta, 'src/draft-replace.txt')
      writeFileSync(draftTarget, 'draftreplaceprobe\n')
      await type(field, 'draftreplaceprobe')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 1", 'Draft test match is visible')
      await type('Replace', 'not-allowed')
      await click('src/draft-replace.txt, line 1, column 1: draftreplaceprobe')
      await until(previewHas('draftreplaceprobe'), 'Draft test source opens')
      await editMonaco('my unfinished editor text\n')
      await js("document.querySelector('button[aria-label=\"Replace current match\"]').click()")
      await until('document.querySelector(' + JSON.stringify(replacementStatus) + ')?.textContent.includes("Save or resolve your edits")', 'Replacement refuses a pending editor draft')
      await untilDisk(draftTarget, 'my unfinished editor text\n', 'Only normal editor autosave writes the draft')
      writeFileSync(path.join(beta, 'src/word-boundary.txt'), 'Velaprobe Velaprobe_extra (velaprobe)\n')
      await type(field, 'velaprobe')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 3", 'Literal search includes embedded tokens')
      await click('Match whole word')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 2", 'Whole Word excludes the underscore-suffixed token')
      await type('Replace', 'word-safe')
      await click('Replace all matches')
      await clickText('dialog[open] button', 'Replace all')
      await until('document.querySelector(' + JSON.stringify(replacementStatus) + ')?.textContent.includes("Replaced 2 matches")', 'Whole Word applies to replacement scope')
      assert.ok(readFileSync(path.join(beta, 'src/word-boundary.txt'), 'utf8').includes('Velaprobe_extra'))
      await click('Match whole word')

      const captured = path.join(beta, 'src/captures.txt')
      writeFileSync(captured, 'scope-ALPHA-17\r\nscope-BETA-42\r\n')
      await click('Use regular expression')
      await type(field, '[')
      await until("document.querySelector('[data-search-empty]')?.textContent.includes('Invalid regular expression')", 'Invalid regex is shown as an error')
      await type(field, '^scope-(?<kind>[A-Z]+)-(\\d+)$')
      await until("document.querySelectorAll('[aria-label=\"Workspace search\"] mark').length === 2", 'Worker finds regex matches on both lines')
      await click('Preserve case')
      await type('Replace', '$<kind>:$2')
      await click('Replace all matches')
      await clickText('dialog[open] button', 'Replace all')
      await until('document.querySelector(' + JSON.stringify(replacementStatus) + ')?.textContent.includes("Replaced 2 matches")', 'Regex replacement preserves named and numbered captures')
      assert.equal(readFileSync(captured, 'utf8'), 'ALPHA:17\r\nBETA:42\r\n')
      await click('Use regular expression')
      const capped = path.join(beta, 'src/capped-replace.txt')
      writeFileSync(capped, 'cappedreplaceprobe\n'.repeat(501))
      await type(field, 'cappedreplaceprobe')
      await until("document.querySelector('[aria-label=\"Workspace search\"] > [role=\"status\"]:not([aria-label])')?.textContent.includes('Search limit reached')", 'Capped results are labeled')
      assert.ok(await js("document.querySelector('button[aria-label=\"Replace all matches\"]').disabled"), 'Replace All cannot use truncated results')
      const longLine = '  "schemaWrapProbe": "https://raw.githubusercontent.com/electron-userland/electron-builder/master/packages/app-builder-lib/scheme.json",'
      writeFileSync(path.join(beta, 'src/tooltip-wrap.json'), longLine)
      await type(field, 'raw.githubusercontent.com')
      await until(`document.querySelector('${panel} details button')?.textContent.includes('schemaWrapProbe')`, 'The long Search result appears')
      const wrapRow = await js(`document.querySelector('${panel} details button').getBoundingClientRect().toJSON()`)
      await mouse('mouseMoved', wrapRow.left + 5, wrapRow.top + wrapRow.height / 2)
      await until(`(() => {
        const code = document.querySelector('${panel} [role=tooltip]:popover-open code')
        if (!code || code.textContent !== ${JSON.stringify(longLine.trimStart())}) return false
        const range = new Range()
        range.selectNodeContents(code.querySelector('span'))
        const lines = range.getClientRects()
        return lines.length > 1 && code.getBoundingClientRect().right - lines[0].right < 14
      })()`, 'A long URL wraps without leaving a wide gap before the break')
      assert.deepEqual(errors, [])
      console.log('PASS: Search and Replace, Whole Word, Regex captures, safeguards and layout')
      app.exit(0)
      return
    }
    await until(`document.querySelector('[aria-label="Conversation"] :is(h1, h2)')?.innerText === 'Start a conversation'`,
      'The empty conversation should show Start a conversation')
    assert.ok(await noMockComposerControls())
    assert.ok(!await composerHasHint())
    await click('Projects (All threads)')
    assert.ok(await dialogTextHas('No projects yet'))
    assert.deepEqual(await projectNames(), [])
    assert.ok(await dialogTextHas('Add project'))
    assert.equal(await js(`document.querySelector('[aria-label="Search projects"]').placeholder`), 'Search projects')
    assert.deepEqual(await rowSize('[data-command-id="add-project"]'), [36, '10px'])
    await pick(null)
    assert.ok(await dialogTextHas('No projects yet'))
    assert.ok(!existsSync(catalog), 'Opening or canceling the picker must not create configuration')
    await closeDialog()
    await click('New chat')
    assert.ok(!await js(`document.querySelector('[data-command-id="new-thread"]')`))
    assert.ok(await js(`document.querySelector('[data-command-id="choose-project"]')`))
    await closeDialog()
    // The existing first-run composer remains available; the launcher itself
    // must never create a new unassigned thread.
    await type('Message', 'Unassigned thread')
    await click('Send message')
    await waitForThread('Unassigned thread')
    await until(`document.querySelectorAll('[aria-label="Assistant"] button[aria-label="Expand diagram"]').length === 2`,
      'Both chat diagrams retain their viewer controls')
    assert.deepEqual(await js(`(() => {
      const title = document.querySelector('[aria-label="Assistant"] [data-diagram-title]')
      const header = title.parentElement.getBoundingClientRect()
      const card = title.parentElement.parentElement.getBoundingClientRect()
      return [header.top - card.top, header.left - card.left, card.right - header.right].map(Math.round)
    })()`), [9, 9, 9], 'Mini toolbar has matching top and side insets')
    assert.equal(await js(`getComputedStyle(document.querySelector('[aria-label="Assistant"] [data-diagram-title]')).paddingInlineStart`),
      '7px', 'The inline Diagram label balances the icon’s inset on the right')
    assert.deepEqual(await js(`(() => {
      const canvas = document.querySelector('[aria-label="Assistant"] [aria-label^="Diagram canvas"]')
      const card = canvas.parentElement
      const header = card.querySelector('[data-diagram-title]').parentElement
      const original = canvas.style.height
      try {
        canvas.style.height = '132px'
        const compact = canvas.getBoundingClientRect()
        return [compact.height, Math.round(compact.top - header.getBoundingClientRect().bottom)]
      } finally {
        canvas.style.height = original
      }
    })()`), [132, 4], 'Inline diagrams can shrink and have a compact toolbar gap')
    assert.ok(!await js(`[...document.querySelectorAll('[aria-label="Assistant"] button')].some(button => button.textContent.trim() === 'Source')`),
      'Chat diagrams do not offer a Source button')
    assert.ok(await js(`(() => {
      const titles = [...document.querySelectorAll('[aria-label="Assistant"] [data-diagram-title]')]
      return titles.length === 2 && titles.every(title => title.getClientRects().length > 0)
    })()`), 'Chat diagrams show the heading in the inline toolbar')
    await js(`(() => {
      const expand = document.querySelector('[aria-label="Assistant"] button[aria-label="Expand diagram"]')
      const toolbar = expand.parentElement.parentElement.parentElement
      const card = toolbar.parentElement.parentElement
      window.tidecodeToolbarFixture = { card, previous: card.style.inlineSize, toolbar }
      card.style.inlineSize = '220px'
    })()`)
    await until(`!!window.tidecodeToolbarFixture.toolbar.querySelector('button[aria-label="More diagram actions"]').getClientRects().length`,
      'A narrow diagram shows the More menu')
    const narrow = await js(`(() => {
      const { toolbar } = window.tidecodeToolbarFixture
      const buttons = [...toolbar.querySelectorAll('button')].filter(button => button.getClientRects().length)
      const bounds = toolbar.getBoundingClientRect()
      return {
        labels: buttons.map(button => button.getAttribute('aria-label')),
        rows: new Set(buttons.map(button => Math.round(button.getBoundingClientRect().top))).size,
        allFit: buttons.every(button => button.getBoundingClientRect().right <= bounds.right + 1),
        percentage: toolbar.querySelector('[aria-live="polite"]').textContent
      }
    })()`)
    assert.deepEqual(narrow.labels, ['Zoom out', 'Zoom in', 'More diagram actions', 'Expand diagram'])
    assert.equal(narrow.rows, 1)
    assert.ok(narrow.allFit && /%$/.test(narrow.percentage), 'Core controls and Zoom percentage stay visible')
    await js(`window.tidecodeToolbarFixture.toolbar.querySelector('button[aria-label="More diagram actions"]').click()`)
    await until(`!!document.querySelector('[role="menu"][aria-label="More diagram actions"]:popover-open')`,
      'The overflow menu opens below the diagram toolbar')
    const menu = '[role="menu"][aria-label="More diagram actions"] [role="menuitem"]'
    assert.deepEqual(await js(`[...document.querySelectorAll(${JSON.stringify(menu)})].map(item => item.textContent.trim())`),
      ['Fit and center', 'Copy as image', 'Save image'])
    await clickText(menu, 'Fit and center')
    await until(`!document.querySelector('[role="menu"][aria-label="More diagram actions"]:popover-open')`, 'Fit closes the menu after selection')
    await js(`(() => {
      const { card, previous } = window.tidecodeToolbarFixture
      card.style.inlineSize = '460px'
    })()`)
    await until(`!window.tidecodeToolbarFixture.toolbar.querySelector('button[aria-label="More diagram actions"]').getClientRects().length &&
      !!window.tidecodeToolbarFixture.toolbar.querySelector('button[aria-label="Save image"]').getClientRects().length`,
      'With space, image actions return to the toolbar')
    assert.ok(await js(`(() => {
      const { toolbar } = window.tidecodeToolbarFixture
      const labels = ['Zoom out', 'Zoom in', 'Fit and center', 'Copy as image', 'Save image', 'Expand diagram']
      const buttons = labels.map(label => toolbar.querySelector('button[aria-label="' + label + '"]'))
      return buttons.every(button => button?.getClientRects().length) &&
        new Set(buttons.map(button => getComputedStyle(button).borderTopLeftRadius)).size === 1
    })()`), 'All diagram actions share the zoom buttons’ hover radius')
    await js(`(() => {
      const { card, previous } = window.tidecodeToolbarFixture
      card.style.inlineSize = previous
      delete window.tidecodeToolbarFixture
    })()`)
    await checkResizeDivider('Resize sidebar', 1)

    await selectView('Editor View', 'editor')
    assert.ok(await js("!!document.querySelector('nav[aria-label=\"Workspace activity\"]')"))
    assert.ok(await hasEmptyEditorSurface(), 'Without files the center should reach the top, while the surrounding frame keeps its border')
    const workspaceHeaderColors = () => js(`(() => {
      const chat = document.querySelector('[data-editor-chat="true"] > header')
      function paintedBackground(element) {
        while (element && getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)') {
          element = element.parentElement
        }
        return element && getComputedStyle(element).backgroundColor
      }
      const rail = document.querySelector('[aria-label="Workspace activity"]')
      return [paintedBackground(chat), paintedBackground(chat.parentElement), paintedBackground(rail)]
    })()`)
    const workspaceChromeReference = (variable) => js(`(() => {
      const reference = document.createElement('span')
      reference.style.backgroundColor = 'var(' + ${JSON.stringify(variable)} + ')'
      document.body.append(reference)
      const color = getComputedStyle(reference).backgroundColor
      reference.remove()
      return color
    })()`)
    const originalTheme = await js('document.documentElement.dataset.theme')
    const lightHeaders = await workspaceHeaderColors()
    const lightChatSurface = await workspaceChromeReference('--ss-bg')
    assert.deepEqual(lightHeaders, [lightChatSurface, lightChatSurface, await workspaceChromeReference('--ss-panel-2')],
      'In light mode the AI Chat header matches its body and the rail keeps its own surface')
    await js("document.documentElement.dataset.theme = 'dark'")
    const darkHeaders = await workspaceHeaderColors()
    const darkChatSurface = await workspaceChromeReference('--ss-bg')
    assert.deepEqual(darkHeaders, [darkChatSurface, darkChatSurface, await workspaceChromeReference('--ss-panel')],
      'In dark mode the AI Chat header matches its body and the rail keeps its darker surface')
    await js(`document.documentElement.dataset.theme = ${JSON.stringify(originalTheme)}`)
    assert.ok(await js(`document.querySelector('footer[aria-label="Editor status"]').textContent === ''`),
      'The workspace status has no file details before a file opens')
    assert.equal(await js(`getComputedStyle(document.querySelector('[data-editor-chat="true"] > header')).borderBottomColor`),
      'rgba(0, 0, 0, 0)', 'The Editor AI Chat header has no visible bottom line')
    const emptyEditorControls = await editorControlsRect(true)
    await click('Collapse AI chat')
    await assertEditorControlPositions(emptyEditorControls,
      'Collapsing chat keeps Terminal and AI Chat in place without any open files')
    assert.ok(await hasEmptyEditorSurface(), 'Reopening the AI pane must not require an empty editor tab strip')
    await click('Open AI chat')
    await checkResizeDivider('Resize sidebar', 1)
    await checkResizeDivider('Resize AI chat', -1)
    await checkScrollbar('[aria-label="Conversation"]', "document.querySelector('[aria-label=Conversation]').scrollTop > 50", 'Resize AI chat')
    const railButtons = await js(`[...document.querySelectorAll('[aria-label="Workspace activity"] button')]
      .map(button => button.getAttribute('aria-label'))`)
    assert.deepEqual(railButtons, ['Explorer', 'Search', 'Source Control', 'Projects', 'Settings'])
    assert.ok(!await js(`document.querySelector('[aria-label="Project files"] > header')`),
      'Explorer keeps its accessible name without a title-only row')
    assert.ok(await noMockComposerControls())
    assert.ok(!await composerHasHint())
    await click('Projects')
    assert.ok(await dialogTextHas('No projects yet'))
    assert.deepEqual(await projectNames(), [])
    await closeDialog()
    await click('Chat history')
    await until("document.querySelectorAll('dialog[open] [data-command-footer] kbd').length === 4", 'History shows four shortcut keycaps')
    assert.ok(await js(`(() => {
      const caps = [...document.querySelectorAll('dialog[open] [data-command-footer] kbd')].map(key => key.getBoundingClientRect())
      return caps.every(rect => Math.abs(rect.height - caps[0].height) < 0.1 && Math.abs(rect.top - caps[0].top) < 0.1)
    })()`), 'Arrow, Enter, and Esc keycaps share one height and baseline')
    assert.ok(await dialogTextHas('No projects yet'))
    assert.ok(!await dialogTextHas('Back to New chat'))
    assert.ok(await js(`!!document.querySelector('dialog[open] [data-command-palette]')`))
    assert.deepEqual(await historyTitles(), [])
    await closeDialog()
    assert.ok(await js("document.body.innerText.includes('No projects yet')"))
    assert.ok(!await js("document.querySelector('input[type=file]')"))
    await waitForThread('Unassigned thread')
    await click('New chat')
    assert.ok(!await js(`document.querySelector('[data-command-id="choose-project"]')`))
    await clickText('[data-command-id]', 'New thread')
    assert.ok(await js("!document.querySelector('dialog[open]')"))
    await until(`document.querySelector('[aria-label="Conversation"] :is(h1, h2)')?.innerText === 'Start a conversation'`,
      'The empty conversation should show Start a conversation')
    assert.ok(await js("document.body.innerText.includes('No projects yet')"))

    await click('Projects')
    await pick(null)
    assert.ok(await dialogTextHas('No projects yet'))
    let syntaxModuleLoaded = false
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3')
    const onSyntaxModule = (_event, method, params) => {
      if (method === 'Debugger.scriptParsed' && params.url.includes('/github-light-')) syntaxModuleLoaded = true
    }
    win.webContents.debugger.on('message', onSyntaxModule)
    await win.webContents.debugger.sendCommand('Debugger.enable')
    await pick(alpha)
    await until(hasExplorerText('src'), 'The chosen project root should load immediately')
    assert.ok(await js(`(() => {
      const tree = document.querySelector('[aria-label="Project files"]')
      const root = tree.querySelector('button[data-explorer-entry=""]')
      return root?.textContent.trim() === 'Alpha' && Math.abs(root.getBoundingClientRect().top - tree.getBoundingClientRect().top) < 0.5
    })()`), 'The project root starts at the top of Explorer without unused header space')
    assert.ok(await hasEmptyEditorSurface(), 'A project with no open files should also have no tab header')
    for (let attempt = 0; !syntaxModuleLoaded && attempt < 80; attempt++) await wait(50)
    win.webContents.debugger.off('message', onSyntaxModule)
    await win.webContents.debugger.sendCommand('Debugger.disable')
    assert.ok(syntaxModuleLoaded, 'An idle project warms up editor syntax without opening a file')
    assert.equal(documentReads, 0, 'Warm-up must never pre-read project files')
    const workspaceBodyColors = () => js(`(() => {
      const files = document.querySelector('[aria-label="Project files"] > [data-empty="false"]')
      let chat = document.querySelector('[data-editor-chat="true"] [aria-label="Conversation"]')
      while (chat && getComputedStyle(chat).backgroundColor === 'rgba(0, 0, 0, 0)') chat = chat.parentElement
      return [files && getComputedStyle(files).backgroundColor, chat && getComputedStyle(chat).backgroundColor]
    })()`)
    const bodyTheme = await js('document.documentElement.dataset.theme')
    for (const theme of ['light', 'dark']) {
      await js(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`)
      const [files, chat] = await workspaceBodyColors()
      assert.ok(files && files === chat, 'AI Chat body matches the populated file list in ' + theme + ' mode')
    }
    await js(`document.documentElement.dataset.theme = ${JSON.stringify(bodyTheme)}`)
    assert.ok(existsSync(catalog))
    assert.ok(!await js(hasExplorerText('main.ts')))
    assert.ok(!await js(hasExplorerText('linked-folder')))
    assert.ok(directoryRequests.length > 0 && directoryRequests.every(([, relative]) => relative === ''), 'Startup only lists the root')
    assert.ok(watchRequests.length && watchRequests.every(([, , folders]) => folders.join(',') === ''), 'An unopened tree should watch only its project root')
    assert.ok(!await js("[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Refresh Explorer')"))
    await clickExplorerPoint('icon-cases')
    await until(hasExplorerText('.env copy 1'), 'Open only the icon fixture directory')
    const icons = await js(`Object.fromEntries([...document.querySelectorAll('[aria-label="Project files"] [data-file-icon]')]
      .map(icon => [icon.closest('button').textContent.trim(), icon.dataset.fileIcon]))`)
    for (const [name, icon] of Object.entries(iconCases)) assert.equal(icons[name], icon, name + ' should have the expected Explorer glyph')
    const typeRow = await rowSurface('notes.TS copy 1')
    assert.deepEqual([typeRow.h, typeRow.font, typeRow.radius, typeRow.labelOffset, typeRow.iconSlot, typeRow.svgCount],
      [32, '14px', '0px', 50, 14, 1], 'Type glyph, indentation and row geometry')
    assert.equal((await rowSurface('sibling-folder')).labelOffset, typeRow.labelOffset, 'Sibling files and folders share the same label column')
    assert.ok(typeRow.iconSize < typeRow.iconSlot, 'Reduce only the icon paint, not its layout slot')
    await clickExplorerPoint('icon-cases')
    await clickExplorerPoint('transfer-target')
    const lightFolder = await rowSurface('transfer-target')
    assert.deepEqual([lightFolder.h, lightFolder.font, lightFolder.labelOffset, lightFolder.expanded, lightFolder.openChevron,
      lightFolder.svgCount, lightFolder.background, lightFolder.focused], [32, '14px', 38, 'true', 'true', 1, 'rgb(217, 233, 230)', true])
    for (const [key, code] of [['Shift', 16], ['a', 65]]) {
      await pressExplorerKey(key, code)
      const afterKey = await rowSurface('transfer-target')
      assert.deepEqual([afterKey.ssInput, afterKey.background, afterKey.outline],
        ['pointer', lightFolder.background, 'none'], key + ' must not flash an extra focus ring: ' + JSON.stringify(afterKey))
    }
    await clickExplorerPoint()
    const lightUnfocused = await rowSurface('transfer-target')
    assert.ok(lightUnfocused.background === 'rgba(0, 0, 0, 0)' &&
      !lightUnfocused.focused && lightUnfocused.expanded === 'true', 'Clicking blank space clears the row highlight without collapsing it')
    assert.ok(await hasEmptyEditorSurface(), 'Blank click and folder selection must not open a file')
    await pressExplorerKey('ArrowDown', 40)
    await until('document.activeElement === ' + explorerRow('transfer-target'),
      'ArrowDown restores focus to the folder selection')
    const reactivated = await rowSurface('transfer-target')
    assert.equal(reactivated.background, lightFolder.background)
    assert.notEqual(reactivated.outline, 'none', 'Restoring selection with a key must keep a visible focus indicator')
    await pressExplorerKey('ArrowLeft', 37)
    const closedFolder = await rowSurface('transfer-target')
    assert.deepEqual([closedFolder.expanded, closedFolder.openChevron, closedFolder.svgCount], ['false', 'false', 1])
    await pressExplorerKey('ArrowLeft', 37)
    assert.equal((await rowSurface('Alpha')).focused, true, 'Left on a closed folder focuses its parent')
    await pressExplorerKey('ArrowRight', 39)
    assert.equal((await rowSurface('icon-cases')).focused, true, 'Right on the open root focuses its first folder without opening it')
    await pressExplorerKey('End', 35)
    assert.equal((await rowSurface('scroll-fixture.txt')).focused, true, 'End focuses the last visible row without opening it')
    assert.ok(await hasEmptyEditorSurface())
    await pressExplorerKey('Enter', 13)
    assert.ok(!await hasEmptyEditorSurface(), 'Enter opens the keyboard-selected file')
    const stripTheme = await js('document.documentElement.dataset.theme')
    for (const theme of ['light', 'dark']) {
      await js(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`)
      const stripColor = await js(`getComputedStyle(document.querySelector('[aria-label="Open files"]').parentElement).backgroundColor`)
      assert.equal(stripColor, (await workspaceHeaderColors())[2], 'The tab strip matches the icon rail in ' + theme + ' mode')
    }
    await js(`document.documentElement.dataset.theme = ${JSON.stringify(stripTheme)}`)
    const tabSeam = await js(`(() => {
      const strip = document.querySelector('[aria-label="Open files"]')
      const header = strip.parentElement
      const active = strip.querySelector('[data-active="true"]')
      const breadcrumb = document.querySelector('[data-editor-breadcrumb]')
      return {
        touchesEditor: Math.abs(active.getBoundingClientRect().bottom - breadcrumb.getBoundingClientRect().top) < 0.5,
        headerHasDivider: getComputedStyle(header).boxShadow !== 'none',
        stripIsTransparent: getComputedStyle(strip).backgroundColor === 'rgba(0, 0, 0, 0)',
        tabPaintsThrough: getComputedStyle(active).backgroundClip === 'border-box',
        topAccent: getComputedStyle(active).borderTopColor !== 'rgba(0, 0, 0, 0)'
      }
    })()`)
    assert.deepEqual(tabSeam, { touchesEditor: true, headerHasDivider: true, stripIsTransparent: true,
      tabPaintsThrough: true, topAccent: true }, 'Only the active tab background bridges the editor divider')
    const statusTest = 'footer[aria-label="Editor status"]'
    const statusHas = text => `document.querySelector(${JSON.stringify(statusTest)}).textContent.includes(${JSON.stringify(text)})`
    const statusFits = () => js(`(() => {
      const footer = document.querySelector(${JSON.stringify(statusTest)})
      const workspace = footer.previousElementSibling
      const a = footer.getBoundingClientRect(), b = workspace.getBoundingClientRect()
      const close = (x, y) => Math.abs(x - y) < 0.5
      return a.height > 0 && close(a.left, b.left) && close(a.right, b.right) &&
        close(a.top, b.bottom) && close(a.bottom, footer.parentElement.getBoundingClientRect().bottom)
    })()`)
    assert.ok(await statusFits(), 'The footer is below the grid and spans its full width')
    await until(statusHas('Ln 1, Col 1'), 'The first source file publishes its cursor position')
    assert.ok(await js(`!document.querySelector('main [data-code-editor]').textContent.includes('Ln 1, Col 1')`),
      'There is no duplicate status inside the source editor')
    await js("document.querySelector('main .monaco-editor textarea, main .monaco-editor .native-edit-context, main .monaco-editor [contenteditable]').focus()")
    await pressExplorerKey('ArrowDown', 40)
    await until(statusHas('Ln 2, Col 1'), 'The workspace status follows the live cursor')
    const fileEditorControls = await editorControlsRect(true)
    await click('Collapse AI chat')
    await assertEditorControlPositions(fileEditorControls,
      'Collapsing chat keeps Terminal and AI Chat in place with file tabs open')
    assert.ok(await statusFits(), 'Collapsing AI Chat leaves the footer spanning the workspace')
    await click('Open AI chat')
    await js(`document.documentElement.dataset.theme = 'dark'`)
    await clickExplorerPoint('scroll-fixture.txt')
    const darkFile = await rowSurface('scroll-fixture.txt')
    assert.deepEqual([darkFile.background, darkFile.currentFile, darkFile.focused], ['rgb(34, 54, 48)', 'true', true])
    await clickExplorerPoint()
    const darkDim = await rowSurface('scroll-fixture.txt')
    assert.ok(darkDim.background === 'rgba(0, 0, 0, 0)' &&
      !darkDim.focused && darkDim.currentFile === 'true', 'A blank click clears the highlight without changing the open file')
    await contextMenu('transfer-target')
    const contextSelection = await rowSurface('transfer-target')
    assert.equal(contextSelection.background, darkFile.background, 'The context target is actively highlighted')
    assert.equal((await rowSurface('scroll-fixture.txt')).currentFile, null, 'Selecting a context target does not open it')
    await pressExplorerKey('Escape', 27)
    assert.equal((await rowSurface('transfer-target')).focused, true, 'Escape restores focus to the context target')
    await until("document.querySelector('main [aria-label=\"Open files\"]')?.innerText.includes('scroll-fixture.txt')",
      'The already open file stays open through blank clicks and folder context menus')
    await contextMenu('scroll-fixture.txt', true)
    assert.deepEqual(await js(`[...document.querySelectorAll('[aria-label="Explorer actions"] [role=menuitem]')]
      .map(item => item.textContent.trim())`), ['Open', 'Delete', 'Rename', 'Cut', 'Copy', 'Copy Path', 'Copy Relative Path'],
    'The Explorer menu shows commands, not shortcut key labels')
    assert.ok(!await js(`document.querySelector('[aria-label="Explorer actions"] :is(kbd,[aria-keyshortcuts])')`))
    await pressExplorerKey('Escape', 27)
    await js(`document.documentElement.dataset.theme = 'light'`)
    await clickText('[aria-label="Project files"] button', 'icon-cases')
    await until(hasExplorerText('.ENV.local'), 'Reopen the synthetic icon fixture directory')
    await clickText('[aria-label="Project files"] button', '.ENV.local')
    const centers = await js(`(() => {
      const middle = element => { const r = element.getBoundingClientRect(); return r.top + r.height / 2 }
      const button = ${fileTab('.ENV.local')}
      const tab = button.closest('[data-active]')
      const row = middle(tab)
      return [middle(button.lastElementChild) - row,
        middle(button.querySelector('svg')) - row, middle(tab.querySelector('button[aria-label^="Close "]')) - row]
    })()`)
    assert.ok(centers.every(delta => Math.abs(delta) < 0.6),
      'Tab text, glyph and close button must be vertically centered: ' + JSON.stringify(centers))
    console.log('File tab center offsets (CSS px):', JSON.stringify(centers))
    assert.deepEqual(await js(`(() => {
      const measure = glyph => [glyph.dataset.fileIcon, Number(glyph.getAttribute('width')), getComputedStyle(glyph).color,
        glyph.querySelector('path')?.getAttribute('d')]
      return [measure((${fileTab('.ENV.local')}).querySelector('[data-file-icon]')),
        measure((${explorerRow('.ENV.local')}).querySelector('[data-file-icon]'))]
    })()`).then(([tab, row]) => [tab.slice(0, 3), JSON.stringify(tab) === JSON.stringify(row)]),
    [['env', 14, 'rgb(236, 213, 63)'], true], 'File tabs use the same glyph shape, slot and color as Explorer')
    const typeMetrics = await fileMetrics('.ENV.local')
    assert.deepEqual(typeMetrics.type.slice(1), ['14px', '400', '20px'])
    assert.deepEqual(typeMetrics.tab.type.slice(1), ['15px', '400', '20px'], 'The original tab font stays in place')
    assert.deepEqual([typeMetrics.row.height, typeMetrics.tab.header.height, typeMetrics.tab.iconSlot.width], [32, 40, 14])
    assert.ok(typeMetrics.tab.glyph.height < typeMetrics.tab.iconSlot.height,
      'Calibrate the SVG ink while preserving the file tab icon slot')
    assert.ok(Math.abs(typeMetrics.tab.hit.height - 36) < 1 && typeMetrics.tab.outer.height > 38)
    assert.deepEqual([typeMetrics.tab.pseudo, typeMetrics.tab.fill, typeMetrics.tab.divider],
      ['none', 'rgb(255, 255, 255)', 'rgb(212, 217, 213)'], 'Restore the original full tab body and divider')
    await paintedTabLine(typeMetrics.tab)
    const ordinaryInk = await inkBaseline(typeMetrics.label, typeMetrics.row)
    await inlineRename('.ENV.local')
    const renameMetrics = await fileMetrics('.ENV.local')
    assert.deepEqual(renameMetrics.rename.type, typeMetrics.type)
    assert.deepEqual([renameMetrics.rename.box.left, renameMetrics.rename.box.top, renameMetrics.rename.box.height],
      [typeMetrics.label.left, typeMetrics.label.top, typeMetrics.label.height], 'Rename reuses the exact label origin and line box')
    await js(`(() => { const input = document.querySelector(${JSON.stringify(renameField)}); input.setSelectionRange(input.value.length, input.value.length); })()`)
    const editInk = await inkBaseline({ ...renameMetrics.rename.box, width: typeMetrics.label.width }, renameMetrics.row)
    assert.ok(editInk.every((px, index) => Math.abs(px - ordinaryInk[index]) <= 1),
      'The visible filename origin and baseline must not jump: ' + JSON.stringify([ordinaryInk, editInk]))
    assert.deepEqual(renameMetrics.glyph, typeMetrics.glyph, 'Rename leaves the same file glyph, color and geometry in place')
    console.log('Normal and Rename filename ink origin/baseline (physical px):', JSON.stringify([ordinaryInk, editInk]))
    await pressExplorerKey('Escape', 27)
    await js(`document.documentElement.dataset.theme = 'dark'`)
    await inlineRename('.ENV.local')
    assert.deepEqual(await js(`(() => {
      const input = document.querySelector(${JSON.stringify(renameField)})
      const row = ${explorerRow('.ENV.local')}
      const css = getComputedStyle(input)
      return [getComputedStyle(row).backgroundColor, css.backgroundColor, css.color, css.borderTopWidth, css.outlineStyle]
    })()`), ['rgb(32, 32, 34)', 'rgba(0, 0, 0, 0)', 'rgb(233, 233, 234)', '0px', 'none'],
    'Dark inline Rename uses the V1 muted row, transparent field, foreground and no chrome')
    await pressExplorerKey('Escape', 27)
    await js(`document.documentElement.dataset.theme = 'light'`)
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
    const optical = []
    for (const zoom of [1, 1.15]) {
      win.webContents.setZoomFactor(zoom)
      await wait(180)
      for (const filename of ['notes.ts', '.env.example', 'gyp.ts']) {
        await clickText('[aria-label="Project files"] button', filename)
        await js(`(() => {
          const row = ${explorerRow(filename)}
          const tab = ${fileTab(filename)}
          tab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
          row.scrollIntoView({ block: 'nearest' })
          row.focus({ preventScroll: true })
        })()`)
        const before = await fileMetrics(filename)
        const tab = await fileInk(filename, true)
        const row = await fileInk(filename, false)
        optical.push({ zoom, filename, tab, row })
        assert.ok([tab, row].every(result => Math.abs(result.icon - result.text) <= 3.5 * result.dpr),
          'File glyphs should be close to the visible height of filenames: ' + JSON.stringify({ zoom, filename, tab, row }))
        const pixelBaseline = await inkBaseline(before.label, before.row)
        await inlineRename(filename)
        const after = await fileMetrics(filename)
        assert.deepEqual([after.rename.box.left, after.rename.box.top, after.rename.box.height],
          [before.label.left, before.label.top, before.label.height], 'Focused Rename does not move the label or scroll the viewport')
        const selectedBaseline = await inkBaseline({ ...after.rename.box, width: before.label.width }, after.row)
        assert.ok(selectedBaseline.every((pixel, index) => Math.abs(pixel - pixelBaseline[index]) <= 1),
          'The painted filename baseline must stay fixed with the stem selected: ' + JSON.stringify([filename, zoom, pixelBaseline, selectedBaseline]))
        await pressExplorerKey('Escape', 27)
        await click('Close ' + filename)
      }
    }
    console.log('File glyph and filename ink heights (physical px):', JSON.stringify(optical))
    win.webContents.setZoomFactor(1)
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false })
    await wait(180)
    await clickFileTab('scroll-fixture.txt', true)
    const inCodeEditor = 'document.querySelector("main[data-workspace-editor] .monaco-editor")?.contains(document.activeElement)'
    await until(inCodeEditor, 'Pointer tab activation returns the cursor to the editor')
    const pointerTab = await fileTabPaint('scroll-fixture.txt')
    assert.deepEqual([pointerTab.focused, pointerTab.pressed, pointerTab.outline, pointerTab.input], [false, 'true', 'none', 'pointer'])
    assert.notEqual(pointerTab.top, 'rgba(0, 0, 0, 0)', 'The selected tab keeps its active top line')
    for (const [key, code] of [['Shift', 16], ['F2', 113]]) {
      await pressExplorerKey(key, code)
      const afterKey = await fileTabPaint('scroll-fixture.txt')
      assert.deepEqual([afterKey.focused, afterKey.pressed, afterKey.outline, afterKey.top, afterKey.input],
        [false, 'true', 'none', pointerTab.top, 'pointer'], key + ' must not outline the pointer-selected file tab: ' + JSON.stringify(afterKey))
    }
    await js('document.querySelector(\'button[aria-label="Close scroll-fixture.txt"]\').focus()')
    await pressExplorerKey('Tab', 9)
    const keyboardTab = await fileTabPaint('.ENV.local')
    assert.deepEqual([keyboardTab.focused, keyboardTab.pressed, keyboardTab.outline, keyboardTab.input], [true, 'false', 'solid', 'keyboard'])
    await pressExplorerKey('ArrowLeft', 37)
    await until(inCodeEditor, 'Keyboard tab activation returns the cursor to the editor')
    const arrowTab = await fileTabPaint('scroll-fixture.txt')
    assert.deepEqual([arrowTab.focused, arrowTab.pressed, arrowTab.outline, arrowTab.top], [false, 'true', 'none', pointerTab.top])
    await click('Close .ENV.local')
    await inlineRename('.env')
    assert.deepEqual(await renameSelection(), ['.env', 0, 4], 'A lone dotfile name has no separate extension')
    await pressExplorerKey('Escape', 27)
    await inlineRename('archive.tar.gz')
    assert.deepEqual(await renameSelection(), ['archive.tar.gz', 0, 11], 'Select up to the final dot in a multi-dot name')
    await pressExplorerKey('Escape', 27)
    win.setSize(760, 800)
    await until('innerWidth < 820', 'Check the stacked workspace at its real narrow breakpoint')
    await clickText('[aria-label="Project files"] button', longWorkspaceName)
    const small = await fileMetrics(longWorkspaceName)
    assert.deepEqual([small.tab.type[1], small.tab.header.height, small.tab.pseudo], ['15px', 40, 'none'])
    await until("document.querySelector('[aria-label=\"Open files\"]').scrollWidth > document.querySelector('[aria-label=\"Open files\"]').clientWidth",
      'A long tab should still overflow and scroll at narrow width')
    await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseWheel',
      x: Math.round(small.tab.strip.left + small.tab.strip.width / 2), y: Math.round(small.tab.strip.top + 18), deltaX: 0, deltaY: 85 })
    await until("document.querySelector('[aria-label=\"Open files\"]').scrollLeft > 0", 'Wheel still scrolls the original tab strip horizontally')
    await inlineRename(longWorkspaceName)
    const smallRename = await fileMetrics(longWorkspaceName)
    assert.ok(smallRename.rename.clipped)
    assert.deepEqual([smallRename.rename.box.left, smallRename.rename.box.top - smallRename.row.top, smallRename.rename.scrollLeft],
      [small.label.left, small.label.top - small.row.top, 0], 'A long inline filename starts at the same position even when clipped')
    await pressExplorerKey('Escape', 27)
    await click('Close ' + longWorkspaceName)
    win.setSize(1280, 800)
    await until('innerWidth > 1000', 'Restore the full workspace width after the narrow-row checks')
    await clickText('[aria-label="Project files"] button', 'icon-cases')
    await until("document.querySelector('main[data-empty=false] .monaco-editor .view-lines')?.textContent.includes('line\\u00a00')",
      'The center editor should start at the top of the scroll fixture')
    await checkScrollbar('main[data-empty=false] .monaco-editor',
      "!document.querySelector('main[data-empty=false] .monaco-editor .view-lines').textContent.includes('line\\u00a00')",
      'Resize AI chat')
    await click('Close scroll-fixture.txt')
    await blankMenu()
    const lightMenu = { width: 210, left: 105, radius: '12px', borderMatchesDeviceSnap: true, outlineColor: 'rgb(212, 217, 213)',
      surface: 'rgb(255, 255, 255)', padding: '4px', height: 40, itemRadius: '8px', itemPadding: '10px', fontSize: '14px', icons: 0 }
    assert.deepEqual(await menuPaint(), lightMenu)
    await js(`document.documentElement.dataset.theme = 'dark'`)
    assert.deepEqual(await menuPaint(), { ...lightMenu, outlineColor: 'rgb(56, 56, 61)', surface: 'rgb(23, 23, 24)' })
    await js(`document.documentElement.dataset.theme = 'light'`)
    await menuAction('New Folder')
    await until("document.activeElement === document.querySelector('[data-inline-create] input')", 'New Folder focuses an inline row')
    assert.ok(!await js("document.querySelector('dialog[open]')"))
    await type('Folder name', 'created-folder')
    assert.ok(!existsSync(path.join(alpha, 'created-folder')), 'Typing is not a filesystem operation')
    await pressExplorerKey('Enter', 13)
    await until(hasExplorerText('created-folder'), 'New Folder on the empty background creates in the selected root')
    await blankMenu()
    await menuAction('New File')
    await type('File name', 'created.txt')
    await pressExplorerKey('Enter', 13)
    await until(hasExplorerText('created.txt'), 'New File on the empty background creates in the selected root')
    assert.ok(await js(`(() => {
      const tabs = document.querySelector('main[data-empty="false"] > header:has([aria-label="Open files"])')
      const active = tabs?.querySelector('[data-tab-id="created.txt"][aria-pressed="true"]')
      return active?.getBoundingClientRect().width > 0 && getComputedStyle(tabs).boxShadow.includes('0px -1px 0px 0px inset')
    })()`), 'Opening a file restores the selected tab and the bottom inset divider behind it')
    await click('Close created.txt')
    assert.ok(await hasEmptyEditorSurface(), 'Closing the last file removes the empty tab strip again')
    await clickText('[aria-label="Project files"] button', 'created.txt')
    await editMonaco('quiet file edit')
    await untilDisk(path.join(alpha, 'created.txt'), 'quiet file edit', 'Native typing should autosave to the selected project file')
    assert.ok(!await js(`document.querySelector('main').innerText.toLowerCase().includes('autosave')`))
    await blankMenu()
    await menuAction('New File')
    await type('File name', 'created.txt')
    await pressExplorerKey('Enter', 13)
    await until("document.querySelector('[data-inline-create] [role=alert]')?.innerText.includes('already exists')", 'Creation must not overwrite an existing file')
    assert.equal(readFileSync(path.join(alpha, 'created.txt'), 'utf8'), 'quiet file edit')
    await pressExplorerKey('Escape', 27)
    await until("!document.querySelector('[data-inline-create]')", 'Escape removes the pending row')
    await contextMenu('created-folder')
    await menuAction('New File')
    await type('File name', 'nested.txt')
    await pressExplorerKey('Enter', 13)
    await until(hasExplorerText('nested.txt'), 'New File belongs inside the chosen folder')
    assert.ok(existsSync(path.join(alpha, 'created-folder/nested.txt')))
    await editMonaco('nested file content')
    await untilDisk(path.join(alpha, 'created-folder/nested.txt'), 'nested file content', 'Flush the nested file edit before rename')
    await js(`(${explorerRow('created-folder')}).focus()`)
    await pressExplorerKey('F2', 113)
    await until("document.activeElement === document.querySelector('[data-inline-rename] input')", 'F2 focuses the folder naming row')
    await type('Folder name', 'src')
    await pressExplorerKey('Enter', 13)
    await until("document.querySelector('[data-inline-rename] [role=alert]')?.innerText.includes('already exists')", 'Folder rename rejects an existing directory')
    await type('Folder name', 'renamed-folder')
    await pressExplorerKey('Enter', 13)
    await until(hasExplorerText('renamed-folder'), 'Renamed folder stays in the tree')
    await until(hasExplorerText('nested.txt'), 'Renamed folder stays expanded')
    assert.equal(readFileSync(path.join(alpha, 'renamed-folder/nested.txt'), 'utf8'), 'nested file content')
    assert.ok(!existsSync(path.join(alpha, 'created-folder')))
    await until("document.querySelector('[aria-label=\"Open files\"] button[aria-pressed=\"true\"]')?.dataset.tabId === 'renamed-folder/nested.txt'", 'The active tab rebinds to the new relative path')
    await until(previewHas('nested'), 'The active tab reopens the same contents at its new path')
    writeFileSync(path.join(alpha, 'renamed-folder/watched-after-rename.txt'), 'watch me')
    await until(hasExplorerText('watched-after-rename.txt'), 'Live Explorer watches follow the renamed folder')
    await editMonaco('edit at the new path')
    await untilDisk(path.join(alpha, 'renamed-folder/nested.txt'), 'edit at the new path', 'The original tab now saves at its new path')
    await click('Close nested.txt')
    await click('Close created.txt')
    const external = path.join(alpha, 'external.txt')
    writeFileSync(external, 'external change fixture')
    await until(hasExplorerText('external.txt'), 'An external create must appear without Refresh')
    const renamed = path.join(alpha, 'renamed-outside.txt')
    renameSync(external, renamed)
    await until(`(${hasExplorerText('renamed-outside.txt')}) && !(${hasExplorerText('external.txt')})`, 'An external rename must replace the old row')
    unlinkSync(renamed)
    await until(`!(${hasExplorerText('renamed-outside.txt')})`, 'An external deletion must remove the row')
    await click('Explorer')
    assert.ok(await js("document.querySelector('nav[aria-label=\"Workspace activity\"]').getClientRects().length > 0"))
    await click('Explorer')
    await clickText('[aria-label="Project files"] button', 'many-files')
    const treeScroller = '[aria-label="Project files"] > [data-empty=false]'
    const lastEntry = '[data-explorer-entry="many-files/zzz-last.txt"]'
    await until(`document.querySelector(${JSON.stringify(treeScroller)})?.scrollHeight >
      document.querySelector(${JSON.stringify(treeScroller)})?.clientHeight`, 'The large folder has scrollable contents')
    let maxMounted = 0
    for (let step = 0; step < 130; step++) {
      const { found, mounted } = await js(`(() => {
        const tree = document.querySelector(${JSON.stringify(treeScroller)})
        const found = !!tree.querySelector(${JSON.stringify(lastEntry)})
        const mounted = tree.querySelectorAll('[data-explorer-entry]').length
        if (!found) tree.scrollTop += tree.clientHeight * 0.85
        return { found, mounted }
      })()`)
      maxMounted = Math.max(maxMounted, mounted)
      if (found) break
      await wait(60)
    }
    assert.ok(await js(`!!document.querySelector(${JSON.stringify(lastEntry)})`), 'Scrolling reaches a file beyond the first 512 entries')
    assert.ok(maxMounted < 200, 'Browsing a large directory does not mount hundreds of rows: ' + maxMounted)
    await clickText(lastEntry, 'zzz-last.txt')
    await until(previewHas('last'), 'An entry on the final page opens normally')
    await click('Close zzz-last.txt')
    assert.ok(await js(`(() => {
      const list = document.querySelector('[aria-label="Project files"] > [data-empty=false]')
      if (list.scrollHeight <= list.clientHeight) return false
      list.scrollTop = list.scrollHeight
      const rect = list.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.bottom - 8
      const target = document.elementFromPoint(x, y)
      if (!target || !list.contains(target) || target.closest('button')) return false
      target.dispatchEvent(new MouseEvent('contextmenu', { clientX: x, clientY: y, bubbles: true, cancelable: true }))
      return true
    })()`), 'The bottom of the scrollable tree is right-clickable background')
    await until("!!document.querySelector('[role=menu][aria-label=\"Explorer actions\"]')", 'Right-clicking the gutter opens Explorer actions')
    assert.ok(await js(`[...document.querySelectorAll('[role=menu][aria-label="Explorer actions"] [role=menuitem]')].some(item =>
      item.textContent.trim() === 'New File')`), 'The gutter uses the background menu')
    await pressExplorerKey('Escape', 27)
    await js("document.querySelector('[aria-label=\"Project files\"] > [data-empty=false]').scrollTop = 0")
    await until(`!!document.querySelector('[data-explorer-entry="many-files"]')`, 'Scrolling back restores the folder row')
    await clickText('[aria-label="Project files"] button', 'many-files')
    await openProjectFile('main.ts')
    await until(previewHas('42'), 'Expected first folder preview')
    await until(statusHas('TypeScript'), 'The workspace status switches to the active file language')
    assert.ok(directoryRequests.some(([, relative]) => relative === 'src'))
    await verifyFirstSyntaxPaint(() => openProjectFile('folding.ts'), 'function demo', 'TypeScript')
    await until(previewHas('foldTarget'), 'Fold fixture source is visible')
    await until("document.querySelectorAll('main .core-guide-indent').length >= 2", 'Nested source shows indentation guides')
    const guideColumns = await js(`[...new Set([...document.querySelectorAll('main .core-guide-indent')]
      .map(guide => Math.round(parseFloat(guide.style.left))))].sort((a, b) => a - b)`)
    assert.equal(guideColumns.length, 2, 'Existing four-space indentation produces one guide per block level')
    assert.ok(guideColumns[1] > guideColumns[0])
    const displayColors = () => js(`(() => {
      const text = document.querySelector('main [class*="breadcrumbs"]')
      let container = text
      while (container && getComputedStyle(container).backgroundColor === 'rgba(0, 0, 0, 0)') container = container.parentElement
      const editor = document.querySelector('main .monaco-editor-background')
      const margin = document.querySelector('main .monaco-editor .margin')
      return [container, editor, margin].map(item => item && getComputedStyle(item).backgroundColor)
    })()`)
    assert.ok(await js(`(() => {
      const line = document.querySelector('main .monaco-editor .line-numbers')
      const style = getComputedStyle(line)
      const canvas = document.createElement('canvas').getContext('2d')
      canvas.font = style.fontSize + ' ' + style.fontFamily
      const digit = canvas.measureText('0').width
      return Math.abs(line.getBoundingClientRect().width - 5 * digit) < 3
    })()`), 'The workspace line-number gutter reserves five character widths')
    const tooltipPoint = await js(`(() => {
      const tab = document.querySelector('[data-tab-id="src/folding.ts"]')
      const rect = tab.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, native: tab.title }
    })()`)
    assert.equal(tooltipPoint.native, '', 'The tab has no native tooltip')
    await mouse('mouseMoved', tooltipPoint.x, tooltipPoint.y)
    await until(`[...document.querySelectorAll('[role=tooltip]:popover-open')].some(tip =>
      tip.textContent === ${JSON.stringify(path.join(alpha, 'src/folding.ts'))})`, 'Tab hover shows the absolute path in the shared tooltip')
    for (const [index, expectedPath] of [path.join(alpha, 'src'), path.join(alpha, 'src/folding.ts')].entries()) {
      const crumbPoint = await js(`(() => {
        const crumb = document.querySelectorAll('[data-editor-breadcrumb] [data-ss-tooltip-trigger]')[${index}]
        const rect = crumb.getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })()`)
      await mouse('mouseMoved', crumbPoint.x, crumbPoint.y)
      await until(`[...document.querySelectorAll('[data-editor-breadcrumb] [role=tooltip]:popover-open')]
        .some(tip => tip.textContent === ${JSON.stringify(expectedPath)})`, 'Breadcrumb segment shows only its absolute path')
      assert.ok(await js(`(() => {
        const label = document.querySelectorAll('[data-editor-breadcrumb] [data-ss-tooltip-trigger] button')[${index}]
        const style = getComputedStyle(label)
        const path = label.closest('[aria-label="Current file path"]')
        const resting = getComputedStyle(path).color
        const labels = [...path.querySelectorAll('button')]
        const divider = path.querySelector('svg')
        return label.matches(':hover') && style.textDecorationLine === 'none' &&
          style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.color !== resting &&
          labels.every((entry, i) => getComputedStyle(entry).color === (i <= ${index} ? style.color : resting)) &&
          getComputedStyle(divider).color === (${index} === 0 ? resting : style.color)
      })()`), 'Only the hovered breadcrumb prefix and its dividers brighten')
    }
    await js(`document.querySelector('[data-explorer-entry="src"]').click()`)
    await until(`!document.querySelector('[data-explorer-entry="src/folding.ts"]')`, 'Collapse the active file’s parent')
    await js(`document.querySelector('nav[aria-label="Workspace activity"] button[aria-label="Explorer"]').click()`)
    await until(`!document.querySelector('[aria-label="Project files"]')?.checkVisibility()`, 'Hide Explorer before revealing the breadcrumb')
    await js(`document.querySelector('[data-editor-breadcrumb] button').click()`)
    await until(`document.querySelector('[aria-label="Project files"]')?.checkVisibility() &&
      document.querySelector('[data-explorer-entry="src"]')?.getAttribute('aria-expanded') === 'true' &&
      document.querySelector('[data-explorer-entry="src/folding.ts"]') &&
      document.querySelector('[data-explorer-entry="src"]')?.className.includes('explorerSelected')`,
      'A folder breadcrumb expands and selects the folder in Explorer')
    await js(`[...document.querySelectorAll('[data-editor-breadcrumb] [data-ss-tooltip-trigger] button')].at(-1).focus()`)
    await pressExplorerKey('Enter', 13)
    await until(`document.querySelector('[data-explorer-entry="src/folding.ts"]')?.getAttribute('aria-current') === 'true'`,
      'Enter on the filename breadcrumb selects the active file without replacing its tab')
    const firstColors = await displayColors()
    assert.ok(firstColors[0] && firstColors.every(color => color === firstColors[0]), 'Light breadcrumb, editor, and gutter match')
    const oldTheme = await js("document.documentElement.dataset.theme")
    await js("document.documentElement.dataset.theme = 'dark'")
    const darkColors = await displayColors()
    assert.notEqual(darkColors[0], firstColors[0], 'Dark theme switches document surfaces')
    assert.ok(darkColors.every(color => color === darkColors[0]), 'Dark breadcrumb, editor, and gutter match')
    await js(`document.documentElement.dataset.theme = ${JSON.stringify(oldTheme)}`)
    const foldSelector = 'main .monaco-editor .codicon-folding-expanded'
    const unfoldSelector = 'main .monaco-editor .codicon-folding-collapsed'
    await until(`!!document.querySelector(${JSON.stringify(foldSelector)})`, 'Foldable source creates a Monaco gutter control')
    const foldPoint = async selector => js(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
    const collapse = await foldPoint(foldSelector)
    await mouse('mouseMoved', collapse.x, collapse.y)
    await until(`getComputedStyle(document.querySelector(${JSON.stringify(foldSelector)})).opacity === '1'`, 'Folding chevron appears when the gutter is hovered')
    await until("Array.from(document.querySelectorAll('[role=tooltip]')).some(tip => tip.matches('[data-ss-floating]') && tip.textContent === 'Click to collapse the range.')", 'Folding uses the SoftSurface tooltip')
    assert.equal(await js(`document.querySelector(${JSON.stringify(foldSelector)}).getAttribute('title')`), null, 'Native folding tooltip is suppressed')
    await mouse('mousePressed', collapse.x, collapse.y, true)
    await mouse('mouseReleased', collapse.x, collapse.y)
    await until(`!!document.querySelector(${JSON.stringify(unfoldSelector)}) && !(${previewHas('foldTarget')}) && (${previewHas('stillVisible')})`, 'Gutter click hides only the folded range')
    const expand = await foldPoint(unfoldSelector)
    await mouse('mousePressed', expand.x, expand.y, true)
    await mouse('mouseReleased', expand.x, expand.y)
    await until(previewHas('foldTarget'), 'Clicking the collapsed chevron restores the code')
    assert.equal(readFileSync(path.join(alpha, 'src/folding.ts'), 'utf8'), foldingSource, 'Folding never writes the file')
    const editorGeometry = () => js(`(() => {
      const breadcrumb = document.querySelector('[data-editor-breadcrumb]').getBoundingClientRect()
      const lines = document.querySelector('main .monaco-editor .view-lines').getBoundingClientRect()
      return [breadcrumb.height, lines.top, lines.left]
    })()`)
    const originalGeometry = await editorGeometry()
    assert.ok(originalGeometry[0] < 28, 'The breadcrumb keeps its original compact text-row height')
    releasePreview = undefined
    delayPreview = true
    await openProjectFile(longBreadcrumbName)
    await until("!!document.querySelector('main [data-source-loading]')", 'The next file shows the editor shell during its read')
    assert.ok(!await js("/Loading (file|editor)/i.test(document.querySelector('main').innerText)"),
      'The editor shell has no visible loading message')
    for (let attempt = 0; !releasePreview && attempt < 50; attempt++) await wait(20)
    assert.ok(releasePreview, 'The read is held while measuring the loading state')
    assert.equal(await js("document.querySelector('[data-editor-breadcrumb]').getBoundingClientRect().height"), originalGeometry[0],
      'The compact breadcrumb keeps its height while the next file is loading')
    releasePreview()
    await until(previewHas('Long'), 'A long Markdown filename is open in the source editor')
    assert.ok(await js("!document.querySelector('[data-editor-breadcrumb] button[aria-keyshortcuts]')"),
      'Markdown source uses the keyboard shortcut rather than a Preview button')
    assert.deepEqual(await editorGeometry(), originalGeometry, 'A long path does not shift the editor')
    await click('Close ' + longBreadcrumbName)
    await click('Close folding.ts')

    await verifyFirstSyntaxPaint(() => clickText('[data-explorer-entry="src/.env"]', '.env'), 'DOT_SAMPLE_KEY', '.env')
    await click('Close .env')

    await openProjectFile('cache-a.ts')
    await until(previewHas('cached0'), 'Long cache fixture opens')
    await js("document.querySelector('main .monaco-editor textarea, main .monaco-editor .native-edit-context, main .monaco-editor [contenteditable]').focus()")
    const endOfFile = { key: 'End', code: 'End', windowsVirtualKeyCode: 35, modifiers: 2 }
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...endOfFile, type: 'rawKeyDown' })
    await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...endOfFile, type: 'keyUp' })
    await until(previewHas('retained'), 'Scroll to the bottom of the first tab')
    const commentColorExpression = `(() => {
      const line = [...document.querySelectorAll('main .monaco-editor .view-line')]
        .find(entry => entry.textContent.includes('retained'))
      const token = [...line?.querySelectorAll('span[class^="mtk"]') ?? []]
        .find(entry => entry.textContent.includes('retained'))
      return token ? getComputedStyle(token).color : null
    })()`
    await until(commentColorExpression, 'TypeScript comment is tokenized')
    const commentColor = await js(commentColorExpression)
    await openProjectFile('cache-b.ts')
    await until(previewHas('otherCachedFile'), 'Switch to a second text tab')
    const modifiedCacheFixture = cacheFixture.replace('cached139', 'updated139')
    releasePreview = undefined
    delayPreview = true
    await clickFileTab('cache-a.ts')
    try {
      await until(previewHas('cached139'), 'Warm tab shows cached content at its saved scroll position before the disk check finishes')
    } catch (error) {
      console.error('Warm tab state:', await js("document.querySelector('main')?.innerText.slice(0, 450)"))
      throw error
    }
    assert.ok(!await js("document.querySelector('main [data-source-loading]')"), 'A cached document does not show the loading shell')
    assert.equal(await js(commentColorExpression), commentColor, 'A cached model keeps its comment highlighting on first render')
    assert.ok(readFileSync(path.join(alpha, 'src/cache-a.ts'), 'utf8').endsWith('// retained tab comment'))
    for (let attempt = 0; !releasePreview && attempt < 50; attempt++) await wait(20)
    assert.ok(releasePreview, 'Warm tab still verifies the disk version')
    writeFileSync(path.join(alpha, 'src/cache-a.ts'), modifiedCacheFixture)
    releasePreview()
    await until(previewHas('updated139'), 'Background verification applies an external edit to the warm tab')
    await click('Close cache-a.ts')
    await click('Close cache-b.ts')

    const sourceTokenColors = filename => js(`(() => {
      const lines = [...document.querySelectorAll('main .monaco-editor .view-line')]
      const line = lines.find(item => item.textContent.includes(${JSON.stringify(filename)}))
      return new Set([...line?.querySelectorAll('span[class^="mtk"]') ?? []]
        .filter(token => token.textContent.trim()).map(token => getComputedStyle(token).color)).size
    })()`)
    await openProjectFile('.env.local')
    await until(previewHas('EXAMPLE_COLOR'), 'Environment fixture opened without accessing a real .env')
    for (let attempt = 0; attempt < 15 && await sourceTokenColors('EXAMPLE_COLOR') < 2; attempt++) await wait(100)
    assert.ok(await sourceTokenColors('EXAMPLE_COLOR') >= 2, 'Environment keys and quoted values receive distinct colors')
    await click('Close .env.local')
    await openProjectFile('syntax-sample.toml')
    await until(previewHas('blue'), 'TOML fixture opened')
    for (let attempt = 0; attempt < 15 && await sourceTokenColors('blue') < 2; attempt++) await wait(100)
    assert.ok(await sourceTokenColors('blue') >= 2, 'TOML settings and string values receive distinct colors')
    await click('Close syntax-sample.toml')

    await openProjectFile('preview.png')
    await until("document.querySelector('[aria-label=\"Image preview\"] img')?.naturalWidth === 1", 'Raster image opens directly as an image')
    assert.ok(!await js("document.querySelector('main [data-code-editor]')"), 'Raster images do not open Monaco')
    await click('Close preview.png')

    await openProjectFile('bad.png')
    await until("document.querySelector('main [role=alert]')?.innerText.includes('does not match')", 'Mislabeled images are not passed to the viewer')
    await click('Close bad.png')
    await openProjectFile('too-large.png')
    await until("document.querySelector('main [role=alert]')?.innerText.includes('12 MiB')", 'Image reads stay bounded')
    await click('Close too-large.png')

    const togglePreviewShortcut = async () => {
      const params = { key: 'V', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 10 }
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' })
      await win.webContents.debugger.sendCommand('Input.dispatchKeyEvent', { ...params, type: 'keyUp' })
    }
    await openProjectFile('preview.svg')
    await until(previewHas('fixture-svg-shape'), 'SVG opens in source mode first')
    assert.ok(!await js("Boolean(document.querySelector('main [data-editor-breadcrumb] button[aria-keyshortcuts]'))"),
      'SVG source has no Preview button')
    const previewButtons = '[aria-label="Open files"] [data-tab-id^="svg-preview:"]'
    const previewImage = '[aria-label="SVG preview"] img'
    await js(`document.querySelector('[data-tab-id="src/preview.svg"]').focus()`)
    await togglePreviewShortcut()
    await until(`document.querySelector(${JSON.stringify(previewImage)})?.naturalWidth === 16`, 'Ctrl+Shift+V opens the SVG image in a separate tab')
    assert.ok(await js(`Boolean(document.querySelector('[data-tab-id="src/preview.svg"]') &&
      document.querySelector('[aria-label="preview.svg (Preview)"][aria-pressed="true"] .lucide-eye'))`))
    assert.ok(!await js("Boolean(document.querySelector('#fixture-svg-shape'))"), 'SVG markup is never inserted into the app DOM')
    assert.ok(await js(`(() => {
      const tab = document.querySelector('[aria-label="preview.svg (Preview)"][aria-pressed="true"]')
      const eye = tab.querySelector('.lucide-eye')
      const tabFrame = tab.closest('[data-active]')
      const root = document.documentElement
      const initialTheme = root.dataset.theme
      try {
        return tab.textContent.trim() === 'preview.svg' && ['light', 'dark'].every(theme => {
          root.dataset.theme = theme
          return getComputedStyle(eye).stroke === getComputedStyle(tabFrame).borderTopColor &&
            getComputedStyle(eye).stroke !== getComputedStyle(tab).color
        })
      } finally {
        root.dataset.theme = initialTheme
      }
    })()`), 'The preview tab displays only its filename and its eye uses the active accent in both themes')
    const svgView = '[aria-label="SVG preview"]'
    assert.deepEqual(await js(`[...document.querySelectorAll(${JSON.stringify(svgView + ' button')})].map(button => button.getAttribute('aria-label'))
      .filter(label => !label.includes('SVG'))`), ['Zoom out', 'Zoom in', 'Fit and center', 'More diagram actions'])
    assert.ok(!await js(`[...document.querySelectorAll(${JSON.stringify(svgView + ' button')})].some(button =>
      /Copy as image|Save image|Expand diagram|More diagram actions/.test(button.getAttribute('aria-label')) && button.getClientRects().length)`),
      'The SVG viewer omits image export, expand, and overflow buttons')
    await until(`document.querySelector('[aria-label="SVG navigation"] output')?.textContent.trim() === '1 / 2'`,
      'Pager includes only the two same-folder SVGs')
    assert.ok(await js(`(() => {
      const controls = document.querySelector('[aria-label="SVG preview controls"]')
      const preview = controls.closest('[aria-label="SVG preview"]')
      const a = controls.getBoundingClientRect(), b = preview.getBoundingClientRect()
      return !!controls.querySelector('button[aria-label="Fit and center"]') &&
        !!controls.querySelector('[aria-label="SVG navigation"]') &&
        getComputedStyle(controls).position === 'absolute' && Math.abs(b.bottom - a.bottom - 16) < 0.5
    })()`), 'Zoom and pagination share one floating bottom bar')
    assert.ok(await js(`(() => {
      const radius = label => getComputedStyle(document.querySelector(
        '[aria-label="SVG preview controls"] button[aria-label="' + label + '"]'
      )).borderTopLeftRadius
      return ['Zoom in', 'Zoom out'].every(label => radius(label) === radius('Next SVG'))
    })()`), 'Zoom hover corners match the pager buttons')
    await click('Zoom in')
    await until(`parseFloat(document.querySelector(${JSON.stringify(previewImage)}).style.width) > 16`, 'The viewer reuses zoom')
    await click('Fit and center')
    await until(`parseFloat(document.querySelector(${JSON.stringify(previewImage)}).style.width) === 16`, 'Fit and center restores fitted zoom')
    await click('Next SVG')
    await until(`document.querySelector(${JSON.stringify(previewImage)})?.naturalWidth === 22 &&
      document.querySelector('[aria-label="SVG navigation"] output')?.textContent.trim() === '2 / 2'`, 'Next displays the same-folder sibling')
    assert.ok(await js(`document.querySelector('[aria-label="Next SVG"]').disabled &&
      !document.querySelector('[data-tab-id="src/second.svg"]') &&
      !!document.querySelector('[aria-label="second.svg (Preview)"][aria-pressed="true"]')`))
    await click('Previous SVG')
    await until(`document.querySelector(${JSON.stringify(previewImage)})?.naturalWidth === 16`, 'Previous displays the original SVG')
    await clickFileTab('preview.svg')
    await until(`!document.querySelector(${JSON.stringify(svgView)}) && !!document.querySelector('main [data-code-editor]')?.clientHeight`,
      'Selecting the source tab restores the same editable SVG')
    await togglePreviewShortcut()
    await until(`document.querySelector(${JSON.stringify(previewImage)})?.naturalWidth === 16`, 'Reopening focuses the existing SVG preview')
    assert.equal(await js(`document.querySelectorAll(${JSON.stringify(previewButtons)}).length`), 1)
    await click('Close preview.svg (Preview)')
    await until(`!document.querySelector(${JSON.stringify(svgView)}) && !!document.querySelector('main [data-code-editor]')?.clientHeight`,
      'Closing the preview leaves the source intact')
    await click('Close preview.svg')

    await openProjectFile('preview.md')
    await until(previewHas('Preview'), 'Markdown opens in source mode first')
    await js(`document.querySelector('[data-tab-id="src/preview.md"]').focus()`)
    await togglePreviewShortcut()
    try {
      await until("document.querySelector('[aria-label=\"Markdown preview\"] h1 > span')?.textContent === 'Preview fixture'", 'Ctrl+Shift+V renders Markdown')
    } catch (error) {
      console.error(await js("({ heading: document.querySelector('[aria-label=\"Markdown preview\"] h1')?.textContent, preview: document.querySelector('[aria-label=\"Markdown preview\"]')?.innerText?.slice(0, 200), pressed: document.querySelector('main [aria-keyshortcuts]')?.getAttribute('aria-pressed') })"))
      throw error
    }
    assert.ok(!await js("document.querySelector('#fixture-raw-html, [aria-label=\"Markdown preview\"] img')"), 'Markdown preview skips raw HTML and automatic remote images')
    assert.ok(await js(`Boolean(document.querySelector('[data-tab-id="markdown-preview:src/preview.md"][aria-pressed="true"] .lucide-eye'))`))
    await togglePreviewShortcut()
    await until("!document.querySelector('[aria-label=\"Markdown preview\"]') && !!document.querySelector('main [data-code-editor]')?.clientHeight", 'Markdown returns to its source editor')
    await click('Close preview.md')
    await openProjectFile('binary.dat')
    await until("document.body.innerText.includes('not supported as a text preview')", 'Binary preview must be refused')
    await openProjectFile('large.txt')
    await until("document.body.innerText.includes('Large text preview is read-only') && " + previewHas('largePreviewStartsHere'), 'Large text opens as a read-only plain-text preview')
    await openProjectFile('main.ts')
    await until(previewHas('42'), 'Expected selected text file again')
    await click('Close binary.dat')
    await click('Close large.txt')
    await checkDocumentLineEndings()
    await openProjectFile('conflict.txt')
    await until(previewHas('conflict'), 'Conflict fixture should open')
    delaySave = true
    await editMonaco('my local file edit')
    for (let attempt = 0; !releaseSave && attempt < 70; attempt++) await wait(100)
    assert.ok(releaseSave, 'A real pending save should reach Electron')
    writeFileSync(path.join(alpha, 'src/conflict.txt'), 'external edit wins')
    releaseSave()
    await until("document.querySelector('main [role=alert]')?.innerText.includes('file changed')", 'Autosave should expose an external-file conflict')
    await until(previewHas('local'), 'An external-file conflict must keep the edit in the buffer')
    assert.equal(readFileSync(path.join(alpha, 'src/conflict.txt'), 'utf8'), 'external edit wins')
    await contextMenu('conflict.txt')
    assert.ok(await js(`[...document.querySelectorAll('[aria-label="Explorer actions"] [role="menuitem"]')]
      .filter(item => ['Delete', 'Rename'].includes(item.textContent.trim())).every(item => item.disabled)`))
    await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))")
    await click('Close conflict.txt')
    assert.ok(await js(`!!document.querySelector('[aria-label="Close conflict.txt"]')`), 'Closing the tab must not discard the conflicted draft')
    await clickText('main button', 'Reload from disk')
    await clickText('dialog[open] button', 'Keep my edits')
    await until(previewHas('local'), 'Cancel reload must retain the draft')
    await clickText('main button', 'Reload from disk')
    await clickText('dialog[open] button', 'Discard and reload')
    await until(previewHas('wins'), 'Explicit discard then reload shows external data')
    await click('Close conflict.txt')
    await openProjectFile('first-edit.txt')
    await until(previewHas('first'), 'Open the first independent save fixture')
    releaseSave = undefined
    delaySave = true
    await editMonaco('first changed')
    for (let attempt = 0; !releaseSave && attempt < 70; attempt++) await wait(100)
    assert.ok(releaseSave, 'The first file save should be held independently')
    await openProjectFile('second-edit.txt')
    await until(previewHas('second'), 'Open the second independent save fixture')
    await editMonaco('second changed')
    await untilDisk(path.join(alpha, 'src/second-edit.txt'), 'second changed', 'A different file must save while the first is pending')
    assert.equal(readFileSync(path.join(alpha, 'src/first-edit.txt'), 'utf8'), 'first base')
    releaseSave()
    await untilDisk(path.join(alpha, 'src/first-edit.txt'), 'first changed', 'Completing the held save updates only its own file')
    await until(previewHas('second'), 'An old save acknowledgement must not replace the active file buffer')
    await click('Close first-edit.txt')
    await click('Close second-edit.txt')
    await openProjectFile('deleted-edit.txt')
    await until(previewHas('deletion'), 'Open the deletion fixture')
    releaseSave = undefined
    delaySave = true
    await editMonaco('keep this after external deletion')
    for (let attempt = 0; !releaseSave && attempt < 70; attempt++) await wait(100)
    assert.ok(releaseSave, 'The deletion fixture save should be pending')
    unlinkSync(path.join(alpha, 'src/deleted-edit.txt'))
    releaseSave()
    await until("document.querySelector('main [role=alert]')?.innerText.includes('removed outside')", 'Autosave must not recreate a file deleted outside TideCode')
    assert.ok(!existsSync(path.join(alpha, 'src/deleted-edit.txt')))
    win.close()
    await until("document.querySelector('dialog[open]')?.innerText.includes('Unsaved file edits')", 'Closing the window must protect a conflicted local edit')
    await clickText('dialog[open] button', 'Keep TideCode open')
    await until(previewHas('keep'), 'The app-close guard keeps the local text')
    await clickText('main button', 'Reload from disk')
    await clickText('dialog[open] button', 'Discard and reload')
    await until("!document.querySelector('[data-tab-id=\"src/deleted-edit.txt\"]')",'Discarding a missing draft closes its now-clean file tab')
    const crashResult = await js(`window.tidecodeProjects.listProjects().then(result =>
      window.tidecodeProjects.readDocument(result.value.find(project => project.name === 'Alpha').id, 'src/interrupted.txt'))`)
    assert.ok(!crashResult.ok && crashResult.message.includes('interrupted save'))
    assert.equal(readFileSync(path.join(crashFolder, 'original.txt'), 'utf8'), 'interrupted original')
    assert.equal(readFileSync(path.join(crashFolder, 'edited.txt'), 'utf8'), 'interrupted edit')
    assert.ok(!existsSync(path.join(alpha, 'src/interrupted.txt')))
    await openProjectFile('main.ts')
    writeFileSync(path.join(alpha, 'src/main.ts'), 'const answer = 420;')
    await until(previewHas('420'), 'An external save must update the selected read-only preview')
    await clickText('[aria-label="Project files"] button', 'src')
    writeFileSync(path.join(alpha, 'src/main.ts'), 'const answer = 42;')
    await until(`(${previewHas('42')}) && !(${previewHas('420')})`, 'The open file’s parent stays watched even if collapsed')
    await clickText('[aria-label="Project files"] button', 'src')
    await until(hasExplorerText('main.ts'), 'Expected file tree after expanding')
    await contextMenu('main.ts')
    assert.deepEqual(await js(`[...document.querySelectorAll('[aria-label="Explorer actions"] [role=menuitem]')].map(item => item.textContent.trim())`), ['Open', 'Delete', 'Rename', 'Cut', 'Copy', 'Copy Path', 'Copy Relative Path'])
    await menuAction('Copy Path')
    assert.equal(copiedText, path.join(alpha, 'src', 'main.ts'))
    await contextMenu('main.ts')
    await menuAction('Copy Relative Path')
    assert.equal(copiedText, 'src/main.ts')
    await contextMenu('src')
    assert.ok(!await js(`[...document.querySelectorAll('[aria-label="Explorer actions"] [role=menuitem]')]
      .some(item => /^(?:Expand|Collapse) Folder$/.test(item.textContent.trim()))`), 'Folder expansion stays on the tree row, not the menu')
    await menuAction('Copy Path')
    assert.equal(copiedText, path.join(alpha, 'src'))
    await openProjectFile('rename-clean.txt')
    await until(previewHas('preserve'), 'Rename fixture should open as a clean tab')
    const oldName = path.join(alpha, 'src/rename-clean.txt')
    const renamedFile = path.join(alpha, 'src/renamed-clean.md')
    const inode = statSync(oldName).ino
    const regular = await rowSurface('rename-clean.txt')
    await js(`(${explorerRow('rename-clean.txt')}).focus()`)
    await pressExplorerKey('F2', 113)
    await until(`document.querySelector(${JSON.stringify(renameField)}) === document.activeElement`, 'F2 opens and focuses inline Rename')
    assert.deepEqual(await renameSelection(), ['rename-clean.txt', 0, 12])
    const renameDesign = await js(`(() => {
      const field = document.querySelector(${JSON.stringify(renameField)})
      const row = ${explorerRow('rename-clean.txt')}
      const input = getComputedStyle(field)
      const rowBox = row.getBoundingClientRect()
      const box = field.getBoundingClientRect()
      return { sibling: row.parentElement === field.form.parentElement && !field.closest('button'), h: rowBox.height,
        inset: box.left - rowBox.left, font: input.fontSize, fill: input.backgroundColor,
        radius: input.borderRadius, border: input.borderTopWidth, outline: input.outlineStyle,
        rowFill: getComputedStyle(row).backgroundColor, glyphs: row.querySelectorAll('svg').length,
        inputCenter: box.top + box.height / 2 - (rowBox.top + rowBox.height / 2) }
    })()`)
    assert.deepEqual(renameDesign, { sibling: true, h: 32, inset: regular.labelOffset, font: '14px',
      fill: 'rgba(0, 0, 0, 0)', radius: '0px', border: '0px', outline: 'none', rowFill: 'rgb(240, 242, 240)', glyphs: 1,
      inputCenter: 0 }, 'Rename reproduces the V1 flat inline field on the original icon row')
    await type('File name', 'cancelled-rename.txt')
    await pressExplorerKey('Escape', 27)
    assert.ok((await rowSurface('rename-clean.txt')).focused, 'Keyboard cancellation returns focus to the original file row')
    assert.ok(existsSync(oldName))
    assert.ok(!existsSync(path.join(alpha, 'src/cancelled-rename.txt')))
    const beforeRenameRequests = renameRequests
    await inlineRename('rename-clean.txt')
    await pressExplorerKey('Enter', 13)
    assert.equal(renameRequests, beforeRenameRequests, 'Submitting the unchanged filename performs no filesystem operation')
    await inlineRename('rename-clean.txt')
    await type('File name', 'blurred-rename.txt')
    await clickFileTab('rename-clean.txt')
    assert.ok(!await js(`document.querySelector(${JSON.stringify(renameField)})`))
    assert.ok(!existsSync(path.join(alpha, 'src/blurred-rename.txt')))
    assert.equal(renameRequests, beforeRenameRequests, 'Clicking elsewhere cancels without saving')
    await inlineRename('rename-clean.txt')
    await type('File name', 'name-taken.txt')
    await pressExplorerKey('Enter', 13)
    await until(renameAlert('already exists'), 'Rename must refuse an existing destination inline')
    assert.equal((await renameSelection())[0], 'name-taken.txt', 'Keep the proposed name on validation error')
    assert.equal(readFileSync(path.join(alpha, 'src/name-taken.txt'), 'utf8'), 'keep this name untouched')
    assert.ok(existsSync(oldName))
    await type('File name', 'RENAME-CLEAN.TXT')
    await pressExplorerKey('Enter', 13)
    await until(renameAlert('letter case'), 'Case-only rename stays outside this pass')
    await type('File name', 'renamed-clean.txt')
    await js(`(() => {
      const field = document.querySelector(${JSON.stringify(renameField)})
      field.setSelectionRange(field.value.length - 3, field.value.length)
    })()`)
    await win.webContents.insertText('md')
    assert.equal((await renameSelection())[0], 'renamed-clean.md', 'The extension is editable')
    releaseRename = undefined
    delayRename = true
    await pressExplorerKey('Enter', 13)
    for (let attempt = 0; !releaseRename && attempt < 30; attempt++) await wait(100)
    assert.ok(releaseRename, 'The synthetic rename should be pending')
    await until("document.querySelector('main [data-code-editor]')?.dataset.readOnly === 'true'", 'A pending rename locks just the involved editor')
    await pressExplorerKey('Escape', 27)
    assert.equal((await renameSelection())[0], 'renamed-clean.md', 'Escape must not pretend a submitted rename can be canceled')
    releaseRename()
    await until(hasExplorerText('renamed-clean.md'), 'Successful rename updates the Explorer')
    await until("!!document.querySelector('[aria-label=\"Close renamed-clean.md\"]')", 'Renaming must rebind the clean open tab')
    await until(`document.activeElement === (${explorerRow('renamed-clean.md')})`, 'Successful rename returns focus to the new row')
    assert.ok(!existsSync(oldName))
    assert.equal(statSync(renamedFile).ino, inode, 'Rename should preserve the original file identity')
    assert.equal(readFileSync(renamedFile, 'utf8'), 'preserve the clean editor tab')
    await until("document.querySelector('main [data-code-editor]')?.dataset.readOnly === 'false'", 'The rename releases the editor write lock')
    await click('Close renamed-clean.md')
    await inlineRename('rename-stale.txt')
    await type('File name', 'rename-never.md')
    releaseRename = undefined
    delayRename = true
    await pressExplorerKey('Enter', 13)
    for (let attempt = 0; !releaseRename && attempt < 30; attempt++) await wait(100)
    assert.ok(releaseRename)
    writeFileSync(path.join(alpha, 'src/rename-stale.txt'), 'modified outside while rename was pending')
    releaseRename()
    await until(renameAlert('changed'), 'A file changed outside the app must not be renamed from a stale capture')
    assert.equal(readFileSync(path.join(alpha, 'src/rename-stale.txt'), 'utf8'), 'modified outside while rename was pending')
    assert.ok(!existsSync(path.join(alpha, 'src/rename-never.md')))
    await pressExplorerKey('Escape', 27)

    await openProjectFile('recycle-me.txt')
    await until(previewHas('recycle'), 'Recycle fixture should open as a clean tab')
    await contextMenu('recycle-me.txt')
    await menuAction('Delete')
    assert.equal(await js("Boolean(document.querySelector('dialog[open]'))"), false, 'Context-menu Delete skips confirmation')
    await until(`!(${hasExplorerText('recycle-me.txt')})`, 'Successful recycle updates Explorer')
    assert.deepEqual(simulatedRecycles, ['recycle-me.txt'])
    await until("!document.querySelector('[aria-label=\"Close recycle-me.txt\"]')", 'Only a confirmed successful recycle closes the tab')
    assert.equal(readFileSync(path.join(simulatedBin, 'recycle-me.txt'), 'utf8'), 'recycle fixture contents')

    await openProjectFile('recycle-refused.txt')
    await contextMenu('recycle-refused.txt')
    const beforeRefusal = explorerReplyCount('recycle-file')
    await menuAction('Delete')
    assert.match((await waitForExplorerReply('recycle-file', beforeRefusal)).message, /No permanent deletion/)
    assert.ok(existsSync(path.join(alpha, 'src/recycle-refused.txt')))
    assert.ok(await js("!!document.querySelector('[aria-label=\"Close recycle-refused.txt\"]')"))
    await click('Close recycle-refused.txt')
    await contextMenu('recycle-stale.txt')
    const beforeStale = explorerReplyCount('recycle-file')
    delayRecycle = true
    await menuAction('Delete')
    for (let attempt = 0; !releaseRecycle && attempt < 50; attempt++) await wait(20)
    assert.ok(releaseRecycle, 'Recycle request captured the file before the external edit')
    writeFileSync(path.join(alpha, 'src/recycle-stale.txt'), 'external change after delete started')
    releaseRecycle()
    assert.match((await waitForExplorerReply('recycle-file', beforeStale)).message, /selected file changed/i)
    assert.deepEqual(simulatedRecycles, ['recycle-me.txt', 'recycle-refused.txt'])
    assert.equal(readFileSync(path.join(alpha, 'src/recycle-stale.txt'), 'utf8'), 'external change after delete started')

    await contextMenu('main.ts')
    await menuAction('Copy')
    await contextMenu('transfer-target', true)
    await menuAction('Paste')
    const copied = path.join(alpha, 'transfer-target/main.ts')
    await untilDisk(copied, 'const answer = 42;', 'Copy should finish without a success message')
    assert.ok(!await js("document.body.innerText.includes('Copied main.ts')"))
    assert.equal(readFileSync(copied, 'utf8'), 'const answer = 42;')
    await explorerShortcut('transfer-target', 'v')
    await until("document.querySelector('dialog[open]')?.innerText.includes('already exists')", 'A name collision must refuse overwrite')
    await clickText('dialog[open] button', 'OK')
    assert.equal(readFileSync(copied, 'utf8'), 'const answer = 42;')
    await explorerShortcut('stale.txt', 'c')
    writeFileSync(path.join(alpha, 'src/stale.txt'), 'externally replaced source must not be copied')
    await explorerShortcut('transfer-target', 'v')
    await until("document.querySelector('dialog[open]')?.innerText.includes('source file changed')", 'Changed source must require a new copy')
    await clickText('dialog[open] button', 'OK')
    assert.ok(!existsSync(path.join(alpha, 'transfer-target/stale.txt')))
    await openProjectFile('move-me.txt')
    await until(previewHas('destination'), 'Open the file before moving it')
    const moved = path.join(alpha, 'transfer-target/move-me.txt')
    const beforeCollision = explorerReplyCount('transfer-entries')
    await dropOnFolder('main.ts', 'transfer-target')
    assert.match((await waitForExplorerReply('transfer-entries', beforeCollision)).message, /already exists/i,
      'A conflicting drop never replaces either file')
    assert.equal(readFileSync(copied, 'utf8'), 'const answer = 42;')
    assert.equal(readFileSync(path.join(alpha, 'src/main.ts'), 'utf8'), 'const answer = 42;')
    assert.ok(!await js("document.querySelector('dialog[open]')"), 'A conflicting drop stays quiet')
    const beforeMove = explorerReplyCount('transfer-entries')
    await dropOnFolder('move-me.txt', 'transfer-target')
    assert.ok((await waitForExplorerReply('transfer-entries', beforeMove)).ok, 'The move finishes before checking source removal')
    await untilDisk(moved, 'drag destination fixture', 'Drop moves the file immediately')
    assert.ok(!await js("document.body.innerText.includes('Moved move-me.txt to transfer-target')"), 'Successful drops do not show a notification')
    assert.ok(!await js("document.querySelector('dialog[open]')"), 'A successful drop has no dialog')
    assert.equal(readFileSync(moved, 'utf8'), 'drag destination fixture')
    assert.ok(!existsSync(path.join(alpha, 'src/move-me.txt')))
    await until(previewHas('destination'), 'Moving the open file should rebind its tab and preview')
    await click('Close move-me.txt')
    await openProjectFile('main.ts')
    await until(previewHas('42'), 'Return to the main file for project-switch assertions')
    assert.ok(await js("!!document.querySelector('[aria-label=\"Open files\"] button[aria-pressed=true]')"))
    assert.ok(await js("!!document.querySelector('.monaco-editor')"))
    await click('Chat history')
    assert.equal(await js(`document.querySelector('[aria-label="Search chat history in Alpha"]').placeholder`), 'Search chat history in Alpha')
    assert.ok(!await dialogTextHas('Project: Alpha'))
    assert.ok(await dialogTextHas('No conversations yet'))
    assert.ok(await js(`document.activeElement.getAttribute('aria-label') === 'Search chat history in Alpha'`))
    assert.ok(await js(`!!document.querySelector('dialog[open] [data-command-results]')`))
    await win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
    await wait(150)
    assert.ok(await js("!document.querySelector('dialog[open]')"))
    assert.ok(await js("document.querySelector('section[aria-label=\"AI conversation\"]').getBoundingClientRect().width > 250"))
    assert.ok(await js("!!document.querySelector('.monaco-editor')"))
    if (process.env.TIDECODE_SMOKE_SCREENSHOT) require('node:fs').writeFileSync(process.env.TIDECODE_SMOKE_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
    win.setSize(760, 720)
    await wait(200)
    assert.ok(await js("document.querySelector('section[aria-label=\"AI conversation\"]').getBoundingClientRect().height > 100"))
    assert.ok(await js("document.querySelector('nav[aria-label=\"Workspace activity\"]').getBoundingClientRect().width > 30"))
    await click('Chat history')
    assert.ok(await js(`document.querySelector('dialog[open]').getBoundingClientRect().width <= 720`))
    await closeDialog()
    win.setSize(1280, 800)
    await wait(150)
    await click('Collapse AI chat')
    await click('Open AI chat')
    await type('Message', 'Alpha thread')
    const letDefaultRun = await js(`document.querySelector('[aria-label="Message"]').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))`)
    assert.ok(letDefaultRun, 'Shift+Enter should retain the browser’s newline action')
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), 'Alpha thread')
    const enterHandled = await js(`!document.querySelector('[aria-label="Message"]').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`)
    assert.ok(enterHandled, 'Enter should submit the composer')
    await waitForThread('Alpha thread')
    await click('New chat')
    assert.ok(!await js(`document.querySelector('[data-command-id="choose-project"]')`))
    assert.ok(!await js(`document.querySelector('[data-command-id="add-project"]')`))
    assert.equal(await js(`document.querySelector('[data-command-id="new-thread"] [data-command-label]').textContent`), 'New thread')
    assert.ok(!await js(`document.querySelector('[data-command-id="new-thread"] [data-command-trailing]')`))
    assert.equal(await js(`document.querySelector('[aria-label="Search commands and threads"]').placeholder`), 'Search commands and threads')
    assert.deepEqual(await launcherRecent(), ['Alpha thread'])
    for (const selector of ['[data-command-id="new-thread"]', '[data-command-id="settings"]', '[data-command-id^="thread-"]']) {
      assert.deepEqual(await rowSize(selector), [36, '10px'])
    }
    const launcherThreadRow = await threadRowMetrics()
    assert.equal(launcherThreadRow.icon, true)
    await pressPaletteKey('ArrowDown')
    assert.equal(await activePaletteOption(), 'settings')
    await pressPaletteKey('ArrowDown')
    assert.match(await activePaletteOption(), /^thread-/)
    const launcherHighlight = await js(`getComputedStyle(document.querySelector(
      'dialog[open] [data-command-id^="thread-"]')).backgroundColor`)
    assert.notEqual(launcherHighlight, 'rgba(0, 0, 0, 0)')
    assert.ok(await js(`!document.querySelector('[data-command-id^="thread-"] [data-command-description], [data-command-id^="thread-"] [data-command-trailing]')`))
    assert.ok(await js(`[...document.querySelectorAll('dialog[open] [data-command-id]')].every(row => {
      const rect = row.getBoundingClientRect()
      const center = rect.top + rect.height / 2
      return [...row.children].every(child => {
        const box = child.getBoundingClientRect()
        return Math.abs(box.top + box.height / 2 - center) < 1
      })
    })`), 'Editor New Chat icons and titles should be vertically centered')
    assert.ok(!await js(`document.querySelector('[data-command-id="history"]')`))
    await closeDialog()
    await switchProject('Alpha', 'Alpha')
    assert.ok(!await js(`document.querySelector('dialog[open]')`))
    await waitForThread('Alpha thread')
    await click('Projects')
    assert.deepEqual(await rowSize('[data-command-id="add-project"]'), [36, '10px'])
    await pick(null)
    assert.equal(await currentProject(), 'Alpha')
    assert.deepEqual(await rowSize(projectRows), [36, '10px'])
    assert.ok(await js(`(() => {
      const row = ${paletteRow(projectRows)}
      const bounds = row.getBoundingClientRect()
      return row.querySelector('svg.lucide-check') && [...row.children].every(child => {
        const rect = child.getBoundingClientRect()
        return Math.abs((rect.top + rect.height / 2) - (bounds.top + bounds.height / 2)) < 1
      })
    })()`), 'Projects should center the active checkmark, title, and trailing status')
    await type('Search projects', 'not a project')
    assert.ok(await dialogTextHas('No matching projects.'))
    await type('Search projects', '')
    await pressPaletteKey('ArrowDown')
    assert.equal(await activePaletteOption(), 'add-project')
    await pick(null, true)
    assert.equal(await currentProject(), 'Alpha')
    await pick(alpha)
    assert.ok(!await js("document.querySelector('dialog[open]')"))
    await waitForThread('Alpha thread')
    await type('Message', 'Draft before picking another project')
    await click('Projects')
    assert.deepEqual(await projectNames(), ['Alpha'])
    await pick(beta)
    await clickText('dialog[role=alertdialog] button', 'Cancel')
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), 'Draft before picking another project')
    assert.deepEqual(await projectNames(), ['Alpha'])
    assert.deepEqual(await js('window.tidecodeProjects.listProjects().then(response => response.value.map(project => project.name))'), ['Alpha'])
    await pick(beta)
    await clickText('dialog[role=alertdialog] button', 'Discard')
    await until(hasExplorerText('Beta'), 'Selecting a folder selects its named project and mounts the new root')
    assert.ok(stoppedSubscriptions.length > 0, 'Switching must close the old project subscription')
    assert.ok(watchRequests.every(([, , paths]) => paths.length <= 146))
    await contextMenu('Beta')
    assert.ok(await js("[...document.querySelectorAll('[aria-label=\"Explorer actions\"] [role=menuitem]')].find(item => item.textContent.trim() === 'Paste').disabled"))
    await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true, cancelable:true}))")
    assert.ok(await js("document.body.innerText.includes('No file open')"))
    await click('Chat history')
    assert.deepEqual(await historyTitles(), [])
    await closeDialog()
    await type('Message', 'Beta thread')
    await click('Send message')
    await waitForThread('Beta thread')
    await openProjectFile('main.ts')
    await until(previewHas('73'), 'Same path must show Beta content')
    await click('Chat history')
    assert.deepEqual(await historyTitles(), ['Beta thread'])
    assert.deepEqual(await rowSize('[data-command-id="history-view"]'), [36, '10px'])
    assert.equal((await rowSize('[data-command-id^="thread-"]'))[0], 36)
    await matchesThreadRow(launcherThreadRow)
    assert.ok(Math.abs(launcherThreadRow.textCenter) < 1)
    await assertHistoryActionCenter('selected')
    assert.equal(await activePaletteOption(), 'history-view')
    await pressPaletteKey('Enter')
    assert.ok(await dialogTextHas('Show recent threads'))
    assert.deepEqual(await rowSize('[data-command-id="history-view"]'), [36, '10px'])
    await pressPaletteKey('Enter')
    assert.deepEqual(await historyTitles(), ['Beta thread'])
    assert.ok(await js(`!document.querySelector('[data-command-id^="thread-"] [data-command-description], [data-command-id^="thread-"] [data-command-trailing]')`))
    await type('Search chat history in Beta', 'Alpha')
    assert.deepEqual(await historyTitles(), [])
    assert.ok(await dialogTextHas('Show archived threads'))
    await closeDialog()

    // Archive Alpha in Chat View to check that Beta History never exposes it.
    await selectView('Chat View', 'chat')
    await click('Filter threads')
    await clickText('[role=menuitem]', 'All threads')
    const focusSidebarThread = async title => js(`[...document.querySelectorAll('[data-sidebar-item]')]
      .find(row => row.getAttribute('aria-label') === ${JSON.stringify(title)}).focus()`)
    const chatViewRadius = await js(`getComputedStyle(
      document.querySelector('[data-sidebar-item][aria-label="Beta thread"]').parentElement).borderRadius`)
    assert.equal(chatViewRadius, '12px')
    await focusSidebarThread('Alpha thread')
    await click('Archive thread Alpha thread')
    await selectView('Editor View', 'editor')
    await waitForThread('Beta thread')
    await type('Message', 'Archive draft in Beta')
    await click('Chat history')
    assert.deepEqual(await historyTitles(), ['Beta thread'])
    assert.ok(await js(`(() => {
      const cells = ['thread-', 'pin-thread-', 'archive-thread-'].map(prefix =>
        document.querySelector('dialog[open] [data-command-id^="' + prefix + '"]'))
      if (cells.some(cell => !cell) || cells.some(cell => cell.parentElement !== cells[0].parentElement)) return false
      const [title, pin, archive] = cells.map(cell => cell.getBoundingClientRect())
      const fill = cells.map(cell => getComputedStyle(cell).backgroundColor)
      return Math.abs(title.top - pin.top) < 1 && Math.abs(pin.top - archive.top) < 1 &&
        Math.abs(title.right - pin.left) < 1 && Math.abs(pin.right - archive.left) < 1 &&
        Math.abs(title.height - archive.height) < 1 &&
        fill.every(color => color === 'rgba(0, 0, 0, 0)') &&
        cells[1].innerText === '' && cells[2].innerText === ''
    })()`), 'Title, Pin, and Archive should share one compact row with no detached fills')

    const historyRadii = await js(`(() => {
      const first = document.querySelector('dialog[open] [data-command-id^="thread-"]')
      const last = document.querySelector('dialog[open] [data-command-id^="archive-thread-"]')
      return [getComputedStyle(first).borderTopLeftRadius, getComputedStyle(last).borderTopRightRadius,
        getComputedStyle(first, '::after').content, getComputedStyle(first, '::before').content]
    })()`)
    assert.deepEqual(historyRadii, [chatViewRadius, chatViewRadius, 'none', 'none'])
    const assertHistoryPaint = async () => {
      const paint = await js(`(() => {
        const row = document.querySelector('dialog[open] [data-command-id^="thread-"]')
        const right = document.querySelector('dialog[open] [data-command-id^="archive-thread-"]')
        const fill = getComputedStyle(row, '::before')
        const wholeWidth = right.getBoundingClientRect().right - row.getBoundingClientRect().left
        return [fill.backgroundColor, fill.borderRadius, fill.boxShadow, fill.borderTopWidth,
          Math.abs(parseFloat(fill.width) - wholeWidth) < 1]
      })()`)
      assert.deepEqual(paint, [launcherHighlight, '12px', 'none', '0px', true])
    }
    console.log('Measured Chat View row radius:', chatViewRadius, '; History outside edges:', historyRadii.slice(0, 2).join(', '))
    const finePointer = await js("matchMedia('(hover: hover) and (pointer: fine)').matches")
    const archiveIcon = 'dialog[open] [data-command-id^="archive-thread-"] svg'
    const archiveOpacity = `getComputedStyle(document.querySelector(${JSON.stringify(archiveIcon)})).opacity`
    if (finePointer) {
      assert.equal(await js(archiveOpacity), '0')
      const moveTo = async selector => {
        const point = await js(`(() => {
          const bounds = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
          return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) }
        })()`)
        await win.webContents.sendInputEvent({ type: 'mouseMove', ...point })
      }
      await moveTo(archiveIcon)
      await until(`${archiveOpacity} === '1' && document.querySelector(${JSON.stringify(archiveIcon)}).closest('[role=option]').matches(':hover')`,
        'Mouse hover should reveal and highlight the Archive action')
      await assertHistoryActionCenter('hovered')
      await assertHistoryPaint()
      await matchesThreadRow(launcherThreadRow)
      await moveTo('[aria-label="Search chat history in Beta"]')
      await until(`${archiveOpacity} === '0'`, 'Leaving the row should hide Archive')
      await type('Search chat history in Beta', 'Beta')
      await type('Search chat history in Beta', '')
    }
    await pressPaletteKey('ArrowDown')
    await pressPaletteKey('ArrowDown')
    if (finePointer) await until(`${archiveOpacity} === '1'`, 'Arrow navigation should reveal the row actions')
    assert.equal(await js(`document.getElementById(document.activeElement.getAttribute('aria-activedescendant')).getAttribute('aria-label')`),
      'Pin thread Beta thread')
    await assertHistoryPaint()
    await pressPaletteKey('Enter')
    assert.ok(await js(`!!document.querySelector('dialog[open] [aria-label="Unpin thread Beta thread"]')`))
    await clickHistoryAction('Unpin thread Beta thread')
    assert.ok(await js(`!!document.querySelector('dialog[open] [aria-label="Pin thread Beta thread"]')`))

    await clickHistoryAction('Archive thread Beta thread')
    await clickText('dialog[role=alertdialog] button', 'Cancel')
    assert.deepEqual(await historyTitles(), ['Beta thread'])
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), 'Archive draft in Beta')
    await clickHistoryAction('Archive thread Beta thread')
    await clickText('dialog[role=alertdialog] button', 'Discard')
    assert.deepEqual(await historyTitles(), [])
    assert.ok(await js(`!!document.querySelector('dialog[open] [aria-label="Search chat history in Beta"]')`))
    await clickText('[data-command-id]', 'Show archived threads')
    assert.deepEqual(await historyTitles(), ['Beta thread'])
    await type('Search chat history in Beta', 'Alpha')
    assert.deepEqual(await historyTitles(), [])
    assert.ok(await dialogTextHas('Show recent threads'))
    await type('Search chat history in Beta', '')
    assert.ok(await js(`!document.querySelector('dialog[open] [data-command-id^="pin-thread-"], dialog[open] [data-command-id^="archive-thread-"]')`))
    await clickText('[data-command-id^="thread-"] [data-command-label]', 'Beta thread')
    assert.ok(await js(`!document.querySelector('dialog[open]')`))
    assert.ok(await js(`document.body.textContent.includes('This thread is archived.')`))
    await waitForThread('Beta thread')
    await clickText('button', 'Restore thread')

    await selectView('Chat View', 'chat')
    await click('Filter threads')
    await clickText('[role=menuitem]', 'Archived')
    await focusSidebarThread('Alpha thread')
    await click('Restore thread Alpha thread')
    await click('Filter threads')
    await clickText('[role=menuitem]', 'All threads')
    await selectView('Editor View', 'editor')
    await switchProject(undefined, 'Beta')
    await waitForThread('Beta thread')

    await type('Message', 'Unsent in Beta')
    await click('Chat history')
    assert.deepEqual(await historyTitles(), ['Beta thread'])
    await closeDialog()
    await click('New chat')
    assert.deepEqual(await launcherRecent(), ['Beta thread'])
    await closeDialog()
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), 'Unsent in Beta')
    await switchProject('Beta', 'Alpha')
    await clickText('dialog[role=alertdialog] button', 'Cancel')
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), 'Unsent in Beta')
    assert.ok(await js(previewHas('73')))
    await switchProject('Beta', 'Alpha')
    await clickText('dialog[role=alertdialog] button', 'Discard')
    await until(previewHas('42'), 'Alpha tree and active tab should be restored')
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), '')
    await waitForThread('Alpha thread')
    await contextMenu('transfer-target')
    await pressExplorerKey('Escape', 27)
    assert.equal((await rowSurface('transfer-target')).background, 'rgb(217, 233, 230)')
    await click('Chat history')
    assert.deepEqual(await historyTitles(), ['Alpha thread'])
    await closeDialog()

    await switchProject('Alpha', 'Beta')
    await until(previewHas('73'), 'Restored Beta preview')
    await until(hasExplorerText('main.ts'), 'Restored Beta tree')
    assert.equal((await rowSurface('main.ts')).currentFile, 'true', 'Alpha selected folder must not replace Beta selection')
    await waitForThread('Beta thread')
    delayPreview = true
    writeFileSync(path.join(beta, 'src/main.ts'), 'const late = 999;')
    for (let attempt = 0; !releasePreview && attempt < 50; attempt++) await wait(100)
    assert.ok(releasePreview, 'Expected a real file preview response to be pending')
    await switchProject('Beta', 'Alpha')
    await until(previewHas('42'), 'Alpha preview after switching during a read')
    await until(hasExplorerText('main.ts'), 'Restored Alpha tree')
    assert.equal((await rowSurface('main.ts')).currentFile, null, 'Returning to Alpha keeps its folder selection without opening a file')
    releasePreview()
    writeFileSync(path.join(beta, 'src/main.ts'), 'const answer = 73;')
    await wait(250)
    assert.ok(await js(previewHas('42')))
    assert.ok(!await js(previewHas('999')))
    await waitForThread('Alpha thread')
    await switchProject('Alpha', 'Beta')
    await waitForThread('Beta thread')
    await type('Message', 'Draft before new thread')
    await click('New chat')
    await clickText('[data-command-id]', 'New thread')
    await clickText('dialog[role=alertdialog] button', 'Cancel')
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), 'Draft before new thread')
    assert.ok(await js(`!!document.querySelector('dialog[open] [data-command-id="new-thread"]')`))
    await clickText('[data-command-id]', 'New thread')
    await clickText('dialog[role=alertdialog] button', 'Discard')
    assert.ok(await js("!document.querySelector('dialog[open]')"))
    assert.equal(await js(`document.querySelector('[aria-label="Message"]').value`), '')
    await click('Projects')
    assert.equal(await currentProject(), 'Beta')
    await closeDialog()
    await until(`document.querySelector('[aria-label="Conversation"] :is(h1, h2)')?.innerText === 'Start a conversation in Beta'`,
      'The empty conversation should show Start a conversation in Beta')
    await click('Chat history')
    await clickText('[data-command-id^="thread-"] [data-command-label]', 'Beta thread')
    assert.ok(await js("!document.querySelector('dialog[open]')"))
    await waitForThread('Beta thread')
    await switchProject('Beta', 'Alpha')
    await until(previewHas('42'), 'Switching back from New Chat restores the preview')
    await click('Close main.ts')
    assert.ok(await hasEmptyEditorSurface(), 'Closing the last file removes the empty tab strip again')
    await until(hasExplorerText('rename-stale.txt'), 'The Alpha Explorer restores its expanded source folder')
    const beforeSwitchRename = renameRequests
    await inlineRename('rename-stale.txt')
    await type('File name', 'unsubmitted-across-projects.md')
    await switchProject('Alpha', 'Beta')
    assert.equal(renameRequests, beforeSwitchRename, 'Switching projects cannot submit an unconfirmed name')
    assert.ok(!await js(`document.querySelector(${JSON.stringify(renameField)})`))
    assert.ok(!existsSync(path.join(alpha, 'src/unsubmitted-across-projects.md')))
    await switchProject('Beta', 'Alpha')
    await until(hasExplorerText('rename-stale.txt'), 'Returning to Alpha keeps the original file')
    await inlineRename('rename-stale.txt')
    await type('File name', 'submitted-across-projects.md')
    const beforeBackgroundRename = explorerReplyCount('rename-file')
    releaseRename = undefined
    delayRename = true
    await pressExplorerKey('Enter', 13)
    for (let attempt = 0; !releaseRename && attempt < 30; attempt++) await wait(100)
    assert.ok(releaseRename)
    await switchProject('Alpha', 'Beta')
    await until(hasExplorerText('main.ts'), 'Beta remains usable while the old project rename is pending')
    await contextMenu('main.ts')
    assert.ok(await js(`[...document.querySelectorAll('[aria-label="Explorer actions"] [role=menuitem]')]
      .find(item => item.textContent.trim() === 'Rename').disabled`), 'Do not replace an in-flight rename capture from another project')
    await pressExplorerKey('Escape', 27)
    writeFileSync(path.join(alpha, 'src/rename-stale.txt'), 'external change after switching projects')
    releaseRename()
    await switchProject('Beta', 'Alpha')
    assert.match((await waitForExplorerReply('rename-file', beforeBackgroundRename)).message, /selected file changed/i,
      'A guarded rename still refuses to overwrite an externally changed file after switching away')
    assert.ok(!existsSync(path.join(alpha, 'src/submitted-across-projects.md')))
    assert.ok(!await js("document.querySelector('[aria-label=\"Explorer background\"] [role=status]')"))
    await selectView('Chat View', 'chat')
    assert.ok(await js("!document.querySelector('nav[aria-label=\"Workspace activity\"]')"))
    assert.ok(await js("document.querySelector('textarea[aria-label=\"Message\"]').getClientRects().length > 0"))
    assert.ok(!await composerHasHint())
    assert.ok(await noMockComposerControls())
    await click('Filter threads')
    await clickText('[role=menuitem]', 'All threads')
    const sidebarTitles = () => js(`[...document.querySelectorAll('[aria-label="Conversation history"] [data-sidebar-item]')]
      .map(el => el.getAttribute('aria-label')).sort()`)
    assert.deepEqual(await sidebarTitles(), ['Alpha thread', 'Beta thread', 'Unassigned thread'])
    await click('Projects (All threads)')
    assert.deepEqual(await projectNames(), ['Alpha', 'Beta'])
    assert.equal(await currentProject(), undefined)
    await closeDialog()
    await click('Alpha thread')
    await waitForThread('Alpha thread')
    await click('New chat')
    assert.ok(await js(`!!document.querySelector('[data-command-id="new-thread"]')`),'All threads offers New thread without a project')
    assert.ok(!await js(`document.querySelector('[data-command-id="history"]')`))
    assert.equal(await js(`document.querySelector('[data-command-id="choose-project"] [data-command-label]').textContent`), 'New thread in...')
    assert.ok(await js(`!!document.querySelector('[data-command-id="add-project"]')`))
    assert.deepEqual((await launcherRecent()).sort(), ['Alpha thread', 'Beta thread', 'Unassigned thread'])
    await clickText('[data-command-id]', 'New thread')
    await until(`!!document.querySelector('button[aria-label="Projects (All threads)"]') && ![...document.querySelectorAll('[aria-label="You"]')].some(el=>el.getClientRects().length)`,'New thread is projectless under All threads')
    await click('New chat')
    await clickText('[data-command-id]', 'New thread in...')
    assert.deepEqual(await projectNames(), ['Alpha', 'Beta'])
    await clickText('[data-command-id]', 'Beta')
    assert.ok(await js("!document.querySelector('dialog[open]')"))
    await click('Filter threads')
    await clickText('[role=menuitem]', 'All threads')
    await click('Unassigned thread')
    await waitForThread('Unassigned thread')
    await selectView('Editor View', 'editor')
    assert.ok(await js("document.body.innerText.includes('No project selected')"))
    assert.ok(!await js("document.querySelector('input[type=file]')"))
    await click('Chat history')
    assert.ok(await dialogTextHas('No project selected'))
    assert.deepEqual(await historyTitles(), [])
    await closeDialog()
    await switchProject(undefined, 'Alpha')
    await until(hasExplorerText('Alpha'), 'Returning to Editor selects Alpha’s real root')
    await waitForThread('Alpha thread')
    // On Windows a descendant watch handle can deny a rename of its ancestor.
    for (let remaining = 0; remaining < 140; remaining++) {
      const label = await js("document.querySelector('[aria-label=\"Open files\"] button[aria-label^=\"Close \"]')?.getAttribute('aria-label')")
      if (!label) break
      await click(label)
    }
    await clickText('[aria-label="Project files"] button', 'Alpha')
    for (let attempt = 0; (watchRequests.at(-1)?.[2].length !== 1 || watchRequests.at(-1)?.[2][0] !== '') && attempt < 40; attempt++) await wait(100)
    assert.deepEqual(watchRequests.at(-1)?.[2], [''])
    await wait(200)
    const missing = alpha + '-missing'
    renameSync(alpha, missing)
    await js('window.dispatchEvent(new Event("focus"))')
    await until(hasExplorerText('Folder unavailable'), 'Missing roots must be reported without removing the project')
    renameSync(missing, alpha)
    await clickText('button', 'Retry')
    await until(hasExplorerText('Alpha'), 'Retry restores the selected root')
    await clickText('[aria-label="Project files"] button', 'Alpha')
    await until(hasExplorerText('src'), 'Restored root should retry without adding a new project')
    await selectView('Chat View', 'chat')
    folderPicks.push(twin)
    await click('Add project')
    await until("!!document.querySelector('[aria-label=\"Projects: Alpha\"]')", 'Chat View Add Project should select its folder')
    await click('Projects: Alpha')
    assert.equal((await projectNames()).filter(name => name === 'Alpha').length, 2)
    const duplicateHints = await js(`[...document.querySelectorAll('${projectRows}')].filter(row =>
      row.querySelector('[data-command-label]').textContent === 'Alpha').map(row => row.querySelector('[data-command-trailing]').textContent)`)
    assert.equal(new Set(duplicateHints).size, 2, 'Same-name folders should have distinct location hints')
    assert.ok(duplicateHints.some(hint => hint.includes('nested') && hint.includes('Current project')))
    await closeDialog()
    assert.deepEqual(errors, [])
    console.log('PASS: V1 Explorer glyphs and selection, live tree, inline Rename, centered Explorer/tab content, Recycle Bin, autosave, transfers, Editor palettes and Chat View; no renderer errors')
    app.exit(0)
  } catch (error) { console.error(error, errors); app.exit(1) }
  finally {
    if (!win.isDestroyed()) win.destroy()
    try {
      if (path.dirname(realpathSync(temp)) === tempRoot && path.basename(temp).startsWith('tidecode-workspace-')) {
        rmSync(temp, { recursive: true, force: true })
      }
    } catch {
      // Electron may still have temporary profile files locked during shutdown.
    }
  }
}).catch(error => { console.error(error); app.exit(1) })
