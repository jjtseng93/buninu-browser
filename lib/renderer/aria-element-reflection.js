import NativeElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import {withCustomElementReactions} from '../happy-dom/node-replace-all.js';
import {selectedContentReferenceChanged} from '../happy-dom/selected-content.js';
import {ariaElementAttributes, ariaAssociatedElements, setExplicitAriaReference,
  cachedAriaElements} from '../happy-dom/aria-element-references.js';

const object = value => value !== null && (typeof value === 'object' || typeof value === 'function');

/** Element's ARIAMixin reference family. Conversion belongs to the method's
 * realm; returned FrozenArrays belong to the receiver's realm. Native state
 * is shared across same-origin borrowed methods without reading author APIs. */
export function installElementReflection(prototype, realm, nodeOf, realmOf, tag = null) {
  const fail = message => {throw new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);};
  const element = value => {
    const native = nodeOf(value);
    return native?.nodeType === 1 ? native : fail('Expected an Element');
  };
  function sequence(value) {
    if (!object(value)) fail('Expected a sequence of Elements');
    const method = value[Symbol.iterator];
    if (typeof method !== 'function') fail('Expected an iterable sequence of Elements');
    const iterator = Reflect.apply(method, value, []);
    if (!object(iterator)) fail('Iterator must be an object');
    const next = iterator.next;
    if (typeof next !== 'function') fail('Iterator next must be callable');
    const nodes = [];
    while (true) {
      const step = Reflect.apply(next, iterator, []);
      if (!object(step)) fail('Iterator result must be an object');
      if (step.done) return nodes;
      // WebIDL sequence conversion does not call IteratorClose on failure.
      nodes.push(element(step.value));
    }
  }
  const receiver = value => {
    const native = element(value);
    const namespace=tag==='svg:a'?'http://www.w3.org/2000/svg':'http://www.w3.org/1999/xhtml';
    if (tag && (native.localName !== (tag==='svg:a'?'a':tag) || native.namespaceURI !== namespace))
      fail('Illegal invocation');
    return native;
  };
  const interest={interestForElement:'interestfor'};
  const attributes = tag === 'select' ? {selectedContentElement:'selectedcontentelement'}
    : tag==='button'?{popoverTargetElement:'popovertarget',commandForElement:'commandfor',...interest}
    : tag==='menuitem'?{commandForElement:'commandfor',...interest}
    : tag==='input'?{popoverTargetElement:'popovertarget'}:tag?interest:ariaElementAttributes;
  const selectedContent = node => node?.namespaceURI === 'http://www.w3.org/1999/xhtml' && node.localName === 'selectedcontent';
  for (const [property, attribute] of Object.entries(attributes)) {
    const single = property === 'ariaActiveDescendantElement' || Boolean(tag);
    Object.defineProperty(prototype, property, {configurable: true, enumerable: true,
      get() {
        const native = receiver(this), owner = realmOf(this);
        const nodes = ariaAssociatedElements(native, attribute, single);
        if (tag === 'select' && !selectedContent(nodes)) return null;
        if (single) return owner.wrap(nodes);
        return cachedAriaElements(native, attribute, nodes, values => {
          const result = new Array(values.length);
          Object.setPrototypeOf(result, owner.inputValueIntrinsics?.ArrayPrototype ?? Array.prototype);
          // CreateDataProperty avoids author Array.prototype indexed setters.
          for (let index = 0; index < values.length; index++) Object.defineProperty(result, index,
            {value: owner.wrap(values[index]), configurable: true, writable: true, enumerable: true});
          return Object.freeze(result);
        });
      },
      set(value) {
        const native = receiver(this);
        const nodes = value == null ? null : single ? [element(value)] : sequence(value);
        if (tag === 'select' && nodes && !selectedContent(nodes[0])) fail('Expected an HTMLSelectedContentElement');
        withCustomElementReactions(() => {
          if (nodes === null) {
            setExplicitAriaReference(native, attribute, null);
            Reflect.apply(NativeElement.prototype.removeAttributeNS, native, [null, attribute]);
          } else {
            Reflect.apply(NativeElement.prototype.setAttributeNS, native, [null, attribute, '']);
            setExplicitAriaReference(native, attribute, nodes);
            if (tag === 'select') selectedContentReferenceChanged(native);
          }
        });
      },
    });
  }
}
