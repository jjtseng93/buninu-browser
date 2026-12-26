export const CLASSIC_SCRIPT_TYPES = new Set([
  "", "text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript",
  "application/x-javascript", "text/jscript", "text/livescript",
  "application/x-ecmascript", "text/x-ecmascript", "text/x-javascript",
  "text/javascript1.0", "text/javascript1.1", "text/javascript1.2",
  "text/javascript1.3", "text/javascript1.4", "text/javascript1.5",
]);

// Fetch checks the first X-Content-Type-Options value. The MIME blocks
// for classic scripts apply even without a nosniff directive.
export function blockedResourceType(kind,response){
  const script=kind==='script';
  if(!script&&kind!=='stylesheet')return false;
  const mime=(response.contentType??'').split(';',1)[0].trim().toLowerCase();
  if(script&&(/^(?:audio|image|video)\//.test(mime)||mime==='text/csv'))return true;
  const header=(response.rawHeaders??response.headers)?.find(([name])=>name.toLowerCase()==='x-content-type-options');
  if(header?.[1].split(',',1)[0].replace(/^[\t ]+|[\t ]+$/g,'').toLowerCase()!=='nosniff')return false;
  return script?(!mime||!CLASSIC_SCRIPT_TYPES.has(mime)):mime!=='text/css';
}
