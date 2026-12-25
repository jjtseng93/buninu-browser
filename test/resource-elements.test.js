import { expect, test } from "bun:test";
import { parseHTMLDocument } from "../lib/happy-dom/parser.js";
import { createResourceElements, queryResourceElements } from "../lib/renderer/resource-elements.js";

async function fixture(run) {
  const { window, document } = parseHTMLDocument(`<!doctype html><head>
    <style>body {color:red}</style><link rel="preload" href="one.css"></head>
    <body><img src="one.png"><video></video><iframe></iframe></body>`, "https://resource.test/");
  const query = document.querySelectorAll.bind(document), queries = [];
  document.querySelectorAll = selector => { queries.push(selector); return query(selector); };
  const cache = createResourceElements(document);
  try { await run({ window, document, cache, queries }); }
  finally { cache.dispose(); await window.happyDOM.close(); }
}

test("tag snapshots preserve selector order, foreign tag matching and shadow boundaries", async () => {
  await fixture(async ({document}) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = host.attachShadow({mode:"open"});
    root.innerHTML = "<style></style><link rel='alternate stylesheet'><link rel='preload'><audio></audio><div><video></video></div><audio></audio><img><track><iframe></iframe>";
    const svgImage = document.createElementNS("http://www.w3.org/2000/svg", "IMG");
    document.body.prepend(svgImage);
    for (const scope of [document, root]) {
      for (const [kind, selector] of Object.entries({media:"video, audio", images:"img", tracks:"track", frames:"iframe", sheets:"style, link[rel~='stylesheet']"})) {
        expect(queryResourceElements(scope, kind)).toEqual(Array.from(scope.querySelectorAll(selector)));
      }
    }
  });
});

test("metadata changes retain discovery while resource attributes and sheet text remain live", async () => {
  await fixture(async ({ document, cache, queries }) => {
    const before = Object.fromEntries(["media", "images", "sheets", "frames"].map(kind => [kind, cache.get(kind)]));
    const [image] = before.images, [style] = before.sheets;
    queries.length = 0;
    for (let i = 0; i < 20; i++) {
      document.body.setAttribute("data-counter", String(i));
      image.setAttribute("aria-label", String(i));
      image.setAttribute("class", `item-${i}`);
      for (const kind of Object.keys(before)) expect(cache.get(kind)).toBe(before[kind]);
    }
    image.setAttribute("src", "two.png");
    image.setAttribute("crossorigin", "anonymous");
    style.setAttribute("media", "print");
    style.setAttribute("type", "text/plain");
    style.firstChild.data = "body {color:blue}";
    expect(cache.get("images")[0].getAttribute("src")).toBe("two.png");
    expect(cache.get("images")[0].getAttribute("crossorigin")).toBe("anonymous");
    expect(cache.get("sheets")[0].textContent).toBe("body {color:blue}");
    expect(cache.get("sheets")[0].getAttribute("media")).toBe("print");
    expect(cache.get("sheets")[0].getAttribute("type")).toBe("text/plain");
    expect(queries).toEqual([]);
  });
});

test("rel membership is refreshed synchronously without rescanning other resource kinds", async () => {
  await fixture(async ({ document, cache, queries }) => {
    const imageList = cache.get("images"), sheets = cache.get("sheets");
    const link = document.getElementsByTagName("link")[0];
    queries.length = 0;
    link.setAttribute("rel", "alternate stylesheet");
    expect(cache.get("sheets")).toEqual([sheets[0], link]);
    expect(cache.get("images")).toBe(imageList);
    link.setAttribute("href", "two.css");
    link.setAttribute("disabled", "");
    expect(cache.get("sheets")[1].getAttribute("href")).toBe("two.css");
    expect(cache.get("sheets")[1].hasAttribute("disabled")).toBe(true);
    link.removeAttribute("rel");
    expect(cache.get("sheets")).toEqual(sheets);
    expect(queries).toEqual([]);
  });
});

