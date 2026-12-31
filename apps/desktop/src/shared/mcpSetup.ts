// Parse a launch command into argv without running a shell. Windows-style
// backslashes before a double quote and ordinary single-quoted arguments
// are supported; literal Windows paths otherwise remain untouched.
export function parseLaunchCommand(text:string): {command:string;args:string[]} {
  const words:string[]=[]
  let word='',quote:'"'|"'"|undefined,started=false,quoted=false
  const push=()=>{
    if(!quoted&&/^(?:\|\|?|&&?|;|>>?|<)$/.test(word))throw new Error('Enter one startup command, without shell pipes or redirects.')
    words.push(word);word='';started=false;quoted=false
  }
  for(let index=0;index<text.length;index++){
    const char=text[index]
    if(!quote&&/\s/.test(char)){
      if(started)push()
      continue
    }
    if(char==='\\'&&quote!=="'"){
      let end=index
      while(text[end]==='\\')end++
      const count=end-index
      if(text[end]==='"'){
        word+='\\'.repeat(Math.floor(count/2))
        if(count%2)word+='"'
        else {quote=quote==='"'?undefined:'"';quoted=true}
        index=end
      }else{word+='\\'.repeat(count);index=end-1}
      started=true;continue
    }
    if(char===quote){quote=undefined;started=true;continue}
    if(!quote&&(char==='"'||char==="'")){quote=char;quoted=true;started=true;continue}
    word+=char;started=true
  }
  if(quote)throw new Error('Close the quoted part of the startup command.')
  if(started)push()
  const [command,...args]=words
  if(!command?.trim())throw new Error('Enter the startup command.')
  return {command,args}
}

export function formatLaunchCommand(command:string,args:readonly string[]=[]){
  return [command,...args].map(value=>!value||/[\s"'|&;<>]/.test(value)
    ? '"'+value.replace(/(\\*)"/g,(_,slashes:string)=>slashes+slashes+'\\"').replace(/\\+$/,slashes=>slashes+slashes)+'"'
    : value).join(' ')
}
