import {editorValue} from '../happy-dom/text-control-edit-state.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {listInteger} from '../happy-dom/list-attributes.js';
import {isPopoverOpen, topLayer} from '../renderer/popovers.js';
import {hasAutoSizes} from '../renderer/responsive-images.js';
import {currentImageState} from '../renderer/image-loading.js';
import {isFullscreenElement} from '../renderer/fullscreen-state.js';
import {modalDialogs} from '../renderer/modal-dialogs.js';
import {formatCounter} from '../style/counter-format.js';
import {counterEntries} from '../style/counter-values.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {automaticQuotes} from '../style/locale-quotes.js';
import { extractSvg } from "./svg.js";
import { optionDisplayLabel } from '../happy-dom/option-values.js';
import { selectDisplaySize } from '../happy-dom/select-options.js';
import { selectPicker } from '../happy-dom/select-picker-state.js';
import { computeElementStyle, controlKind } from "../style/computed-style.js";

import {textInputSelection} from '../renderer/text-input-paint.js';
import {xmlPresentation} from './xml-presentation.js';
import {renderedChildren} from '../happy-dom/shadow-tree.js';

const PLACEHOLDER_COLOR = "rgba(117, 117, 117, 1)";
const CHECKED_COLOR = "rgba(0, 117, 255, 1)";
function checkedMarkColor(accent) {
  const white = "rgba(255, 255, 255, 1)";
  if (accent === CHECKED_COLOR) return white;
  const [r, g, b] = Bun.color(accent, "[rgb]");
  const linear = byte => byte <= 10 ? byte / 3294.6 : ((byte / 255 + 0.055) / 1.055) ** 2.4;
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return luminance > 0.179 ? "rgba(0, 0, 0, 1)" : white;
}

const ANONYMOUS_IMAGE = Object.freeze({tagName:'IMG',getAttribute:()=>null,getAttributeNS:()=>null,hasAttribute:()=>false});
const DEFAULT_SUMMARY = Object.freeze({ tagName: "SUMMARY", getAttribute: () => null, hasAttribute: () => false });
const XML_SOURCE_STYLE = computeElementStyle({tagName:'PRE',hasAttribute:()=>false,getAttribute:()=>null,
  getAttributeNS:(_namespace,name)=>name==='style'?'display:block;margin:8px;font:13px monospace;white-space:pre-wrap;overflow-wrap:anywhere;color:black':null});
const CONTENTS_HIDDEN_ELEMENTS = new Set(["BR", "IMG", "CANVAS", "VIDEO", "AUDIO", "IFRAME", "OBJECT", "EMBED", "INPUT", "TEXTAREA", "SELECT"]);
const HTML_METADATA = new Set([
  "base",
  "basefont",
  "bgsound",
  "head",
  "link",
  "meta",
  "noframes",
  "script",
  "style",
  "noscript",
  "template",
  "title",
]);

const SVG_METADATA = new Set(["script", "style", "title", "desc", "defs"]);

const BLOCK_ELEMENTS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "DIV", "DL", "FIELDSET",
  "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6",
  "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "UL",
]);

/**
 * Builds the engine-owned render representation from the authoritative DOM.
 * IDs remain stable when the same DOM node appears in a later generation.
 */
