import {referrerPolicy} from '../network/referrer-policy.js';
import {renderedChildren,composedParentElement} from '../happy-dom/shadow-tree.js';
import {compileSelector,matchesCompiled} from '../happy-dom/selector-matcher.js';

const keys=new Set(['source','urls','where','target_hint','relative_to','eagerness','requires',
  'referrer_policy','expects_no_vary_search','tag']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const many=value=>Array.isArray(value)?value:[value];

// Parse once, before DOM changes. Do not turn unrecognized conditions or
// interaction-dependent document rules into unconditional network requests.
export function parseSpeculations(text){
  if(!text||text.length>1024*1024)return null;
  let rules;
  try{rules=JSON.parse(text)}catch{return null}
  if(!record(rules))return null;
  const entries=[];
  let dynamic=false;
  for(const action of ['prerender','prefetch']){
    if(!Array.isArray(rules[action]))continue;
    for(const rule of rules[action]){
      if(!record(rule)||Object.keys(rule).some(k=>!keys.has(k)))continue;
      const links=rule.source==='document'||!('source' in rule)&&'where' in rule;
      if(links ? 'urls' in rule||'relative_to' in rule||!['immediate','eager'].includes(rule.eagerness)
          : !Array.isArray(rule.urls)||'where' in rule||'source' in rule&&rule.source!=='list')continue;
      if('expects_no_vary_search' in rule&&(typeof rule.expects_no_vary_search!=='string'||rule.expects_no_vary_search.length>16384)||
          'target_hint' in rule&&(action!=='prerender'||!['_self','_blank'].includes(rule.target_hint))||
          'relative_to' in rule&&!['document','ruleset'].includes(rule.relative_to)||
          'eagerness' in rule&&!['immediate','eager'].includes(rule.eagerness)||
          'requires' in rule&&(!Array.isArray(rule.requires)||rule.requires.some(v=>v!=='anonymous-client-ip-when-cross-origin'))||
          'referrer_policy' in rule&&(typeof rule.referrer_policy!=='string'||!referrerPolicy(rule.referrer_policy)))continue;
      entries.push({action,rule,links});
      dynamic||=links;
      if(entries.length>=128)break;
    }
  }
  return entries.length?{entries,dynamic}:null;
}

// Compile a complete expression or reject it, including invalid subexpressions
// under "not". URLPattern instances stay entirely in the engine realm.
function predicate(where,base,root,depth=0){
  if(!record(where)||depth>32)throw TypeError();
  const names=Object.keys(where).filter(k=>k!=='relative_to');
  const name=names[0],arg=where[name];
  if(names.length!==1||'relative_to' in where&&
      (name!=='href_matches'||!['document','ruleset'].includes(where.relative_to)))throw TypeError();
  if(name==='and'||name==='or'){
    if(!Array.isArray(arg))throw TypeError();
    const terms=arg.map(value=>predicate(value,base,root,depth+1));
    return name==='and'?link=>terms.every(test=>test(link)):link=>terms.some(test=>test(link));
  }
  if(name==='not'){
    const test=predicate(arg,base,root,depth+1);
    return link=>!test(link);
  }
  if(name==='href_matches'){
    const list=many(arg).map(pattern=>{
      if(typeof pattern==='string')return new URLPattern(pattern,base);
      if(!record(pattern)||Object.values(pattern).some(value=>typeof value!=='string'))throw TypeError();
      return new URLPattern({baseURL:base,...pattern});
    });
    return link=>list.some(pattern=>pattern.test(link.url.href));
  }
  if(name==='selector_matches'){
    const list=many(arg).map(selector=>{
      const compiled=typeof selector==='string'&&compileSelector(root,selector);
      if(!compiled?.length)throw TypeError();
      return compiled;
    });
    return link=>list.some(compiled=>matchesCompiled(link.element,compiled,root));
  }
  throw TypeError();
}

function destination(value,base,origin){
  if(typeof value!=='string'||value.length>8192||!URL.canParse(value,base))return null;
  const url=new URL(value,base);
  return ['http:','https:'].includes(url.protocol)&&url.origin===origin&&!url.username&&!url.password?url:null;
}

// Visit the flattened tree, including closed shadow trees and assigned nodes.
// Check style lazily, only along the ancestor chains of matching links.
function* documentLinks(document,base,origin){
  const pending=[document.documentElement];
  let remaining=2048;
  while(pending.length){
    const element=pending.pop();
    if(element?.nodeType!==1)continue;
    if((element.localName==='a'||element.localName==='area')&&element.namespaceURI==='http://www.w3.org/1999/xhtml'){
      const url=destination(element.getAttribute('href'),base,origin);
      if(url){
        yield {url,element};
        if(!--remaining)return;
      }
    }
    const children=renderedChildren(element);
    for(let i=children.length-1;i>=0;i--)if(children[i].nodeType===1)pending.push(children[i]);
  }
}

function rendered(element,style){
  for(let node=element;node;node=composedParentElement(node)){
    const css=style(node,false);
    if(css?.display==='none'||css?.contentVisibility==='hidden'&&node!==element)return false;
    if(node!==element||css?.display!=='contents')continue;
    const pending=[node];
    let visible=false;
    while(pending.length&&!visible){
      for(const child of renderedChildren(pending.pop())){
        if(child.nodeType===1){
          const display=style(child,false)?.display;
          if(display==='contents')pending.push(child);
          else if(display!=='none')visible=true;
        }else if(child.nodeType===3&&child.data.trim())visible=true;
      }
    }
    if(!visible)return false;
  }
  return true;
}

export function selectSpeculations(sets,base,documentURL,document,style){
  const origin=new URL(documentURL).origin;
  const result=[],seen=new Set();
  let links;
  for(const set of sets)for(const entry of set.entries){
    const {action,rule}=entry;
    function add(url,element){
      if(!url||seen.has(url.href)||url.href.includes('#')&&url.href.split('#')[0]===documentURL.split('#')[0])return;
      seen.add(url.href);
      const policy=element?.getAttribute('rel')?.toLowerCase().split(/\s+/).includes('noreferrer')
        ?'no-referrer':referrerPolicy(element?.getAttribute('referrerpolicy'));
      const blank=rule.target_hint??element?.getAttribute('target')?.toLowerCase();
      result.push({action,url:url.href,referrerPolicy:rule.referrer_policy??policy,
        ...('expects_no_vary_search' in rule?{hint:rule.expects_no_vary_search}:{}),
        ...(action==='prerender'&&blank==='_blank'?{blank:true}:{})});
    }
    if(!entry.links){
      for(const value of rule.urls){
        add(destination(value,base,origin));
        if(result.length>=16)return result;
      }
      continue;
    }
    if(!document?.documentElement||!style)continue;
    if(entry.base!==base||entry.root!==document.documentElement){
      entry.base=base;
      entry.root=document.documentElement;
      try{entry.test='where' in rule?predicate(rule.where,base,entry.root):()=>true}
      catch{entry.test=null}
    }
    if(!entry.test)continue;
    links??=Array.from(documentLinks(document,base,origin));
    for(const link of links){
      if(!entry.test(link)||!(link.rendered??=rendered(link.element,style)))continue;
      add(link.url,link.element);
      if(result.length>=16)return result;
    }
  }
  return result;
}

export function listSpeculations(text,base,documentURL){
  const set=parseSpeculations(text);
  return set?selectSpeculations([set],base,documentURL):[];
}
