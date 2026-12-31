import type { Terminal } from '@xterm/headless'

export const terminalColumns=120,terminalRows=30
export const terminalKeys=['Enter','Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Escape','Backspace','Home','End','PageUp','PageDown','Delete','Ctrl+C','Ctrl+D','Ctrl+Z'] as const
export type TerminalKey=typeof terminalKeys[number]

/** The AI input is literal text, plus an optional named terminal key. Keep
 * escape/control sequences out of text so reviewers see exactly what is sent. */
export function validateTerminalInput(text:unknown,key:unknown):{text?:string;key?:TerminalKey}{
  if(text!==undefined&&(typeof text!=='string'||!text.length||text.length>4096||/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text)||Buffer.byteLength(text)>16380))
    throw new Error('Terminal input text must be 1 to 4096 printable characters. Use key for Enter and control keys.')
  if(key!==undefined&&(typeof key!=='string'||!(terminalKeys as readonly string[]).includes(key)))throw new Error('Unknown terminal key. Describe terminal_input for supported keys.')
  if(text===undefined&&key===undefined)throw new Error('Provide terminal input text or a key.')
  return {text:text as string|undefined,key:key as TerminalKey|undefined}
}

export function terminalInputBytes(text:string|undefined,key:TerminalKey|undefined,applicationCursor:boolean){
  const arrow=applicationCursor?'\x1bO':'\x1b['
  const codes:Record<TerminalKey,string>={Enter:'\r',Tab:'\t',ArrowUp:arrow+'A',ArrowDown:arrow+'B',ArrowRight:arrow+'C',ArrowLeft:arrow+'D',Escape:'\x1b',Backspace:'\x7f',Home:arrow+'H',End:arrow+'F',PageUp:'\x1b[5~',PageDown:'\x1b[6~',Delete:'\x1b[3~','Ctrl+C':'\x03','Ctrl+D':'\x04','Ctrl+Z':'\x1a'}
  return Buffer.from((text??'')+(key?codes[key]:''),'utf8')
}

/** Strip VT controls in the incremental transcript, including split sequences.
 * The real terminal screen is separately parsed by xterm, not guessed from
 * this lossy textual transcript (cursor motion and redraw are not log lines). */
export class TerminalTranscript {
  private state:'text'|'escape'|'intermediate'|'csi'|'string'|'stringEscape'='text'
  consume(value:string){
    let result=''
    for(const c of value){
      const n=c.charCodeAt(0)
      switch(this.state){
        case 'text':
          if(c==='\x1b')this.state='escape'
          else if(n===0x9b)this.state='csi'
          else if([0x90,0x98,0x9d,0x9e,0x9f].includes(n))this.state='string'
          else if(n>=0x20&&n!==0x7f&&!(n>=0x80&&n<=0x9f)||c==='\r'||c==='\n'||c==='\t')result+=c
          break
        case 'escape':
          if(c==='[')this.state='csi'
          else if(']PX^_'.includes(c))this.state='string'
          else if(n>=0x20&&n<=0x2f)this.state='intermediate'
          else this.state='text'
          break
        case 'intermediate':if(n>=0x30&&n<=0x7e)this.state='text';break
        case 'csi':if(n>=0x40&&n<=0x7e)this.state='text';else if(c==='\x1b')this.state='escape';break
        case 'string':if(c==='\x07'||n===0x9c)this.state='text';else if(c==='\x1b')this.state='stringEscape';break
        case 'stringEscape':this.state=c==='\\'||c==='\x07'?'text':'string';break
      }
    }
    return result
  }
}

/** Load the same VT engine as the UI only when an AI shell is actually started. */
export async function createTerminalScreen():Promise<Terminal>{
  const library=await import('@xterm/headless')
  const Constructor=library.Terminal??(library as unknown as {default:{Terminal:typeof Terminal}}).default.Terminal
  return new Constructor({cols:terminalColumns,rows:terminalRows,scrollback:0,allowProposedApi:true,windowsPty:{backend:'conpty'}})
}

export function currentScreen(terminal:Terminal){
  const buffer=terminal.buffer.active
  const lines:string[]=[]
  for(let row=0;row<terminalRows;row++)lines.push(buffer.getLine(buffer.viewportY+row)?.translateToString(true)??'')
  while(lines.at(-1)==='')lines.pop()
  // Keep the newest visible rows, never split Unicode or exceed 4 KiB.
  while(Buffer.byteLength(lines.join('\n'))>4096)lines.shift()
  return lines.join('\n')
}
