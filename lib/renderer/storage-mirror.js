const enqueue = globalThis.queueMicrotask;
// This renderer serves one top-level origin. Only same-origin frames share
// the maps. No profile path or database handle crosses the IPC boundary.
class Mirror extends Map {
  constructor(rows, changed) {
    super();
    for (const [key, value] of rows) super.set(key, value);
    this.changed = changed;
  }
  set(key, value) {
    if (this.get(key) !== value) {
      super.set(key, value);
      this.changed(key, value);
    }
    return this;
  }
  delete(key) {
    if (!super.delete(key)) return false;
    this.changed(key, null);
    return true;
  }
  clear() {
    if (!this.size) return;
    super.clear();
    this.changed(null, null);
  }
}

export function storageMirror(snapshot, send) {
  const { origin } = snapshot;
  let pending = [];
  function flush() {
    if (!pending.length) return;
    const changes = pending;
    pending = [];
    send({type:"storage-delta", origin, changes});
  }
  function map(kind) {
    return new Mirror(snapshot[kind], (key, value) => {
      // Only collapse adjacent overwrites. A delete followed by reinsert
      // changes key order and must reach the controller as two operations.
      const prev = pending.at(-1);
      if (value !== null && prev && prev[0] === kind && prev[1] === key && prev[2] !== null) {
        prev[2] = value;
        return;
      }
      pending.push([kind, key, value]);
      if (pending.length === 1) enqueue(flush);
      if (pending.length >= 256) flush();
    });
  }
  const maps = {local:map("local"), session:map("session")};
  // Applying a controller notification must not echo it back as a local edit.
  function apply(changes){
    for(const [kind,key,value] of changes){
      const area=maps[kind];
      if(key===null)Map.prototype.clear.call(area);
      else if(value===null)Map.prototype.delete.call(area,key);
      else Map.prototype.set.call(area,key,value);
    }
  }
  return { origin, maps, flush, apply };
}
