export const SHARED_DECODER_FLAG = "--buninu-shared-decoder";

export async function compileDecoderModule() {
  const bytes = await Bun.file(new URL("../../vendor/wasmpeg/dist/cpu.wasm", import.meta.url)).arrayBuffer();
  return WebAssembly.compile(bytes);
}

/** The module is cloneable between Bun Workers and uses independent instance heaps. */
export function sendDecoderModule(worker, message, decoderModule) {
  if (decoderModule) {
    try {
      worker.postMessage({ ...message, decoderModule });
      return;
    } catch (error) {
      if (error?.name !== "DataCloneError") throw error;
    }
  }
  // Runtimes without module cloning load the local decoder before readiness.
  worker.postMessage(message);
}
