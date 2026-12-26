import {elementNonce} from '../happy-dom/element-nonce.js';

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
function sources(policy) {
  const directives = directivesFor(policy);
  return directives.get('script-src-elem') ?? directives.get('script-src') ?? directives.get('default-src');
}

const schemeMatches = (scheme, protocol) => scheme === protocol || scheme === 'http:' && protocol === 'https:' ||
  scheme==='ws:'&&['wss:','http:','https:'].includes(protocol)||scheme==='wss:'&&protocol==='https:';
function matches(expression, target, base) {
  const value = expression.toLowerCase();
  if (value === "'self'") return base.origin !== 'null' && (base.origin === target.origin ||
    base.protocol === 'http:' && target.protocol === 'https:' && base.hostname === target.hostname && base.port === target.port);
  if (value === '*') return ['https:', 'http:'].includes(target.protocol) || target.protocol === base.protocol;
  if (/^[a-z][a-z0-9+.-]*:$/.test(value)) return schemeMatches(value, target.protocol);
  const host = /^(?:([a-z][a-z0-9+.-]*:)\/\/)?(\*|(?:\*\.)?[a-z0-9.-]+)(?::(\*|[0-9]+))?(\/[^?#]*)?(?:[?#].*)?$/i.exec(expression);
  if (!host || !schemeMatches(host[1]?.toLowerCase() ?? base.protocol, target.protocol)) return false;
  const hostname = host[2].toLowerCase();
  if (hostname.startsWith('*.') ? !target.hostname.endsWith(hostname.slice(1))
      : hostname !== '*' && target.hostname !== hostname) return false;
  if (host[3] === undefined ? target.port !== '' :
    host[3] !== '*' && host[3] !== (target.port || (target.protocol === 'https:' ? '443' : '80'))) return false;
  if (!host[4]) return true;
  const path = host[4].split('/'), actual = target.pathname.split('/');
  if (host[4].endsWith('/')) path.pop();
  else if (path.length !== actual.length) return false;
  try {
    return path.length <= actual.length && path.every((part, i) => decodeURIComponent(part) === decodeURIComponent(actual[i]));
  } catch { return false; }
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
      if (nonce && values.includes(`'nonce-${nonce}'`)) continue;
      if (values.some(x => x.toLowerCase() === "'strict-dynamic'") ? !parserInserted
          : values.some(value => matches(value, target, base))) continue;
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
  let connections=false,hasTrustedSinks=false;
  function add(policy,disposition,meta=null){
    if(!policy)return;
    const directives=directivesFor(policy);
    const sources=directives.get('connect-src')??directives.get('default-src');
    if(sources)connections=true;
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
  for(const value of hooks.contentPolicies??[])add(value,'enforce');
  for(const value of hooks.reportPolicies??[])add(value,'report');
  for(const node of document.head?.getElementsByTagName('meta')??[])addMeta(node,true);
  function active(rule){
    if(!rule.meta)return true;
    const script=parserScript();
    return !script||!(rule.meta.compareDocumentPosition(script)&2);
  }
  function violation(rule,directive,blockedURI,sample=''){
    report({originalPolicy:rule.policy,disposition:rule.disposition,effectiveDirective:directive,
      violatedDirective:directive,blockedURI,sample});
    return rule.disposition==='enforce';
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
  function allowConnect(url){
    if(!connections)return true;
    // The WebSocket handshake uses a Fetch request with an HTTP(S) URL.
    let target=url;
    if(url.protocol==='ws:'||url.protocol==='wss:'){
      target=new URL(url.href);
      target.protocol=url.protocol==='ws:'?'http:':'https:';
    }
    const base=new URL(document.URL);
    let blocked=false;
    for(const rule of policies){
      if(!rule.sources||!active(rule)||rule.sources.some(item=>matches(item,target,base)))continue;
      const shown=new URL(url.href);
      shown.username=shown.password=shown.hash='';
      blocked=violation(rule,'connect-src',/^(?:https?|wss?):$/.test(shown.protocol)?
        shown.href:shown.protocol.slice(0,-1))||blocked;
    }
    return !blocked;
  }
  return {policies,active,addMeta,violation,allowConnect,allowEval,get hasTrustedSinks(){return hasTrustedSinks}};
}
