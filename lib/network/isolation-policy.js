import {trustworthyHttpUrl} from './referrer-policy.js';
import {siteOf} from './cookie-jar.js';

import {policyToken,embedderPolicy} from "../header-policy.js";

export function isolationPolicy(url,headers) {
  const target=new URL(url);
  if(!trustworthyHttpUrl(target))return null;
  const fields=new Headers(headers);
  const opener=policyToken(fields.get('cross-origin-opener-policy'));
  const embedder=embedderPolicy(fields.get('cross-origin-embedder-policy'));
  const permission=fields.get('permissions-policy')?.split(',').find(v=>/^\s*cross-origin-isolated\s*=/i.test(v));
  let allowed=true;
  if(permission){
    const list=permission.slice(permission.indexOf('=')+1).trim();
    allowed=list==='*'||list.startsWith('(')&&list.endsWith(')')&&
      list.slice(1,-1).trim().split(/\s+/).some(item=>item==='self'||item==='"'+target.origin+'"');
  }
  return {opener,embedder,allowed,originKeyed:fields.get('origin-agent-cluster')?.trim()==='?1',isolated:!!embedder&&opener==='same-origin'&&allowed};
}

export function allowsOpaqueResponse(origin,target,policy,headers,credentials,tainted) {
  if(!tainted && origin===target.origin)return true;
  const corp=headers.get('cross-origin-resource-policy');
  if(corp==='cross-origin')return true;
  if(corp==='same-origin')return false;
  if(corp==='same-site')return origin!=='null' && siteOf(origin)===siteOf(target);
  return !policy || policy==='credentialless'&&!credentials;
}
