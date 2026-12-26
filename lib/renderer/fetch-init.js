import {Readable} from 'node:stream';
import {isAbortSignal} from './abort-signal-state.js';
import {xhrByteString,xhrUSVString} from './xhr-request.js';
import {isHTTPToken,isForbiddenMethod,normalizeMethod} from '../network/http-values.js';

const choices={
  cache:['default','no-store','reload','no-cache','force-cache','only-if-cached'],
  credentials:['omit','same-origin','include'],
  duplex:['half'],
  mode:['cors','no-cors','same-origin'],
  priority:['auto','high','low'],
  redirect:['follow','error','manual'],
};
const members=['body','cache','credentials','duplex','headers','integrity','keepalive','method','mode',
  'priority','redirect','referrer','referrerPolicy','signal','window'];

// Read Web IDL dictionary members once, in order. In particular, missing
// members and explicit undefined do not reset an inherited referrer.
export function requestInit(input,error) {
  if(input==null)return null;
  if(typeof input!=='object'&&typeof input!=='function')throw error('Expected RequestInit');
  let result=null;
  for(const key of members){
    let value=input[key];
    if(value===undefined)continue;
    if(choices[key]){
      value=xhrUSVString(value,error);
      if(!choices[key].includes(value))throw error('Invalid request '+key);
    }else if(key==='method'){
      value=normalizeMethod(xhrByteString(value,error));
      if(!isHTTPToken(value)||isForbiddenMethod(value))throw error('Invalid or forbidden HTTP method');
    }else if(key==='keepalive')value=!!value;
    else if(key==='integrity'||key==='referrer')value=xhrUSVString(value,error);
    else if(key==='referrerPolicy')value=xhrByteString(value,error);
    else if(key==='signal'&&value!==null&&!isAbortSignal(value))throw error('Expected an AbortSignal');
    else if(key==='window'&&value!==null)throw error('Expected a null window');
    (result??=Object.create(null))[key]=value;
  }
  return result;
}

const locked=Object.getOwnPropertyDescriptor(ReadableStream.prototype,'locked').get;
export function isBodyStream(body,error){
  if(body===null||typeof body!=='object')return false;
  let busy;
  try{busy=locked.call(body);}catch{return false;}
  if(busy||Readable.isDisturbed(body))throw error('The body stream is locked or disturbed');
  return true;
}

export function responseInit(input,error,rangeError,headerAPI){
  if(input!=null&&typeof input!=='object'&&typeof input!=='function')throw error('Expected ResponseInit');
  const init=input?.headers,raw=input?.status;
  const status=raw===undefined?200:(+raw&65535);
  const text=input?.statusText;
  const statusText=text===undefined?'':xhrByteString(text,error);
  if(status<200||status>599)throw rangeError('Invalid response status');
  if(/[^\t\x20-\x7e\x80-\xff]/.test(statusText))throw error('Invalid response status text');
  return {status,statusText,headers:headerAPI.list(init,'response')};
}
