import {types} from 'node:util';
import {Parser} from './source-imports.js';

const syntaxPrototype = SyntaxError.prototype;
const enteredName = '$buninu$scriptEntered';

function prefixSource(source, prefix) {
  if (!source.startsWith('#!')) return prefix + source;
  const end = source.indexOf('\n');
  return end < 0 ? source + '\n' + prefix
    : source.slice(0, end + 1) + prefix + source.slice(end + 1);
}

function compilationMessage(error, source, options) {
  // Use the same grammar front end as script preparation to identify a
  // lexical failure. A generic backend "Unexpected EOF" also describes many
  // other errors, so its text alone cannot identify an unterminated string.
  try {
    Parser.parse(options?.__sloppyCode__ ? source : prefixSource(source, '"use strict";'),
      {ecmaVersion:'latest', sourceType:'script', allowHashBang:true});
  } catch (failure) {
    if (failure.message.startsWith('Unterminated string constant')) return 'Invalid or unexpected token';
  }
  return error.message;
}

// Distinguish engine compilation failures from exceptions raised by evaluated
// author code. Testing only the thrown value's type would also replace author
// SyntaxErrors (including errors borrowed from another document).
export function createScriptEvaluator(compartment, page, lexicals) {
  const SyntaxError = page.SyntaxError;
  let active = null;
  Object.defineProperty(page, enteredName, {value:() => {
    if (active) active.entered = true;
  }});
  const names = Object.create(null);
  const vars = new Set();
  const conflict = name => { throw new SyntaxError(`Identifier '${name}' has already been declared`); };
  function declare(entries, globals) {
    // Validate the whole script before publishing any of its declarations.
    // Indirect eval has its own lexical environment, but sloppy vars escape.
    const publish = active?.publish;
    if (publish) for (const [name] of entries) {
      if (vars.has(name) || Object.hasOwn(lexicals,name) ||
          Object.getOwnPropertyDescriptor(page,name)?.configurable === false) conflict(name);
    }
    for (const name of globals) if (Object.hasOwn(lexicals,name)) conflict(name);
    if (publish) for (const [name, get, set] of entries) {
      Object.defineProperty(lexicals,name,{get,set});
      Object.defineProperty(names,name,{value:get});
    }
    for (const name of globals) {
      if (publish) vars.add(name);
      if (!(name in page)) Object.defineProperty(page,name,{
        value:undefined,writable:true,configurable:true,enumerable:true,
      });
    }
  }
  Object.defineProperties(lexicals,{
    $buninu$names:{value:names},
    $buninu$declare:{value:declare},
  });
  return (source, options, suffix = "", publish = false) => {
    const previous = active, state = {entered:false,publish};
    active = state;
    // The expression completes with undefined, preserving empty eval results.
    // Keep a hashbang at the start of its source. Strictness is supplied by the
    // prepared script's evaluator options, independently of this prefix.
    // Inspect the original hashbang before appending the source URL. Probing
    // the concatenation would flatten a large script twice in JavaScriptCore.
    const code = prefixSource(source, `${enteredName}();`) + suffix;
    try {
      return compartment.evaluate(code, options);
    } catch (error) {
      // Native classification and prototype lookup do not inspect author
      // properties; runtime errors never enter this translation path.
      if (!state.entered && types.isNativeError(error) && Object.getPrototypeOf(error) === syntaxPrototype)
        throw new SyntaxError(compilationMessage(error, source + suffix, options));
      throw error;
    } finally {
      active = previous;
    }
  };
}
