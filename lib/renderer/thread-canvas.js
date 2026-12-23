import {observeDocumentCanvases,presentThreadCanvas,threadCanvasFrame} from './canvas-2d.js';

const enqueue=globalThis.queueMicrotask,uuid=crypto.randomUUID.bind(crypto);

// An OffscreenCanvas is transferable only before a rendering context has
// been acquired. Its dimensions and an optional opaque placeholder ID are
// sufficient. The DOM node and both Skia heaps stay in their own agents.
export function threadCanvasLinks(document,placeholders,thread){
  const ids=new WeakMap(),originals=new Map();
  const collected=new FinalizationRegistry(id=>originals.delete(id));
  const pending=new Set();
  function flush(){
    for(const node of pending){
      const frame=threadCanvasFrame(node);
      if(frame)thread.present(ids.get(node),frame);
    }
    pending.clear();
  }
  if(thread){
    thread.flush=flush;
    observeDocumentCanvases(document,node=>{
      if(!ids.has(node))return;
      if(!pending.size)enqueue(flush);
      pending.add(node);
    });
  }
  return {
    describe(node){
      let id=ids.get(node);
      if(!id&&placeholders.has(node)){
        id=uuid();
        ids.set(node,id);
        originals.set(id,new WeakRef(node));
        collected.register(node,id);
      }
      return {id,width:node.width,height:node.height};
    },
    restore({id,width,height}){
      const node=originals.get(id)?.deref()??document.createElement('canvas');
      if(node.width!==width)node.width=width;
      if(node.height!==height)node.height=height;
      if(id){
        ids.set(node,id);
        placeholders.add(node);
      }
      return node;
    },
    present(id,frame){
      const node=originals.get(id)?.deref();
      if(node)presentThreadCanvas(node,frame);
    },
  };
}
