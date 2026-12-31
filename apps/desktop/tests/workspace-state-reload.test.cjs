const test = require('node:test')
const assert = require('node:assert/strict')
const {mkdtemp,rm,realpath}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {registerHooks}=require('node:module')
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw e}}})
test('immediate renderer reload receives the latest accepted debounced workspace selection',async()=>{
  const {createWorkspaceStateStore}=await import('../electron/projects/workspaceStateStore.ts')
  const home=await mkdtemp(path.join(await realpath(tmpdir()),'tidecode-workspace-reload-'))
  const id='a1111111-1111-4111-8111-111111111111'
  try{
    const store=createWorkspaceStateStore(home,async()=>new Set())
    assert.equal(await store.load(),null)
    store.schedule({view:'chat',activeChatId:id})
    assert.equal((await store.load()).activeChatId,id)
    assert.equal((await createWorkspaceStateStore(home,async()=>new Set()).load()).activeChatId,id)
    store.schedule({view:'chat',activeChatId:null})
    assert.equal((await store.load()).activeChatId,null)
  }finally{await rm(home,{recursive:true,force:true})}
})


test('workspace project and Chat View filter persist independently',async()=>{
  const {createWorkspaceStateStore}=await import('../electron/projects/workspaceStateStore.ts')
  const parent=await realpath(tmpdir()),home=await mkdtemp(path.join(parent,'tidecode-workspace-filter-'))
  const known=async()=>new Set(['alpha','beta'])
  try{
    let store=createWorkspaceStateStore(home,known)
    await store.schedule({view:'chat',projectId:'beta',chatFilterId:'all'})
    let state=await store.load();assert.equal(state.projectId,'beta');assert.equal(state.chatFilterId,'all')
    store=createWorkspaceStateStore(home,known)
    state=await store.load();assert.equal(state.projectId,'beta');assert.equal(state.chatFilterId,'all')
    await store.schedule({...state,chatFilterId:'alpha'})
    state=await store.load();assert.equal(state.projectId,'beta');assert.equal(state.chatFilterId,'alpha')
    await store.schedule({...state,chatFilterId:'archived'})
    state=await store.load();assert.equal(state.projectId,'beta');assert.equal(state.chatFilterId,'archived')
    await store.schedule({...state,chatFilterId:'missing-project'})
    state=await store.load();assert.equal(state.projectId,'beta');assert.equal(state.chatFilterId,undefined)
  }finally{assert.equal(path.dirname(await realpath(home)),parent);assert.ok(path.basename(home).startsWith('tidecode-workspace-filter-'));await rm(home,{recursive:true,force:true})}
})
