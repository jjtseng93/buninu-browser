import {geometryNumber} from './geometry-number.js';

const valueOf = Number.prototype.valueOf;
const operations = ['valueOf', 'toString', 'toFixed', 'toExponential', 'toPrecision']
  .map(name => [name, Number.prototype[name]]);

export function installNumberMethods(prototype, {TypeError, RangeError}) {
  const fail = message => { throw new TypeError(message); };
  for (const [name, operation] of operations) {
    const method = {[name](...args) {
      let value;
      // Native slot validation never invokes receiver properties or proxy
      // traps. It precedes conversion of radix/fractionDigits/precision.
      try { value = Reflect.apply(valueOf, this, []); }
      catch (error) { throw new TypeError(error.message); }
      if (name === 'valueOf') return value;
      // Author getters and conversion hooks run outside the native catch, so
      // their exceptions retain both identity and originating realm.
      const argument = args[0] === undefined ? undefined : geometryNumber(args[0], fail);
      try { return Reflect.apply(operation, value, [argument]); }
      catch (error) {
        // Only numbers/undefined reach the native formatting operation. Its
        // own range checks cannot invoke author code, including for NaN/Inf.
        throw new RangeError(error.message);
      }
    }}[name];
    Object.defineProperty(method, 'length', {value:operation.length, configurable:true});
    Object.defineProperty(prototype, name, {value:method, writable:true, configurable:true});
  }
}
