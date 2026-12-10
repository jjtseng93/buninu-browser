// Trusted browser-side coordinator. Renderer payloads cannot choose a storage
// origin, profile, client ID, or another client's request handles.
export class WebLockService {
  #origins = new Map();
  bind(origin, emit) {
    if (origin === 'null') throw new DOMException('Opaque origin','SecurityError');
    let manager = this.#origins.get(origin);
    if (!manager) this.#origins.set(origin, manager = {clients:new Set(), held:new Set(), queues:new Map()});
    const requests = new Map(), clientId = crypto.randomUUID();
    let closed = false;
    const send = event => {
      try {Promise.resolve(emit(event)).catch(()=>endpoint.close());}
      catch {endpoint.close();}
    };
    const grant = record => {
      record.held = true;manager.held.add(record);
      record.send({type:'grant',request:record.id,name:record.name,mode:record.mode,available:true});
    };
    const process = name => {
      const queue = manager.queues.get(name);
      if (!queue) return;
      while (queue.length) {
        const next = queue[0];
        if ([...manager.held].some(lock=>lock.name===name && (lock.mode==='exclusive'||next.mode==='exclusive'))) break;
        queue.shift();grant(next);
      }
      if (!queue.length) manager.queues.delete(name);
    };
    const remove = record => {
      manager.held.delete(record);record.requests.delete(record.id);
      const queue = manager.queues.get(record.name), index = queue?.indexOf(record) ?? -1;
      if (index >= 0) queue.splice(index,1);
      record.held = false;
    };
    const endpoint = {
      handle(payload) {
        if (closed) throw new DOMException('Lock client closed','InvalidStateError');
        const {action,request:id} = payload ?? {};
        if (action === 'query') {
          const info = lock => ({name:lock.name,mode:lock.mode,clientId:lock.clientId});
          return {held:[...manager.held].map(info),pending:[...manager.queues.values()].flat().map(info)};
        }
        if (!Number.isSafeInteger(id) || id < 1) throw new TypeError('Invalid lock request');
        if (action === 'release' || action === 'abort') {
          const record = requests.get(id);
          if (record) {remove(record);process(record.name);}
          return null;
        }
        if (action !== 'request') throw new TypeError('Unknown lock operation');
        const {name,mode,ifAvailable,steal} = payload;
        if (requests.has(id) || typeof name !== 'string' || name.startsWith('-')
          || !['shared','exclusive'].includes(mode) || typeof ifAvailable !== 'boolean'
          || typeof steal !== 'boolean' || steal && (ifAvailable || mode !== 'exclusive'))
          throw new TypeError('Invalid lock request');
        const record = {id,name,mode,clientId,requests,send,held:false};
        requests.set(id,record);
        let queue = manager.queues.get(name);
        if (!queue) manager.queues.set(name,queue=[]);
        if (steal) {
          for (const old of [...manager.held]) if (old.name === name) {
            remove(old);old.send({type:'stolen',request:old.id});
          }
          queue.unshift(record);
        } else if (ifAvailable && (queue.length || [...manager.held].some(lock=>lock.name===name
          && (mode==='exclusive'||lock.mode==='exclusive')))) {
          requests.delete(id);
          if (!queue.length) manager.queues.delete(name);
          send({type:'grant',request:id,name,mode,available:false});
          return null;
        } else queue.push(record);
        process(name);
        return null;
      },
      close: () => {
        if (closed) return;
        closed = true;
        const names = new Set();
        for (const record of requests.values()) {names.add(record.name);remove(record);}
        for (const name of names) process(name);
        manager.clients.delete(endpoint);
        if (!manager.clients.size) this.#origins.delete(origin);
      },
    };
    manager.clients.add(endpoint);
    return endpoint;
  }
}
