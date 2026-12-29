import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const html = 'http://www.w3.org/1999/xhtml';
const barriers = new Set(['option', 'hr', 'datalist', 'selectedcontent']);

// Wrapper elements may occur anywhere between a select and its options.
// At most one optgroup can participate, including the starting node.
export function optionOwner(element) {
  let grouped = element.localName === 'optgroup';
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.namespaceURI !== html) continue;
    if (parent.localName === 'select') return parent[S.updateSelectedness] ? parent[S.proxy] ?? parent : null;
    if (barriers.has(parent.localName)) return null;
    if (parent.localName === 'optgroup') {
      if (grouped) return null;
      grouped = true;
    }
  }
  return null;
}

// Run the same ancestry rules in tree order during option insertion. Queries
// can still be cached until the parent reports its mutation at this point.
export function collectOptions(select) {
  const options = [];
  const stack = [{children:select[S.elementArray], index:0, grouped:false}];
  while (stack.length) {
    const frame = stack.at(-1);
    if (frame.index === frame.children.length) { stack.pop(); continue; }
    const node = frame.children[frame.index++];
    let grouped = frame.grouped;
    if (node.namespaceURI === html) {
      if (node.localName === 'option') options.push(node);
      if (node.localName === 'select' || barriers.has(node.localName)) continue;
      if (node.localName === 'optgroup') {
        if (grouped) continue;
        grouped = true;
      }
    }
    if (node[S.elementArray].length) stack.push({children:node[S.elementArray], index:0, grouped});
  }
  return options;
}
