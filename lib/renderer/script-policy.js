import {upgradeInsecureURL} from '../network/mixed-content.js';
import {matches} from '../network/csp-source.js';
import {elementNonce} from '../happy-dom/element-nonce.js';
import {scriptSourceLines} from '../happy-dom/script-start-tags.js';
import {allowsExternalScript, allowsInlineScript} from './script-source-list.js';

// CSP Level 3 §6.1.11, §6.7.2. Module scripts, including dependencies and
// source imports, have a script destination regardless of their MIME type.
function directivesFor(policy) {
  const directives = new Map();
  for (const field of policy.split(';')) {
    const [name, ...values] = field.trim().split(/[\t\n\f\r ]+/);
    if (!directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), values);
  }
  return directives;
}
// A resource hint has no particular fetch destination. CSP3 checks
// each policy independently against the union of its fetch source lists.
const hintDirectives = ['default-src','child-src','connect-src','font-src','frame-src','img-src',
  'manifest-src','media-src','object-src','script-src','script-src-elem','style-src','style-src-elem','worker-src'];
function hintSources(directives) {
  if (!directives.has('default-src')) return;
  return hintDirectives.flatMap(name=>directives.get(name)??[]);
}
function sources(policy) {
  const directives = directivesFor(policy);
  return directives.get('script-src-elem') ?? directives.get('script-src') ?? directives.get('default-src');
}

export function initialUpgradePolicy(document,headers) {
  const upgrades=policy=>typeof policy==='string'&&/(?:^|;)\s*upgrade-insecure-requests(?:\s|;|$)/i.test(policy);
  if(headers?.some(upgrades))return true;
  for(const meta of document.head?.getElementsByTagName('meta')??[]){
    if(meta.getAttribute('http-equiv')?.toLowerCase()==='content-security-policy'&&upgrades(meta.getAttribute('content')))return true;
  }
  return false;
}

export function moduleScriptPolicy(document, url, headers) {
  const rules = [];
  for (const policy of headers ?? []) {
    const values = sources(policy);
    if (values) rules.push({policy, values});
  }
  for (const meta of document.head?.getElementsByTagName('meta') ?? []) {
    if (meta.getAttribute('http-equiv')?.toLowerCase() !== 'content-security-policy') continue;
    const policy = meta.getAttribute('content') ?? '', values = sources(policy);
    if (values) rules.push({policy, values, meta});
  }
  if (!rules.length) return null;
  const base = new URL(url);
  return (href, element, parserInserted = false, nonce = element && elementNonce(element)) => {
    const target = new URL(href);
    const violations = [];
    for (const {policy, values, meta} of rules) {
      if (meta && parserInserted && element && (meta.compareDocumentPosition(element) & 2)) continue;
      if (allowsExternalScript(values, target, base, element, parserInserted, nonce)) continue;
      target.username = target.password = target.hash = '';
      violations.push({originalPolicy:policy, effectiveDirective:'script-src-elem', violatedDirective:'script-src-elem',
        blockedURI:['http:', 'https:'].includes(target.protocol) ? target.href : target.protocol.slice(0,-1)});
    }
    return violations.length ? violations : null;
  };
}

