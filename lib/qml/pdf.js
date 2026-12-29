import {fileURLToPath} from "node:url";
import {createPdfSession, PDF_BYTE_LIMIT} from "../pdf/session.js";

// Only the trusted local QML host calls this module. Keep the actual session
// out of reactive property values and share it between a document's images.
const documents = new WeakMap();
const Null = 0, Loading = 1, Ready = 2, ErrorStatus = 4;
const ImageReady = 1, ImageLoading = 2, ImageError = 3;

export function attachPdf(value, type, api, host) {
  if (type === "PdfDocument") attachDocument(value, api, host);
  else attachImage(value, api);
}

function attachDocument(value, {url, effect, cleanup, emit}, host) {
  let generation = 0, close;
  function reset() {
    generation++;
    documents.delete(value);
    close?.();
    close = null;
  }
  value.pagePointSize = index => {
    if (value.status === Ready) {
      const size = documents.get(value)?.pages[Math.trunc(index)];
      if (size) return {...size};
    }
    return {width:0,height:0};
  };
  async function open(source, password, token) {
    try {
      const uri = new URL(source,url);
      if (uri.protocol !== "file:") throw Error("PdfDocument requires a local file URL");
      const file = Bun.file(fileURLToPath(uri));
      if (file.size > PDF_BYTE_LIMIT) throw Error("PDF exceeds 64 MiB");
      const bytes = await file.bytes();
      if (token !== generation) return;
      const session = createPdfSession(bytes);
      close = host.trackResource(session.close);
      const info = await session.request({type:"open",password});
      if (token !== generation) return;
      if (info.passwordRequired) {
        close();
        value.error = "Password required";
        value.status = ErrorStatus;
        emit(value,"onPasswordRequired");
        return;
      }
      documents.set(value, {session,pages:info.pages});
      value.pageCount = info.pages.length;
      value.status = Ready;
    } catch (error) {
      if (token !== generation) return;
      close?.();
      value.error = error.message;
      value.status = ErrorStatus;
    }
  }
  effect(() => {
    const source = String(value.source || ""), password = String(value.password || "");
    reset();
    value.error = "";
    value.pageCount = 0;
    value.status = source ? Loading : Null;
    if (source) void open(source,password,generation);
  });
  const release = host.trackResource(reset);
  cleanup(release);
}

function attachImage(value, {element,document,effect,untrack,cleanup}) {
  let token = 0, canvas, previous, queued, rendering = false;
  function clear() {
    if (canvas) {
      canvas.remove();
      canvas.width = canvas.height = 0;
      canvas = null;
    }
    value.implicitWidth = value.implicitHeight = 0;
    value.paintedWidth = value.paintedHeight = 0;
  }
  function fit() {
    value.status;
    if (!canvas) return;
    const width = value.width ?? value.implicitWidth;
    const height = value.height ?? value.implicitHeight;
    const mode = value.fillMode;
    const scale = mode === 6 ? 1 : (mode === 2 ? Math.max : Math.min)(
      width / canvas.width, height / canvas.height);
    const w = mode === 0 ? width : canvas.width * scale;
    const h = mode === 0 ? height : canvas.height * scale;
    value.paintedWidth = w;
    value.paintedHeight = h;
    canvas.style.cssText = `position:absolute;pointer-events:none;left:${(width-w)/2}px;top:${(height-h)/2}px;` +
      `width:${w}px;height:${h}px;image-rendering:${value.smooth?"auto":"pixelated"};` +
      (value.mirror ? "transform:scaleX(-1)" : "");
  }
  // One in flight and one replaceable request. Resize storms and rapid page
  // turns cannot build an unbounded queue or present an older page last.
  async function drain() {
    rendering = true;
    try {
      while (queued) {
        const job = queued;
        queued = null;
        try {
          const image = await job.session.request({type:"render",index:job.index,width:job.width});
          if (token !== job.token) continue;
          const next = document.createElement("canvas");
          next.width = image.width;
          next.height = image.height;
          const ctx = next.getContext("2d");
          const data = ctx.createImageData(image.width,image.height);
          data.data.set(image.pixels);
          ctx.putImageData(data,0,0);
          canvas?.remove();
          canvas = next;
          element.appendChild(next);
          value.implicitWidth = image.width;
          value.implicitHeight = image.height;
          value.progress = 1;
          fit();
          value.status = ImageReady;
        } catch (error) {
          if (token !== job.token) continue;
          clear();
          value.status = ImageError;
        }
      }
    } finally { rendering = false; }
  }

  element.style.overflow = "hidden";
  effect(() => {
    const doc = value.document;
    const status = doc?.status ?? Null;
    const entry = status === Ready && documents.get(doc);
    const requested = Number(value.currentFrame) || 0;
    const size = value.sourceSize;
    const w = Number(size?.width), h = Number(size?.height);
    const source = doc?.source ?? "";
    const keep = value.retainWhileLoading;
    untrack(() => {
      if (!entry) {
        token++;
        previous = queued = null;
        clear();
        value.source = "";
        value.frameCount = value.progress = 0;
        value.status = status === ErrorStatus ? ImageError : status === Loading ? ImageLoading : Null;
        return;
      }
      value.frameCount = entry.pages.length;
      value.source = source;
      const index = Math.max(0,Math.min(entry.pages.length-1,Math.trunc(requested)));
      const page = entry.pages[index];
      const width = Math.max(1, Math.round(w > 0 ? w : h > 0 ? h*page.width/page.height : page.width));
      if (previous?.session === entry.session && previous.index === index && previous.width === width) return;
      if (!keep || previous?.session !== entry.session) clear();
      previous = queued = {token:++token, session:entry.session, index, width};
      value.progress = 0;
      value.status = ImageLoading;
      if (!rendering) void drain();
    });
  });
  effect(fit);
  cleanup(() => {
    token++;
    previous = queued = null;
    clear();
  });
}
