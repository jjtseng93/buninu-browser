import {engineGlobal} from './engine-globals.js';
import {encodingString} from './encoding-string.js';
import {syncNetwork} from './sync-network.js';
import {xhrBody} from './xhr-body.js';
import {xhrByteString,xhrUSVString} from './xhr-request.js';
import {xhrOverrideMimeType,xhrResponseMetadata,xhrResponseBlob,decodeXHRResponse} from './xhr-response.js';
import {isXMLMimeType} from './xhr-document.js';
import {isHTTPToken,isForbiddenMethod,normalizeMethod,normalizeHeaderValue,isHeaderValue,isForbiddenRequestHeader} from '../network/http-values.js';
const HostHeaders=globalThis.Headers,AbortController=globalThis.AbortController;

const requestBindings = new WeakMap();

/** Shared XHR algorithm, with Window-only document support
 * injected by its caller. Worker cancellation never dispatches new events. */
export function createXMLHttpRequest({global=()=>globalThis,eventTargets,Event,progressEvent,pageFetch,baseUrl,parseURL=value=>new URL(value,baseUrl()),
  syncTransport=null,syncOptions,acceptCookies,pause=call=>call(),
  schedule,cancel,runTask,blobs,nodeOf=()=>null,serializeDocument=null,parseDocument=null,isAlive=()=>true}) {
  let captured=null,disposed=false;
  const intrinsics=()=>captured??global();
  const isDisposed=()=>disposed||!isAlive();
  const pending=new Set();
  const parseJSON=text=>{try{return (captured?.parseJSON??global().JSON.parse)(text);}catch{return null;}};
  function XMLHttpRequestEventTarget() { throw new (intrinsics().TypeError)('Illegal constructor'); }
  XMLHttpRequestEventTarget.prototype = Object.create(eventTargets.EventTarget.prototype,
    {constructor:{value:XMLHttpRequestEventTarget,writable:true,configurable:true}});
  function XMLHttpRequestUpload() { throw new (intrinsics().TypeError)('Illegal constructor'); }
  XMLHttpRequestUpload.prototype = Object.create(XMLHttpRequestEventTarget.prototype,
    {constructor:{value:XMLHttpRequestUpload,writable:true,configurable:true}});
  for (const type of ['loadstart', 'progress', 'abort', 'error', 'load', 'timeout', 'loadend'])
    eventTargets.defineHandler(XMLHttpRequestEventTarget.prototype, type);

  function XMLHttpRequest() {
    if (!new.target) throw new (intrinsics().TypeError)("Constructor XMLHttpRequest requires 'new'");
    const typeError = message => new (intrinsics().TypeError)(message);
    const upload = Reflect.construct(eventTargets.EventTarget, [], XMLHttpRequestUpload);
    const xhr = Reflect.construct(eventTargets.EventTarget, [], new.target);
    let requestHeaders = new (engineGlobal("Headers"))();
    let method = "GET", synchronous=false, timeout=0, withCredentials=false;
    let url = null;
    let response = null;
    let active = null, generation = 0, sent = false, state = 0;
    let responseType = "", responseValue = null, responseText = "";
    let responseBytes = null, responseMetadata = null, documentResponse;
    let mimeOverride = null;
    const info = {
      status:0, statusText:"", responseURL:"",
      get readyState() { return state; },
      get responseType() { return responseType; },
      set responseType(value) {
        value = encodingString(value, (_name, message) => new (intrinsics().TypeError)(message));
        // WebIDL enum assignment ignores an unknown string, even in DONE.
        if (!["", "text", "json", "arraybuffer", "blob", "document"].includes(value)) return;
        if (!parseDocument && value === 'document') return;
        if (state === 3 || state === 4) throw new (intrinsics().DOMException)('Cannot change responseType while LOADING or DONE.', 'InvalidStateError');
        if(synchronous&&parseDocument)throw new (intrinsics().DOMException)('Synchronous Window requests require the default response type','InvalidAccessError');
        responseType = value;
      },
      get response() {
        if (responseType === "" || responseType === "text") return state === 3 || state === 4 ? responseText : "";
        if (state !== 4) return null;
        return responseType === "document" ? getDocumentResponse() : responseValue;
      },
      get responseText() {
        if (responseType !== "" && responseType !== "text") throw new (intrinsics().DOMException)('responseText requires a text responseType.', 'InvalidStateError');
        return state === 3 || state === 4 ? responseText : "";
      },
      get responseXML() {
        if (responseType !== "" && responseType !== "document") throw new (intrinsics().DOMException)('responseXML requires an XML/document responseType.', 'InvalidStateError');
        return state === 4 ? getDocumentResponse() : null;
      },
      get timeout(){return timeout},
      set timeout(value){
        const milliseconds=+value>>>0;
        if(synchronous&&parseDocument)throw new (intrinsics().DOMException)('Synchronous Window requests cannot set timeout','InvalidAccessError');
        timeout=milliseconds;
      },
      get withCredentials(){return withCredentials},
      set withCredentials(value){
        if(state>1||sent)throw new (intrinsics().DOMException)('Request already sent','InvalidStateError');
        withCredentials=Boolean(value);
      },
      get upload() { return upload; },
      open(requestMethod, requestUrl, async, username = null, password = null) {
        if (arguments.length < 2) throw typeError('open requires a method and URL');
        requestMethod = xhrByteString(requestMethod, typeError);
        requestUrl = xhrUSVString(requestUrl, typeError);
        async = arguments.length<3||Boolean(async);
        username = username == null ? null : xhrUSVString(username, typeError);
        password = password == null ? null : xhrUSVString(password, typeError);
        if (!isHTTPToken(requestMethod)) throw new (intrinsics().DOMException)('Invalid HTTP method', 'SyntaxError');
        if (isForbiddenMethod(requestMethod)) throw new (intrinsics().DOMException)('Forbidden HTTP method', 'SecurityError');
        const nextMethod = normalizeMethod(requestMethod);
        let parsedUrl;
        try { parsedUrl = parseURL(requestUrl); }
        catch { throw new (intrinsics().DOMException)('Invalid request URL', 'SyntaxError'); }
        if (username !== null) parsedUrl.username = username;
        if (password !== null) parsedUrl.password = password;
        const nextUrl = parsedUrl.href;
        if (!async && parseDocument && (timeout!==0||responseType!==""))
          throw new (intrinsics().DOMException)("Invalid synchronous Window request options","InvalidAccessError");
        synchronous=!async;
        generation++;
        active?.cancelTimer();
        active?.controller.abort();
        active = null;
        sent = false;
        resetResponse();
        requestHeaders = new (engineGlobal("Headers"))();
        method = nextMethod;
        url = nextUrl;
        if (state !== 1) setState(1, fireSync);
      },
      setRequestHeader(name, value) {
        if (arguments.length < 2) throw typeError('setRequestHeader requires a name and value');
        name = xhrByteString(name, typeError);
        value = xhrByteString(value, typeError);
        if (state !== 1 || sent) throw new (intrinsics().DOMException)('Request headers require OPENED before send().', 'InvalidStateError');
        value = normalizeHeaderValue(value);
        if (!isHTTPToken(name) || !isHeaderValue(value)) throw new (intrinsics().DOMException)('Invalid HTTP header', 'SyntaxError');
        if (!isForbiddenRequestHeader(name, value)) requestHeaders.append(name, value);
      },
      getResponseHeader(name) {
        if (!arguments.length) throw typeError('getResponseHeader requires a name');
        name = xhrByteString(name, typeError);
        return response && isHTTPToken(name) ? HostHeaders.prototype.get.call(response.headers, name) : null;
      },
      getAllResponseHeaders() {
        if (!response) return "";
        return [...response.headers].map(([name, value]) => `${name}: ${value}\r\n`).join("");
      },
      overrideMimeType(type) {
        if (!arguments.length) throw new (intrinsics().TypeError)('overrideMimeType requires a MIME type');
        const value = encodingString(type, (_name, message) => new (intrinsics().TypeError)(message));
        if (state === 3 || state === 4) throw new (intrinsics().DOMException)('Cannot override MIME type while LOADING or DONE.', 'InvalidStateError');
        mimeOverride = xhrOverrideMimeType(value);
      },
      abort() {
        const request = active;
        request?.controller.abort();
        if (request && ((state === 1 && sent) || state === 2 || state === 3)) finishError(request, 'abort', fireSync);
        // The abort event may reopen/send on this same object. Do not clear
        // that new request when the old abort's synchronous events return.
        if (state === 4) { state = 0; resetResponse(); }
      },
      send(body = null) {
        const node = nodeOf(body);
        let prepared = xhrBody(body, {
          document:node?.nodeType === 9 ? node : null,
          serialize:serializeDocument,
          error:(_name, message) => new (intrinsics().TypeError)(message),
        });
        // BodyInit's string conversion can call open()/send() itself. The
        // operation's state check and GET/HEAD rule use that resulting state.
        if (state !== 1 || sent) throw new (intrinsics().DOMException)("The object's state must be OPENED and send() not yet invoked.", "InvalidStateError");
        if (['GET', 'HEAD'].includes(method)) prepared = {body:null, length:0, type:null};
        const request = {generation, controller:new AbortController(), cancelTimer() {},
          uploadComplete:prepared.body === null, uploadListener:eventTargets.hasListeners(upload), total:prepared.length};
        active = request;
        sent = true;
        const requestMethod = method, requestUrl = url, headers = requestHeaders;
        if (prepared.type && !headers.has('content-type')) headers.set('content-type', prepared.type);
        if(synchronous)return sendSync(request,prepared.body);
        const timer = info.timeout > 0 ? schedule(() => {
          if (!current(request)) return;
          request.controller.abort();
          finishError(request, 'timeout');
        }, info.timeout, [], false) : null;
        pending.add(request);
        request.cancelTimer = () => { if (timer !== null) cancel(timer); pending.delete(request); };
        fireSync("loadstart");
        if (!current(request)) { request.cancelTimer(); return; }
        if (!request.uploadComplete && request.uploadListener) fireSync('loadstart', upload, 0, request.total);
        if (!current(request)) { request.cancelTimer(); return; }
        pageFetch(requestUrl, {
          method:requestMethod,
          headers,
          body: prepared.body,
          credentials: info.withCredentials ? "include" : "same-origin",
          signal: request.controller.signal,
        }, request.uploadListener ? event => {
          if (!current(request) || request.uploadComplete) return;
          if (event.done) request.uploadComplete = true;
          fire('progress', upload, event.loaded, request.total);
          if (event.done) {
            fire('load', upload, event.loaded, request.total);
            fire('loadend', upload, event.loaded, request.total);
          }
        } : null).then(async (result) => {
          if (!current(request)) return;
          response = result;
          info.status = result.status;
          info.statusText = result.statusText;
          info.responseURL = result.url;
          setState(2);
          if (!current(request)) return;
          setState(3);
          if (!current(request)) return;
          const bytes = await result.arrayBuffer();
          if (!current(request)) return;
          consume(result,bytes,requestMethod);
          request.cancelTimer();
          sent = false;
          // Once completion starts, its terminal events finish in order even
          // if a listener opens a new request. They never mutate its state.
          setState(4);
          fire("load");
          fire("loadend");
          if (current(request)) active = null;
        }).catch(() => {
          if (current(request)) finishError(request, request.controller.signal.aborted ? 'abort' : 'error');
        }).finally(() => request.cancelTimer());
      },
    };
    function consume(result,bytes,requestMethod){
      responseMetadata=xhrResponseMetadata(HostHeaders.prototype.get.call(result.headers,'content-type'),mimeOverride);
      const documentType=parseDocument&&(responseType==='document'||responseType===''&&isXMLMimeType(responseMetadata.essence));
      responseBytes=documentType&&requestMethod!=='HEAD'&&![204,205,304].includes(result.status)?bytes:null;
      const text=responseType==='arraybuffer'||responseType==='blob'||responseType==='document'
        ?'':decodeXHRResponse(bytes,responseType,responseMetadata);
      responseText=responseType===''||responseType==='text'?text:'';
      responseValue=responseType==='json'?parseJSON(text)
        :responseType==='arraybuffer'?bytes
          :responseType==='blob'?blobs.expose(xhrResponseBlob(bytes,responseMetadata)):null;
    }
    function sendSync(request,body){
      let loaded=0,total=0;
      try{
        const result=pause(()=>syncNetwork(syncTransport,{
          url,method,headers:[...requestHeaders],body,hasBody:body!==null,timeout,
          credentials:withCredentials?'include':'same-origin',uploadEvents:request.uploadListener,
        },syncOptions));
        if(result.cookieState)acceptCookies?.(result);
        response={url:result.url,status:result.status,headers:new HostHeaders(result.headers)};
        info.status=result.status;
        info.statusText=result.statusText;
        info.responseURL=result.url;
        loaded=result.body.byteLength;
        total=Number(response.headers.get('content-length'))||0;
        consume(response,result.body.buffer,method);
      }catch(error){
        state=4;
        active=null;
        sent=false;
        resetResponse();
        const name=error?.name==='TimeoutError'?'TimeoutError':'NetworkError';
        throw new (intrinsics().DOMException)('Synchronous XMLHttpRequest failed',name);
      }
      // A synchronous response has no progress steps or intermediate
      // states. Terminal listeners may immediately start another request.
      sent=false;
      active=null;
      setState(4,fireSync);
      fireSync('load',xhr,loaded,total);
      fireSync('loadend',xhr,loaded,total);
    }
    function current(request) {
      return !isDisposed() && active === request && generation === request.generation;
    }
    function resetResponse() {
      response = null;
      info.status = 0;
      info.statusText = '';
      info.responseURL = '';
      responseValue = null;
      responseText = '';
      responseBytes = responseMetadata = null;
      documentResponse = undefined;
    }
    function getDocumentResponse() {
      if (documentResponse !== undefined) return documentResponse;
      if (!response || responseBytes === null) return null;
      const bytes = responseBytes;
      // The cached DOM (including a failed/null parse) replaces its input
      // bytes. Ordinary text/JSON/blob requests never retain this extra view.
      responseBytes = null;
      documentResponse = parseDocument?.({bytes,responseType,metadata:responseMetadata,url:response.url||url}) ?? null;
      return documentResponse;
    }
    function finishError(request, type, dispatch = fire) {
      if (!current(request)) return;
      request.cancelTimer();
      sent = false;
      resetResponse();
      setState(4, dispatch);
      if (!request.uploadComplete) {
        request.uploadComplete = true;
        if (request.uploadListener) {
          dispatch(type, upload);
          dispatch('loadend', upload);
        }
      }
      dispatch(type);
      dispatch('loadend');
      if (current(request)) active = null;
    }
    function setState(value, dispatch = fire) {
      state = value;
      dispatch("readystatechange");
    }
    function fire(type, target, loaded, total) {
      runTask(() => fireSync(type, target, loaded, total));
    }
    // open(), send() and abort() dispatch their synchronous events inside
    // the caller, including when invoked from a native promise reaction.
    function fireSync(type, target = xhr, loaded = 0, total = 0) {
      if (isDisposed()) return;
      const event = type === 'readystatechange' ? new Event(type)
        : progressEvent(type, {loaded, total, lengthComputable:total > 0});
      eventTargets.dispatchTrusted(target, event);
    }
    requestBindings.set(xhr, info);
    return xhr;
  }
  Object.setPrototypeOf(XMLHttpRequest.prototype, XMLHttpRequestEventTarget.prototype);
  function binding(receiver) {
    const info = requestBindings.get(receiver);
    if (!info) throw new (intrinsics().TypeError)('Illegal invocation');
    return info;
  }
  const writableFields = ['responseType','timeout','withCredentials'];
  const fields = ['status','statusText','responseURL','readyState','response','responseText','upload',...writableFields];
  if (parseDocument) fields.push('responseXML');
  for (const field of fields) {
    const descriptor = {enumerable:true, configurable:true, get() { return binding(this)[field]; }};
    if (writableFields.includes(field)) descriptor.set = function(value) { binding(this)[field] = value; };
    Object.defineProperty(XMLHttpRequest.prototype, field, descriptor);
  }
  for (const [name,length] of Object.entries({open:2, setRequestHeader:2, getResponseHeader:1,
    getAllResponseHeaders:0, overrideMimeType:1, abort:0, send:0})) {
    const method = { [name](...args) { return binding(this)[name](...args); } }[name];
    Object.defineProperty(method, 'length', {value:length});
    Object.defineProperty(XMLHttpRequest.prototype, name, {value:method, enumerable:true, writable:true, configurable:true});
  }
  eventTargets.defineHandler(XMLHttpRequest.prototype, 'readystatechange');

  Object.setPrototypeOf(XMLHttpRequestEventTarget,eventTargets.EventTarget);
  Object.setPrototypeOf(XMLHttpRequestUpload,XMLHttpRequestEventTarget);
  Object.setPrototypeOf(XMLHttpRequest,XMLHttpRequestEventTarget);
  for(const [name,value] of Object.entries({UNSENT:0,OPENED:1,HEADERS_RECEIVED:2,LOADING:3,DONE:4})) {
    Object.defineProperty(XMLHttpRequest,name,{value,enumerable:true});
    Object.defineProperty(XMLHttpRequest.prototype,name,{value,enumerable:true});
  }
  return {
    interfaces:{XMLHttpRequest,XMLHttpRequestEventTarget,XMLHttpRequestUpload},
    initialize(scope){captured={TypeError:scope.TypeError,DOMException:scope.DOMException,parseJSON:scope.JSON.parse};},
    dispose(){if(disposed)return;disposed=true;for(const request of pending){request.cancelTimer();request.controller.abort();}pending.clear();},
  };
}
