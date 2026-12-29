import {parseCSSComponentValues,decodeCssString} from './css-value-tokens.js';
import {serializeCssString} from './css-escape.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';

const transparent='image(rgba(0, 0, 0, 0))';
function groups(token) {
  const result=[[]];
  for(const component of token.args){
    if(component.kind===',')result.push([]);
    else result.at(-1).push(component);
  }
  return result;
}

const number=value=>+value.toPrecision(8);
function amount(token,type) {
  if(!token)return null;
  const n=typedCSSNumericValue(token);
  if(!n||!Number.isFinite(n.value))return null;
  const keys=Object.keys(n.type).filter(key=>n.type[key]!==0);
  if(keys.length===1&&n.type[type]===1)return type==='percent'?n.value/100:n.value;
  return type==='percent'&&!keys.length?n.value:null;
}

function candidate(parts) {
  const [token,...options]=parts;
  if(!token||options.length>2)return null;
  let scale,mime;
  for(const option of options) {
    if(option.name==='type'&&option.args.length===1&&option.args[0].kind==='string'&&mime===undefined){
      mime=decodeCssString(option.args[0].source);
    }else if(scale===undefined){
      scale=amount(option,'resolution');
      if(!(scale>0))return null;
    }else return null;
  }
  return {token,scale:scale??1,mime};
}

// Parse the image grammar before choosing a scheme. Both arms must be
// valid, including nested images. An image-set cannot contain another one.
export function functionalImage(token,leaf,scheme,inSet=false,resolutionUnit='dppx') {
  const name=token.name;
  if(name!=='light-dark'&&name!=='-webkit-cross-fade'&&name!=='image-set')return undefined;
  const nested=(part,inside=inSet)=>{
    const result=functionalImage(part,leaf,scheme,inside,resolutionUnit);
    return result===undefined?leaf(part):result;
  };
  const args=groups(token);
  if(name==='image-set'){
    if(inSet)return null;
    const choices=[];
    for(const parts of args){
      const c=candidate(parts);
      if(!c)return null;
      const value=c.token.kind==='string'?'url('+serializeCssString(decodeCssString(c.token.source))+')':nested(c.token,true);
      if(!value||value==='none')return null;
      choices.push(value+' '+number(c.scale)+resolutionUnit+(c.mime===undefined?'':' type('+serializeCssString(c.mime)+')'));
    }
    return 'image-set('+choices.join(', ')+')';
  }
  if(args.length!==(name==='light-dark'?2:3)||args.some(part=>part.length!==1))return null;
  const first=nested(args[0][0]),second=nested(args[1][0]);
  if(!first||!second)return null;
  if(name==='light-dark'){
    if(scheme===undefined)return 'light-dark('+first+', '+second+')';
    const chosen=scheme==='dark'?second:first;
    return chosen==='none'?transparent:chosen;
  }
  const ratio=amount(args[2][0],'percent');
  if(ratio===null)return null;
  return '-webkit-cross-fade('+first+', '+second+', '+number(Math.min(1,Math.max(0,ratio)))+')';
}

// A chosen scheme is a computed value. Inheritance preserves the parent's
// selection even if the child's color scheme differs.
export function resolveImageScheme(value,scheme,leaf) {
  if(!value||!value.includes('light-dark('))return value;
  const tokens=parseCSSComponentValues(value)?.tokens;
  if(!tokens)return value;
  const result=[];
  for(const token of tokens){
    if(token.kind===',')continue;
    const image=functionalImage(token,leaf,scheme);
    if(image===null)return value;
    result.push(image??token.source);
  }
  return result.join(', ');
}

const supported=/^image\/(png|jpeg|webp|gif|bmp|svg\+xml|x-icon)$/i;
// Resolve density at painting time. Only selected resources should be
// fetched. A cross-fade is a weighted sum in an isolated layer.
export function imageChoices(source,scale=1) {
  if(!source?.startsWith('image-set(')&&!source?.startsWith('-webkit-cross-fade('))return null;
  const root=parseCSSComponentValues(source)?.tokens[0],result=[];
  function visit(token,weight,density) {
    if(!token||weight<=0)return;
    if(token.name==='image-set'){
      let best;
      for(const parts of groups(token)){
        const option=candidate(parts);
        if(!option||option.mime!==undefined&&!supported.test(option.mime))continue;
        if(!best||(best.scale<scale?option.scale>best.scale:option.scale>=scale&&option.scale<best.scale))best=option;
      }
      if(best)visit(best.token,weight,best.scale);
    }else if(token.name==='-webkit-cross-fade'){
      const args=groups(token),mix=amount(args[2]?.[0],'percent');
      if(mix===null)return;
      visit(args[0]?.[0],weight*(1-mix),density);
      visit(args[1]?.[0],weight*mix,density);
    }else if(token.source&&token.source!=='none'){
      result.push({source:token.source,density,weight});
    }
  }
  visit(root,1,1);
  return result;
}
