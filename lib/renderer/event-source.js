const { AbortController, TextDecoder, setTimeout, clearTimeout } = globalThis;

// Keep the decoder and partial line across chunks. A CR terminates a line
// immediately, even if the server doesn't send another byte for a long time.
export function eventStream(state, emit) {
  const decoder = new TextDecoder();
  let line = "", cr = false, type = "", data = [], id = state.lastId;
  function consume(value) {
    if (!value) {
      state.lastId = id;
      if (data.length) emit(type || "message", data.join("\n"), id);
      data = [];
      type = "";
      return;
    }
    const at = value.indexOf(":");
    if (at === 0) return;
    const field = at < 0 ? value : value.slice(0, at);
    const text = at < 0 ? "" : value.slice(at + (value[at+1] === " " ? 2 : 1));
    if (field === "data") data.push(text);
    else if (field === "event") type = text;
    else if (field === "id" && !text.includes("\0")) id = text;
    else if (field === "retry" && /^[0-9]+$/.test(text)) state.retry = Math.min(Number(text), 0x7fffffff);
  }
  return chunk => {
    const text = decoder.decode(chunk, { stream: true });
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      if (cr && text[i] === "\n") { cr = false; start = i+1; continue; }
      cr = text[i] === "\r";
      if (!cr && text[i] !== "\n") continue;
      consume(line + text.slice(start, i));
      if (state.readyState === 2) return;
      line = "";
      start = i+1;
    }
    line += text.slice(start);
  };
}

export function createEventSources({ realm, eventTargets, Event, DOMException, runTask, baseUrl, parseURL=value=>new URL(value,baseUrl()), pageFetch }) {
  const slots = new WeakMap(), active = new Set();
  const error = message => new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message);
  function slot(target) {
    if (!slots.has(target)) throw error("Illegal invocation");
    return slots.get(target);
  }
  function stop(state) {
    if (!active.delete(state)) return;
    state.readyState = 2;
    clearTimeout(state.timer);
    state.controller?.abort();
  }
  function EventSource(url, options = {}) {
    if (!new.target || !arguments.length) throw error("EventSource requires new and a URL");
    if (options != null && Object(options) !== options) throw error("Expected EventSourceInit");
    if (typeof url === "symbol") throw error("Cannot convert a Symbol to a string");
    const input = String(url), withCredentials = Boolean(options?.withCredentials);
    let href;
    try { href = parseURL(input).href; }
    catch { throw new DOMException("Invalid EventSource URL", "SyntaxError"); }
    const target = Reflect.construct(eventTargets.EventTarget, [], new.target);
    const state = { url: href, withCredentials, readyState: 0, lastId: "", retry: 3000, dispatch };
    active.add(state);
    slots.set(target, state);
    function dispatch(event) { eventTargets.dispatchTrusted(target, event); }
    async function connect() {
      if (!active.has(state)) return;
      state.controller = new AbortController();
      let opened = false;
      try {
        const response = await pageFetch(href, {
          headers: { Accept: "text/event-stream" }, signal: state.controller.signal,
          credentials: withCredentials ? "include" : "same-origin",
        }, null, "eventsource", state.lastId);
        if (!active.has(state)) return;
        const mime = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
        if (response.status === 200 && mime === "text/event-stream") {
          const origin = new URL(response.url || href).origin;
          const reader = response.body?.getReader();
          opened = true;
          runTask(() => {
            if (!active.has(state)) return;
            state.readyState = 1;
            dispatch(new Event("open"));
          });
          const parse = eventStream(state, (type, data, lastEventId) => runTask(() => {
            if (active.has(state)) dispatch(realm.messageEvent(type, { data, origin, lastEventId }));
          }));
          while (reader && active.has(state)) {
            const { value, done } = await reader.read();
            if (done) break;
            parse(value);
          }
        }
      } catch {
        // A broken stream after open reconnects just like an orderly EOF.
      }
      if (!active.has(state)) return;
      runTask(() => {
        if (!active.has(state)) return;
        if (opened) state.readyState = 0;
        else stop(state);
        dispatch(new Event("error"));
        if (active.has(state)) state.timer = setTimeout(connect, state.retry);
      });
    }
    connect();
    return target;
  }
  Object.setPrototypeOf(EventSource, eventTargets.EventTarget);
  const proto = EventSource.prototype;
  Object.setPrototypeOf(proto, eventTargets.EventTarget.prototype);
  Object.defineProperty(EventSource, "prototype", { writable: false });
  Object.defineProperty(proto, Symbol.toStringTag, { value: "EventSource", configurable: true });
  for (const [name, value] of Object.entries({ CONNECTING: 0, OPEN: 1, CLOSED: 2 }))
    for (const owner of [EventSource, proto]) Object.defineProperty(owner, name, { value, enumerable: true });
  for (const name of ["url", "withCredentials", "readyState"])
    Object.defineProperty(proto, name, { enumerable: true, configurable: true, get() { return slot(this)[name]; } });
  for (const type of ["open", "message", "error"]) eventTargets.defineHandler(proto, type);
  Object.defineProperty(proto, "close", { enumerable: true, configurable: true, writable: true,
    value: { close() { stop(slot(this)); } }.close });
  return {
    EventSource,
    cancelRequests() {
      for (const state of active) {
        stop(state);
        setTimeout(() => runTask(() => state.dispatch(new Event("error"))), 0);
      }
    },
    dispose() { for (const state of active) stop(state); },
  };
}
