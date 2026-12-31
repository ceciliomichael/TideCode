// Run each mode in a fresh Node process with --expose-gc. This is a
// component benchmark, not an Electron/VS Code or whole-app memory claim.
import { createHash } from 'node:crypto'
import { createHighlighterCore } from 'shiki/core'
import light from '@shikijs/themes/github-light'
import dark from '@shikijs/themes/github-dark'
const samples={
  typescript: 'export interface Thing<T> { value: T; }\nconst value = `hello ${42}`; // note\n',
  javascript: 'export const f = (x) => `${x + 1}`;\nconst re = /[a-z]+/giu;\n',
  html: '<section class="main"><span>Hello</span></section>\n<script>const value=42;</script>\n',
  css: '.class:hover { color: #aabbcc; transform: scale(1.2); }\n',
  python: 'def example(x: int) -> str:\n    return f"value {x}"  # comment\n',
  markdown: '## Title\n\n**bold** [link](https://example.invalid)\n\n```ts\nconst a = 1;\n```\n',
  json: '{"name":"Tide", "valid":true, "items":[1,2,3]}\n',
  rust: 'fn main() { println!("hello {}", 42); }\n',
  powershell: '$name = "hello"; Write-Output $name\n',
  bash: 'for name in "$@"; do printf "%s\\n" "$name"; done\n',
}
const mode=process.argv[2]??'js'
const langs=await Promise.all(Object.keys(samples).map(async lang=>(await import('@shikijs/langs/'+lang)).default))
const measure=()=>{global.gc?.();return process.memoryUsage()}
const baseline=measure(), started=performance.now()
let regex=mode==='wasm'?await (await import('shiki/engine/oniguruma')).createOnigurumaEngine(import('shiki/wasm')):(await import('shiki/engine/javascript')).createJavaScriptRegexEngine()
let highlighter=await createHighlighterCore({themes:[light,dark],langs,engine:regex})
const hash=createHash('sha256')
const initialMs=performance.now()-started
for(const [lang,source] of Object.entries(samples)) {
 const lines=highlighter.codeToTokensWithThemes(source,{lang,themes:{light:'github-light',dark:'github-dark'}})
 hash.update(JSON.stringify(lines.map(line=>line.map(t=>[t.content,t.variants.light?.color,t.variants.dark?.color]))))
}
const warmMs=performance.now()-started
const times=[]
for(let run=0;run<3;run++){
 const start=performance.now()
 for(const [lang,source] of Object.entries(samples))highlighter.codeToTokensWithThemes(source.repeat(80),{lang,themes:{light:'github-light',dark:'github-dark'}})
 times.push(performance.now()-start)
}
const memory=measure(), delta=Object.fromEntries(['heapUsed','external','rss','arrayBuffers'].map(k=>[k,Math.round((memory[k]-baseline[k])/1024/1024*100)/100]))
highlighter.dispose();highlighter=undefined;regex=undefined
const disposed=measure(), released=Object.fromEntries(['heapUsed','external','rss','arrayBuffers'].map(k=>[k,Math.round((memory[k]-disposed[k])/1024/1024*100)/100]))
console.log(JSON.stringify({mode,initialMs,warmMs,times,delta,released,digest:hash.digest('hex')}))