test("anchor rel changes retain document and shadow sheet lists while link as changes refresh them", async () => {
  await fixture(async ({document, cache}) => {
    const host = document.createElement("section");
    const root = host.attachShadow({mode:"closed"});
    document.body.append(host);
    for (const scope of [document.body, root]) {
      const anchor = document.createElement("a");
      const link = document.createElement("link");
      link.rel = "preload";
      scope.append(anchor, link);
      const tree = scope.getRootNode();
      const sheets = cache.get("sheets", tree);
      anchor.rel = "noopener";
      expect(cache.get("sheets", tree)).toBe(sheets);
      link.setAttribute("as", "style");
      expect(cache.get("sheets", tree)).toEqual([...sheets, link]);
      link.removeAttribute("as");
      expect(cache.get("sheets", tree)).toEqual(sheets);
    }
  });
});

test("text and comment replacement preserves element discovery but stylesheet contents stay live", async () => {
  await fixture(async ({ document, cache, queries }) => {
    const counter = document.createElement("span");
    document.body.append(counter);
    const kinds = ["media", "images", "sheets", "frames"];
    const lists = Object.fromEntries(kinds.map(kind => [kind, cache.get(kind)]));
    const style = lists.sheets[0];
    queries.length = 0;
    for (let index = 0; index < 20; index++) {
      counter.textContent = String(index);
      const comment = document.createComment("counter");
      counter.append(comment);
      comment.remove();
      style.textContent = `body { z-index: ${index} }`;
      for (const kind of kinds) expect(cache.get(kind)).toBe(lists[kind]);
      expect(cache.get("sheets")[0].textContent).toBe(`body { z-index: ${index} }`);
    }
    counter.textContent = "after delivery";
    await Bun.sleep(10);
    for (const kind of kinds) expect(cache.get(kind)).toBe(lists[kind]);
    expect(queries).toEqual([]);
    // An element removed through textContent still invalidates membership.
    counter.append(lists.images[0]);
    cache.get("images");
    counter.textContent = "removed image";
    expect(cache.get("images")).toEqual([]);
  });
});

test("insert, remove and reattach are discovered before and after observer delivery", async () => {
  await fixture(async ({ document, cache }) => {
    const old = cache.get("images")[0];
    const subtree = document.createElement("section");
    subtree.innerHTML = '<img src="new.png"><audio></audio><style>p{color:red}</style><iframe></iframe>';
    document.body.append(subtree);
    expect(cache.get("images")).toEqual([old, subtree.firstChild]);
    expect(cache.get("media").map(element => element.tagName)).toEqual(["VIDEO", "AUDIO"]);
    expect(cache.get("frames")).toHaveLength(2);
    expect(cache.get("sheets")).toHaveLength(2);
    subtree.remove();
    expect(cache.get("images")).toEqual([old]);
    document.body.append(subtree);
    await Bun.sleep(10); // exercise the observer callback, not just takeRecords()
    expect(cache.get("frames")).toHaveLength(2);
    old.remove();
    expect(cache.get("images")).toEqual([subtree.firstChild]);
    document.body.append(old);
    expect(cache.get("images")).toEqual([subtree.firstChild, old]);
  });
});

test("navigation/disposal releases old discovery and base URLs are read from live elements", async () => {
  await fixture(async ({ document, cache }) => {
    const image = cache.get("images")[0];
    const base = document.createElement("base");
    base.setAttribute("href", "/first/"); document.head.prepend(base);
    expect(cache.get("images")[0]).toBe(image);
    expect(new URL(image.getAttribute("src"), image.baseURI).href).toBe("https://resource.test/first/one.png");
    base.setAttribute("href", "/second/");
    expect(new URL(cache.get("images")[0].getAttribute("src"), image.baseURI).href).toBe("https://resource.test/second/one.png");
    cache.dispose();
    expect(() => cache.get("images")).toThrow("disposed");
    const fresh = createResourceElements(document);
    try {
      image.remove();
      expect(fresh.get("images")).toEqual([]);
    } finally { fresh.dispose(); }
  });
});

