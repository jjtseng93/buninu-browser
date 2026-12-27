import {parentPort} from 'node:worker_threads';
import {compileLocal} from './compile-local.js';
import {dependencyStamp} from './cache.js';

// Return source only. No component code, application bindings or DOM objects
// are evaluated in the compiler thread.
parentPort.on('message', ({id,href,options,track}) => {
  try {
    const dependencies = new Map();
    const program = compileLocal(href, options, track
      ? path => dependencies.set(path, dependencyStamp(path))
      : () => {});
    parentPort.postMessage({id,program,dependencies});
  } catch (error) {
    parentPort.postMessage({id,error:String(error.message ?? error)});
  }
});
