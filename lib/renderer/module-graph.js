import {wasmEnvironment} from './wasm-modules.js';

const mimeToken=/^[!#$%&'*+.^_`|~a-z0-9-]+$/;
export function moduleAccept(type){
  return type==='text'?'text/plain,*/*;q=0.5':type==='json'?'application/json,*/*;q=0.5':type==='css'?'text/css,*/*;q=0.1':'*/*';
}

export function acceptsModuleType(type,mime){
  if(type==='text')return true;
  if(type==='css')return mime==='text/css';
  if(type==='json'){
    if(mime==='application/json'||mime==='text/json')return true;
    const slash=mime.indexOf('/');
    return slash>0&&mime.endsWith('+json')&&mimeToken.test(mime.slice(0,slash))&&mimeToken.test(mime.slice(slash+1));
  }
  return /^(?:application|text)\/(?:x-)?(?:java|ecma)script$|^text\/(?:javascript1\.[0-5]|jscript|livescript)$/.test(mime);
}

/** One ES module map per document or worker, including its pending evaluations. */
export function createModuleGraph({realm, fetchModule, createCSSModule, prepare, compile, resolve, invoke, releaseModule, afterTask, moduleDisposedError, dynamicOptions=value=>value}) {
  const modules = new Map();
  const parseLocations = new WeakMap();
  const starOrigins = new WeakMap(), forwards = new WeakMap();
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

  // A source import compiles the same resource as an evaluation import.
  // It must not resolve the Wasm module's imports, instantiate it or run
  // its start function. Share the pending fetch even across the two phases.
  const sources = new Map();
  function fetchSource(url, initiator, importer) {
    let pending = sources.get(url);
    if (pending) return pending;
    pending = (async () => {
      const resource = await awaitModuleWork(fetchModule(url, null, initiator, importer));
      checkModuleActive();
      if (!resource?.wasmBytes) return { script: resource };
      const engine = wasmEnvironment(realm());
      try {
        const module = await awaitModuleWork(engine.compile(resource.wasmBytes));
        return { module, url: resource.url ?? url };
      } catch (error) {
        return { error };
      }
    })();
    sources.set(url, pending);
    pending.catch(()=>{if(sources.get(url)===pending)sources.delete(url)});
    return pending;
  }

  function validType(type){
    return type===null||type==='json'||type==='text'||type==='css'&&!!createCSSModule;
  }

  function ensureFetched(url, type, sourceOverride = null, sourcePhase = false, initiator = null, importer = null) {
    if (disposed) return Promise.reject(moduleDisposedError());
    if(!validType(type))
      return Promise.reject(new (realm().TypeError)('Unsupported module type: '+type));
    // Inline modules are distinct scripts sharing a real base URL. Their
    // identity must not leak into import.meta.url as an invented fragment.
    const key = sourceOverride === null ? `${sourcePhase ? "source:" : ""}${type ?? "js"} ${url}` : `inline:${++inlineModuleCount}`;
    let record = modules.get(key);
    if (record) return record.fetched;
    // HTML's descendant script fetch options retain the referring script's
    // nonce and parser metadata, even for import() long after the element
    // changed or was removed. Only the root needs the element for CSP order.
    const options = initiator?.element
      ? {nonce:initiator.nonce, parserInserted:initiator.parserInserted, credentials:initiator.credentials,
         referrerPolicy:initiator.referrerPolicy}
      : initiator;
    record = { url, type, options, state: "fetching", namespace: Object.create(null), deps: [], depsReady: null, error: null };
    modules.set(key, record);
    record.fetched = (async () => {
      const shared = type === null && sourceOverride === null ? await fetchSource(url, initiator, importer) : null;
      const resource = shared ? shared.script : sourceOverride ?? await awaitModuleWork(fetchModule(url, type, initiator, importer));
      // Do not retain JS source after the module's ordinary load.
      if (shared && !sourcePhase) shared.script = null;
      checkModuleActive();
      const source = resource?.source ?? resource;
      if (resource?.url) record.url = resource.url;
      // Fetch failure rejects the script load. Parse failure instead belongs
      // to the fetched module and is reported when that graph is evaluated.
      try {
        if (shared?.error) throw shared.error;
        if (sourcePhase) {
          if (!shared?.module) throw new (wasmEnvironment(realm()).SyntaxError)("Module has no source phase");
          Object.defineProperty(record.namespace, "default", { value: shared.module, enumerable: true });
          record.state = "evaluated";
          return record;
        }
        if (type !== null) {
          const value = type === "json" ? JSON.parse(source)
            : type === "css" ? createCSSModule(source,record.url) : source;
          Object.defineProperty(record.namespace, "default", { value, enumerable: true });
          record.state = "evaluated";
          return record;
        }
        let requests;
        if (shared?.module) {
          record.url = shared.url;
          record.wasm = wasmEnvironment(realm()).prepare(shared.module, record.namespace);
          requests = record.wasm.requests;
        }else{
          const prepared=typeof source==='string'?await awaitModuleWork(prepare(source)):source.preparedModule;
          checkModuleActive();
          record.fn=compile(prepared.code,record.url);
          requests=prepared.requests;
        }
        // Static import attributes are validated before starting any of the
        // dependencies. Invalid type names are parse-time host errors.
        for(const request of requests)if(!validType(request.type))
          throw new (realm().TypeError)('Unsupported module type: '+request.type);
        record.requests = requests.map((entry) => ({
          url: resolve(entry.specifier, record.url),
          type: entry.type,
          sourcePhase: entry.sourcePhase,
        }));
        record.state = "fetched";
        // Discover grandchildren as soon as their parent is prepared, even
        // while a sibling is still fetching/rewriting. Resolve every specifier
        // first, and keep compilation/import-map handling in this realm.
        // Do not await this from record.fetched: A -> B -> A is valid.
        record.depsReady = Promise.all(record.requests.map(entry =>
          ensureFetched(entry.url, entry.type, null, entry.sourcePhase, options, record.url))).then(deps => {
          checkModuleActive();
          record.deps = deps;
        });
        // A speculative graph may fail before loadGraph gets to this record.
        // Observe that rejection now; the graph still reports it when joined.
        record.depsReady.catch(() => {});
      } catch (error) {
        record.state = 'errored';
        // Acorn and the JSON parser run outside the document. Only translate
        // parser errors, never a value thrown by an evaluating author script.
        const Syntax=wasmEnvironment(realm())?.SyntaxError??realm().SyntaxError;
        record.parseError = true;
        record.error = error instanceof SyntaxError && Syntax!==SyntaxError ? new Syntax(error.message) : error;
        if(record.error instanceof Syntax)parseLocations.set(record.error,record.url);
      }
      return record;
    })();
    // A failed fetch can be retried. Syntax and evaluation errors stay on
    // the fetched module record, just like its successful namespace.
    record.fetched.catch(()=>{if(modules.get(key)===record)modules.delete(key)});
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

  async function evaluateGraph(root,onRelease) {
    checkModuleActive();
    const order = [];
    const visited = new Set();
    (function visit(record) {
      if (visited.has(record)) return;
      visited.add(record);
      if(record.state!=='evaluated'&&record.state!=='errored')for (const dep of record.deps) visit(dep);
      order.push(record);
    })(root);
    const parseFailure = order.find(record => record.parseError);
    if (parseFailure) throw parseFailure.error;
    // Phase 1: each module defines its export getters, then waits.
    const linking=[],pending=[],stars=[];
    for (const record of order) {
      checkModuleActive();
      if (record.state !== "fetched") continue;
      record.state = "linking";
      let release, cancel;
      const linked = new Promise((resolve, reject) => { release = resolve; cancel = reject; });
      record.release = release;
      record.cancel = cancel;
      linking.push(record);
      record.completion = callModule(record, linked, pending, stars);
      record.completion.catch(() => {});
    }
    // The last member of a cycle may have published the requested getter.
    // Only now can a missing or ambiguous binding be diagnosed reliably.
    if(stars.length)linkStarExports(stars,starOrigins,forwards);
    for(const {source,name,url} of pending){
      const binding=exportBinding(source,name,forwards);
      if(binding&&Object.hasOwn(binding.source,binding.name))continue;
      const error=new (wasmEnvironment(realm())?.SyntaxError??realm().SyntaxError)(`Missing or ambiguous export "${name}" in ${url}`);
      // Linking has not run any bodies. Reset this attempt only. Another
      // root can still instantiate a valid subset of the graph.
      for(const record of linking){
        record.cancel(error);
        record.state="fetched";
        record.release=record.cancel=record.completion=null;
        if(!record.wasm)record.namespace=Object.create(null);
      }
      throw error;
    }
    pending.length=stars.length=0;
    // Phase 2: dependencies first, each module runs to completion (top-level await included).
    let failed=false;
    for (const record of order) {
      checkModuleActive();
      // Another script or import() may already be evaluating this dependency.
      // Its owner records success or failure before dependents are released.
      if(record.state==='errored'){failed=true;continue}
      if (record.state === "evaluating") {
        await awaitModuleWork(record.completion).catch(() => {});
        checkModuleActive();
        if(record.state==='errored')failed=true;
        continue;
      }
      if (record.state !== "linking") continue;
      const failedDependency = record.deps.find(dep => dep.state === 'errored');
      if (failedDependency) {
        failed=true;
        record.state = 'errored';
        record.error = failedDependency.error;
        // Its suspended module body must not run after a dependency failed.
        record.cancel(record.error);
        await awaitModuleWork(record.completion).catch(() => {});
        continue;
      }
      // An earlier dependency threw. Leave unrelated siblings linked, so
      // importing one later can still evaluate it in its own graph.
      if(failed)continue;
      record.state = "evaluating";
      if (releaseModule && record.fn) releaseModule(record.url, record.release);
      else record.release();
      if(!record.wasm)onRelease?.();
      try {
        await awaitModuleWork(record.completion);
        checkModuleActive();
        record.state = "evaluated";
      } catch (error) {
        failed=true;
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

  function callModule(record, linked, pending, stars) {
    checkModuleActive();
    const namespaces = record.deps.map((dep) => dep.namespace);
    if(record.wasm)return linked.then(()=>record.wasm.evaluate(namespaces));
    const context = {
      exports: record.namespace,
      namespaces,
      linked,
      meta: {
        url: record.url,
        resolve: (specifier) => resolve(String(specifier), record.url),
      },
      importDynamic: (specifier,options) => importDynamic(specifier, record.url, options, dynamicOptions(record.options)),
      importSource: (specifier) => importSource(specifier, record.url, dynamicOptions(record.options)),
      requireExport(index, name, alias) {
        const source=namespaces[index];
        if(alias!==undefined){
          let map=forwards.get(record.namespace);
          if(!map)forwards.set(record.namespace,map=new Map());
          map.set(alias,{source,name});
        }
        if(alias!==undefined||!Object.hasOwn(source,name))
          pending.push({source,name,url:record.deps[index].url});
      },
      exportStar: source=>stars.push({target:record.namespace,source}),
    };
    try {
      // A plain call: module top-level `this` is undefined.
      return Promise.resolve(invoke(record.fn, context, record.url));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  async function importDynamic(specifier,referrer,options,initiator=null){
    // Conversion, getters and validation belong inside the import promise.
    const url=String(specifier);
    let type=null;
    if(options!==undefined){
      const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
      if(!object(options))throw new (realm().TypeError)('Invalid import options');
      const attributes=options.with;
      if(attributes!==undefined){
        if(!object(attributes))throw new (realm().TypeError)('Invalid import attributes');
        for(const key of Object.keys(attributes)){
          const value=attributes[key];
          if(key!=='type'||typeof value!=='string')throw new (realm().TypeError)('Invalid import attribute');
          type=value;
        }
      }
    }
    return importModule(url,referrer,type,null,initiator);
  }

  async function importModule(specifier, referrer, type = null, sourceOverride = null, initiator = null) {
    checkModuleActive();
    const url = sourceOverride === null ? resolve(specifier, referrer) : specifier;
    const root = await ensureFetched(url, type, sourceOverride, false, initiator, referrer);
    await loadGraph(root);
    return evaluateGraph(root);
  }

  async function importSource(specifier, referrer, initiator = null) {
    checkModuleActive();
    const source = await ensureFetched(resolve(String(specifier), referrer), null, null, true, initiator, referrer);
    checkModuleActive();
    if (source.state === "errored") throw source.error;
    return source.namespace.default;
  }

  function dispose() {
    disposed = true;
    const moduleError = moduleDisposedError();
    for (const cancel of moduleWaiters) cancel(moduleError);
    moduleWaiters.clear();
    for (const record of modules.values()) record.cancel?.(moduleError);
    modules.clear();
    sources.clear();
  }
  return {ensureFetched, loadGraph, evaluateGraph, importModule, importDynamic, importSource, preload:fetchSource, parseLocation:error=>parseLocations.get(error), dispose};
}

// Follow indirect exports using module and binding identity. A cycle that
// never reaches a local binding cannot be resolved by reading its getter.
function exportBinding(source,name,forwards){
  let binding=forwards.get(source)?.get(name);
  if(!binding)return {source,name};
  const seen=new Set();
  while(binding){
    if(seen.has(binding))return null;
    seen.add(binding);
    ({source,name}=binding);
    binding=forwards.get(source)?.get(name);
  }
  return {source,name};
}

// Propagate star bindings without reading their values, including through
// cycles. A name can only go from absent to resolved to ambiguous (null).
function linkStarExports(edges,origins,forwards){
  const targets=new Map();
  for(const {target} of edges){
    if(targets.has(target))continue;
    const bindings=new Map();
    origins.set(target,bindings);
    targets.set(target,bindings);
  }
  let changed;
  do{
    changed=false;
    for(const {source,target} of edges){
      const bindings=targets.get(target);
      function inherit(name,owner){
        if(name==='default'||Object.hasOwn(target,name))return;
        const previous=bindings.get(name);
        if(previous===null||previous&&owner&&previous.source===owner.source&&previous.name===owner.name)return;
        bindings.set(name,previous===undefined?owner:null);
        changed=true;
      }
      const inherited=origins.get(source);
      for(const name of Object.keys(source))if(!inherited?.has(name))inherit(name,exportBinding(source,name,forwards));
      if(inherited)for(const [name,owner] of inherited)inherit(name,owner);
    }
  }while(changed);
  for(const [target,bindings] of targets)for(const [name,owner] of bindings){
    if(owner!==null)Object.defineProperty(target,name,{enumerable:true,configurable:true,get:()=>owner.source[owner.name]});
  }
}
