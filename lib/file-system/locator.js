// OPFS components are virtual names. Reject both path separators on every
// platform so the same profile remains portable.
export const validName=name=>typeof name==='string'&&name!==''&&name!=='.'&&name!=='..'&&
  !/[\/\\\0]/.test(name)&&name.isWellFormed();
export const validPath=path=>typeof path==='string'&&(path===''||path.split('/').every(validName));
export const basename=path=>path.slice(path.lastIndexOf('/')+1);
export const parentPath=path=>path.slice(0,Math.max(0,path.lastIndexOf('/')));
export const childPath=(path,name)=>path?path+'/'+name:name;
export const containsPath=(base,path)=>!base||base===path||path.startsWith(base+'/');
export const validToken=token=>token===null||typeof token==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(token);
export const maxFileBytes=64*1024*1024;
