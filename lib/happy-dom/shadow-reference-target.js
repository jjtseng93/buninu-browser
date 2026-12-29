import {shadowRoot,proxy} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {elementById} from './node-queries.js';
import {registryForNode,globalRegistryFor} from './custom-element-registry-state.js';

// A missing target leaves the host as the reference. An explicit target
// with no matching descendant breaks the association, including an empty id.
// Resolve on each use so insertion, removal and duplicate-id order are live.
export function resolveReference(element){
  while(element){
    const root=element[shadowRoot],id=root?.referenceTarget;
    if(id==null)return element;
    element=elementById(root,id);
  }
  return null;
}

// Form controls and labels are ordered in the shadow-including tree, but
// only roots forwarding to this particular element can contribute outer
// references. Keep the ordinary one-root collection path for other nodes.
export function collectReferences(element,collect){
  let root=element.getRootNode(),result=collect(root,element);
  while(root.host&&root.referenceTarget!=null){
    const target=elementById(root,root.referenceTarget);
    if((target?.[proxy]??target)!==element)break;
    element=root.host;
    root=element.getRootNode();
    // A detached light-DOM subtree has no enclosing document or shadow
    // scope from which references could cross this boundary.
    if(root.nodeType!==9&&!root.host)break;
    const outer=collect(root,element);
    const after=outer.findIndex(node=>element.compareDocumentPosition(node)&4);
    result=after<0?outer.concat(result):outer.slice(0,after).concat(result,outer.slice(after));
  }
  return result;
}

export function shadowTemplateAttributes(root,encode){
  const target=root.referenceTarget;
  let text=target==null?'':' shadowrootreferencetarget="'+encode(target)+'"';
  if(registryForNode(root)!==globalRegistryFor(root.ownerDocument))text+=' shadowrootcustomelementregistry=""';
  return text;
}
