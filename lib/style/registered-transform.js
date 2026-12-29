// Registered transform values keep their function form rather than the
// matrix used by getComputedStyle(transform). All arguments are validated
// before serialization; Number('') must never turn scale() into scale(0).
const signatures = new Map([
  ['matrix', ['matrix',6,6,'number']], ['matrix3d',['matrix3d',16,16,'number']],
  ['translate',['translate',1,2,'length-percentage']],
  ['translatex',['translateX',1,1,'length-percentage']],
  ['translatey',['translateY',1,1,'length-percentage']],
  ['translatez',['translateZ',1,1,'length']],
  ['translate3d',['translate3d',3,3,['length-percentage','length-percentage','length']]],
  ['scale',['scale',1,2,'scale']], ['scalex',['scaleX',1,1,'scale']],
  ['scaley',['scaleY',1,1,'scale']], ['scalez',['scaleZ',1,1,'scale']],
  ['scale3d',['scale3d',3,3,'scale']],
  ['rotate',['rotate',1,1,'angle']], ['rotatex',['rotateX',1,1,'angle']],
  ['rotatey',['rotateY',1,1,'angle']], ['rotatez',['rotateZ',1,1,'angle']],
  ['rotate3d',['rotate3d',4,4,['number','number','number','angle']]],
  ['skew',['skew',1,2,'angle']], ['skewx',['skewX',1,1,'angle']],
  ['skewy',['skewY',1,1,'angle']], ['perspective',['perspective',1,1,'perspective']],
]);

// A deferred transform interpolation has two independently parsed lists.
// Its percentages are resolved only after the receiving box is known.
export function transformMixOperands(token){
  const [progress,separator,...rest]=token.args;
  if(progress?.unit!=='%'||!Number.isFinite(Number(progress.value))||separator?.kind!==';')return null;
  const split=rest.findIndex(arg=>arg.kind===';');
  if(split<=0||split===rest.length-1||rest.some((arg,i)=>i!==split&&(arg.kind!=='function'||arg.name==='mix')))return null;
  return {percent:Number(progress.value),from:rest.slice(0,split),to:rest.slice(split+1)};
}

export function registeredTransform(token, numeric, resolveRelative) {
  if (token.kind !== 'function') return null;
  if(token.name==='mix'){
    const parts=transformMixOperands(token);
    if(!parts)return null;
    const values=[parts.from,parts.to].map(list=>list.map(arg=>registeredTransform(arg,numeric,resolveRelative)));
    if(values.some(list=>list.includes(null)))return null;
    return `mix(${parts.percent}%; ${values[0].join(' ')}; ${values[1].join(' ')})`;
  }
  const signature = signatures.get(token.name);
  if (!signature) return null;
  const [name,min,max,types] = signature, args = token.args;
  if (!args.length || args.length % 2 === 0) return null;
  const count = (args.length + 1) / 2;
  if (count < min || count > max) return null;
  const values = [];
  for (let at=0; at<args.length; at++) {
    const arg = args[at];
    if (at % 2) { if (arg.kind !== ',') return null; continue; }
    const type = Array.isArray(types) ? types[at / 2] : types;
    let value;
    if (type === 'perspective' && arg.kind === 'ident' && arg.value.toLowerCase() === 'none') value = 'none';
    else if (type === 'angle' && arg.kind === 'number' && Number(arg.value) === 0) value = '0deg';
    else {
      value = numeric(arg,type === 'scale' ? 'number' : type === 'perspective' ? 'length' : type,resolveRelative);
      if (value === null && type === 'scale') {
        const percent = numeric(arg,'percentage',resolveRelative);
        if (percent !== null && percent.endsWith('%')) value = String(Number(percent.slice(0,-1))/100);
      }
      if (type === 'perspective' && arg.kind !== 'function' && Number.parseFloat(value) < 0) return null;
    }
    if (value === null) return null;
    values.push(value);
  }
  return `${name}(${values.join(', ')})`;
}
