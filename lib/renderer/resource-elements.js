import {elementArray, tagName, localName} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import QuerySelector from '../../vendor/happy-dom/packages/happy-dom/src/query-selector/QuerySelector.ts';
import {shadowRootsIn} from '../happy-dom/shadow-tree.js';
import {generatedScriptCopies} from '../happy-dom/script-async.js';

const SELECTORS = Object.freeze({
  media: "video, audio",
  tracks: "track",
  images: 'img,image,input[type="image" i]',
  sheets: "style, link[rel~='stylesheet' i], link[rel~='prefetch' i], link[rel~='preload' i][as='style' i]",
  frames: "iframe,frame,object,embed",
  svgAnimations: 'animate,animateTransform,animateMotion,set',
});
const HTML = 'http://www.w3.org/1999/xhtml', SVG = 'http://www.w3.org/2000/svg';
const RESOURCE_KIND = Object.freeze({video:'media',audio:'media',track:'tracks',img:'images',iframe:'frames',frame:'frames',object:'frames',embed:'frames'});
const svgAnimationTags = ['ANIMATE','ANIMATETRANSFORM','ANIMATEMOTION','SET'];
function resourceKind(element) {
  const name=element.localName, namespace=element.namespaceURI;
  if(name==='style'&&(namespace===HTML||namespace===SVG))return 'sheets';
  if(namespace===SVG&&name==='image')return 'images';
  if(namespace===SVG&&svgAnimationTags.includes(name.toUpperCase()))return 'svgAnimations';
  if(namespace!==HTML)return null;
  if(name==='link'&&stylesheetLink(element))return 'sheets';
  if(name==='input'&&element.type==='image')return 'images';
  return RESOURCE_KIND[name]??null;
}
const stylesheetLink = element => Boolean(QuerySelector.matches(element, SELECTORS.sheets));
const RESOURCE_TAGS = {media:['VIDEO','AUDIO'], tracks:['TRACK'], images:['IMG','INPUT','IMAGE'], frames:['IFRAME','FRAME','OBJECT','EMBED'], sheets:['STYLE','LINK'],svgAnimations:svgAnimationTags};

// HTML tags are already uppercase. Foreign type selectors use the
// case-sensitive local name, including for prefixed elements in HTML.
function discoveryTag(node) {
  if (node.namespaceURI === HTML) return node[tagName];
  const name = node[localName];
  if (node.namespaceURI === SVG && svgAnimationTags.includes(name.toUpperCase())) return name.toUpperCase();
  return name === name.toLowerCase() ? name.toUpperCase() : null;
}

// Discovery has its own mutation observer. A tag-only snapshot does not
// need a DOM selector-cache dependency on every visited element.
function tagSnapshot(root, tags) {
  const result = [], pending = root[elementArray].slice().reverse();
  while (pending.length) {
    const element = pending.pop();
    const name = discoveryTag(element);
    if (tags.includes(name) && (tags !== svgAnimationTags || element.namespaceURI === SVG) &&
        (name !== 'IMAGE' || element.namespaceURI === SVG) &&
        (name !== 'INPUT' || element.type === 'image') && (name !== 'LINK' || stylesheetLink(element))) result.push(element);
    const children = element[elementArray];
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
  }
  return result;
}
// Several resource lists are used by the first layout of the same document.
export function documentTagSnapshots(document, preloadScripts = false) {
  const result = {media: [], tracks: [], images: [], sheets: [], frames: [], svgAnimations: []};
  if (preloadScripts) { result.scripts = []; result.moduleLinks = []; }
  const pending = document[elementArray].slice().reverse();
  while (pending.length) {
    const node = pending.pop();
    switch (discoveryTag(node)) {
      case 'VIDEO': case 'AUDIO': result.media.push(node); break;
      case 'TRACK': result.tracks.push(node); break;
      case 'INPUT': if(node.type==='image')result.images.push(node); break;
      case 'IMG': result.images.push(node); break;
      case 'IMAGE': if(node.namespaceURI===SVG)result.images.push(node); break;
      case 'IFRAME': case 'FRAME': case 'OBJECT': case 'EMBED': result.frames.push(node); break;
      case 'STYLE': result.sheets.push(node); break;
      case 'ANIMATE': case 'ANIMATETRANSFORM': case 'ANIMATEMOTION': case 'SET':
        if (node.namespaceURI === SVG) result.svgAnimations.push(node);
        break;
      case 'SCRIPT':
        if (preloadScripts && node.localName === 'script' && !generatedScriptCopies.has(node)) result.scripts.push(node);
        break;
      case 'LINK':
        if (stylesheetLink(node)) result.sheets.push(node);
        if (preloadScripts && node.namespaceURI === HTML && node.localName === 'link' && node.hasAttribute('href')) {
          if (QuerySelector.matches(node, "link[rel~='modulepreload' i]")) result.moduleLinks.push(node);
          else if (node.getAttribute('as')?.toLowerCase() === 'script'
              && QuerySelector.matches(node, "link[rel~='preload' i]")) result.scripts.push(node);
        }
        break;
    }
    const children = node[elementArray];
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
  }
  return result;
}
export function queryResourceElements(document,kind) {
  // Preserve HTML's existing discovery contract. XML qualified names are
  // case-sensitive and may carry prefixes, so use namespace/local name there.
  if ((document.contentType ?? document.ownerDocument?.contentType) === 'text/html') {
    const tags = RESOURCE_TAGS[kind];
    if (tags && document[elementArray]) return tagSnapshot(document, tags);
    return Array.from(document.querySelectorAll(SELECTORS[kind]));
  }
  return Array.from(document.querySelectorAll('*')).filter(element=>resourceKind(element)===kind);
}

