import { engineGlobal } from "./engine-globals.js";
// Image bytes are decoded by our renderer, not Happy DOM's disabled loader.
// Share their state with HTMLImageElement's page-facing IDL attributes.
const states = new WeakMap();
const decodes = new WeakMap();
export function currentImageState(element) {
  const state=states.get(element);
  return state?.src===element.getAttribute('src')?state:null;
}
const encodingError = () => new DOMException('The image cannot be decoded.', 'EncodingError');

function settleDecode(item, success, error) {
  const {element,scope,resolve,reject}=item;
  if(!element)return;
  const waiting=decodes.get(element);
  waiting?.delete(item);
  if(!waiting?.size)decodes.delete(element);
  scope.pending.delete(item);
  item.element=item.scope=item.resolve=item.reject=null;
  if(success)resolve();else reject(error);
}

export function imageSourceChanged(element) {
  const waiting=decodes.get(element);if(!waiting)return;
  const src=element.getAttribute('src');
  for(const item of waiting)if(item.src!==src)settleDecode(item,false,encodingError());
}

function decodeImage(element,request,scope) {
  return new Promise((resolve,reject)=>{
    // Like HTML's decode algorithm, inspect the current request in a
    // microtask: img.decode(); img.src=... in the same task is supported.
    engineGlobal("queueMicrotask")(()=>{
      if(scope.disposed){reject(encodingError());return;}
      const src=element.getAttribute('src');
      if(!src){reject(encodingError());return;}
      const state=states.get(element);
      if(state?.src===src&&state.complete){state.decoded?resolve():reject(encodingError());return;}
      const waiting=decodes.get(element)??new Set();
      // A caller may retain only the promise. The weak resource indexes must
      // not collect its image before the renderer starts the pending request.
      const item={src,resolve,reject,element,scope};
      waiting.add(item);decodes.set(element,waiting);scope.pending.add(item);
      try{request(element);}catch(error){settleDecode(item,false,error);}
    });
  });
}

export function beginImageLoad(element, src) {
  imageSourceChanged(element);
  states.set(element, { src, complete: false, width: 0, height: 0 });
}

export function finishImageLoad(element, src, resource, dispatch = () => {}) {
  if (element.getAttribute('src') !== src) return;
  states.set(element, { src, complete: true, decoded:!!resource, width: resource?.width ?? 0, height: resource?.height ?? 0 });
  const waiting=decodes.get(element);
  if(waiting){for(const item of waiting){
    if(item.src===src&&resource)settleDecode(item,true);else settleDecode(item,false,encodingError());
  }}
  dispatch(resource ? 'load' : 'error');
}

export function installImageLoadingAttributes(prototype, nodeOf, request = () => {}, renderedSize = () => null) {
  // The document realm owns pending activity; no global strong element map.
  const scope={pending:new Set(),disposed:false};
  Object.defineProperty(prototype,'decode',{configurable:true,enumerable:true,writable:true,
    value:function decode(){return decodeImage(nodeOf(this),request,scope);}});
  for(const dimension of ['width','height'])Object.defineProperty(prototype,dimension,{
    configurable:true,enumerable:true,
    get(){
      const node=nodeOf(this),rendered=node.isConnected?renderedSize(node):null;
      if(rendered)return Math.max(0,Math.floor(rendered[dimension]));
      const attribute=node.getAttribute(dimension);
      if(attribute!==null){const n=/^\s*\+?(\d+)/.exec(attribute);return n?Math.min(2147483647,Number(n[1])):0;}
      const state=states.get(node);return state?.src===node.getAttribute('src')?state[dimension]:0;
    },
    set(value){const node=nodeOf(this);node.setAttribute(dimension,String(Number(value)>>>0));request(node);},
  });
  for (const [property, field] of [['naturalWidth', 'width'], ['naturalHeight', 'height'], ['complete', 'complete']]) {
    Object.defineProperty(prototype, property, {
      configurable: true, enumerable: true,
      get() {
        const node = nodeOf(this), src = node.getAttribute('src');
        const state = states.get(node);
        if (state && state.src === src) return state[field];
        return field === 'complete' ? !src : 0;
      },
    });
  }
  return () => {
    if(scope.disposed)return;
    scope.disposed=true;
    for(const item of scope.pending)settleDecode(item,false,encodingError());
  };
}
