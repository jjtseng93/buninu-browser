import {copyRegistryAssignment} from './custom-element-registry-state.js';
import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import HTMLTemplateElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-template-element/HTMLTemplateElement.ts';
import HTMLTitleElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-title-element/HTMLTitleElement.ts';
import NodeFactory from '../../vendor/happy-dom/packages/happy-dom/src/nodes/NodeFactory.ts';
import HTMLParser from '../../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';
import XMLEncodeUtility from '../../vendor/happy-dom/packages/happy-dom/src/utilities/XMLEncodeUtility.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {parseXMLTree} from './xml-tree-parser.js';
import {locateNamespace} from './node-queries.js';
import {replaceNode} from './node-replacement.js';
import {replaceAllNodes} from './node-replace-all.js';
import {characterDataString} from './node-text.js';
import {parseHTMLWithShadowRoots} from './dom-parsing.js';
import {parseHTMLTree} from './document-stream-parser.js';
import {needsHTMLTreeBuilder} from './html-insertion-modes.js';

const HTML = 'http://www.w3.org/1999/xhtml';
// A template's contents supply an insertion context for child-node parsing
// methods, without participating in shadow DOM event paths or rendering.
const templateHosts=new WeakMap();
const content=Object.getOwnPropertyDescriptor(HTMLTemplateElement.prototype,S.content);
Object.defineProperty(HTMLTemplateElement.prototype,S.content,{...content,get(){
  const fragment=content.get.call(this);
  if(!fragment.host)templateHosts.set(fragment,this);
  return fragment;
}});
export const templateForContent=fragment=>templateHosts.get(fragment);
// Ordinary DOM operations affect the template element's own children.
// The legacy tokenizer uses unchecked appends to populate its contents.
const templateAppend=HTMLTemplateElement.prototype[S.appendChild];
HTMLTemplateElement.prototype[S.appendChild]=function(node,unchecked=false){
  return unchecked?templateAppend.call(this,node,true):Element.prototype[S.appendChild].call(this,node);
};
for(const method of [S.insertBefore,S.removeChild,S.replaceChild])
  delete HTMLTemplateElement.prototype[method];
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const escapeAttribute = value => value.replace(/[&"<\t\r\n]/g, c => ({'&':'&amp;', '"':'&quot;', '<':'&lt;', '\t':'&#9;', '\r':'&#13;', '\n':'&#10;'}[c]));

const textContexts = new Set(['title', 'textarea', 'style', 'script', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext', 'noscript']);
const isTextContext = context => context.namespaceURI === HTML && textContexts.has(context.localName);

function xmlFragment(context, markup, fragment, Exception) {
  // XML fragment parsing inherits the DOM's in-scope namespaces, including
  // prefixes represented by element names without an explicit xmlns Attr.
  const prefixes = new Set(['']);
  for (let node = context; node?.nodeType === 1; node = node.parentElement) {
    if (node.prefix) prefixes.add(node.prefix);
    for (const attr of node.attributes) if (attr.namespaceURI === XMLNS)
      prefixes.add(attr.prefix === 'xmlns' ? attr.localName : '');
  }
  let declarations = '';
  for (const prefix of prefixes) {
    const namespace = locateNamespace(context, prefix || null);
    if (namespace !== null) declarations += ` xmlns${prefix ? ':' + prefix : ''}="${escapeAttribute(namespace)}"`;
  }
  const name = context.prefix ? `${context.prefix}:${context.localName}` : context.localName;
  const result = parseXMLTree(context.ownerDocument[S.window], `<${name}${declarations}>${markup}</${name}>`);
  const root = result.document?.documentElement;
  if (!result.valid || !root || result.document.childNodes.length !== 1)
    throw new Exception('The markup is not a well-formed XML fragment', 'SyntaxError');
  const children = root.namespaceURI === HTML && root.localName === 'template' ? root.content : root;
  while (children.firstChild) fragment.appendChild(children.firstChild);
}

/** Parse into detached nodes, using the insertion context without touching
 * its live children. Fragment scripts remain inert, like innerHTML scripts.
 * This shares the existing HTML/XML tree builders and their node factories. */
export function parseMarkupFragment(context, markup, {declarative = false, Exception = DOMException, sanitizer=null,registryContext=context,onScript=null} = {}) {
  // Template fragments are created in the inert contents document. Choosing
  // its registry only on insertion would already have run author constructors.
  const destination=context.namespaceURI===HTML&&context.localName==='template'?context.content:context;
  if(registryContext===context)registryContext=destination;
  const document = destination.ownerDocument, fragment = document.createDocumentFragment();
  if (!declarative && document.contentType !== 'text/html') {
    xmlFragment(context, markup, fragment, Exception);
    return fragment;
  }
  // Fragment tokenizer state depends on its context even before the first
  // token; the document parser normally enters these states from a start tag.
  if (isTextContext(context)) {
    let text = markup.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD');
    if (context.localName === 'title' || context.localName === 'textarea') text = XMLEncodeUtility.decodeHTMLEntities(text);
    if (text) fragment.appendChild(document.createTextNode(text));
    return fragment;
  }
  if (sanitizer || onScript || needsHTMLTreeBuilder(markup, context))
    return parseHTMLTree(document, markup, {context, declarative, sanitizer,registryContext,onScript});
  // A fragment parser needs the context's tag/namespace, not a DOM clone:
  // cloning would run a custom constructor and copy a potentially huge
  // clonable shadow tree even though this temporary root is never exposed.
  const options = {isTemplateDocumentFragment: context.namespaceURI === HTML && context.localName === 'template'};
  const constructor = options.isTemplateDocumentFragment ? 'HTMLTemplateElement'
    : context.namespaceURI === HTML && context.localName === 'html' ? 'HTMLHtmlElement' : 'Element';
  const temporary = NodeFactory.createNode(document, document[S.window][constructor]);
  for (const key of [S.tagName,S.localName,S.namespaceURI,S.prefix,S.ownerDocument]) temporary[key] = context[key];
  copyRegistryAssignment(registryContext, temporary);
  if (declarative) parseHTMLWithShadowRoots(document[S.window], markup, temporary, options);
  else new HTMLParser(document[S.window], options).parse(markup, temporary);
  const children = temporary.namespaceURI === HTML && temporary.localName === 'template' ? temporary.content : temporary;
  while (children.firstChild) fragment.appendChild(children.firstChild);
  return fragment;
}

/** The input is already converted, so a conversion callback may have moved
 * the receiver; read its current parent only after that callback finishes. */
export function replaceOuterHTML(element, markup, Exception=DOMException) {
  const parent = element.parentNode;
  if (!parent) return null;
  if (parent.nodeType === 9) throw new Exception('A document element cannot be replaced using outerHTML', 'NoModificationAllowedError');
  const context = parent.nodeType === 11 ? element.ownerDocument.createElementNS(HTML, 'body') : parent;
  const fragment = parseMarkupFragment(context, markup, {Exception});
  replaceNode(parent, fragment, element);
  return parent;
}

const outerHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'outerHTML');
Object.defineProperty(Element.prototype, 'outerHTML', {...outerHTML, set(value) {
  if (!(this instanceof Element)) throw new TypeError('Illegal invocation');
  replaceOuterHTML(this, characterDataString(value));
}});

for (const Type of [Element,HTMLTemplateElement,HTMLTitleElement]) {
  const innerHTML = Object.getOwnPropertyDescriptor(Type.prototype, 'innerHTML');
  Object.defineProperty(Type.prototype, 'innerHTML', {...innerHTML, set(value) {
    const source = value == null ? '' : String(value);
    if (this.ownerDocument.contentType === 'text/html' &&
      (isTextContext(this) || needsHTMLTreeBuilder(source, this))) {
      const target = Type === HTMLTemplateElement ? this.content : this;
      replaceAllNodes(target,parseMarkupFragment(this,source));
      return;
    }
    innerHTML.set.call(this, source);
  }});
}
