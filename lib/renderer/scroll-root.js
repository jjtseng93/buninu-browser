import {inQuirksMode} from '../happy-dom/document-mode.js';

// CSSOM View exposes the first HTML body in quirks mode only when the
// element does not have its own scrolling box. A root with visible
// overflow instead propagates the body's overflow to the viewport.
export function documentScroller(document,hooks){
  const root=document.documentElement;
  if(!root||!inQuirksMode(document))return root;
  const body=document.body;
  if(!body||root.localName!=='html'||body.localName!=='body'||body.parentElement!==root||
      root.namespaceURI!=='http://www.w3.org/1999/xhtml'||body.namespaceURI!==root.namespaceURI)return null;
  const style=hooks.computedStyle?.(root,false);
  if(style?.overflowX==='visible'&&style?.overflowY==='visible')return body;
  const content=hooks.computedStyle?.(body,false);
  return content?.overflowScrollX||content?.overflowScrollY?null:body;
}
