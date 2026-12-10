import { expect, test } from "bun:test";
import { parseHTMLDocument } from "../lib/happy-dom/parser.js";
import { RenderTreeBuilder, renderTreeText, sameLayoutInput } from "../lib/render-tree/index.js";

test("builds an engine-owned tree and excludes non-rendered DOM nodes", () => {
  const { document, window } = parseHTMLDocument(`<body>
    <div id="block">hello <span id="inline">中文 😀</span><br>next</div>
    <p hidden>hidden attribute</p>
    <script>script source</script><style>style source</style>
  </body>`);
  const tree = new RenderTreeBuilder().build(document);
  const block = [...tree.nodesById.values()].find((node) => node.domNode.id === "block");
  const inline = [...tree.nodesById.values()].find((node) => node.domNode.id === "inline");

  expect(tree.root.type).toBe("root");
  expect(tree.root.tagName).toBe("BODY");
  expect(block.type).toBe("block");
  expect(inline.type).toBe("inline");
  expect(renderTreeText(tree)).toContain("hello 中文 😀\nnext");
  expect(renderTreeText(tree)).not.toContain("hidden attribute");
  expect(renderTreeText(tree)).not.toContain("script source");
  window.happyDOM.abort();
});

test("keeps node IDs stable across generations of the same DOM", () => {
  const { document, window } = parseHTMLDocument(`<body><p id="item">before</p></body>`);
  const builder = new RenderTreeBuilder();
  const first = builder.build(document);
  const element = document.querySelector("#item");
  const firstNode = [...first.nodesById.values()].find((node) => node.domNode === element);

  element.firstChild.data = "after";
  const second = builder.build(document);
  const secondNode = second.nodesById.get(firstNode.id);

  expect(second.generation).toBe(first.generation + 1);
  expect(secondNode.domNode).toBe(element);
  expect(secondNode.id).toBe(firstNode.id);
  expect(renderTreeText(second)).toContain("after");
  window.happyDOM.abort();
});

test("generated content follows a revealed subtree without changing hidden style queries", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument('<section style="display:none"><span>inside</span></section>');
  try {
    const section = document.querySelector("section");
    const span = document.querySelector("span");
    const sheets = ['span::before{content:"before "}span::after{content:" after"}'];
    const styles = new StyleEngine({ deferHidden: true }).compute(document, sheets);
    const builder = new RenderTreeBuilder();
    expect(styles.getPseudo(span, "before")?.content).toBe("before ");
    expect(renderTreeText(builder.build(document, styles))).toBe("");
    section.style.display = "block";
    styles.compute(document, sheets);
    expect(renderTreeText(builder.build(document, styles))).toBe("before inside after");
  } finally { window.happyDOM.abort(); }
});

test("closed details show only their first summary and update when opened", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<details><p>Before summary</p><summary>Menu</summary><summary>Extra summary</summary><p>Contents</p></details>`);
  const builder = new RenderTreeBuilder();
  const styles = new StyleEngine();
  const first = builder.build(document, styles.compute(document));
  expect(renderTreeText(first)).toBe("▶ Menu");
  document.querySelector("details").setAttribute("open", "");
  const second = builder.build(document, styles.compute(document));
  expect(renderTreeText(second)).toContain("▼ Menu");
  expect(renderTreeText(second)).toContain("Extra summary");
  expect(renderTreeText(second)).toContain("Contents");
  expect(renderTreeText(second)).toContain("Before summary");
  window.happyDOM.abort();
});

test("details without summary generate the default label and author CSS can override hidden", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<details style="padding:20px;border:3px solid;color:red">Contents</details><p hidden style="display:block">Visible</p>`);
  const tree = new RenderTreeBuilder().build(document, new StyleEngine().compute(document));
  expect(renderTreeText(tree)).toBe("▶ DetailsVisible");
  const summary = [...tree.nodesById.values()].find(node => node.tagName === "SUMMARY");
  expect(summary.style.padding).toEqual([0, 0, 0, 0]);
  expect(summary.style.borderWidths).toEqual([0, 0, 0, 0]);
  expect(summary.style.color).toBe("rgba(255, 0, 0, 1)");
  window.happyDOM.abort();
});

