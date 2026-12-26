import {decodeHTML} from '../happy-dom/entities-adapter.js';
import {indexedElement} from './indexed-element.js';
import {encodingString} from './encoding-string.js';
import {applyCueSettings, cueTimestampText, parseWebVTT} from '../media/webvtt.js';
import { engineGlobal } from "./engine-globals.js";

// WebVTT cue text has its own small markup vocabulary. Build fresh nodes
// instead of feeding the subtitle payload to the HTML parser.
// HTML's legacy named references can omit the semicolon in text.
const legacyReference = /^&(Aacute|Agrave|Atilde|Ccedil|Eacute|Egrave|Iacute|Igrave|Ntilde|Oacute|Ograve|Oslash|Otilde|Uacute|Ugrave|Yacute|aacute|agrave|atilde|brvbar|ccedil|curren|divide|eacute|egrave|frac12|frac14|frac34|iacute|igrave|iquest|middot|ntilde|oacute|ograve|oslash|otilde|plusmn|uacute|ugrave|yacute|AElig|Acirc|Aring|Ecirc|Icirc|Ocirc|THORN|Ucirc|acirc|acute|aelig|aring|cedil|ecirc|icirc|iexcl|laquo|micro|ocirc|pound|raquo|szlig|thorn|times|ucirc|Auml|COPY|Euml|Iuml|Ouml|QUOT|Uuml|auml|cent|copy|euml|iuml|macr|nbsp|ordf|ordm|ouml|para|quot|sect|sup1|sup2|sup3|uuml|yuml|AMP|ETH|REG|amp|deg|eth|not|reg|shy|uml|yen|GT|LT|gt|lt)/;
function decodeCueText(text) {
  if (!text.includes('&')) return text;
  return text.replace(/&#(x[0-9a-f]+|[0-9]+);?|&[a-z][a-z0-9]*;?/gi, (raw, digits) => {
    if (digits) {
      const code = digits[0].toLowerCase() === 'x' ? parseInt(digits.slice(1), 16) : Number(digits);
      if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd';
      if (code >= 0x80 && code <= 0x9f) return new TextDecoder('windows-1252').decode(Uint8Array.of(code));
      return String.fromCodePoint(code);
    }
    if (raw.endsWith(';') && raw.length <= 34) {
      const decoded = decodeHTML(raw);
      if (decoded !== raw) return decoded;
    }
    const prefix = legacyReference.exec(raw)?.[0];
    return prefix ? decodeHTML(prefix + ';') + raw.slice(prefix.length) : raw;
  });
}
function cueFragment(document, text, styling = false) {
  const fragment = document.createDocumentFragment();
  if (!text) fragment.appendChild(document.createTextNode(""));
  const stack = [{tag:'', node:fragment}];
  for (const token of text.match(/[^<]+|<[^>]*(?:>|$)/g) ?? []) {
    const parent = stack.at(-1);
    if (!token.startsWith('<')) {
      parent.node.appendChild(document.createTextNode(decodeCueText(token)));
      continue;
    }
    if (/^<[0-9]/.test(token)) {
      const time = cueTimestampText(token.slice(1, token.endsWith('>') ? -1 : undefined));
      if (time !== null) parent.node.appendChild(document.createProcessingInstruction('timestamp', time));
      continue;
    }
    const close = /^<\/(\w+)>?$/.exec(token);
    if (close) {
      if (close[1] === 'ruby' && parent.tag === 'rt') stack.pop();
      if (stack.at(-1).tag === close[1]) stack.pop();
      continue;
    }
    const tag = /^<(b|i|u|ruby|rt|c|v|lang)((?:\.[^\t\n\f\r .>]*)*)(?:[\t\n\f\r ]([^>]*))?>?$/.exec(token);
    if (!tag || tag[1] === 'rt' && parent.tag !== 'ruby') continue;
    const node = document.createElement(!styling && ['c','v','lang'].includes(tag[1]) ? 'span' : tag[1]);
    if (tag[2]) {
      const classes = tag[2].replace(/^\.+/, '').replaceAll('.', ' ');
      if (classes) node.className = classes;
    }
    if (tag[1] === 'v') node.setAttribute(styling?'voice':'title',decodeCueText(tag[3] ?? ''));
    if (tag[1] === 'lang') node.lang = decodeCueText(tag[3] ?? '');
    parent.node.appendChild(node);
    stack.push({tag:tag[1], node});
  }
  return fragment;
}

