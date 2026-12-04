// Per-element definition/state survives adoption and same-origin method
// borrowing without putting author-visible metadata on the DOM wrapper.
// Ordinary elements never acquire a record.
export const customElementStates = new WeakMap();

// :defined describes the element's state, not whether its name exists in a
// registry. A detached candidate stays undefined until it is actually upgraded.
export function customElementIsDefined(element) {
  const state = customElementStates.get(element);
  if (state) return state.state === 'custom' || state.state === 'precustomized';
  return null; // The native matcher handles ordinary/non-page elements.
}
