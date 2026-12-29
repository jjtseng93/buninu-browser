// Selector matching and trusted pointer state share native node identity.
// A synthetic pointerover event doesn't move the pointer.
export const interestSources=new WeakMap();
export const interestTargets=new WeakMap();
export const interestHoverObservers=new WeakMap();
