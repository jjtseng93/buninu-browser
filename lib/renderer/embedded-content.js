import {observeFrameDisconnect} from '../happy-dom/frame-lifecycle.js';
import {parseDocumentURL} from '../legacy-encoding.js';
import {documentEncoding} from '../document-encoding.js';
import {decodeRasterImage} from './raster-image.js';
import {isXMLMimeType} from './xhr-document.js';

const hostPerformance=globalThis.performance;

export const embeddedElement=element=>element?.tagName==='OBJECT'||element?.tagName==='EMBED';
export const frameElement=element=>element?.tagName==='IFRAME'||element?.tagName==='FRAME'||embeddedElement(element);

// HTML §4.8. An object can be an image, a navigable, or its fallback
// children. Never create an accessible about:blank for a pending resource.
export function createEmbeddedContent({page,CanvasKit,origin,style,fetchResource,open,close,changed,notify,queue}){
  const entries=new Map();
  function forget(element,hiding=true){
    const item=entries.get(element);
    if(!item)return;
    entries.delete(element);
    item.disconnect();
    close(element,hiding);
    item.image?.delete();
    page.resources.delete(element);
  }
  function enabled(element){
    for(let node=element;node;node=node.parentElement){
      if(node!==element){
        if(node.tagName==='AUDIO'||node.tagName==='VIDEO')return false;
        if(node.tagName==='OBJECT'&&entries.get(node)?.state!=='fallback')return false;
      }
      if(style(node)?.display==='none')return false;
    }
    return true;
  }
  function update(element){
    if(!enabled(element)){
      // Rendering can be temporarily suppressed during a synchronous
      // style flush. Recheck it in the queued representation task.
      const old=entries.get(element);
      if(old&&!old.hidden){
        old.hidden=true;
        queue(()=>{
          if(entries.get(element)!==old)return;
          old.hidden=false;
          if(!enabled(element)){forget(element);changed();}
        },0);
      }
      return;
    }
    const kind=element.localName, attr=kind==='object'?'data':'src';
    const value=element.getAttribute(attr),base=element.baseURI,type=element.getAttribute('type');
    const last=entries.get(element);
    if(last&&last.value===value&&last.base===base&&last.type===type)return;
    if(last&&!last.changing){
      last.changing=true;
      last.pending=new Promise(resolve=>queue(()=>{
        if(entries.get(element)===last&&element.isConnected){
          forget(element);
          update(element);
          changed();
        }
        resolve();
      },0));
      return;
    }
    if(last)return;
    const item={value,base,type,state:'fallback'};
    entries.set(element,item);
    item.disconnect=observeFrameDisconnect(element,()=>forget(element,false));
    if(!value){
      if(type)page.realm?.objectPolicy(null);
      return;
    }
    const current=()=>entries.get(element)===item&&element.ownerDocument===page.document&&element.isConnected&&
      value===element.getAttribute(attr)&&type===element.getAttribute('type');
    item.state='pending';
    page.resources.set(element,{embedded:'pending'});
    const pending=(async()=>{
      try {
        const url=parseDocumentURL(value,base,documentEncoding(element.ownerDocument));
        if(url.protocol==='javascript:'&&kind==='embed'){item.state='fallback';page.resources.delete(element);return;}
        if(!['http:','https:','data:','blob:'].includes(url.protocol)&&url.href!=='about:blank')
          throw new TypeError('Unsupported embedded URL');
        item.requestedURL=url.href;
        item.policy=page.realm?.objectPolicy(url);
        if(item.policy===false)throw new TypeError('Blocked object');
        let response;
        // Leave cross-origin bytes in their own renderer. A local response
        // can be handed to the frame loader without another transfer.
        if(url.protocol==='data:'||url.protocol==='blob:'||url.origin===origin()&&url.protocol!=='about:'){
          response=await fetchResource(url.href,kind,item.policy);
          if(!current())return;
          if(!response.frameRedirect){
            if(!response.ok||response.attachment||response.status===204||response.status===205)
              throw new TypeError('No embedded content');
            const mime=(response.contentType||type||'text/html').split(';',1)[0].trim().toLowerCase();
            if(mime.startsWith('image/')&&!isXMLMimeType(mime)){
              const decoded=await decodeRasterImage(CanvasKit,response.body);
              if(!current()){decoded.image.delete();return;}
              item.image=decoded.image;
              item.state='image';
              page.resources.set(element,{...decoded,embedded:'image',requestedURL:url.href,url:response.url??url.href,
                encodedBytes:response.body.byteLength,decodedAt:hostPerformance.now()});
              changed();
              await notify(element,'load',current);
              return;
            }
            if(!isXMLMimeType(mime)&&!mime.startsWith('text/')&&!/^(audio|video)\//.test(mime))
              throw new TypeError('Unsupported embedded type');
          }
        }
        if(!current())return;
        item.url=url.href;
        item.response=response;
        item.state='document';
        open(element);
        changed();
      } catch {
        if(current())await fallback(element,item,current);
      }
    })().finally(()=>{if(item.pending===pending)item.pending=null;});
    item.pending=pending;
  }
  function fallback(element,item,current){
    item.state='fallback';
    item.response=null;
    close(element);
    page.resources.delete(element);
    changed();
    return notify(element,element.localName==='embed'?'load':'error',current);
  }
  return {
    update,
    async image(element,bytes){
      const item=entries.get(element);
      if(item?.state!=='document')return;
      const current=()=>entries.get(element)===item&&element.isConnected;
      let decoded;
      try {decoded=await decodeRasterImage(CanvasKit,bytes);}
      catch {if(current())await fallback(element,item,current);return;}
      if(!current()){decoded.image.delete();return;}
      item.image=decoded.image;
      item.state='image';
      close(element);
      page.resources.set(element,{...decoded,embedded:'image',originClean:false,
        url:item.requestedURL,requestedURL:item.requestedURL,decodedAt:hostPerformance.now()});
      changed();
      await notify(element,'load',current);
    },
    failed(element){
      const item=entries.get(element);
      if(item?.state==='document')void fallback(element,item,()=>entries.get(element)===item&&element.isConnected);
    },
    get:element=>entries.get(element),
    pending:()=>Array.from(entries.values(),item=>item.pending).filter(Boolean),
    get size(){return entries.size},
    prune(){
      for(const element of entries.keys())
        if(!element.isConnected||element.ownerDocument!==page.document)forget(element);
    },
    clear(){for(const element of entries.keys())forget(element,false)},
  };
}
