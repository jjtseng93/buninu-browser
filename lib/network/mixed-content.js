import {trustworthyHttpUrl} from './referrer-policy.js';

// Mixed Content §§4.1–4.4. The controller supplies the client URL separately
// from both the author-selected referrer and an opaque request origin.
export function restrictsMixedContent(clientURL){
  if(!clientURL)return false;
  let client=new URL(clientURL);
  if(client.protocol==='blob:'&&client.origin!=='null')client=new URL(client.origin);
  return client.protocol==='file:'||trustworthyHttpUrl(client);
}

// Call before cache lookup and on each redirect, including those which
// would otherwise send a CORS preflight. Top-level navigations are exempt.
export function checkMixedContent(target,clientURL,destination){
  if(target.protocol!=='http:'&&target.protocol!=='ws:')return;
  const socket=target.protocol==='ws:';
  const http=socket?new URL('http:'+target.href.slice(3)):target;
  if(trustworthyHttpUrl(http)||!restrictsMixedContent(clientURL))return;
  // URL parsing has already normalized IPv4 numbers and bracketed IPv6.
  if(!socket&&(destination==='image'||destination==='audio'||destination==='video')&&
      !/^(?:\[|\d+\.\d+\.\d+\.\d+$)/.test(target.hostname)){
    target.protocol='https:';
    return;
  }
  throw new TypeError('Blocked mixed content');
}
