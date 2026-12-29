const addSection=(path,content)=>({path,content})
const updateSection=(path,oldText,newText)=>({path,oldText,newText})
const wrap=(...sections)=>sections
const addPatch=addSection
const updatePatch=updateSection
const patchCall=(operation,approval=false)=>{
  if(Array.isArray(operation))return 'Promise.all(['+operation.map(item=>patchCall(item,approval)).join(',')+'])'
  return 'tools.'+('content' in operation?'create_file':'edit_file')+'('+JSON.stringify(operation)+(approval?',{requireApproval:true}':'')+')'
}
module.exports={wrap,addSection,updateSection,addPatch,updatePatch,patchCall}
