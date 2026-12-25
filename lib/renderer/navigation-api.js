// HTML Navigation API. The timeline and structured storage clone are shared
// with History; page-visible identities and navigation state stay separate
// from classic history.state and never cross a renderer IPC message.
import {canRewriteHistoryUrl} from './history.js';
import {isAbortSignal, controllerSignal, abortController} from './abort-signal-state.js';
import {isEventTrusted, isEventDispatching} from '../happy-dom/event-state.js';
import {encodingString} from './encoding-string.js';
import {types as nativeTypes} from 'node:util';

const uuid=crypto.randomUUID.bind(crypto);
const then=Promise.prototype.then;
const destinations=new WeakMap(), entries=new WeakMap(), events=new WeakMap(), changes=new WeakMap();
const transitions=new WeakMap(), activations=new WeakMap(), controllers=new WeakMap();
const object=v=>v!==null&&(typeof v==='object'||typeof v==='function');
const types=['push','replace','reload','traverse'];
function expose(ctor, properties, record) {
  const prototype=ctor.prototype;
  for (const name of Object.getOwnPropertyNames(prototype))
    if (name!=='constructor') Object.defineProperty(prototype,name,{enumerable:true});
  Object.defineProperty(prototype,Symbol.toStringTag,{value:ctor.name,configurable:true});
  for (const name of properties) Object.defineProperty(prototype,name,{
    get(){return record(this)[name]},configurable:true,enumerable:true,
  });
}

