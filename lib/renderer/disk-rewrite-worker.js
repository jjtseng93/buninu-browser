import { prepareClassicScript } from "./prepared-script-cache.js";
import {rewriteClassicScriptSource} from "./script-rewrite.js";
import { prepareDiskCached, scriptCacheDirectory, scriptCacheVersion } from "./script-disk-cache.js";

const directory = scriptCacheDirectory();
const version = scriptCacheVersion();
self.onmessage = ({data:{id, source, options}}) => {
  const started = performance.now();
  let replied = false;
  function reply(prepared, cache) {
    self.postMessage({id, result:{prepared, cache, ms:Math.round(performance.now() - started)}});
    replied = true;
  }
  try {
    const prepare = text => {
      const result = prepareClassicScript(text);
      reply(result, "miss");
      return result;
    };
    const prepared = prepareDiskCached(source, directory, version, prepare, undefined, {
      partition: options?.variantPartition,
      prepare(text, spans) {
        const {code, parsed, strict} = rewriteClassicScriptSource(text, true, spans);
        const result = {code, parsed, strict};
        reply(result, "miss");
        return result;
      },
      reused(result) { reply(result, "variant hit"); },
    }, true);
    if (!replied) reply(prepared, "hit");
  } catch (error) {
    if (!replied) self.postMessage({id, error:String(error?.message ?? error)});
  }
};
self.postMessage({type:"ready"});
