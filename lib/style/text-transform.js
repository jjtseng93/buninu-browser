import {parseCSSComponentValues} from './css-value-tokens.js';

const single=new Set(['none','math-auto','initial','inherit','unset','revert','revert-layer']);
const casing=new Set(['uppercase','lowercase','capitalize']);

export function normalizeTextTransform(input,allowPending=true){
  const text=String(input).trim(),parsed=parseCSSComponentValues(text);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?text:null;
  if(!parsed.tokens.length||parsed.tokens.length>3)return null;
  const parts=[];
  for(const token of parsed.tokens){
    if(token.kind!=='ident')return null;
    const name=token.value.toLowerCase();
    if(single.has(name))return parsed.tokens.length===1?name:null;
    const i=casing.has(name)?0:name==='full-width'?1:name==='full-size-kana'?2:-1;
    if(i<0||parts[i])return null;
    parts[i]=name;
  }
  return parts.filter(Boolean).join(' ');
}

// CSS Text small-kana mappings. These preserve the script and the width
// of each character, unlike applying a compatibility normalization.
const kana=new Map();
for(const [small,full] of [
  ['ぁぃぅぇぉっゃゅょゎゕゖ','あいうえおつやゆよわかけ'],
  ['ァィゥェォッャュョヮヵヶ','アイウエオツヤユヨワカケ'],
  ['ㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ','クシストヌハヒフヘホムラリルレロ'],
  ['ｧｨｩｪｫｬｭｮｯ','ｱｲｳｴｵﾔﾕﾖﾂ'],
  ['\u{1b132}\u{1b150}\u{1b151}\u{1b152}\u{1b155}\u{1b164}\u{1b165}\u{1b166}\u{1b167}','こゐゑをコヰヱヲン'],
])Array.from(small,(letter,i)=>kana.set(letter,full[i]));

// MathML Core italic variants are consecutive apart from the symbols
// below and the existing letterlike symbol U+210E (Planck constant).
const italicSymbols=new Map([['h','ℎ'],['ı','𝚤'],['ȷ','𝚥'],['ϴ','𝛳'],['∇','𝛻']]);
Array.from('∂ϵϑϰϕϱϖ',(letter,i)=>italicSymbols.set(letter,String.fromCodePoint(0x1d715+i)));
function italic(text){
  if(text.length!==1)return text;
  if(italicSymbols.has(text))return italicSymbols.get(text);
  const c=text.charCodeAt(0);
  if(c>=65&&c<=90)return String.fromCodePoint(c-65+0x1d434);
  if(c>=97&&c<=122)return String.fromCodePoint(c-97+0x1d44e);
  if(c>=0x391&&c<=0x3a9&&c!==0x3a2)return String.fromCodePoint(c-0x391+0x1d6e2);
  if(c>=0x3b1&&c<=0x3c9)return String.fromCodePoint(c-0x3b1+0x1d6fc);
  return text;
}

const currency='¢£¬¯¦¥₩';
function fullWidth(text,preserve){
  const c=text.charCodeAt(0);
  if(c===32)return preserve?'　':' ';
  if(c>=33&&c<=126)return String.fromCharCode(c+0xfee0);
  if(c>=0xff61&&c<=0xff9f)return text.normalize('NFKC');
  if(c===0xffa0)return 'ㅤ';
  if(c>=0xffa1&&c<=0xffbe)return String.fromCharCode(c-0xffa1+0x3131);
  if(c>=0xffc2&&c<=0xffdc&&(c-0xffc2)%8<6)
    return String.fromCharCode(c-0xffc2+0x314f-2*Math.floor((c-0xffc2)/8));
  const i=currency.indexOf(text);
  return i<0?text:String.fromCharCode(0xffe0+i);
}

const titleDigraphs=new Map([['Ǆ','ǅ'],['Ǉ','ǈ'],['Ǌ','ǋ'],['Ǳ','ǲ']]);
let words;
function convertCase(value,upper,lang){
  if(lang)try{return upper?value.toLocaleUpperCase(lang):value.toLocaleLowerCase(lang);}
  catch(error){if(!(error instanceof RangeError))throw error;}
  return upper?value.toUpperCase():value.toLowerCase();
}
function capitalize(text,lang,previous){
  words??=new Intl.Segmenter(undefined,{granularity:'word'});
  const prefix=previous??'';
  let result='';
  for(const {segment,index,isWordLike} of words.segment(prefix+text)){
    if(!isWordLike||index<prefix.length||!/^[\p{L}]/u.test(segment)||/^[\u10d0-\u10ff]/.test(segment)){
      result+=segment;
      continue;
    }
    const first=/^nl(?:-|$)/i.test(lang)&&/^ij/i.test(segment)?segment.slice(0,2):String.fromCodePoint(segment.codePointAt(0));
    const upper=convertCase(first,true,lang);
    const title=titleDigraphs.get(upper)??(first.length===1&&upper.length>1?upper[0]+upper.slice(1).toLowerCase():upper);
    result+=title+segment.slice(first.length);
  }
  return result.slice(prefix.length);
}

// A text node beginning in the middle of an inline word does not begin
// a new word for capitalize. Look through inline ancestors only.
function precedingCharacter(node){
  for(let n=node;n;n=n.parentNode){
    for(let sibling=n.previousSibling;sibling;sibling=sibling.previousSibling){
      if(sibling.nodeType===8)continue;
      if(sibling.localName==='br')return '';
      const text=sibling.textContent;
      if(text)return text.slice(-1);
    }
    if(n.parentElement&&/^(?:address|article|aside|blockquote|body|div|footer|h[1-6]|header|li|main|ol|p|pre|section|td|th|ul)$/.test(n.parentElement.localName))break;
  }
  return '';
}

// Return rendered text, leaving CharacterData unchanged. Only build a
// UTF-16 boundary map when a conversion changes the number of code units.
export function transformText(text,mode,node,preserve=false,record=null){
  if(!text||!mode||mode==='none')return text;
  const action=mode.split(' ',1)[0];
  const lang=casing.has(action)?(node?.parentElement??node)?.closest?.('[lang]')?.getAttribute('lang'):null;
  const previous=action==='capitalize'?precedingCharacter(node):'';
  function convert(input){
    if(action==='math-auto')return italic(input);
    let value=action==='capitalize'?capitalize(input,lang,previous):
      casing.has(action)?convertCase(input,action==='uppercase',lang):input;
    if(mode.includes('full-width'))value=value.replace(/[ -~¢£¬¯¦¥₩]|[\uff61-\uff9d][\uff9e\uff9f]?|[\uff9e-\uffdc]/gu,v=>fullWidth(v,preserve));
    if(mode.includes('full-size-kana'))value=value.replace(/[ぁ-ゖァ-ヶㇰ-ㇿｧ-ｯ\u{1b132}-\u{1b167}]/gu,v=>kana.get(v)??v);
    return value;
  }
  const result=convert(text);
  if(record&&result.length!==text.length){
    const offsets=[];
    // Keep adjacent halfwidth voiced sound marks in the same cluster.
    for(const match of text.matchAll(/[\uff61-\uff9d][\uff9e\uff9f]|./gsu)){
      const value=convert(match[0]);
      for(let i=0;i<value.length;i++)offsets.push(match.index+Math.min(i,match[0].length-1));
    }
    while(offsets.length<result.length)offsets.push(text.length-1);
    offsets.length=result.length;
    offsets.push(text.length);
    record.offsets=Object.freeze(offsets);
  }
  return result;
}
