// CSP §6.7.2. A redirect keeps the scheme, host and port requirements
// but drops the path restriction from a host source.
const schemeMatches = (scheme, protocol) => scheme === protocol || scheme === 'http:' && protocol === 'https:' ||
  scheme==='ws:'&&['wss:','http:','https:'].includes(protocol)||scheme==='wss:'&&protocol==='https:';
export function matches(expression, target, base, redirected=false) {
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
  if (redirected||!host[4]) return true;
  const path = host[4].split('/'), actual = target.pathname.split('/');
  if (host[4].endsWith('/')) path.pop();
  else if (path.length !== actual.length) return false;
  try {
    return path.length <= actual.length && path.every((part, i) => decodeURIComponent(part) === decodeURIComponent(actual[i]));
  } catch { return false; }
}

export function redirectCheck(rules,documentURL,notify,redirected=true) {
  if(!Array.isArray(rules)||!rules.length)return null;
  const base=new URL(documentURL);
  return target=>{
    let allowed=true;
    for(let index=0;index<rules.length;index++){
      const rule=rules[index];
      if(!Array.isArray(rule?.values)||rule.values.some(value=>
          typeof value==='string'&&matches(value,target,base,redirected)))continue;
      // Only the rule index crosses back. Redirect destinations, including
      // cross-origin query parameters, remain private to the controller.
      notify(index);
      if(rule.enforce)allowed=false;
    }
    return allowed;
  };
}
