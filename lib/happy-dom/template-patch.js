import {instructionAttributes} from './instruction-attributes.js';

const html='http://www.w3.org/1999/xhtml';

// Search only the fragment, shadow tree or parser container that owns this
// invocation. A body's scope also includes markers in the document head.
function firstMarker(scope,name) {
  if (scope === scope.ownerDocument?.body) scope = scope.ownerDocument.documentElement;
  let node = scope.firstChild;
  while (node) {
    if (node.nodeType === 7 && (node.target === 'start' || node.target === 'marker')
      && instructionAttributes(node).get('name') === name) return node;
    if (node.firstChild) { node=node.firstChild; continue; }
    while (node !== scope && !node.nextSibling) node=node.parentNode;
    if (node === scope) break;
    node=node.nextSibling;
  }
  return null;
}

export function prepareTemplatePatch(scope,template,context) {
  const name=template.getAttribute('for');
  if (!name) return null;
  const start=firstMarker(scope,name);
  const parent=start?.parentNode;
  if (!parent || parent.nodeType !== 1 && parent.nodeType !== 11) return null;
  const target=parent.nodeType===1?parent:parent.host??context;
  if (target && target.namespaceURI!==html) return null;
  if (start.target==='marker') return {parent,start,end:start};

  // The matching end marker is a sibling. Nested pairs balance by depth,
  // independently of their names. An omitted end means the parent's tail.
  let depth=0,end=start.nextSibling;
  const remove=[];
  while (end) {
    if (end.nodeType===7) {
      if (end.target==='start') depth++;
      if (end.target==='end') {
        if (depth===0) break;
        depth--;
      }
    }
    remove.push(end);
    end=end.nextSibling;
  }
  for (const node of remove) if (node.parentNode===parent) parent.removeChild(node);
  return {parent,start,end};
}

export function finishTemplatePatch({parent,start,end}) {
  if (start.parentNode===parent) parent.removeChild(start);
  if (end?.parentNode===parent) parent.removeChild(end);
}
