import { drainMicrotasks } from "bun:jsc";
import { createTimers } from "./timers.js";

// Older Bun checkpoints also dispatched queued event-loop tasks. Although
// 1.4.3 stable fixed this, Bun.version hides the suffix of unsafe 1.4.3
// canaries. Require the later 1.4.4 branch and keep unknown channels on timers.
export function supportsFrameCheckpoint(version = Bun.version) {
  const match = typeof version === "string"
    && /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-canary(?:\.(?:0|[1-9]\d*))?)?$/.exec(version);
  return !!match && Bun.semver.order(match[1], "1.4.4") >= 0;
}

/** One callback collection per document, with a checkpoint between callbacks. */
export function createAnimationFrames({ invoke, now, checkpoint = drainMicrotasks,
  frameTimers = null, afterFrame = null, waitForPresentation = null,
  beforeFrame = null, beginFrame = null, beforeMeasurement = null, endFrame = null, serviceFrame = null, toTimestamp = time => time }) {
  let nextWakeId = 1;
  // A private timer collection keeps frame handles separate from Window timers.
  // timerTask=false also prevents a frame inheriting a timer's nesting clamp.
  const timers = frameTimers ?? createTimers({ invoke: callback => callback(), nextId: () => nextWakeId++ });
  const callbacks = new Map();
  let nextHandle = 0, wake = null, running = false, disposed = false, serviceRequested = false;

  let measurement = null, scrollSteps = null, videoSteps = null;
  const hasWork = () => callbacks.size || serviceRequested || measurement !== null || scrollSteps !== null || videoSteps !== null;
  let lastFrameTime = now(), previousWork = 0;
  let overrun = 0, lastEnd = 0, burstCost = 0;
  // An idle document has no outstanding refresh timer. Schedule a task
  // immediately if its minimum frame interval has already elapsed.
  const remainingInterval = () => Math.max(0, Math.ceil(16 - (now() - lastFrameTime)));
  function arm(delay) {
    if (!disposed && !waitingForPresentation && wake === null && !running && hasWork()) {
      wake = timers.schedule(deliver, delay ?? remainingInterval(), false, false);
    }
  }
  let waitingForPresentation = false, presentationGranted = false;
  let yielded = false;
  function deliver(flushing = false) {
    wake = null;
    if (disposed) return;
    if (!presentationGranted && waitForPresentation?.(()=>{
      waitingForPresentation=false;
      presentationGranted=true;
      arm(0);
    })) {
      waitingForPresentation=true;
      return;
    }
    const canYield = !flushing && !presentationGranted && !yielded;
    presentationGranted=false;
    running = true;
    // Finish pre-frame work before sampling the shared animation clock.
    let urgent;
    try { urgent = beforeFrame?.(previousWork || (callbacks.size > 1 ? burstCost : 0)); }
    catch (error) { running = false; arm(); throw error; }
    // Reschedule the unopened batch at most once. Explicit paints and
    // granted presentations must finish synchronously.
    yielded = canYield && urgent === true && !disposed && hasWork();
    if (yielded) {
      running = false;
      arm(0);
      return;
    }
    if (disposed) { running = false; return; }
    const frameTime = now(), timestamp = toTimestamp(frameTime);
    lastFrameTime = frameTime;
    try {
      beginFrame?.(frameTime);
      if (scrollSteps) {
        const flush = scrollSteps;
        scrollSteps = null;
        flush();
        checkpoint?.();
      }
      if(serviceRequested){serviceRequested=false;serviceFrame?.(frameTime);checkpoint?.();}
      // Video callbacks run before rAF and share its timestamp. An rAF
      // scheduled by one of them participates in this same frame.
      if(!disposed&&videoSteps){
        const flush=videoSteps;
        videoSteps=null;
        flush(timestamp);
        checkpoint?.();
      }
      // Animation readiness and its microtasks precede the rAF procedure.
      // Capture here so callbacks registered by ready reactions join this
      // frame, while callbacks registered by rAF itself wait for the next one.
      const handles = [...callbacks.keys()];
      for (const handle of handles) {
        if (disposed) break;
        const callback = callbacks.get(handle);
        if (callback === undefined) continue;
        callbacks.delete(handle);
        // invoke reports page exceptions. Drain the complete promise/microtask
        // queue here, without yielding unrelated timers or I/O between callbacks.
        try { invoke(callback, timestamp); }
        finally { checkpoint?.(); }
      }
      // Coalesce geometry reads after author animation writes and their
      // microtasks. Changes from observer callbacks belong to a later pass.
      if (!disposed) beforeMeasurement?.(now());
      if (!disposed && measurement) {
        const measure = measurement;
        measurement = null;
        measure();
      }
    } finally {
      // Paint belongs after this complete callback batch and its microtasks,
      // before the next animation opportunity can overtake presentation.
      try { if(!disposed)afterFrame?.(); }
      finally {
        // Exclude pre-frame idle work. Keep the normal estimate for
        // consecutive frames and remember overruns for a new burst.
        if (beforeFrame) {
          lastEnd = now();
          const duration = lastEnd - frameTime;
          previousWork = hasWork() ? duration : 0;
          overrun = duration > 16 ? duration : 0;
          burstCost = 0;
        }
        endFrame?.();
        running = false;
        // Callbacks registered during delivery, including its microtasks, belong
        // to the next frame. Long callbacks do not add another fixed 16 ms delay.
        arm();
      }
    }
  }
  return {
    get pending() { return !!hasWork(); },
    // A renderer-requested paint is also a rendering opportunity. Complete
    // this frame's callbacks before exposing intermediate script scrolls.
    flush(onlyDue = false) {
      if (waitingForPresentation) return false;
      if (disposed || running || !hasWork() || onlyDue && remainingInterval() > 0) return true;
      if (wake !== null) timers.cancel(wake);
      wake = null;
      deliver(true);
      return !waitingForPresentation;
    },
    request(callback) {
      if (typeof callback !== "function") throw new TypeError("requestAnimationFrame callback must be a function");
      do { nextHandle = (nextHandle + 1) >>> 0; } while (callbacks.has(nextHandle));
      const handle = nextHandle;
      if (!disposed) {
        // Measure the idle gap at registration. A busy renderer may
        // delay delivery long after the next batch was already queued.
        if (!running && !callbacks.size && overrun)
          burstCost = now() - lastEnd < 1000 ? overrun : 0;
        callbacks.set(handle, callback);
        arm();
      }
      return handle;
    },
    requestMeasurement(callback) {
      if (!disposed) { measurement = callback; arm(); }
      return callback;
    },
    cancelMeasurement(callback) {
      if (measurement !== callback) return;
      measurement = null;
      if (!hasWork() && wake !== null) { timers.cancel(wake); wake = null; yielded = false; }
    },
    // Internal service work has no author-visible/cancelable rAF handle.
    requestVideoSteps(callback) {
      if (!disposed) { videoSteps = callback; arm(); }
    },
    requestScrollSteps(callback) {
      if (!disposed) { scrollSteps = callback; arm(); }
    },
    requestService(){if(!disposed){serviceRequested=true;arm(16);}},
    cancelService(){
      serviceRequested=false;
      if(!hasWork()&&wake!==null){timers.cancel(wake);wake=null;yielded=false;}
    },
    cancel(handle) {
      callbacks.delete(+handle >>> 0);
      if (!hasWork() && wake !== null) {
        timers.cancel(wake);
        wake = null; yielded = false;
      }
    },
    dispose() {
      disposed = true;
      serviceRequested=false;
      measurement = null;
      scrollSteps = null;
      videoSteps = null;
      callbacks.clear();
      timers.dispose();
      wake = null;
    },
  };
}
