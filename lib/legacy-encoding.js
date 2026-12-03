// WHATWG Encoding algorithms. Tables are generated from the pinned official
// indexes by tools/generate-encoding-indexes.js; see encoding-indexes/LICENSE.
import {openSync,readSync} from 'node:fs';
const Decoder=globalThis.TextDecoder,utf8=new TextEncoder();
const tables=new Map();
const single=new Set('ibm866 iso-8859-2 iso-8859-3 iso-8859-4 iso-8859-5 iso-8859-6 iso-8859-7 iso-8859-8 iso-8859-10 iso-8859-13 iso-8859-14 iso-8859-15 iso-8859-16 koi8-r koi8-u macintosh windows-874 windows-1250 windows-1251 windows-1252 windows-1253 windows-1254 windows-1255 windows-1256 windows-1257 windows-1258 x-mac-cyrillic'.split(' '));
export function outputEncoding(label){
 if(label==null||label==='utf-8')return 'utf-8';
 const name=String(label).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g,'').toLowerCase();
 if(name==='x-user-defined')return name;
 if(['replacement','csiso2022kr','hz-gb-2312','iso-2022-cn','iso-2022-cn-ext','iso-2022-kr'].includes(name))return 'utf-8';
 try{const encoding=new Decoder(name).encoding;return encoding.startsWith('utf-16')?'utf-8':encoding;}catch{return null;}
}
let descriptor=null,layout=null,payload=0;
// One read-only descriptor before seccomp. No table bytes or maps are loaded
// until a non-ASCII legacy encoding actually needs them; no path is page-controlled.
export function prepareLegacyEncodings(){
 if(descriptor===null)descriptor=openSync(new URL('./encoding-indexes/indexes.bin',import.meta.url),'r');
}
function readBytes(length,offset){const bytes=new Uint8Array(length);let read=0;while(read<length){const n=readSync(descriptor,bytes,read,length-read,offset+read);if(!n)throw new Error('Truncated encoding index');read+=n;}return bytes;}
function table(name){
 let view=tables.get(name);if(view)return view;
 prepareLegacyEncodings();
 if(!layout){const length=new DataView(readBytes(4,0).buffer).getUint32(0,true);if(length>16384)throw new Error('Invalid encoding index header');layout=JSON.parse(new Decoder().decode(readBytes(length,4)));payload=4+length;}
 const item=Object.hasOwn(layout,name)?layout[name]:null;if(!item)throw new RangeError('Unknown encoding index');
 const bytes=readBytes(item[1],payload+item[0]);
 view=new DataView(bytes.buffer);tables.set(name,view);return view;
}
function pointer(name,code,range=false){
 const data=table(name);let lo=0,hi=data.byteLength/8;
 while(lo<hi){const mid=(lo+hi)>>>1;if(data.getUint32(mid*8,true)<=code)lo=mid+1;else hi=mid;}
 if(!lo)return null;const at=(lo-1)*8,key=data.getUint32(at,true);
 return key===code||range?data.getUint32(at+4,true)+(range?code-key:0):null;
}
const gbSpecial=new Map([[0xe78d,0xa6d9],[0xe78e,0xa6da],[0xe78f,0xa6db],[0xe790,0xa6dc],[0xe791,0xa6dd],[0xe792,0xa6de],[0xe793,0xa6df],[0xe794,0xa6ec],[0xe795,0xa6ed],[0xe796,0xa6f3],[0xe81e,0xfe59],[0xe826,0xfe61],[0xe82b,0xfe66],[0xe82c,0xfe67],[0xe832,0xfe6d],[0xe843,0xfe7e],[0xe854,0xfe90],[0xe864,0xfea0]]);
/** Encode with HTML's decimal-character-reference error handling. */
export function encodeLegacy(value,label='utf-8',urlErrors=false){
 const encoding=outputEncoding(label);if(!encoding)throw new RangeError('Unknown encoding');
 const text=String(value);if(encoding==='utf-8')return utf8.encode(text);
 // ASCII-compatible encodings need no index lookup or table I/O for ASCII.
 if(encoding!=='iso-2022-jp'&&/^[\x00-\x7f]*$/.test(text))return utf8.encode(text);
 let output=new Uint8Array(Math.max(64,text.length*2)),used=0,state='ascii';
 const emit=(...bytes)=>{if(used+bytes.length>output.length){const next=new Uint8Array(Math.max(output.length*2,used+bytes.length));next.set(output);output=next;}output.set(bytes,used);used+=bytes.length;};
 function switchState(next){if(state===next)return;emit(0x1b,next==='jis'?0x24:0x28,next==='roman'?0x4a:0x42);state=next;}
 function error(code){if(encoding==='iso-2022-jp'&&state==='jis')switchState('ascii');for(const c of (urlErrors?`%26%23${code}%3B`:`&#${code};`))emit(c.charCodeAt(0));}
 for(const character of text.toWellFormed()){
  let code=character.codePointAt(0);
  if(encoding==='iso-2022-jp'){
   if(code===0x0e||code===0x0f||code===0x1b){switchState('ascii');error(0xfffd);continue;}
   if(state==='roman'&&(code<128&&code!==0x5c&&code!==0x7e||code===0xa5||code===0x203e)){emit(code===0xa5?0x5c:code===0x203e?0x7e:code);continue;}
   if(code<128){switchState('ascii');emit(code);continue;}
   if(code===0xa5||code===0x203e){switchState('roman');emit(code===0xa5?0x5c:0x7e);continue;}
   if(code===0x2212)code=0xff0d;
   if(code>=0xff61&&code<=0xff9f)code=pointer('iso-2022-jp-katakana',code);
   const p=pointer('jis0208',code);if(p===null){error(code);continue;}
   switchState('jis');emit(Math.floor(p/94)+0x21,p%94+0x21);continue;
  }
  if(code<128){emit(code);continue;}
  if(encoding==='x-user-defined'){if(code>=0xf780&&code<=0xf7ff)emit(code-0xf780+128);else error(code);continue;}
  const singleName=encoding==='iso-8859-8-i'?'iso-8859-8':encoding;
  if(single.has(singleName)){const p=pointer(singleName,code);if(p===null)error(code);else emit(p+128);continue;}
  if(encoding==='shift_jis'||encoding==='euc-jp'){
   if(code===0xa5||code===0x203e){emit(code===0xa5?0x5c:0x7e);continue;}
   if(encoding==='shift_jis'&&code===0x80){emit(0x80);continue;}
   if(code>=0xff61&&code<=0xff9f){if(encoding==='euc-jp')emit(0x8e);emit(code-0xff61+0xa1);continue;}
   if(code===0x2212)code=0xff0d;
   const p=pointer(encoding==='shift_jis'?'shift_jis':'jis0208',code);if(p===null){error(code);continue;}
   if(encoding==='euc-jp')emit(Math.floor(p/94)+0xa1,p%94+0xa1);
   else {const lead=Math.floor(p/188),trail=p%188;emit(lead+(lead<31?0x81:0xc1),trail+(trail<63?0x40:0x41));}continue;
  }
  if(encoding==='euc-kr'){const p=pointer('euc-kr',code);if(p===null)error(code);else emit(Math.floor(p/190)+0x81,p%190+0x41);continue;}
  if(encoding==='big5'){const p=pointer('big5',code);if(p===null)error(code);else emit(Math.floor(p/157)+0x81,p%157+(p%157<63?0x40:0x62));continue;}
  if(encoding==='gbk'||encoding==='gb18030'){
   if(code===0xe5e5){error(code);continue;}
   if(encoding==='gbk'&&code===0x20ac){emit(0x80);continue;}
   if(gbSpecial.has(code)){const bytes=gbSpecial.get(code);emit(bytes>>>8,bytes&255);continue;}
   let p=pointer('gb18030',code);
   if(p!==null){const trail=p%190;emit(Math.floor(p/190)+0x81,trail+(trail<63?0x40:0x41));continue;}
   if(encoding==='gbk'){error(code);continue;}
   p=code===0xe7c7?7457:pointer('gb18030-ranges',code,true);
   const a=Math.floor(p/12600);p%=12600;const b=Math.floor(p/1260);p%=1260;
   emit(a+0x81,b+0x30,Math.floor(p/10)+0x81,p%10+0x30);continue;
  }
  throw new RangeError(`Unsupported encoding: ${encoding}`);
 }
 if(encoding==='iso-2022-jp')switchState('ascii');
 return output.subarray(0,used);
}
let hex;
export function formUrlEncode(pairs,encoding='utf-8'){
 if(encoding==='utf-8')return new URLSearchParams(pairs).toString();
 hex??=Array.from({length:256},(_,byte)=>'%'+byte.toString(16).toUpperCase().padStart(2,'0'));
 const escape=text=>{let result='';for(const byte of encodeLegacy(text,encoding))result+=byte===32?'+':byte>=65&&byte<=90||byte>=97&&byte<=122||byte>=48&&byte<=57||byte===42||byte===45||byte===46||byte===95?String.fromCharCode(byte):hex[byte];return result;};
 return pairs.map(([name,value])=>escape(name)+'='+escape(value)).join('&');
}

/** Native URL parsing, with HTML's document encoding override for query only. */
export function parseDocumentURL(value,base,encoding='UTF-8'){
 const raw=typeof value==='string'?value:`${value}`;
 const url=new URL(raw,base);
 if(encoding==='UTF-8'||encoding==='utf-8'||!['http:','https:','ftp:','file:'].includes(url.protocol))return url;
 const input=raw.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g,'').replace(/[\t\r\n]/g,'');
 const query=input.indexOf('?'),fragment=input.indexOf('#');
 if(query<0||fragment>=0&&fragment<query)return url;
 const source=input.slice(query+1,fragment<0?undefined:fragment);
 url.search='?'+encodeURLQuery(source,encoding);
 return url;
}
export function encodeURLQuery(source,encoding){
 const charset=outputEncoding(encoding)??'utf-8';
 let result='';
 for(const byte of encodeLegacy(source,charset,true)){
  result+=byte<=32||byte>126||byte===34||byte===35||byte===39||byte===60||byte===62
   ?'%'+byte.toString(16).toUpperCase().padStart(2,'0'):String.fromCharCode(byte);
 }
 return result;
}
