// Only header-delivered policies trigger nonce hiding. A meta element does
// not change the serialization of existing nonce attributes.
export function hasHeaderPolicy(headers) {
  return (headers ?? []).some(([name]) => /^content-security-policy(?:-report-only)?$/i.test(name));
}