test("ordinary subtree edits retain resource lists and image edits only rescan images", async () => {
  for (const delivered of [false, true]) await fixture(async ({ document, cache, queries }) => {
    const container = document.createElement("div");
    document.body.append(container);
    const before = Object.fromEntries(["media", "images", "sheets", "frames"].map(kind => [kind, cache.get(kind)]));
    queries.length = 0;
    for (let index = 0; index < 3; index++) {
      container.innerHTML = `<section><span>counter ${index}</span></section>`;
      if (delivered) await Bun.sleep(10);
      for (const kind of Object.keys(before)) expect(cache.get(kind)).toBe(before[kind]);
    }
    expect(queries).toEqual([]);
    // Several connected insertion records overlap the same subtree.
    let parent = container;
    for (let index = 0; index < 100; index++) {
      const child = document.createElement("div");
      parent.append(child); parent = child;
    }
    const image = document.createElement("img");
    parent.append(image);
    if (delivered) await Bun.sleep(10);
    expect(cache.get("images")).toEqual([...before.images, image]);
    for (const kind of ["media", "sheets", "frames"]) expect(cache.get(kind)).toBe(before[kind]);
    expect(cache.get("images")).not.toBe(before.images);
    expect(queries).toEqual([]);
  });
});

test("removed subtrees still invalidate after their resource descendants are detached", async () => {
  for (const delivered of [false, true]) await fixture(async ({ document, cache }) => {
    const kinds = ["media", "images", "sheets", "frames"];
    const original = Object.fromEntries(kinds.map(kind => [kind, [...cache.get(kind)]]));
    const subtree = document.createElement("section");
    subtree.innerHTML = '<div><img><audio></audio><style>p{color:blue}</style><iframe></iframe></div>';
    document.body.append(subtree);
    for (const kind of kinds) expect(cache.get(kind)).toHaveLength(original[kind].length + 1);
    subtree.remove();
    subtree.firstChild.replaceChildren();
    subtree.replaceChildren();
    if (delivered) await Bun.sleep(10);
    for (const kind of kinds) expect(cache.get(kind)).toEqual(original[kind]);
  });
});

test("detached rel edits, reordering and moves into shadow roots refresh old membership", async () => {
  for (const delivered of [false, true]) await fixture(async ({ document, cache }) => {
    const subtree = document.createElement("section");
    subtree.innerHTML = '<link rel="alternate stylesheet"><img id="second">';
    document.body.append(subtree);
    const sheets = cache.get("sheets"), images = cache.get("images");
    const link = subtree.firstChild, second = subtree.lastChild;
    subtree.remove();
    link.setAttribute("rel", "preload");
    document.body.prepend(subtree);
    if (delivered) await Bun.sleep(10);
    expect(cache.get("sheets")).toEqual(sheets.filter(element => element !== link));
    expect(cache.get("images")).toEqual([second, images[0]]);
    const host = document.createElement("div");
    document.body.append(host);
    host.attachShadow({ mode: "open" }).append(second);
    if (delivered) await Bun.sleep(10);
    // Shadow resources participate in loading, but follow document resources.
    expect(cache.get("images")).toHaveLength(2);
    expect(cache.get("images")[0]).toBe(images[0]);
    expect(cache.get("images")[1]).toBe(second);
    document.body.append(second);
    expect(cache.get("images")).toEqual([images[0], second]);
  });
});

test("adopting resource subtrees updates discovery in both documents", async () => {
  await fixture(async ({ document, cache }) => {
    const other = parseHTMLDocument("<body></body>");
    const next = createResourceElements(other.document);
    try {
      const image = cache.get("images")[0];
      expect(next.get("images")).toEqual([]);
      const container = document.createElement("section");
      document.body.append(container); container.append(image);
      cache.get("images");
      other.document.body.append(container);
      expect(cache.get("images")).toEqual([]);
      expect(next.get("images")).toEqual([image]);
      container.remove(); container.replaceChildren();
      await Bun.sleep(10);
      expect(next.get("images")).toEqual([]);
    } finally { next.dispose(); await other.window.happyDOM.close(); }
  });
});