export class RenderTreeBuilder {
  #measureText;
  constructor(measureText = null) { this.#measureText = measureText; }
  #ids = new WeakMap();
  #previous = new WeakMap();
  #pseudoKeys = new WeakMap();
  #placeholderStyles = new WeakMap();
  #quoteDepth = 0;
  #counters = null;
  #flowEvents = 0;
  #stableBranches = new WeakSet();

  #applyCounters(style) {
    if (!style || (style.counterReset === "none" && style.counterIncrement === "none" && style.counterSet === "none")) return;
    this.#flowEvents++;
    for (const key of ["counterReset","counterIncrement","counterSet"]) {
      const text = style[key];
      if (!text || text === "none") continue;
      this.#counters ??= new Map();
      for (const {name,value} of counterEntries(parseCSSComponentValues(text).tokens, 0)) {
        let entry = this.#counters.get(name);
        if (!entry || key === "counterReset") {
          // A sibling reset replaces the counter at this level. A descendant
          // reset nests a fresh counter and retains the outer value for counters().
          const outer = entry?.scope === this.#counters ? entry.outer : entry;
          entry = {value:0, scope:this.#counters, outer};
          this.#counters.set(name,entry);
        }
        if (key === "counterIncrement") entry.value += value;
        else entry.value = value;
      }
    }
  }
  #nextId = 1;
  #generation = 0;
  #xmlPresentations = new WeakMap();
  #measureDetails;
  #contentResource;
  #imageAltText;

  build(document, styleEngine = null, resources = null, {xmlRevision,styledXML=false,reuse=null,measureDetails=null,contentResource=null,imageAltText=null} = {}) {
    this.#measureDetails = measureDetails;
    this.#contentResource = contentResource;
    this.#imageAltText = imageAltText;
    this.#counters = null;
    this.#quoteDepth = 0;
    this.#flowEvents = 0;
    const nodesById = new Map();
    const body = document.body;
    let root;
    if (body) root = this.#element(body, nodesById, true, styleEngine, resources, false, reuse);
    else if (document.contentType !== 'text/html') {
      let cached = this.#xmlPresentations.get(document);
      if (xmlRevision === undefined || cached?.revision !== xmlRevision || cached?.styled !== styledXML) {
        cached = {revision:xmlRevision,styled:styledXML,presentation:xmlPresentation(document,styledXML),textKey:cached?.textKey??{}};
        this.#xmlPresentations.set(document,cached);
      }
      if (cached.presentation.rendered && document.documentElement) root = this.#element(document.documentElement,nodesById,true,styleEngine,resources);
      else {
        const text = this.#node(document,'text',nodesById,{text:cached.presentation.text,style:XML_SOURCE_STYLE,pseudo:'xml-source',children:[]},cached.textKey);
        root = this.#node(document,'root',nodesById,{tagName:null,style:XML_SOURCE_STYLE,pseudo:'xml-source',children:[text]});
      }
    } else root = this.#node(document, "root", nodesById, { tagName: null, children: [] });
    // DOM scripts can append visible elements directly to <html>, outside
    // <body> (for example casty's fixed-position click marker). Include those
    // siblings without changing the body's established root layout.
    if (body && document.documentElement) {
      const siblings = [...document.documentElement.children]
        .filter((element) => element !== body && element.tagName !== "HEAD")
        .map((element) => this.#element(element, nodesById, false, styleEngine, resources, false, reuse))
        .filter(Boolean);
      if (siblings.length) {
        root = Object.freeze({ ...root, children: Object.freeze([...root.children, ...siblings]) });
        nodesById.set(root.id, root);
      }
    }

    const modals=topLayer(document);
    if (modals.length && root) {
      const children=[...root.children];
      const picker=selectPicker(document);
      for(const node of modals){
        if (node === body || node === document.documentElement) continue;
        const layer=node===picker ? this.#picker(picker,nodesById,styleEngine,resources)
          : this.#element(node,nodesById,false,styleEngine,resources,true);
        if(layer)children.push(layer);
      }
      root=Object.freeze({...root,children:Object.freeze(children)});
      nodesById.set(root.id,root);
    }
    return Object.freeze({
      generation: ++this.#generation,
      rootFontSize: document.documentElement && styleEngine?.get(document.documentElement)?.fontSize,
      root,
      nodesById,
    });
  }

  #picker(picker, nodesById, styleEngine, resources) {
    const {select} = picker;
    const style = styleEngine?.getPseudo(select, 'picker(select)');
    if (!style || style.display === 'none' || !nodesById.has(this.#ids.get(select))) return null;
    const children = [];
    for (const child of select.children) {
      if (child === select.firstElementChild && child.tagName === 'BUTTON') continue;
      const box = this.#element(child,nodesById,false,styleEngine,resources);
      if (box) children.push(box);
    }
    return this.#node(select,boxType(style),nodesById,{
      tagName:'::picker(select)',pseudo:'picker(select)',picker,style,children,
    },picker);
  }

  /** A native value/selection edit with no other invalidation replaces only
   * the control's synthetic children and its immutable path to the root. */
  updateTextControl(tree, element, styleEngine) {
    const old = this.#previous.get(element);
    if (!old || tree.nodesById.get(old.id) !== old || old.style !== styleEngine.get(element)) return null;
    const kind = controlKind(element);
    if (kind !== "text" && kind !== "textarea") return null;
    const path = [];
    for (let node = old; node !== tree.root;) {
      const parent = this.#previous.get(node.domNode.parentElement);
      if (!parent || tree.nodesById.get(parent.id) !== parent) return null;
      const index = parent.children.indexOf(node);
      if (index < 0) return null;
      path.push({parent,index});
      node = parent;
    }

    const replacement = new Map();
    let root = this.#control(element,kind,old.style,replacement,styleEngine);
    if (root === old) return tree;
    const removed = new Map();
    indexBranch(old,removed);
    // Preserve the post-order enumeration of the full builder, including
    // selection spans that can be inserted or removed by this edit.
    const nodesById = new Map();
    for (const [id,node] of tree.nodesById) {
      if (id === old.id) {
        for (const [newId, child] of replacement) nodesById.set(newId, child);
      } else if (!removed.has(id)) nodesById.set(id, node);
    }
    for (const {parent,index} of path) {
      const children = parent.children.slice();
      children[index] = root;
      root = Object.freeze({...parent,children:Object.freeze(children)});
      nodesById.set(root.id,root);
      this.#previous.set(root.domNode,root);
    }
    return Object.freeze({...tree,root,nodesById,generation:++this.#generation});
  }

  /** Validate an input target against the current tree without walking
   * layout boxes. Retained ids also exist for elements hidden since a hit. */
  hasRenderedElement(tree, element) {
    const node=tree?.nodesById.get(this.#ids.get(element));
    return node?.domNode===element&&node.type!=='contents'&&node.style?.display!=='contents';
  }

  #id(domNode) {
    let id = this.#ids.get(domNode);
    if (id === undefined) {
      id = this.#nextId++;
      this.#ids.set(domNode, id);
    }
    return id;
  }

  #node(domNode, type, nodesById, properties, idKey = domNode) {
    const previous = this.#previous.get(idKey);
    if (previous && sameNodeProperties(previous, type, properties)) {
      nodesById.set(previous.id, previous);
      return previous;
    }
    return this.#publish(domNode, type, nodesById, properties, idKey);
  }

  #publish(domNode, type, nodesById, properties, idKey) {
    // Callers build private child arrays. Freeze only arrays that will be
    // published; unchanged nodes already retain their frozen children.
    Object.freeze(properties.children);
    const node = Object.freeze({
      id: this.#id(idKey),
      type,
      domNode,
      ...properties,
    });
    this.#previous.set(idKey, node);
    nodesById.set(node.id, node);
    return node;
  }

  /**
   * Form controls show their current state, not their DOM children: a
   * textarea or text input its value (or placeholder), a select its selected
   * option, an input button its label, and a checked checkbox or radio a mark.
   */
  #control(element, control, style, nodesById, styleEngine) {
    let keys = this.#pseudoKeys.get(element);
    if (!keys) this.#pseudoKeys.set(element, keys = { before: {}, after: {}, beforeText: {}, afterText: {} });
    keys.value ??= {};
    const controlType=boxType(style)==="inline"?"inline-block":boxType(style);
    // Text and choice fields paint their contents as ordinary text nodes,
    // but still have compressible intrinsic widths. A button's label sizes it.
    const compressible = control === "text" || control === "textarea" || control === "select" ||
      control === "range" || control === "file";
    let boxStyle = style;
    let text = "";
    let textStyle = style;
    if (control === "checkbox" || control === "radio") {
      const mixed=control==="checkbox" && element.indeterminate;
      if ((element.checked || mixed) && style.appearance !== "none") {
        const accent = actuallyDisabled(element) ? "rgba(170, 170, 170, 1)" : style.accentColor === "currentcolor" ? style.color
          : !style.accentColor || style.accentColor === "auto" ? CHECKED_COLOR : style.accentColor;
        boxStyle = Object.freeze({
          ...style,
          backgroundColor: accent,
          borderColors: Object.freeze([accent, accent, accent, accent]),
          color: actuallyDisabled(element) ? "rgba(255, 255, 255, 1)" : checkedMarkColor(accent),
          fontSize: 10,
          fontWeight: 700,
          lineHeight: 11,
          lineHeightFactor: null,
          textAlign: "center",
          whiteSpace: "pre",
        });
        textStyle = boxStyle;
        // Paint radio rings from the final box, independent of font metrics.
        text = mixed ? "−" : control === "checkbox" ? "✓" : "";
      }
    } else if (control === "select") {
      const option = element.selectedOptions?.[0];
      const button = style.baseSelect && element.firstElementChild?.tagName === 'BUTTON' && element.firstElementChild;
      text = (button ? button.textContent.trim() : option ? optionDisplayLabel(option) : '') + (style.appearance === 'none' ? '' : ' ▾');
    } else if (control === "range" || control === "color") {
      // The display list paints these against the final border box.
      text = "";
    } else if (control === "file") {
      const files=element.files;
      const label=files?.length>1 ? files.length+" files" : files?.[0]?.name || "No file chosen";
      const caption=element.multiple?" Choose Files  ":" Choose File  ";
      const button=styleEngine?.getPseudo?.(element,"file-selector-button");
      if(button){
        const children=[];
        if(button.display!=='none'){
          keys.fileButton??={};
          children.push(this.#node(element,"text",nodesById,{text:caption,style:button,pseudo:"file-selector-button",children:[]},keys.fileButton));
        }
        children.push(this.#node(element,"text",nodesById,{text:label,style:textStyle,pseudo:"value",children:[]},keys.value));
        return this.#node(element,controlType,nodesById,{tagName:element.tagName,style:boxStyle,compressible,children});
      }
      text=caption+label;
    } else if (["date","time","month","week","datetime-local"].includes(control)) {
      text=element.value || {date:"yyyy-mm-dd",time:"--:--",month:"yyyy-mm",week:"yyyy-W--","datetime-local":"yyyy-mm-dd  --:--"}[control];
      if(control==="datetime-local")text=text.replace("T"," ");
    } else if (control === "image") {
      text = element.getAttribute("alt") || "Submit";
    } else if (control === "button") {
      const type = String(element.getAttribute("type") ?? "").toLowerCase();
      text = element.getAttribute("value") ?? ({ submit: "Submit", reset: "Reset" }[type] || "");
    } else {
      const value = String(editorValue(element) ?? "");
      const type = String(element.getAttribute("type") ?? "text").toLowerCase();
      text = type === "password" ? "•".repeat([...value].length) : value;
      if (!text && element.getAttribute("placeholder")) {
        text = element.getAttribute("placeholder");
        textStyle = styleEngine?.getPseudo?.(element,"placeholder") ?? this.#placeholderStyles.get(style);
        if (!textStyle) {
          textStyle = Object.freeze({ ...style, color: PLACEHOLDER_COLOR });
          if (Object.isFrozen(style)) this.#placeholderStyles.set(style, textStyle);
        }
      }
    }

    if (control === "text" || control === "textarea") {
      const selected = textInputSelection(element, text, textStyle, (part, type, properties, domNode) => {
        keys.inputSelection ??= {};
        keys.inputSelection[part] ??= {};
        return this.#node(domNode, type, nodesById, properties, keys.inputSelection[part]);
      }, styleEngine, style, this.#measureText);
      if (selected) return this.#node(element, controlType, nodesById, {
        tagName: element.tagName, style: boxStyle, compressible, children: selected,
      });
    }

    const children = text
      ? [this.#node(element, "text", nodesById, { text, style: textStyle, pseudo: "value", children: [] }, keys.value)]
      : [];
    return this.#node(element, controlType, nodesById, {
      tagName: element.tagName,
      style: boxStyle,
      compressible,
      children,
    });
  }

