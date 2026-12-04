// Literal source prevents Bun from folding host typeof/global checks.
export const source = `(async () => {
  const IntrinsicTypeError = TypeError;
  const errors = [], authors = [], poisoned = [];
  const wrong = [
    ['symbol', () => Symbol('number')],
    ['bigint', () => 1n],
    ['boxed-bigint', () => Object(1n)],
    ['boxed-symbol', () => Object(Symbol('number'))],
    ['exotic-object', () => ({[Symbol.toPrimitive]() {return {};}})],
    ['exotic-noncallable', () => ({[Symbol.toPrimitive]: 3})],
    ['ordinary-object', () => ({valueOf() {return {};}, toString() {return {};}})],
  ];
  let constructorReads = 0;
  const exercise = (name, call) => {
    for (const [kind, make] of wrong) {
      let local = false;
      try {call(make());} catch (error) {
        local = error.constructor === IntrinsicTypeError && Object.getPrototypeOf(error) === IntrinsicTypeError.prototype;
      }
      errors.push([name, kind, local]);
    }
    for (const sentinel of [undefined, null, 0, {}]) {
      let exact = false;
      try {call({[Symbol.toPrimitive]() {throw sentinel;}});} catch (error) {exact = error === sentinel;}
      authors.push([name, exact]);
    }
    const original = Object.getOwnPropertyDescriptor(globalThis, 'TypeError');
    let local = false;
    try {
      Object.defineProperty(globalThis, 'TypeError', {configurable: true,
        get() {constructorReads++; throw 'author TypeError global';}});
      try {call(Object(1n));} catch (error) {
        local = error.constructor === IntrinsicTypeError && Object.getPrototypeOf(error) === IntrinsicTypeError.prototype;
      }
    } finally {Object.defineProperty(globalThis, 'TypeError', original);}
    poisoned.push([name, local]);
  };
  const read = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const name = 'number-boundary-' + crypto.randomUUID();
  exercise('factory.open', value => indexedDB.open(name + '-invalid', value));
  const versionTooLarge = await new Promise(resolve => {
    try {
      const request = indexedDB.open(name + '-too-large', 2**53);
      // Before-control may return a request: abort and settle it, never count
      // an asynchronous backend rejection as the required synchronous error.
      request.onupgradeneeded = () => request.transaction.abort();
      request.onsuccess = () => {request.result.close();resolve(false);};
      request.onerror = event => {event.preventDefault();resolve(false);};
    } catch (error) {resolve(error.constructor === IntrinsicTypeError && Object.getPrototypeOf(error) === IntrinsicTypeError.prototype);}
  });
  const maximum = await read(indexedDB.open(name + '-maximum', Number.MAX_SAFE_INTEGER));
  const maximumVersion = maximum.version;maximum.close();
  const opening = indexedDB.open(name);
  opening.onupgradeneeded = () => {
    const store = opening.result.createObjectStore('s');
    store.createIndex('byN', 'n');store.put({n:1}, 1);store.put({n:2}, 2);
  };
  let db;
  try {
    db = await read(opening);
    const tx = db.transaction('s'), store = tx.objectStore('s'), index = store.index('byN');
    for (const [prefix, object] of [['store',store],['index',index]]) {
      exercise(prefix + '.getAll', value => object.getAll(null, value));
      exercise(prefix + '.getAllKeys', value => object.getAllKeys(null, value));
      exercise(prefix + '.getAllRecords', value => object.getAllRecords({count:value}));
    }
    const names = db.objectStoreNames;
    exercise('names.item', value => names.item(value));
    const hints = [], ordinary = [];
    const converted = read(store.getAll(null, {[Symbol.toPrimitive](hint) {hints.push(hint);return '1.9';}}));
    const fallback = read(store.getAll(null, {valueOf() {ordinary.push('valueOf');return {};},toString() {ordinary.push('toString');return '1.9';}}));
    const wrappedIndex = names.item('4294967296');
    const cursorResult = new Promise((resolve, reject) => {
      const request = store.openCursor();let advanced = false;
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (advanced) {resolve(cursor.key);return;}
          exercise('cursor.advance', value => cursor.advance(value));
          advanced = true;cursor.advance('1.9');
        } catch (error) {reject(error);}
      };
    });
    const values = await Promise.all([converted, fallback, cursorResult]);
    return {errors,authors,poisoned,constructorReads,hints,ordinary,wrappedIndex,versionTooLarge,maximumVersion,
      converted:values[0].map(value=>value.n),fallback:values[1].map(value=>value.n),cursorKey:values[2]};
  } finally {db?.close();}
})()`;
const methods = ['factory.open','store.getAll','store.getAllKeys','store.getAllRecords','index.getAll','index.getAllKeys','index.getAllRecords','names.item','cursor.advance'];
const kinds = ['symbol','bigint','boxed-bigint','boxed-symbol','exotic-object','exotic-noncallable','ordinary-object'];
export const expected = {
  errors: methods.flatMap(name=>kinds.map(kind=>[name,kind,true])),
  authors: methods.flatMap(name=>Array.from({length:4},()=>[name,true])),
  poisoned: methods.map(name=>[name,true]),
  constructorReads:0,hints:['number'],ordinary:['valueOf','toString'],wrappedIndex:'s',
  converted:[1],fallback:[1],cursorKey:2,versionTooLarge:true,maximumVersion:9007199254740991,
};
