import {encodeLegacy} from '../legacy-encoding.js';

const NativeBlob=globalThis.Blob;
const fileName=Object.getOwnPropertyDescriptor(globalThis.File.prototype,'name').get;
const blobType=Object.getOwnPropertyDescriptor(NativeBlob.prototype,'type').get;
const arrayBuffer=NativeBlob.prototype.arrayBuffer;
const randomUUID=globalThis.crypto.randomUUID.bind(globalThis.crypto);
const normalize=text=>text.replace(/\r\n|\r|\n/g,'\r\n');

// Only legacy-encoded form submissions need this path. UTF-8 submissions and
// fetch(FormData) continue using Bun's native multipart serializer.
export async function legacyMultipart(entries,encoding){
 const boundary='----buninu-'+randomUUID(),parts=[];
 // Escape header parameter bytes after encoding, as required by HTML multipart
 // serialization. File contents are Blob parts and are never transcoded.
 const parameter=text=>{
  const bytes=encodeLegacy(text,encoding),escaped=[];
  let start=0;
  for(let i=0;i<bytes.length;i++)if(bytes[i]===10||bytes[i]===13||bytes[i]===34){
   escaped.push(bytes.subarray(start,i),'%'+bytes[i].toString(16).toUpperCase().padStart(2,'0'));start=i+1;
  }
  escaped.push(bytes.subarray(start));return escaped;
 };
 for(const [name,value] of entries){
  parts.push('--'+boundary+'\r\nContent-Disposition: form-data; name="',...parameter(normalize(name)),'"');
  if(typeof value==='string')parts.push('\r\n\r\n',encodeLegacy(normalize(value),encoding),'\r\n');
  else parts.push('; filename="',...parameter(fileName.call(value)),'"\r\nContent-Type: '+(blobType.call(value)||'application/octet-stream')+'\r\n\r\n',value,'\r\n');
 }
 parts.push('--'+boundary+'--\r\n');
 return {method:'POST',body:new Uint8Array(await arrayBuffer.call(new NativeBlob(parts))),contentType:'multipart/form-data; boundary='+boundary};
}