  // CSS Generated Content §2. A single image replaces the contents,
  // keeping the element as the hit-test and paint attribution target.
  #replacement(element, style, nodesById, pseudo, key) {
    const image = style.contentImage;
    return this.#node(element, "image", nodesById, {
      tagName: image.includes("url(") ? "IMG" : "::image",
      pseudo, style, generatedImage:true,
      resource: this.#contentResource?.(image) ?? null,
      children: [],
    }, key);
  }

  /**
   * ::before/::after boxes. They belong to the originating element for hit
   * testing (domNode) but take stable IDs from per-element pseudo keys.
   */
  #pseudo(element, pseudo, style, nodesById) {
    if (!style) return null;
    let keys = this.#pseudoKeys.get(element);
    if (!keys) this.#pseudoKeys.set(element, keys = { before: {}, after: {}, beforeText: {}, afterText: {} });
    this.#applyCounters(style);
    if (style.contentImage) {
      if (!style.contentImage.includes('url(')) return this.#replacement(element, style, nodesById, pseudo, keys[pseudo]);
      // A URL in a pseudo-element's content list creates an anonymous
      // inline image. Explicit sizing belongs to the enclosing pseudo box.
      const childStyle=Object.freeze({...computeElementStyle(ANONYMOUS_IMAGE,style),contentImage:style.contentImage});
      const child=this.#replacement(element,childStyle,nodesById,pseudo,keys[pseudo+'Text']);
      return this.#node(element,boxType(style),nodesById,{
        tagName:'::'+pseudo,pseudo,style,children:[child],
      },keys[pseudo]);
    }
    const text = Array.isArray(style.content) ? style.content.map(part=>{
      if (typeof part === "string") return part;
      this.#flowEvents++;
      if (part.counter !== undefined) {
        let entry = this.#counters?.get(part.counter);
        if (!entry || part.separator === undefined) return formatCounter(part.format, entry?.value ?? 0);
        const levels = [];
        for (; entry; entry = entry.outer) levels.push(formatCounter(part.format, entry.value));
        return levels.reverse().join(part.separator);
      }
      const open = part.quote.endsWith("open-quote");
      if (!open && this.#quoteDepth === 0) return "";
      const depth = open ? this.#quoteDepth++ : --this.#quoteDepth;
      if (part.quote.startsWith("no-") || style.quotes === "none") return "";
      const pairs = Array.isArray(style.quotes) ? style.quotes : automaticQuotes(element);
      return pairs[Math.min(depth, pairs.length / 2 - 1) * 2 + (open ? 0 : 1)];
    }).join("") : style.content;
    const children = text
      ? [this.#node(element, "text", nodesById, {
        // Generated text shares the element for event targeting, but
        // cannot stand in for its principal box in the geometry index.
        text, pseudo,
        style,
        children: [],
      }, keys[`${pseudo}Text`])]
      : [];
    return this.#node(element, boxType(style), nodesById, {
      tagName: `::${pseudo}`,
      pseudo,
      style,
      children,
    }, keys[pseudo]);
  }

  #element(element, nodesById, isRoot = false, styleEngine = null, resources = null, modalLayer = false, reuse = null, ordinal = undefined) {
    if (!modalLayer && !isRoot && (isFullscreenElement(element) || isPopoverOpen(element) || element.localName==='dialog' && modalDialogs(element.ownerDocument).includes(element)))return null;
    let style = styleEngine?.get(element) ?? null;
    if(modalLayer && style)style={...style,backdrop:styleEngine.getPseudo(element,'backdrop'),position:style.position==='absolute'?'absolute':'fixed'};
    if (!isRoot && (style?.display === "none"
      || element.namespaceURI === "http://www.w3.org/1999/xhtml" && HTML_METADATA.has(element.localName)
      || element.namespaceURI === "http://www.w3.org/2000/svg" && SVG_METADATA.has(element.localName)
      || !style && element.hasAttribute("hidden"))) return null;
    if (style?.display === "contents" && CONTENTS_HIDDEN_ELEMENTS.has(element.tagName)) return null;
    if (reuse?.inserted.has(element)) reuse = null;
    const previous = this.#previous.get(element);
    if (reuse && !reuse.dirty.has(element) && previous?.style === style && previous.ordinal === ordinal &&
        (isRoot ? previous.type === "root" : previous.type !== "root") &&
        reuse.tree.nodesById.get(previous.id) === previous && this.#stableBranches.has(previous)) {
      indexBranch(previous, nodesById);
      return previous;
    }
    const flowEvents = this.#flowEvents;
    this.#applyCounters(style);
    if (!isRoot && style?.contentImage && style.display !== "contents")
      return this.#replacement(element, style, nodesById);
    if (element.tagName === "BR") {
      return this.#node(element, "line-break", nodesById, {
        tagName: "BR",
        style,
        children: [],
      });
    }
    if (element.namespaceURI === MATHML_NAMESPACE && element.localName === "math") {
      // MathML is laid out as one box by lib/layout/mathml.js: inline math is an atomic
      // inline, display="block" (or display: block) a block centred in its container.
      const block = String(element.getAttribute("display") ?? "").toLowerCase() === "block" || style?.display === "block";
      return this.#node(element, block ? "math-block" : "math", nodesById, {
        tagName: "math",
        style,
        ...mathProperties(element),
        children: this.#mathChildren(element, nodesById, styleEngine),
      });
    }
    if (element.localName === "svg" && element.namespaceURI === 'http://www.w3.org/2000/svg') {
      // Inline SVG is a replaced element; its shapes are drawn into its box.
      const svg = extractSvg(element, style?.color ?? "rgba(0, 0, 0, 1)", styleEngine, { domGeometry:true, resources, fontSize: style?.fontSize,
        overflowVisible: style?.overflowX === "visible" && style?.overflowY === "visible" });
      const [, , viewWidth, viewHeight] = svg.viewBox ?? [];
      return this.#node(element, "image", nodesById, {
        tagName: "SVG",
        style,
        resource: null,
        svg,
        // Sizes the svg element states; without them it fills its container
        // (width 100%), keeping its viewBox's ratio (see imageDimensions).
        widthAttribute: svg.width ?? null,
        heightAttribute: svg.height ?? null,
        svgRatio: viewWidth && viewHeight ? viewWidth / viewHeight : null,
        children: [],
      });
    }
    // Audio is a 300x32 player (painted like video's controls) with the
    // controls attribute, and not rendered without it (HTML §4.8.11.13).
    if (element.tagName === "AUDIO") {
      if (!element.hasAttribute("controls")) return null;
      return this.#node(element, "image", nodesById, {
        tagName: "AUDIO",
        style,
        resource: resources?.get(element) ?? null,
        widthAttribute: positiveDimension(element.getAttributeNS(null, "width")) ?? 300,
        heightAttribute: 32,
        children: [],
      });
    }
    // An iframe shows its document's latest frame (the resource), at the
    // default object size unless sized (HTML §15.4.2: 300x150).
    const embed = (element.tagName==='OBJECT'||element.tagName==='EMBED')&&resources?.get(element)?.embedded;
    if (element.tagName === "IFRAME" || element.tagName === "FRAME" || embed ||
        element.tagName==='EMBED'&&element.hasAttribute('src')) {
      return this.#node(element, "image", nodesById, {
        tagName: embed==='image'?'IMG':"IFRAME",
        style,
        resource: resources?.get(element) ?? null,
        widthAttribute: positiveDimension(element.getAttributeNS(null, "width")),
        heightAttribute: positiveDimension(element.getAttributeNS(null, "height")),
        children: [],
      });
    }
    // A missing or broken image represents its alternative text. Keep the
    // image as its own inline box and expose no synthetic nodes to the DOM.
    if (element.tagName === "IMG" && !resources?.get(element)) {
      const alt=this.#imageAltText?.(element);
      if (alt) {
        let keys=this.#pseudoKeys.get(element);
        if (!keys) this.#pseudoKeys.set(element,keys={before:{},after:{},beforeText:{},afterText:{}});
        keys.alt ??= {};
        const text=this.#node(element,'text',nodesById,{text:alt,style,pseudo:'alt',children:[]},keys.alt);
        const fixed=style?.display==='inline' && style.width!=='auto' && style.height!=='auto';
        return this.#node(element,fixed?'inline-block':boxType(style),nodesById,{tagName:'IMG',style,children:[text]});
      }
    }
    // While an image button's request is pending, avoid painting a
    // transient text label before its image becomes available.
    const imageButton=element.tagName==='INPUT' && element.type==='image' &&
      (resources?.get(element) || element.getAttribute('src') && !currentImageState(element)?.complete);
    if (imageButton || element.tagName === "IMG" || element.tagName === "VIDEO" || element.tagName === "CANVAS") {
      const resource=resources?.get(element);
      return this.#node(element, "image", nodesById, {
        tagName: element.tagName,
        style,
        resource: resource?.poster ?? resource ?? null,
        autoImageSize: hasAutoSizes(element),
        emptyImageSource: element.tagName === "IMG" && element.getAttributeNS(null, "src") === "" &&
          !element.getAttributeNS(null, "srcset") && !element.getAttributeNS(null, "alt"),
        widthAttribute: element.tagName === "CANVAS" ? element.width : positiveDimension(element.getAttributeNS(null, "width")),
        heightAttribute: element.tagName === "CANVAS" ? element.height : positiveDimension(element.getAttributeNS(null, "height")),
        children: [],
      });
    }

    const control = style ? controlKind(element) : null;
    const listBox = control === 'select' && selectDisplaySize(element) > 1;
    if (listBox) {
      if (style.height === 'auto') {
        const row = Math.max(style.lineHeight ?? style.fontSize * 1.2, style.baseSelect ? 24 : 0);
        const height = row * Math.min(selectDisplaySize(element), 10000);
        style = Object.freeze({...style,height});
      }
    } else if (control && control !== "button" || (control === "button" && element.tagName === "INPUT")) {
      return this.#control(element, control, style, nodesById, styleEngine);
    }
    if (element.tagName === 'OPTION' && style && !style.baseSelect) {
      // Native listboxes use the option's label, including the label
      // attribute, and show a selection highlight on the current value.
      let keys = this.#pseudoKeys.get(element);
      if (!keys) this.#pseudoKeys.set(element, keys = {value:{}});
      keys.value ??= {};
      if (element.selected) style = Object.freeze({...style,
        backgroundColor:CHECKED_COLOR, color:'rgba(255, 255, 255, 1)'});
      const text = optionDisplayLabel(element) || '\u00a0';
      return this.#node(element,boxType(style),nodesById,{tagName:'OPTION',style,
        children:[this.#node(element,'text',nodesById,{text,style,pseudo:'value',children:[]},keys.value)]});
    }

    const type = isRoot ? "root" : boxType(style, element.tagName);
    // Non-atomic inline boxes, display:contents and internal table tracks
    // cannot contain layout. Their descendants still participate normally.
    if (style?.contentVisibility === "hidden" && style.display !== "inline"
      && (type === "root" || type === "block" || type === "inline-block" || type === "flex"
        || type === "inline-flex" || type === "grid" || type === "inline-grid"
        || type === "table" || type === "inline-table" || type === "table-cell" || type === "table-caption")) {
      return this.#node(element, type, nodesById, {tagName: element.tagName, style, children: []});
    }
    const quoteDepth = this.#quoteDepth;
    const parentCounters = this.#counters;
    const scoped = style?.contain === "strict" || style?.contain === "content" || style?.contain?.includes("style");
    if (parentCounters) this.#counters = scoped
      ? new Map(Array.from(parentCounters, ([name,entry])=>[name,{...entry}])) : new Map(parentCounters);
    const children = [];
    const pseudoStyles = styleEngine?.pseudoStylesOf?.(element);
    const marker = pseudoStyles?.marker;
    if (element.tagName === 'OPTGROUP' && element.label && !(style?.baseSelect && element.firstElementChild?.tagName === 'LEGEND')
        || element.tagName === 'OPTION' && style?.baseSelect && element.selected) {
      let keys = this.#pseudoKeys.get(element);
      if (!keys) this.#pseudoKeys.set(element, keys = {before:{},after:{},beforeText:{},afterText:{}});
      const group = element.tagName === 'OPTGROUP';
      const labelStyle = group ? style : styleEngine.getResolvedPseudo(element,'checkmark');
      const text = group ? element.label : labelStyle?.content;
      if (text && labelStyle?.display !== 'none') children.push(this.#node(element,'text',nodesById,{
        text:typeof text === 'string' ? text : '✓', style:labelStyle, pseudo:group ? 'label' : 'checkmark',children:[],
      },keys.label ??= {}));
    }
    if (element.tagName === "SUMMARY" && style?.display === "list-item"
      && ["disclosure-open", "disclosure-closed"].includes(style.listStyleType)) {
      let keys = this.#pseudoKeys.get(element);
      if (!keys) this.#pseudoKeys.set(element, keys = { before: {}, after: {}, beforeText: {}, afterText: {} });
      keys.marker ??= {};
      children.push(this.#node(element, "text", nodesById, {
        text: style.listStyleType === "disclosure-open" ? "▼ " : "▶ ",
        style:marker ?? style, pseudo: "marker", children: [],
      }, keys.marker));
    }
    const before = this.#pseudo(element, "before",
      pseudoStyles === undefined ? styleEngine?.getPseudo?.(element, "before") : pseudoStyles?.before, nodesById);
    if (before) children.push(before);
    const details = element.tagName === "DETAILS";
    const summary = details ? [...element.children].find((child) => child.tagName === "SUMMARY") : null;
    const closed = details && !element.hasAttribute("open") && !this.#measureDetails?.has(element);
    if (details && !summary) {
      let keys = this.#pseudoKeys.get(element);
      if (!keys) this.#pseudoKeys.set(element, keys = { before: {}, after: {}, beforeText: {}, afterText: {} });
      keys.summary ??= {};
      keys.summaryText ??= {};
      const summaryStyle = Object.freeze({ ...computeElementStyle(DEFAULT_SUMMARY, style),
        display: "list-item", listStyleType: closed ? "disclosure-closed" : "disclosure-open" });
      const text = this.#node(element, "text", nodesById, {
        text: closed ? "▶ Details" : "▼ Details", style: summaryStyle, pseudo: "summary", children: [],
      }, keys.summaryText);
      children.push(this.#node(element, "block", nodesById, {
        tagName: "SUMMARY", pseudo: "summary", style: summaryStyle, children: [text],
      }, keys.summary));
    }
    const contents = renderedChildren(element);
    const list = element.tagName === 'OL' || element.tagName === 'UL' || element.tagName === 'MENU';
    const reversed = element.tagName === 'OL' && element.hasAttributeNS(null, 'reversed');
    let next = element.tagName === 'OL' ? listInteger(element, 'start') : 1;
    if (next === null) {
      next = reversed ? 0 : 1;
      if (reversed) for (const child of contents) if (child.tagName === 'LI') next++;
    }
    for (const child of contents) {
      if (closed && child !== summary) continue;
      if (listBox && (child.nodeType !== 1 || child === element.firstElementChild && child.tagName === 'BUTTON')) continue;
      let rendered = null;
      if (child.nodeType === 3 || child.nodeType === 4) {
        const text = child.data ?? child.textContent ?? "";
        const previous = this.#previous.get(child);
        // A DOM character-data node contributes one leaf with its parent's style.
        if (previous && previous.text === text && previous.style === style) {
          rendered = previous;
          nodesById.set(previous.id, previous);
        } else {
          rendered = this.#node(child, "text", nodesById, {text, style, children: []});
        }
      } else if (child.nodeType === 1) {
        // Carry the ordinal on the immutable render node so changing start,
        // reversed or an earlier value invalidates even a retained sibling.
        let number;
        if (list && child.tagName === 'LI') {
          number = element.tagName === 'OL' ? listInteger(child, 'value') ?? next : next;
          next = number + (reversed ? -1 : 1);
        }
        rendered = this.#element(child, nodesById, false, styleEngine, resources, false, reuse, number);
      }
      if (rendered) children.push(rendered);
    }
    const after = this.#pseudo(element, "after",
      pseudoStyles === undefined ? styleEngine?.getPseudo?.(element, "after") : pseudoStyles?.after, nodesById);
    if (after) children.push(after);
    this.#counters = parentCounters;
    if (scoped) this.#quoteDepth = quoteDepth;

    // Ordinary boxes carry only tagName, style and children besides the three
    // identity fields. A replaced or pseudo box can carry additional payload.
    let result;
    if (ordinal !== undefined || marker) {
      result = this.#node(element, type, nodesById, {tagName:element.tagName, style, children, ordinal, marker});
    } else if (type === "table-cell" || type === "table-column" || type === "table-column-group") {
      // Keep track placement in the immutable input, including attribute-only
      // changes which leave both the CSS and all descendants unchanged.
      const cell = type === "table-cell";
      result = this.#node(element, type, nodesById, {
        tagName:element.tagName, style, children,
        columnSpan:element.getAttributeNS(null, cell ? "colspan" : "span"),
        rowSpan:cell ? element.getAttributeNS(null, "rowspan") : null,
      });
    } else if (previous?.type === type && previous.style === style && previous.tagName === element.tagName
      && Object.keys(previous).length === 6 && sameChildren(previous.children, children)) {
      nodesById.set(previous.id, previous);
      result = previous;
    } else result = this.#publish(element, type, nodesById, { tagName: element.tagName, style, children }, element);
    // Specialized/replaced nodes are read live. CSS counters and quotes are
    // order-dependent even when the immutable style for this branch agrees.
    if (this.#flowEvents === flowEvents && element.namespaceURI === 'http://www.w3.org/1999/xhtml'
        && !details && element.tagName !== "DIALOG" && children.every(child =>
          child.type === "text" || child.pseudo && child.domNode === element || this.#stableBranches.has(child))) {
      this.#stableBranches.add(result);
    } else this.#stableBranches.delete(result);
    return result;
  }

  /**
   * The MathML children of `element`, as "mathml" nodes. A token element (mi, mn, mo, ms,
   * mtext) carries its text, collapsed as MathML Core §3.2 says; any HTML inside a token
   * contributes its text. Only the first child of semantics and maction renders, and
   * annotations, mglyph and display:none never do.
   */
  #mathChildren(element, nodesById, styleEngine) {
    const children = [];
    const elements = [...element.children];
    const shown = ["semantics", "maction"].includes(element.localName) ? elements.slice(0, 1) : elements;
    for (const child of shown) {
      if (child.namespaceURI !== MATHML_NAMESPACE || ["annotation", "annotation-xml", "mglyph", "malignmark"].includes(child.localName)) continue;
      const style = styleEngine?.get(child) ?? null;
      if (style?.display === "none") continue;
      const token = MATH_TOKENS.has(child.localName);
      children.push(this.#node(child, "mathml", nodesById, {
        tagName: child.localName,
        style,
        ...mathProperties(child),
        text: token ? child.textContent.replace(/[\t\n\f\r ]+/g, " ").trim() : "",
        children: token ? [] : this.#mathChildren(child, nodesById, styleEngine),
      }));
    }
    return children;
  }
}

