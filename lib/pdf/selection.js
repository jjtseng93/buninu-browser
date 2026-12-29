// Select against PDFium character boxes instead of reconstructing the page
// with positioned HTML glyphs. The text panel also works with keyboard input.
export function pdfSelection(ui) {
  const {$, watch, click, request, status, current, pages, page, go, arrange, repaint, clipboardWriteInput} = ui;
  let selected, drag, hit, query = "", ticket = 0, panelTicket = 0;
  let cached;
  const matches = $("matches"), field = $("query"), panel = $("textpanel"), output = $("extracted");

  function read(p) {
    if (cached?.page !== p || cached.turns !== p.turns) {
      const promise = request({type:"text",index:p.index,turns:p.turns,geometry:true});
      cached = {page:p, turns:p.turns, promise};
    }
    return cached.promise;
  }
  function select(range) {
    const last = selected?.page;
    selected = range;
    if (last && last !== range?.page) repaint(last);
    if (range) repaint(range.page);
  }
  function close() {
    ticket++;
    hit = drag = null;
    select(null);
    const resize = !$("search").hidden;
    $("search").hidden = panel.hidden = true;
    $("find").setAttribute("aria-pressed","false");
    $("text").setAttribute("aria-pressed","false");
    if (resize) arrange();
  }
  function find() {
    $("search").hidden = false;
    $("find").setAttribute("aria-pressed","true");
    arrange();
    field.focus();
    field.select();
  }

  // Scan one page at a time. A changed query or navigation abandons this
  // search without retaining a whole-document text index.
  async function search(backward) {
    const id = ++ticket;
    const needle = field.value;
    if (!needle) { field.focus(); return; }
    if (query !== needle) hit = null;
    query = needle;
    const first = hit && pages.includes(hit.page) ? hit.page : page();
    const start = pages.indexOf(first);
    const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    matches.textContent = "Searching…";
    for (let i = 0; i <= pages.length; i++) {
      const index = (start + (backward ? -i : i) + pages.length) % pages.length;
      const p = pages[index];
      const {text} = await request({type:"text", index:p.index});
      if (!current() || id !== ticket) return;
      const end = !i && hit ? hit.start : text.length;
      pattern.lastIndex = !backward && !i && hit ? hit.end : 0;
      let match, found;
      while ((match = pattern.exec(text))) {
        if (backward && match.index >= end) break;
        found = match;
        if (!backward) break;
      }
      if (!found) continue;
      const result = await read(p);
      if (!current() || id !== ticket) return;
      hit = {page:p,start:found.index,end:found.index + found[0].length};
      matches.textContent = "Page " + (index+1);
      go(index, Math.max(0, (result.boxes[hit.start*4+1] || 0) - 0.12));
      select({...hit,...result,turns:p.turns,search:true});
      return;
    }
    select(null);
    matches.textContent = "No matches";
  }

  async function pageChanged() {
    if (panel.hidden) return;
    const id = ++panelTicket;
    output.value = "";
    try {
      const result = await read(page());
      if (current() && id === panelTicket) output.value = result.text;
    } catch (error) { status(error.message); }
  }

  async function copy(event) {
    if (!event.isTrusted) return;
    const value = panel.hidden ? selected?.text.slice(selected.start,selected.end) :
      output.value.slice(output.selectionStart,output.selectionEnd) || output.value;
    if (!value) return status("Select text on the page first");
    // Local files also use the browser's user-initiated copy transport. The
    // controller checks activation, focus and size independently of the page.
    try {
      await clipboardWriteInput(value);
      status("Copied");
    } catch {
      if (!current()) return;
      panel.hidden = false;
      output.value = value;
      output.focus();
      output.select();
      status("Use Ctrl+C to copy");
    }
  }
  click("text", () => {
    panel.hidden = !panel.hidden;
    $("text").setAttribute("aria-pressed", String(!panel.hidden));
    return pageChanged();
  });
  click("copy", copy);
  click("close-text", () => { panel.hidden = true; $("text").setAttribute("aria-pressed","false"); });
  click("find", () => $("search").hidden ? find() : close());
  click("close-find", close);
  click("back", () => search(true));
  click("forward", () => search(false));
  watch(field,"input",() => { ticket++; matches.textContent = ""; });
  watch(field,"keydown",event => { if (event.key === "Enter") return search(event.shiftKey); });

  function nearest(boxes,[x,y],tile) {
    let best = -1, distance = Infinity;
    for (let i = 0; i < boxes.length; i+=4) {
      const l=boxes[i], t=boxes[i+1], r=boxes[i+2], b=boxes[i+3];
      if (!(r>l && b>t)) continue;
      const dx = Math.max(l-x,0,x-r)*tile.width, dy = Math.max(t-y,0,y-b)*tile.height;
      const d = dx*dx + dy*dy;
      if (d < distance) { best = i/4; distance = d; }
      if (!d) break;
    }
    return best;
  }
  function extend(state) {
    if (!state.result || !current() || state.ticket !== ticket) return;
    const {text,boxes} = state.result;
    if (!boxes) return;
    const {tile} = state;
    const a = nearest(boxes,state.from,tile), b = nearest(boxes,state.to,tile);
    if (a < 0 || b < 0) return;
    let start = Math.min(a,b), end = Math.max(a,b)+1;
    // Expand past surrogate halves, variation selectors and ZWJ sequences.
    if (typeof Intl.Segmenter === "function") {
      const segments = new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(text);
      start = segments.containing(start).index;
      const last = segments.containing(end-1);
      end = last.index + last.segment.length;
    }
    select({page:tile.page,turns:tile.turns,text,boxes,start,end});
  }
  return {
    close, find, copy, pageChanged,
    get drag() { return drag?.tile; },
    start(tile, point) {
      const state = drag = {tile,from:point,to:point,ticket:++ticket};
      select(null);
      read(tile.page).then(result => {
        state.result = result;
        extend(state);
      }, error => status(error.message));
    },
    move(point,name) {
      const state = drag;
      if (name !== "pointermove") drag = null;
      if (name === "pointercancel") { ticket++; select(null); return; }
      state.to = point;
      extend(state);
    },
    draw({page,turns,overlay}) {
      if (selected?.page !== page || selected.turns !== turns) return;
      const {start,end,boxes,search} = selected;
      const {width,height} = overlay;
      const ctx = overlay.getContext("2d");
      ctx.fillStyle = search ? "rgba(255,183,0,0.48)" : "rgba(48,132,255,0.34)";
      for (let i=start*4; i<end*4; i+=4) {
        ctx.fillRect(boxes[i]*width, boxes[i+1]*height, (boxes[i+2]-boxes[i])*width,(boxes[i+3]-boxes[i+1])*height);
      }
    },
  };
}
