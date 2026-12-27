import {hasAutoDirection} from '../happy-dom/directionality.js';
import {isFormAssociatedCustomElement} from '../happy-dom/custom-element-form.js';

// These elements can be checked locally outside a form or fieldset. Walk
// the entire added/removed subtree before accepting it, including wrappers
// around an otherwise non-local change such as a new radio button.
const contentElements = new Set([
  'article','aside','section','nav','main','header','footer','div','span','p',
  'h1','h2','h3','h4','h5','h6','ol','ul','li','dl','dt','dd','hr','br',
  'a','img','picture','figure','figcaption','time','data','strong','em','b','i',
  'small','pre','code','blockquote','mark','button','details','summary',
  'table','thead','tbody','tfoot','tr','td','th','caption','col','colgroup',
  'script','link','style','template','iframe',
]);

// A component can attach a shadow root, populate older roots, and reflect
// attributes before the next geometry read. These changes require a new
// composed traversal (slot membership may change), but not a new cascade for
// every unrelated subtree. The caller still processes document selectors,
// stylesheet deltas and every host observing document structure.
export function boundedShadowMutations(document, records, marked, features, changedHosts,
  animationChange, localAttribute, localChildList) {
  const roots = new Set();
  let changedIds;
  // Cross shadow boundaries, not ordinary light-DOM ancestors. Rechecking
  // the complete outer shadow subtree covers forwarding slots and parts.
  function withinShadow(node) {
    let root = node.getRootNode();
    if (!root.host) return false;
    while (root.host.getRootNode().host) root = root.host.getRootNode();
    if (root.host.getRootNode() !== document) return false;
    roots.add(root.host);
    return true;
  }
  function attribute(node, name) {
    if (localAttribute(node, name)) return true;
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false;
    // State that can affect a different control, change slot assignment or
    // alter inherited direction/language still takes the conservative path.
    if (!['class','hidden','tabindex','title','style'].includes(name) &&
        !name.startsWith('aria-') && !name.startsWith('data-') &&
        !(node.localName.includes('-') && !['id','class','name','slot','part','exportparts',
          'form','dir','lang','disabled','contenteditable','inert','popover','is'].includes(name))) return false;
    // A :host-context() or ::slotted() selector can see an attribute even
    // when the document stylesheet has no rule that mentions it.
    roots.add(node);
    return true;
  }
  function childList(record) {
    if (localChildList(record)) return true;
    const target = record.target;
    if (target.nodeType !== 1) return false;
    const nodes = [...record.addedNodes, ...record.removedNodes];
    if (target === document.head && nodes.every(node => node.nodeName === 'STYLE')) return true;
    // Limit light-tree edits to ordinary content. Inserting a form control,
    // for example, can change a separate form's validity or radio group.
    for (let parent = target; parent; parent = parent.parentElement) {
      if (['FORM','FIELDSET','SELECT','TEXTAREA','OPTION'].includes(parent.tagName)) return false;
      // Replacing text can change the first strong character of an auto
      // ancestor. Include its descendants as well as the document's :dir()
      // invalidation. Keep structural changes on the conservative path.
      if (hasAutoDirection(parent)) {
        if (nodes.some(node => node.nodeType !== 3 && node.nodeType !== 8)) return false;
        roots.add(parent);
      }
    }
    for (const node of nodes) {
      if (node.nodeType === 3 || node.nodeType === 8) continue;
      if (node.nodeType !== 1 || node.hasAttribute('form')) return false;
      if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
        const name = node.localName;
        if (!contentElements.has(name) && (!name.includes('-') || isFormAssociatedCustomElement(node))) return false;
        // Named disclosures affect peers. Named anchors can be fragment targets.
        if ((name === 'details' || name === 'a') && node.hasAttribute('name')) return false;
      } else if (node.namespaceURI !== 'http://www.w3.org/2000/svg') return false;
      const id = node.getAttribute('id');
      if (id) (changedIds ??= new Set()).add(id);
      for (const child of node.childNodes) nodes.push(child);
    }
    return true;
  }
  for (const record of records) {
    const node = record.target;
    if (withinShadow(node)) continue;
    if (node.getRootNode() !== document) return null;
    if (record.type === 'attributes' ? !attribute(node, record.attributeName)
        : record.type !== 'childList' || !childList(record)) return null;
  }
  for (const node of marked) {
    const changes = features.get(node);
    if (!node.isConnected) {
      // An upgraded component may have removed itself before this pass.
      // Its removal is processed above. Cross-scope :defined dependencies
      // already require a full pass at the point of upgrade.
      if (node.ownerDocument === document &&
          changes?.every(f => f === '[style' || f === ':state' || f === ':defined')) continue;
      return null;
    }
    if (changes === animationChange || withinShadow(node)) continue;
    if (!changes?.every(f => f === ':defined' || f === '[style' && attribute(node,'style') ||
      f === ':state' && (changedHosts?.has(node) || node.tagName === 'SCRIPT' || node.tagName === 'LINK'))) return null;
  }
  if (changedIds) {
    // A duplicate ID before a form can disconnect a control elsewhere in
    // the document. Check once per batch, including removals and reorders.
    if (document.location?.hash) return null;
    for (const form of document.getElementsByTagName('form'))
      if (changedIds.has(form.getAttribute('id'))) return null;
  }
  return roots;
}
