// Each page realm owns its global fallback. Active entries are shared by
// constructor identity so a same-origin constructor using another realm's
// HTMLElement can still consume its current scoped construction stack. The same author constructor may be
// registered in multiple registries, under different names. Only the active
// DOM construction/upgrade determines a scoped definition; a direct new call
// outside it must still resolve through the global registry.
const activeDefinitions = new WeakMap();
let activeCount = 0;

export function createCustomElementConstruction(globalDefinitions) {
  return {
    definition(constructor) {
      return (activeCount && activeDefinitions.get(constructor)) || globalDefinitions.get(constructor);
    },
    run(constructor, definition, callback) {
      const previous = activeDefinitions.get(constructor);
      activeDefinitions.set(constructor, definition);
      activeCount++;
      try { return callback(); }
      finally {
        if (previous === undefined) activeDefinitions.delete(constructor);
        else activeDefinitions.set(constructor, previous);
        activeCount--;
      }
    },
    hasActiveConstruction() { return activeCount !== 0; },
  };
}
