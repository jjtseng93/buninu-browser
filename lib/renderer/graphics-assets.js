import CanvasKitInit from "../../usr/lib/canvaskit/canvaskit.js";
import {readBundledFonts} from "./bundled-fonts.js";

// The renderer can start these reads and WASM compilation before loading
// the page pipeline. Only loadGraphics installs the result into the page.
export function prepareGraphics() {
  return Promise.all([
    Bun.file(new URL("../../usr/lib/canvaskit/canvaskit.wasm", import.meta.url))
      .arrayBuffer().then(wasmBinary => CanvasKitInit({wasmBinary})),
    readBundledFonts(),
  ]);
}
