import HTMLElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-element/HTMLElement.ts';
import {hiddenState} from './hidden-state.js';
import HTMLInputElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-input-element/HTMLInputElement.ts';
import HTMLButtonElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-button-element/HTMLButtonElement.ts';
import HTMLDetailsElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-details-element/HTMLDetailsElement.ts';
import HTMLIFrameElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-iframe-element/HTMLIFrameElement.ts';
import HTMLImageElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-image-element/HTMLImageElement.ts';
import HTMLOListElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-o-list-element/HTMLOListElement.ts';
import HTMLLIElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-li-element/HTMLLIElement.ts';
import {listInteger} from './list-attributes.js';
import { documentBaseURL } from './document-base.js';

// HTML reflection reads/writes null-namespace content attributes. getAttribute
// must still return the first qualified-name match, including other namespaces.
const inputTypes = new Set(['hidden','text','search','tel','url','email','password','date','month',
  'week','time','datetime-local','number','range','color','checkbox','radio','file','submit','image','reset','button']);
Object.defineProperty(HTMLInputElement.prototype, 'type', { configurable: true, enumerable: true,
  get() {
    const value = (this.getAttributeNS(null, 'type') ?? '').replace(/[A-Z]/g, c => c.toLowerCase());
    return inputTypes.has(value) ? value : 'text';
  },
  set(value) { this.setAttributeNS(null, 'type', value); },
});
for (const [ctor, name, fallback] of [[HTMLOListElement, 'start', 1], [HTMLLIElement, 'value', 0]]) {
  Object.defineProperty(ctor.prototype, name, { configurable: true, enumerable: true,
    get() { return listInteger(this, name) ?? fallback; },
    set(value) { this.setAttributeNS(null, name, String(+value | 0)); },
  });
}
Object.defineProperty(HTMLButtonElement.prototype, 'type', {configurable:true,enumerable:true,
  get(){
    const type=this.getAttributeNS(null,'type')?.toLowerCase();
    if(type==='button'||type==='reset'||type==='submit')return type;
    return this.hasAttributeNS(null,'command')||this.hasAttributeNS(null,'commandfor')||
      (this.parentElement?.localName==='select'&&this.parentElement.namespaceURI===this.namespaceURI)?'button':'submit';
  },
  set(value){this.setAttributeNS(null,'type',value)},
});
for (const {prototype} of [HTMLButtonElement, HTMLInputElement]) {
  Object.defineProperty(prototype, 'popoverTargetAction', { configurable: true, enumerable: true,
    get() {
      const action = this.getAttributeNS(null, 'popovertargetaction')?.toLowerCase();
      return action === 'show' || action === 'hide' ? action : 'toggle';
    },
    set(value) { this.setAttributeNS(null, 'popovertargetaction', value); },
  });
}
Object.defineProperty(HTMLDetailsElement.prototype, 'open', { configurable: true, enumerable: true,
  get() { return this.hasAttributeNS(null, 'open'); },
  set(value) {
    if (value) this.setAttributeNS(null, 'open', '');
    else this.removeAttributeNS(null, 'open');
  },
});
Object.defineProperty(HTMLImageElement.prototype, 'loading', { configurable: true, enumerable: true,
  get() {
    const keyword = this.getAttributeNS(null, 'loading')?.toLowerCase();
    return keyword === 'lazy' || keyword === 'eager' ? keyword : 'auto';
  },
  set(value) { this.setAttributeNS(null, 'loading', value); },
});
Object.defineProperty(HTMLIFrameElement.prototype, 'src', { configurable: true, enumerable: true,
  get() {
    const value = this.getAttributeNS(null, 'src');
    if (value === null) return '';
    try { return new URL(value, documentBaseURL(this)).href; }
    catch { return value; }
  },
  set(value) { this.setAttributeNS(null, 'src', value); },
});

Object.defineProperty(HTMLElement.prototype, 'hidden', { configurable:true, enumerable:true,
  get() { return hiddenState(this.getAttributeNS(null, 'hidden')); },
  set(value) {
    if (!value) this.removeAttributeNS(null, 'hidden');
    else this.setAttributeNS(null, 'hidden', hiddenState(value) === 'until-found' ? 'until-found' : '');
  },
});