const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const MATH_TOKENS = new Set(["mi", "mn", "mo", "ms", "mtext"]);

// HTML descendants of a MathML integration point share the token's text
// run in this tree. They can still own focus without owning a layout box.
export function enclosingMathToken(element) {
  for(let node=element.parentElement;node;node=node.parentElement) {
    if (node.namespaceURI===MATHML_NAMESPACE && MATH_TOKENS.has(node.localName)) return node;
  }
  return null;
}
// The attributes MathML layout reads (MathML Core §2.1.3 and the element sections).
const MATH_ATTRIBUTES = ["display", "displaystyle", "scriptlevel", "mathvariant", "linethickness", "lspace", "rspace",
  "stretchy", "symmetric", "largeop", "movablelimits", "form", "fence", "separator", "minsize", "maxsize", "accent",
  "accentunder", "width", "height", "depth", "voffset"];

// The attributes as one frozen object, and the same as a string, which is what
// sameLayoutInput compares: a fresh object per generation must not force relayout.
function mathProperties(element) {
  const attributes = {};
  for (const name of MATH_ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (value != null) attributes[name] = value;
  }
  return { math: Object.freeze(attributes), mathKey: JSON.stringify(attributes) };
}

function indexBranch(node, nodesById) {
  // Reproduce build order. Some consumers enumerate the index directly.
  for (const child of node.children) indexBranch(child, nodesById);
  nodesById.set(node.id, node);
}