// A meta policy applies from its place in the parser stream onwards. Keep
// delivered policies even if script removes the meta element afterwards.
export function documentPolicies(document,hooks,parserScript,report){
  const policies=[],seen=new WeakSet();
  let connections=false,images=false,hasTrustedSinks=false,upgrades=false;
  function add(policy,disposition,meta=null){
    if(!policy)return;
    const directives=directivesFor(policy);
    const sources=directives.get('connect-src')??directives.get('default-src');
    if(sources)connections=true;
    if(directives.has('img-src')||directives.has('default-src'))images=true;
    if(disposition==='enforce'&&directives.has('upgrade-insecure-requests'))upgrades=true;
    const trustedSinks=directives.get('require-trusted-types-for')?.includes("'script'")??false;
    if(trustedSinks)hasTrustedSinks=true;
    policies.push({policy,disposition,meta,directives,sources,trustedSinks});
  }
  function addMeta(node,initial=false){
    if(!node||node.localName!=='meta'||node.namespaceURI!=='http://www.w3.org/1999/xhtml'||
      seen.has(node)||node.getAttribute('http-equiv')?.toLowerCase()!=='content-security-policy'||
      !node.hasAttribute('content')||!document.head?.contains(node))return;
    seen.add(node);
    add(node.getAttribute('content'),'enforce',initial?node:null);
  }
  function addHeaders({contentPolicies,reportPolicies}){
    for(const value of contentPolicies??[])add(value,'enforce');
    for(const value of reportPolicies??[])add(value,'report');
  }
  addHeaders(hooks);
  for(const node of document.head?.getElementsByTagName('meta')??[])addMeta(node,true);
  function active(rule, script){
    if(!rule.meta)return true;
    if(script===undefined)script=parserScript();
    return !script||!(rule.meta.compareDocumentPosition(script)&2);
  }
  function violation(rule,directive,blockedURI,sample='',target=null,sourceFile){
    const lineNumber=blockedURI==='inline'?scriptSourceLines.get(target)??0:0;
    const location=typeof sourceFile==='string'?{sourceFile}:sourceFile;
    report({originalPolicy:rule.policy,disposition:rule.disposition,effectiveDirective:directive,
      violatedDirective:directive,blockedURI,sample,lineNumber,columnNumber:lineNumber?1:0,...location},target);
    return rule.disposition==='enforce';
  }
  function scriptValues(rule,directive){
    return rule.directives.get(directive)??rule.directives.get('script-src')??rule.directives.get('default-src');
  }
  function allowInline(element,source,kind='element',parserInserted=false){
    if(!policies.length)return true;
    const directive=kind==='handler'?'script-src-attr':'script-src-elem';
    const digests=Object.create(null);
    const at=parserInserted?element:parserScript();
    let blocked=false;
    for(const rule of policies){
      const values=scriptValues(rule,directive);
      if(!values||!active(rule,at)||allowsInlineScript(values,source,element,kind,digests))continue;
      const sample=values.some(v=>v.toLowerCase()==="'report-sample'")?source.slice(0,40):'';
      blocked=violation(rule,directive,'inline',sample,element)||blocked;
    }
    return !blocked;
  }
  const allowNavigationScript=source=>allowInline(null,'javascript:'+source,'navigation');
  function allowClassic(element,url,parserInserted){
    if(!policies.length)return true;
    const at=parserInserted?element:parserScript();
    let blocked=false,base,target;
    for(const rule of policies){
      const values=scriptValues(rule,'script-src-elem');
      if(!values||!active(rule,at))continue;
      const self=hooks.frames?.self?.origin?.();
      base??=new URL(self&&self!=='null'?self:document.URL);
      target??=new URL(url);
      if(allowsExternalScript(values,target,base,element,parserInserted))continue;
      target.username=target.password=target.hash='';
      const shown=/^https?:$/.test(target.protocol)?target.href:target.protocol.slice(0,-1);
      blocked=violation(rule,'script-src-elem',shown,'',element)||blocked;
    }
    return !blocked;
  }
  function allowEval(source) {
    if(!policies.length)return true;
    let blocked=false;
    for(const rule of policies){
      const list=rule.directives.get('script-src')??rule.directives.get('default-src');
      if(!list||!active(rule)||list.some(x=>x.toLowerCase()==="'unsafe-eval'"))continue;
      if(list.some(x=>x.toLowerCase()==="'trusted-types-eval'") &&
          policies.some(policy=>policy.trustedSinks&&policy.disposition==='enforce'&&active(policy)))continue;
      const sample=list.some(x=>x.toLowerCase()==="'report-sample'")?source.slice(0,40):'';
      blocked=violation(rule,'script-src','eval',sample)||blocked;
    }
    return !blocked;
  }
  function upgradeInsecure(){
    return hooks.inheritedUpgrade===true||upgrades&&policies.some(rule=>rule.disposition==='enforce'&&
      rule.directives.has('upgrade-insecure-requests')&&active(rule));
  }
  function snapshot(){
    const contentPolicies=[],reportPolicies=[];
    for(const rule of policies){
      if(active(rule))(rule.disposition==='enforce'?contentPolicies:reportPolicies).push(rule.policy);
    }
    return {contentPolicies,reportPolicies,inheritedUpgrade:upgradeInsecure()};
  }
  // Only accept reports about a policy the creator actually supplied.
  function workerViolation(fields){
    if(typeof fields?.blockedURI!=='string')return;
    const rule=policies.find(r=>r.policy===fields.originalPolicy&&r.disposition===fields.disposition);
    if(rule)violation(rule,'worker-src',fields.blockedURI);
  }
  function objectPolicy(url){
    if(url)return fetchPolicy(url,'object');
    // With no URL only an empty (or 'none') source list blocks the
    // representation. There is no host/path to compare in this case.
    let blocked=false;
    for(const rule of policies){
      const values=rule.directives.get('object-src')??rule.directives.get('default-src');
      if(values&&values.every(v=>v.toLowerCase()==="'none'")&&active(rule))
        blocked=violation(rule,'object-src','')||blocked;
    }
    if(blocked)return false;
  }
  function fetchPolicy(url,kind,checked=false,parserElement,sourceFile) {
    if(upgradeInsecure())upgradeInsecureURL(url);
    const worker=kind==='worker'||kind==='sharedworker'||kind==='serviceworker';
    const script=kind.endsWith('Worklet')||kind==='script';
    const font=kind==='font',hint=kind==='prefetch',object=kind==='object',image=kind==='image';
    const resource=object||hint||worker||script||font||image;
    if(!resource&&kind!=='fetch'&&kind!=='beacon'&&kind!=='xmlhttprequest'&&kind!=='eventsource'&&kind!=='websocket')return;
    if(resource?!policies.length:!connections)return;
    const directive=object?'object-src':hint?'default-src':worker?'worker-src':script?'script-src-elem':font?'font-src':image?'img-src':'connect-src';
    const self=hooks.frames?.self?.origin?.();
    const base=new URL(self&&self!=='null'?self:document.URL),rules=[],redirects=[];
    // WebSocket handshakes use Fetch's HTTP(S) URL for source matching.
    let target=url;
    if(kind==='websocket'){
      target=new URL(url.href);
      target.protocol=url.protocol==='ws:'?'http:':'https:';
    }
    function blockedBy(rule) {
      const shown=new URL(url.href);
      shown.username=shown.password=shown.hash='';
      return violation(rule,directive,/^(?:https?|wss?):$/.test(shown.protocol)?
        shown.href:shown.protocol.slice(0,-1),'',null,sourceFile);
    }
    let blocked=false;
    for(const rule of policies){
      const values=object?rule.directives.get('object-src')??rule.directives.get('default-src'):
        hint?hintSources(rule.directives):worker?rule.directives.get('worker-src')??rule.directives.get('child-src')??
        rule.directives.get('script-src')??rule.directives.get('default-src'):
        script?rule.directives.get('script-src-elem')??rule.directives.get('script-src')??
        rule.directives.get('default-src'):
        font||image?rule.directives.get(directive)??rule.directives.get('default-src'):rule.sources;
      if(!values||!active(rule,parserElement))continue;
      if(script&&values.some(value=>value.toLowerCase()==="'strict-dynamic'"))continue;
      if(!checked&&!values.some(item=>matches(item,target,base))){
        blocked=blockedBy(rule)||blocked;
        continue;
      }
      if(kind!=='websocket'){
        rules.push(rule);
        redirects.push({values,enforce:rule.disposition==='enforce'});
      }
    }
    if(blocked)return false;
    if(redirects.length)return {redirects,onViolation(index){
      if(rules[index])blockedBy(rules[index]);
    }};
  }
  const allowConnect=url=>fetchPolicy(url,'websocket')!==false;
  const imagePolicy=(url,parserElement,sourceFile)=>fetchPolicy(url,'image',false,parserElement,sourceFile);
  return {policies,active,addMeta,addHeaders,snapshot,workerViolation,violation,allowConnect,fetchPolicy,objectPolicy,upgradeInsecure,allowEval,allowNavigationScript,allowInline,allowClassic,
    get imagePolicy(){return images?imagePolicy:null},get hasTrustedSinks(){return hasTrustedSinks}};
}

// The preload scanner may start image fetches before a Window exists. Check
// authorizations immediately, then deliver violations in the document realm.
export function initialImagePolicy(document,hooks) {
  const pending=[];
  let dispatch=fields=>pending.push(fields);
  const policy=documentPolicies(document,hooks,()=>null,fields=>dispatch(fields));
  if(!policy.imagePolicy)return null;
  return {
    check:policy.imagePolicy,
    connect(report){
      dispatch=report;
      for(const fields of pending)report(fields);
      pending.length=0;
    },
  };
}
