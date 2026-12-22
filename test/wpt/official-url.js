// Match WPT tools/manifest/item.py URLManifestItem. Flags belong to the
// last path component (excluding its stem and extension) or wpt_flags.
export function officialURL({file,meta}) {
  const path=new URL(file,'http://web-platform.test');
  const flags=path.pathname.split('/').at(-1).split('.').slice(1,-1);
  flags.push(...path.searchParams.getAll('wpt_flags'));
  const secure=meta?.https || flags.some(flag=>['https','serviceworker','serviceworker-module'].includes(flag));
  return (secure?'https://web-platform.test:18443':'http://web-platform.test:18000')+file;
}
