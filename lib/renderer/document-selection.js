// Keep engine nodes/ranges behind the same DOM wrappers as the rest of the realm.
const selections = new WeakMap();
const selectionNotifications = new WeakMap();

export function clearDocumentSelection(document) {
  const notify = selectionNotifications.get(document);
  if (!notify) return;
  const selection = document.defaultView.getSelection();
  if (selection.rangeCount) {
    selection.removeAllRanges();
    notify();
  }
}

export function selectionInterface(window, realm, nodeOf, changed) {
  selectionNotifications.set(window.document, changed);
  function state(receiver) {
    const value = selections.get(receiver);
    if (!value) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    return value;
  }
  function mutate(record, name, args) {
    record.native[name](...args);
    record.changed();
  }
  class Selection {
    constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
    toString() { return state(this).native.toString(); }
    getRangeAt(index) {
      const record = state(this);
      return record.realm.wrapRange(record.native.getRangeAt(index));
    }
    collapse(node, offset = 0) { mutate(state(this), "collapse", [nodeOf(node), offset]); }
    setPosition(node, offset = 0) { mutate(state(this), "collapse", [nodeOf(node), offset]); }
    extend(node, offset = 0) { mutate(state(this), "extend", [nodeOf(node), offset]); }
    setBaseAndExtent(anchor, anchorOffset, focus, focusOffset) {
      mutate(state(this), "setBaseAndExtent", [nodeOf(anchor), anchorOffset, nodeOf(focus), focusOffset]);
    }
    selectAllChildren(node) { mutate(state(this), "selectAllChildren", [nodeOf(node)]); }
    containsNode(node, partial = false) { return state(this).native.containsNode(nodeOf(node), partial); }
    addRange(range) {
      const record = state(this);
      mutate(record, "addRange", [record.realm.unwrapRange(range)]);
    }
    removeRange(range) {
      const record = state(this);
      mutate(record, "removeRange", [record.realm.unwrapRange(range)]);
    }
  }
  const proto = Selection.prototype;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name !== "constructor") Object.defineProperty(proto, name, {enumerable:true});
  }
  for (const name of ["removeAllRanges", "empty", "collapseToStart", "collapseToEnd", "deleteFromDocument"]) {
    Object.defineProperty(proto, name, {enumerable:true, writable:true, configurable:true,
      value: { [name]() { mutate(state(this), name, []); } }[name]});
  }
  for (const key of ["anchorOffset","focusOffset","isCollapsed","rangeCount","type","anchorNode","focusNode",
    "baseNode","extentNode","baseOffset","extentOffset"]) {
    Object.defineProperty(proto, key, {enumerable:true, configurable:true, get() {
      const record = state(this), value = record.native[key];
      return key.endsWith("Node") ? record.realm.wrap(value) : value;
    }});
  }
  Object.defineProperty(proto, Symbol.toStringTag, {value:"Selection", configurable:true});
  return {Selection, dispose() { selectionNotifications.delete(window.document); }, create() {
    const selection = Object.create(proto);
    selections.set(selection, {native:window.getSelection(), realm, changed});
    return selection;
  }};
}
