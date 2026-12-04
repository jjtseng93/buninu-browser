// Literal page source: never stringify a Bun function (typeof require can fold).
export const source = `(() => {
  const IntrinsicReferenceError = ReferenceError;
  const errors = [];
  const capture = operation => {
    try { operation(); errors.push({threw: false}); }
    catch (error) { errors.push({
      threw: true,
      localConstructor: error.constructor === IntrinsicReferenceError,
      localPrototype: Object.getPrototypeOf(error) === IntrinsicReferenceError.prototype,
      name: error.name,
      message: error.message,
    }); }
  };
  capture(() => buninu_unresolved_reference_first);
  globalThis.buninu_reference_defined_undefined = undefined;
  globalThis.buninu_reference_defined_null = null;
  const defined = [buninu_reference_defined_undefined === undefined, buninu_reference_defined_null === null];
  const types = [typeof buninu_unresolved_reference_typeof];
  const sentinel = {};
  let constructorReads = 0;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'ReferenceError');
  try {
    Object.defineProperty(globalThis, 'ReferenceError', {configurable: true,
      get() { constructorReads++; throw sentinel; }});
    capture(() => buninu_unresolved_reference_again);
    types.push(typeof buninu_unresolved_reference_typeof_again);
  } finally { Object.defineProperty(globalThis, 'ReferenceError', original); }
  let authorException = false;
  Object.defineProperty(globalThis, 'buninu_reference_author_getter', {configurable: true,
    get() { throw sentinel; }});
  try { buninu_reference_author_getter; } catch (error) { authorException = error === sentinel; }
  let reflection;
  try { buninu_unresolved_reference_reflection; }
  catch (error) {
    const ErrorConstructor = Reflect.get(error, 'constructor');
    const FunctionConstructor = Reflect.get(ErrorConstructor, 'constructor');
    reflection = ErrorConstructor === IntrinsicReferenceError &&
      FunctionConstructor === Reflect.get(IntrinsicReferenceError, 'constructor');
  }
  delete globalThis.buninu_reference_defined_undefined;
  delete globalThis.buninu_reference_defined_null;
  delete globalThis.buninu_reference_author_getter;
  const hostGlobals = ['Bun', 'process', 'require'].map(name => typeof globalThis[name]);
  return {errors, defined, types, constructorReads, authorException, reflection, hostGlobals};
})()`;

export const expected = {
  errors: ['first', 'again'].map(suffix => ({
    threw: true,
    localConstructor: true,
    localPrototype: true,
    name: 'ReferenceError',
    message: `buninu_unresolved_reference_${suffix} is not defined`,
  })),
  defined: [true, true],
  types: ['undefined', 'undefined'],
  constructorReads: 0,
  authorException: true,
  reflection: true,
  hostGlobals: ['undefined', 'undefined', 'undefined'],
};
