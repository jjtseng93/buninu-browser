import {elementNonce} from '../happy-dom/element-nonce.js';

// CSP Level 3 §6.1.11, §6.7.2. Module scripts, including dependencies and
// source imports, have a script destination regardless of their MIME type.
function sources(policy) {
  const directives = new Map();
  for (const field of policy.split(';')) {
    const [name, ...values] = field.trim().split(/[\t\n\f\r ]+/);
    if (!directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), values);
  }
  return directives.get('script-src-elem') ?? directives.get('script-src') ?? directives.get('default-src');
}

const schemeMatches = (scheme, protocol) => scheme === protocol || scheme === 'http:' && protocol === 'https:';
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
  return (href, element, parserInserted = false) => {
    const target = new URL(href);
    const nonce = element && elementNonce(element);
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
