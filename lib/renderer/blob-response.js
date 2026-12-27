import {xhrBlobType} from './xhr-response.js';
import {MIMEType} from 'node:util';

const {slice,arrayBuffer}=Blob.prototype;
const size=Object.getOwnPropertyDescriptor(Blob.prototype,'size').get;
const mime=Object.getOwnPropertyDescriptor(Blob.prototype,'type').get;

// Fetch §4.3, blob scheme. Use native slots even if script has replaced
// properties on the Blob. Select bytes before allocating the response.
export async function blobResponse(blob,request){
  if(request.method!=='GET')throw new TypeError('Blob URLs require GET');
  const length=size.call(blob);
  let type=xhrBlobType(blob) ?? mime.call(blob);
  if(type)try{new MIMEType(type)}catch{type=''}
  const headers=[['content-type',type]];
  const range=request.headers?.find(([name])=>name.toLowerCase()==='range');
  if(range){
    const parts=/^bytes[\t ]*=[\t ]*(\d*)[\t ]*-[\t ]*(\d*)$/i.exec(range[1]);
    if(!parts||!(parts[1]||parts[2]))throw new TypeError('Invalid byte range');
    const start=parts[1]?Number(parts[1]):Math.max(0,length-Number(parts[2]));
    const end=parts[1]&&parts[2]?Math.min(Number(parts[2]),length-1):length-1;
    if(start>end||start>=length)throw new TypeError('Unsatisfiable range');
    headers.push(['content-range',`bytes ${start}-${end}/${length}`]);
    blob=slice.call(blob,start,end+1,type);
  }
  headers.push(['content-length',String(size.call(blob))]);
  return {type:'basic',url:request.url,status:range?206:200,statusText:range?'Partial Content':'OK',
    headers,body:new Uint8Array(await arrayBuffer.call(blob))};
}
