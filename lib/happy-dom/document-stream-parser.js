import {enableProcessingInstructions} from './html-processing-instructions.js';
import {prepareTemplatePatch,finishTemplatePatch} from './template-patch.js';
import {duplicateScriptAttributes,observeScriptAttributes,scriptSourceLines} from './script-start-tags.js';
import {htmlTreeBuilder} from './html-insertion-modes.js';
import {scriptContinuations} from '../../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import NodeFactory from '../../vendor/happy-dom/packages/happy-dom/src/nodes/NodeFactory.ts';
import {creationOptionsForRegistry,hasRegistryAssignment,registryForNode} from './custom-element-registry-state.js';
import {attachDeclarativeShadow,declarativeShadowDocuments} from './dom-parsing.js';
import {associateParserControl} from './parser-form-association.js';
import {updateSelectedContent} from './selected-content.js';
import {parserSanitization} from './parser-sanitization.js';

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
  // A script may move the open table directly under its Document. Foster
  // parenting then has no legal destination for text or another root. Parser
  // insertions silently drop those nodes instead of throwing into the writer.
  if(parent.nodeType===9&&(node.nodeType===3||node.nodeType===1&&parent.documentElement))return;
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
  return build(document,scriptReady,stillCurrent,point);
}

// Unlike document.write, a fragment stream keeps its context node outside
// the parser's open stack. Redirect only top-level insertions to the live
// destination, preserving the parser's synthetic root and insertion mode.
export function fragmentInputStream(site,sanitizer,scriptReady,stillCurrent,shadowAttached,scriptingEnabled=true) {
  const {context,target}=site;
  return build(target.ownerDocument,scriptReady,stillCurrent,null,{
    context,registryContext:target,stream:site,sanitizer,scriptingEnabled,shadowAttached,
  });
}

// A non-streaming parse shares the live tree adapter but feeds the tokenizer
// once. Script preparation and execution remain the renderer's responsibility.
export function parseHTMLTree(document,markup,{context=null,declarative=true,scriptingEnabled=true,sanitizer=null,registryContext=context,onScript=null}={}) {
  return build(document,null,null,null,{markup,context,declarative,scriptingEnabled,sanitizer,registryContext,onScript});
}

