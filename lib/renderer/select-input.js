import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {selectDisplaySize} from '../happy-dom/select-options.js';
import {optionDisplayLabel} from '../happy-dom/option-values.js';
import {closeSelectPicker, isSelectOpen, selectPicker, showSelectPicker} from '../happy-dom/select-picker-state.js';
import {isFocusableTarget} from './focus-target.js';
import {selectNode,proxy} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const html = 'http://www.w3.org/1999/xhtml';
function owner(element) {
  const select = element?.tagName === 'SELECT' ? element[proxy] ?? element : element?.[selectNode];
  return select?.namespaceURI === html ? select : null;
}
function invoker(select, target) {
  const first = select.firstElementChild;
  return select === target || (first?.tagName === 'BUTTON' && first.contains(target));
}

// Only the trusted pointer and keyboard paths run these default actions.
// A script-dispatched MouseEvent or KeyboardEvent must leave the picker alone.
export function selectInput({styleOf, pickerStyle, changed, fire, mac, reveal}) {
  const searches = new WeakMap();
  const isBase = select => styleOf(select)?.appearance === 'base-select';
  const custom = select => isBase(select) && pickerStyle(select)?.appearance === 'base-select';
  function visible(option) {
    if (!option || actuallyDisabled(option) || !option.isConnected) return false;
    const style = styleOf(option);
    if (!style || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    for (let node = option; node && node.tagName !== 'SELECT'; node = node.parentElement)
      if (styleOf(node)?.display === 'none') return false;
    return true;
  }
  function options(select) {
    return Array.from(select.options).filter(visible);
  }
  function focus(select, option) {
    if (!option) return;
    option.focus();
    if (option.isConnected) reveal?.(select,option);
  }
  // A picker with interactive descendants participates in sequential
  // navigation like a dialog. Its first button is the invoker, never a stop.
  function dialogStops(select) {
    const items = select.querySelectorAll('a[href],button,input,textarea,[tabindex],option');
    const stops = [];
    let interactive = false;
    for (const item of items) {
      if (invoker(select,item) || item.hasAttribute('tabindex') && item.tabIndex < 0 ||
          !isFocusableTarget(item,styleOf)) continue;
      stops.push(item);
      if (item.tagName !== 'OPTION') interactive = true;
    }
    return interactive ? stops : null;
  }
  function open(select) {
    if (!select?.isConnected || actuallyDisabled(select) || selectDisplaySize(select) !== 1 || isSelectOpen(select)) return;
    searches.delete(select);
    const base = custom(select);
    showSelectPicker(select, changed, base);
    const first = base && dialogStops(select)?.[0];
    const selected = Array.from(select.selectedOptions).find(visible);
    focus(select, first || selected || Array.from(select.options).find(visible) || select);
  }
  function pick(select, option, {keyboard = false, toggle = false} = {}) {
    if (!visible(option) || !Array.from(select.options).includes(option)) return;
    const before = Array.from(select.selectedOptions);
    const dropdown = selectDisplaySize(select) === 1;
    if (select.multiple && !toggle && !isBase(select)) select.selectedIndex = option.index;
    else if (select.multiple || keyboard && !dropdown && isBase(select)) option.selected = !option.selected;
    else option.selected = true;
    const after = Array.from(select.selectedOptions);
    if (before.length !== after.length || before.some((item,i) => item !== after[i])) {
      changed(select);
      for (const item of new Set([...before,...after])) changed(item);
      fire(select,'input');
      fire(select,'change');
    }
    if (!select.multiple && isSelectOpen(select)) closeSelectPicker(select.ownerDocument,true);
  }
  function dismiss(document, target) {
    const picker = selectPicker(document);
    if (picker && !picker.select.contains(target)) closeSelectPicker(document);
  }
  function press(target, pickerBox) {
    const select = owner(target);
    if (!select || actuallyDisabled(select)) return false;
    if (pickerBox) return true;
    if (invoker(select,target) && selectDisplaySize(select) === 1) {
      if (isSelectOpen(select)) closeSelectPicker(select.ownerDocument,true);
      else open(select);
      return true;
    }
    const option = target.closest('option');
    if (option && !target.closest('button,input,textarea,a[href]')) {
      if (visible(option)) focus(select, isBase(select) || isSelectOpen(select) ? option : select);
      return true;
    }
    return false;
  }
  function release(target, input) {
    const option = target[selectNode] && target.closest?.('option');
    const select = option && owner(option);
    if (!select || !isSelectOpen(select) && selectDisplaySize(select) === 1 ||
        target.closest('button,input,textarea,a[href]')) return;
    pick(select,option,{toggle:input.pointerType === 'touch' || input.ctrlKey || input.metaKey});
  }
  function findByPrefix(select, list, start, key) {
    const previous=searches.get(select), now=Date.now();
    const letter=key.toLowerCase();
    let prefix=previous && now-previous.time<1000 ? previous.prefix+letter : letter;
    if ([...prefix].every(c => c===letter)) prefix=letter;
    searches.set(select,{prefix,time:now});
    const first = Math.max(0,start + (prefix === letter ? 1 : 0));
    for (let i=0;i<list.length;i++) {
      const item=list[(first+i)%list.length];
      if (optionDisplayLabel(item).toLowerCase().startsWith(prefix)) return item;
    }
    return null;
  }
  function key(target, event) {
    const {key,ctrlKey,metaKey,altKey,shiftKey}=event;
    if (ctrlKey || metaKey) return false;
    const picker = selectPicker(target.ownerDocument);
    if (key === 'Escape' && picker) {
      closeSelectPicker(target.ownerDocument,true);
      return true;
    }
    if (!picker && target.tagName !== 'OPTION' && target.tagName !== 'SELECT') return false;
    const select = owner(target);
    if (!select || actuallyDisabled(select)) return false;
    const openNow = picker?.select === select, dropdown = selectDisplaySize(select) === 1;
    const base = isBase(select);
    const arrow = ['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(key);
    if (openNow && key === 'Tab') {
      const stops = dialogStops(select);
      const next = stops?.[stops.indexOf(target) + (shiftKey ? -1 : 1)];
      if (next) focus(select,next);
      else closeSelectPicker(select.ownerDocument,true);
      return true;
    }
    if (key === 'Tab' || target.tagName !== 'SELECT' && target.tagName !== 'OPTION' && !arrow) return false;
    if (altKey && (!arrow || !dropdown)) return false;
    if (dropdown && !openNow && (key === ' ' || key === 'Enter' || arrow && (base || altKey))) {
      if (key !== 'Enter' || !mac()) open(select);
      return true;
    }
    if (key === 'Enter' || key === ' ') {
      if (target.tagName === 'OPTION') pick(select,target,{keyboard:true,toggle:true});
      return true;
    }
    if (!arrow && !['PageDown','PageUp','Home','End'].includes(key) && (altKey || [...key].length !== 1)) return false;
    const list=options(select);
    if (!list.length) return true;
    const current = target === select ? select.selectedOptions[0] : target.closest('option');
    const index = list.indexOf(current);
    let next;
    if (key === 'Home') next=list[0];
    else if (key === 'End') next=list.at(-1);
    else if (arrow || key === 'PageUp' || key === 'PageDown') {
      let delta = key === 'ArrowUp' || key === 'PageUp' ? -1 : 1;
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const mode = styleOf(select).writingMode;
        if (mode === 'horizontal-tb' && (base || openNow)) return true;
        delta = (key === 'ArrowRight') !== mode.endsWith('-rl') ? 1 : -1;
      }
      if (key.startsWith('Page')) {
        const style = dropdown ? pickerStyle(select) : styleOf(select);
        const row = Math.max(1, styleOf(current ?? list[0])?.minHeight || 0, style.lineHeight ?? style.fontSize * 1.2);
        const height = typeof style.height === 'number' ? style.height : dropdown ? style.maxHeight : selectDisplaySize(select)*row;
        delta *= Math.max(1,Math.floor((Number(height) || 8*row)/row) - 1);
      }
      next = list[Math.max(0,Math.min(list.length-1,index + delta))];
    } else next=findByPrefix(select,list,index,key);
    if (next) {
      if (openNow || base && !dropdown) focus(select,next);
      else pick(select,next);
    }
    return true;
  }
  function update(document) {
    const picker = selectPicker(document);
    if (picker && (actuallyDisabled(picker.select) || styleOf(picker.select)?.display === 'none' ||
        custom(picker.select) !== picker.custom)) closeSelectPicker(document);
  }
  return {open, key, press, release, dismiss, update, pick};
}
