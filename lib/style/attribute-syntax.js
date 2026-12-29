import {parsePropertySyntax} from './property-syntax.js';

// The shorthand attr unit syntax accepts dimensions, a percentage sign,
// or number. CSS units are ASCII case insensitive.
const units=new Set(('number % px cm mm q in pt pc em ex cap ch ic rem rex rcap rch ric lh rlh '+
  'deg grad rad turn s ms hz khz dppx dpi dpcm x fr cqw cqh cqi cqb cqmin cqmax').split(' '));
for(const prefix of ['','s','l','d'])for(const axis of ['w','h','i','b','min','max'])units.add(prefix+'v'+axis);

// Parse only the argument before the optional fallback comma. A variable
// in this position may provide the name, its type, or both together.
export function attributeSyntax(args,allowPending=false){
  const [name,type]=args;
  if(!name||args.length>2)return null;
  if(allowPending&&args.some(token=>token.name==='var'||token.name==='env'))return {pending:true};
  if(name.kind!=='ident')return null;
  if(!type)return {name:name.value,unit:'raw-string',implicit:true};
  if(type.name==='type'){
    const syntax=parsePropertySyntax(type.source.slice(type.source.indexOf('(')+1,-1));
    if(!syntax||syntax.components.some(part=>part.type==='url'))return null;
    return {name:name.value,syntax};
  }
  const unit=type.kind==='%'?'%':type.kind==='ident'?type.value.toLowerCase():null;
  // An unrecognized unit identifier fails at substitution time, so a
  // fallback can still supply the value.
  return unit?{name:name.value,unit,unknown:unit!=='raw-string'&&!units.has(unit)}:null;
}