function sameChildren(left, right) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
}

function sameNodeProperties(previous, type, properties) {
  if (previous.type !== type) return false;
  const keys = Object.keys(properties);
  if (Object.keys(previous).length !== keys.length + 3) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], value = properties[key];
    const old = previous[key];
    if (old === value) continue;
    // Extraction makes fresh immutable SVG values even when their paint is
    // unchanged. Retain the node so its ancestors can reuse layout results.
    if (key === "svg" && Bun.deepEquals(old, value, true)) continue;
    if (key !== "children" || !sameChildren(old, value)) return false;
  }
  return true;
}

/**
 * Whether two generations provide identical input to layout. Node IDs are
 * stable for retained DOM nodes, while computed styles and decoded resources
 * are immutable values shared between generations. Callers which separately
 * track whether resource dimensions changed may ignore resource identity.
 * Repainting may also replace SVG paint while retaining its intrinsic size;
 * those callers must update the SVG payload in the retained image runs.
 * If supplied, styleChanges receives old/new pairs in tree order. Discard
 * the partial list when the comparison fails.
 */
export function sameLayoutInput(left, right, options = {}) {
  if (left === right) return true;
  if (!left || !right || left.id !== right.id || left.type !== right.type
    || (!options.ignoreStyles && left.style !== right.style) || left.tagName !== right.tagName
    || left.text !== right.text || left.pseudo !== right.pseudo || left.compressible !== right.compressible
    || left.ordinal !== right.ordinal || left.marker !== right.marker
    || left.columnSpan !== right.columnSpan || left.rowSpan !== right.rowSpan
    || (!options.ignoreResources && left.resource !== right.resource)
    || (!(options.ignoreSvgPaint && left.type === "image" && left.tagName === "SVG" && left.svg && right.svg)
      && !sameSvg(left.svg, right.svg))
    || left.autoImageSize !== right.autoImageSize || left.emptyImageSource !== right.emptyImageSource
    || left.widthAttribute !== right.widthAttribute || left.heightAttribute !== right.heightAttribute
    || left.svgRatio !== right.svgRatio || left.mathKey !== right.mathKey
    || left.children.length !== right.children.length) return false;
  if (options.styleChanges && left.style !== right.style) options.styleChanges.push(left, right);
  for (let index = 0; index < left.children.length; index++) {
    if (!sameLayoutInput(left.children[index], right.children[index], options)) return false;
  }
  return true;
}

function sameSvg(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

function boxType(style, tagName = null) {
  const display = style?.display;
  if (display === "contents") return "contents";
  if (display === "-webkit-box") return "block";
  if (display === "-webkit-inline-box") return "inline-block";
  if (["flex", "inline-flex", "inline-block", "grid", "inline-grid"].includes(display)) return display;
  if (["table", "inline-table", "table-row-group", "table-header-group", "table-footer-group", "table-row",
    "table-cell", "table-caption", "table-column", "table-column-group"].includes(display)) return display;
  // UA block defaults have already participated in the cascade. The tag
  // name only supplies a fallback when constructing a tree without styles.
  return ["block", "flow-root", "list-item"].includes(display) || display == null && BLOCK_ELEMENTS.has(tagName) ? "block" : "inline";
}

function positiveDimension(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** Temporary text layout input until fragments and line boxes are introduced. */
export function renderTreeText(tree) {
  const lines = [""];

  function visit(node) {
    if (node.type === "text") {
      lines[lines.length - 1] += node.text;
      return;
    }
    if (node.type === "line-break") {
      if (lines[lines.length - 1] !== "") lines.push("");
      return;
    }
    for (const child of node.children) visit(child);
  }

  visit(tree.root);
  return lines.join("\n");
}
