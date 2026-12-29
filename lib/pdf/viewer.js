import {pdfEditor} from "./editor.js";
import {pdfSelection} from "./selection.js";

// Installed by the renderer for controller-classified documents only. The
// ordinary page gets DOM and canvas pixels, never a Worker or WASM handle.
export async function mountPdfViewer(win, options, send, current, clipboardWriteInput) {
  const doc = win.document;
  const $ = id => doc.getElementById(id);
  const deck = $("pages");
  let statusTimer;
  function status(message) {
    if (!current()) return;
    $("status").textContent = message;
    $("status").hidden = !message;
    win.clearTimeout(statusTimer);
    if (message) statusTimer = win.setTimeout(() => { $("status").hidden = true; }, 3200);
  }
  function watch(target, event, handler) {
    target.addEventListener(event, e => {
      if (!current()) return;
      try {
        const result = handler(e);
        if (result?.catch) result.catch(error => status(error.message));
      } catch (error) { status(error.message); }
    });
  }
  const click = (id, handler) => watch($(id), "click", handler);
  function request(command) {
    if (!current()) throw Error("PDF closed");
    return send(command);
  }
  function fail(error) {
    if (!current()) return;
    $("navigation").hidden = $("find").hidden = $("text").hidden = $("edit").hidden = $("save").hidden = true;
    $("message").hidden = false;
    $("notice").textContent = error.message + " Showing the start of the file.";
    $("sample").hidden = false;
    $("unlock").hidden = true;
  }

  $("original").hidden = !options.download;
  click("original", async event => {
    if (!event.isTrusted) return;
    await request({type:"original"});
    status("Original downloaded");
  });
  $("space").style.height = ($("toolbar").offsetHeight + 12) + "px";
  if (options.large) return;
  let opening = false;
  async function open(password) {
    if (opening) return;
    opening = true;
    try {
      const meta = await request({type:"open", password});
      if (!current()) return;
      if (meta.passwordRequired) {
        $("notice").textContent = password ? "Incorrect password." : "This PDF requires a password.";
        $("unlock").hidden = false;
        $("password").value = "";
        $("password").focus();
        return;
      }
      $("password").value = "";
      $("notice").textContent = "";
      $("message").hidden = true;
      $("navigation").hidden = false;
      $("edit").hidden = $("save").hidden = !options.download || !meta.canEdit;
      $("text").hidden = $("find").hidden = !meta.canCopy;
      await view(meta);
    } catch (error) {
      fail(error);
    } finally { opening = false; }
  }
  click("open", () => open($("password").value));
  watch($("password"), "keydown", event => {
    if (event.key === "Enter") return open($("password").value);
  });
  await open("");

  async function view(meta) {
    const pages = meta.pages.map(({width,height},index) => ({
      width,height,index,turns:0,annotations:[],
    }));
    let position = 0, scale = 1, zoom = null, header = 0, revision = 0;
    let layout = [], painting = false, scheduled = false, targetY, contentHeight;
    const visible = new Map();
    const ui = {win,doc,$,watch,click,request,status,current,pages,clipboardWriteInput,
      page:() => pages[position], position:() => position, go, arrange, repaint};
    const selection = meta.canCopy ? pdfSelection(ui) : null;
    const editor = options.download && meta.canEdit ? pdfEditor(ui) : null;

    function setPosition(next) {
      position = next;
      $("page").value = String(position+1);
      $("total").textContent = "/ " + pages.length;
      $("prev").disabled = !position;
      $("next").disabled = position === pages.length-1;
      editor?.update();
      selection?.pageChanged();
    }

    function go(index, fraction = 0) {
      if (!current() || !Number.isFinite(index)) return;
      setPosition(Math.max(0, Math.min(pages.length-1, Math.trunc(index))));
      const row = layout[position];
      win.scrollTo(Math.max(0, (deck.offsetWidth-win.innerWidth)/2),
        Math.max(0, row.top + fraction * row.height - 12));
      // The last sheet can be shorter than the viewport. A clamped scroll
      // must not select the previous page after an explicit jump.
      targetY = win.scrollY;
      schedule();
    }

    // Keep a page-relative anchor across zoom, rotation and toolbar wrapping.
    function arrange(target = position, fraction) {
      if (!current()) return;
      const old = layout[position];
      fraction ??= old ? Math.max(0, (win.scrollY+12-old.top)/old.height) : 0;
      revision++;
      header = $("toolbar").offsetHeight;
      $("space").style.height = header+"px";
      const available = Math.max(80, win.innerWidth-30);
      const natural = pages.reduce((max,p) => Math.max(max,p.turns%2 ? p.height : p.width),0);
      scale = zoom ?? Math.min(2, available/natural);
      const width = Math.max(win.innerWidth, Math.round(natural*scale)+20);
      deck.style.width = width+"px";
      let top = 12;
      layout = pages.map(page => {
        const w = Math.max(1, Math.round((page.turns%2 ? page.height : page.width)*scale));
        const h = Math.max(1, Math.round((page.turns%2 ? page.width : page.height)*scale));
        const row = {page, top, left:Math.round((width-w)/2), width:w, height:h};
        top += h + 14;
        return row;
      });
      contentHeight = top;
      deck.style.height = top+"px";
      $("zoom").textContent = Math.round(scale*75)+"%";
      $("fit").setAttribute("aria-pressed", String(zoom === null));
      for (const [page,tile] of visible) {
        const row = layout.find(item => item.page === page);
        if (!row || tile.turns !== page.turns || tile.width !== row.width || tile.height !== row.height) drop(page);
        else { place(tile, row); repaint(page); }
      }
      go(target, fraction);
    }

    function magnify(factor) {
      zoom = Math.min(8, Math.max(0.1, scale*factor));
      arrange();
    }
    function drop(page) {
      const tile = visible.get(page);
      tile.element.remove();
      tile.canvas.width = tile.overlay.width = 0;
      visible.delete(page);
    }
    function place(tile, row) {
      tile.divider.hidden = row.page === pages.at(-1);
      tile.element.style.cssText = `top:${row.top}px;left:${row.left}px;width:${row.width}px;height:${row.height}px`;
    }
    function repaint(page) {
      const tile = visible.get(page);
      if (!tile) return;
      const ctx = tile.overlay.getContext("2d");
      ctx.clearRect(0,0,tile.overlay.width,tile.overlay.height);
      selection?.draw(tile);
      editor?.draw(tile);
    }
    function put(row, image) {
      const {page} = row;
      const element = doc.createElement("div");
      element.className = "paper";
      element.setAttribute("data-page", String(page.index+1));
      const canvas = doc.createElement("canvas"), overlay = doc.createElement("canvas");
      canvas.width = overlay.width = image.width;
      canvas.height = overlay.height = image.height;
      overlay.className = "overlay";
      const ctx = canvas.getContext("2d");
      const data = ctx.createImageData(image.width, image.height);
      data.data.set(image.pixels);
      ctx.putImageData(data, 0, 0);
      const divider = doc.createElement("div");
      divider.className = "page-divider";
      divider.setAttribute("aria-hidden","true");
      element.append(canvas, overlay, divider);
      const tile = {...row, turns:page.turns, element, canvas, overlay, divider};
      visible.set(page, tile);
      place(tile, row);
      deck.appendChild(element);
      repaint(page);
      watch(overlay, "pointerdown", event => {
        if (event.button !== 0) return;
        setPosition(pages.indexOf(page));
        const action = editor?.drawing() ? editor : selection;
        if (!action) return;
        event.preventDefault();
        overlay.setPointerCapture?.(event.pointerId);
        action.start(tile, coordinates(tile,event));
      });
    }
    function coordinates(tile,event) {
      const rect = tile.overlay.getBoundingClientRect();
      const clamp = n => Math.min(1,Math.max(0,n));
      return [clamp((event.clientX-rect.left)/rect.width),clamp((event.clientY-rect.top)/rect.height)];
    }
    for (const name of ["pointermove", "pointerup", "pointercancel"]) {
      watch(win,name,event => {
        const action = editor?.drag ? editor : selection;
        if (!action?.drag) return;
        action.move(coordinates(action.drag,event),name);
      });
    }

    // Only materialize the visible sheets and one nearby sheet on either
    // side. A scroll or resize during rasterization replaces the pending work.
    function wanted() {
      const top = win.scrollY, bottom = top + Math.max(1,win.innerHeight-header);
      let low = 0, high = layout.length-1;
      while (low < high) {
        const mid = (low+high) >> 1;
        if (layout[mid].top+layout[mid].height < top) low = mid+1;
        else high = mid;
      }
      const rows = [layout[low]];
      let end = low+1;
      // A fixed page count leaves blank bands for short sheets and small
      // zoom levels. Even a one-pixel sheet consumes the full inter-page gap.
      while (end < layout.length && layout[end].top < bottom) rows.push(layout[end++]);
      if (end < layout.length) rows.push(layout[end]);
      if (low > 0) rows.push(layout[low-1]);
      return rows;
    }

    async function paint() {
      if (painting || !current()) return;
      painting = true;
      try {
        while (current()) {
          const rows = wanted();
          for (const page of visible.keys()) if (!rows.some(r=>r.page === page)) drop(page);
          const row = rows.find(r => !visible.has(r.page) && !r.failed);
          if (!row) return;
          const ticket = revision;
          try {
            const {index,turns} = row.page;
            const width = Math.ceil(row.width*Math.max(1,Math.min(2,win.devicePixelRatio || 1)));
            const image = await request({type:"render",index,turns,width});
            if (!current()) return;
            if (ticket !== revision || !wanted().includes(row)) continue;
            put(row,image);
            if (!current()) return;
            $("pages").setAttribute("data-ready","true");
          } catch (error) {
            if (!current()) return;
            row.failed = true;
            if (!visible.size) throw error;
            status(error.message);
          }
        }
      } finally { painting = false; }
    }
    function schedule() {
      if (scheduled || painting) return;
      scheduled = true;
      win.requestAnimationFrame(() => {
        scheduled = false;
        if (current()) paint().catch(fail);
      });
    }
    watch(win,"scroll",() => {
      if (!layout.length) return;
      if (targetY !== win.scrollY) {
        targetY = undefined;
        const row = wanted()[0];
        const i = pages.indexOf(row.page);
        const atEnd = win.scrollY + win.innerHeight - header >= contentHeight-1;
        const next = atEnd ? pages.length-1 : (i+1 < pages.length && row.top+row.height < win.scrollY+40) ? i+1 : i;
        if (next !== position && doc.activeElement !== $("page")) setPosition(next);
      }
      schedule();
    });
    watch(win,"resize",() => arrange());
    click("prev", () => go(position-1));
    click("next", () => go(position+1));
    click("minus", () => magnify(0.8));
    click("plus", () => magnify(1.25));
    click("fit", () => { zoom = null; arrange(); });
    watch($("page"), "focus", () => $("page").select());
    watch($("page"), "keydown", event => {
      if (event.key === "Enter") { go(Number($("page").value)-1); $("page").blur(); }
    });
    watch(win, "keydown", event => {
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const field = ["INPUT","TEXTAREA"].includes(event.target?.tagName);
      if (mod && key === "f" && selection) selection.find();
      else if (mod && key === "s" && editor) editor.save(event).catch(e=>status(e.message));
      else if (key === "escape") { selection?.close(); editor?.close(); }
      else if (field) return;
      else if (mod && key === "c" && selection) selection.copy(event);
      else if (mod && key === "z" && editor) editor.undo(event.shiftKey);
      else if (key === "arrowleft" || key === "pageup") go(position-1);
      else if (key === "arrowright" || key === "pagedown") go(position+1);
      else if (key === "home") go(0);
      else if (key === "end") go(pages.length-1);
      else if (key === "+" || key === "=") magnify(1.25);
      else if (key === "-") magnify(0.8);
      else return;
      event.preventDefault();
    });
    const start = Number(win.location.hash.match(/(?:#|&)page=(\d+)/i)?.[1] ?? 1)-1;
    arrange(start, 0);
    await paint();
  }
}
