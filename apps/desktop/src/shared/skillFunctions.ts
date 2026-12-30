export const skillContracts = [
  {name:'skill_list',category:'skills',description:'Find enabled skills by name or task. Omit query to browse.',parameters:{query:'string?',limit:'number? (5, max 10)',cursor:'string?'},result:'skills(name,description),nextCursor',example:{code:'return await tools.skill_list({query:"design"})'}},
  {name:'skill_load',category:'skills',description:'Load an enabled skill using its exact name from skill_list. Read supporting files with @skills/<name>/<relative path>.',parameters:{name:'string',startLine:'number? (nextStartLine from previous result)'},result:'name,path,instructions,nextStartLine?',example:{code:'return await tools.skill_load({name:"exact-skill-name"})'}},
] as const