test("includes visible elements appended beside body under html", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<html><head></head><body><p>body</p></body></html>`);
  const badge = document.createElement("div");
  badge.id = "badge";
  badge.style.cssText = "position:fixed;left:20px;top:30px;background:red";
  badge.textContent = "overlay";
  document.documentElement.appendChild(badge);

  const tree = new RenderTreeBuilder().build(document, new StyleEngine().compute(document));
  expect(tree.root.tagName).toBe("BODY");
  expect(tree.root.children.at(-1).domNode).toBe(badge);
  expect(tree.root.children.at(-1).style.position).toBe("fixed");
  expect(renderTreeText(tree)).toContain("overlay");
  window.happyDOM.abort();
});

test("never creates boxes for metadata misplaced in body", () => {
  const { document, window } = parseHTMLDocument(`<body>
    <h1>painted once</h1><title>not painted</title><meta name="x">
  </body>`);
  const tree = new RenderTreeBuilder().build(document);

  expect(renderTreeText(tree).match(/painted once/g)).toHaveLength(1);
  expect(renderTreeText(tree)).not.toContain("not painted");
  window.happyDOM.abort();
});

test("form controls render their live value, placeholder, selection and checked state", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<body>
    <textarea id="area" rows="3">initial</textarea>
    <input id="empty" placeholder="type here"><input id="secret" type="password" value="abc">
    <input id="tinted" type="radio" checked style="accent-color:white"><input id="box" type="checkbox" checked><input id="off" type="checkbox"><input type="hidden" value="h">
    <select id="pick"><option>one</option><option selected>two</option></select>
    <input id="submit" type="submit"><button id="button"><b>bold</b> label</button>
  </body>`);
  document.getElementById("area").value = "changed\nby script";
  const engine = new StyleEngine().compute(document);
  const tree = new RenderTreeBuilder().build(document, engine);
  const node = (id) => [...tree.nodesById.values()].find((candidate) => candidate.domNode.id === id && !candidate.pseudo);
  const text = (id) => node(id).children.map((child) => child.text).join("");

  expect(text("area")).toBe("changed\nby script");
  expect(node("area").style).toMatchObject({ whiteSpace: "pre-wrap", fontFamily: ["monospace"] });
  // Three rows of 13.333px * 1.2 lines, plus 2px padding and 1px border on each side.
  expect(node("area").style.minHeight).toBeCloseTo(3 * 13.333 * 1.2, 2);
  expect(text("empty")).toBe("type here");
  expect(node("empty").children[0].style.color).toBe("rgba(117, 117, 117, 1)");
  expect(text("secret")).toBe("•••");
  expect(node("tinted").style).toMatchObject({backgroundColor:"rgba(255, 255, 255, 1)",color:"rgba(0, 0, 0, 1)"});
  expect(text("box")).toBe("✓");
  expect(node("box").style.backgroundColor).toBe("rgba(0, 117, 255, 1)");
  expect(text("off")).toBe("");
  expect(renderTreeText(tree)).not.toContain("h\n");
  expect(text("pick")).toBe("two ▾");
  expect(text("submit")).toBe("Submit");
  // A <button> keeps its own content.
  expect(node("button").type).toBe("inline-block");
  expect(renderTreeText(tree)).toContain("bold label");
  window.happyDOM.abort();
});

test("audio with controls is a 300x32 player painted from its state; without controls it is not rendered", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<body><audio id="a" controls src="t.mp3">fallback</audio><audio id="b" src="t.mp3"></audio></body>`);
  const engine = new StyleEngine().compute(document);
  const state = { audio: true, playing: false };
  const tree = new RenderTreeBuilder().build(document, engine, new Map([[document.getElementById("a"), state]]));
  const node = (id) => [...tree.nodesById.values()].find((candidate) => candidate.domNode.id === id && !candidate.pseudo);
  expect(node("a")).toMatchObject({ type: "image", tagName: "AUDIO", widthAttribute: 300, heightAttribute: 32 });
  expect(node("a").resource).toBe(state);
  expect(node("b")).toBeUndefined();
  expect(renderTreeText(tree)).not.toContain("fallback");
  window.happyDOM.abort();
});

test("detects whether a rebuilt tree changes layout input", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<body><p>visible</p><script>old</script></body>`);
  const builder = new RenderTreeBuilder();
  const styles = new StyleEngine().compute(document);
  const first = builder.build(document, styles);
  const firstParagraph = first.root.children[0];

  document.querySelector("script").textContent = "new metadata";
  const metadataOnly = builder.build(document, styles);
  expect(sameLayoutInput(first.root, metadataOnly.root)).toBe(true);
  expect(metadataOnly.root).toBe(first.root);
  expect(metadataOnly.root.children[0]).toBe(firstParagraph);

  document.querySelector("p").textContent = "different visible text";
  const visibleChange = builder.build(document, styles);
  expect(sameLayoutInput(metadataOnly.root, visibleChange.root)).toBe(false);
  expect(visibleChange.root.children[0]).not.toBe(firstParagraph);
  window.happyDOM.abort();
});

