import test from 'node:test'
import assert from 'node:assert/strict'
import {formatToolResultMarkdown} from '../electron/ai/codeMode/resultMarkdown.ts'
import {materializeReadImages} from '../electron/ai/codeMode/visionTransport.ts'

const render=value=>formatToolResultMarkdown(JSON.stringify(value))
const dir={kind:'directory',path:'',entries:[{name:'AGENTS.md',kind:'file'},{name:'src',kind:'directory'}],nextCursor:null}
test('Dir distinguishes empty, complete and paginated listings without inventing absence',()=>{
  assert.equal(render(dir), '## Directory listing\n- path: "."\nComplete listing: 2 entries. Unlisted names are absent at read time.\n- File: "AGENTS.md"\n- Folder: "src"\n- nextCursor: null')
  assert.match(render({...dir,entries:[]}),/Complete listing: 0 entries[\s\S]*Directory is empty/)
  const partial=render({...dir,nextCursor:'opaque-cursor'})
  assert.match(partial,/Partial listing: 2 entries/)
  assert.match(partial,/Follow nextCursor for the rest./)
  assert.doesNotMatch(partial,/are absent/)
  assert.match(partial,/- nextCursor: "opaque-cursor"/)
})
test('Read retains literal source, revision and range with safe Markdown fences',()=>{
  const literal='  code\r\n```\n<xml>\n~~~\n'
  const read=render({kind:'file',path:'src/main.ts',text:literal,startLine:11,endLine:14,totalLines:80,revision:'rev-123',limited:true})
  assert.match(read,/Lines 11–14 of 80 \(partial\)/)
  assert.match(read,/- revision: "rev-123"/)
  assert.ok(read.includes(literal))
  assert.ok(read.includes('````text\n'+literal+'````')||read.includes('~~~~text\n'+literal+'~~~~'))
  assert.match(render({kind:'image',path:'photo.png',mediaType:'image/png',width:20,height:30,byteLength:150}),/## Image read/)
})
test('Search, mutations, approval, terminal output, errors and mixed batch results are readable',()=>{
  assert.match(render({matches:[{path:'x.ts',line:3,column:12,text:'a = "hello"'}],limited:true}),/1 match \(limited[\s\S]*"x.ts" line 3:12/)
  const result=render([{status:'applied',path:'x.ts',revision:'current'},{status:'error',code:'NOT_FOUND',message:'Try another path.'}])
  assert.match(result,/Result 1[\s\S]*status: "applied"[\s\S]*Result 2[\s\S]*code: "NOT_FOUND"/)
  const terminal=render({id:'id1',status:'running',exitCode:null,shell:'pwsh',cwd:'C:\\test',output:[{stream:'stdout',text:'hello\n'},{stream:'stdout',text:'world\n'},{stream:'stderr',text:'warning'}],nextCursor:'cursor',hasMore:false,truncated:false})
  assert.match(terminal,/- id: "id1"/)
  assert.match(terminal,/- nextCursor: "cursor"/)
  assert.ok(terminal.includes('hello\nworld\n'))
  assert.match(terminal,/Output \("stderr"\)[\s\S]*warning/)
  assert.match(render({scriptInterrupted:true,result:{status:'denied'},message:'Execution stopped.'}),/scriptInterrupted: true[\s\S]*status: "denied"/)
  assert.match(render({first:dir,second:{kind:'missing',status:'error',code:'NOT_FOUND',path:'a'}}),/first[\s\S]*Directory listing[\s\S]*second[\s\S]*NOT_FOUND/)
  assert.match(render({computed:{answer:42}}),/"computed":\{"answer":42\}/)
  assert.equal(render(1),'1')
})
test('Markdown is rendered only on outbound copies; original JSON and previous discovery are retained',async()=>{
  const messages=[{role:'tool',content:[
    {type:'tool-result',toolCallId:'one',toolName:'run_tools',output:{type:'text',value:JSON.stringify(dir)}},
    {type:'tool-result',toolCallId:'old-list',toolName:'list',output:{type:'text',value:'{"tools":[]}'}}
  ]}]
  const original=structuredClone(messages)
  const outbound=await materializeReadImages(messages,true,undefined,new AbortController().signal)
  assert.deepEqual(messages,original)
  assert.match(outbound.messages[0].content[0].output.value,/## Directory listing/)
  assert.match(outbound.messages[0].content[1].output.value,/\{\"tools\":\[\]\}/)
  assert.equal(outbound.messages[0].content[0].toolCallId,'one')
  assert.equal(outbound.messages[0].content[0].toolName,'exec')
})

test('Internal discovery lists compact summaries and describes an exact executable contract',()=>{
  const list={kind:'tool-list',tools:[{name:'create_file',category:'workspace',description:'Create a file.'}],nextCursor:'next'}
  assert.match(render(list),/Available functions[\s\S]*"create_file" \(workspace\): Create a file\.[\s\S]*nextCursor: "next"/)
  const description={kind:'tool-description',name:'create_file',category:'workspace',description:'Create a file.',parameters:{path:'string',content:'string'},result:'status,path',example:{code:'return await tools.create_file({path:"x",content:"a\\nb"})'}}
  assert.match(render(description),/Function: create_file[\s\S]*path: string[\s\S]*Result: status,path[\s\S]*Example exec arguments/)
  assert.ok(render(description).includes(JSON.stringify(description.example)))
})