export function createNavigation({realm, timeline, targets, Event, ErrorEvent, DOMException, AbortController,
  nodeOf, formData, baseURL, origin, isTop, isInitial, seed, unloading, beforeUnload,
  cancelPending, queue, pop, navigate, scroll, position, focus, consumeHistory}) {
  const token={}, wrappers=new WeakMap(), traversals=new Map();
  const initial=timeline.current();
  let transition=null, activation=null, ongoing=null;
  const typeError=message=>new realm.inputValueIntrinsics.TypeError(message);
  const exception=(name,message=name)=>new DOMException(message,name);
  const string=value=>encodingString(value,(_,message)=>typeError(message));
  const active=()=>timeline.active() && origin!=='null' && !isInitial();
  function dictionary(value) {
    if (value!=null && !object(value)) throw typeError('Expected a dictionary');
    return value;
  }
  function enumeration(value, allowed, fallback) {
    if (value===undefined) return fallback;
    const name=string(value);
    if (!allowed.includes(name)) throw typeError('Invalid enumeration value');
    return name;
  }
  function requireValue(map,target) {
    const value=map.get(target);
    if (!value) throw typeError('Illegal invocation');
    return value;
  }
  function check(secret) { if (secret!==token) throw typeError('Illegal constructor'); }
  function key(entry) {
    return entry.key??=uuid();
  }
  function entryFor(entry) {
    if (!entry) return null;
    let wrapper=wrappers.get(entry);
    if (!wrapper) {
      wrapper=new NavigationHistoryEntry(token);
      entries.set(wrapper,{entry,timeline,active,key:key(entry),id:entry.id??=uuid()});
      wrappers.set(entry,wrapper);
    }
    return wrapper;
  }
  function data(self) { return requireValue(entries,self); }
  class NavigationHistoryEntry extends targets.EventTarget {
    constructor(...args) { super(); check(args[0]); }
    get url() {
      const r=data(this);
      if (!r.active()) return '';
      return r.entry.censored && !r.timeline.sameDocument(r.entry)?null:r.entry.url;
    }
    get key() { const r=data(this); return r.active()?r.key:''; }
    get id() { const r=data(this); return r.active()?r.id:''; }
    get index() { const r=data(this); return r.active()?r.timeline.entries.indexOf(r.entry):-1; }
    get sameDocument() { const r=data(this); return r.active() && r.timeline.sameDocument(r.entry); }
    getState() { const r=data(this); return r.active()?r.timeline.deserialize(r.entry.state):undefined; }
  }
  expose(NavigationHistoryEntry,[]);
  targets.defineHandler(NavigationHistoryEntry.prototype,'dispose',data);

  class NavigationDestination {
    constructor(...args) { check(args[0]); }
    getState() { const r=requireValue(destinations,this); return r.clone(r.state); }
  }
  expose(NavigationDestination,['url','id','key','index','sameDocument'],self=>requireValue(destinations,self));
  function destination(spec) {
    const dest=new NavigationDestination(token);
    const entry=spec.entry, wrapper=entry && entryFor(entry);
    destinations.set(dest,{url:spec.url,sameDocument:spec.sameDocument,clone:timeline.deserialize,state:spec.state,
      key:entry?key(entry):'',id:entry?data(wrapper).id:'',index:entry?timeline.entries.indexOf(entry):-1});
    return dest;
  }
  class NavigationTransition { constructor(...args) { check(args[0]); } }
  expose(NavigationTransition,['navigationType','from','to','committed','finished'],self=>requireValue(transitions,self));
  class NavigationActivation { constructor(...args) { check(args[0]); } }
  expose(NavigationActivation,['navigationType','from','entry'],self=>requireValue(activations,self));
  class NavigationCurrentEntryChangeEvent extends Event {
    constructor(type,init) {
      dictionary(init);
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const from=init?.from;
      if (!entries.has(from)) throw typeError('Expected a NavigationHistoryEntry');
      const value=init.navigationType;
      changes.set(this,{from,navigationType:value==null?null:enumeration(value,types)});
    }
  }
  expose(NavigationCurrentEntryChangeEvent,['from','navigationType'],self=>requireValue(changes,self));
  function sharedChecks(self) {
    const record=requireValue(events,self);
    if (!record.active()) throw exception('InvalidStateError');
    if (!isEventTrusted(record.raw)) throw exception('SecurityError');
    if (record.raw.defaultPrevented) throw exception('InvalidStateError');
    return record;
  }
  function optionalHandler(handler) {
    if (handler!==undefined && typeof handler!=='function') throw typeError('Expected a navigation handler');
    return handler;
  }
  class NavigateEvent extends Event {
    constructor(type,init) {
      dictionary(init);
      super(type,init);
      Object.setPrototypeOf(this,new.target.prototype);
      const canIntercept=!!init?.canIntercept,dest=init?.destination;
      if (!destinations.has(dest)) throw typeError('Expected a NavigationDestination');
      const request=init.downloadRequest, downloadRequest=request==null?null:string(request);
      const form=init.formData??null;
      if (form!==null && !formData.isFormData(form)) throw typeError('Expected FormData');
      const hasUAVisualTransition=!!init.hasUAVisualTransition,hashChange=!!init.hashChange,
        info=init.info,navigationType=enumeration(init.navigationType,types,'push'),signal=init.signal;
      if (!isAbortSignal(signal)) throw typeError('Expected an AbortSignal');
      const sourceElement=init.sourceElement??null;
      if (sourceElement!==null && nodeOf(sourceElement)?.nodeType!==1) throw typeError('Expected an Element');
      events.set(this,{raw:realm.unwrapEvent(this),active:timeline.active,info,navigationType,signal,sourceElement,
        downloadRequest,formData:form,canIntercept,hasUAVisualTransition,hashChange,destination:dest,
        userInitiated:!!init.userInitiated,phase:'none',handlers:[],precommit:[]});
    }
    intercept(options=undefined) {
      dictionary(options);
      const focusReset=enumeration(options?.focusReset,['after-transition','manual']);
      const handler=optionalHandler(options?.handler), precommit=optionalHandler(options?.precommitHandler);
      const scrolling=enumeration(options?.scroll,['after-transition','manual']);
      const record=sharedChecks(this);
      if (!record.canIntercept) throw exception('SecurityError');
      if (!isEventDispatching(record.raw)) throw exception('InvalidStateError');
      if (precommit && !record.raw.cancelable) throw exception('InvalidStateError');
      record.phase='intercepted';
      if (handler) record.handlers.push(handler);
      if (precommit) record.precommit.push(precommit);
      if (focusReset) record.focusReset=focusReset;
      if (scrolling) record.scroll=scrolling;
    }
    scroll() {
      const record=sharedChecks(this);
      if (record.phase!=='committed') throw exception('InvalidStateError');
      record.doScroll();
    }
  }
  expose(NavigateEvent,['navigationType','destination','canIntercept','userInitiated','hashChange',
    'signal','formData','downloadRequest','info','hasUAVisualTransition','sourceElement'],self=>requireValue(events,self));

  // Rejections of the parallel transition promises are handled by the UA.
  // Install the observer before changing to the page-local prototype so no
  // page-defined Promise species hook runs in the middle of a commit.
  function promisePair() {
    const make=()=>{
      const deferred=Promise.withResolvers();
      deferred.promise.catch(()=>{});
      Object.setPrototypeOf(deferred.promise,realm.inputValueIntrinsics.Promise.prototype);
      return deferred;
    };
    return {committed:make(),finished:make()};
  }
  function result(pair) {
    return Object.setPrototypeOf({committed:pair.committed.promise,finished:pair.finished.promise},
      realm.inputValueIntrinsics.ObjectPrototype);
  }
  function reject(pair,reason) {
    pair?.committed.reject(reason);
    pair?.finished.reject(reason);
  }
  function earlyError(reason) {
    const pair=promisePair();
    reject(pair,reason);
    return result(pair);
  }
  function fire(event) { return targets.dispatchTrusted(navigation,event); }
  function entryChange(from,navigationType) {
    fire(new NavigationCurrentEntryChangeEvent('currententrychange',{from,navigationType}));
  }
  function checkNavigation(self) {
    if (self!==navigation) throw typeError('Illegal invocation');
  }
  class Navigation extends targets.EventTarget {
    constructor(...args) { super(); check(args[0]); }
    entries() {
      checkNavigation(this);
      const array=active()?timeline.entries.map(entryFor):[];
      return Object.setPrototypeOf(array,realm.inputValueIntrinsics.ArrayPrototype);
    }
    get currentEntry() { checkNavigation(this); return active()?entryFor(timeline.current()):null; }
    get transition() { checkNavigation(this); return transition; }
    get activation() {
      checkNavigation(this);
      if (!active()) return null;
      if (!activation) {
        activation=new NavigationActivation(token);
        activations.set(activation,{from:entryFor(seed?.from),entry:entryFor(initial),navigationType:seed?.type??'push'});
      }
      return activation;
    }
    get canGoBack() { checkNavigation(this); return active() && timeline.index>0; }
    get canGoForward() { checkNavigation(this); return active() && timeline.index+1<timeline.entries.length; }
    updateCurrentEntry(options) {
      checkNavigation(this);
      const state=dictionary(options)?.state;
      if (state===undefined) throw typeError('The state member is required');
      if (!active()) throw exception('InvalidStateError');
      // Serialization may itself navigate. Update the entry captured before
      // reading any of the user's state object's properties.
      const entry=timeline.current();
      entry.state=timeline.serialize(state);
      entryChange(entryFor(entry),null);
    }
    navigate(url,options=undefined) {
      checkNavigation(this);
      if (!arguments.length) throw typeError('A URL is required');
      url=string(url).toWellFormed();
      const info=dictionary(options)?.info, history=enumeration(options?.history,['auto','replace','push'],'auto');
      const value=options?.state;
      let target;
      try { target=new URL(url,baseURL()); } catch { return earlyError(exception('SyntaxError')); }
      if (target.protocol==='javascript:' || isInitial() && history==='push')
        return earlyError(exception('NotSupportedError'));
      let state;
      try { state=timeline.serialize(value); } catch (reason) { return earlyError(reason); }
      if (!timeline.active() || unloading()) return earlyError(exception('InvalidStateError'));
      if (target.protocol==='file:' && new URL(timeline.current().url).protocol!=='file:')
        return earlyError(exception('AbortError'));
      const pair=promisePair();
      const type=history==='auto' ? (isInitial() || target.href===timeline.current().url?'replace':'push') : history;
      const spec=forURL(target.href,type);
      if (!start({...spec,pair,info,state})) navigate(target.href,{type,state});
      return result(pair);
    }
    reload(options=undefined) {
      checkNavigation(this);
      const info=dictionary(options)?.info, value=options?.state;
      let state=timeline.current().state;
      if (value!==undefined) {
        try { state=timeline.serialize(value); } catch (reason) { return earlyError(reason); }
      }
      if (!timeline.active() || unloading()) return earlyError(exception('InvalidStateError'));
      const pair=promisePair(), url=timeline.current().url;
      if (!start({url,type:'reload',sameDocument:false,pair,info,state})) navigate(url,{type:'reload',state});
      return result(pair);
    }
    traverseTo(destinationKey,options=undefined) {
      checkNavigation(this);
      if (!arguments.length) throw typeError('An entry key is required');
      const value=string(destinationKey), info=dictionary(options)?.info;
      return traverse(timeline.entries.find(entry=>key(entry)===value),info);
    }
    back(options=undefined) {
      checkNavigation(this);
      const info=dictionary(options)?.info;
      return traverse(timeline.entries[timeline.index-1],info);
    }
    forward(options=undefined) {
      checkNavigation(this);
      const info=dictionary(options)?.info;
      return traverse(timeline.entries[timeline.index+1],info);
    }
  }
  expose(Navigation,[]);
  const navigation=new Navigation(token);
  const eventTypes=['navigate','currententrychange','navigatesuccess','navigateerror'];
  let listening=false;
  targets.observeListeners(navigation,eventTypes,present=>{listening=present});
  for (const type of eventTypes)
    targets.defineHandler(Navigation.prototype,type,checkNavigation);

  function forURL(url,type) {
    const previous=timeline.current().url;
    const sameDocument=type!=='reload' && url.includes('#') && url.split('#',1)[0]===previous.split('#',1)[0];
    return {url,type,sameDocument,state:sameDocument||type==='reload'?timeline.current().state:undefined};
  }
  function traverse(entry,info) {
    if (!active() || unloading() || !entry) return earlyError(exception('InvalidStateError'));
    const destinationKey=key(entry);
    if (entry===timeline.current()) {
      const pair=promisePair(), wrapper=entryFor(entry);
      pair.committed.resolve(wrapper);
      pair.finished.resolve(wrapper);
      return result(pair);
    }
    const existing=traversals.get(destinationKey);
    if (existing) return result(existing);
    const pair=promisePair();
    traversals.set(destinationKey,pair);
    queue(()=>{
      traversals.delete(destinationKey);
      const target=timeline.entries.find(item=>key(item)===destinationKey);
      if (!target || !active()) { reject(pair,exception('AbortError')); return; }
      if (target===timeline.current()) {
        pair.committed.resolve(entryFor(target));
        pair.finished.resolve(entryFor(target));
        return;
      }
      traverseEntry(target,pair,info);
    });
    return result(pair);
  }

  // Invoke handlers in registration order. Complete on the reaction to the
  // last promise, without the additional Promise.all().then() turn.
  function waitFor(handlers,args,success,failure) {
    let pending=handlers.length || 1, failed=false;
    const fulfilled=()=>{ if (!failed && --pending===0) success(); };
    const rejected=reason=>{ if (!failed) { failed=true; failure(reason); } };
    if (!handlers.length) { Promise.resolve().then(fulfilled); return; }
    for (const handler of handlers) {
      let returned;
      try { returned=Reflect.apply(handler,undefined,args); }
      catch (reason) { returned=Promise.reject(reason); }
      // Promise.resolve in the host would assimilate a document Promise via
      // a second job and put an immediate rejection after committed.then().
      const promise=nativeTypes.isPromise(returned)?returned:Promise.resolve(returned);
      try { Reflect.apply(then,promise,[fulfilled,rejected]); }
      catch (reason) { Promise.resolve().then(()=>rejected(reason)); }
    }
  }
  function beginTransition(op) {
    op.transition=transition=new NavigationTransition(token);
    op.promises=promisePair();
    transitions.set(transition,{from:entryFor(timeline.current()),to:op.record.destination,
      navigationType:op.type,committed:op.promises.committed.promise,finished:op.promises.finished.promise});
  }
  function finish(op,success) {
    const record=op.record;
    if (op.transition && (record.phase==='committed' || record.phase==='scrolled')) {
      if (record.focusReset!=='manual') focus(op.focus);
      if (success && record.scroll!=='manual' && record.phase==='committed') record.doScroll(true);
    }
    record.phase='finished';
  }
  function fail(op,reason) {
    if (op!==ongoing) return;
    ongoing=null;
    if (!op.sameDocument && !op.transition) cancelPending?.();
    if (isEventDispatching(op.record.raw)) op.record.raw.preventDefault();
    finish(op,false);
    abortController(op.controller,reason);
    reject(op.pair,reason);
    fire(new ErrorEvent('navigateerror',{error:reason,message:typeof reason==='string'?reason:'Navigation failed'}));
    reject(op.promises,reason);
    if (transition===op.transition) transition=null;
  }
  function abort() {
    if (ongoing) fail(ongoing,exception('AbortError','Navigation was aborted'));
  }
  function dispose() {
    // Queued traversal tasks will no longer run. A parent may still be
    // awaiting their promises after removing the navigable.
    for (const pair of traversals.values()) reject(pair,exception('AbortError'));
    traversals.clear();
    if (ongoing && (ongoing.sameDocument || ongoing.transition)) abort();
  }
  function success(op) {
    if (op!==ongoing || !active()) return;
    ongoing=null;
    finish(op,true);
    op.pair?.finished.resolve(op.committed);
    fire(new Event('navigatesuccess'));
    op.promises?.finished.resolve();
    if (transition===op.transition) transition=null;
  }
  function changed({type,from,entry,removed,source:op}) {
    if (type==='replace' && (from.key || from===initial)) entry.key=key(from);
    if (!active()) return;
    if (op) {
      op.committed=entryFor(entry);
      op.pair?.committed.resolve(op.committed);
    }
    if (listening) entryChange(entryFor(from),type);
    for (const item of removed) {
      const old=wrappers.get(item);
      if (old && targets.hasListeners(old)) targets.dispatchTrusted(old,new Event('dispose'));
    }
    if (op && ongoing===op)
      waitFor(op.record.handlers,[],()=>success(op),reason=>fail(op,reason));
  }
  function commit(op) {
    if (op!==ongoing || !active()) return;
    const {record,type,url}=op;
    if (record.phase==='intercepted') record.phase='committed';
    const previous=timeline.current(), oldURL=previous.url;
    if (type==='push' || type==='traverse') previous.scroll=op.position;
    if (type==='reload') {
      previous.state=op.state;
      changed({type,from:previous,entry:previous,removed:[],source:op});
    } else {
      const delta=type==='traverse'?timeline.entries.indexOf(op.entry)-timeline.index:0;
      if (!timeline.commit(type,url,{classic:op.classic,state:op.state,delta,source:op})) {
        fail(op,exception('InvalidStateError'));
        return;
      }
    }
    op.promises?.committed.resolve();
    if (!op.classicChange && type!=='reload' && timeline.current().url===url) {
      if (type==='traverse' || !op.pair) pop(timeline.read('state'),oldURL,url);
      if (!op.transition) record.doScroll(true);
    }
  }
  function precommit(self) {
    const op=requireValue(controllers,self);
    sharedChecks(op.event);
    if (op.record.phase!=='intercepted') throw exception('InvalidStateError');
    return op;
  }
  class NavigationPrecommitController {
    constructor(...args) { check(args[0]); }
    addHandler(handler) {
      if (typeof handler!=='function') throw typeError('Expected a navigation handler');
      precommit(this).record.handlers.push(handler);
    }
    redirect(url,options=undefined) {
      if (!arguments.length) throw typeError('A URL is required');
      url=string(url).toWellFormed();
      const info=dictionary(options)?.info, history=enumeration(options?.history,['auto','push','replace'],'auto');
      const state=options?.state;
      const op=precommit(this);
      if (op.type!=='push' && op.type!=='replace') throw exception('InvalidStateError');
      let target;
      try { target=new URL(url,baseURL()); } catch { throw exception('SyntaxError'); }
      if (!canRewriteHistoryUrl(new URL(timeline.current().url),target)) throw exception('SecurityError');
      const dest=destinations.get(op.record.destination);
      if (history!=='auto') op.type=op.record.navigationType=history;
      if (state!==undefined) dest.state=op.state=timeline.serialize(state);
      dest.url=op.url=target.href;
      if (info!==undefined) op.record.info=info;
    }
  }
  expose(NavigationPrecommitController,[]);

  // Return true if the navigation is handled locally (including cancel),
  // false if the embedder should perform a regular document request.
  function start(op) {
    if (!active()) return false;
    abort();
    if (!active()) return true;
    const {url,type,entry,pair,info,source,downloadRequest}=op;
    const current=timeline.current().url;
    const crossTraversal=type==='traverse'&&!op.sameDocument;
    const canIntercept=!crossTraversal && canRewriteHistoryUrl(new URL(current),new URL(url));
    const cancelable=type!=='traverse'||isTop&&!crossTraversal;
    op.controller=new AbortController();
    op.event=new NavigateEvent('navigate',{
      navigationType:type,canIntercept,cancelable,destination:destination(op),info,
      signal:controllerSignal(op.controller),sourceElement:source ? realm.wrap(source) : null,
      downloadRequest,formData:op.formData,userInitiated:op.userInitiated,
      hashChange:!op.classicChange && op.sameDocument && url!==current && url.split('#',1)[0]===current.split('#',1)[0],
    });
    op.record=events.get(op.event);
    op.focus=focus();
    op.position=position();
    op.record.doScroll=automatic=>{
      op.record.phase='scrolled';
      if (op.type==='traverse' && automatic) {
        const now=position();
        // An intercept handler may have deliberately moved the viewport.
        if (timeline.restoration==='manual' || now.x!==op.position.x || now.y!==op.position.y) return;
      }
      scroll(op.url,op.entry?.scroll);
    };
    ongoing=op;
    const proceed=fire(op.event);
    if (ongoing!==op) return true;
    if (!active()) { abort(); return true; }
    if (!proceed) {
      if (type==='traverse') consumeHistory();
      abort();
      return true;
    }
    if (op.record.phase==='intercepted') beginTransition(op);
    else if (!op.sameDocument) return false;
    if (op.record.precommit.length) {
      const control=new NavigationPrecommitController(token);
      controllers.set(control,op);
      waitFor(op.record.precommit,[control],()=>commit(op),reason=>fail(op,reason));
    } else commit(op);
    return true;
  }
  const observing=()=>(ongoing!==null || listening) && active();
  timeline.changed=changed;
  timeline.onClassic=(url,push,classic)=>{
    const type=push?'push':'replace';
    if (!observing()) { timeline.commit(type,url,{classic}); return; }
    start({url,type,classic,classicChange:true,sameDocument:true});
  };
  function traverseEntry(entry,pair,info) {
    const sameDocument=timeline.sameDocument(entry);
    if (!sameDocument) {
      beforeUnload();
      if (!active()) { reject(pair,exception('AbortError')); return; }
    }
    if (!start({url:entry.url,type:'traverse',sameDocument,entry,state:entry.state,pair,info}) && !sameDocument)
      navigate(entry.url,{type:'traverse',key:key(entry)});
  }
  timeline.onTraverse=(entry,delta)=>{
    if (observing() || !timeline.sameDocument(entry)) { traverseEntry(entry); return true; }
    const previous=timeline.current();
    timeline.commit('traverse',entry.url,{delta});
    pop(timeline.read('state'),previous.url,entry.url);
    return true;
  };
  function request(url,options={}) {
    if (url.startsWith('javascript:')) return false;
    if (!observing() && !(options.type==='replace' && url.includes('#') && active())) return false;
    const type=options.type ?? (timeline.current().url===url?'replace':'push');
    const op={...forURL(url,type),...options};
    if (options.postEntries) op.formData=formData.fromEntries(options.postEntries);
    if (options.downloadRequest!=null || options.formData) op.sameDocument=false;
    return start(op);
  }
  // Local iframe commits create a new realm. Copy the private timeline only,
  // never EventTargets, callbacks or objects from the departing global.
  function nextHistory(url,options={},policy) {
    if (!active()) return null;
    const type=options.type??(url===timeline.current().url?'replace':'push');
    const entries=timeline.entries.map(entry=>({...entry}));
    let index=timeline.index;
    const from=entries[index];
    for (const entry of entries) if (entry.doc===from.doc)
      entry.censored=policy==='no-referrer' || policy==='origin';
    if (type==='traverse') {
      index=entries.findIndex(entry=>entry.key===options.key);
      if (index<0) return null;
      entries[index].url=url;
    } else if (type==='reload') {
      from.url=url;
      if ('state' in options) from.state=options.state;
    } else {
      const entry={url,doc:{},classic:null,state:options.state};
      if (type==='replace') {
        entry.key=key(from);
        entries[index]=entry;
      } else {
        entries.splice(++index,entries.length,entry);
      }
    }
    return {type,entries,from,index,origin};
  }
  return {request,abort,dispose,nextHistory,interfaces:{Navigation, navigation, NavigationActivation, NavigationTransition,
    NavigationDestination, NavigationHistoryEntry, NavigationCurrentEntryChangeEvent, NavigateEvent,
    NavigationPrecommitController}};
}
