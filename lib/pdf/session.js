// One private module instance per open document. A slow decoder never holds
// the controller or renderer event loop, and closing a tab releases its heap.
export const PDF_BYTE_LIMIT = 64 * 1024 * 1024;

export function createPdfSession(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.byteLength > PDF_BYTE_LIMIT)
    throw Error("PDF must be between 1 byte and 64 MiB.");
  const worker = new Worker(new URL("./worker.js", import.meta.url).href);
  const pending = new Map();
  let serial = 0, closed = false;

  function close(reason = "PDF closed") {
    if (closed) return;
    closed = true;
    for (const {reject, timer} of pending.values()) {
      clearTimeout(timer);
      reject(Error(reason));
    }
    pending.clear();
    worker.terminate();
  }
  worker.onerror = event => {
    event.preventDefault?.();
    close(event.message || "PDF worker failed");
  };
  worker.onmessage = ({ data: { id, result, error } }) => {
    const item = pending.get(id);
    if (!item) return;
    clearTimeout(item.timer);
    pending.delete(id);
    if (error) item.reject(Error(error));
    else item.resolve(result);
  };

  function request(command) {
    return new Promise((resolve, reject) => {
      if (closed) throw Error("PDF closed");
      if (pending.size >= 32) throw Error("Too many pending PDF requests.");
      const id = ++serial;
      const timer = setTimeout(() => close("PDF operation timed out."), 60000);
      pending.set(id, {resolve, reject, timer});
      try {
        // The controller retains the original download. Never transfer its buffer.
        worker.postMessage({id, command, bytes});
        bytes = undefined;
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  }
  return {request, close};
}
