import {clearCache,proxy} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {enterTopLayer} from '../renderer/top-layer.js';

// A select stays in the normal flow. Only its picker box joins the top
// layer. Keep the picker identity separate from its host for paint ordering.
const pickers = new WeakMap();

export const selectPicker = document => pickers.get(document);
export function isSelectOpen(element) {
  return element?.tagName === 'SELECT' && pickers.get(element.ownerDocument)?.select === (element[proxy] ?? element);
}

export function closeSelectPicker(document, restoreFocus = false) {
  const current = pickers.get(document);
  if (!current) return;
  pickers.delete(document);
  const {select, changed} = current;
  select[clearCache]();
  changed(select);
  if (restoreFocus && select.isConnected && select.ownerDocument === document) select.focus();
}

export function showSelectPicker(select, changed, custom) {
  const document = select.ownerDocument;
  if (isSelectOpen(select)) return;
  closeSelectPicker(document);
  const picker = {select, changed, custom};
  enterTopLayer(picker);
  pickers.set(document,picker);
  select[clearCache]();
  changed(select);
}
