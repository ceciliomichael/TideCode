const test = require('node:test')
const assert = require('node:assert/strict')
const {mkdtemp,rm}=require('node:fs/promises')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {registerHooks}=require('node:module')
registerHooks({resolve(specifier,context,next){try{return next(specifier,context)}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&specifier.startsWith('.')&&!path.extname(specifier))return next(specifier+'.ts',context);throw e}}})
test('immediate renderer reload receives the latest accepted debounced workspace selection',async()=>{
  const {createWorkspaceStateStore}=await import('../electron/projects/workspaceStateStore.ts')
  const home=await mkdtemp(path.join(tmpdir(),'tidecode-workspace-reload-'))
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
