import {fontTableMetrics} from './font-size-metrics.js';

export async function readBundledFonts() {
  const fontDirectory = new URL("../../usr/share/fonts/", import.meta.url);
  const fontCatalogue = await Bun.file(new URL("fonts.json", fontDirectory)).json();
  const uiFontNames = [fontCatalogue.sets.ui.regular, ...fontCatalogue.sets.ui.fallback, fontCatalogue.sets.ui.serif].filter(Boolean);
  const monospaceFontNames = [fontCatalogue.sets.terminal.regular, fontCatalogue.sets.terminal.bold];
  const fontBuffers = await Promise.all([...uiFontNames, ...monospaceFontNames].map((name) =>
    Bun.file(new URL(fontCatalogue.fonts[name].file, fontDirectory)).arrayBuffer()));
  return {fontCatalogue, uiFontNames, monospaceFontNames, fontBuffers};
}

// Each CanvasKit instance owns a separate font provider and Skia heap.
export function registerBundledFonts(CanvasKit,{fontCatalogue,uiFontNames,monospaceFontNames,fontBuffers}){
  // A TypefaceFontProvider registers each file under an explicit family name.
  // CanvasKit does not pick a static bold face by weight within one family, so
  // the monospace bold file gets its own catalogue name and is chosen by weight.
  const fontProvider = CanvasKit.TypefaceFontProvider.Make();
  const loadedFamilies = new Map(), metrics = new Map();
  [...uiFontNames, ...monospaceFontNames].forEach((name, index) => {
    const family = (fontCatalogue.fonts[name].families ?? [name])[0];
    metrics.set(family,fontTableMetrics(fontBuffers[index]));
    fontProvider.registerFont(fontBuffers[index], family);
    loadedFamilies.set(family.toLowerCase(), family);
  });
  // One font collection for every paragraph: building each paragraph from
  // the provider made a new collection, so Skia's font matching and fallback
  // caches started cold every time (about 3x slower per paragraph).
  const fontCollection = CanvasKit.FontCollection.Make();
  fontCollection.setDefaultFontManager(fontProvider);
  fontCollection.enableFontFallback();
  const builtinTypefaces = [...loadedFamilies.values()].map(family => ({
    family, ...metrics.get(family), typeface: fontProvider.matchFamilyStyle(family, {
      weight: 400, width: 5, slant: CanvasKit.FontSlant.Upright,
    }),
  })).filter(entry => entry.typeface);

  const fontFamilies = uiFontNames.map((name) => (fontCatalogue.fonts[name].families ?? [name])[0]);
  const sansSerifFamily = fontFamilies[0];
  const serifFamily = fontCatalogue.sets.ui.serif ?? sansSerifFamily;
  const monospaceFamily = fontCatalogue.sets.terminal.regular;
  const monospaceBoldFamily = fontCatalogue.sets.terminal.bold;
  // Maps CSS generic and common platform family names onto the bundled fonts.
  const genericFamilies = new Map([
    ["monospace", monospaceFamily], ["ui-monospace", monospaceFamily], ["menlo", monospaceFamily],
    ["consolas", monospaceFamily], ["monaco", monospaceFamily], ["courier", monospaceFamily],
    ["courier new", monospaceFamily], ["sans-serif", sansSerifFamily], ["serif", serifFamily],
    ["system-ui", sansSerifFamily], ["-apple-system", sansSerifFamily], ["blinkmacsystemfont", sansSerifFamily],
    ["ui-sans-serif", sansSerifFamily], ["arial", sansSerifFamily], ["helvetica", sansSerifFamily],
    ["ui-serif",serifFamily],["ui-rounded",sansSerifFamily],["cursive",sansSerifFamily],["fantasy",sansSerifFamily],["math",sansSerifFamily],
  ]);
  return {
    CanvasKit, loadedFamilies, fontCollection, fontFamilies, sansSerifFamily, monospaceFamily, monospaceBoldFamily,
    genericFamilies, builtinTypefaces,
  };
}
