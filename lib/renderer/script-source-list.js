import {matches} from '../network/csp-source.js';
import {elementNonce} from '../happy-dom/element-nonce.js';
import {duplicateScriptAttributes} from '../happy-dom/script-start-tags.js';

const Hasher = Bun.CryptoHasher;
const nonceSource = /^'nonce-([a-z0-9+/_-]+={0,2})'$/i;
const hashSource = /^'(sha256|sha384|sha512)-([a-z0-9+/_-]+={0,2})'$/i;
const integrityToken = /^(sha256|sha384|sha512)-([a-zA-Z0-9+/_-]+={0,2})(?:\?[!-~]*)?$/;
const base64 = text => text.replaceAll('-', '+').replaceAll('_', '/').replace(/=+$/, '');
const contains = (values, token) => values.some(value => value.toLowerCase() === token);

// Nonces authorize an element, never an event handler. A malformed start tag
// can consume a later script, style or link token as part of an attribute.
function nonceMatches(values, element, nonce) {
  nonce = nonce?.trim();
  if (!nonce || !values.some(value => nonceSource.exec(value)?.[1] === nonce)) return false;
  if (element?.localName === 'script') {
    if (duplicateScriptAttributes.has(element)) return false;
    for (const attr of element.attributes) {
      if (/<(?:script|style|link)/i.test(attr.name) || /<(?:script|style|link)/i.test(attr.value)) return false;
    }
  }
  return true;
}

// With SRI every recognized integrity expression must be present in CSP.
// The network layer separately verifies the resource bytes against SRI.
function integrityMatches(values, element) {
  const metadata = element?.getAttribute('integrity');
  if (!metadata) return false;
  let found = false;
  for (const item of metadata.split(/[\t\n\f\r ]+/)) {
    const token = integrityToken.exec(item);
    if (!token) continue;
    const expected = base64(token[2]);
    if (!values.some(value => {
      const match = hashSource.exec(value);
      return match && match[1].toLowerCase() === token[1] && base64(match[2]) === expected;
    })) return false;
    found = true;
  }
  return found;
}

export function allowsExternalScript(values, target, base, element, parserInserted, nonce = element && elementNonce(element)) {
  if (nonceMatches(values, element, nonce) || integrityMatches(values, element)) return true;
  if (contains(values, "'strict-dynamic'")) return !parserInserted;
  return values.some(value => matches(value, target, base));
}

export function allowsInlineScript(values, source, element, kind, digests) {
  if (kind === 'element' && nonceMatches(values, element, elementNonce(element))) return true;
  const hashes = kind === 'element' || contains(values, "'unsafe-hashes'");
  let broad = contains(values, "'unsafe-inline'")
    || kind === 'element' && element.getAttribute('type')?.toLowerCase() === 'speculationrules'
      && contains(values, "'inline-speculation-rules'");
  for (const value of values) {
    if (nonceSource.test(value) || value.toLowerCase() === "'strict-dynamic'") broad = false;
    const hash = hashSource.exec(value);
    if (!hash) continue;
    broad = false;
    if (!hashes) continue;
    const algorithm = hash[1].toLowerCase();
    const digest = digests[algorithm] ??= base64(new Hasher(algorithm).update(source).digest('base64'));
    if (digest === base64(hash[2])) return true;
  }
  return broad;
}
