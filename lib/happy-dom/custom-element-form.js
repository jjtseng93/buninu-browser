import {customElementStates} from './custom-element-state.js';
import {submitBehaviorOf} from './element-behavior-state.js';
import {formOwner} from './radio-groups.js';
import {disabledByFieldset} from './form-disabled.js';
import {markEventTrusted} from './event-state.js';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const HTML = 'http://www.w3.org/1999/xhtml';
const identity = element => element?.[S.proxy] ?? element;
const records = new WeakMap();
const defaultError = (name, message) => name === 'TypeError'
  ? new TypeError(message) : new DOMException(message, name);
export const customElementValidityFlags = Object.freeze([
  'badInput', 'customError', 'patternMismatch', 'rangeOverflow', 'rangeUnderflow',
  'stepMismatch', 'tooLong', 'tooShort', 'typeMismatch', 'valueMissing',
]);
const emptyValidity = Object.freeze(Object.fromEntries([
  ...customElementValidityFlags.map(name => [name, false]), ['valid', true],
]));
const definitionState = element => customElementStates.get(identity(element));
const enqueueFormReaction = (element, name, args, defer = false) =>
  definitionState(element)?.definition.enqueueFormReaction?.(element, name, args, defer);

// Internals may be used from the constructor while an upgrade is in progress.
// Listed-element collections and form algorithms must wait until it completes.
export function isFormAssociatedCustomElementTarget(element) {
  const state = definitionState(element);
  return element?.namespaceURI === HTML && state?.autonomous === true
    && state.definition?.formAssociated === true
    && (state.state === 'custom' || state.state === 'precustomized');
}
export function isFormAssociatedCustomElement(element) {
  return isFormAssociatedCustomElementTarget(element) && definitionState(element).state === 'custom';
}
export function customElementFormState(element) { return records.get(identity(element)) ?? null; }
export function ensureCustomElementFormState(element, error = defaultError) {
  element = identity(element);
  if (!isFormAssociatedCustomElementTarget(element))
    throw error('NotSupportedError', 'The element is not a form-associated custom element');
  let state = records.get(element);
  if (!state) {
    state = {value: null, restoreState: null, validity: emptyValidity, message: '', anchor: element,
      owner: null, disabled: false};
    records.set(element, state);
  }
  return state;
}
export function customElementFormOwner(element) {
  return isFormAssociatedCustomElement(element) ? formOwner(identity(element)) : null;
}
export function customElementDisabled(element) {
  return isFormAssociatedCustomElementTarget(element)
    && (element.hasAttributeNS(null, 'disabled') || disabledByFieldset(element));
}
function inDatalist(element) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement)
    if (parent.namespaceURI === HTML && parent.localName === 'datalist') return true;
  return false;
}
export function customElementWillValidate(element) {
  return isFormAssociatedCustomElementTarget(element) && !customElementDisabled(element)
    && !element.hasAttributeNS(null, 'readonly') && !inDatalist(element);
}

// The renderer performs WebIDL conversion/branding first. FormData arrives as
// its trusted entry list; strings and immutable File values remain themselves.
// Snapshot both the list and each entry, never retain a mutable FormData list.
const snapshotValue = value => Array.isArray(value)
  ? Object.freeze(value.map(([name, item]) => Object.freeze([name, item]))) : value ?? null;
export function setCustomElementFormValue(element, value, restoreState = value, error = defaultError) {
  const state = ensureCustomElementFormState(element, error);
  const copied = snapshotValue(value);
  state.value = copied;
  state.restoreState = value === restoreState ? copied : snapshotValue(restoreState);
}
export function customElementFormEntries(element, submitter = null) {
  if (!isFormAssociatedCustomElement(element) || customElementDisabled(element) || inDatalist(element)) return [];
  const scalar = String.prototype.toWellFormed;
  const behavior = submitBehaviorOf(element);
  if (behavior) return identity(element) === identity(submitter) && behavior.name
    ? [[scalar.call(behavior.name), scalar.call(behavior.value)]] : [];
  const value = records.get(identity(element))?.value;
  if (value == null) return [];
  const entry = (name, value) => [scalar.call(name), typeof value === 'string' ? scalar.call(value) : value];
  if (Array.isArray(value)) return value.map(([name, value]) => entry(name, value));
  const name = element.getAttributeNS(null, 'name') ?? '';
  return name ? [entry(name, value)] : [];
}

