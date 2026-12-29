import {parseCSSComponentValues} from './css-value-tokens.js';
import {specifiedAreas,specifiedTracks} from './grid-tracks.js';

const template=['grid-template-rows','grid-template-columns','grid-template-areas'];
const grid=[...template,'grid-auto-rows','grid-auto-columns','grid-auto-flow'];
const defaults=['none','none','none','auto','auto','row'];
const wide=new Set(['inherit','initial','unset','revert','revert-layer','revert-rule']);
const word=token=>token?.kind==='ident'?token.value.toLowerCase():'';
const names=token=>token?.kind==='block'&&token.bracket==='[';
const templateTrack=tokens=>tokens.length===1&&word(tokens[0])==='none'?'none':specifiedTracks(tokens)?.text;

export const gridShorthandLonghands=name=>name==='grid'?grid:name==='grid-template'?template:null;
export const gridShorthandMember=name=>grid.includes(name);

// In the string form a line can be named both at the end of one row
// and the beginning of the next. Fold the two name lists into one line.
function areaTemplate(left,right,values){
  if(right){
    values[1]=specifiedTracks(right,false,true)?.text;
    if(!values[1])return false;
  }
  const areas=[],rows=[];
  let i=0;
  if(names(left[i]))rows.push(left[i++]);
  while(i<left.length){
    if(left[i].kind!=='string')return false;
    areas.push(left[i++]);
    if(i<left.length&&!names(left[i])&&left[i].kind!=='string')rows.push(left[i++]);
    else rows.push({kind:'ident',value:'auto'});
    if(names(left[i])){
      let line=left[i++];
      if(names(left[i])){
        line={...line,args:line.args.concat(left[i++].args)};
        if(left[i]?.kind!=='string')return false;
      }
      rows.push(line);
    }
  }
  values[0]=specifiedTracks(rows,false,true)?.text;
  values[2]=specifiedAreas(areas)?.text;
  return values[0]&&values[2];
}

function autoTemplate(tokens,side,values){
  let i=0,dense=word(tokens[0])==='dense';
  if(dense)i++;
  if(word(tokens[i++])!=='auto-flow')return false;
  if(!dense&&word(tokens[i])==='dense'){i++;dense=true;}
  values[5]=side?(dense?'column dense':'column'):(dense?'dense':'row');
  if(i===tokens.length)return true;
  values[3+side]=specifiedTracks(tokens.slice(i),true)?.text;
  return values[3+side];
}

export function expandGridShorthand(name,input,allowPending=true){
  const fields=gridShorthandLonghands(name);
  if(!fields)return undefined;
  const parsed=parseCSSComponentValues(input);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?fields.map(field=>({name:field,value:input,pendingBorder:name})):null;
  const {tokens}=parsed;
  const single=tokens.length===1?word(tokens[0]):'';
  if(wide.has(single))return fields.map(name=>({name,value:single}));
  const values=defaults.slice();
  if(single!=='none'){
    const slash=tokens.findIndex(token=>token.kind==='/');
    const left=slash<0?tokens:tokens.slice(0,slash),right=slash<0?null:tokens.slice(slash+1);
    if(!left.length||right&&!right.length)return null;
    if(left.some(t=>t.kind==='string')){
      if(!areaTemplate(left,right,values))return null;
    }else{
      if(!right)return null;
      for(const [side,tracks] of [left,right].entries()){
        if(name==='grid'&&tracks.some(token=>word(token)==='auto-flow')){
          if(!autoTemplate(tracks,side,values))return null;
          const other=1-side;
          values[other]=templateTrack(side?left:right);
          if(!values[other])return null;
          break;
        }
        values[side]=templateTrack(tracks);
        if(!values[side])return null;
      }
    }
  }
  return fields.map((name,i)=>({name,value:values[i]}));
}

function templateText(rows,columns,areas){
  if(areas==='none')return rows==='none'&&columns==='none'?'none':rows+' / '+columns;
  if(rows==='none'||/repeat\(/i.test(columns))return null;
  const strings=parseCSSComponentValues(areas)?.tokens,tracks=parseCSSComponentValues(rows,true)?.tokens;
  if(!strings||!tracks)return null;
  const parts=[];
  let i=0;
  for(const token of tracks){
    if(names(token)){parts.push(token.source);continue;}
    if(!strings[i]||token.name==='repeat')return null;
    parts.push(strings[i++].source);
    if(word(token)!=='auto')parts.push(token.source??token.value+(token.unit??''));
  }
  if(i!==strings.length)return null;
  if(columns!=='none')parts.push('/',columns);
  return parts.join(' ');
}

// A shorthand can only be emitted if parsing it would restore all of its
// longhands. In particular implicit sizing conflicts with explicit tracks
// on the same axis, and the area form needs exactly one size per string.
export function serializeGridShorthand(values){
  const [rows,columns,areas,autoRows='auto',autoColumns='auto',flow='row']=values;
  if(!values.every(Boolean))return null;
  if(values.some(value=>wide.has(value)))return values.every(value=>value===rows)?rows:null;
  if(values.some(value=>/(?:var|env|attr|if)\(/i.test(value)))return null;
  if(flow==='row'&&autoRows==='auto'&&autoColumns==='auto')return templateText(rows,columns,areas);
  if(areas!=='none')return null;
  const prefix=flow.includes('dense')?'auto-flow dense':'auto-flow';
  if(flow.startsWith('column')){
    if(columns!=='none'||autoRows!=='auto')return null;
    return rows+' / '+prefix+(autoColumns==='auto'?'':' '+autoColumns);
  }
  if(rows!=='none'||autoColumns!=='auto')return null;
  return prefix+(autoRows==='auto'?'':' '+autoRows)+' / '+columns;
}
