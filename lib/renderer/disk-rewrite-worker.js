import { prepareClassicScript } from "./prepared-script-cache.js";
import { encodeScriptTransfer } from "./script-transport.js";
import {readFileSync} from "node:fs";
import {prepareModuleSource} from "./module-preparation.js";
import {escapeSesHtmlComments, needsSesSourceEscape, rewriteClassicScriptSource} from "./script-rewrite.js";
import { prepareDiskCached, scriptCacheDirectory, scriptCacheVersion } from "./script-disk-cache.js";

const directory = scriptCacheDirectory();
const version = scriptCacheVersion();
let moduleVersion;
function moduleCacheVersion() {
  const hash = new Bun.CryptoHasher("sha256").update("ses-module-v1").update(version);
  for (const file of ["./module-preparation.js", "./module-transform.js"])
    hash.update(readFileSync(new URL(file, import.meta.url)));
  return hash.digest("hex");
}

self.onmessage = ({data:{id, source, options}}) => {
  const started = performance.now();
  let replied = false;
  function reply(prepared, cache) {
    const encoded = encodeScriptTransfer(prepared, options?.module ? source : null);
    const result = {prepared:encoded, cache, ms:Math.round(performance.now() - started)};
    // A packed hit owns the file read buffer. Transfer the view with its
    // header offset intact, just like the dedicated buffer on a UTF-8 miss.
    const packed = encoded.packed;
    if (packed && encoded.source) self.postMessage({id, result}, [packed.buffer, encoded.source.packed.buffer]);
    else if (packed) self.postMessage({id, result}, [packed.buffer]);
    else self.postMessage({id, result});
    replied = true;
  }
  try {
    if (options?.module) {
      moduleVersion ??= moduleCacheVersion();
      const entry = prepareDiskCached(source, directory, moduleVersion, text => {
        const result = prepareModuleSource(text, "ses");
        const escaped = escapeSesHtmlComments(result.code);
        // Keep the realm's normal evaluator. Store normalized code only when
        // its mandatory escape pass will return that exact string unchanged.
        if (!needsSesSourceEscape(escaped)) result.code = escaped;
        reply(result, "module miss");
        return {code:JSON.stringify(result), parsed:true, strict:true};
      });
      if (!replied) {
        const result = JSON.parse(entry.code);
        if (typeof result?.code !== "string" || !Array.isArray(result.requests) ||
            !result.requests.every(request => typeof request?.specifier === "string" &&
              (request.type === null || typeof request.type === "string"))) throw Error("Invalid cached module");
        reply(result, "module hit");
      }
      return;
    }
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