test("foreign element tag names follow the same matching rules as discovery selectors", async () => {
  await fixture(async ({ document, cache }) => {
    const selectors = { media: "video, audio", images: "img", sheets: "style, link[rel~='stylesheet']", frames: "iframe" };
    for (const kind of Object.keys(selectors)) cache.get(kind);
    for (const namespace of ["http://www.w3.org/2000/svg", "urn:resource-test"]) {
      for (const name of ["img", "IMG", "ImG", "x:img", "STYLE", "StYle", "LINK", "lInK", "aUdIo", "ViDeO", "IfRaMe"]) {
        const node = document.createElementNS(namespace, name);
        node.setAttribute("rel", "stylesheet");
        document.body.append(node);
        for (const [kind, selector] of Object.entries(selectors)) {
          expect(cache.get(kind)).toEqual([...document.querySelectorAll(selector)]);
        }
        node.remove();
        for (const [kind, selector] of Object.entries(selectors)) {
          expect(cache.get(kind)).toEqual([...document.querySelectorAll(selector)]);
        }
      }
    }
  });
});

test('scoped sheet discovery stays cached while text and applicability remain live', async () => {
  await fixture(async ({document,cache}) => {
    const host = document.createElement('div');document.body.append(host);
    const root = host.attachShadow({mode:'closed'});
    root.innerHTML = '<style>.box{color:red}</style><link rel="preload" href="/scope.css"><div class="box"></div>';
    cache.shadowAttached(root);
    const query = root.querySelectorAll.bind(root), queries = [];
    root.querySelectorAll = selector => {queries.push(selector);return query(selector);};
    const sheets = cache.get('sheets',root), style = sheets[0];
    for (let index=0;index<10;index++) {
      host.setAttribute('data-counter',String(index));
      root.lastChild.className = `box-${index}`;
      style.firstChild.data = `.box{z-index:${index}}`;
      style.setAttribute('media',index%2?'print':'screen');
      style.setAttribute('type',index%2?'text/plain':'text/css');
      style.disabled = Boolean(index%2);
      expect(cache.get('sheets',root)).toBe(sheets);
      expect(sheets[0].textContent).toBe(`.box{z-index:${index}}`);
      expect(sheets[0].getAttribute('media')).toBe(index%2?'print':'screen');
      expect(sheets[0].getAttribute('type')).toBe(index%2?'text/plain':'text/css');
      expect(sheets[0].disabled).toBe(Boolean(index%2));
    }
    await Bun.sleep(10);
    expect(cache.get('sheets',root)).toBe(sheets);
    expect(queries).toEqual([]);
    expect(cache.get('sheets')).not.toContain(style);
  });
});

test('scoped sheet membership follows rel, ordering, moves and detached roots', async () => {
  for (const delivered of [false,true]) await fixture(async ({document,cache}) => {
    const hosts = [document.createElement('div'),document.createElement('div')];
    document.body.append(...hosts);
    const roots = hosts.map(host=>host.attachShadow({mode:'closed'}));
    roots[0].innerHTML = '<style>.a{color:red}</style><link rel="preload" href="/a.css">';
    roots[1].innerHTML = '<style>.b{color:blue}</style>';
    for (const root of roots) cache.shadowAttached(root);
    const first = roots[0].firstChild, link = roots[0].lastChild, second = roots[1].firstChild;
    expect(cache.get('sheets',roots[0])).toEqual([first]);
    expect(cache.get('sheets',roots[1])).toEqual([second]);
    link.rel = 'stylesheet';if(delivered)await Bun.sleep(10);
    expect(cache.get('sheets',roots[0])).toEqual([first,link]);
    roots[0].prepend(link);if(delivered)await Bun.sleep(10);
    expect(cache.get('sheets',roots[0])).toEqual([link,first]);
    roots[1].append(first);if(delivered)await Bun.sleep(10);
    expect(cache.get('sheets',roots[0])).toEqual([link]);
    expect(cache.get('sheets',roots[1])).toEqual([second,first]);
    hosts[1].remove();if(delivered)await Bun.sleep(10);
    expect(cache.shadowRoots()).toEqual([roots[0]]);
    expect(cache.get('sheets',roots[1])).toEqual([second,first]);
    first.remove();
    expect(cache.get('sheets',roots[1])).toEqual([second]); // unobserved roots cannot reuse a cached list
    document.body.append(hosts[1]);if(delivered)await Bun.sleep(10);
    expect(cache.get('sheets',roots[1])).toEqual([second]);
    roots[1].append(first);
    expect(cache.get('sheets',roots[1])).toEqual([second,first]);
  });
});


