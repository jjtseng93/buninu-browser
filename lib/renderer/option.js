import { encodingString } from './encoding-string.js';
import {legacyElementFactory} from './legacy-element-factory.js';
import * as PropertySymbol from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// HTML's legacy factory creates a real option in the associated document.
// Its prototype is HTMLOptionElement.prototype; the factory is not the
// interface constructor, and subclasses still select their NewTarget prototype.
export function optionConstructor(document, realm, optionPrototype, global = () => globalThis) {
  const error = (name, message) => new ((realm.inputValueIntrinsics??global())[name])(message);
  return legacyElementFactory('Option',optionPrototype,realm,args=>{
    let [text = '', value = undefined, defaultSelected = false, selected = false] = args;
    text = encodingString(text, error);
    if (value !== undefined) value = encodingString(value, error);
    defaultSelected = Boolean(defaultSelected);
    selected = Boolean(selected);
    const option = document.createElement('option');
    if (text !== '') option.appendChild(document.createTextNode(text));
    if (value !== undefined) option.setAttribute('value', value);
    if (defaultSelected) option.setAttribute('selected', '');
    // Unlike the selected IDL setter, the constructor does not dirty the
    // selectedness flag. Later selected-attribute changes must still apply.
    option[PropertySymbol.selectedness] = selected;
    return realm.wrap(option);
  },global);
}
