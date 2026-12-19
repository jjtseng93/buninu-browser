import HTMLDetailsElement from '../../vendor/happy-dom/packages/happy-dom/src/nodes/html-details-element/HTMLDetailsElement.ts';

// Happy DOM toggles during bubbling through <details>. That misses stopped
// clicks and runs before ancestors can cancel the summary's default action.
delete HTMLDetailsElement.prototype.dispatchEvent;

const invalidators = new WeakMap();
export function observeDetailsActivation(document, invalidate) {
  invalidators.set(document, invalidate);
}

export function toggleDisclosure(details) {
  // Native activation bypasses page bindings. Mark layout pending before
  // writing open so even a synchronous toggle listener sees fresh geometry.
  if (details.isConnected) invalidators.get(details.ownerDocument)?.();
  details.open = !details.open;
}

export function activateSummary(summary) {
  const details = summary.parentElement;
  if (!(details instanceof HTMLDetailsElement)) return;
  for (const child of details.children) {
    if (child.tagName !== 'SUMMARY') continue;
    if (child === summary) toggleDisclosure(details);
    return;
  }
}
