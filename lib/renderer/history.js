// Methods borrowed from another window's History.prototype must operate on
// their receiver, not the window in which the function was created.
const histories = new WeakMap();

// HTML "can have its URL rewritten", also checked on receipt from the renderer.
export function canRewriteHistoryUrl(current, target) {
  if (current.protocol !== target.protocol || current.host !== target.host ||
      current.username !== target.username || current.password !== target.password) return false;
  if (current.protocol === "http:" || current.protocol === "https:") return true;
  return current.pathname === target.pathname && (current.protocol === "file:" || current.search === target.search);
}

export function historyBinding(location, baseUrl, commitUrl, traverse=()=>{}, length=1) {
  const state = { location, baseUrl, commitUrl, traverse, value: null, length };
  const receiver = (object) => {
    const record = histories.get(object);
    if (!record) throw new TypeError("Illegal invocation");
    return record;
  };
  const change = (object, data, url, push) => {
    const record = receiver(object);
    let href = record.location.href;
    if (url !== undefined && url !== null && url !== "") {
      const target = new URL(String(url), record.baseUrl());
      if (!canRewriteHistoryUrl(new URL(href), target)) {
        throw new DOMException("History state URL must have the document's origin.", "SecurityError");
      }
      href = target.href;
    }
    record.commitUrl(href, !push);
    record.value = data ?? null;
    if (push) record.length++;
  };
  function History() { throw new TypeError("Illegal constructor"); }
  History.prototype = {
    constructor: History,
    get length() { return receiver(this).length; },
    get state() { return receiver(this).value; },
    scrollRestoration: "auto",
    back() { receiver(this).traverse(-1); },
    forward() { receiver(this).traverse(1); },
    go(delta=0) { receiver(this).traverse(+delta|0); },
    pushState(data, _title, url = undefined) { change(this, data, url, true); },
    replaceState(data, _title, url = undefined) { change(this, data, url, false); },
  };
  const history = Object.create(History.prototype);
  histories.set(history, state);
  return { History, history, setLength(value){state.length=value;}, pushEntry(replace) {
    state.value = null;
    if (!replace) state.length++;
  } };
}
