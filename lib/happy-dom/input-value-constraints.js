import HTMLInputElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-input-element/HTMLInputElement.ts';
import HTMLInputElementValueSanitizer from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-input-element/HTMLInputElementValueSanitizer.ts';
import ValidityState from '../../vendor/happy-dom/packages/happy-dom/src/validity-state/ValidityState.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import { sanitizeRange, typedInputTypes, parseInputValue, parseNumberAttribute, inputStep, inputStepMismatch } from './input-value-types.js';
import { discardNumberDraft, incompleteNumber, resetTextControlEditState } from './text-control-edit-state.js';

const sanitize = HTMLInputElementValueSanitizer.sanitize;
HTMLInputElementValueSanitizer.sanitize = function(input, value) {
  const type=input.type;
  if(type==='range')return sanitizeRange(input,value);
  if(type==='color')return Bun.color(value.trim(),'hex')??'#000000';
  if(typedInputTypes.has(type))return parseInputValue(type,value)?.text??'';
  if(type==='url'||type==='email'){
    const trim=s=>s.replace(/^[\t\f ]+|[\t\f ]+$/g,'');
    value=value.replace(/[\r\n]/g,'');
    return type==='email'&&input.multiple?value.split(',').map(trim).join(','):trim(value);
  }
  return sanitize.call(this,input,value);
};

const sanitized = new Set([...typedInputTypes,'range','color','text','search','tel','url','email','password']);
const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
Object.defineProperty(HTMLInputElement.prototype, 'value', { ...valueDescriptor, get() {
  // Parsing and form reset leave the dirty value flag clear. Reading must
  // not change defaultValue or prevent subsequent attribute updates.
  if(this[S.value]===null&&sanitized.has(this.type))
    return HTMLInputElementValueSanitizer.sanitize(this,this.getAttributeNS(null,'value')??'');
  return valueDescriptor.get.call(this);
} });

for(const hook of [S.onSetAttribute,S.onRemoveAttribute]){
  const changed=HTMLInputElement.prototype[hook];
  HTMLInputElement.prototype[hook]=function(attribute,...args){
    const result=changed.call(this,attribute,...args);
    if(attribute.namespaceURI!==null||this[S.value]===null)return result;
    const name=attribute.localName;
    if(name==='type'&&this.type!=='number')discardNumberDraft(this);
    if(name==='type'&&sanitized.has(this.type)||
       this.type==='range'&&['min','max','step','value'].includes(name)||
       this.type==='email'&&name==='multiple'){
      const normalized=HTMLInputElementValueSanitizer.sanitize(this,this[S.value]);
      if(normalized!==this[S.value]){
        this[S.value]=normalized;
        resetTextControlEditState(this);
      }
    }
    return result;
  };
}

function numberFor(type, source) {
  return type === 'number' || type === 'range' ? parseNumberAttribute(source) : parseInputValue(type, source)?.value ?? null;
}

function control(element) {
  if (element.localName !== 'input' || !(typedInputTypes.has(element.type) || element.type === 'range')) return null;
  const type = element.type, value = parseInputValue(type, element.value)?.value;
  if (value === undefined) return null;
  return { type, value, min: numberFor(type, element.getAttributeNS(null, 'min')), max: numberFor(type, element.getAttributeNS(null, 'max')) };
}

// The two range selectors are not complements. Non-steppable and barred
// controls match neither, as do populated controls without a usable bound.
export function inputRangeState(element) {
  if (element.localName !== 'input' || !element.willValidate ||
      !(typedInputTypes.has(element.type) || element.type === 'range')) return null;
  const state = control(element);
  if (!state) return true;
  if (state.type !== 'range' && state.min === null && state.max === null) return null;
  return !outside(state, 'rangeUnderflow') && !outside(state, 'rangeOverflow');
}

function outside({type, value, min, max}, property) {
  if (type === 'range') { min ??= 0; max ??= 100; }
  // The time domain wraps at midnight. The gap between max and min lies
  // outside both ends; ordinary numeric/date min > max does not wrap.
  if (type === 'time' && min !== null && max !== null && min > max) return value > max && value < min;
  return property === 'rangeUnderflow' ? min !== null && value < min : max !== null && value > max;
}

for (const property of ['rangeUnderflow', 'rangeOverflow']) {
  Object.defineProperty(ValidityState.prototype, property, {
    ...Object.getOwnPropertyDescriptor(ValidityState.prototype, property),
    get() {
      const state = control(this.element);
      return state !== null && outside(state, property);
    },
  });
}

Object.defineProperty(ValidityState.prototype, 'stepMismatch', {
  ...Object.getOwnPropertyDescriptor(ValidityState.prototype, 'stepMismatch'),
  get() {
    const element = this.element, state = control(element);
    if (!state) return false;
    const attribute = element.getAttributeNS(null, 'step');
    if (attribute !== null && /^[aA][nN][yY]$/.test(attribute)) return false;
    const defaults = inputStep(state.type), parsed = parseNumberAttribute(attribute);
    const step = parsed !== null && parsed > 0 ? parsed : defaults.default;
    const base = state.min ?? numberFor(state.type, element.getAttributeNS(null, 'value')) ?? defaults.base;
    return inputStepMismatch(state.value, base, step, defaults.scale);
  },
});

const badInput = Object.getOwnPropertyDescriptor(ValidityState.prototype, 'badInput');
Object.defineProperty(ValidityState.prototype, 'badInput', { ...badInput, get() {
  const element = this.element;
  if(incompleteNumber(element))return true;
  if (element.localName === 'input' && ['number', 'range'].includes(element.type) && parseInputValue(element.type, element.value)) return false;
  return badInput.get.call(this);
} });
