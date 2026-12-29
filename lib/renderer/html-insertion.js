import {parseMarkupFragment,templateForContent} from '../happy-dom/markup-fragment.js';
import {replaceAllNodes,withCustomElementReactions} from '../happy-dom/node-replace-all.js';
import {replaceNode} from '../happy-dom/node-replacement.js';
import {shadowRoot} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {encodingString} from './encoding-string.js';
import {openHTMLStream} from './html-streams.js';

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

export function legacyHTML(owner,node,markup,sink,runScripts=false,error=(_name,message)=>new TypeError(message)){
  const document=node.nodeType===9?node:node.ownerDocument;
  return owner.trustedTypes?.htmlInput(markup,{runScripts},sink,{
    xml:document.contentType!=='text/html',authored:false,
  })??{markup:encodingString(markup,error),runScripts};
}

export function insertionFragment(owner,context,target,parsed,declarative=false){
  return parseMarkupFragment(context,parsed.markup,{
    declarative,sanitizer:parsed.sanitizer,registryContext:target.host?target:context,
    Exception:owner.inputValueIntrinsics?.DOMException,
    onScript:parsed.runScripts?owner.hooks.prepareParsedScript:null,
  });
}

export function legacyInnerHTML(owner,node,value){
  const tt=owner.trustedTypes;
  if(!tt?.hasParserPolicy()){
    node.innerHTML=tt?tt.convert('TrustedHTML',value===null?'':value,
      node.nodeType===11?'ShadowRoot innerHTML':'Element innerHTML'):String(value);
    return;
  }
  const shadow=node.nodeType===11;
  const parsed=legacyHTML(owner,node,value===null?'':value,shadow?'ShadowRoot innerHTML':'Element innerHTML');
  if(!parsed.sanitizer&&!parsed.runScripts){
    node.innerHTML=parsed.markup;
    return;
  }
  const target=isHTML(node,'template')?node.content:node;
  withCustomElementReactions(()=>{
    const fragment=insertionFragment(owner,shadow?node.host:node,target,parsed);
    const children=parsed.runScripts?Array.from(fragment.childNodes):null;
    replaceAllNodes(target,fragment,{parsed:true});
    if(children)parsedNodes(owner,children,true);
  });
}

export function contextualFragment(owner,range,value){
  const parsed=legacyHTML(owner,range.startContainer,value,'Range createContextualFragment',true);
  const start=range.startContainer;
  const document=start.nodeType===9?start:start.ownerDocument;
  let context=start.nodeType===1?start:start.parentElement;
  if(!context||isHTML(context,'html')&&document.contentType==='text/html')
    context=document.createElementNS(html,'body');
  const fragment=insertionFragment(owner,context,context,parsed);
  // XML fragment parsing can return document wrappers. Reconsider the
  // promoted children so nested HTML wrappers are removed as well.
  if(document.contentType!=='text/html'){
    for(let node=fragment.firstChild;node;){
      let next=node.nextSibling;
      if(isHTML(node,'html')||isHTML(node,'head')||isHTML(node,'body')){
        next=node.firstChild??next;
        while(node.firstChild)fragment.insertBefore(node.firstChild,node);
        fragment.removeChild(node);
      }
      node=next;
    }
    if(parsed.runScripts)for(const node of fragment.querySelectorAll('script'))
      if(script(node))owner.hooks.prepareParsedScript(node);
  }
  return fragment;
}

// Include closed roots when notifying the renderer. Template contents are
// separate, inert documents and are not visited as ordinary child nodes.
export function parsedNodes(owner,children,runScripts){
  const pending=children.slice().reverse();
  const scripts=[];
  while(pending.length){
    const node=pending.pop();
    if(node.nodeType!==1)continue;
    if(runScripts&&script(node))scripts.push(node);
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
    if(!safe)return owner.trustedTypes.htmlInput(markup,options,sink,{document,failure:msg=>new Error(msg)});
    markup=string(markup);
    if(options!=null&&typeof options!=='object'&&typeof options!=='function')
      throw new Error('Options must be a dictionary');
    const sanitizer=owner.htmlSanitizer.options(options?.sanitizer,true);
    return {markup,sanitizer,runScripts:false};
  }
  function method(prototype,operation,unsafe){
    const name=operation+'HTML'+(unsafe?'Unsafe':'');
    const kind=sibling(operation)?'Node':prototype===shadow?'ShadowRoot':'Element';
    const sink=kind+' '+name;
    function receiver(self){
      const node=nodeOf(self);
      if(prototype===shadow?!node?.host||node.nodeType!==11:prototype===element?node?.nodeType!==1:
        ![3,4,7,8].includes(node?.nodeType))throw new Error('Illegal invocation');
      return node;
    }
    const value={[name](markup,options=undefined){
      const node=receiver(this);
      const owner=realmOf(this);
      const parsed=input(markup,options,arguments.length,owner,sink,!unsafe);
      const site=insertionSite(node,operation,!unsafe,Exception);
      if(!site)return;
      const {target,context,reference}=site;
      withCustomElementReactions(()=>{
        const fragment=insertionFragment(owner,context,target,parsed,true);
        const children=Array.from(fragment.childNodes);
        if(operation==='set')replaceAllNodes(target,fragment,{parsed:true});
        else if(operation==='replaceWith')replaceNode(target,fragment,reference,Exception);
        else target.insertBefore(fragment,reference);
        parsedNodes(owner,children,parsed.runScripts);
      });
      owner.hooks.touch(target,[],'childList');
    }}[name];
    Object.defineProperty(prototype,name,{value,writable:true,enumerable:true,configurable:true});
    const streamName='stream'+(operation==='set'?name.slice(3):name[0].toUpperCase()+name.slice(1));
    const stream={[streamName](options=undefined){
      const node=receiver(this);
      const owner=realmOf(this);
      const vet=()=>owner.trustedTypes.htmlInput('',options,kind+' '+streamName,{stream:true,failure:msg=>new Error(msg)});
      // The policy may move the insertion point. Ordinary sanitizer
      // validation still happens after checking the destination.
      const vetted=unsafe&&owner.trustedTypes.required()?vet():null;
      const site=insertionSite(node,operation,false,Exception);
      if(!site)throw new Exception('The node has no insertion parent','HierarchyRequestError');
      if(script(site.context))throw new Exception('Cannot stream into a script element','NotSupportedError');
      const parsed=unsafe?vetted??vet():input('',options,1,owner,null,true);
      return withCustomElementReactions(()=>openHTMLStream(owner,site,operation,parsed));
    }}[streamName];
    Object.defineProperty(prototype,streamName,{value:stream,writable:true,enumerable:true,configurable:true});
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
