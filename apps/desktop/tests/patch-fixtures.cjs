const addSection=(path,content)=>({path,content})
const updateSection=(path,oldText,newText)=>({path,oldText,newText})
const wrap=(...sections)=>sections
const addPatch=addSection
const updatePatch=updateSection
const patchCall=(operation,approval=false)=>{
  if(Array.isArray(operation))return 'Promise.all(['+operation.map(item=>patchCall(item,approval)).join(',')+'])'
  return 'tools.'+('content' in operation?'create_file':'edit_file')+'('+JSON.stringify(operation)+(approval?',{requireApproval:true}':'')+')'
}
const pythonPatchCall=(operation,approval=false)=>{
  if(Array.isArray(operation))return '['+operation.map(item=>pythonPatchCall(item,approval)).join(',')+']'
  return 'tools.'+('content' in operation?'create_file':'edit_file')+'('+Object.entries(operation).map(([key,value])=>key+'='+JSON.stringify(value)).join(',')+(approval?',_options={"requireApproval":True}':'')+')'
}
module.exports={wrap,addSection,updateSection,addPatch,updatePatch,patchCall,pythonPatchCall}
