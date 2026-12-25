// Only an explicit attachment disposition turns a document response into a
// download. Keep header parsing independent of the platform download path.
export function isAttachment(value) {
  return /^\s*attachment\s*(?:;|$)/i.test(value ?? "");
}
