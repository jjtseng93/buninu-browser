// HTML enumerated attributes use ASCII case-insensitive matching, without
// stripping whitespace or changing the underlying content attribute.
export function fetchPriority(value) {
  if (value && /^high$/i.test(value)) return 'high';
  if (value && /^low$/i.test(value)) return 'low';
  return 'auto';
}
