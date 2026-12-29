import {imageSource} from './responsive-images.js';
import { engineGlobal } from "./engine-globals.js";
// Image bytes are decoded by our renderer, not Happy DOM's disabled loader.
// Share their state with HTMLImageElement's page-facing IDL attributes.
const states = new WeakMap();
const decodes = new WeakMap();
const currentURLs = new WeakMap();
const selections = new WeakMap();
function publishCurrentURL(element, src) {
  let href=src || '';
  try { if (src) href=new URL(src,element.baseURI || element.ownerDocument?.URL).href; } catch {}
  currentURLs.set(element,href);
}

// "Update the image data" waits for a stable state. A second relevant
// mutation before that microtask cancels the previous update, even when the
// selected URL is unchanged. Keep displaying an available request until the
// pending replacement is ready.
export function queueImageSelection(element,pictureChanged=false) {
  const prior=selections.get(element);
  if (pictureChanged && prior) prior.superseded=true;
  if (!imageSource(element)) currentURLs.delete(element);
  const token={};
  selections.set(element,token);
  engineGlobal('queueMicrotask')(()=>{
    if(selections.get(element)!==token)return;
    selections.delete(element);
    imageSourceChanged(element);
    const src=imageSource(element);
    if (!src || !states.get(element)?.decoded) publishCurrentURL(element,src);
  });
}
export function currentImageState(element) {
  const state=states.get(element);
  return state?.src===imageSource(element)?state:null;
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
  const src=imageSource(element);
  for(const item of waiting)if(item.src!==src)settleDecode(item,false,item.scope.encodingError());
}

function decodeImage(element,request,scope) {
  const selected=imageSource(element), selection=selections.get(element);
  return new Promise((resolve,reject)=>{
    // Like HTML's decode algorithm, inspect the current request in a
    // microtask: img.decode(); img.src=... in the same task is supported.
    engineGlobal("queueMicrotask")(()=>{
      if(scope.disposed){reject(scope.encodingError());return;}
      const src=imageSource(element);
      if(!src || selected && src!==selected){reject(scope.encodingError());return;}
      const state=states.get(element);
      if(state?.src===src && state.complete){
        if(!state.decoded){reject(scope.encodingError());return;}
        // A cache hit still queues completion. The image can be replaced
        // or the document discarded after selection but before delivery.
        engineGlobal('setTimeout')(()=>{
          if (!scope.disposed && states.get(element)===state && imageSource(element)===src) resolve();
          else reject(scope.encodingError());
        },0);
        return;
      }
      if (selection?.superseded) {reject(scope.encodingError());return;}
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
  if(!selections.has(element) && !states.get(element)?.decoded)publishCurrentURL(element,src);
  states.set(element, { src, complete: false, width: 0, height: 0 });
}

export function finishImageLoad(element, src, resource, dispatch = () => {}) {
  if (imageSource(element) !== src) return;
  publishCurrentURL(element,resource?.requestedURL ?? src);
  const density=resource?.density || 1;
  states.set(element,{src,currentSrc:currentURLs.get(element),complete:true,decoded:!!resource,
    width:Math.floor((resource?.width ?? 0)/density),height:Math.floor((resource?.height ?? 0)/density)});
  const waiting=decodes.get(element);
  if(waiting){for(const item of waiting){
    if(item.src===src&&resource)settleDecode(item,true);else settleDecode(item,false,item.scope.encodingError());
  }}
  dispatch(resource ? 'load' : 'error');
}

export function installImageDecode(prototype, nodeOf, request, errorFactory) {
  // The document realm owns pending activity; no global strong element map.
  const scope={pending:new Set(),disposed:false,encodingError:errorFactory};
  Object.defineProperty(prototype,'decode',{configurable:true,enumerable:true,writable:true,
    value:function decode(){return decodeImage(nodeOf(this),request,scope);}});
  return () => {
    if(scope.disposed)return;
    scope.disposed=true;
    for(const item of scope.pending)settleDecode(item,false,scope.encodingError());
  };
}

export function installImageLoadingAttributes(prototype, nodeOf, request = () => {}, renderedSize = () => null, errorFactory = encodingError) {
  const dispose=installImageDecode(prototype,nodeOf,request,errorFactory);
  Object.defineProperty(prototype,'currentSrc',{configurable:true,enumerable:true,
    get(){return currentURLs.get(nodeOf(this)) ?? ''; },
  });
  for(const dimension of ['width','height'])Object.defineProperty(prototype,dimension,{
    configurable:true,enumerable:true,
    get(){
      const node=nodeOf(this),rendered=node.isConnected?renderedSize(node):null;
      if(rendered)return Math.max(0,Math.floor(rendered[dimension]));
      const attribute=node.getAttribute(dimension);
      if(attribute!==null){const n=/^\s*\+?(\d+)/.exec(attribute);return n?Math.min(2147483647,Number(n[1])):0;}
      const state=states.get(node);return state?.src===imageSource(node)?state[dimension]:0;
    },
    set(value){const node=nodeOf(this);node.setAttribute(dimension,String(Number(value)>>>0));request(node);},
  });
  for (const [property, field] of [['naturalWidth', 'width'], ['naturalHeight', 'height'], ['complete', 'complete']]) {
    Object.defineProperty(prototype, property, {
      configurable: true, enumerable: true,
      get() {
        const node = nodeOf(this), src = imageSource(node);
        const state = states.get(node);
        if (state && state.src === src) return state[field];
        return field === 'complete' ? !src : 0;
      },
    });
  }
  return dispose;
}
