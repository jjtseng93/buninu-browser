import {PDF_BYTE_LIMIT} from "./session.js";

const css = `
* { box-sizing:border-box }
[hidden] { display:none !important }
body { margin:0; background:#dce2e9; color:#192432; font:14px sans-serif }
header { position:fixed; top:0; left:0; width:100%; z-index:10; color:#edf4ff;
  background:#1c293b; box-shadow:0 2px 4px #0f1c3233; user-select:none }
nav, section, .group { display:flex; align-items:center; gap:5px }
nav, section { flex-wrap:wrap; padding:7px 12px }
nav { justify-content:space-between }
section { background:#f9fbfe; color:#24364e; border-bottom:1px solid #c5cdda }
.group { flex-shrink:0 }
#identity { flex:1; min-width:0 }
#file { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; margin-left:5px }
#badge { background:#c93744; color:white; font:bold 11px sans-serif; padding:5px; border-radius:4px }
button,input { height:32px; border:1px solid transparent; border-radius:6px;
  padding:0 9px; font:14px sans-serif; color:inherit; background:transparent }
button { cursor:pointer; white-space:nowrap }
button:hover { background:#ffffff24 }
button:focus-visible,input:focus-visible { outline:2px solid #4c9aff; outline-offset:1px }
button:disabled { opacity:0.45; cursor:default }
input { background:white; border-color:#b6c2d2; color:#233145 }
nav input { text-align:center; width:49px; background:#101d2e; color:white; border-color:#425268; padding:0 }
#total { color:#b7c6dd; min-width:25px }
#zoom { min-width:46px; text-align:center }
#save { background:#b4e2ff; color:#102841; font-weight:bold }
section button { background:#e8edf5 }
section button:hover { background:#d7e3f1 }
button[aria-pressed=true] { background:#2460a9; color:white }
#delete,#confirm { color:#b12532 }
.symbol { font-size:21px; width:32px; padding:0 }
#query,#label { width:180px }
#color { width:38px; padding:3px }
#picture { width:220px; max-width:96%; padding:1px }
#pages { position:relative; margin:0 auto }
.paper { position:absolute; background:white; box-shadow:0 1px 6px #18263840; user-select:none }
.page-divider { position:absolute; left:0; bottom:-8px; width:100%; height:2px;
  background:#6b7d91; pointer-events:none }
canvas { position:absolute; top:0; left:0; width:100%; height:100%; display:block }
.overlay { cursor:text; touch-action:none }
.drawing .overlay { cursor:crosshair }
#status { position:fixed; bottom:12px; left:12px; max-width:90%; border-radius:7px;
  padding:7px 12px; background:#19283e; color:white; z-index:11; pointer-events:none }
#message { margin:20px auto; padding:18px; max-width:560px; background:white; border-radius:8px }
pre { white-space:pre-wrap; overflow-wrap:anywhere }
#textpanel { position:fixed; z-index:6; right:8px; bottom:12px; width:420px; max-width:96%;
  background:white; border-radius:10px; padding:10px; box-shadow:0 2px 12px #1e304566 }
textarea { width:100%; height:32vh; font:15px sans-serif; margin-top:6px }
@media (max-width:830px) {
  #identity { display:none }
  nav,section { padding:5px 6px; gap:4px }
  button { padding:0 7px }
}
@media (max-width:580px) {
  nav { justify-content:center }
  .group { gap:3px }
  #actions { width:100%; justify-content:center }
  button, input { height:30px; font-size:13px }
  #query,#label { width:138px }
}`;

function button(id, label, title = "", extra = "") {
  return `<button id="${id}" ${title ? `aria-label="${title}" title="${title}"` : ""} ${extra}>${label}</button>`;
}
const symbol = (id,label,title) => button(id,label,title,'class="symbol"');

// The markup contains no executable content. Only the controller's PDF
// descriptor activates the viewer. Never interpolate document bytes as HTML.
export function pdfPreview(url, filename, body) {
  const base = /^(data|blob):/i.test(url) ? "document" : filename.split(/[\\/]/).pop();
  const name = (base || "document").replace(/\.pdf$/i, "").slice(0, 64) + ".pdf";
  const large = body.length > PDF_BYTE_LIMIT;
  const sample = new TextDecoder().decode(body.subarray(0, 2048));
  const label = Bun.escapeHTML(name);
  return {
    pdf:{name,bytes:body},
    source:`<!doctype html><html><head><meta charset="utf-8"><title>${label}</title>
<style>${css}</style></head><body>
<header id="toolbar"><nav>
<div class="group" id="identity"><span id="badge">PDF</span><span id="file">${label}</span></div>
<div class="group" id="navigation" hidden>
${symbol("prev","‹","Previous page")}<input id="page" aria-label="Page" inputmode="numeric" value="1">
<span id="total">/ …</span>${symbol("next","›","Next page")}
${symbol("minus","−","Zoom out")}<span id="zoom">100%</span>${symbol("plus","+","Zoom in")}
${button("fit","Fit","Fit page width")}</div>
<div class="group" id="actions">
${button("find","Find","","hidden")}${button("text","Text","Read and copy page text","hidden")}${button("edit","Edit","","hidden")}
${button("original","Download","Download original")}${button("save","Save copy","","hidden disabled")}
</div></nav>
<section id="search" hidden>
<input id="query" aria-label="Search PDF" placeholder="Find in document" maxlength="256">
${button("back","Previous")}${button("forward","Next")}<span id="matches"></span>${symbol("close-find","×","Close search")}
</section>
<section id="tools" hidden>
${[["select","Select"],["label-tool","Add text"],["pen","Pen"],["line","Line"],["rect","Box"],
  ["highlight","Highlight"],["image","Image"],["sign","Sign"]].map(([id,label])=>button(id,label,"",'data-tool="'+id+'"')).join("")}
<input id="color" aria-label="Ink color" type="color" value="#ce273b">
${button("undo","Undo")}${button("redo","Redo")}${button("organize","Pages")}
</section>
<section id="insert" hidden><input id="label" placeholder="Text to place" aria-label="Text to place" maxlength="512">
<input id="picture" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Insert image">
<span id="hint"></span></section>
<section id="organizer" hidden>
${button("rotate-left","Rotate left")}${button("rotate-right","Rotate right")}
${button("earlier","Move earlier")}${button("later","Move later")}${button("delete","Delete page")}
${button("confirm","Confirm deletion","","hidden")}
</section>
</header>
<div id="space"></div><main id="pages"></main>
<div id="message"><strong id="notice">${large ? "Large PDF (over 64 MiB). Showing the first 2 KiB. Download for the full file." : "Opening PDF…"}</strong>
<div id="unlock" hidden><input id="password" type="password" placeholder="Password" autocomplete="off">${button("open","Open")}</div>
<pre id="sample" ${large ? "" : "hidden"}>${Bun.escapeHTML(sample)}</pre></div>
<div id="status" role="status" hidden></div>
<div id="textpanel" hidden><div class="group"><b>Page text</b>${button("copy","Copy")}${button("close-text","Close")}</div>
<textarea id="extracted" readonly aria-label="Page text"></textarea></div>
</body></html>`,
    contentType:"text/html",
  };
}
