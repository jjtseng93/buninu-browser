import { mediaFileTypeSupported } from "../media/codec-support.js";

const hostSetTimeout = globalThis.setTimeout;
const hostQueueMicrotask = globalThis.queueMicrotask;

export function isMediaCandidate(child) {
  return child.localName === "source" && child.namespaceURI === "http://www.w3.org/1999/xhtml";
}

// HTML resource selection starts at a stable state even for a detached
// element. A selection owns its queued tasks, including source errors.
// A later load() or src assignment invalidates the whole selection.
export function createMediaSelection(page, {
  videoDecoder, elementSourceObjects, mediaNetworkState, mediaURL, mediaStateFor,
  preloadMedia, closeMedia, failMedia, matchesMedia, deferMedia,
}) {
  const mediaSelections = new WeakMap();
  const pendingMedia = new Set();
  let loadComplete = false;

  function queueMediaSelection(element, restart = false, moved = null) {
    if (!videoDecoder || element.ownerDocument !== page.document || elementSourceObjects.has(element)) return;
    const old = mediaSelections.get(element);
    if (old && !restart) {
      if (moved && old.waiting) {
        old.tried?.delete(moved);
        old.candidate = null;
      }
      if (old.waiting) {
        old.waiting = false;
        hostQueueMicrotask(() => selectMediaCandidate(old));
      } else if (old.suspended && element.getAttribute("preload")?.toLowerCase() !== "none") {
        old.suspended = false;
        hostSetTimeout(() => preloadMedia(old), 0);
      }
      return;
    }
    const previous = old && mediaNetworkState(element);
    if (old) releaseSelection(old);
    const selection = { element, document: page.document, network: 3, started: false, candidate: null };
    mediaSelections.set(element, selection);
    if (previous) {
      const rewound = page.media.get(element)?.base > 0;
      hostSetTimeout(() => {
        if (!currentSelection(selection)) return;
        if (previous === 1 || previous === 2) page.realm?.dispatch(element, new page.window.Event("abort"));
        if (currentSelection(selection)) page.realm?.dispatch(element, new page.window.Event("emptied"));
        if (rewound && currentSelection(selection)) page.realm?.dispatch(element, new page.window.Event("timeupdate"));
      }, 0);
    }
    if (!loadComplete && page.scripting !== "off") {
      const {promise, resolve} = Promise.withResolvers();
      selection.ready = promise;
      selection.release = resolve;
      pendingMedia.add(selection);
    }
    hostQueueMicrotask(() => selectMediaCandidate(selection));
  }

  function releaseSelection(selection) {
    if (pendingMedia.delete(selection)) selection.release();
  }

  function currentSelection(selection) {
    const current = mediaSelections.get(selection.element) === selection && page.document === selection.document
      && selection.element.ownerDocument === selection.document;
    if (!current) releaseSelection(selection);
    return current;
  }

  function selectMediaCandidate(selection) {
    if (!currentSelection(selection)) return;
    if (!selection.started && !selection.resumed && !selection.playPending && deferMedia?.(selection.element,()=>{
      selection.resumed=true;
      hostQueueMicrotask(()=>selectMediaCandidate(selection));
    })) {
      selection.network=1;
      releaseSelection(selection);
      return;
    }
    // Skip malformed and unsupported candidates in this stable state. Queue
    // their errors separately so script sees the first usable currentSrc.
    while (skipMediaCandidate(selection)) {}
  }

  function skipMediaCandidate(selection) {
    const {element} = selection;
    let input = element.getAttribute("src"), valid = true;
    if (input === null) {
      // Keep the cursor after the selected node, even if a script inserts
      // another source in front of it or removes it while fetching.
      let node = selection.candidate;
      if (node?.parentNode === element) node = node.nextElementSibling;
      else node = element.firstElementChild;
      while (node && (!isMediaCandidate(node) || selection.tried?.has(node))) node = node.nextElementSibling;
      if (!node) {
        selection.network = selection.started ? 3 : 0;
        selection.waiting = true;
        hostSetTimeout(() => { if (selection.waiting) releaseSelection(selection); }, 0);
        return;
      }
      selection.candidate = node;
      (selection.tried ??= new WeakSet()).add(node);
      input = node.getAttribute("src");
      const type = node.getAttribute("type"), media = node.getAttribute("media");
      valid = (!type || mediaFileTypeSupported(type))
        && (!media || matchesMedia(media));
    }
    selection.input = input;
    selection.network = 2;
    if (!selection.started) {
      selection.started = true;
      hostSetTimeout(() => {
        if (currentSelection(selection)) page.realm?.dispatch(element, new page.window.Event("loadstart"));
      }, 0);
    }
    selection.state = valid && input && mediaURL(element, input) ? mediaStateFor(element) : null;
    const {state, candidate} = selection;
    if (!state && !candidate) selection.error = {code:4, message:"No supported media source"};
    if (!state && candidate) {
      hostSetTimeout(() => {
        if (currentSelection(selection)) page.realm?.dispatch(candidate, new page.window.Event("error"));
      }, 0);
      return true;
    }
    // Capture a blob at the stable-state checkpoint, before the author can
    // revoke its URL in a subsequent task. Revocation before selection wins.
    if (state?.url?.startsWith("blob:") && !state.mediaSource) {
      const entry = page.realm?.blobEntry?.(state.url);
      if (entry?.kind === "blob") state.selectedBlob = entry.blob;
    }
    hostSetTimeout(() => preloadMedia(selection), 0);
  }

  function failSelection(selection, error) {
    if (!currentSelection(selection)) return;
    const {candidate, element, state} = selection;
    if (!candidate) {
      selection.network = 3;
      releaseSelection(selection);
      if (state) failMedia(state, error, 4);
      else page.realm?.dispatch(element, new page.window.Event("error"));
      return;
    }
    if (state && page.media.get(element) === state) {
      closeMedia(state);
      page.media.delete(element);
    }
    if (candidate.parentNode === element) page.realm?.dispatch(candidate, new page.window.Event("error"));
    hostQueueMicrotask(() => selectMediaCandidate(selection));
  }

  return {
    get: element => mediaSelections.get(element),
    has: element => mediaSelections.has(element),
    clear(element) {
      releaseSelection(mediaSelections.get(element));
      mediaSelections.delete(element);
    },
    async whenLoaded() {
      const document = page.document;
      while (pendingMedia.size && page.document === document)
        await Promise.all([...pendingMedia].map(item => item.ready));
      if (page.document === document) loadComplete = true;
    },
    reset() {
      loadComplete = false;
      for (const selection of pendingMedia) releaseSelection(selection);
    },
    queueMediaSelection, currentSelection, releaseSelection, failSelection,
  };
}

// Normal Play Time accepts seconds or a clock time in a temporal URI fragment.
export function mediaStartTime(url) {
  const start = url?.indexOf("#") ?? -1;
  if (start < 0) return 0;
  const fragment = new URLSearchParams(url.slice(start + 1));
  const value = fragment.get("t")?.split(",", 1)[0]?.replace(/^npt:/, "");
  if (!value) return 0;
  const match = /^(?:(\d+):([0-5]\d):([0-5]\d(?:\.\d*)?)|(\d+(?:\.\d*)?))$/.exec(value);
  if (!match) return 0;
  const time = match[4] ? Number(match[4]) : Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(time) ? time : 0;
}
