import {ariaAssociatedElements} from './aria-element-references.js';
import {resolveReference} from './shadow-reference-target.js';
import {actuallyDisabled} from './form-disabled.js';

const html='http://www.w3.org/1999/xhtml';
const dialogs=new Set(['show-modal','close','request-close']);
const popovers=new Set(['show-popover','hide-popover','toggle-popover']);
const handlers=new WeakMap();

export function buttonCommand(button){
  const text=button.getAttributeNS(null,'command')??'';
  if(text.startsWith('--'))return text;
  const key=text.toLowerCase();
  return dialogs.has(key)||popovers.has(key)||key==='toggle'?key:'';
}

export function commandTarget(button){
  if((button?.localName!=='button' && button?.localName!=='menuitem') ||
      button.namespaceURI!==html||!button.hasAttributeNS(null,'commandfor'))return null;
  return resolveReference(ariaAssociatedElements(button,'commandfor',true));
}

export function installButtonCommands(document,handler){
  handlers.set(document,handler);
  return ()=>{if(handlers.get(document)===handler)handlers.delete(document)};
}

// An associated target takes precedence over popovertarget, even when
// its command is invalid. Read the live attributes after click listeners.
export function invokeButtonCommand(button,handler=undefined){
  const target=commandTarget(button);
  if(!target)return false;
  if(actuallyDisabled(button)||button.form&&button.getAttributeNS(null,'type')?.toLowerCase()!=='button')return true;
  const command=buttonCommand(button);
  if(command.startsWith('--')||target.namespaceURI===html&&
      (popovers.has(command)||target.localName==='dialog'&&dialogs.has(command)||target.localName==='details'&&command==='toggle'))
    (handler??handlers.get(button.ownerDocument))?.(button,target,command);
  return true;
}
