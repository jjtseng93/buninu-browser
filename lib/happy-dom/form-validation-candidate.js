import { disabledByFieldset } from './form-disabled.js';
import HTMLInputElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-input-element/HTMLInputElement.ts';
import HTMLTextAreaElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-text-area-element/HTMLTextAreaElement.ts';
import HTMLSelectElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-select-element/HTMLSelectElement.ts';
import HTMLButtonElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-button-element/HTMLButtonElement.ts';
import HTMLFormElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-form-element/HTMLFormElement.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {isFormAssociatedCustomElement, checkCustomElementValidity} from './custom-element-form.js';

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const isHTML = (element, name) => element.namespaceURI === htmlNamespace && element.localName === name;

// Constraint validation uses DOM ancestors, not shadow-including ancestors.
// Each disabled fieldset exempts only descendants of its first legend child;
// exemption from one fieldset does not exempt a control from outer fieldsets.
function barredByAncestor(element) {
  if (disabledByFieldset(element)) return true;
  for (let parent = element.parentElement; parent; parent = parent.parentElement)
    if (isHTML(parent, 'datalist')) return true;
  return false;
}

// FACE validation belongs to ElementInternals, not a public method on its host.
// Keep the existing single form-control traversal and native control methods;
// an author-defined checkValidity property on a custom host is not consulted.
HTMLFormElement.prototype.checkValidity = function() {
  const radios = new Set();
  let valid = true;
  for (const control of this[S.getFormControlItems]()) {
    if (isHTML(control, 'input') && control.type === 'radio' && control.name) {
      if (radios.has(control.name)) continue;
      radios.add(control.name);
    }
    if (isFormAssociatedCustomElement(control)) {
      if (!checkCustomElementValidity(control)) valid = false;
    } else if (!control.checkValidity()) valid = false;
  }
  return valid;
};

for (const Type of [HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, HTMLButtonElement]) {
  const eligibility = Object.getOwnPropertyDescriptor(Type.prototype, 'willValidate');
  Object.defineProperty(Type.prototype, 'willValidate', { ...eligibility, get() {
    if (!eligibility.get.call(this)) return false;
    if (Type === HTMLButtonElement && (this.type === 'button' || this.type === 'reset')) return false;
    return !barredByAncestor(this);
  } });

  const check = Object.getOwnPropertyDescriptor(Type.prototype, 'checkValidity');
  Object.defineProperty(Type.prototype, 'checkValidity', { ...check, value(...args) {
    return !this.willValidate || check.value.apply(this, args);
  } });
  const message = Object.getOwnPropertyDescriptor(Type.prototype, 'validationMessage');
  Object.defineProperty(Type.prototype, 'validationMessage', { ...message, get() {
    return this.willValidate ? message.get.call(this) : '';
  } });
}
