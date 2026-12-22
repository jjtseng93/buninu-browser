import {documentEncoding} from '../document-encoding.js';
import {parseDocumentURL,encodeURLQuery} from '../legacy-encoding.js';
import Node from "../../vendor/happy-dom/packages/happy-dom/src/nodes/node/Node.ts";
import Document from "../../vendor/happy-dom/packages/happy-dom/src/nodes/document/Document.ts";
import HTMLBaseElement from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-base-element/HTMLBaseElement.ts";
import HTMLHyperlinkElementUtility from "../../vendor/happy-dom/packages/happy-dom/src/nodes/html-hyperlink-element/HTMLHyperlinkElementUtility.ts";
import * as PropertySymbol from "../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts";

// HTML document tree accessors only inspect immediate children of the HTML
// root. Descendant searches would also register cache dependencies inside head.
function htmlRootChild(document, name) {
  const html = "http://www.w3.org/1999/xhtml";
  const root = document.documentElement;
  if (root?.localName !== "html" || root.namespaceURI !== html) return null;
  for (const child of root[PropertySymbol.elementArray]) {
    if (child.namespaceURI === html && (child.localName === name ||
      (name === "body" && child.localName === "frameset"))) return child;
  }
  return null;
}

for (const name of ["head", "body"]) {
  Object.defineProperty(Document.prototype, name, {
    configurable: true, get() { return htmlRootChild(this, name); },
  });
}

// Happy DOM reads baseURI on every attribute set, so the parser looked up
// `base[href]` once per attribute: a whole-document scan each time when there
// is no base. The first base[href] of each document is cached until one of
// that document's <base> elements is connected, disconnected or has an
// attribute changed. An adopted <base> disconnects from its old document
// first, so both documents are invalidated.
const baseCache = new WeakMap();
{
  const prototype = HTMLBaseElement.prototype;
  const inherited = Object.getPrototypeOf(prototype);
  for (const symbol of [PropertySymbol.connectedToDocument, PropertySymbol.disconnectedFromDocument,
    PropertySymbol.onSetAttribute, PropertySymbol.onRemoveAttribute]) {
    prototype[symbol] = function(...args) {
      baseCache.delete(this[PropertySymbol.ownerDocument]);
      return inherited[symbol].apply(this, args);
    };
  }
}

function firstBase(document) {
  if (baseCache.has(document)) return baseCache.get(document);
  const base = document.querySelector?.("base[href]") ?? null;
  baseCache.set(document, base);
  return base;
}

// about:blank and srcdoc retain a snapshot of the initiator's base URL.
// This is independent of their displayed URL, security origin and referrer.
const inheritedBases = new WeakMap();
export function setInheritedBase(document, url) {
  if (url) inheritedBases.set(document, url);
}
export function fallbackBaseURL(document) {
  return inheritedBases.get(document) ?? document?.URL ?? "about:blank";
}

/** HTML document base URL, shared by the inert DOM and its page bindings. */
export function documentBaseURL(node) {
  const document = node?.nodeType === 9 ? node : node?.ownerDocument;
  const fallback = fallbackBaseURL(document);
  const base = document ? firstBase(document) : null;
  if (!base) return fallback;
  try {
    const url = new URL(base.getAttribute("href"), fallback);
    return url.protocol === "data:" || url.protocol === "javascript:" ? fallback : url.href;
  } catch { return fallback; }
}

// Happy DOM selects the first <base>, including ones with only a target.
// Correcting both accessors keeps native URL attributes and renderer loads
// on the same base, without modifying the vendored implementation.
for (const prototype of [Node.prototype, Document.prototype]) {
  Object.defineProperty(prototype, "baseURI", {
    configurable: true, get() { return documentBaseURL(this); },
  });
}

// Hyperlink component accessors use this shared method, so pathname/search
// setters and origin/hash getters resolve consistently with href itself.
HTMLHyperlinkElementUtility.prototype.getHref = function () {
  const value = this.element.getAttribute("href");
  if (value === null) return "";
  try { return parseDocumentURL(value, documentBaseURL(this.element), documentEncoding(this.element.ownerDocument)).href; }
  catch { return value; }
};

const nativeSetSearch=HTMLHyperlinkElementUtility.prototype.setSearch;
HTMLHyperlinkElementUtility.prototype.setSearch=function(value){
  const encoding=documentEncoding(this.element.ownerDocument);
  if(encoding==='UTF-8'||encoding==='utf-8')return nativeSetSearch.call(this,value);
  let url;try{url=new URL(this.getHref());}catch{return;}
  if(!['http:','https:','ftp:','file:'].includes(url.protocol))return nativeSetSearch.call(this,value);
  const search=String(value);
  url.search=search===''?'':'?'+encodeURLQuery((search[0]==='?'?search.slice(1):search).replace(/[\t\r\n]/g,''),encoding);
  this.element.setAttribute('href',url.href);
};
