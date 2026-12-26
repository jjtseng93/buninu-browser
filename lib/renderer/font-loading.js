import {fontTableMetrics} from './font-size-metrics.js';
import {fontFamilyEntry,isGenericFontFamily} from '../style/font-family-values.js';
import { engineGlobal } from "./engine-globals.js";
// Web fonts belong to the document. Built-in typefaces are shared native
// references: registering their byte buffers again would copy tens of MB for
// every document and iframe.
const encoder = new (engineGlobal("TextEncoder"))();
const MAX_FONT_BYTES = 32 * 1024 * 1024;
const MAX_RANKED_FONT_CHOICES = 128;

export function registerTypeface(CanvasKit, provider, typeface, family) {
  const bytes = encoder.encode(`${family}\0`);
  const memory = CanvasKit.Malloc(Uint8Array, bytes.length);
  try {
    memory.toTypedArray().set(bytes);
    // This is the entry point the bundled registerFont(bytes, family) uses
    // after creating a Typeface. Skia retains the typeface and copies the name.
    provider._registerFont(typeface, memory.byteOffset);
  } finally {
    CanvasKit.Free(memory);
  }
}

function styleRank(face, wanted) {
  const order = wanted === "italic" ? ["italic", "oblique", "normal"]
    : wanted?.startsWith('oblique') ? ["oblique", "italic", "normal"] : ["normal", "oblique", "italic"];
  return order.indexOf(face.style ?? "normal");
}

/** CSS Fonts weight fallback order, including the special 400..500 interval. */
function weightRank(face, wanted) {
  const [low, high] = face.weight ?? [400, 400];
  if (low <= wanted && wanted <= high) return 0;
  if (wanted >= 400 && wanted <= 500) {
    if (low > wanted && low <= 500) return low - wanted;
    if (high < wanted) return 1000 + wanted - high;
    return 2000 + low - wanted;
  }
  if (wanted < 400) return high < wanted ? wanted - high : 1000 + low - wanted;
  return low > wanted ? low - wanted : 1000 + wanted - high;
}

function restrictsCoverage(face) {
  return face.unicodeRanges != null && !face.unicodeRanges.some(([lo, hi]) => lo === 0 && hi === 0x10ffff);
}

function covers(face, point) {
  const ranges = face.unicodeRanges;
  if (!ranges) return 0 <= point && point <= 0x10ffff;
  for (let index = 0; index < ranges.length; index++) {
    const range = ranges[index];
    if (range[0] <= point && point <= range[1]) return true;
  }
  return false;
}

function stretchRank(face, wanted) {
  const [low, high] = face.stretch ?? [100, 100];
  if (low <= wanted && wanted <= high) return 0;
  if (wanted <= 100) return high < wanted ? wanted - high : 1000 + low - wanted;
  return low > wanted ? low - wanted : 1000 + wanted - high;
}

function ranked(faces, weight, style, stretch = 100) {
  return faces.toReversed().sort((left, right) => stretchRank(left, stretch) - stretchRank(right, stretch)
    || styleRank(left, style) - styleRank(right, style)
    || weightRank(left, weight) - weightRank(right, weight));
}

/** Only request faces needed by text which actually participates in layout. */
export function neededFontFaces(faces, textRuns, availableFamilies = new Set()) {
  const families = new Map();
  for (const face of faces) {
    const key = face.family.toLowerCase();
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(face);
  }
  return neededFacesFromIndex(families, new Map(), textRuns, availableFamilies);
}

function orderedFontFaces(families, choices, name, weight, style, stretch) {
  const definitions = families.get(name);
  if (!definitions) return null;
  const key = JSON.stringify([name, weight, style, stretch]);
  let ordered = choices.get(key);
  if (!ordered) {
    // Ranking is independent of Unicode coverage; stable sorting preserves
    // the CSS face order even when a character filters out other subsets.
    ordered = ranked(definitions, weight, style, stretch);
    if (choices.size >= MAX_RANKED_FONT_CHOICES) choices.clear();
    choices.set(key, ordered);
  }
  return ordered;
}

