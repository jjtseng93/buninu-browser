// Bun parses and canonicalizes URLPattern components. Only comparison and
// generation need the individual parts. Read the canonical form lazily, so
// the constructor and the matching path incur no additional work.
const NativePattern=globalThis.URLPattern;
const URLClass=globalThis.URL;
const identifier=/[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
const empty=[3,3,'','',''];
function special(protocol) {
  if(protocol==='*')return true;
  const pattern=new NativePattern({protocol});
  return ['http','https','ftp','file','ws','wss'].some(s=>pattern.test({protocol:s}));
}

// Parts are ordered by kind (wildcard through fixed), modifier (zero or
// more through exactly one), prefix, value, suffix. Names never break ties.
function parts(pattern,key,slash=key==='pathname'&&special(pattern.protocol)) {
  const source=pattern[key];
  const list=[];
  let i=0;
  function fixed(){
    let value='';
    while(i<source.length&&!'{}:(*'.includes(source[i])){
      if(source[i]==='\\')i++;
      value+=source[i++];
    }
    return value;
  }
  function regexp(){
    const start=++i;
    let depth=1;
    while(i<source.length){
      const c=source[i++];
      if(c==='\\')i++;
      else if(c==='(')depth++;
      else if(c===')'&&!--depth)break;
    }
    return source.slice(start,i-1);
  }
  while(i<source.length){
    let text=fixed(), prefix='', suffix='', name='', value='', kind=1;
    const braced=source[i]==='{';
    if(!braced&&slash&&i<source.length&&text.endsWith('/')&&source[i]!=='}'){
      prefix='/';text=text.slice(0,-1);
    }
    if(text)list.push([3,3,'',text,'']);
    if(i===source.length)break;
    if(braced){i++;prefix=fixed()}
    if(source[i]===':'){
      identifier.lastIndex=++i;
      name=identifier.exec(source)?.[0]??'';
      i+=name.length;
    }
    if(source[i]==='('){
      value=regexp();
      const segment=slash?'[^\\/]+?':key==='hostname'?'[^\\.]+?':'.+?';
      kind=value==='.*'?0:value===segment?1:2;
      if(kind!==2)value='';
    }else if(!name&&source[i]==='*'){
      i++;kind=0;
    }else if(!name){
      kind=3;value=prefix;prefix='';
    }
    if(braced){
      suffix=fixed();
      if(source[i++]!=='}')throw new TypeError('Invalid component group');
    }else if(source[i]==='}')throw new TypeError('Unexpected group terminator');
    const index='*?+'.indexOf(source[i]);
    if(index!==-1)i++;
    list.push([kind,index===-1?3:index,prefix,value,suffix,name]);
  }
  return list;
}
export function compareComponent(key,left,right){
  if(left===right)return 0;
  const a=parts(left,key),b=parts(right,key);
  for(let i=0;i<Math.max(a.length,b.length);i++){
    const l=a[i]??empty,r=b[i]??empty;
    for(let j=0;j<5;j++)if(l[j]!==r[j])return l[j]<r[j]?-1:1;
  }
  return 0;
}
function encode(key,value,standard){
  const url=new URLClass('https://example.org/');
  switch(key){
    case 'protocol':
      if(!/^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(value))throw new TypeError('Invalid protocol');
      return value.toLowerCase();
    case 'hostname': {
      if(!value)return '';
      if(/[\/\\?#:@]/.test(value))throw new TypeError('Invalid host label');
      // A numeric label alone would be canonicalized as an IPv4 address.
      const suffix='.example.org';
      const host=new URLClass('https://'+value+suffix).hostname.slice(0,-suffix.length);
      if(host.includes('.'))throw new TypeError('Unexpected host delimiter');
      return host;
    }
    case 'port':
      if(!/^\d*$/.test(value)||Number(value)>65535)throw new TypeError('Invalid port');
      return value?String(Number(value)):'';
    case 'pathname':
      if(!standard)return value.replace(/[\u0000-\u001f\u007f-\u{10ffff}]/gu,c=>encodeURIComponent(c));
      if(/[\/\\]/.test(value))throw new TypeError('Unexpected path delimiter');
      url.pathname='/x'+value;
      return url.pathname.slice(2);
    case 'search': case 'hash':
      url[key]='x'+value;
      return url[key].slice(2);
    default:
      url[key]=value;return url[key];
  }
}
export function generateComponent(pattern,key,groups){
  let result='';
  const standard=key==='pathname'&&special(pattern.protocol);
  for(const [kind,modifier,prefix,value,suffix,name] of parts(pattern,key,standard)){
    if(modifier!==3)throw new TypeError('Cannot generate a component with modifiers');
    if(kind===3){result+=value;continue}
    if(kind!==1||!name||!groups.has(name))throw new TypeError('Expected a named segment with a value');
    const encoded=encode(key,groups.get(name),standard);
    result+=prefix+encoded+suffix;
  }
  return result;
}

export function emptyExpression(pattern,key) {
  return pattern[key].includes('()')&&parts(pattern,key).some(([kind,,,value])=>kind===2&&!value);
}

// Some runtime versions expose inner named RegExp captures as an empty
// URLPattern name and shift all later segments. Recover only the outer
// captures, leaving the native URL parsing, matching and inputs intact.
export function outerGroups(pattern,key,input,ignoreCase){
  const slash=key==='pathname'&&special(pattern.protocol);
  const segment=slash?'[^\\/]+?':key==='hostname'?'[^.]+?':'.+?';
  const labels=[];
  let source='^',index=0,slot=1;
  for(const [kind,modifier,prefix,value,suffix,name] of parts(pattern,key,slash)){
    const quantifier=['*','?','+',''][modifier];
    if(kind===3){source+='(?:'+RegExp.escape(value)+')'+quantifier;continue}
    const a=RegExp.escape(prefix),b=RegExp.escape(suffix);
    const expression=kind===2?value:kind===1?segment:'.*';
    labels.push([name||String(index++),slot++]);
    // The empty first alternative counts subcaptures without running the pattern.
    const inner=new RegExp('(?:)|(?:'+expression+')','v').exec('').length-1;
    slot+=inner;
    const capture='(';
    if(modifier===3||modifier===1){
      source+='(?:'+a+capture+expression+')'+b+')'+quantifier;
    }else if(!a&&!b){
      source+=capture+'(?:'+expression+')'+quantifier+')';
    }else{
      slot+=inner;
      const repeat='(?:'+expression+')';
      source+='(?:'+a+capture+repeat+'(?:'+b+a+repeat+')*)'+b+')'+(modifier===0?'?':'');
    }
  }
  const match=new RegExp(source+'$',ignoreCase?'iv':'v').exec(input);
  if(!match)return;
  return Object.fromEntries(labels.map(([name,i])=>[name,match[i]]));
}
