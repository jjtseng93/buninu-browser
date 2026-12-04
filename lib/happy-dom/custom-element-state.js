// Per-element definition/state survives adoption and same-origin method
// borrowing without putting author-visible metadata on the DOM wrapper.
// Ordinary elements never acquire a record.
export const customElementStates = new WeakMap();
