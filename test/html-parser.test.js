import { expect, test } from "bun:test";
import { parseHTMLDocument } from "../lib/happy-dom/parser.js";
import { RenderTreeBuilder, renderTreeText } from "../lib/render-tree/index.js";

test("a literal less-than sign preserves the next text character or tag opener", () => {
  const { document, window } = parseHTMLDocument('<body><p>"<" <3 <é <<B>bold</B></p>');
  try {
    const paragraph = document.querySelector("p");
    expect(paragraph.textContent).toBe('"<" <3 <é <bold');
    expect(paragraph.children.length).toBe(1);
    expect(paragraph.firstElementChild.localName).toBe("b");
    document.body.insertAdjacentHTML("beforeend", '<div>"<" <math><mo><</mo><mo><=</mo></math></div>');
    const operators = document.querySelectorAll("mo");
    expect(Array.from(operators, element => element.textContent)).toEqual(["<", "<="]);
    expect(operators[0].namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
    expect(document.querySelector("div").textContent).toBe('"<" <<=');
  } finally { window.happyDOM.abort(); }
});

test("formal parser builds an inert Happy DOM document tree", () => {
  const { document, window } = parseHTMLDocument(`<!doctype html>
    <title>A &amp; B</title>
    <body data-page="main">
      before<br>after &copy; 中文 😀
      <p id="unclosed">malformed
      <script>document.title = "script ran"</script>
      <style>body { color: red }</style>
    </body>`, "https://example.test/page");

  expect(document.URL).toBe("https://example.test/page");
  expect(document.title).toBe("A & B");
  expect(document.body.dataset.page).toBe("main");
  expect(document.querySelector("#unclosed")?.tagName).toBe("P");
  const text = renderTreeText(new RenderTreeBuilder().build(document));
  expect(text).toContain("before\nafter © 中文 😀");
  expect(text).not.toContain("script ran");
  expect(text).not.toContain("color: red");
  window.happyDOM.abort();
});

test("places leading metadata in the implicit head", () => {
  const { document, window } = parseHTMLDocument(`<!doctype html>
    <meta charset="utf-8">
    <title>Index of /</title>
    <style>body { color: red }</style>
    <h1>Index of /</h1>`);

  expect(document.head.querySelector("title")?.textContent).toBe("Index of /");
  expect(document.head.querySelector("meta")?.getAttribute("charset")).toBe("utf-8");
  expect(document.head.querySelector("style")?.textContent).toContain("color: red");
  expect(document.body.querySelector("title")).toBeNull();
  expect(document.body.textContent.trim()).toBe("Index of /");
  expect(document.body.firstChild.tagName).toBe("H1");
  window.happyDOM.abort();
});

test("missing title lookups share invalidation records until the tree changes", async () => {
  const { affectsCache } = await import("../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts");
  const { document, window } = parseHTMLDocument("<body><i></i></body>", "https://example.test/");
  const leaf = document.body.firstChild;
  expect(document.title).toBe("");
  const records = leaf[affectsCache].length;
  for (let i = 0; i < 10; i++) expect(document.title).toBe("");
  expect(leaf[affectsCache].length).toBe(records);
  const title = document.createElement("title");
  title.textContent = "Updated";
  document.head.appendChild(title);
  expect(document.title).toBe("Updated");
  title.remove();
  expect(document.title).toBe("");
  window.happyDOM.abort();
});

test("head and body follow direct HTML children after reordering", () => {
  const { document, window } = parseHTMLDocument("<head></head><body></body>");
  try {
    const { documentElement: root, head, body } = document;
    const wrapper = document.createElement("div");
    root.prepend(wrapper);
    wrapper.append(document.createElement("head"), document.createElement("body"));
    root.prepend(document.createElementNS("urn:test", "body"));
    expect(document.head).toBe(head);
    expect(document.body).toBe(body);
    const frameset = document.createElement("frameset");
    root.insertBefore(frameset, body);
    expect(document.body).toBe(frameset);
    root.append(frameset);
    expect(document.body).toBe(body);
    head.remove();
    expect(document.head).toBeNull();
  } finally { window.happyDOM.abort(); }
});

test("a repeated head cannot move later body scripts back before page content", () => {
  const { document, window } = parseHTMLDocument(
    '<html><head id="first"><title>x</title><head class="ignored"><body id="page"><div></div></body><script>readBody()</script></html>');
  try {
    expect(document.head.outerHTML).toBe('<head id="first"><title>x</title></head>');
    expect(document.body.id).toBe('page');
    expect([...document.body.children].map(e=>e.localName)).toEqual(['div','script']);
  } finally { window.happyDOM.abort(); }
});

test("body elements and non-space character tokens implicitly close the head", () => {
  for(const [source,head,body] of [
    ['<head> <p>hello</p><script>x</script>',' ','<p>hello</p><script>x</script>'],
    ['<head> &#x9;&amp;content<style></style>',' \t','&amp;content<style></style>'],
  ]){
    const { document, window }=parseHTMLDocument(source);
    try {
      expect(document.head.innerHTML).toBe(head);
      expect(document.body.innerHTML).toBe(body);
    } finally { window.happyDOM.abort(); }
  }
});

test("unquoted HTML values preserve query parameters and recover unexpected characters", () => {
  const {document,window} = parseHTMLDocument(`<script src=common.js?pipe=sub&amp;q=a=b></script>
    <div data-a=one"two'three\\four\`five data-b==first data-c='x=y > z' data-d="a=b c" hidden></div>
    <a href=/path?first=1&next=2></a>`, "https://example.test/");
  try {
    expect(document.querySelector("script").getAttribute("src")).toBe("common.js?pipe=sub&q=a=b");
    const node = document.querySelector("div");
    expect(node.getAttribute("data-a")).toBe("one\"two'three\\four`five");
    expect(node.getAttribute("data-b")).toBe("=first");
    expect(node.getAttribute("data-c")).toBe("x=y > z");
    expect(node.getAttribute("data-d")).toBe("a=b c");
    expect(node.hasAttribute("hidden")).toBe(true);
    expect(document.querySelector("a").href).toBe("https://example.test/path?first=1&next=2");
  } finally { window.happyDOM.abort(); }
});

test('implicit head consumes only leading HTML whitespace in a mixed text node',()=>{
  for(const [markup,text] of [
    ['<title>head</title>\n\t  first word','first word'],
    ['<script></script>\n&nbsp;second','\u00a0second'],
    ['<title>head</title><body>\n  third','\n  third'],
  ]){
    const {window,document}=parseHTMLDocument(markup);
    try {expect(document.body.textContent).toBe(text);}
    finally {window.happyDOM.close();}
  }
});

test("tables respect paragraph scope and the document mode at the start tag", () => {
  for (const [doctype, url, quirks] of [
    ["<!doctype html>", "about:blank", false],
    ["", "about:blank", true],
    ["", "about:srcdoc", false],
    ['<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Frameset//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-frameset.dtd">', "about:blank", false],
    ['<!DOCTYPE html SYSTEM "http://www.ibm.com/data/dtd/v11/ibmxhtml1-transitional.dtd">', "about:blank", true],
  ]) {
    const {document, window} = parseHTMLDocument(doctype +
      '<div id=wrap><p id=x><table><tbody><tr><td><p></p></td></tr></tbody></table></p><p id=y></p></div>', url);
    try {
      const wrap = document.getElementById("wrap");
      expect(Array.from(wrap.children, el => el.localName)).toEqual(quirks ? ["p", "p"] : ["p", "table", "p", "p"]);
      expect(wrap.querySelector("table").parentNode).toBe(quirks ? wrap.firstElementChild : wrap);
      expect(Array.from(wrap.querySelectorAll("p:not(table p)"), el => el.id)).toEqual(quirks ? ["x", "y"] : ["x", "", "y"]);
      if (document.doctype) document.removeChild(document.doctype);
      wrap.innerHTML = "<p><span>text<table></table>";
      expect(wrap.querySelector("table").parentNode).toBe(quirks ? wrap.querySelector("span") : wrap);
    } finally { window.happyDOM.abort(); }
  }
});

test("an unmatched paragraph end tag is ignored before html and creates an empty paragraph in body and button scope", () => {
  const {document, window} = parseHTMLDocument("<!doctype html></p><body></p><p>start<button></p></button>tail</p>");
  try {
    expect(document.body.innerHTML).toBe("<p></p><p>start<button><p></p></button>tail</p>");
    document.body.firstElementChild.innerHTML = "text</p>after";
    expect(document.body.firstElementChild.innerHTML).toBe("text<p></p>after");
  } finally { window.happyDOM.abort(); }
});

test("links inside object fallback content cannot close the surrounding link or its containers", () => {
  const {document,window}=parseHTMLDocument('<main><article><a id="outer"><div><p><object><a id="inner">ref</a></object>more</p></div></a></article><article id="next"></article></main><aside></aside>');
  try {
    expect(document.querySelector('#inner').closest('object')?.closest('a')?.id).toBe('outer');
    expect(document.querySelector('#outer').textContent).toBe('refmore');
    expect(document.querySelector('#next').parentElement.localName).toBe('main');
    expect(document.querySelector('aside').parentElement).toBe(document.body);
  } finally {window.happyDOM.abort();}
});

test("metadata before an explicit document head keeps its parser order", () => {
  const {document,window}=parseHTMLDocument('<!doctype html><meta id=early charset=utf-8>\n<html><head><title>Title</title>'+
    '<script id=script></script></head><body><meta id=late><p>body</p></body></html>');
  try {
    expect([...document.head.children].map(node=>node.localName)).toEqual(['meta','title','script']);
    expect(document.getElementById('early').parentNode).toBe(document.head);
    expect(document.getElementById('late').parentNode).toBe(document.body);
  } finally {window.happyDOM.close();}
});
