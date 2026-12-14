// One timer and one in-flight transaction for the whole profile.
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = HIGH_WATER / 2;

export class Writeback {
  interval = 250;
  keys = 256;
  bytes = 256 * 1024;
  #smooth = 0;
  #last = -Infinity;
  #timer;
  #flight;
  #queues = new Map();
  #error;
  #closing = false;
  #urgent = 0;
  #queuedBytes = 0;
  #pressure = false;

  constructor(write, clock = { now: () => performance.now(), setTimeout, clearTimeout }) {
    this.write = write;
    this.clock = clock;
  }

  enqueue(kind, id, change, size, urgent = false) {
    // A terminal failure has already been reported and will reject close.
    // Do not keep allocating queue entries if writes cannot make progress.
    if (this.#error) return;
    let queue = this.#queues.get(kind);
    if (!queue) this.#queues.set(kind, queue = new Map());
    if (change.key === null) {
      // A clear is a barrier. Later inserts must stay behind it.
      for (const [key, pending] of queue) {
        if (pending.change.origin !== change.origin) continue;
        this.#accountRemoval(pending);
        queue.delete(key);
      }
    }
    const prev = queue.get(id);
    if (prev) this.#accountRemoval(prev);
    const since = prev?.since ?? this.clock.now();
    queue.set(id, { since, size, change, urgent });
    this.#queuedBytes += size;
    if (urgent && ++this.#urgent === 1) this.#cancel();
    // Under pressure, keep yielding between bounded transactions but
    // stop accumulating an entire interval of additional changes.
    if (!this.#pressure && this.#queuedBytes >= HIGH_WATER) {
      this.#pressure = true;
      this.#cancel();
    }
    this.#schedule();
  }

  #accountRemoval(entry) {
    this.#queuedBytes -= entry.size;
    if (entry.urgent) this.#urgent--;
    if (this.#queuedBytes <= LOW_WATER) this.#pressure = false;
  }

  #cancel() {
    if (this.#timer != null) this.clock.clearTimeout(this.#timer);
    this.#timer = null;
  }

  #oldest() {
    let oldest;
    for (const [kind, queue] of this.#queues) {
      const first = queue.values().next().value;
      if (first && (!oldest || first.since < oldest.since)) oldest = { kind, queue, since:first.since };
    }
    return oldest;
  }

  #schedule() {
    if (this.#flight || this.#timer != null || this.#closing || this.#error) return;
    const oldest = this.#oldest();
    if (!oldest) return;
    const now = this.clock.now();
    const due = this.#urgent || this.#pressure ? now : Math.min(oldest.since + 5000, Math.max(oldest.since, this.#last) + this.interval);
    this.#timer = this.clock.setTimeout(() => {
      this.#timer = null;
      this.#start(Math.max(0, this.clock.now() - due));
    }, Math.max(0, due - now));
  }

  #start(lag) {
    const { kind, queue } = this.#oldest();
    const changes = [];
    let bytes = 0;
    for (const [id, entry] of queue) {
      if (changes.length && (changes.length >= this.keys || bytes + entry.size > this.bytes)) break;
      changes.push(entry.change);
      this.#accountRemoval(entry);
      bytes += entry.size;
      queue.delete(id);
    }
    this.#flight = this.#commit(kind, changes, lag).catch(error => {
      this.#error = error;
      this.#queues.clear();
      console.error("buninu-browser: profile write failed", error.code ?? "storage error");
    }).finally(() => {
      this.#flight = null;
      this.#last = this.clock.now();
      this.#schedule();
    });
  }

  async #commit(kind, changes, lag) {
    for (let attempt = 0; ; attempt++) {
      try {
        const ms = await this.write({kind, changes});
        if (ms > 8 || lag > 16) {
          this.interval = Math.min(4000, this.interval * 2);
          this.#smooth = 0;
          if (ms > 8 && changes.length > 1) {
            this.keys = Math.max(16, this.keys / 2);
            this.bytes = Math.max(16384, this.bytes / 2);
          }
        } else if (ms < 2 && lag < 4) {
          if (++this.#smooth === 4) {
            this.interval = Math.max(250, this.interval / 2);
            this.keys = Math.min(256, this.keys * 2);
            this.bytes = Math.min(262144, this.bytes * 2);
            this.#smooth = 0;
          }
        } else this.#smooth = 0;
        return;
      } catch (error) {
        if (!["SQLITE_BUSY","SQLITE_LOCKED"].includes(error.code) || attempt >= 3) throw error;
        await Bun.sleep(50 * 2 ** attempt);
      }
    }
  }

  async flush() {
    this.#closing = true;
    this.#cancel();
    while (!this.#error && (this.#flight || this.#oldest())) {
      if (!this.#flight) this.#start(0);
      await this.#flight;
    }
    if (this.#error) throw this.#error;
    this.#closing = false;
  }
}
