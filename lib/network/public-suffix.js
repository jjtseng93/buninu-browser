import rules from '../../vendor/publicsuffix/rules.txt' with {type:'text'};

let suffixes;
const cache=new Map();

// Work on URL-parser canonical hosts, including A-labels. The most specific
// rule wins except for explicit exceptions. Unknown TLDs use the "*" rule.
export function registrableDomain(host) {
  if(!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':'))return null;
  if(cache.has(host))return cache.get(host);
  suffixes??=new Set(rules.slice(rules.lastIndexOf('//')).trim().split('\n').slice(1));
  const dot=host.endsWith('.')?'.':'';
  const labels=(dot?host.slice(0,-1):host).split('.');
  let suffix=labels.length-1,tail='';
  for(let i=labels.length-1;i>=0;i--){
    tail=labels[i]+(tail?'.'+tail:'');
    if(suffixes.has('!'+tail)){suffix=i+1;break}
    if(suffixes.has(tail))suffix=i;
    if(i>0&&suffixes.has('*.'+tail))suffix=i-1;
  }
  const result=suffix>0?labels.slice(suffix-1).join('.')+dot:null;
  if(cache.size>=1024)cache.clear();
  cache.set(host,result);
  return result;
}
