import { join } from "node:path";
import { cookieIdentity } from "../network/cookie-jar.js";
import { profilePath } from "./paths.js";
import { Writeback } from "./writeback.js";

function openWorker() {
  const worker = new Worker(new URL("./worker.js", import.meta.url));
  const pending = new Map();
  let serial = 0, failure;
  worker.onmessage = ({data}) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.error) request.reject(Object.assign(Error(data.error), {code:data.code}));
    else request.resolve(data.result);
  };
  worker.onerror = event => {
    failure = Error(event.message || "Profile worker failed");
    for (const request of pending.values()) request.reject(failure);
    pending.clear();
  };
  return {
    async call(method, params) {
      if (failure) throw failure;
      const id = ++serial;
      const request = Promise.withResolvers();
      pending.set(id, request);
      try { worker.postMessage({id, method, params}); }
      catch (error) { pending.delete(id); throw error; }
      return request.promise;
    },
    terminate: () => worker.terminate(),
  };
}

export async function openProfile({userDataDir, restore, tab, jar}) {
  const directory = profilePath({userDataDir});
  if (!directory) {
    console.warn("buninu-browser: no profile root, using volatile storage");
    return null;
  }
  const worker = openWorker();
  const queue = new Writeback(batch => worker.call("write", batch));
  const areas = new Map();
  const snapshots = new Map();
  let detach, closing;
  try {
    const cookies = await worker.call("open", {directory, restore, tab});
    detach = jar.attachPersistence(cookies, (cookie, replacing) => {
      if (!replacing && cookie.expires === Infinity && !restore) return;
      const id = cookieIdentity(cookie);
      queue.enqueue("cookie", id, cookie, 128 + 2 * (id.length + cookie.value.length),
        cookie.expires <= Date.now() || (!restore && cookie.expires === Infinity));
    });
  } catch (error) {
    await worker.call("close").catch(() => {});
    worker.terminate();
    throw error;
  }

  async function load(origin) {
    const data = {};
    for (const kind of ["local", "session"]) {
      const area = data[kind] = { items:new Map(), next:0 };
      if (kind === "session" && !(restore && tab)) continue;
      for (const [key, value, position] of await worker.call("read", {kind, origin})) {
        area.items.set(key, {value, position});
        area.next = Math.max(area.next, position + 1);
      }
    }
    areas.set(origin, data);
    return data;
  }

  async function shutdown(clean) {
    detach();
    let drained = false;
    try {
      await queue.flush();
      drained = true;
    } finally {
      try { await worker.call("close", {clean:clean && drained}); }
      finally { worker.terminate(); }
    }
  }

  return {
    indexedDBDirectory: join(directory, "indexeddb"),
    async snapshot(origin) {
      if (!snapshots.has(origin)) snapshots.set(origin, load(origin));
      const data = await snapshots.get(origin);
      const pairs = area => Array.from(area.items, ([key, entry]) => [key, entry.value]);
      return { origin, local:pairs(data.local), session:pairs(data.session) };
    },
    update(origin, changes) {
      const data = areas.get(origin);
      if (!data || !Array.isArray(changes)) return;
      for (const change of changes) {
        if (!Array.isArray(change)) continue;
        const [kind, key, value] = change;
        if ((kind !== "local" && kind !== "session") ||
            (key !== null && typeof key !== "string") ||
            (value !== null && typeof value !== "string") || (key === null && value !== null)) continue;
        const area = data[kind];
        let position;
        if (key === null) {
          area.items.clear();
          area.next = 0;
        } else if (value === null) area.items.delete(key);
        else {
          position = area.items.get(key)?.position ?? area.next++;
          area.items.set(key, {value, position});
        }
        if (kind === "session" && !(restore && tab)) continue;
        const id = JSON.stringify([origin,key]);
        queue.enqueue(kind, id, {origin,key,value,position}, 64 + 2 * (id.length + (value?.length ?? 0)), key === null);
      }
    },
    async closeTab() {
      // Clear all origins for this tab, including ones not revisited since
      // restoring. Order the deletion after any older in-flight transaction.
      await queue.flush();
      for (const data of areas.values()) {
        data.session.items.clear();
        data.session.next = 0;
      }
      if (restore && tab) await worker.call("clearTab");
    },
    close(clean = true) {
      return closing ??= shutdown(clean);
    },
  };
}
