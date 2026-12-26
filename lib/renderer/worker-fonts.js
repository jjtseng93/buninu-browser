import {createFontLoadingAPI} from './font-loading-api.js';
import {DocumentFonts} from './font-loading.js';
import {createParagraphFactory} from './paragraphs.js';
import {createCanvasTextRenderer} from './canvas-text.js';

// A worker owns a font source and its own shaping caches. Only the built-in
// typefaces are shared with the document (or with another worker on this JS
// thread). Don't initialize CanvasKit or fetch font bytes just to start a worker.
export function createWorkerFonts({assets, fetch, ...realm}) {
  let backend, renderText, paragraphs, disposed=false;
  function createBackend() {
    if (backend) return backend;
    if (disposed) throw new (realm.global().DOMException)('Worker has closed','InvalidStateError');
    const fonts=assets();
    backend=new DocumentFonts({
      CanvasKit:fonts.CanvasKit, builtins:fonts.builtinTypefaces, defaultCollection:fonts.fontCollection, fetch,
      availableFamilies:new Set([...fonts.loadedFamilies.keys(),...fonts.genericFamilies.keys()]),
      changed() { paragraphs?.clearFamilies(); renderText?.clear(); },
    });
    paragraphs=createParagraphFactory({...fonts,documentFonts:backend});
    renderText=createCanvasTextRenderer(fonts.CanvasKit,paragraphs.makeParagraph,paragraphs.primaryTypeface);
    return backend;
  }
  const loading=createFontLoadingAPI({...realm,document:realm.global(),prepare(){},createBackend});
  return {
    interfaces:loading.interfaces,
    initialize(scope,prototype) {
      loading.initialize(scope);
      Object.defineProperty(prototype,'fonts',{enumerable:true,configurable:true,get() {
        if (this!==scope) throw new scope.TypeError('Illegal invocation');
        return loading.getSet();
      }});
    },
    text(request) {
      const direction=request.settings.direction==='inherit'?'ltr':request.settings.direction;
      const style={...request.settings.parsedFont,direction};
      if(createBackend().hasFaces)backend.updateText([{text:String(request.args[0]),style}]);
      return renderText({...request,style,settings:{...request.settings,direction}});
    },
    dispose() {
      disposed=true;
      loading.dispose();
      renderText?.clear();
      backend?.dispose();
    },
  };
}
