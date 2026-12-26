import {referrerPolicy} from '../network/referrer-policy.js';

// Start only explicitly listed immediate navigations. Never turn unknown rule
// conditions or hover/interaction hints into unconditional network requests.
export function listSpeculations(text,base,documentURL){
  if(!text||text.length>1024*1024)return [];
  let rules;
  try{rules=JSON.parse(text)}catch{return []}
  if(!rules||typeof rules!=='object'||Array.isArray(rules))return [];
  const origin=new URL(documentURL).origin;
  const result=[];
  for(const action of ['prerender','prefetch']){
    if(!Array.isArray(rules[action]))continue;
    for(const rule of rules[action]){
      if(!rule||!Array.isArray(rule.urls)||'where' in rule||
          'source' in rule&&rule.source!=='list'||
          'expects_no_vary_search' in rule&&(typeof rule.expects_no_vary_search!=='string'||rule.expects_no_vary_search.length>16384)||
          'target_hint' in rule&&(action!=='prerender'||!['_self','_blank'].includes(rule.target_hint))||
          'relative_to' in rule&&!['document','ruleset'].includes(rule.relative_to)||
          'eagerness' in rule&&!['immediate','eager'].includes(rule.eagerness)||
          'requires' in rule&&(!Array.isArray(rule.requires)||rule.requires.some(v=>v!=='anonymous-client-ip-when-cross-origin'))||
          'referrer_policy' in rule&&(typeof rule.referrer_policy!=='string'||!referrerPolicy(rule.referrer_policy)))continue;
      if(Object.keys(rule).some(k=>!['source','urls','target_hint','relative_to','eagerness','requires',
          'referrer_policy','expects_no_vary_search','tag'].includes(k)))continue;
      for(const value of rule.urls){
        if(typeof value!=='string'||value.length>8192||!URL.canParse(value,base))continue;
        const url=new URL(value,base);
        if(!['http:','https:'].includes(url.protocol)||url.origin!==origin||url.username||url.password)continue;
        result.push({action,url:url.href,referrerPolicy:rule.referrer_policy??'',
          ...('expects_no_vary_search' in rule?{hint:rule.expects_no_vary_search}:{}),
          ...(rule.target_hint==='_blank'?{blank:true}:{})});
        if(result.length>=16)return result;
      }
    }
  }
  return result;
}