function build(document,scriptReady,stillCurrent,point,source=null) {
  const context=source?.context;
  const filtering=source?.sanitizer?parserSanitization(source.sanitizer):null;
  const stream=source?.stream;
  const declarative=source?source.declarative!==false:!!point||declarativeShadowDocuments.has(document);
  let streamRoot=null;
  if(!point&&!context){
    document[S.quirksMode]=false;
    while(document.firstChild)document.removeChild(document.firstChild);
  }
  const Parser=htmlTreeBuilder();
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
  // A complete source may produce a character token at every whitespace
  // boundary. Avoid repeatedly copying and notifying for the same text node.
  // Streams expose intermediate text immediately to document.write callers.
  let textParent=null,textBefore=null,pendingText='',patches=null;
  function flushText(){
    if(!textParent)return;
    text(textParent,pendingText,textBefore);
    textParent=textBefore=null;
    pendingText='';
  }
  function put(parent,node,reference) {
    if(seeding)return;
    if(filtering&&!filtering.accepts(node,parent,reference))return;
    flushText();
    const patch=patches?.get(parent);
    if(patch) {
      parent=patch.parent;
      if(!reference&&patch.end?.parentNode===parent)reference=patch.end;
    }
    if(node.localName==='template'&&node.namespaceURI===html&&(!filtering||filtering.canAttach(node,parent))) {
      if(declarative&&attachDeclarativeShadow(node,parent)){
        source?.shadowAttached?.(node.content);
        return;
      }
      const next=prepareTemplatePatch(parent,node,context);
      if(next) {
        (patches??=new Map()).set(node.content,next);
        return;
      }
    }
    // A demoted form belongs to the in-table container even when an
    // intervening open element has been foster-parented outside the table.
    // Preserve that form's parser pointer for controls in following rows.
    if(source&&node.localName==='form'&&node.namespaceURI===html&&[8,12,13].includes(parser?.insertionMode)){
      const stack=parser.openElements;
      for(let i=stack.stackTop;i>0;--i){
        const ancestor=stack.items[i];
        if(ancestor.namespaceURI!==html)continue;
        if(ancestor.localName==='template')break;
        if(['table','tbody','thead','tfoot','tr'].includes(ancestor.localName)){
          if(ancestor!==parent&&!ancestor.contains(parent)){parent=ancestor;reference=null;}
          break;
        }
      }
    }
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
    if(filtering){
      reference??=filtering.before(parent);
      parent=filtering.destination(parent);
    }
    if(stream&&parent===streamRoot){
      parent=stream.target;
      reference??=stream.reference;
    }
    insert(parent,node,before(parent,reference));
  }
  function putText(parent,data,reference){
    if(filtering){
      reference??=filtering.before(parent);
      parent=filtering.destination(parent,parser?.openElements);
    }
    const patch=patches?.get(parent);
    if(patch) {
      parent=patch.parent;
      if(!reference&&patch.end?.parentNode===parent)reference=patch.end;
    }
    if(stream&&parent===streamRoot){
      parent=stream.target;
      reference??=stream.reference;
    }
    if(!source||stream)return text(parent,data,before(parent,reference));
    if(parent!==textParent||reference!==textBefore)flushText();
    textParent=parent;
    textBefore=reference;
    pendingText+=data;
  }
  let parser,mode=context&&document[S.quirksMode]?'quirks':'no-quirks';
  const treeAdapter={
    createElement(tag,namespace,attrs) {
      flushText();
      const location=parser?.openElements.currentTmplContentOrNode??source?.registryContext??document;
      const parent=patches?.get(location)?.parent??location;
      if(seeding)return tag==='html'?root:tag==='head'?head:body;
      if(point&&namespace===html&&tag==='body'&&parent===root&&body.parentNode===root){
        attributes(body,attrs);
        return body;
      }
      function make(filtered,registry){
        const doc=parent.ownerDocument??document;
        // An inert document has no global registry. Preserve the absence of
        // an assignment so importing can upgrade these nodes. Explicit null
        // on a scoped root instead means wait for initialization.
        const options=registry===null&&!doc[S.defaultView]&&!hasRegistryAssignment(parent)
          ?{}:creationOptionsForRegistry(registry);
        if(filtered.length&&namespace===html)for(const attr of filtered)if(attr.name==='is'){options.is=attr.value;break;}
        const element=doc.createElementNS(namespace,tag,options);
        // HTML tokenization treats ':' as part of the name.
        if(tag.includes(':')){element[S.localName]=tag;element[S.prefix]=null;}
        if(tag==='script'||tag==='link')element[S.disableEvaluation]=true;
        if(tag==='script') {
          if(duplicateScriptAttributes.has(attrs))duplicateScriptAttributes.add(element);
          if(parser)scriptSourceLines.set(element,parser.tokenizer.preprocessor.line);
        }
        attributes(element,filtered);
        return element;
      }
      // getFragmentParser creates its synthetic roots before returning.
      return filtering&&parser?filtering.create(parent,tag,namespace,attrs,make):make(attrs,registryForNode(parent));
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
    onItemPop(node){
      // A streamed option is connected before its contents arrive. Mirror
      // its completed subtree at the end of the select, before later scripts.
      if((!source||stream)&&node.localName==='select'&&node.namespaceURI===html)updateSelectedContent(node,'force');
      if(!patches||node.localName!=='template')return;
      const patch=patches.get(node.content);
      if(!patch)return;
      flushText();
      patches.delete(node.content);
      finishTemplatePatch(patch);
      if(!patches.size)patches=null;
    },
    setDocumentType(doc,name,pub,sys){insert(doc,doc.implementation.createDocumentType(name,pub,sys));},
    setDocumentMode(doc,value){
      mode=seeding?(doc[S.quirksMode]?'quirks':'no-quirks'):doc.URL==='about:srcdoc'?'no-quirks':value;
      if(!seeding&&!context)doc[S.quirksMode]=mode==='quirks';
    },
    getDocumentMode:()=>mode,
    appendChild:put, insertBefore:put,
    insertText:putText, insertTextBefore:putText,
    detachNode(node){flushText();node.parentNode?.removeChild(node);},
    adoptAttributes(element,attrs){
      if(filtering)attrs=filtering.attributes(element.localName,element.namespaceURI,attrs);
      attributes(element,attrs,true);
    },
    getFirstChild:node=>node.firstChild,
    getChildNodes:node=>node[S.nodeArray],
    getParentNode:node=>node.parentNode,
    getAttrList:node=>filtering?.original(node)??Array.from(node.attributes,a=>({name:a.localName,value:a.value,prefix:a.prefix,namespace:a.namespaceURI})),
    getTagName:element=>element.localName,
    getNamespaceURI:element=>element.namespaceURI,
    getNodeSourceCodeLocation:()=>null,
    isTextNode:node=>node.nodeType===3,
    isCommentNode:node=>node.nodeType===8,
    isDocumentTypeNode:node=>node.nodeType===10,
    isElementNode:node=>node.nodeType===1,
  };
  let completedScript=null;
  if(source){
    const {markup,scriptingEnabled}=source;
    const options={treeAdapter,scriptingEnabled};
    if(context){
      parser=Parser.getFragmentParser(context,options);
      // parse5 assumes fragment contexts have scripting enabled. Inert and
      // sandboxed documents instead tokenize noscript contents in DATA.
      if(!scriptingEnabled&&context.localName==='noscript'&&context.namespaceURI===html)parser.tokenizer.state=0;
      if(context.localName==='template'&&context.namespaceURI===html)parser.formElement=null;
      if(stream){
        streamRoot=parser.openElements.items[0];
        if(scriptReady)parser.scriptHandler=script=>{completedScript=script;};
        enableProcessingInstructions(parser);
        observeScriptAttributes(parser);
        return inputStream(true);
      }
      if(source.onScript)parser.scriptHandler=script=>{
        flushText();
        if(script.parentNode)source.onScript(script);
      };
    }
    else parser=new Parser(options,document,null,script=>{
      const start=parser.tokenizer.preprocessor.offset+1;
      if(start>=markup.length||markup[start]==='<')return;
      const end=markup.indexOf('<',start);
      const following=markup.slice(start,end<0?markup.length:end);
      if(/[^\t\n\f\r ]/.test(following))scriptContinuations.set(script,following);
    });
    if(markup.includes('<?'))enableProcessingInstructions(parser);
    if(/<script[\t\n\f\r /]/i.test(markup))observeScriptAttributes(parser);
    parser.tokenizer.write(markup,true);
    flushText();
    return context?parser.getFragment():document;
  }
  parser=new Parser({treeAdapter},document,null,script=>{completedScript=script;});
  enableProcessingInstructions(parser);
  observeScriptAttributes(parser);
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
        const loading=scriptReady(script,stream?null:inputStream(false));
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
      if(ended&&outer&&(!point||inBody)){
        parser.tokenizer.write('',true);
        // EOF leaves elements without explicit end tags on the open stack.
        const stack=parser.openElements;
        for(let i=stack.stackTop;i>=0;--i){
          const node=stack.items[i];
          if(node.localName==='select'&&node.namespaceURI===html)updateSelectedContent(node,'force');
        }
      }else parser.tokenizer.flushCharacters();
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
