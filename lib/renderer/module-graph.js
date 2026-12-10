/** One ES module map per document or worker, including its pending evaluations. */
export function createModuleGraph({fetchModule, prepare, compile, resolve, invoke, afterTask, moduleDisposedError}) {
  const modules = new Map();
  const moduleWaiters = new Set();
  let inlineModuleCount = 0;
  let disposed = false;

  function checkModuleActive() { if (disposed) throw moduleDisposedError(); }

  // A disposed document must not wait forever for source preparation, fetch,
  // or top-level await (whose page timer may have just been cancelled). Keep
  // only live waits, rather than adding handlers to one lifetime-long promise.
  function awaitModuleWork(pending) {
    return new Promise((resolve, reject) => {
      const cancel = error => reject(error);
      if (disposed) reject(moduleDisposedError());
      else moduleWaiters.add(cancel);
      Promise.resolve(pending).then(value => {
        if (moduleWaiters.delete(cancel)) resolve(value);
      }, error => {
        if (moduleWaiters.delete(cancel)) reject(error);
      });
    });
  }

  function ensureFetched(url, type, sourceOverride = null) {
    if (disposed) return Promise.reject(moduleDisposedError());
    // Inline modules are distinct scripts sharing a real base URL. Their
    // identity must not leak into import.meta.url as an invented fragment.
    const key = sourceOverride === null ? `${type ?? "js"} ${url}` : `inline:${++inlineModuleCount}`;
    let record = modules.get(key);
    if (record) return record.fetched;
    record = { url, type, state: "fetching", namespace: Object.create(null), deps: [], depsReady: null, error: null };
    modules.set(key, record);
    record.fetched = (async () => {
      const resource = sourceOverride ?? await awaitModuleWork(fetchModule(url, type));
      checkModuleActive();
      const source = resource?.source ?? resource;
      if (resource?.url) record.url = resource.url;
      // Fetch failure rejects the script load. Parse failure instead belongs
      // to the fetched module and is reported when that graph is evaluated.
      try {
        if (type === "json") {
          Object.defineProperty(record.namespace, "default", { value: JSON.parse(source), enumerable: true });
          record.state = "evaluated";
          return record;
        }
        if (type !== null) throw new TypeError(`Unsupported module type "${type}" for ${url}`);
        const { code, requests } = typeof source === "string"
          ? await awaitModuleWork(prepare(source))
          : source.preparedModule;
        checkModuleActive();
        record.fn = compile(code,record.url);
        record.requests = requests.map((entry) => ({
          url: resolve(entry.specifier, record.url),
          type: entry.type,
        }));
        record.state = "fetched";
        // Discover grandchildren as soon as their parent is prepared, even
        // while a sibling is still fetching/rewriting. Resolve every specifier
        // first, and keep compilation/import-map handling in this realm.
        // Do not await this from record.fetched: A -> B -> A is valid.
        record.depsReady = Promise.all(record.requests.map(entry => ensureFetched(entry.url, entry.type))).then(deps => {
          checkModuleActive();
          record.deps = deps;
        });
        // A speculative graph may fail before loadGraph gets to this record.
        // Observe that rejection now; the graph still reports it when joined.
        record.depsReady.catch(() => {});
      } catch (error) {
        record.state = 'errored';
        record.error = error;
      }
      return record;
    })();
    return record.fetched;
  }

  async function loadGraph(root) {
    checkModuleActive();
    const seen = new Set([root]);
    let frontier = [root];
    while (frontier.length) {
      await Promise.all(frontier.map(record => record.depsReady));
      checkModuleActive();
      const next = [];
      for (const record of frontier) {
        for (const dep of record.deps) if (!seen.has(dep)) {
          seen.add(dep);
          next.push(dep);
        }
      }
      frontier = next;
    }
  }

  async function evaluateGraph(root) {
    checkModuleActive();
    const order = [];
    const visited = new Set();
    (function visit(record) {
      if (visited.has(record)) return;
      visited.add(record);
      for (const dep of record.deps) visit(dep);
      order.push(record);
    })(root);
    const parseFailure = order.find(record => record.state === 'errored');
    if (parseFailure) throw parseFailure.error;
    // Phase 1: each module defines its export getters, then waits.
    for (const record of order) {
      checkModuleActive();
      if (record.state !== "fetched") continue;
      record.state = "linking";
      let release, cancel;
      const linked = new Promise((resolve, reject) => { release = resolve; cancel = reject; });
      record.release = release;
      record.cancel = cancel;
      record.completion = callModule(record, linked);
      record.completion.catch(() => {});
    }
    // Phase 2: dependencies first, each module runs to completion (top-level await included).
    for (const record of order) {
      checkModuleActive();
      // Another script or import() may already be evaluating this dependency.
      // Its owner records success or failure before dependents are released.
      if (record.state === "evaluating") {
        await awaitModuleWork(record.completion).catch(() => {});
        checkModuleActive();
        continue;
      }
      if (record.state !== "linking") continue;
      const failedDependency = record.deps.find(dep => dep.state === 'errored');
      if (failedDependency) {
        record.state = 'errored';
        record.error = failedDependency.error;
        // Its suspended module body must not run after a dependency failed.
        record.cancel(record.error);
        await awaitModuleWork(record.completion).catch(() => {});
        continue;
      }
      record.state = "evaluating";
      record.release();
      try {
        await awaitModuleWork(record.completion);
        checkModuleActive();
        record.state = "evaluated";
      } catch (error) {
        record.state = "errored";
        record.error = error;
      } finally {
        if (!disposed) afterTask();
      }
    }
    checkModuleActive();
    if (root.state === "errored") throw root.error;
    return root.namespace;
  }

  function callModule(record, linked) {
    checkModuleActive();
    const namespaces = record.deps.map((dep) => dep.namespace);
    const context = {
      exports: record.namespace,
      namespaces,
      linked,
      meta: {
        url: record.url,
        resolve: (specifier) => resolve(String(specifier), record.url),
      },
      importDynamic: (specifier) => importModule(String(specifier), record.url),
      exportStar: (source) => {
        for (const name of Object.keys(source)) {
          if (name === "default" || Object.hasOwn(record.namespace, name)) continue;
          Object.defineProperty(record.namespace, name, { enumerable: true, configurable: true, get: () => source[name] });
        }
      },
    };
    try {
      // A plain call: module top-level `this` is undefined.
      return Promise.resolve(invoke(record.fn, context, record.url));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  async function importModule(specifier, referrer, type = null, sourceOverride = null) {
    checkModuleActive();
    const url = sourceOverride === null ? resolve(specifier, referrer) : specifier;
    const root = await ensureFetched(url, type, sourceOverride);
    await loadGraph(root);
    return evaluateGraph(root);
  }

  function dispose() {
    disposed = true;
    const moduleError = moduleDisposedError();
    for (const cancel of moduleWaiters) cancel(moduleError);
    moduleWaiters.clear();
    for (const record of modules.values()) record.cancel?.(moduleError);
    modules.clear();
  }
  return {ensureFetched, loadGraph, evaluateGraph, importModule, dispose};
}
