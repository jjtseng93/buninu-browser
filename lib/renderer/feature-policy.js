const policyOrigin=value=>{try{return new URL(value).origin;}catch{return null;}};

// Features with a default allowlist of self require delegation at every
// embedding boundary. An absent header may be delegated by an iframe element.
const directives={
  camera:/(?:^|,)\s*camera\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  microphone:/(?:^|,)\s*microphone\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  tools:/(?:^|,)\s*tools\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  'xr-spatial-tracking':/(?:^|,)\s*xr-spatial-tracking\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  'aria-notify':/(?:^|,)\s*aria-notify\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  fullscreen:/(?:^|,)\s*fullscreen\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  'keyboard-map':/(?:^|,)\s*keyboard-map\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  webnn:/(?:^|,)\s*webnn\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
};
function headerAllows(header,feature,owner,origin) {
  const match=header?.match(directives[feature]);
  if(!match||match[1]==='*')return true;
  const values=match[1].slice(1,-1).match(/"[^"\\]*"|[^\s]+/g)??[];
  return values.some(value=>value==='self'&&origin!=='null'&&origin===owner
    ||value.startsWith('"')&&policyOrigin(value.slice(1,-1))===origin&&origin!=='null');
}
export function documentFeatureAllowed(context,feature) {
  return headerAllows(context.permissionsPolicy,feature,context.origin,context.origin);
}
function delegated(feature,header,owner,origin,allow,source){
  if(!headerAllows(header,feature,owner,origin))return false;
  const same=origin!=='null'&&origin===owner;
  const directive=allow?.split(';').map(x=>x.trim().split(/\s+/)).find(parts=>parts[0]===feature);
  if(!directive)return same||feature==='aria-notify';
  const values=directive.length===1?["'src'"]:directive.slice(1);
  return !values.includes("'none'")&&values.some(value=>value==='*'||value==="'self'"&&same
    ||value==="'src'"&&origin===source||origin!=='null'&&policyOrigin(value)===origin);
}

// An explicit allow directive overrides the legacy boolean attribute.
export function frameAllow(element) {
  const allow = element.getAttribute('allow');
  if (!element.hasAttribute('allowfullscreen') || /(?:^|;)\s*fullscreen(?:\s|;|$)/.test(allow ?? '')) return allow;
  return allow ? allow + '; fullscreen *' : 'fullscreen *';
}

// Only pass decisions across a process boundary. The controller knows the
// original src origin, final response origin and every ancestor's header.
export function inheritedFeatures(context) {
  function allowed(child,feature) {
    const parent=child.parent;
    return !parent || headerAllows(parent.permissionsPolicy,feature,parent.origin,parent.origin) &&
      delegated(feature,parent.permissionsPolicy,parent.origin,child.origin,child.frameAllow,child.sourceOrigin) &&
      allowed(parent,feature);
  }
  return Object.fromEntries(Object.keys(directives).map(feature=>[feature,allowed(context,feature)]));
}

// Read engine-owned frame handles, never author-replaced window.parent,
// navigator or frameElement accessors.
export function delegatedFeatureAllowed(frame,feature) {
  const seen=new Set();
  while(frame) {
    if(seen.has(frame))return false;seen.add(frame);
    const origin=frame.origin();
    if(!headerAllows(frame.permissionsPolicy?.(),feature,origin,origin))return false;
    const parent=frame.parent?.();
    if(!parent)return true;
    const element=frame.container?.();
    if(!element)return frame.inheritedFeature?.(feature)===true;
    let src=parent.origin();
    try {if(!element.hasAttribute('srcdoc'))src=new URL(element.getAttribute('src')||'about:blank',parent.url()).origin;}catch{}
    if(src==='null'&&(!element.getAttribute('src')||element.getAttribute('src')==='about:blank'))src=parent.origin();
    if(!delegated(feature,parent.permissionsPolicy?.(),parent.origin(),origin,frameAllow(element),src))return false;
    frame=parent;
  }
  return true;
}
