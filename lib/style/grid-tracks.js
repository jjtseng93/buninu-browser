import {decodeCssString,parseCSSComponentValues} from './css-value-tokens.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';
import {cssEscape} from './css-escape.js';
import {lengthPercentage} from './sizing-values.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';

const wide=new Set(['initial','inherit','unset','revert','revert-layer','revert-rule']);
const keyword=t=>t?.kind==='ident'?t.value.toLowerCase():'';

// Track lists keep relative units until the element's font and containing
// block are known. The grammar only needs the distinction between a fixed
// length-percentage, a flexible breadth and an intrinsic size.
function breadth(token,flexible){
  const name=keyword(token);
  if(name==='auto'||name==='min-content'||name==='max-content')return {text:name,fixed:false};
  if(flexible&&token.kind==='dimension'&&token.unit.toLowerCase()==='fr'&&Number(token.value)>=0)
    return {text:Number(token.value)+'fr',fixed:false};
  const text=lengthPercentage(token);
  return text==null?null:{text,fixed:true};
}

function size(token){
  if(token.name==='minmax'){
    const args=token.args;
    if(args.length!==3||args[1].kind!==',')return null;
    const min=breadth(args[0],false),max=breadth(args[2],true);
    if(!min||!max)return null;
    return {text:'minmax('+min.text+', '+max.text+')',fixed:min.fixed||max.fixed};
  }
  if(token.name==='fit-content'){
    const limit=token.args.length===1?lengthPercentage(token.args[0]):null;
    return limit==null?null:{text:'fit-content('+limit+')',fixed:false};
  }
  return breadth(token,true);
}

function repeatCount(token){
  if(token.kind==='number')return /^\+?\d+$/.test(token.value)&&Number(token.value)>0?String(Number(token.value)):null;
  if(token.kind!=='function')return null;
  const result=typedCSSNumericValue(token);
  return result&&!Object.values(result.type).some(Boolean)?token.source:null;
}

function trackList(tokens,implicit=false,inRepeat=false){
  const parts=[];
  let hasTrack=false,hasNames=false,autoRepeat=false,fixed=true;
  for(const token of tokens){
    if(token.kind==='block'&&token.bracket==='['){
      if(implicit||hasNames)return null;
      hasNames=true;
      const names=[];
      for(const line of token.args){
        const word=keyword(line);
        if(!word||wide.has(word)||word==='auto'||word==='span'||word==='default')return null;
        names.push(cssEscape(line.value));
      }
      if(names.length)parts.push('['+names.join(' ')+']');
      continue;
    }
    hasNames=false;
    hasTrack=true;
    if(token.name==='repeat'){
      const args=token.args;
      if(implicit||inRepeat||args.length<3||args[1].kind!==',')return null;
      let count=keyword(args[0]);
      if(count==='auto-fill'||count==='auto-fit'){
        if(autoRepeat)return null;
        autoRepeat=true;
      }else if(!(count=repeatCount(args[0])))return null;
      const inner=trackList(args.slice(2),false,true);
      if(!inner)return null;
      fixed&&=inner.fixed;
      parts.push('repeat('+count+', '+inner.text+')');
    }else{
      const track=size(token);
      if(!track)return null;
      fixed&&=track.fixed;
      parts.push(track.text);
    }
  }
  // CSS Grid §7.2.3.1 requires fixed sizes both inside an automatic
  // repetition and elsewhere in the same explicit track list.
  if(!hasTrack||autoRepeat&&!fixed)return null;
  return {text:parts.join(' '),fixed};
}

function autoFlow(tokens){
  let axis,dense=false;
  for(const token of tokens){
    const word=keyword(token);
    if(word==='dense'&&!dense)dense=true;
    else if((word==='row'||word==='column')&&!axis)axis=word;
    else return null;
  }
  return dense?(axis==='column'?'column dense':'dense'):axis??null;
}

const normalize=cacheSpecifiedValue((name,input,allowPending)=>{
  const text=String(input).trim();
  const parsed=parseCSSComponentValues(text,false,true);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?text:null;
  const {tokens}=parsed;
  if(tokens.length===1){
    const word=keyword(tokens[0]);
    if(wide.has(word)||word==='none'&&name.startsWith('grid-template-'))return word;
  }
  if(name==='grid-auto-flow')return autoFlow(tokens);
  if(name==='grid-template-areas')return areasFromTokens(tokens)?.text??null;
  return trackList(tokens,name.startsWith('grid-auto-'))?.text??null;
});

export function normalizeGridTracks(name,input,allowPending){
  if(!/^grid-(?:auto-(?:flow|columns|rows)|template-(?:areas|columns|rows))$/.test(name))return undefined;
  return normalize(name,input,allowPending);
}

/** CSS Grid §7.3: equal-width strings whose named cells form rectangles. */
export function parseGridAreas(value){
  const tokens=parseCSSComponentValues(value)?.tokens;
  return tokens?areasFromTokens(tokens):null;
}

function areasFromTokens(tokens){
  const rows=[];
  for(const token of tokens){
    if(token.kind!=='string')return null;
    const cells=decodeCssString(token.source).match(/[\w\u0080-\uFFFF-]+|\.+|[^\t\n\f\r ]/g)??[];
    if(!cells.length||cells.some(cell=>!/^(?:[\w\u0080-\uFFFF-]+|\.+)$/.test(cell)))return null;
    if(rows.length&&cells.length!==rows[0].length)return null;
    rows.push(cells.map(cell=>cell[0]==='.'?null:cell));
  }
  if (!rows.length) return null;
  const areas = Object.create(null);
  for (let row = 0; row < rows.length; row++) {
    for (let column = 0; column < rows[row].length; column++) {
      const name = rows[row][column];
      if (name == null) continue;
      const area = areas[name] ??= { row, column, rowEnd: row + 1, columnEnd: column + 1 };
      area.rowEnd = row + 1;
      area.column = Math.min(area.column, column);
      area.columnEnd = Math.max(area.columnEnd, column + 1);
    }
  }
  for (const [name, area] of Object.entries(areas)) {
    for (let row = area.row; row < area.rowEnd; row++) {
      for (let column = area.column; column < area.columnEnd; column++) {
        if (rows[row][column] !== name) return null;
      }
    }
    Object.freeze(area);
  }
  const text=rows.map(row=>'"'+row.map(cell=>cell??'.').join(' ')+'"').join(' ');
  return Object.freeze({ rows: rows.length, columns: rows[0].length, areas: Object.freeze(areas),text });
}

export {trackList as specifiedTracks,areasFromTokens as specifiedAreas};
