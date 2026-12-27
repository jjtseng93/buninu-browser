// Renderer-owned state only: page bindings never receive these records.
const associated = new WeakMap();
export function associatedSheet(node) { return associated.get(node); }
export function associateSheet(node, state) { associated.set(node, state); }
// Replacing the children of a style element creates a new sheet even if
// the text is byte-for-byte identical. CSSOM edits belong to the old sheet.
export function discardStyleSheet(node) {
  const state=associated.get(node);
  if(state){
    state.owner=null;
    associated.delete(node);
  }
}
export function sheetText(node, source) {
  const state = associated.get(node);
  return state && state.source === source && state.changed ? state.text : source;
}
export function sheetDisabled(node) { const s=associated.get(node);return s ? (s.owner ? Boolean(s.owner.disabled) : s.disabled) : false; }

const adopted = new WeakMap();
export function setAdoptedSheets(node, states) { adopted.set(node, states); }
export function adoptedSheetTexts(node, texts = []) {
  const states = adopted.get(node);
  if (states) for (const state of states) {
    if (!state.disabled) texts.push(state.text);
  }
  return texts;
}
