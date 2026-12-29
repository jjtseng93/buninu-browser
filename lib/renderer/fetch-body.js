// IPC may deliver an entire backlog in one turn. Make buffered response bytes
// readable in bounded batches on networking tasks, leaving input and rendering
// opportunities between batches even when a page continuously awaits read().
const queueTask = globalThis.setImmediate;
const cancelTask = globalThis.clearImmediate;
const batchLimit = 64 * 1024;
export function createFetchBody(onCancel) {
  let chunks = [], head = 0, task = null, pendingRead = false, ended = false, closed = false;
  let streamController;
  function clear() {
    closed = true;
    chunks = [];
    if (task !== null) cancelTask(task);
    task = null;
  }
  function schedule() {
    if (closed || task !== null) return;
    if (head === chunks.length && ended) {
      clear();
      // EOF alone does not settle an outstanding BYOB read. Close first,
      // then return the reader's (possibly only partly filled) buffer.
      try { streamController.close(); }
      catch { return; } // An incomplete typed element has already errored the stream.
      streamController.byobRequest?.respond(0);
    } else if (pendingRead && head < chunks.length) task = queueTask(deliver);
  }
  function deliver() {
    task = null;
    pendingRead = false;
    const first = head;
    let size = chunks[head++].byteLength;
    while (head < chunks.length && size + chunks[head].byteLength <= batchLimit) size += chunks[head++].byteLength;
    let bytes = chunks[first];
    // A byte controller transfers the whole backing store. Never detach
    // adjacent IPC views or make bytes outside a slice visible to script.
    if (head > first + 1 || bytes.byteLength !== bytes.buffer.byteLength) {
      bytes = new Uint8Array(size);
      let offset = 0;
      for (let i = first; i < head; i++) {
        bytes.set(chunks[i], offset);
        offset += chunks[i].byteLength;
      }
    }
    chunks.fill(null, first, head);
    if (head === chunks.length) {
      chunks = [];
      head = 0;
    } else if (head >= 256 && head * 2 >= chunks.length) {
      chunks = chunks.slice(head);
      head = 0;
    }
    streamController.enqueue(bytes);
    schedule();
  }
  const body = new ReadableStream({
    type:'bytes',
    start(controller) { streamController = controller; },
    pull() { pendingRead = true; schedule(); },
    cancel(reason) { clear(); onCancel(reason); },
  }, {highWaterMark:0});
  return {
    body,
    enqueue(bytes) { if (!closed && bytes.byteLength) { chunks.push(bytes); schedule(); } },
    close() { ended = true; schedule(); },
    error(reason) { if (!closed) { clear(); streamController.error(reason); } },
  };
}
