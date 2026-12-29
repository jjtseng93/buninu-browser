import './css-font-family.js';
import './css-border-properties.js';
import './css-border-pending.js';
import './css-border-radius.js';
import './css-box-shorthand.js';
import './css-background-size.js';
import './css-sizing-properties.js';
import './css-table-properties.js';
import './css-overflow.js';
import './css-opacity.js';
import './css-shapes.js';
import './css-flex-factors.js';
import './css-layout-keywords.js';
import './css-will-change.js';
import './css-text-properties.js';
import './css-animation-properties.js';
import './css-integer-properties.js';
import './form-validation-pattern.js';
import './form-reset.js';
import './form-association.js';
import './form-disabled-interaction.js';
import './label-associations.js';
import './select-options.js';
import './select-validity.js';
import './option-values.js';
import './text-control-length.js';
import './text-control-edit-state.js';
import './input-value-constraints.js';
import './input-value-api.js';
import './text-control-selection.js';
import './dom-collections.js';
import './dom-attributes.js';
import './element-clone.js';
import './html-attribute-reflection.js';
import './processing-instruction.js';
import './cdata-section.js';
import './node-text.js';
import './range-boundaries.js';
import './node-normalize.js';
import './markup-fragment.js';
import './id-queries.js';
import './node-document-transfer.js';
import './css-declaration-mutations.js';
import './css-text-parser.js';
import { makeLinksInert } from './inert-link.js';
import { installMutationObservers } from './mutation-observer.js';
import Window from "../../vendor/happy-dom/packages/happy-dom/src/window/Window.ts";
import * as PropertySymbol from "../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts";
import "./selector-pseudo-adapter.js";
import "./selector-class-adapter.js";
import "./svg-attribute-adapter.js";
import "./document-base.js";
import "./document-title.js";
import {parseHTMLWithShadowRoots,declarativeShadowDocuments} from './dom-parsing.js';
import {parseHTMLTree} from './document-stream-parser.js';
import {needsHTMLTreeBuilder} from './html-insertion-modes.js';
import {parseWithSelectedContent} from './selected-content.js';

const IMPLICIT_HEAD_ELEMENTS = new Set([
  "BASE", "BASEFONT", "BGSOUND", "LINK", "META", "NOFRAMES", "SCRIPT", "STYLE", "TEMPLATE", "TITLE",
]);

function buildDocument(window, document, source, options) {
  if(options?.declarative!==false)declarativeShadowDocuments.add(document);
  const implicit = options?.sanitizer || needsHTMLTreeBuilder(source) ? null : implicitHeadCount(source);
  if (implicit === null) {
    parseWithSelectedContent(document, () => parseHTMLTree(document, source, options));
  } else {
    parseHTMLWithShadowRoots(window, source, document);
    normalizeImplicitHead(document, implicit);
  }
}

/**
 * Creates an inert Happy DOM document from an HTML response.
 *
 * Page JavaScript and subresource loading stay disabled here. They belong to
 * the renderer scheduler and network service rather than the tree builder.
 */
export function parseHTMLDocument(html, url = "about:blank", referrer = "") {
  const window = createInertWindow(url);
  window.document[PropertySymbol.referrer] = referrer;

  buildDocument(window, window.document, String(html));
  return { window, document: window.document };
}

/** A detached HTML parser document shares the inert window's factories but
 * has no browsing context or script execution, including declarative roots. */
export function parseDetachedHTMLDocument(window, html, options) {
  const document = new window.HTMLDocument();
  buildDocument(window, document, html, options);
  return document;
}

/** An isolated parser context: no script execution, resource loads or page custom elements. */
export function createInertWindow(url = "about:blank") {
  const window = new Window({
    url,
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      enableImageFileLoading: false,
      // This DOM is only the tree builder. Link activation must not change
      // its URL before our controller commits a navigation (downloads never
      // commit). Otherwise later #links resolve against the download URL.
      navigation: { disableFallbackToSetURL: true },
    },
  });
  installMutationObservers(window);
  makeLinksInert(window);
  return window;
}

/**
 * How many leading metadata elements belong in the implicit head: with no
 * <head> tag, those before an explicit <body> tag (all of them without one).
 * With a <head> tag Happy DOM places them itself. Comments and the contents
 * of raw-text elements are skipped so that text in them is not counted.
 */
function implicitHeadCount(html) {
  const source = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|textarea|title|template|noframes)\b([^>]*)>[\s\S]*?<\/\1\s*>/gi, "<$1$2></$1>");
  const boundary = source.search(/<(?:head|body)[\s>\/]/i);
  if (boundary < 0) return Infinity;
  const count = (source.slice(0, boundary).match(/<(base|basefont|bgsound|link|meta|noframes|script|style|template|title)\b/gi) ?? []).length;
  // Once metadata has started an implicit head, a later explicit <head>
  // token is ignored. Let the tree builder handle both its children and
  // the real end of the head in parser order.
  if (count && source.slice(boundary,boundary+5).toLowerCase() === '<head') return null;
  return count;
}

/**
 * Happy DOM 20's parser places metadata in body when source omits explicit
 * head/body tags. HTML's "before head" and "in head" insertion modes instead
 * put leading metadata elements into the implicit head; once the <body> tag
 * has been seen, metadata stays in body (`limit` counts those before it).
 */
function normalizeImplicitHead(document, limit) {
  const { head, body } = document;
  if (!head || !body || limit <= 0) return;

  let moved = 0;
  let bodyContentStarted = false;
  for (const node of [...body.childNodes]) {
    if (moved >= limit) break;
    if (!bodyContentStarted && node.nodeType === 3) {
      // ASCII whitespace is consumed in the head, even when the tokenizer
      // delivered it and the first body characters as one text node.
      const start=node.data.search(/[^\t\n\f\r ]/);
      if(start<0){node.remove();continue;}
      if(start>0)node.deleteData(0,start);
    }
    if (node.nodeType === 8) continue;
    if (!bodyContentStarted && node.nodeType === 1 && IMPLICIT_HEAD_ELEMENTS.has(node.tagName)) {
      head.appendChild(node);
      moved++;
      continue;
    }
    bodyContentStarted = true;
  }
}
