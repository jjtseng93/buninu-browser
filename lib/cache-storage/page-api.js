import {platformObject} from '../renderer/interfaces.js';
import {encodingString} from '../renderer/encoding-string.js';

export function createCacheStorage({global, origin, network, createScope, isAlive=()=>true}) {
  let disposed = false;
  const scopes = new Map();
  const typeError = message => new (global().TypeError)(message);
  const string = value => encodingString(value, (_name,message)=>typeError(message));
  function required(count, expected) {
    if (count < expected) throw typeError('Not enough arguments');
  }
  function options(value, storage = false) {
    if (value != null && typeof value !== 'object' && typeof value !== 'function')
      throw typeError('Cache options must be a dictionary');
    const result = {ignoreSearch:Boolean(value?.ignoreSearch), ignoreMethod:Boolean(value?.ignoreMethod), ignoreVary:Boolean(value?.ignoreVary)};
    if (storage && value?.cacheName !== undefined) result.cacheName = string(value.cacheName);
    return result;
  }
  function request(input, writing = false) {
    const result = network().snapshotRequest(input);
    if (writing && (result.method !== 'GET' || !['http:', 'https:'].includes(new URL(result.url).protocol)))
      throw typeError('Cache writes require an HTTP GET request');
    return result;
  }
  async function rpc(bucket,message) {
    if (disposed || !isAlive()) throw new (global().DOMException)('Cache scope closed','AbortError');
    if (origin() === 'null') throw new (global().DOMException)('Opaque origin cannot access CacheStorage','SecurityError');
    let scope=scopes.get(bucket);
    if(!scope){
      scope=createScope?.({origin:origin(),storage:'cache',bucket,transportError:(name,message)=>
        name==='TypeError'?typeError(message):new (global().DOMException)(message,name)});
      if(scope)scopes.set(bucket,scope);
    }
    if (!scope) throw new (global().DOMException)('CacheStorage transport unavailable','UnknownError');
    return scope.rpc(message);
  }
  function checkResponse(response, successful = false) {
    const metadata = network().responseMetadata(response);
    if (metadata.status === 206 || (successful && (metadata.status < 200 || metadata.status > 299))
      || new Headers(metadata.headers).get('vary')?.split(',').some(value=>value.trim()==='*'))
      throw typeError('Response cannot be cached');
  }
  async function addAll(bucket,handle,inputs) {
    if (inputs == null || typeof inputs[Symbol.iterator] !== 'function')
      throw typeError('Requests must be a sequence');
    // Keep the live request for Fetch (including abort signal and integrity).
    // Only the serializable key belongs in storage. Validate the whole
    // sequence before starting I/O or consuming an invalid request's body.
    const context = network();
    const requests = Array.from(inputs, input=>{
      const source = context.cacheInput(input);
      return {item:request(source, true), source};
    });
    const entries = await Promise.all(requests.map(async ({item,source}) => {
      const response = await context.fetch(source);
      checkResponse(response, true);
      return {request:item, response:await network().snapshotResponse(response)};
    }));
    await rpc(bucket,{action:'put', cache:handle, entries});
  }
  const cacheMembers = {
    async match(input, query = undefined) {
      required(arguments.length, 1);
      const matches = await rpc(this.bucket,{action:'match-all',cache:this.handle,request:request(input),options:options(query)});
      return matches.length ? network().restoreResponse(matches[0]) : undefined;
    },
    async matchAll(input = undefined, query = undefined) {
      const matches = await rpc(this.bucket,{action:'match-all',cache:this.handle,
        request:input===undefined?null:request(input),options:options(query)});
      return Object.freeze(matches.map(network().restoreResponse));
    },
    async put(input, response) {
      required(arguments.length, 2);
      const prepared = request(input, true);
      checkResponse(response);
      const data = await network().snapshotResponse(response);
      await rpc(this.bucket,{action:'put',cache:this.handle,entries:[{request:prepared,response:data}]});
    },
    async add(input) {
      required(arguments.length, 1);
      await addAll(this.bucket,this.handle, [input]);
    },
    async addAll(inputs) {
      required(arguments.length, 1);
      await addAll(this.bucket,this.handle, inputs);
    },
    async delete(input, query = undefined) {
      required(arguments.length, 1);
      return rpc(this.bucket,{action:'delete',cache:this.handle,request:request(input),options:options(query)});
    },
    async keys(input = undefined, query = undefined) {
      const requests = await rpc(this.bucket,{action:'keys',cache:this.handle,
        request:input===undefined?null:request(input),options:options(query)});
      return Object.freeze(requests.map(network().restoreRequest));
    },
  };
  const cache = platformObject('Cache', cacheMembers, {promiseOperations:Object.keys(cacheMembers)});
  const storageMembers = {
    async open(name) {
      required(arguments.length, 1);
      const handle = await rpc(this.bucket,{action:'open',name:string(name)});
      return cache.create({handle,bucket:this.bucket});
    },
    async has(name) {
      required(arguments.length, 1);
      return rpc(this.bucket,{action:'has',name:string(name)});
    },
    async delete(name) {
      required(arguments.length, 1);
      return rpc(this.bucket,{action:'storage-delete',name:string(name)});
    },
    async keys() { return rpc(this.bucket,{action:'storage-keys'}); },
    async match(input, query = undefined) {
      required(arguments.length, 1);
      const match = await rpc(this.bucket,{action:'storage-match',request:request(input),options:options(query,true)});
      return match ? network().restoreResponse(match) : undefined;
    },
  };
  const storage = platformObject('CacheStorage', storageMembers, {promiseOperations:Object.keys(storageMembers)});
  return {
    interfaces:{Cache:cache.Interface, CacheStorage:storage.Interface, caches:storage.instance},
    forBucket:bucket=>storage.create({bucket}),
    dispose() {disposed=true;for(const scope of scopes.values())scope.dispose();scopes.clear();},
  };
}
