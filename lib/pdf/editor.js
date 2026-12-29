import {annotationBudget, MAX_STROKE_POINTS} from "./limits.js";

// Edits remain a reversible list over the original sheets. Every mark stores
// normalized display coordinates and the rotation active when it was drawn.
export function pdfEditor(ui) {
  const {win, doc, $, click, watch, status, pages, page, position, arrange, repaint, current, request} = ui;
  const tools = [...doc.querySelectorAll("[data-tool]")];
  const previews = new WeakMap();
  const history = [], future = [];
  let drag, tool = "select", saving = false, saved = null, picture, pictureId = 0;
  const widthOf = (p, turns = p.turns) => turns % 2 ? p.height : p.width;

  function update() {
    const last = history.at(-1) ?? null;
    $("undo").disabled = !history.length;
    $("redo").disabled = !future.length;
    $("save").disabled = saving || !last || saved === last;
    $("earlier").disabled = !position();
    $("later").disabled = position() === pages.length-1;
    $("delete").disabled = pages.length < 2;
    $("confirm").hidden = true;
  }
  function apply(action) {
    action.redo();
    history.push(action);
    future.length = 0;
    update();
  }
  function undo(redo = false) {
    const from = redo ? future : history;
    const action = from.pop();
    if (!action) return;
    (redo ? history : future).push(action);
    if (redo) action.redo();
    else action.undo();
    update();
  }
  function rotate(delta) {
    const p = page(), turns = p.turns;
    function set(value) { p.turns = value; arrange(pages.indexOf(p),0); }
    apply({undo:() => set(turns), redo:() => set((turns+delta+4)%4)});
  }
  function movePage(delta) {
    const old = position(), target = old + delta;
    if (!pages[target]) return;
    function swap(at) {
      [pages[old],pages[target]] = [pages[target],pages[old]];
      arrange(at,0);
    }
    apply({undo:() => swap(old), redo:() => swap(target)});
  }
  function removePage() {
    if (pages.length <= 1) return;
    const old = position(), p = page();
    apply({
      undo() { pages.splice(old,0,p); arrange(old,0); },
      redo() { pages.splice(old,1); arrange(Math.min(old,pages.length-1),0); },
    });
  }
  async function save(event) {
    if (!event.isTrusted || $("save").disabled || saving) return;
    const snapshot = history.at(-1);
    saving = true;
    update();
    status("Saving a copy…");
    try {
      await request({type:"save",pages:pages.map(({index,turns,annotations}) => ({index,turns,annotations}))});
      saved = snapshot;
      status("Edited PDF downloaded");
    } finally {
      saving = false;
      if (current()) update();
    }
  }

  function choose(next) {
    if (drag) { const p = drag.tile.page; drag = null; repaint(p); }
    tool = next;
    $("pages").className = tool === "select" ? "" : "drawing";
    for (const target of tools) target.setAttribute("aria-pressed",String(target.getAttribute("data-tool") === tool));
    $("organizer").hidden = true;
    $("insert").hidden = !["label-tool","image","sign"].includes(tool);
    $("label").hidden = tool !== "label-tool";
    $("picture").hidden = tool !== "image";
    $("hint").textContent = tool === "sign" ? "Draw your signature on the page" :
      tool === "image" ? "Choose a picture, then click or drag to place it" : "Click on the page to place text";
    arrange();
    if (tool === "label-tool") $("label").focus();
  }
  function close() {
    if ($("tools").hidden) return;
    $("tools").hidden = true;
    $("edit").setAttribute("aria-pressed","false");
    choose("select");
  }
  click("edit", () => {
    if (!$("tools").hidden) return close();
    $("tools").hidden = false;
    $("edit").setAttribute("aria-pressed","true");
    choose("select");
  });
  for (const target of tools) watch(target,"click",() => choose(target.getAttribute("data-tool")));
  click("organize", () => {
    const open = $("organizer").hidden;
    choose("select");
    $("organizer").hidden = !open;
    arrange();
  });
  click("rotate-left", () => rotate(-1));
  click("rotate-right", () => rotate(1));
  click("earlier", () => movePage(-1));
  click("later", () => movePage(1));
  click("delete", () => { $("confirm").hidden = false; });
  click("confirm", removePage);
  click("save", save);
  click("undo", () => undo());
  click("redo", () => undo(true));

  function raster(width, height, paint) {
    const canvas = doc.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    paint(ctx);
    const pixels = new Uint8Array(ctx.getImageData(0,0,width,height).data);
    const stamp = {width,height,pixels};
    previews.set(stamp,canvas);
    return stamp;
  }
  function label(text,color) {
    // Render through the same fonts and emoji shaping as the browser. The
    // original Unicode is saved separately in the stamp's Contents string.
    const font = "48px sans-serif";
    const probe = doc.createElement("canvas").getContext("2d");
    probe.font = font;
    const width = Math.ceil(probe.measureText(text).width)+12;
    if (width > 4096) throw Error("Text is too long. Place it in shorter parts.");
    return raster(width,72,ctx => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(text,6,53);
    });
  }

  watch($("picture"),"change",async () => {
    const id = ++pictureId;
    picture = null;
    const file = $("picture").files[0];
    if (!file) return;
    if (file.size > 16*1024*1024 || !/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      status("Choose a PNG, JPEG or WebP up to 16 MiB.");
      return;
    }
    const img = new win.Image();
    const url = win.URL.createObjectURL(file);
    try {
      img.src = url;
      await img.decode();
      if (!current() || id !== pictureId) return;
      const ratio = Math.min(1, 1536 / Math.max(img.naturalWidth,img.naturalHeight));
      const w = Math.max(1,Math.round(img.naturalWidth*ratio)), h = Math.max(1,Math.round(img.naturalHeight*ratio));
      picture = raster(w,h,ctx => ctx.drawImage(img,0,0,w,h));
      status("Click or drag to place the picture");
    } finally { win.URL.revokeObjectURL(url); }
  });

  function fitStamp(mark,p,point) {
    const [x,y] = mark.points[0], {width,height} = mark.stamp;
    const paper = widthOf(p), ratio = height / width * paper / widthOf(p,p.turns+1);
    const desired = Math.abs(point[0]-x);
    const w = Math.min(1,1/ratio, desired > 0.01 ? desired : mark.kind === "image" ? 0.32 : width/(3*paper));
    const h = w * ratio;
    const left = Math.min(1-w, Math.min(x,point[0])), top = Math.min(1-h, Math.min(y,point[1]));
    mark.points = [[left,top],[left+w,top+h]];
  }
  function start(tile,point) {
    const kind = tool === "sign" ? "pen" : tool === "label-tool" ? "text" : tool;
    const color = kind === "highlight" ? "#ffd52a" : tool === "sign" ? "#142c57" : $("color").value;
    const mark = {kind,color,turns:tile.turns,width:tool === "sign" ? 1.6 : 2,points:[point,point]};
    if (kind === "text") {
      mark.text = $("label").value;
      if (!mark.text.trim()) return status("Enter text first");
      mark.stamp = label(mark.text,color);
    }
    if (kind === "image") {
      if (!picture) return status("Choose a picture first");
      mark.stamp = picture;
    }
    drag = {tile,mark,point};
  }
  function move(point,name) {
    const {tile,mark,point:anchor} = drag;
    const p = tile.page;
    if (name === "pointercancel" || !tile.element.isConnected || tile.turns !== p.turns) {
      drag = null;
      repaint(p);
      return;
    }
    if (mark.stamp) {
      mark.points = [anchor];
      fitStamp(mark,p,point);
      drag.sized = true;
    } else if (mark.kind === "pen") {
      if (mark.points.length === 2 && mark.points[1] === anchor) mark.points.pop();
      if (mark.points.length < MAX_STROKE_POINTS) mark.points.push(point);
    } else mark.points[1] = point;
    if (name === "pointermove") { repaint(p); return; }
    drag = null;
    if (!mark.stamp && mark.points.length === 2 &&
        ((point[0] === anchor[0] && point[1] === anchor[1]) ||
         (["rect","highlight"].includes(mark.kind) && (point[0] === anchor[0] || point[1] === anchor[1])))) {
      repaint(p);
      return;
    }
    // Count only sheets still present after undo, redo and deletion. A
    // rejected mark must leave the previously savable draft intact.
    const countMark = annotationBudget();
    try {
      for (const sheet of pages) for (const existing of sheet.annotations) countMark(existing);
      countMark(mark);
    } catch (error) {
      repaint(p);
      return status(error.message);
    }
    apply({
      redo() { p.annotations.push(mark); repaint(p); },
      undo() { p.annotations.pop(); repaint(p); },
    });
  }
  function draw(tile) {
    const {page:p,overlay} = tile;
    if (!p.annotations.length && drag?.tile !== tile) return;
    const ctx = overlay.getContext("2d");
    const drawMark = mark => {
      const turn = (p.turns-mark.turns+4)%4;
      const w = turn%2 ? overlay.height : overlay.width, h = turn%2 ? overlay.width : overlay.height;
      ctx.save();
      ctx.translate(overlay.width/2,overlay.height/2);
      ctx.rotate(turn*Math.PI/2);
      ctx.translate(-w/2,-h/2);
      const [[x,y],[x2,y2]] = mark.points;
      if (mark.stamp) {
        ctx.drawImage(previews.get(mark.stamp),x*w,y*h,(x2-x)*w,(y2-y)*h);
      } else if (mark.kind === "highlight") {
        ctx.globalAlpha = 92/255;
        ctx.fillStyle = mark.color;
        ctx.fillRect(x*w,y*h,(x2-x)*w,(y2-y)*h);
      } else {
        ctx.lineWidth = mark.width*w/widthOf(p,mark.turns);
        ctx.lineCap = ctx.lineJoin = "round";
        ctx.strokeStyle = mark.color;
        if (mark.kind === "rect") ctx.strokeRect(x*w,y*h,(x2-x)*w,(y2-y)*h);
        else {
          ctx.beginPath();
          ctx.moveTo(x*w,y*h);
          for (const [px,py] of mark.points.slice(1)) ctx.lineTo(px*w,py*h);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    for (const mark of p.annotations) drawMark(mark);
    if (drag?.tile === tile && drag.mark.points.length >= 2 && (!drag.mark.stamp || drag.sized)) drawMark(drag.mark);
  }
  return {get drag(){return drag?.tile;}, drawing:()=>tool !== "select", start, move, draw, update, undo, save, close};
}