function neededFacesFromIndex(families, choices, textRuns, availableFamilies) {
  const needed = new Set();
  for (const { text, style } of textRuns) {
    if (!text || !style) continue;
    const points = new Set([...text].map(character => character.codePointAt(0)));
    for (const family of style.fontFamily ?? []) {
      const entry=fontFamilyEntry(family),name=entry.name.toLowerCase();
      if(entry.generic) {
        if(availableFamilies.has(name))break;
        continue;
      }
      const ordered = orderedFontFaces(families, choices, name,
        style.fontWeight ?? 400, style.fontStyle ?? "normal", style.fontStretch ?? 100);
      if (!ordered) {
        if (availableFamilies.has(name)&&!isGenericFontFamily(name)) break;
        continue;
      }
      for (const point of points) {
        const face = ordered.find(face => covers(face, point));
        if (face) { needed.add(face); points.delete(point); }
      }
      if (!points.size) break;
    }
  }
  return needed;
}

/** Explicit FontFaceSet matching: every equally ranked face with overlapping
 * Unicode coverage, for each requested family; unlike layout's first fallback. */
export function matchingFontFaces(faces, style, text) {
  const result = new Set(), points = [...String(text)].map(c => c.codePointAt(0));
  for (const family of style.fontFamily) {
    const entry = fontFamilyEntry(family);
    if (entry.generic) continue;
    const matching = faces.filter(face => face.family.toLowerCase() === entry.name.toLowerCase());
    if (!matching.length) continue;
    const weight = style.fontWeight ?? 400, stretch = style.fontStretch ?? 100, wanted = style.fontStyle ?? 'normal';
    const first = ranked(matching, weight, wanted, stretch)[0];
    for (const face of matching) if (stretchRank(face, stretch) === stretchRank(first, stretch)
      && styleRank(face, wanted) === styleRank(first, wanted) && weightRank(face, weight) === weightRank(first, weight)
      && points.some(point => covers(face, point))) result.add(face);
  }
  return [...result];
}

export class DocumentFonts {
  #CanvasKit;
  #builtins;
  #defaultCollection;
  #fetch;
  #changed;
  #error;
  #provider = null;
  #collection = null;
  #families = new Map();
  #faceKeys = new WeakMap();
  #rankedFaces = new Map();
  #records = new Map();
  #sources = new Map();
  #pending = new Set();
  #requests = new Set();
  #closed = false;
  #nextAlias = 1;
  #availableFamilies;
  #hasUnicodeRanges = false;
  #rangedAliases = new Set();
  #aliasMetrics = new Map();
  #checkedText = new WeakSet();
  #checkedFamilies = new Set();
  #cssFaces = [];
  #scriptFaces = null;
  #scriptKeys = null;
  #listeners = null;
  #retainBytes = false;
  #cssOrder = null;
  #cssRevision = 0;

  constructor({ CanvasKit, builtins, defaultCollection, fetch, availableFamilies = new Set(), changed = () => {}, error = () => {} }) {
    this.#CanvasKit = CanvasKit;
    this.#builtins = builtins;
    this.#defaultCollection = defaultCollection;
    this.#fetch = fetch;
    this.#changed = changed;
    this.#error = error;
    this.#availableFamilies = availableFamilies;
  }

