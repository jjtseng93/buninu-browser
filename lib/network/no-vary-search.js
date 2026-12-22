// Parse the No-Vary-Search dictionary used by speculative navigations. Only
// accept supported Structured Field types. Invalid or ambiguous input must
// leave the ordinary exact-match rule in effect.
export function parseNoVarySearch(value){
  if(typeof value!=='string'||!value||value.length>16384)return null;
  const fields=new Map();
  let i=0;
  const match=pattern=>{
    pattern.lastIndex=i;
    const token=pattern.exec(value);
    if(!token)return null;
    i=pattern.lastIndex;
    return token[0];
  };
  const key=()=>match(/[a-z*][a-z0-9_.*-]*/y);
  const string=()=>match(/"(?:[\x20-\x21\x23-\x5b\x5d-\x7e]|\\["\\])*"/y);
  const parameters=()=>{
    while(value[i]===';'){
      i++;
      match(/ */y);
      if(!key())return false;
      if(value[i]==='='){
        i++;
        if(!string()&&!match(/(?:\?[01]|-?\d{1,12}\.\d{1,3}|-?\d{1,15}|[a-zA-Z*][a-zA-Z0-9!#$%&'*+.^_`|~:/-]*)/y))return false;
      }
    }
    return true;
  };
  match(/[ \t]*/y);
  for(;;){
    const name=key();
    if(!['key-order','params','except'].includes(name))return null;
    let field=true;
    if(value[i]==='='){
      i++;
      if(value[i]==='('){
        i++;
        field=new Set();
        match(/ */y);
        while(value[i]!==')'){
          const quoted=string();
          if(!quoted||!parameters())return null;
          const raw=quoted.slice(1,-1).replace(/\\(["\\])/g,'$1');
          // Decode using the same form URL encoding as the query itself.
          field.add(new URLSearchParams('k='+raw.replaceAll('&','%26')).get('k'));
          if(value[i]!==')'&&!match(/ +/y))return null;
        }
        i++;
      }else{
        const boolean=match(/\?[01]/y);
        if(!boolean)return null;
        field=boolean==='?1';
      }
    }
    if(!parameters())return null;
    fields.set(name,field);
    match(/[ \t]*/y);
    if(i===value.length)break;
    if(!match(/,[ \t]*/y))return null;
  }
  const sort=fields.get('key-order')??false;
  const params=fields.get('params'),except=fields.get('except');
  if(typeof sort!=='boolean'||except!==undefined&&(params!==true||!(except instanceof Set)))return null;
  if(!sort&&params!==true&&!params?.size)return null;
  return {sort,keep:params===true,keys:except??(params instanceof Set?params:new Set())};
}

function comparable(url,rule){
  const filtered=new URLSearchParams();
  for(const [key,value] of url.searchParams)
    if(rule.keys.has(key)===rule.keep)filtered.append(key,value);
  // A stable sort preserves the order of repeated values for each key.
  if(rule.sort)filtered.sort();
  return filtered.toString();
}

export function equivalentNavigationURL(href,target,rule){
  if(href.split('#')[0]===target.split('#')[0])return true;
  if(!rule||href.split(/[?#]/,1)[0]!==target.split(/[?#]/,1)[0])return false;
  return comparable(new URL(href),rule)===comparable(new URL(target),rule);
}