test('resource mutations retain unrelated shadow scope discovery', async () => {
  for (const delivered of [false, true]) await fixture(async ({document,cache}) => {
    const hosts = [document.createElement('div'), document.createElement('div')];
    document.body.append(...hosts);
    const roots = hosts.map(host => host.attachShadow({mode:'closed'}));
    for (const root of roots) { root.innerHTML='<style>p{color:red}</style><p>text</p>'; cache.shadowAttached(root); }
    const first = cache.get('sheets',roots[0]), second = cache.get('sheets',roots[1]);
    roots[0].append(document.createElement('style'));
    if(delivered) await Bun.sleep(10);
    expect(cache.get('sheets',roots[0])).toHaveLength(2);
    expect(cache.get('sheets',roots[1])).toBe(second);
    document.body.append(document.createElement('div'));
    if(delivered) await Bun.sleep(10);
    expect(cache.get('sheets',roots[1])).toBe(second);
    roots[1].append(first[0]);
    if(delivered) await Bun.sleep(10);
    expect(cache.get('sheets',roots[0])).toHaveLength(1);
    expect(cache.get('sheets',roots[1])).toEqual([second[0],first[0]]);
  });
});


test('shadow roots retain aggregate resource lists across unrelated edits',async()=>{
 for(const delivered of [false,true]) await fixture(async({document,cache})=>{
  const host=document.createElement('div');document.body.append(host);
  const root=host.attachShadow({mode:'closed'});
  root.innerHTML='<img src="shadow.png"><video></video><div>content</div>';
  cache.shadowAttached(root);
  const images=cache.get('images'),media=cache.get('media');
  root.lastChild.append(document.createElement('span'));
  document.body.append(document.createElement('p'));
  if(delivered)await Bun.sleep(10);
  expect(cache.get('images')).toBe(images);
  expect(cache.get('media')).toBe(media);
  const added=document.createElement('img');root.append(added);
  if(delivered)await Bun.sleep(10);
  expect(cache.get('images')).toEqual([...images,added]);
  expect(cache.get('media')).toBe(media);
  host.remove();if(delivered)await Bun.sleep(10);
  expect(cache.get('images')).toEqual([images[0]]);
  expect(cache.get('media')).toEqual([media[0]]);
  document.body.append(host);if(delivered)await Bun.sleep(10);
  expect(cache.get('images')).toEqual([...images,added]);
 });
});

test("only image-state inputs participate in image discovery, including type changes",async()=>{
  await fixture(({document,cache})=>{
    const input=document.createElement('input');
    input.src='example.png';
    document.body.append(input);
    expect(cache.get('images').includes(input)).toBeFalse();
    input.type='image';
    expect(cache.get('images').includes(input)).toBeTrue();
    input.type='text';
    expect(cache.get('images').includes(input)).toBeFalse();
  });
});

test("SVG animation discovery reuses tag snapshots and follows connection changes",async()=>{
  await fixture(async ({document,cache,queries})=>{
    const images=cache.get('images');
    const initial=cache.get('svgAnimations');
    const element=document.createElement('set');
    document.body.append(element);
    expect(cache.get('svgAnimations')).toBe(initial);
    const host=document.createElement('div');
    host.innerHTML='<svg><g><animate attributeName="x"/><set attributeName="height"/></g></svg>';
    document.body.append(host);
    const animations=cache.get('svgAnimations');
    expect(animations.map(item=>item.localName)).toEqual(['animate','set']);
    animations[0].setAttribute('dur','2s');
    expect(cache.get('svgAnimations')).toBe(animations);
    host.remove();
    expect(cache.get('svgAnimations')).toEqual([]);
    expect(cache.get('images')).toBe(images);
    expect(queries).toEqual([]);
  });
});