  get collection() { return this.#collection ?? this.#defaultCollection; }

  get hasUnicodeRanges() { return this.#hasUnicodeRanges; }

  get hasFaces() { return this.#families.size !== 0; }

  fork() { return new DocumentFonts({CanvasKit:this.#CanvasKit, builtins:this.#builtins,
    defaultCollection:this.#defaultCollection, fetch:this.#fetch, availableFamilies:this.#availableFamilies}); }

  aliasMetrics(alias) { return this.#aliasMetrics.get(alias); }
  isRangedAlias(alias) { return this.#rangedAliases.has(alias); }

  // Only installed aliases participate in shaping. Record their order too:
  // equally ranked definitions in the same family are resolved in reverse cascade order.
  #installedAliases() {
    const aliases = [];
    for (const definitions of this.#families.values()) {
      for (const face of definitions) {
        const alias = this.#records.get(this.#faceKeys.get(face))?.alias;
        if (alias) aliases.push(alias);
      }
    }
    return aliases;
  }

  setFaces(faces, updateCSS = true) {
    if (updateCSS && this.#cssOrder && (faces.length !== this.#cssOrder.length || faces.some((face,index) => face !== this.#cssOrder[index]))) {
      this.#cssOrder = faces.slice();this.#cssRevision++;
    }
    this.#cssFaces = faces;
    if (this.#scriptFaces?.size) faces = [...faces, ...this.#scriptFaces];
    const previous = this.#installedAliases();
    this.#checkedText = new WeakSet();
    this.#families.clear();
    this.#faceKeys = new WeakMap();
    this.#rankedFaces.clear();
    for (const face of faces) {
      const family = face.family.toLowerCase();
      let definitions = this.#families.get(family);
      if (!definitions) this.#families.set(family, definitions = []);
      definitions.push(face);
      this.#faceKeys.set(face, this.#scriptKeys?.get(face) ?? JSON.stringify(face));
    }
    this.#hasUnicodeRanges = faces.some(restrictsCoverage);
    const installed = this.#installedAliases();
    this.#notify(null);
    return previous.length !== installed.length || previous.some((alias, i) => alias !== installed[i]);
  }

  // The public FontFaceSet is optional. Ordinary pages allocate no listeners
  // or script-face registry and retain the existing CSS/text discovery path.
  enableAPI() { if (!this.#retainBytes) { this.#retainBytes = true; this.#cssOrder = this.#cssFaces.slice(); } }
  get cssRevision() { return this.#cssRevision; }
  defineFace(face, preserve = false) {
    this.enableAPI();
    if (this.#scriptKeys?.has(face)) return;
    const previous = preserve ? this.#records.get(this.#key(face)) : null;
    const key = Symbol('font face');
    (this.#scriptKeys ??= new WeakMap()).set(face, key);
    if (previous) this.#records.set(key, previous);
    if (this.#faceKeys.has(face)) this.#faceKeys.set(face, key);
  }
  subscribe(listener) {
    this.enableAPI();
    (this.#listeners ??= new Set()).add(listener);
    return () => this.#listeners.delete(listener);
  }
  #notify(face) { if (this.#listeners) for (const listener of this.#listeners) listener(face); }
  faces() { return this.#scriptFaces?.size ? [...this.#cssFaces, ...this.#scriptFaces] : this.#cssFaces.slice(); }
  cssFaces() { return this.#cssFaces.slice(); }
  hasFace(face) { return this.#faceKeys.has(face); }
  addFace(face) {
    if (this.#closed || this.#cssFaces.includes(face) || this.#scriptFaces?.has(face)) return false;
    this.defineFace(face);
    (this.#scriptFaces ??= new Set()).add(face);
    this.setFaces(this.#cssFaces, false);
    // Newly added faces must be discovered by layout even before loading.
    this.#changed();
    return true;
  }
  changedFace(face) {
    // Descriptor setters change CSS matching, not the source/loaded resource.
    const previous = this.#records.get(this.#faceKeys.get(face) ?? this.#key(face));
    this.setFaces(this.#cssFaces, false);
    if (previous) this.#records.set(this.#key(face), previous);
    const alias = this.#records.get(this.#key(face))?.alias;
    if (alias) { if (restrictsCoverage(face)) this.#rangedAliases.add(alias); else this.#rangedAliases.delete(alias); }
    if (this.#faceKeys.has(face)) this.#changed();
  }
  deleteFace(face) {
    if (!this.#scriptFaces?.delete(face)) return false;
    if (this.setFaces(this.#cssFaces, false)) this.#changed();
    return true;
  }
  status(face) { return this.#records.get(this.#key(face))?.status ?? 'unloaded'; }
  failure(face) { return this.#records.get(this.#key(face))?.error ?? null; }
  #key(face) { return this.#faceKeys.get(face) ?? this.#scriptKeys?.get(face) ?? JSON.stringify(face); }
  async resource(face) {
    await this.load(face);
    const resource = this.#records.get(this.#key(face)).resource;
    if (!resource.bytes && resource.url) {
      // CSS fonts loaded before the API was accessed did not retain bytes.
      // Borrowing them explicitly may re-fetch through their original owner.
      this.enableAPI();
      const copy = await this.#loadSource(resource.url);
      copy.typeface.delete();
      return {bytes:copy.bytes};
    }
    return resource;
  }
  failFace(face, error) {
    const key = this.#key(face), promise = Promise.reject(error);
    promise.catch(() => {});
    this.#records.set(key, {face, key, alias:null, status:'error', error, resource:null, promise});
    this.#notify(face);
  }
  initializeBinary(face) {
    const key = this.#key(face);
    try {
      const bytes = face.sources[0].bytes;
      if (!bytes.length || bytes.length > MAX_FONT_BYTES) throw new DOMException('Invalid font data', 'SyntaxError');
      const typeface = this.#CanvasKit.Typeface.MakeTypefaceFromData(bytes);
      if (!typeface) throw new DOMException('Font decoding failed', 'SyntaxError');
      const resource = {typeface, bytes};
      this.#sources.set(key, Promise.resolve(resource));
      const record = {face, key, alias:null, status:'loaded', error:null, resource, promise:Promise.resolve(face)};
      this.#records.set(key, record);
      this.#install(record, resource, typeface);
    } catch (error) { this.failFace(face, error); }
  }
  load(face) {
    if (this.#closed) return Promise.reject(new DOMException('Document was disposed', 'AbortError'));
    const key = this.#key(face);
    const existing = this.#records.get(key);
    if (existing) return existing.promise;
    const record = {face, key, alias:null, status:'loading', error:null, resource:null, promise:null};
    this.#records.set(key, record);
    const pending = this.#load(record).then(() => {
      if (this.#closed) throw new DOMException('Document was disposed', 'AbortError');
      record.status = 'loaded'; this.#notify(face); return face;
    }, error => { throw error; }).catch(error => {
      record.status = 'error'; record.error = error; this.#notify(face); throw error;
    }).finally(() => this.#pending.delete(pending));
    record.promise = pending;
    this.#pending.add(pending);
    this.#notify(face);
    return pending;
  }

  update(faces, textRuns) {
    if (this.#closed) return;
    this.setFaces(faces);
    this.updateText(textRuns);
  }

  /** Queue text against the current face index; callers install changed faces first. */
  updateText(textRuns) {
    if (this.#closed) return;
    // Retained render-tree text/style snapshots are immutable. Once their
    // Unicode coverage has been checked, later unrelated layout updates need
    // not allocate code-point sets and rank the same faces again. Weak keys
    // never retain removed text nodes. Mutable API inputs keep the live path.
    if (this.#checkedFamilies.size !== this.#availableFamilies.size ||
        [...this.#availableFamilies].some(name => !this.#checkedFamilies.has(name))) {
      this.#checkedFamilies = new Set(this.#availableFamilies);
      this.#checkedText = new WeakSet();
    }
    const checked = this.#checkedText;
    function* unchecked() {
      for (const run of textRuns) {
        if (checked.has(run)) continue;
        yield run;
        if (Object.isFrozen(run) && Object.isFrozen(run.style) &&
            Array.isArray(run.style?.fontFamily) && Object.isFrozen(run.style.fontFamily) &&
            run.style.fontFamily.every(name => typeof name === 'string')) checked.add(run);
      }
    }
    for (const face of neededFacesFromIndex(this.#families, this.#rankedFaces, unchecked(), this.#availableFamilies)) {
      if (this.#records.has(this.#key(face))) continue;
      this.load(face).catch(error => { if (!this.#closed) this.#error(error); });
    }
  }

  /** Available faces in CSS fallback order; unicode-subset files share a family. */
  resolve(family, weight = 400, style = "normal", point = null, stretch = 100) {
    const ordered = orderedFontFaces(this.#families, this.#rankedFaces, family.toLowerCase(), weight, style, stretch);
    if (!ordered) return [];
    const aliases = [];
    for (const face of ordered) {
      if (point !== null && !covers(face, point)) continue;
      // Read the live record: a face may finish loading after it was ranked.
      const alias = this.#records.get(this.#faceKeys.get(face))?.alias;
      if (alias) aliases.push(alias);
    }
    return aliases;
  }

  async ready() {
    while (!this.#closed && this.#pending.size) await Promise.allSettled([...this.#pending]);
  }

  #ensureProvider() {
    if (this.#provider) return;
    const kit = this.#CanvasKit;
    this.#provider = kit.TypefaceFontProvider.Make();
    for (const { family, typeface } of this.#builtins) registerTypeface(kit, this.#provider, typeface, family);
    this.#collection = kit.FontCollection.Make();
    this.#collection.setDefaultFontManager(this.#provider);
    this.#collection.enableFontFallback();
  }

  async #load(record) {
    let failure;
    // A FontFace borrowed from another same-origin realm keeps its original
    // fetch authority. Transfer bounded bytes, never a disposable WASM pointer.
    const borrowed = record.face.resourceFor && record.face.owner !== this
      ? await record.face.resourceFor() : null;
    const sources = borrowed ? [borrowed] : record.face.sources;
    for (const source of sources) {
      if (this.#closed) return;
      try {
        let typeface, resource;
        if (source.bytes) {
          if (!source.bytes.length || source.bytes.length > MAX_FONT_BYTES) throw new Error('Font size exceeds the renderer limit');
          typeface = this.#CanvasKit.Typeface.MakeTypefaceFromData(source.bytes);
          if (!typeface) throw new Error('Font decoding failed');
          resource = {typeface, bytes:source.bytes};
          // Binary and borrowed bytes are owned by this document's font cache.
          this.#sources.set(record.key, Promise.resolve(resource));
        } else if (source.local) {
          typeface = this.#builtins.find(entry => entry.family.toLowerCase() === source.local.toLowerCase())?.typeface;
          if (!typeface) continue;
          resource = {local:source.local};
        } else {
          if (!source.url || (source.format && !/^(?:woff2?|truetype|opentype)(?:-variations)?$/i.test(source.format))) continue;
          let pending = this.#sources.get(source.url);
          if (!pending) {
            pending = this.#loadSource(source.url);
            this.#sources.set(source.url, pending);
          }
          resource = await pending;
          if (this.#closed) return;
          typeface = resource.typeface;
        }
        this.#install(record, resource, typeface);
        return;
      } catch (error) { failure = error; }
    }
    throw failure ?? new Error('No supported font source could be loaded');
  }

  #install(record, resource, typeface) {
    this.#ensureProvider();
    const alias = `Buninu Web Font ${this.#nextAlias++}`;
    registerTypeface(this.#CanvasKit, this.#provider, typeface, alias);
    record.alias = alias;
    this.#aliasMetrics.set(alias,{typeface,...(resource.metrics ?? fontTableMetrics(resource.bytes))});
    record.resource = resource;
    if (restrictsCoverage(record.face)) this.#rangedAliases.add(alias);
    // Completing a detached or removed FontFace must not reinsert it.
    if ([...this.#families.values()].some(faces => faces.some(face => this.#records.get(this.#faceKeys.get(face)) === record))) this.#changed();
  }

  async #loadSource(url) {
    // Fonts use CORS even though images and classic stylesheets normally do
    // not. This goes through the controller's existing page-fetch policy.
    const request = this.#fetch({ url, method: "GET", headers: [], body: null,
      mode: "cors", credentials: "same-origin", redirect: "follow" });
    this.#requests.add(request);
    try {
      const response = await request;
      if (this.#closed) return null;
      if (response.status < 200 || response.status >= 300) throw new Error(`Font HTTP ${response.status}`);
      let bytes;
      if (response.body instanceof Uint8Array) bytes = response.body;
      else {
        const reader = response.body.getReader(), parts = [];
        let length = 0;
        try {
          for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > MAX_FONT_BYTES) { await reader.cancel(); throw new Error('Font size exceeds the renderer limit'); }
            parts.push(value);
          }
        } finally { reader.releaseLock(); }
        bytes = new Uint8Array(length);
        let offset = 0;
        for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
      }
      if (this.#closed) return null;
      if (!bytes.length || bytes.length > MAX_FONT_BYTES) throw new Error("Font size exceeds the renderer limit");
      const typeface = this.#CanvasKit.Typeface.MakeTypefaceFromData(bytes);
      if (!typeface) throw new Error("Font decoding failed");
      return {typeface, url, metrics:fontTableMetrics(bytes), ...(this.#retainBytes ? {bytes} : {})};
    } finally {
      this.#requests.delete(request);
    }
  }

  dispose() {
    if (this.#closed) return;
    this.#closed = true;
    for (const request of this.#requests) request.abort?.();
    this.#requests.clear();
    this.#collection?.delete();
    this.#provider?.delete();
    this.#collection = this.#provider = null;
    for (const source of this.#sources.values()) source.then(resource => resource?.typeface?.delete(), () => {});
    this.#sources.clear();
    this.#records.clear();
    this.#aliasMetrics.clear();
    this.#families.clear();
    this.#faceKeys = new WeakMap();
    this.#rankedFaces.clear();
    this.#scriptFaces?.clear();
    this.#listeners?.clear();
    this.#cssFaces = [];
  }
}
