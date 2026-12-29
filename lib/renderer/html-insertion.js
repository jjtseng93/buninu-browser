import {parseMarkupFragment,templateForContent} from '../happy-dom/markup-fragment.js';
import {replaceAllNodes,withCustomElementReactions} from '../happy-dom/node-replace-all.js';
import {replaceNode} from '../happy-dom/node-replacement.js';
import {generatedScriptCopies} from '../happy-dom/script-async.js';
import {shadowRoot} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {encodingString} from './encoding-string.js';

const html='http://www.w3.org/1999/xhtml',svg='http://www.w3.org/2000/svg';
const isHTML=(node,name)=>node?.namespaceURI===html&&node.localName===name;
const script=node=>node.localName==='script'&&(node.namespaceURI===html||node.namespaceURI===svg);
const sibling=operation=>operation==='before'||operation==='after'||operation==='replaceWith';

// The position is resolved after argument conversion. For template children
// the fragment owns inserted nodes, but its template supplies the HTML mode.
function insertionSite(node,operation,safe,Exception){
  const relative=sibling(operation);
  const target=relative?node.parentNode:isHTML(node,'template')?node.content:node;
  if(!target)return null;
  const context=target.nodeType===11?target.host??templateForContent(target):target;
  if(!context||target.nodeType===9||relative&&isHTML(target,'template')||operation!=='set'&&isHTML(target,'html'))
    throw new Exception('This node cannot be a parent for HTML insertion','HierarchyRequestError');
  if(safe&&script(context))return null;
  const reference=operation==='before'||operation==='replaceWith'?node:
    operation==='after'?node.nextSibling:operation==='prepend'?target.firstChild:null;
  return {target,context,reference};
}

// Include closed roots when notifying the renderer. Template contents are
// separate, inert documents and are not visited as ordinary child nodes.
function parsedNodes(owner,children,runScripts){
  const pending=children.slice().reverse();
  const scripts=[];
  while(pending.length){
    const node=pending.pop();
    if(node.nodeType!==1)continue;
    if(runScripts&&script(node)&&!generatedScriptCopies.has(node)){
      owner.hooks.created?.(node);
      scripts.push(node);
    }
    for(let child=node.lastElementChild;child;child=child.previousElementSibling)pending.push(child);
    const root=node[shadowRoot];
    if(root){
      owner.hooks.shadowAttached?.(root);
      for(let child=root.lastElementChild;child;child=child.previousElementSibling)pending.push(child);
    }
  }
  if(scripts.length)owner.hooks.inserted?.(scripts);
}

export function installHTMLInsertionMethods(element,shadow,Document,realm,parseDocument,nodeOf,realmOf){
  const {TypeError:Error,DOMException:Exception}=realm.inputValueIntrinsics;
  const string=value=>encodingString(value,(_name,message)=>new Error(message));
  function input(markup,options,count,owner,sink,safe,document=false){
    if(!count)throw new Error('An HTML string is required');
    markup=safe?string(markup):owner.trustedTypes?.convert('TrustedHTML',markup,sink)??string(markup);
    if(options!=null&&typeof options!=='object'&&typeof options!=='function')
      throw new Error('Options must be a dictionary');
    const runScripts=!safe&&!document&&!!options?.runScripts;
    const sanitizer=owner.htmlSanitizer.options(options?.sanitizer,safe);
    return {markup,sanitizer,runScripts};
  }
  function method(prototype,operation,unsafe){
    const name=operation+'HTML'+(unsafe?'Unsafe':'');
    const kind=sibling(operation)?'Node':prototype===shadow?'ShadowRoot':'Element';
    const sink=kind+' '+name;
    const value={[name](markup,options=undefined){
      const node=nodeOf(this);
      if(prototype===shadow?!node?.host||node.nodeType!==11:prototype===element?node?.nodeType!==1:
        ![3,4,7,8].includes(node?.nodeType))throw new Error('Illegal invocation');
      const owner=realmOf(this);
      const parsed=input(markup,options,arguments.length,owner,sink,!unsafe);
      const site=insertionSite(node,operation,!unsafe,Exception);
      if(!site)return;
      const {target,context,reference}=site;
      withCustomElementReactions(()=>{
        const fragment=parseMarkupFragment(context,parsed.markup,{
          declarative:true,sanitizer:parsed.sanitizer,registryContext:target.host?target:context,
        });
        const children=Array.from(fragment.childNodes);
        if(operation==='set')replaceAllNodes(target,fragment,{parsed:true});
        else if(operation==='replaceWith')replaceNode(target,fragment,reference,Exception);
        else target.insertBefore(fragment,reference);
        parsedNodes(owner,children,parsed.runScripts);
      });
      owner.hooks.touch(target,[],'childList');
    }}[name];
    Object.defineProperty(prototype,name,{value,writable:true,enumerable:true,configurable:true});
  }
  for(const unsafe of [false,true]){
    for(const prototype of [element,shadow])
      for(const operation of ['set','append','prepend'])method(prototype,operation,unsafe);
    for(const prototype of [element,realm.characterDataPrototype])
      for(const operation of ['before','after','replaceWith'])method(prototype,operation,unsafe);
    const name=unsafe?'parseHTMLUnsafe':'parseHTML';
    const value={[name](markup,options=undefined){
      const parsed=input(markup,options,arguments.length,realm,'Document '+name,!unsafe,true);
      return realm.wrap(parseDocument(parsed.markup,{sanitizer:parsed.sanitizer,scriptingEnabled:false}));
    }}[name];
    Object.defineProperty(Document,name,{value,writable:true,enumerable:true,configurable:true});
  }
}
