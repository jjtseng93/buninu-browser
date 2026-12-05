// Synchronously entered page tasks share one event-loop timestamp, including
// reads through another Window. No clock is read until an animation needs it.
let sharedTaskDepth=0,sharedTaskTime=null;
export function enterAnimationTask(timestamp=null){if(!sharedTaskDepth++)sharedTaskTime=timestamp;}
export function leaveAnimationTask(){if(!--sharedTaskDepth)sharedTaskTime=null;}
// Animation time stays fixed through one task and its microtask checkpoint,
// or through an entire rendering opportunity. The ordinary performance clock
// remains live. Capture lazily: tasks without animations read no extra clock.
export function createAnimationClock({now, inTask}) {
  let taskTime = null, samplingTime = null, samplingDepth = 0;
  return {
    enterTask() { enterAnimationTask(samplingDepth ? samplingTime : null); },
    now() {
      if (samplingDepth) {
        if (samplingTime === null) {
          if (sharedTaskDepth) sharedTaskTime ??= now();
          if (inTask()) taskTime ??= sharedTaskTime ?? now();
          samplingTime = sharedTaskTime ?? taskTime ?? now();
        }
        return samplingTime;
      }
      if (sharedTaskDepth) return sharedTaskTime ??= now();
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
