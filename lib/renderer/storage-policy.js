// Storage access defaults to *, subject to both the ancestor's HTTP policy
// and the embedding element. Evaluate against the committed response origin.
function sameOrigin(value,origin){
  try{return origin!=='null'&&new URL(value).origin===origin}catch{return false}
}
export function storageHeaderAllows(header,owner,origin){
  const policy=header?.match(/(?:^|,)\s*storage-access\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/i)?.[1];
  if(!policy||policy==='*')return true;
  const values=policy.slice(1,-1).match(/"[^"\\]*"|\S+/g)??[];
  return values.some(value=>value==='self'?owner===origin:
    value.startsWith('"')&&sameOrigin(value.slice(1,-1),origin));
}
export function storageFrameAllows(allow,owner,origin,source){
  const directive=allow?.split(';').map(v=>v.trim().split(/\s+/)).find(v=>v[0]==='storage-access');
  if(!directive)return true;
  const values=directive.length===1?["'src'"]:directive.slice(1);
  return values.some(value=>value==='*'||(value==="'src'"?origin===source:
    value==="'self'"?owner===origin:sameOrigin(value,origin)));
}
export function localStorageAccessAllowed(frame){
  while(frame){
    const origin=frame.origin();
    if(origin==='null'||!storageHeaderAllows(frame.permissionsPolicy?.(),origin,origin))return false;
    const element=frame.container?.();
    if(!element)break; // Remote ancestors are checked independently by the controller.
    const parent=frame.parent?.();
    if(!parent||!storageHeaderAllows(parent.permissionsPolicy?.(),parent.origin(),origin))return false;
    if(!storageFrameAllows(element.getAttribute('allow'),parent.origin(),origin,parent.origin()))return false;
    frame=parent;
  }
  return true;
}
