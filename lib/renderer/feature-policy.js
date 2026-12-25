const policyOrigin=value=>{try{return new URL(value).origin;}catch{return null;}};

// Features with a default allowlist of self require delegation at every
// embedding boundary. Read engine-owned frame handles, never author-replaced
// window.parent, navigator or frameElement accessors.
const directives={
  'keyboard-map':/(?:^|,)\s*keyboard-map\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
  webnn:/(?:^|,)\s*webnn\s*=\s*(\*|\([^)]*\))\s*(?=,|$)/,
};
export function delegatedFeatureAllowed(frame,feature) {
  const seen=new Set();
  const headerAllows=(owner,origin)=>{
    const header=owner?.permissionsPolicy?.()??'';
    const match=header.match(directives[feature]);
    if(!match||match[1]==='*')return true;
    const values=match[1].slice(1,-1).match(/"[^"\\]*"|[^\s]+/g)??[];
    return values.some(value=>value==='self'&&origin!=='null'&&origin===owner.origin()
      ||value.startsWith('"')&&policyOrigin(value.slice(1,-1))===origin&&origin!=='null');
  };
  if(frame&&!headerAllows(frame,frame.origin()))return false;
  while(frame?.parent?.()) {
    if(seen.has(frame))return false;seen.add(frame);
    const parent=frame.parent(),element=frame.container?.(),origin=frame.origin();
    if(!headerAllows(parent,origin))return false;
    const same=origin!=='null'&&origin===parent.origin();
    const directive=element?.getAttribute('allow')?.split(';').map(x=>x.trim().split(/\s+/))
      .find(parts=>parts[0]===feature);
    if(!directive){if(!same)return false;}
    else {
      const values=directive.length===1?["'src'"]:directive.slice(1);
      let src=parent.origin();
      try {if(!element.hasAttribute('srcdoc'))src=new URL(element.getAttribute('src')||'about:blank',parent.url()).origin;}catch{}
      if(src==='null'&&(!element.getAttribute('src')||element.getAttribute('src')==='about:blank'))src=parent.origin();
      if(values.includes("'none'")||!values.some(value=>value==='*'||value==="'self'"&&same||value==="'src'"&&origin===src||origin!=='null'&&policyOrigin(value)===origin))return false;
    }
    frame=parent;
  }
  return true;
}
