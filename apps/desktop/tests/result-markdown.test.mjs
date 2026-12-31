import test from 'node:test'
import assert from 'node:assert/strict'
import {formatToolResultMarkdown} from '../electron/ai/codeMode/resultMarkdown.ts'
import {materializeReadImages} from '../electron/ai/codeMode/visionTransport.ts'

const render=value=>formatToolResultMarkdown(JSON.stringify(value))
const dir={kind:'directory',path:'',entries:[{name:'AGENTS.md',kind:'file'},{name:'src',kind:'directory'}],nextCursor:null}
test('Directory Read distinguishes empty, complete and paginated listings without inventing absence',()=>{
  assert.equal(render(dir), '## Directory listing\n- path: "."\nComplete listing: 2 entries. Unlisted names are absent at read time.\n- File: "AGENTS.md"\n- Folder: "src"\n- nextCursor: null')
  assert.match(render({...dir,entries:[]}),/Complete listing: 0 entries[\s\S]*Directory is empty/)
  const partial=render({...dir,nextCursor:'opaque-cursor'})
  assert.match(partial,/Partial listing: 2 entries/)
  assert.match(partial,/Follow nextCursor for the rest./)
  assert.doesNotMatch(partial,/are absent/)
  assert.match(partial,/- nextCursor: "opaque-cursor"/)
})
test('directory and skill metadata print counts beside known text files',()=>{
  const output=render({...dir,entries:[{name:'AGENTS.md',kind:'file',totalLines:42},{name:'src',kind:'directory'},{name:'image.png',kind:'file'}]})
  assert.match(output,/"AGENTS[.]md" \(42 lines\)/)
  assert.match(output,/- Folder: "src"\n- File: "image[.]png"\n/)
  assert.match(render({kind:'skill-list',skills:[{name:'design',description:'Design',path:'@skills/design/SKILL.md',totalLines:126}],nextCursor:null}),/"@skills\/design\/SKILL[.]md" \(126 lines\)/)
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
  assert.equal(render(list),'- create_file: Create a new text file.\n- nextCursor: "next"')
  assert.equal(render({...list,nextCursor:null}),'- create_file: Create a new text file.')
  const description={kind:'tool-description',name:'create_file',category:'workspace',description:'Create a file.',parameters:{path:'string',content:'string'},result:'status,path',example:{code:'return await tools.create_file({path:"x",content:"a\\nb"})'}}
  assert.match(render(description),/Params: path: string[\s\S]*Returns: status,path[\s\S]*return await tools\.create_file/)
  assert.ok(render(description).includes(description.example.code))
})
test('MCP describe exposes only executable JavaScript with concise parameter comments',()=>{
  const description={kind:'tool-description',name:'mcp.routegate.routes_list',category:'mcp',server:'native-server',tool:'native-tool',description:'List routes.',inputSchema:{type:'object',properties:{}},example:{code:'return await tools.mcp.routegate.routes_list({})'}}
  const output=render(description)
  assert.match(output,/return await tools[.]mcp[.]routegate[.]routes_list/)
  assert.doesNotMatch(output,/native-server|native-tool|Result: undefined/)
  assert.doesNotMatch(output,/"properties"|inputSchema|Example exec arguments/)
})
test('MCP results keep distinct text and errors and deduplicate equivalent JSON',()=>{
  const output=render({kind:'mcp',status:'ok',content:['{ "answer": 42 }','More details.','[Image returned: mcp/test.png]'],structuredContent:{answer:42},images:[{path:'mcp/test.png',mediaType:'image/png',width:1,height:1}]})
  assert.match(output,/More details[\s\S]*Data:[\s\S]*Images:/)
  assert.doesNotMatch(output,/## MCP result|status: "ok"/)
  assert.equal((output.match(/answer:/g)??[]).length,1)
  assert.equal((output.match(/mcp\/test[.]png/g)??[]).length,1)
  assert.match(render({kind:'mcp',status:'error',limited:true,content:['Permission denied']}),/status: "error"[\s\S]*limited: true[\s\S]*Permission denied/)
  assert.match(render({kind:'mcp',status:'ok',content:[]}),/No content returned/)
})

test('JSON-in-text from an external MCP server is a readable, lossless Markdown field list',()=>{
  const raw={result:[{subdomain:'example',destination:'http://127.0.0.1:1234/',enabled:true,id:'fixture-id',ownerId:'owner-id',ownerName:'Administrator',createdAt:'2026-12-20T13:17:36.564471Z',updatedAt:'2026-12-20T13:17:36.564471Z'}]}
  const output=render({kind:'mcp',status:'ok',content:[JSON.stringify(raw)]})
  assert.match(output,/result: [(]1 item[)]/)
  assert.match(output,/Item 1:/)
  for(const [key,value] of Object.entries(raw.result[0])){
    assert.ok(output.includes(key+':'),key)
    assert.ok(output.includes(JSON.stringify(value)),key+' literal')
  }
  assert.doesNotMatch(output,/"result":\[/)
})


test('Old Read and Dir list results keep their exact historical presentation while new lists describe unified Read',()=>{
  const list=tools=>({kind:'tool-list',tools,nextCursor:null})
  const read=description=>({name:'read',category:'workspace',description})
  assert.equal(render(list([read('Read text or images.'),{name:'dir',category:'workspace',description:'List files and folders.'}])),'- read: Read text or images.\n- dir: List files and folders.')
  assert.equal(render(list([read('Read files, images or list directories.')])),'- read: Read files, images or list directories.')
  assert.equal(render(list([read('Read text, images, or list directories.')])),'- read: Read text, images, or list directories.')
  assert.equal(render(list([read('Older saved file read contract')])),'- read: Read text or images.')
})
