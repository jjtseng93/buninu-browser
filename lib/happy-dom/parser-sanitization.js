import {registryForNode} from './custom-element-registry-state.js';

// A token still participates in tree construction when the sanitizer will
// drop its DOM node. In particular formatting recovery compares the original
// attributes, and an omitted table can change where other nodes are fostered.
// Rejected nodes are inert stack entries, never inserted into the tree.
// For replaced nodes, resolve children against the parent insertion site.
export function parserSanitization(policy){
  const original=new WeakMap(),removed=new WeakSet(),unwrapped=new WeakMap();
  function destination(node,stack){
    // Formatting adoption may replace an ancestor below a still-open
    // unwrapped node. Use the live stack unless foster parenting selected
    // an explicit insertion point before a table.
    if(stack?.current===node&&unwrapped.has(node)&&!before(node)){
      for(let i=stack.stackTop-1;i>=0;--i){
        const ancestor=stack.items[i];
        if(!unwrapped.has(ancestor))return ancestor.localName==='template'&&ancestor.content||ancestor;
      }
    }
    let site;
    while((site=unwrapped.get(node)))node=site.parent;
    return node;
  }
  function before(node){
    let site;
    while((site=unwrapped.get(node))){
      if(site.reference)return site.reference;
      node=site.parent;
    }
  }
  function create(parent,name,namespace,attrs,make){
    const action=policy.action(name,namespace);
    const keep=action==='keep';
    const registry=registryForNode(destination(parent));
    const filtered=keep?policy.attributes(name,namespace,attrs):[];
    const node=make(filtered,keep?registry:null);
    if(attrs.length!==filtered.length)original.set(node,attrs);
    if(action==='remove')removed.add(node);
    if(action==='unwrap')unwrapped.set(node,null);
    return node;
  }
  return {
    create,destination,before,
    attributes:policy.attributes,
    original:node=>original.get(node),
    accepts(node,parent,reference){
      if(node.nodeType===8)return policy.comments;
      if(node.nodeType===7)return policy.processingInstruction(node.target);
      if(unwrapped.has(node)){
        reference??=before(parent);
        parent=destination(parent);
        if(parent===node)return false;
        unwrapped.set(node,{parent,reference});
        // Formatting reconstruction can populate a new stack entry before
        // the parser chooses its final insertion site.
        while(node.firstChild)parent.insertBefore(node.firstChild,reference??null);
        return false;
      }
      return !removed.has(node);
    },
    canAttach(node,parent){
      return !removed.has(node)&&!unwrapped.has(node)&&!removed.has(parent)&&!unwrapped.has(parent);
    },
  };
}