/**
 * Cache discovery, never resource state. Tag membership changes with DOM
 * structure; image inputs and stylesheet links also depend on attributes.
 * Callers still read src/href, credentials, media/type/disabled, text and the
 * document base URL on every pass. Ordinary data/ARIA/class mutations therefore
 * do not cause four whole-document queries during a geometry flush.
 */
export function createResourceElements(document, svgAnimationsChanged) {
  const lists = new Map();
  const ancestors = new Map();
  let scopedLists = new WeakMap();
  let shadowRoots = shadowRootsIn(document);
  let observedRoots = shadowRoots.length ? null : shadowRoots;
  let observedRootSet = new Set();
  let disposed = false;
  const discard = kind => {
    lists.delete(kind); ancestors.delete(kind);
    if(kind==='svgAnimations')svgAnimationsChanged?.();
  };
  const invalidate = records => {
    // A scope query never crosses a shadow boundary. Invalidate the root of
    // each mutation, not every component's resource list. Moving a subtree
    // produces removal/insertion records for both affected roots; changes to
    // the set of observed roots still clear all scoped caches in roots().
    if (!records.length) return;
    for (const record of records) {
      if (record.type === "attributes") {
        if(record.attributeName==='type'&&record.target.localName==='input')discard('images');
        else if(record.target.localName==='link')discard('sheets');
        else continue;
      }
      scopedLists.delete(record.target.getRootNode());
    }
    let scanned;
    if (records.some(record => record.type === 'childList')) {
      const next = shadowRoots.filter(root => root.host.isConnected && root.ownerDocument === document);
      const seen = new Set(next);
      scanned = new Set();
      for (const record of records) if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1 || !node.isConnected || node.ownerDocument !== document) continue;
          for (const root of shadowRootsIn({children: [node]}, scanned)) if (!seen.has(root)) { seen.add(root); next.push(root); }
        }
      }
      if (next.length !== shadowRoots.length || next.some((root, index) => root !== shadowRoots[index])) shadowRoots = next;
      // roots() invalidates aggregates when hosts attach/detach. Otherwise
      // the resource-specific subtree checks below also apply inside shadow
      // roots; ordinary text/UI insertion does not change resource membership.
    }
    for (const record of records) {
      if (!lists.size) return;
      if (record.type !== "childList") continue;
      for (const node of record.removedNodes) {
        if (node.nodeType !== 1) {
          if (node.nodeType !== 3 && node.nodeType !== 8) { lists.clear(); ancestors.clear(); return; }
          continue;
        }
        // Snapshot ancestry survives detached subtrees being emptied or moved
        // before observer delivery, without scanning every cached resource.
        for (const [kind, parents] of ancestors) if (parents.has(node)) discard(kind);
      }
    }
    // Shadow discovery already visited each connected insertion once,
    // including overlapping records. Reuse its set instead of walking
    // every descendant a second time through live HTMLCollections.
    if (scanned && lists.size) {
      const html = document.contentType === "text/html";
      for (const node of scanned) {
        if (!lists.size) break;
        if (html) {
          const tag=discoveryTag(node);
          if(tag==='VIDEO'||tag==='AUDIO')discard('media');
          else if(tag==='TRACK')discard('tracks');
          else if(tag==='IMG'||tag==='IMAGE'&&node.namespaceURI===SVG||tag==='INPUT'&&node.type==='image')discard('images');
          else if(tag==='IFRAME'||tag==='FRAME'||tag==='OBJECT'||tag==='EMBED')discard('frames');
          else if(tag==='STYLE'||tag==='LINK'&&stylesheetLink(node))discard('sheets');
          else if(node.namespaceURI===SVG&&svgAnimationTags.includes(tag))discard('svgAnimations');
        } else {
          const kind=resourceKind(node);
          if(kind)discard(kind);
        }
      }
    }
  };
  // Use an independent observer: discovery precedes style computation and
  // must not consume or reorder the CSS invalidation observer's records.
  const observer = new document.defaultView.MutationObserver(invalidate);
  const options = {subtree: true, childList: true, attributes: true, attributeFilter: ['rel', 'as', 'type']};
  observer.observe(document, options);
  function roots() {
    if (disposed) throw new Error('Resource element discovery is disposed');
    invalidate(observer.takeRecords());
    if (shadowRoots !== observedRoots) {
      lists.clear(); ancestors.clear();
      scopedLists = new WeakMap();
      const current = new Set(shadowRoots);
      if (observedRoots?.some(root => !current.has(root))) {
        observer.disconnect();
        observer.observe(document, options);
        observedRootSet.clear();
      }
      for (const root of shadowRoots) if (!observedRootSet.has(root)) observer.observe(root, options);
      observedRoots = shadowRoots;
      observedRootSet = current;
    }
    return shadowRoots;
  }
  function scopedResources(scope, kind) {
    let scoped = scopedLists.get(scope);
    if (!scoped) scopedLists.set(scope, scoped = new Map());
    if (!scoped.has(kind)) scoped.set(kind, Object.freeze(queryResourceElements(scope, kind)));
    return scoped.get(kind);
  }
  return {
    shadowRoots: roots,
    shadowAttached(root) {
      if (root.host.isConnected && root.ownerDocument === document && !shadowRoots.includes(root)) shadowRoots = [...shadowRoots, root];
    },
    get(kind, scope = document) {
      const selector = SELECTORS[kind];
      if (!selector) throw new TypeError(`Unknown resource element kind: ${kind}`);
      if (disposed) throw new Error("Resource element discovery is disposed");
      // Script may insert an image/link and synchronously read geometry in
      // the same task, before observer callbacks have been delivered.
      const scopes = roots();
      if (scope !== document) {
        // Only connected, observed scopes are cacheable. Queries of an old
        // detached root still work, but its future mutations are unobserved.
        if (!observedRootSet.has(scope)) return Object.freeze(queryResourceElements(scope, kind));
        return scopedResources(scope, kind);
      }
      let list = lists.get(kind);
      if (!list) {
        const batch = !lists.size && !scopes.length && document.contentType === 'text/html' && document[elementArray];
        const snapshots = batch ? documentTagSnapshots(document) : {
          [kind]: queryResourceElements(document,kind).concat(kind === 'sheets' ? []
            : scopes.flatMap(root => scopedResources(root, kind)))
        };
        for (const [name, elements] of Object.entries(snapshots)) {
          lists.set(name, Object.freeze(elements));
          const parents = new WeakSet();
          for (const element of elements) {
            for (let node = element; node && !parents.has(node); node = node.parentNode) parents.add(node);
          }
          ancestors.set(name, parents);
        }
        list = lists.get(kind);
      }
      return list;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      lists.clear();
      ancestors.clear();
      scopedLists = new WeakMap();
      shadowRoots = []; observedRoots = null; observedRootSet.clear();
    },
  };
}