function containsShadowIncluding(element, anchor) {
  element = identity(element);
  for (let node = identity(anchor); node; node = node.parentNode ?? (node.nodeType === 11 ? node.host : null))
    if (identity(node) === element) return true;
  return false;
}
// flags/message/anchor have already undergone WebIDL conversion. Keep failed
// validation atomic; the prior flags, message and anchor remain unchanged.
export function setCustomElementValidity(element, flags, message = '', anchor = null, error = defaultError) {
  element = identity(element);
  const state = ensureCustomElementFormState(element, error), validity = {};
  let valid = true;
  for (const name of customElementValidityFlags) {
    validity[name] = Boolean(flags[name]);
    if (validity[name]) valid = false;
  }
  if (!valid && !message) throw error('TypeError', 'Invalid controls require a nonempty validation message');
  anchor = anchor == null ? element : identity(anchor);
  if (!containsShadowIncluding(element, anchor))
    throw error('NotFoundError', 'The validation anchor must be a shadow-including descendant');
  validity.valid = valid;
  state.validity = Object.freeze(validity);
  state.message = message.replace(/\r\n?/g, '\n');
  state.anchor = anchor;
}
export function customElementValidity(element) { return records.get(identity(element))?.validity ?? emptyValidity; }
export function customElementValidationMessage(element) {
  const state = records.get(identity(element));
  return state && !state.validity.valid ? state.message : '';
}
export function customElementValidationAnchor(element) { return records.get(identity(element))?.anchor ?? identity(element); }
export function checkCustomElementValidity(element, onUnhandled) {
  if (!customElementWillValidate(element) || customElementValidity(element).valid) return true;
  element = identity(element);
  const document = element.ownerDocument;
  const unhandled = element.dispatchEvent(markEventTrusted(new element[S.window].Event('invalid', {cancelable: true})));
  if (unhandled && onUnhandled && element.isConnected && element.ownerDocument === document)
    onUnhandled(customElementValidationAnchor(element), customElementValidationMessage(element));
  // Canceling invalid suppresses interactive reporting, not the invalid result.
  return false;
}

// enqueue is the renderer's custom-element reaction queue, never an author
// method lookup. Call after successful construction and relevant tree/attribute
// changes; unchanged owner/disabledness must not trigger extra callbacks.
export function syncCustomElementFormState(element, enqueue = enqueueFormReaction) {
  if (!isFormAssociatedCustomElement(element)) return false;
  element = identity(element);
  const state = ensureCustomElementFormState(element), owner = customElementFormOwner(element), disabled = customElementDisabled(element);
  const ownerChanged = state.owner !== owner, disabledChanged = state.disabled !== disabled;
  state.owner = owner; state.disabled = disabled;
  if (!ownerChanged && !disabledChanged) return false;
  const definition = definitionState(element).definition;
  const batch = enqueue === enqueueFormReaction && definition.enqueueFormReactions;
  if (ownerChanged && disabledChanged && batch) {
    // Both transitions precede any author callback. Append them together so a
    // callback's nested mutation cannot overtake the original disabled change.
    batch.call(definition, element, [['formAssociatedCallback', [owner]], ['formDisabledCallback', [disabled]]]);
    return true;
  }
  if (ownerChanged) enqueue(element, 'formAssociatedCallback', [owner]);
  if (disabledChanged) enqueue(element, 'formDisabledCallback', [disabled]);
  return ownerChanged || disabledChanged;
}
// Reset does not clear the submission value or validity automatically. The
// author owns their reset logic; drain these reactions after built-ins reset.
export function resetCustomElementForm(element, enqueue = enqueueFormReaction, defer = false) {
  if (isFormAssociatedCustomElement(element)) enqueue(identity(element), 'formResetCallback', [], defer);
}
