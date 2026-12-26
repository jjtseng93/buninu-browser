// Only header-delivered policies trigger nonce hiding. A meta element does
// not change the serialization of existing nonce attributes.
export function hasHeaderPolicy(headers) {
  return (headers ?? []).some(([name]) => /^content-security-policy(?:-report-only)?$/i.test(name));
}

export function responseContentPolicies(headers, reportOnly=false) {
  const field=reportOnly?'content-security-policy-report-only':'content-security-policy';
  return (headers ?? []).filter(([name]) => name.toLowerCase() === field)
    .flatMap(([, value]) => value.split(',').map(policy => policy.trim()));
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

// Absence is null. An empty allow list represents the fully sandboxed case.
// Each enforced policy can add restrictions. Its first sandbox directive
// wins, and an iframe's own attribute cannot relax inherited restrictions.
export function combineSandbox(first, second) {
  if (first == null) return second == null ? null : Array.from(second);
  if (second == null) return Array.from(first);
  const allowed = new Set(second);
  return Array.from(first).filter(token => allowed.has(token));
}
export function responseSandbox(headers) {
  let allowed = null;
  for (const [name, value] of headers ?? []) {
    if (name.toLowerCase() !== "content-security-policy") continue;
    for (const policy of value.split(",")) {
      for (const field of policy.split(";")) {
        const [directive, ...values] = field.trim().toLowerCase().split(/[\t\n\f\r ]+/);
        if (directive !== "sandbox") continue;
        allowed = combineSandbox(allowed, values.filter(token => token.startsWith("allow-")));
        break;
      }
    }
  }
  return allowed;
}
export const sandboxedOrigin = flags => flags != null && !flags.includes("allow-same-origin");
