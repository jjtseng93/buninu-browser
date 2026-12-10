import {types} from 'node:util';

const syntaxPrototype = SyntaxError.prototype;
const enteredName = '$buninu$scriptEntered';

// Distinguish engine compilation failures from exceptions raised by evaluated
// author code. Testing only the thrown value's type would also replace author
// SyntaxErrors (including errors borrowed from another document).
export function createScriptEvaluator(compartment, page) {
  const SyntaxError = page.SyntaxError;
  let active = null;
  Object.defineProperty(page, enteredName, {value:() => {
    if (active) active.entered = true;
  }});
  return (source, options) => {
    const previous = active, state = {entered:false};
    active = state;
    // The expression completes with undefined, preserving empty eval results.
    // Keep a hashbang at the start of its source. Strictness is supplied by the
    // prepared script's evaluator options, independently of this prefix.
    const hashbangEnd = source.startsWith('#!') ? source.indexOf('\n') : -1;
    const code = source.startsWith('#!')
      ? hashbangEnd < 0 ? `${source}\n${enteredName}();`
        : `${source.slice(0, hashbangEnd + 1)}${enteredName}();${source.slice(hashbangEnd + 1)}`
      : `${enteredName}();${source}`;
    try {
      return compartment.evaluate(code, options);
    } catch (error) {
      // Native classification and prototype lookup do not inspect author
      // properties; runtime errors never enter this translation path.
      if (!state.entered && types.isNativeError(error) && Object.getPrototypeOf(error) === syntaxPrototype)
        throw new SyntaxError(error.message);
      throw error;
    } finally {
      active = previous;
    }
  };
}
