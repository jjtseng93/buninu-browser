import {documentEncoding} from '../document-encoding.js';
import {parseDocumentURL} from '../legacy-encoding.js';
import {parserBaseURL} from '../happy-dom/document-base.js';
import {observeRefreshMeta} from '../happy-dom/meta-referrer.js';

const space=c=>c===' '||c==='\t'||c==='\r'||c==='\n'||c==='\f';

// HTML §4.2.5.4. The same parser handles HTTP Refresh and the meta pragma.
// Fractional parts are consumed but the delay is in whole seconds.
export function parseRefresh(input,documentURL,baseURL=documentURL,encoding='UTF-8') {
  if (!input) return null;
  let i=0;
  while (space(input[i])) i++;
  const start=i;
  while (input[i]>='0' && input[i]<='9') i++;
  if (i===start && input[i]!=='.') return null;
  const seconds=Number(input.slice(start,i));
  while (input[i]==='.' || (input[i]>='0' && input[i]<='9')) i++;
  if (i<input.length && input[i]!==';' && input[i]!==',' && !space(input[i])) return null;
  while (space(input[i])) i++;
  if (input[i]===';' || input[i]===',') i++;
  while (space(input[i])) i++;
  if (i===input.length) return {seconds,url:documentURL};
  let target=input.slice(i).replace(/^url[\t\r\n\f ]*=[\t\r\n\f ]*/i,'');
  const quote=target[0];
  if (quote==="'" || quote==='"') target=target.slice(1).split(quote,1)[0];
  let url;
  try { url=parseDocumentURL(target,baseURL,encoding); } catch { return null; }
  return url.protocol==='javascript:' ? null : {seconds,url:url.href};
}

export function declarativeRefresh(document,header,{navigate,metaAllowed,schedule,cancel}) {
  let chosen=null, timer=null, loaded=false, disposed=false;
  function arm() {
    if (!loaded || !chosen || timer!==null || disposed) return;
    const {seconds,url,meta}=chosen;
    // Large values must not overflow the host's 32-bit timeout into
    // immediate navigation.
    function wait(ms) {
      const delay=Math.min(2147483647,ms);
      timer=schedule(()=>{
        if (disposed) return;
        if (delay<ms) wait(ms-delay);
        else if (!meta || metaAllowed()) navigate(url);
      },delay);
    }
    wait(1000*seconds);
  }
  function accept(input,base,meta) {
    if (chosen || disposed) return;
    const parsed=parseRefresh(input,document.URL,base,documentEncoding(document));
    if (!parsed) return;
    chosen={...parsed,meta};
    arm();
  }
  if (header) accept(header,document.URL,false);
  const disconnect=observeRefreshMeta(document,(element,parser)=>{
    if (!chosen) accept(element.content,parser ? parserBaseURL(element) : element.baseURI,true);
  });
  return {
    loaded() {loaded=true;arm();},
    dispose() {
      disposed=true;
      disconnect();
      if (timer!==null) cancel(timer);
    },
  };
}
