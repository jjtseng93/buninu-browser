import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {registeredPropertyValue} from './registered-property-values.js';

// Custom property equality uses the original declaration value, including
// interior whitespace. A declaration can itself contain "or" and "and".
export function styleDeclaration(tokens,original){
  const [property,colon]=tokens;
  if(property?.kind!=='ident'||!property.value.startsWith('--')||property.value==='--')return null;
  if(tokens.length===1)return {property:property.value};
  if(colon.kind!==':'||tokens.some(token=>token.kind===';'))return null;
  let value=trimCSSWhitespace(original.trimStart().slice(property.source.length).trimStart().slice(1));
  const important=tokens.findIndex(token=>token.kind==='!');
  if(important!==-1){
    if(important!==tokens.length-2||tokens.at(-1).kind!=='ident'||tokens.at(-1).value.toLowerCase()!=='important')return null;
    value=trimCSSWhitespace(value.slice(0,value.lastIndexOf('!')));
  }
  return {property:property.value,value};
}

export function styleRange(tokens){
  const range=[],operators=[];
  let i=0;
  for(;;){
    const operand=tokens[i++];
    if(!operand||!['ident','number','dimension','function'].includes(operand.kind))return null;
    range.push(operand);
    if(i===tokens.length)break;
    let op=tokens[i++].kind;
    if(!['=','<','>'].includes(op)||operators.length===2)return null;
    if(op!=='='&&tokens[i]?.kind==='='){op+='=';i++}
    if(operators.length&&(op==='='||operators[0][0]!==op[0]))return null;
    operators.push(op);
  }
  return operators.length?{range,operators}:null;
}

function substituted(value,container,custom,ctx){
  if(/(?:var|env|attr|if)\(/i.test(value))value=ctx.substitute(value,custom,undefined,undefined,{calls:0,subject:container});
  return ctx.resolveTree?ctx.resolveTree(value):value;
}

function numeric(operand,container,custom,ctx,options){
  if(operand.kind==='ident'||operand.kind==='function'){
    const source=operand.kind==='ident'?custom.get(operand.value):operand.source;
    if(!source)return null;
    const value=substituted(source,container,custom,ctx);
    const tokens=value&&parseCSSComponentValues(value)?.tokens;
    if(tokens?.length!==1)return null;
    operand=tokens[0];
  }
  const result=typedCSSNumericValue(operand,options.resolveRelative);
  if(!result||!Number.isFinite(result.value))return null;
  const dimensions=Object.keys(result.type).filter(key=>result.type[key]);
  if(dimensions.length>1||dimensions.length&&result.type[dimensions[0]]!==1)return null;
  return {value:result.value,unit:dimensions[0]};
}

// A valid range with a missing property or incompatible dimensions is
// false. It is distinct from an unrecognized feature in general-enclosed.
function compareRange({range,operators},container,custom,ctx,options){
  let left=numeric(range[0],container,custom,ctx,options);
  if(!left)return false;
  for(let i=0;i<operators.length;i++){
    const right=numeric(range[i+1],container,custom,ctx,options);
    if(!right)return false;
    const a=left.value,b=right.value,op=operators[i];
    if(left.unit!==right.unit&&!(a===0&&!left.unit&&right.unit==='length')&&!(b===0&&!right.unit&&left.unit==='length'))return false;
    if(!(op==='<'?a<b:op==='>'?a>b:op==='<='?a<=b:op==='>='?a>=b:a===b))return false;
    left=right;
  }
  return true;
}

// CSS Color 4 §12: a powerless hue cannot distinguish two polar colors.
function comparableColor(value){
  if(!value)return value;
  return value.replace(/^(oklch|lch)\(([^ ]+) ([^ ]+) ([^ /)]+)/, (text,space,lightness,chroma)=>
    Number(chroma)<=(space==='lch'?0.0015:0.000004)?`${space}(${lightness} ${chroma} none`:text);
}

export function matchesStyle(test,container,style,ctx,parent){
  const custom=ctx.custom(container);
  const options={supports:ctx.supports,baseURL:container.ownerDocument.baseURI,currentColor:style.color,
    colorScheme:style.colorScheme,resolveRelative:value=>ctx.length(value,style,container)};
  if(test.range)return compareRange(test,container,custom,ctx,options);
  const {property}=test;
  const registration=ctx.registration(property);
  const actual=custom.get(property)??null,initial=registration?.initial??null;
  if(test.value===undefined)return actual!==initial;
  let expected=substituted(test.value,container,custom,ctx);
  if(expected==null)return false;
  if(/^revert(?:-layer|-rule)?$/i.test(expected))return false;
  if(/^initial$/i.test(expected)||/^unset$/i.test(expected)&&registration?.inherits===false)expected=initial;
  else if(/^(?:inherit|unset)$/i.test(expected))expected=ctx.custom(parent(container))?.get(property)??initial;
  else if(expected!=null&&registration){
    expected=registeredPropertyValue(registration.syntax,expected,options);
    if(expected==null)return false;
  }
  return actual===expected||!!registration?.syntax.components.some(part=>part.type==='color')
    &&comparableColor(actual)===comparableColor(expected);
}
