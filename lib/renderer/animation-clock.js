// Animation time stays fixed through one task and its microtask checkpoint,
// or through an entire rendering opportunity. The ordinary performance clock
// remains live. Capture lazily: tasks without animations read no extra clock.
export function createAnimationClock({now, inTask}) {
  let taskTime = null, samplingTime = null, samplingDepth = 0;
  return {
    now() {
      if (samplingDepth) {
        if (samplingTime === null) {
          if (inTask()) taskTime ??= now();
          samplingTime = taskTime ?? now();
        }
        return samplingTime;
      }
      if (inTask()) return taskTime ??= now();
      // Host continuations not yet routed through a page task must keep
      // advancing; never leave them pinned to a long-finished task.
      return now();
    },
    clearTask() { taskTime = null; },
    beginSampling(timestamp = null) {
      if (!samplingDepth++) samplingTime = timestamp;
    },
    endSampling() {
      if (!--samplingDepth) samplingTime = null;
    },
  };
}
