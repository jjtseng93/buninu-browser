import {getParser} from '../../vendor/parse5/parser.js';
import {scriptContinuations} from '../../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import NodeFactory from '../../vendor/happy-dom/packages/happy-dom/src/nodes/NodeFactory.ts';
import {creationOptionsForRegistry,registryForNode} from './custom-element-registry-state.js';
import {attachDeclarativeShadow} from './dom-parsing.js';
import {associateParserControl} from './parser-form-association.js';

const html='http://www.w3.org/1999/xhtml';

// Tokenized attribute names (including malformed names) are not subject to
// setAttributeNS validation. Use native nodes and the normal insertion hooks.
function attributes(element,attrs,merge=false) {
  for(const {namespace=null,prefix=null,name,value} of attrs) {
    if(merge&&element.hasAttributeNS(namespace,name))continue;
    const doc=element.ownerDocument;
    const attr=NodeFactory.createNode(doc,doc[S.window].Attr);
    attr[S.name]=prefix?prefix+':'+name:name;
    attr[S.prefix]=prefix;
    attr[S.localName]=name;
    attr[S.namespaceURI]=namespace;
    attr[S.value]=value;
    element.attributes[S.setNamedItem](attr);
  }
}
function insert(parent,node,before) {
  if(node.localName==='template'&&node.namespaceURI===html&&attachDeclarativeShadow(node,parent))return;
  if(before)parent[S.insertBefore](node,before);
  else parent[S.appendChild](node);
}
function text(parent,chars,before) {
  const prev=before?before.previousSibling:parent.lastChild;
  if(prev?.nodeType===3)prev.appendData(chars);
  else insert(parent,(parent.ownerDocument??parent).createTextNode(chars),before);
}

