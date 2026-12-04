// Preserve an object's own accessor shape without installing hundreds of
// descriptors for callers that only read one property. Reflection and writes
// materialize the original descriptors before applying ordinary object rules.
// Optional indexed names model a live read-only WebIDL indexed getter. Named
// reads retain the same early accessor path without resolving that collection.
function indexOf(property) {
  if (typeof property !== 'string') return -1;
  const first=property.charCodeAt(0);
  if (first<48 || first>57) return -1;
  const index=Number(property);
  return index>=0 && index<0xffffffff && Math.floor(index)===index && String(index)===property ? index : -1;
}

export function lazyOwnAccessors(target, descriptors, setUnknown, indexedNames) {
  let materialized = false;
  const materialize = () => {
    if (!materialized) {
      Object.defineProperties(target, descriptors);
      materialized = true;
    }
  };
  return new Proxy(target, {
    get(target, property, receiver) {
      if (!materialized && Object.hasOwn(descriptors, property))
        return Reflect.apply(descriptors[property].get, receiver, []);
      if (indexedNames) {
        const index=indexOf(property);
        if (index>=0) {
          const names=indexedNames();
          if (index<names.length) return names[index];
        }
      }
      return Reflect.get(target, property, receiver);
    },
    has(target, property) {
      if (!materialized && Object.hasOwn(descriptors, property)) return true;
      if (indexedNames) {
        const index=indexOf(property);
        if (index>=0 && index<indexedNames().length) return true;
      }
      return Reflect.has(target, property);
    },
    set(target, property, value, receiver) {
      if (!materialized && Object.hasOwn(descriptors, property)) {
        const setter = descriptors[property].set;
        if (!setter) return false;
        Reflect.apply(setter, receiver, [value]);
        return true;
      }
      if (indexedNames && indexOf(property)>=0) return false;
      if (setUnknown) setUnknown(target, property);
      materialize();
      return Reflect.set(target, property, value, receiver);
    },
    ownKeys(target) {
      materialize();
      return indexedNames ? [...indexedNames().map((_,index)=>String(index)),...Reflect.ownKeys(target)] : Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, property) {
      if (indexedNames) {
        const index=indexOf(property);
        if(index>=0){
          const names=indexedNames();
          return index<names.length ? {value:names[index],writable:false,enumerable:true,configurable:true} : undefined;
        }
      }
      materialize(); return Reflect.getOwnPropertyDescriptor(target, property);
    },
    defineProperty(target, property, descriptor) {
      if (indexedNames && indexOf(property)>=0) return false;
      materialize(); return Reflect.defineProperty(target, property, descriptor);
    },
    deleteProperty(target, property) {
      if (indexedNames) {
        const index=indexOf(property);
        if(index>=0) return index>=indexedNames().length;
      }
      materialize(); return Reflect.deleteProperty(target, property);
    },
    preventExtensions(target) {
      // Live virtual indexes cannot be fixed by sealing a detached declaration.
      if (indexedNames) return false;
      materialize(); return Reflect.preventExtensions(target);
    },
  });
}
