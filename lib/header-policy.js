// Only header-delivered policies trigger nonce hiding. A meta element does
// not change the serialization of existing nonce attributes.
export function hasHeaderPolicy(headers) {
  return (headers ?? []).some(([name]) => /^content-security-policy(?:-report-only)?$/i.test(name));
}

// Only enforced response headers contribute. Multiple conflicting values,
// quoted tokens and report-only directives cannot grant isolation.
export function policyToken(value) {
  const result=/^([a-z-]+)(?:\s*;\s*[a-z*][a-z0-9_.*-]*(?:=(?:"(?:[^"\\\r\n]|\\["\\])*"|[a-zA-Z0-9_.:-]+|\?[01]))?)*$/.exec(value?.trim()??'');
  return result?.[1]??'';
}

export function embedderPolicy(value) {
  const mode=policyToken(value);
  return mode==="require-corp"||mode==="credentialless"?mode:"";
}