// parse5 keeps the tokenizer and insertion modes across writes. Build into
// the real document so each completed token is observable before the next
// write and mutations from a script preserve the identity of earlier nodes.
export function parserInputStream(document,scriptReady,stillCurrent,point) {
  if(!point){
    document[S.quirksMode]=false;
    while(document.firstChild)document.removeChild(document.firstChild);
  }
  const Parser=getParser();
  const root=point&&document.documentElement,head=point&&document.head,body=point&&document.body;
  let seeding=!!point;
  let inBody=point&&point.parent===body;
  let bodyNext=point&&point.parent===body?point.next:body?.firstChild;
  // Resume at the original input character, even halfway through a tag,
  // entity, comment or CDATA section. Never feed author-modified DOM text
  // back to the tokenizer: consume only an unchanged parser-owned prefix.
  function continuation() {
    const raw=scriptContinuations.get(point.script);
    if(!raw)return '';
    scriptContinuations.delete(point.script);
    const node=point.next??bodyNext;
    if(node?.nodeType!==3)return '';
    // The implicit head consumes leading ASCII whitespace. At an open
    // insertion point those same characters can instead be part of a tag.
    const prefix=point.parent===head&&!node.data.startsWith(raw)?raw.replace(/^[\t\n\f\r ]+/,''):raw;
    if(!prefix||!node.data.startsWith(prefix))return '';
    if(node.parentNode!==body&&node.parentNode!==head)return '';
    if(node.data.length===prefix.length){
      if(bodyNext===node)bodyNext=node.nextSibling;
      if(point.next===node)point.next=node.nextSibling;
      node.remove();
    }else node.deleteData(0,prefix.length);
    return raw;
  }
  function before(parent,reference) {
    if(reference||!point)return reference;
    const sibling=parent===body?bodyNext:parent===head?point.next:null;
    return sibling?.parentNode===parent?sibling:null;
  }
  function put(parent,node,reference) {
    if(seeding)return;
    if(node===body&&parent===root) {
      inBody=true;
      point.enterBody?.();
      // The initial response is already parsed. Later head siblings now
      // belong in the body, after the characters supplied by the writer.
      const next=point.next;
      if(next?.parentNode===head){
        const nodes=Array.from(head.childNodes);
        for(const sibling of nodes.slice(nodes.indexOf(next)))
          if(sibling.parentNode===head)body.insertBefore(sibling,before(body));
        bodyNext=next;
      }
      return;
    }
    insert(parent,node,before(parent,reference));
  }
  function putText(parent,data,reference){text(parent,data,before(parent,reference));}
  let mode;
  const treeAdapter={
    createElement(tag,namespace,attrs) {
      const parent=parser.openElements.currentTmplContentOrNode??document;
      if(seeding)return tag==='html'?root:tag==='head'?head:body;
      if(point&&namespace===html&&tag==='body'&&parent===root&&body.parentNode===root){
        attributes(body,attrs);
        return body;
      }
      const doc=parent.ownerDocument??document;
      const element=doc.createElementNS(namespace,tag,creationOptionsForRegistry(registryForNode(parent)));
      // HTML tokenization treats ':' as part of the name.
      if(tag.includes(':')){element[S.localName]=tag;element[S.prefix]=null;}
      if(tag==='script'||tag==='link')element[S.disableEvaluation]=true;
      attributes(element,attrs);
      return element;
    },
    onElementCreated(element,{intendedParent,formElement,isInTemplate}) {
      if(formElement&&!isInTemplate&&!element.hasAttribute('form'))
        associateParserControl(element,formElement,intendedParent);
    },
    createCommentNode:data=>document.createComment(data),
    // Happy DOM creates template.content in its inert owner document.
    createDocumentFragment:()=>document.createDocumentFragment(),
    setTemplateContent(){},
    getTemplateContent:template=>template.content,
    setDocumentType(doc,name,pub,sys){insert(doc,doc.implementation.createDocumentType(name,pub,sys));},
    setDocumentMode(doc,value){
      mode=seeding?(doc[S.quirksMode]?'quirks':'no-quirks'):value;
      if(!seeding)doc[S.quirksMode]=value==='quirks';
    },
    getDocumentMode:()=>mode,
    appendChild:put, insertBefore:put,
    insertText:putText, insertTextBefore:putText,
    detachNode(node){node.parentNode?.removeChild(node);},
    adoptAttributes(element,attrs){attributes(element,attrs,true);},
    getFirstChild:node=>node.firstChild,
    getChildNodes:node=>node[S.nodeArray],
    getParentNode:node=>node.parentNode,
    getAttrList:node=>Array.from(node.attributes,a=>({name:a.localName,value:a.value,prefix:a.prefix,namespace:a.namespaceURI})),
    getTagName:element=>element.localName,
    getNamespaceURI:element=>element.namespaceURI,
    getNodeSourceCodeLocation:()=>null,
    isTextNode:node=>node.nodeType===3,
    isCommentNode:node=>node.nodeType===8,
    isDocumentTypeNode:node=>node.nodeType===10,
    isElementNode:node=>node.nodeType===1,
  };
  let completedScript=null;
  const parser=new Parser({treeAdapter},document,null,script=>{completedScript=script;});
  if(point) {
    // Set the tokenizer's insertion mode and stack without moving or
    // recreating the actual elements retained by the page.
    parser.tokenizer.write(point.parent===head?'<html><head>':'<html><head></head><body>',false);
    seeding=false;
  }

  // Feed up to each possible tag end. Only the tokenizer can tell whether
  // it actually closed a script. Let it pop that element and leave the text
  // insertion mode before calling page code. Nested writes can then advance
  // the same parser synchronously without seeing input after </script>.
  function inputStream(outer) {
    let pending='',blocked=null,ended=false,draining=false,closing=null;
    function drain() {
      if(draining)return;
      draining=true;
      try {
        const result=pump();
        closing?.resolve(result);
        return result;
      } finally {draining=false;}
    }
    function pump() {
      let start=0;
      while(stillCurrent()&&start<pending.length) {
        const stop=pending.indexOf('>',start);
        const end=stop<0?pending.length:stop+1;
        parser.tokenizer.write(pending.slice(start,end),false);
        start=end;
        if(!completedScript)continue;
        const script=completedScript;
        completedScript=null;
        const loading=scriptReady(script,inputStream(false));
        if(loading?.then){
          pending=pending.slice(start);
          const resume=()=>{blocked=null;return drain();};
          return blocked=loading.then(resume,resume);
        }
      }
      pending='';
      if(!stillCurrent())return;
      // Finish pending character references in the borrowed body, but
      // do not let a metadata-only write synthesize a premature body.
      if(ended&&outer&&(!point||inBody))parser.tokenizer.write('',true);
      else parser.tokenizer.flushCharacters();
    }
    return {
      write(input) {pending+=input;if(!blocked)drain();},
      close() {
        if(outer&&point)pending+=continuation();
        ended=true;
        // A running inline script may close its own document. Mark EOF
        // after the outstanding input and avoid recursively replaying it.
        if(draining)return (closing??=Promise.withResolvers()).promise;
        return blocked??drain();
      },
    };
  }
  return inputStream(true);
}
