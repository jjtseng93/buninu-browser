/** Secure Contexts: a trustworthy document and no insecure ancestor. */
export function secureContextForDocument(url, parent = null) {
  const seen = new Set();
  while (true) {
    let parsed;
    try { parsed = new URL(url); } catch { return false; }
    // These documents inherit the embedding context's trust. A data:
    // document still has a unique opaque origin for storage and messaging.
    const inherited = parsed.protocol === 'data:' ||
      parsed.protocol === 'about:' && ['blank', 'srcdoc'].includes(parsed.pathname);
    if (inherited ? !parent : !trustworthyURL(parsed)) return false;
    if (!parent) return true;
    if (seen.has(parent)) return false;
    seen.add(parent);
    url = parent.url?.() ?? parent.origin?.();
    parent = parent.parent?.() ?? null;
  }
}

function trustworthyURL(url) {
  if (url.protocol === 'blob:') {
    if (url.origin === 'null') return false;
    return trustworthyURL(new URL(url.origin));
  }
  if (['https:', 'wss:', 'file:'].includes(url.protocol)) return true;
  if (!['http:', 'ws:'].includes(url.protocol)) return false;
  // URL canonicalization covers alternate IPv4 spellings and compressed IPv6.
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]'
    || /^127(?:\.\d{1,3}){3}$/.test(host);
}
