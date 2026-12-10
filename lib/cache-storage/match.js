export function cacheMatches(entry, request, options = {}) {
  if (!request) return true;
  if (!options.ignoreMethod && request.method !== 'GET') return false;
  const stored = new URL(entry.request.url), queried = new URL(request.url);
  stored.hash = queried.hash = '';
  if (options.ignoreSearch) stored.search = queried.search = '';
  if (stored.href !== queried.href) return false;
  if (options.ignoreVary) return true;
  const vary = new Headers(entry.response.headers).get('vary');
  if (!vary) return true;
  const incoming = new Headers(request.headers), original = new Headers(entry.request.headers);
  return vary.split(',').every(value => {
    const name = value.trim();
    return name !== '*' && (!name || incoming.get(name) === original.get(name));
  });
}
