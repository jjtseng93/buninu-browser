import {parseDocumentURL} from '../legacy-encoding.js';
import {documentEncoding} from '../document-encoding.js';
import {imageOwner} from './animated-image.js';

// A media resource and a video's poster have independent requests. HTML
// resumes both on intersection or when the element stops being lazy.
export function createMediaLoading(page,{fetchPoster,setPoster}) {
  let deferred=new WeakMap();
  const posters=new Map(),pending=new Set();
  function lazy(element) {
    return page.scripting!=='off' && element.getAttribute('loading')?.toLowerCase()==='lazy';
  }
  function resume(element) {
    const jobs=deferred.get(element);
    if (!jobs) return;
    deferred.delete(element);
    page.realm?.observeLazy(element,null);
    if (element.ownerDocument!==page.document) return;
    jobs.poster?.();
    jobs.media?.();
  }
  function observe(element) {
    if (!deferred.has(element)) return;
    if (!lazy(element)) resume(element);
    else page.realm?.observeLazy(element,resume);
  }
  function defer(element,kind,start) {
    if (!lazy(element)) return false;
    const jobs=deferred.get(element)??{};
    jobs[kind]=start;
    deferred.set(element,jobs);
    observe(element);
    return true;
  }
  function release(entry) {
    if(pending.delete(entry))entry.resolve();
  }
  function discard(element,entry) {
    release(entry);
    posters.delete(element);
    const jobs=deferred.get(element);
    if(jobs)delete jobs.poster;
    if(entry.resource)imageOwner(entry.resource).delete();
  }
  function updatePoster(element,base,parser) {
    const src=element.getAttribute('poster');
    const last=posters.get(element);
    if(last?.src===src || !src&&!last)return;
    if(last){
      discard(element,last);
      if(last.resource)setPoster(element,null);
    }
    if(!src)return;
    let url;
    try{url=parseDocumentURL(src,base??element.baseURI,documentEncoding(page.document)).href;}catch{return;}
    const entry={src};
    posters.set(element,entry);
    const request=async()=>{
      try {
        if(posters.get(element)!==entry || element.getAttribute('poster')!==src)return;
        let resource;
        try {resource=await fetchPoster(element,url,parser);}
        catch {
          // Poster failure leaves media usable. Image events do not fire
          // on a video element when the poster request settles.
          return;
        }
        if(posters.get(element)!==entry || element.ownerDocument!==page.document ||
            element.getAttribute('poster')!==src){
          imageOwner(resource).delete();
          return;
        }
        entry.resource=resource;
        setPoster(element,resource);
      } finally {release(entry);}
    };
    if(defer(element,'poster',request))return;
    // Only an eager poster delays the document's load event.
    Object.assign(entry,Promise.withResolvers());
    pending.add(entry);
    void request();
  }
  return {
    deferMedia:(element,start)=>defer(element,'media',start),observe,resume,
    poster:element=>posters.get(element)?.resource,
    updatePoster,
    waiting:()=>Array.from(pending,entry=>entry.promise),
    prune(){
      for(const [element,entry] of posters){
        if(element.isConnected&&element.ownerDocument===page.document)continue;
        discard(element,entry);
        if(entry.resource)setPoster(element,null);
      }
    },
    reset(){
      for(const [element,entry] of posters)discard(element,entry);
      deferred=new WeakMap();
    },
  };
}
