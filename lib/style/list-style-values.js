import {serializeCssString} from './css-escape.js';
import {parseCSSComponentValues,trimCSSWhitespace,decodeCssString} from './css-value-tokens.js';
import {specifiedImageToken} from './background-values.js';
import {builtinCounterStyles} from './counter-format.js';

const fields=['list-style-position','list-style-image','list-style-type'];
const lists=new Map([['list-style',fields],...fields.map(name=>[name,[name]])]);
export const listStyleLonghands=name=>lists.get(name);
const wide=new Set(['inherit','initial','unset','revert','revert-layer']);
const word=token=>token?.kind==='ident'?token.value.toLowerCase():null;

const cssString=token=>serializeCssString(decodeCssString(token.source));
function markerType(token) {
  const id=word(token);
  if(id)return wide.has(id)||id==='default'?null:builtinCounterStyles.has(id)?id:token.source;
  if(token.kind==='string')return cssString(token);
  if(token.kind!=='function'||token.name!=='symbols')return null;
  const args=token.args,system=word(args[0]);
  const start=['cyclic','numeric','alphabetic','symbolic','fixed'].includes(system)?1:0;
  if(args.length-start<(system==='numeric'||system==='alphabetic'?2:1))return null;
  // CSS Counter Styles 3 marks image symbols at risk. Our counter
  // formatter only accepts text, so do not advertise image support.
  if(args.slice(start).some(arg=>arg.kind!=='string'))return null;
  const prefix=start&&system!=='symbolic'?system+' ':'';
  return 'symbols('+prefix+args.slice(start).map(cssString).join(' ')+')';
}

export function expandListStyle(name,input,allowPending=true) {
  const names=lists.get(name);
  if(!names)return undefined;
  const value=trimCSSWhitespace(input),parsed=parseCSSComponentValues(value,false,true);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?names.map(key=>({name:key,value,pendingBorder:names===fields?name:undefined})):null;
  const {tokens}=parsed,first=word(tokens[0]);
  if(tokens.length===1&&wide.has(first))return names.map(name=>({name,value:first}));
  if(tokens.length>names.length)return null;
  let position,image,type,none=0;
  for(const token of tokens){
    const id=word(token);
    if(names===fields&&id==='none'){none++;continue;}
    if(!position&&name!==fields[2]&&(id==='inside'||id==='outside')){
      if(name===fields[1])return null;
      position=id;
      continue;
    }
    if(name===fields[0])return null;
    const source=name===fields[2]?null:specifiedImageToken(token);
    if(source!==null){
      if(image)return null;
      image=source;
    }else if(name===fields[1]||type||!(type=markerType(token)))return null;
  }
  // CSS Lists 3 §3.6. A lone none disables the type and resets the
  // image. Beside an explicit type it can only stand for the image.
  if(none&&!type){type='none';none--;}
  if(none&&!image){image='none';none--;}
  if(none)return null;
  const values=[position,image,type];
  return names.map(name=>({name,value:values[fields.indexOf(name)]??'initial'}));
}

export function serializeListStyle(values) {
  if(values.every(v=>v===values[0])&&wide.has(values[0]))return values[0];
  if(values.some(v=>wide.has(v)&&v!=='initial'||v.includes('(')&&parseCSSComponentValues(v)?.pending))return null;
  const [position,image,type]=values;
  // A counter style named "inside" or "outside" needs an explicit
  // position. A single such identifier would parse as the position.
  const result=[];
  if(position==='inside'||type==='inside'||type==='outside')result.push(position==='inside'?'inside':'outside');
  if(image!=='none'&&image!=='initial')result.push(image);
  if(type!=='disc'&&type!=='initial')result.push(type);
  return result.join(' ')||'outside';
}