// A temporary, detached tree keeps WebVTT names (v, c, lang) for ::cue()
// matching. Only immutable paint data is retained across frames.
export function styleCue(document, cue, style) {
  const root = document.createElement('cue');
  if (cue.id) root.id = cue.id;
  const base = style(root, true, {color:'rgba(255,255,255,1)'});
  if (!cue.markup) return {background:base.background,runs:[{text:cue.text,style:base}]};
  root.appendChild(cueFragment(document,cue.markup,true));
  const runs = [];
  const stack = [{node:root,style:base}];
  while (stack.length) {
    const {node,style:parent} = stack.pop();
    if (node.nodeType === 3) runs.push({text:node.data,style:parent});
    if (node.nodeType !== 1) continue;
    const current = node===root ? base : style(node,false,parent);
    for (let child=node.lastChild; child; child=child.previousSibling) stack.push({node:child,style:current});
  }
  return {background:base.background,runs};
}

const tracks = new WeakMap(), regions = new WeakMap();
export const isTextTrack = value => tracks.has(value);

export function textCueInterfaces({EventTarget, defineHandler, registerIndexedTarget, queueTask, document, DOMException, mediaPrototype, trackPrototype,
  Event, TrackEvent, dispatchTrusted, mediaReceiver, activeCuesAllowed, toNumber = value => +value, typeError = message => new TypeError(message), fetchResource, nodeOf, wrap, observe, isDisposed, captionsChanged}) {
  const internal = Symbol();
  const domString = value => encodingString(value, (_name, message) => typeError(message));
  const records = new WeakMap();
  function timestamp(value, openEnded = false) {
    const number = toNumber(value);
    if (!Number.isFinite(number) && !(openEnded && number === Infinity)) throw typeError('Invalid cue time');
    return number;
  }
  function dirtyCue(record) {
    if (!record.track) return;
    tracks.get(record.track).captionDirty = true;
    scheduleUpdate(record.track);
  }
  function regionRecord(value) {
    const data = regions.get(value);
    if (!data) throw typeError('Expected a VTTRegion');
    return data;
  }
  const initialRegion = {id:'',width:100,lines:3,regionAnchorX:0,regionAnchorY:100,
    viewportAnchorX:0,viewportAnchorY:100,scroll:''};
  class VTTRegion {
    constructor() {
      regions.set(this, {values:{...initialRegion}, cues:new Set()});
    }
  }
  Object.defineProperty(VTTRegion.prototype, Symbol.toStringTag, {value:'VTTRegion',configurable:true});
  for (const key of Object.keys(initialRegion)) {
    Object.defineProperty(VTTRegion.prototype, key, {configurable:true, enumerable:true,
      get() { return regionRecord(this).values[key]; },
      set(value) {
        const {values,cues} = regionRecord(this);
        if (key === 'id') value = domString(value);
        else if (key === 'scroll') {
          value = domString(value);
          if (value !== 'up' && value !== '') return;
        } else if (key === 'lines') value = toNumber(value) >>> 0;
        else {
          value = timestamp(value);
          if (value < 0 || value > 100)
            throw new DOMException('Region percentage outside 0 to 100', 'IndexSizeError');
        }
        if (value === values[key]) return;
        values[key] = value;
        if (key !== 'id') for (const record of cues) dirtyCue(record);
      }});
  }
  function attachCue(record, track) {
    if (record.region) {
      const cues = regionRecord(record.region).cues;
      if (track) cues.add(record);
      else cues.delete(record);
    }
    record.track = track;
  }
  class TextTrackCue extends EventTarget {
    constructor(token = undefined) {
      super();
      if (token !== internal) throw new TypeError('Illegal constructor');
    }
    get track() { return records.get(this).track; }
    get id() { return records.get(this).id; }
    set id(value) {
      const data=records.get(this);
      const id=domString(value);
      if (id===data.id) return;
      data.id=id;
      dirtyCue(data);
    }
    get startTime() { return records.get(this).startTime; }
    set startTime(value) { const d=records.get(this); d.startTime=timestamp(value); if(d.track)invalidateTimeline(d.track); }
    get endTime() { return records.get(this).endTime; }
    set endTime(value) { const d=records.get(this); d.endTime=timestamp(value,true); if(d.track)invalidateTimeline(d.track); }
    get pauseOnExit() { return records.get(this).pauseOnExit; }
    set pauseOnExit(value) { records.get(this).pauseOnExit = Boolean(value); }
  }
  function cueRecord(value) {
    const record = records.get(value);
    if (!record) throw typeError('Expected a VTTCue');
    return record;
  }
  class VTTCue extends TextTrackCue {
    constructor(startTime, endTime, text) {
      super(internal);
      if (arguments.length < 3) throw typeError('VTTCue requires three arguments');
      records.set(this, {track:null, id:'', startTime:timestamp(startTime), endTime:timestamp(endTime,true),
        text:domString(text), region:null, pauseOnExit:false, vertical:'', snapToLines:true, line:'auto', lineAlign:'start',
        position:'auto', positionAlign:'auto', size:100, align:'center'});
    }
    get region() { return cueRecord(this).region; }
    set region(value) {
      const record = cueRecord(this);
      if (value == null) value = null;
      else regionRecord(value);
      if (record.region === value) return;
      const track = record.track;
      attachCue(record, null);
      record.region = value;
      attachCue(record, track);
      dirtyCue(record);
    }
    get text() { return cueRecord(this).text; }
    set text(value) {
      const data=cueRecord(this);
      data.text=domString(value);
      if (data.track) tracks.get(data.track).captionDirty=true;
      if (data.track) scheduleUpdate(data.track);
    }
    getCueAsHTML() { return cueFragment(document, cueRecord(this).text); }
  }
  for (const key of ['region','text','getCueAsHTML'])
    Object.defineProperty(VTTCue.prototype,key,{enumerable:true});
  const enums = {vertical:['','rl','lr'], lineAlign:['start','center','end'],
    positionAlign:['line-left','center','line-right','auto'], align:['start','center','end','left','right']};
  for (const key of [...Object.keys(enums),'size','position','line','snapToLines']) {
    Object.defineProperty(VTTCue.prototype, key, {configurable:true, enumerable:true,
      get() { return cueRecord(this)[key]; },
      set(value) {
        const data=cueRecord(this);
        if (enums[key]) {
          value = String(value);
          if (!enums[key].includes(value)) return;
        } else if (key === 'snapToLines') value = Boolean(value);
        else if (!(value === 'auto' && key !== 'size')) {
          value = timestamp(value);
          if (key !== 'line' && (value < 0 || value > 100))
            throw new DOMException('Cue percentage outside 0 to 100', 'IndexSizeError');
        }
        if(data[key]===value)return;
        data[key]=value;
        if(data.track){tracks.get(data.track).captionDirty=true;scheduleUpdate(data.track);}

      }});
  }
  const lists = new WeakMap(), media = new WeakMap(), elements = new WeakMap();
  const trackLists = new WeakSet();
  function lookup(list, id, count, cue) {
    const items = lists.get(list);
    if (!items || trackLists.has(list) === cue) throw typeError("Illegal invocation");
    if (!count) throw typeError("A track or cue ID is required");
    const key = domString(id);
    if (cue && !key) return null;
    return items().find(item => item.id === key) ?? null;
  }
  const kinds = ['subtitles','captions','descriptions','chapters','metadata'];
  function indexed(target, items) {
    const proxy = indexedElement(target, {
      length: () => items().length,
      get: index => items()[index],
    });
    lists.set(proxy, items);
    return proxy;
  }
  class TextTrackCueList {
    constructor(token = undefined, items) {
      if (token !== internal) throw new TypeError('Illegal constructor');
      return indexed(this, items);
    }
    get length() { return lists.get(this)().length; }
    getCueById(id) { return lookup(this, id, arguments.length, true); }
    [Symbol.iterator]() { return lists.get(this)()[Symbol.iterator](); }
  }
  class TextTrackList extends EventTarget {
    constructor(token = undefined, items) {
      super();
      if (token !== internal) throw new TypeError('Illegal constructor');
      const list = indexed(this, items);
      trackLists.add(list);
      registerIndexedTarget(this, list);
      return list;
    }
    get length() { return lists.get(this)().length; }
    getTrackById(id) { return lookup(this, id, arguments.length, false); }
    [Symbol.iterator]() { return lists.get(this)()[Symbol.iterator](); }
  }
  function updateActive(track, advancing) {
    const data = tracks.get(track);
    const owner=data.element ? data.element.parentElement : data.owner;
    const time=owner?.currentTime,lastTime=data.lastTime;
    const before = data.previous ?? [];
    const after = data.mode === 'disabled' ? [] : [...data.active];
    const missed=[];
    // Normal playback can cross a whole cue between ticks. Find only cues
    // starting in that interval; activeCues alone cannot report their events.
    if(advancing && data.mode!=='disabled' && time>lastTime){
      const sorted=data.sorted;
      let low=0,high=sorted.length;
      while(low<high){const mid=(low+high)>>>1;if(sorted[mid].startTime<lastTime)low=mid+1;else high=mid;}
      for(let i=low;i<sorted.length && sorted[i].startTime<=time;i++){
        const cue=sorted[i];
        if(cue.endTime<=time && !before.includes(cue) && !data.newCues?.has(cue)
          && !(cue.startTime===lastTime && data.boundaryMissed?.includes(cue)))missed.push(cue);
      }
    }
    if(time!==lastTime)data.boundaryMissed=missed.length ? missed.filter(cue=>cue.startTime===time) : null;
    data.lastTime=time;
    data.newCues?.clear();
    data.notified=data.members;
    const same=after.length === before.length && after.every((cue,i) => cue === before[i]);
    const paint=data.captionDirty || !same;
    if (!paint && !missed.length) return;
    data.captionDirty=false;
    if (paint && owner && media.has(nodeOf(owner))) {
      const lines=[];
      let regionBoxes;
      for (const entry of media.get(nodeOf(owner)).list) {
        if(entry.mode !== 'showing' || !['captions','subtitles'].includes(entry.kind)) continue;
        for(const cue of entry.activeCues) {
          const {text,align,line,lineAlign,snapToLines,size,position,positionAlign,vertical,region}=records.get(cue);
          let box;
          if (region && !vertical && line === 'auto' && size === 100) {
            // Snapshot the current settings. Mutating a region must not edit
            // the old compositor state in place or merge equal regions.
            regionBoxes ??= new Map();
            box = regionBoxes.get(region);
            if (!box) {
              box = {...regionRecord(region).values, index:regionBoxes.size};
              regionBoxes.set(region,box);
            }
          }
          lines.push({id:cue.id,markup:text.includes('<')?text:null,text:decodeCueText(text.replace(/<[^>]*(?:>|$)/g,'')),align,line,lineAlign,snapToLines,size,position,positionAlign,vertical,region:box});
        }
      }
      captionsChanged(nodeOf(owner),lines);
    }
    if (same && !missed.length) return;
    data.previous = after;
    if (advancing && owner && (before.some(cue => cue.pauseOnExit && !after.includes(cue)) || missed.some(cue=>cue.pauseOnExit))) owner.pause();
    if (advancing || missed.length) {
      const events=[];
      const add=(cue,type)=>events.push({cue,type,time:type==='enter'?cue.startTime:Math.max(cue.startTime,cue.endTime)});
      for(const cue of missed){add(cue,'enter');add(cue,'exit');}
      for(const cue of before)if(!after.includes(cue))add(cue,'exit');
      for(const cue of after)if(!before.includes(cue))add(cue,'enter');
      events.sort((a,b)=>a.time-b.time || a.cue.startTime-b.cue.startTime || b.cue.endTime-a.cue.endTime
        || data.items.indexOf(a.cue)-data.items.indexOf(b.cue) || (a.type==='enter'?-1:1)-(b.type==='enter'?-1:1));
      for(const {cue,type} of events)dispatchTrusted(cue, new Event(type));
    }else{
      for (const cue of before) if (!after.includes(cue)) dispatchTrusted(cue, new Event('exit'));
      for (const cue of after) if (!before.includes(cue)) dispatchTrusted(cue, new Event('enter'));
    }
    dispatchTrusted(track, new Event('cuechange'));
    if (data.element) dispatchTrusted(data.element, new Event('cuechange'));
  }
  function invalidateTimeline(track) {
    const data=tracks.get(track);
    data.sorted=null;
    data.until=-Infinity;
    scheduleUpdate(track);
  }
  function scheduleUpdate(track, advancing) {
    const data = tracks.get(track);
    if(advancing!==undefined)data.advancing=advancing;
    if (data.scheduled) return;
    data.scheduled = true;
    engineGlobal("queueMicrotask")(() => {
      data.scheduled = false;
      const advancing=data.advancing;
      data.advancing=false;
      if (!isDisposed()) updateActive(track,advancing);
    });
  }
  class TextTrack extends EventTarget {
    constructor(token = undefined, data) {
      super();
      if (token !== internal) throw new TypeError('Illegal constructor');
      tracks.set(this, data);
      data.items = [];
      const sorted = () => data.sorted ??= data.items.slice().sort((a,b) => a.startTime-b.startTime || b.endTime-a.endTime);
      data.cues = new TextTrackCueList(internal, sorted);
      data.active = new TextTrackCueList(internal, () => {
        const owner = data.element ? data.element.parentElement : data.owner;
        if (owner && activeCuesAllowed?.(nodeOf(owner)) === false) return [];
        const time = owner?.currentTime;
        if (time >= data.from && time < data.until) return data.members;
        const members=[];
        let until=Infinity;
        for (const cue of sorted()) {
          if (cue.startTime > time) {until=Math.min(until,cue.startTime);break;}
          if (time < cue.endTime) {members.push(cue);until=Math.min(until,cue.endTime);}
        }
        data.from=time;data.until=until;data.members=members;
        return members;
      });
    }
    get kind() {
      const data = tracks.get(this);
      if (!data.element) return data.kind;
      const kind = data.element.getAttribute('kind')?.toLowerCase();
      return kind == null ? 'subtitles' : kinds.includes(kind) ? kind : 'metadata';
    }
    get label() { const d=tracks.get(this); return d.element?.getAttribute('label') ?? d.label ?? ''; }
    get language() { const d=tracks.get(this); return d.element?.getAttribute('srclang') ?? d.language ?? ''; }
    get id() { return tracks.get(this).element?.id ?? ''; }
    get mode() { return tracks.get(this).mode; }
    set mode(value) {
      value=String(value);
      const data = tracks.get(this);
      if (!['disabled','hidden','showing'].includes(value)) return;
      data.configured = true;
      if (data.mode === value) return;
      data.mode=value;
      const owner=data.element ? data.element.parentElement : data.owner;
      if (owner && ['video','audio'].includes(owner.localName)) {
        const state=mediaState(owner);
        if (!state.changePending) {
          state.changePending=true;
          queueTask(()=>{state.changePending=false;dispatchTrusted(state.list, new Event('change'));});
        }
      }
      data.captionDirty=true;
      scheduleUpdate(this);
      if (data.element) loadTrack(this);
    }
    get cues() { return this.mode === 'disabled' ? null : tracks.get(this).cues; }
    get activeCues() { return this.mode === 'disabled' ? null : tracks.get(this).active; }
    addCue(cue) {
      const record = records.get(cue);
      if (!record) throw new TypeError('Expected a TextTrackCue');
      if (record.track === this) return;
      if (record.track) record.track.removeCue(cue);
      tracks.get(this).items.push(cue);
      (tracks.get(this).newCues??=new Set()).add(cue);
      attachCue(record, this);
      invalidateTimeline(this);
    }
    removeCue(cue) {
      const record = records.get(cue);
      if (!record) throw new TypeError('Expected a TextTrackCue');
      if (record.track !== this) throw new DOMException('Cue belongs to another track','NotFoundError');
      const items = tracks.get(this).items;
      items.splice(items.indexOf(cue),1);
      attachCue(record, null);
      invalidateTimeline(this);
    }
  }
  defineHandler(TextTrackCue.prototype, 'enter');
  defineHandler(TextTrackCue.prototype, 'exit');
  defineHandler(TextTrack.prototype, 'cuechange');

  for (const type of ['addtrack','removetrack','change']) defineHandler(TextTrackList.prototype,type);
  function notifyTrack(list,type,track) {
    queueTask(() => dispatchTrusted(list, new TrackEvent(type, {track})));
  }
  function mediaState(owner, node = mediaReceiver(owner)) {
    let data = media.get(node);
    if (!data) {
      const added = [];
      const list = new TextTrackList(internal, () => [
        ...Array.from(owner.children).filter(child => child.localName === 'track').map(child => child.track), ...added
      ]);
      data = {added, list};
      media.set(node,data);
      // The first access can happen just after insertion, before an
      // observer exists. These tracks still need an asynchronous addtrack.
      for (const child of owner.children) if (child.localName === 'track')
        notifyTrack(list, 'addtrack', elementTrack(child));
      const observer=observe(records=>{
        for (const record of records) {
          for (const child of record.removedNodes) if (child.localName==='track')
            notifyTrack(list,'removetrack',elementTrack(wrap(child)));
          for (const child of record.addedNodes) if (child.localName==='track')
            notifyTrack(list,'addtrack',elementTrack(wrap(child)));
        }
      });
      observer.observe(node,{childList:true});
    }
    return data;
  }
  Object.defineProperties(mediaPrototype, {
    textTracks:{configurable:true, enumerable:true, get() { return mediaState(this).list; }},
    addTextTrack:{configurable:true, enumerable:true, writable:true, value:function addTextTrack(kind,label='',language='') {
      const node = mediaReceiver(this);
      if (!arguments.length) throw typeError('A text track kind is required');
      kind = domString(kind);
      if (!kinds.includes(kind)) throw typeError('Invalid text track kind');
      const track = new TextTrack(internal,{kind,label:domString(label),language:domString(language),mode:'hidden',owner:this});
      const state=mediaState(this, node);
      state.added.push(track);
      notifyTrack(state.list,'addtrack',track);
      return track;
    }}
  });
  function clearCues(track, data) {
    for (const cue of data.items) attachCue(records.get(cue), null);
    data.items.length = 0;
    data.newCues?.clear();
    invalidateTimeline(track);
  }

  function loadTrack(track) {
    const data = tracks.get(track);
    const node = nodeOf(data.element), owner = node.parentElement;
    const src = node.getAttribute('src');
    if (data.source !== src) {
      data.source = src;
      if (data.readyState === 1 && data.request) {
        queueTask(() => {
          data.readyState = 3;
          dispatchTrusted(data.element, new Event('error'));
        });
      }
      data.request?.abort();
      data.request = data.url = null;
      clearCues(track, data);
    }
    if (!['AUDIO', 'VIDEO'].includes(owner?.tagName)) return;
    if (data.mode === 'disabled') {
      if (node.hasAttribute('default') && !data.configured && !data.selection) {
        data.selection = new Promise(resolve => queueTask(() => {
          data.selection = null;
          if (node.parentElement === owner && node.hasAttribute('default') && !data.configured) {
            track.mode = ['metadata', 'chapters'].includes(track.kind) ? 'hidden' : 'showing';
          }
          resolve(data.loading);
        }));
      }
      return;
    }
    let url = '';
    if (src) {
      try { url = new URL(src, node.baseURI).href; } catch {}
    }
    if (url === data.url && data.ownerNode === owner) return;
    data.request?.abort();
    const request = new AbortController();
    data.request = request;
    data.ownerNode = owner;
    data.url = url;
    const current = () => !isDisposed() && data.request === request && node.parentElement === owner && node.getAttribute('src') === src;
    // The synchronous attribute steps clear the live list. Fetch and the
    // transition to LOADING begin at the next stable state.
    data.loading = (async () => {
      await Promise.resolve();
      if (!current()) return;
      data.readyState = 1;
      const cors = owner.getAttribute('crossorigin');
      let parsed;
      const byID = new Map();
      try {
        if (url) {
          const response = await fetchResource(url, {mode:cors === null ? 'same-origin' : 'cors',
            credentials:cors?.toLowerCase() === 'use-credentials' ? 'include' : 'same-origin', signal:request.signal});
          if (response.ok) parsed = parseWebVTT(await response.text(), byID, true);
        }
      } catch { /* Network errors and malformed WebVTT both fail this track. */ }
      if (!current()) return;
      for (const [id, data] of byID) {
        const region = new VTTRegion();
        Object.assign(regionRecord(region).values, data);
        byID.set(id, region);
      }
      if (parsed) for (const item of parsed) {
        const cue = new VTTCue(item.startTime,item.endTime,item.text);
        cue.id = item.id;
        applyCueSettings(records.get(cue), item.settings, byID);
        track.addCue(cue);
      }
      await new Promise(resolve => queueTask(() => {
        if (current()) {
          data.readyState = parsed ? 2 : 3;
          dispatchTrusted(data.element, new Event(parsed ? 'load' : 'error'));
        }
        resolve();
      }));
    })();
  }
  function elementTrack(element) {
    if (elements.has(element)) return elements.get(element);
    const data = {element, mode:'disabled', source:element.getAttribute('src'), readyState:0};
    const track = new TextTrack(internal,data);
    elements.set(element,track);
    const observer = observe(() => loadTrack(track));
    observer.observe(nodeOf(element), {attributes:true, attributeFilter:['src', 'default']});
    loadTrack(track);
    return track;
  }
  for (const name of ['default','label','srclang','kind']) {
    Object.defineProperty(trackPrototype, name, {configurable:true, enumerable:true,
      get() {
        if (name === 'default') return this.hasAttribute(name);
        if (name === 'kind') return elementTrack(this).kind;
        return this.getAttribute(name) ?? '';
      },
      set(value) {
        if (name !== 'default') this.setAttribute(name, domString(value));
        else if (value) this.setAttribute(name, '');
        else this.removeAttribute(name);
      }
    });
  }
  Object.defineProperties(trackPrototype,{
    track:{configurable:true, enumerable:true, get() {return elementTrack(this);}},
    readyState:{configurable:true, enumerable:true, get() {return tracks.get(elementTrack(this)).readyState;}}
  });
  return {
    interfaces:{TextTrackCue, VTTCue, VTTRegion, TextTrack, TextTrackList, TextTrackCueList},
    timeChanged(node, advancing, time) {
      const data = media.get(node);
      if (data) for (const track of data.list) {
        const t=tracks.get(track);
        // A seek resets the interval even when a subsequent playback tick is
        // coalesced into the same microtask. Never replay cues crossed by it.
        if(!advancing){t.lastTime=time ?? (t.element ? t.element.parentElement : t.owner)?.currentTime;t.boundaryMissed=null;}
        if (t.mode === 'disabled' || advancing && !t.scheduled && t.notified && time >= t.from && time < t.until && t.notified===t.members) continue;
        scheduleUpdate(track,Boolean(advancing));
      }
    },
    sourceChanged(element) {
      const track = elements.get(element);
      if (track) loadTrack(track);
    },
    pending(owner) {
      let jobs;
      for (let node = owner.firstElementChild; node; node = node.nextElementSibling) {
        if (node.tagName !== 'TRACK') continue;
        const track = elementTrack(wrap(node));
        loadTrack(track);
        const data = tracks.get(track);
        if (data.selection) (jobs ??= []).push(data.selection);
        else if (data.mode !== 'disabled' && data.loading && data.readyState < 2) (jobs ??= []).push(data.loading);
      }
      return jobs && Promise.allSettled(jobs);
    },
    discover(element) {
      mediaState(element.parentElement);
      const track = elementTrack(element);
      loadTrack(track);
    }
  };
}
