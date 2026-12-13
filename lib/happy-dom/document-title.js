import Document from "../../vendor/happy-dom/packages/happy-dom/src/nodes/document/Document.ts";
import ParentNodeUtility from "../../vendor/happy-dom/packages/happy-dom/src/nodes/parent-node/ParentNodeUtility.ts";
import {elementArray} from "../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts";

const html = "http://www.w3.org/1999/xhtml";
const svg = "http://www.w3.org/2000/svg";
const svgRoot = root => root?.localName === "svg" && root.namespaceURI === svg;
const normalized = new WeakMap();

function titleElement(document, root) {
  if (!root) return null;
  if (svgRoot(root)) {
    return root[elementArray].find(child => child.localName === "title" && child.namespaceURI === svg);
  }
  // Retain the parser's cached first-tag lookup for ordinary HTML documents.
  if (document.contentType === "text/html") {
    const first = ParentNodeUtility.getElementByTagName(document, "title");
    if (!first || first.namespaceURI === html) return first;
  }
  return Array.from(document.querySelectorAll("title")).find(element => element.namespaceURI === html);
}

Object.defineProperty(Document.prototype, "title", {
  configurable:true,
  get() {
    const root = this.documentElement;
    const element = titleElement(this, root);
    if (!element) return "";
    // HTML counts direct text children, SVG includes descendant text. Only
    // collapse ASCII whitespace on read, leaving the underlying text intact.
    const text = svgRoot(root) ? element.textContent : element.text;
    const previous = normalized.get(element);
    if (previous?.text === text) return previous.value;
    const value = text.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
    normalized.set(element, {text, value});
    return value;
  },
  set(value) {
    const root = this.documentElement;
    if (!root) return;
    let element = titleElement(this, root);
    if (!element) {
      if (svgRoot(root)) {
        element = this.createElementNS(svg, "title");
        root.insertBefore(element, root.firstChild);
      } else {
        const head = this.head;
        if (!head) return;
        element = this.createElementNS(html, "title");
        head.appendChild(element);
      }
    }
    element.textContent = value;
  },
});