test("retains placeholder text and ancestors until the label, value or style changes", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument('<body><div><input placeholder="Search"></div></body>');
  try {
    const builder = new RenderTreeBuilder(), styles = new StyleEngine().compute(document);
    const input = document.querySelector("input");
    const build = () => builder.build(document, styles).root;
    const leaf = root => root.children[0].children[0].children[0];
    const first = build();
    expect(build()).toBe(first);
    input.placeholder = "Filter";
    expect(leaf(build()).text).toBe("Filter");
    input.style.fontSize = "24px";
    styles.compute(document);
    const changed = leaf(build());
    expect(changed.style.fontSize).toBe(24);
    expect(changed.style.color).toBe(leaf(first).style.color);
    input.value = "typed";
    expect(leaf(build()).style).toBe(styles.get(input));
    expect(leaf(first).text).toBe("Search");
  } finally { window.happyDOM.abort(); }
});

test("published child arrays stay immutable for ordinary, generated and control nodes", async () => {
  const { StyleEngine } = await import("../lib/style/computed-style.js");
  const { document, window } = parseHTMLDocument(`<body><p id="label">text<br><img></p>
    <details>generated summary</details><details><summary>marker</summary></details>
    <input id="selected" value="abcd"><input type="checkbox" checked>
    <textarea>value</textarea><select><option>option</option></select>
    <svg width="10" height="10"><rect width="10" height="10"/></svg>
    <audio controls></audio><video></video><canvas></canvas><iframe></iframe></body>`);
  try {
    const input = document.getElementById("selected");
    input.focus();
    input.setSelectionRange(1, 3);
    const styles = new StyleEngine().compute(document, ['#label::before { content:"before" } #label::after { content:"after" }']);
    const builder = new RenderTreeBuilder();
    for (const tree of [builder.build(document, styles), builder.build(document, styles)]) {
      for (const node of tree.nodesById.values()) {
        expect(Object.isFrozen(node)).toBe(true);
        expect(Object.isFrozen(node.children)).toBe(true);
        expect(() => node.children.push(tree.root)).toThrow(TypeError);
      }
      expect([...tree.nodesById.values()].some(node => node.pseudo === "before")).toBe(true);
      expect([...tree.nodesById.values()].some(node => node.pseudo === "summary")).toBe(true);
      expect([...tree.nodesById.values()].some(node => node.tagName === "SPAN" && node.domNode !== input)).toBe(true);
    }
    // The document's empty fallback root has the same publication contract.
    document.body.remove();
    expect(Object.isFrozen(builder.build(document).root.children)).toBe(true);
  } finally { window.happyDOM.abort(); }
});

test("retained child arrays and old snapshots survive later content changes", () => {
  const { document, window } = parseHTMLDocument('<body><div id="edit">before</div><p id="keep">stable<br></p></body>');
  try {
    const builder = new RenderTreeBuilder();
    const first = builder.build(document);
    const same = builder.build(document);
    const retained = first.root.children[1];
    const oldChildren = first.root.children;
    expect(same.root).toBe(first.root);
    expect(same.root.children).toBe(oldChildren);

    document.getElementById("edit").firstChild.data = "after";
    const changed = builder.build(document);
    expect(changed.root).not.toBe(first.root);
    expect(changed.root.children).not.toBe(oldChildren);
    expect(changed.root.children[1]).toBe(retained);
    expect(renderTreeText(first)).toContain("before");
    expect(renderTreeText(first)).not.toContain("after");
    expect(renderTreeText(changed)).toContain("after");
    expect(Object.isFrozen(oldChildren)).toBe(true);
    expect(Object.isFrozen(changed.root.children)).toBe(true);
  } finally { window.happyDOM.abort(); }
});

test("a native text control edit preserves unchanged branches and full-build index order", async () => {
  const {StyleEngine} = await import("../lib/style/computed-style.js");
  const {document,window} = parseHTMLDocument('<header>before</header><main><input value="hello"></main><footer>after</footer>');
  try {
    const input = document.querySelector('input');
    input.focus();
    const style = new StyleEngine().compute(document);
    const builder = new RenderTreeBuilder();
    let previous = builder.build(document,style);
    for (const [value,start,end] of [['hello world',1,7],['next',2,2]]) {
      input.value = value;
      input.setSelectionRange(start,end);
      const edited = builder.updateTextControl(previous,input,style);
      expect(edited.root.children[0]).toBe(previous.root.children[0]);
      expect(edited.root.children[2]).toBe(previous.root.children[2]);
      const complete = builder.build(document,style);
      expect([...edited.nodesById.keys()]).toEqual([...complete.nodesById.keys()]);
      expect(sameLayoutInput(edited.root,complete.root,{ignoreStyles:true})).toBe(true);
      previous = complete;
    }
  } finally { window.happyDOM.abort(); }
});
