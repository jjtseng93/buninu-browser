// Shared by same-process realms so borrowed methods and structured clone
// inspect private slots without consulting an author's prototype or getter.
export const handles=new WeakMap();
export let hasFileHandles=false;
export function rememberFileHandle(value,state){
  hasFileHandles=true;
  handles.set(value,state);
}
export function snapshotFileHandle(value){
  const state=handles.get(value);
  if(!state)return null;
  const {kind,path,bucket,origin}=state;
  return {kind,path,bucket,origin};
}
