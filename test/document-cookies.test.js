import { expect, test } from "bun:test";
import { CookieJar } from "../lib/network/cookie-jar.js";
import { DocumentCookies } from "../lib/renderer/document-cookies.js";

const url = "https://page.test/app/index.html";
const pairs = value => value.split("; ").filter(Boolean).sort();
function fixture() {
  let now = 100000, revision = 0;
  const sent = [], jar = new CookieJar({ now: () => now });
  const mirror = new DocumentCookies((value, url, sequence) => sent.push({ value, url, sequence }), () => now);
  const snapshot = (acknowledged = 0) => ({ revision: ++revision, acknowledged, cookies: jar.scriptSnapshot(url) });
  return { jar, mirror, sent, snapshot, advance: ms => { now += ms; } };
}

test("a delayed snapshot retains newer setters and unrelated server cookies, then acknowledges them", () => {
  const { jar, mirror, sent, snapshot } = fixture();
  jar.store(url, ["key=before; Path=/"]);
  mirror.accept(snapshot());
  mirror.set(url, "key=after; Path=/");
  jar.store(url, ["server=2; Path=/", "secret=hidden; Path=/; HttpOnly"]);
  const delayed = snapshot();
  expect(mirror.accept(delayed)).toBe(true);
  expect(pairs(mirror.get(url))).toEqual(["key=after", "server=2"]);
  expect(JSON.stringify(delayed)).not.toContain("secret");
  jar.store(sent[0].url, [sent[0].value], { fromScript: true });
  const acknowledged = snapshot(sent[0].sequence);
  mirror.accept(acknowledged);
  expect(pairs(mirror.get(url))).toEqual(pairs(jar.documentCookie(url)));
  expect(mirror.accept(delayed)).toBe(false);
  expect(mirror.accept({ ...delayed, revision: acknowledged.revision + 1 })).toBe(false);
  expect(pairs(mirror.get(url))).toEqual(["key=after", "server=2"]);
  // Once acknowledged, a later server overwrite is authoritative.
  jar.store(url, ["key=server; Path=/"]);
  mirror.accept(snapshot(sent[0].sequence));
  expect(pairs(mirror.get(url))).toEqual(["key=server", "server=2"]);
});

test("pending setters and deletions retain cookie Path, Domain, and Secure rules", () => {
  const { jar, mirror, snapshot } = fixture();
  jar.store(url, ["key=root; Path=/", "key=app; Path=/app", "parent=1; Domain=page.test; Path=/"]);
  mirror.accept(snapshot());
  mirror.set(url, "key=new; Path=/app");
  mirror.set(url, "rejected=1; Domain=other.test");
  mirror.accept(snapshot());
  expect(pairs(mirror.get(url))).toEqual(["key=new", "key=root", "parent=1"]);
  expect(pairs(mirror.get("https://page.test/other"))).toEqual(["key=root", "parent=1"]);
  expect(mirror.get("https://sub.page.test/app/")).toBe("parent=1");
  mirror.set(url, "key=; Path=/app; Max-Age=0");
  jar.store(url, ["unrelated=3; Path=/"]);
  mirror.accept(snapshot());
  expect(pairs(mirror.get(url))).toEqual(["key=root", "parent=1", "unrelated=3"]);
  mirror.set("http://page.test/app/", "secure=1; Secure; Path=/");
  expect(mirror.get(url)).not.toContain("secure=");
});

test("replaying an unacknowledged Max-Age cookie does not restart its lifetime", () => {
  const { mirror, snapshot, advance } = fixture();
  mirror.accept(snapshot());
  mirror.set(url, "short=1; Max-Age=2; Path=/");
  advance(1500);
  mirror.accept(snapshot());
  expect(mirror.get(url)).toBe("short=1");
  advance(600);
  mirror.accept(snapshot());
  expect(mirror.get(url)).toBe("");
});

test("snapshot records exclude HttpOnly and unrelated hosts and cannot share mutable jar records", () => {
  const { jar } = fixture();
  jar.store(url, ["public=1; Path=/", "private=secret; Path=/; HttpOnly", "path=1; Path=/elsewhere"]);
  jar.store("https://other.test/", ["other=secret; Path=/"]);
  const records = jar.scriptSnapshot(url);
  expect(records.map(cookie => cookie.name).sort()).toEqual(["path", "public"]);
  records[0].value = "changed";
  expect(jar.documentCookie(url)).toBe("public=1");
  const mirror = new CookieJar();
  mirror.replaceScriptSnapshot(records);
  records[0].value = "changed again";
  expect(mirror.documentCookie(url)).toBe("public=changed");
});

test("legacy string-only embedders retain replacement semantics", () => {
  const mirror = new DocumentCookies();
  mirror.seed(url, "first=1; second=2");
  expect(pairs(mirror.get(url))).toEqual(["first=1", "second=2"]);
  mirror.seed(url, "second=3", true);
  expect(mirror.get(url)).toBe("second=3");
  mirror.seed(url, "", true);
  expect(mirror.get(url)).toBe("");
  mirror.seed(url, "id=app; id=root; other=1", true);
  expect(mirror.get(url)).toBe("id=app; id=root; other=1");
  mirror.set(url, "other=2; Path=/");
  expect(mirror.get(url)).toBe("id=app; id=root; other=2");
  mirror.set(url, "id=; Max-Age=0");
  expect(mirror.get(url)).toBe("other=2");
});

test("unacknowledged legacy setters do not replay after the snapshot protocol is established", () => {
  const { mirror, snapshot } = fixture();
  for (let i = 0; i < 1000; i++) mirror.set(url, `legacy=${i}; Path=/`);
  expect(mirror.get(url)).toBe("legacy=999");
  mirror.accept(snapshot());
  expect(mirror.get(url)).toBe("");
});

test("an HttpOnly overwrite is rejected by the controller without exposing its value", () => {
  const { jar, mirror, sent, snapshot } = fixture();
  jar.store(url, ["private=hidden; HttpOnly; Path=/", "public=visible; Path=/"]);
  mirror.accept(snapshot());
  mirror.set(url, "private=attempted; Path=/");
  jar.store(sent[0].url, [sent[0].value], { fromScript: true });
  const state = snapshot(sent[0].sequence);
  expect(JSON.stringify(state)).not.toContain("hidden");
  mirror.accept(state);
  expect(mirror.get(url)).toBe("public=visible");
  expect(jar.header(url)).toBe("private=hidden; public=visible");
});

test("document cookie records preserve path order, metadata and script visibility", () => {
  const {jar, advance} = fixture();
  jar.store(url, ["key=root; Path=/", "key=local; Path=/app; Secure; Max-Age=1",
    "other=hidden; Path=/other", "private=hidden; HttpOnly; Path=/"]);
  const entries = jar.documentRecords(url);
  expect(entries.map(c => [c.value,c.path,c.secure])).toEqual([
    ["local","/app",true], ["root","/",false]
  ]);
  entries[0].value = "changed";
  expect(jar.documentCookie(url)).toBe("key=local; key=root");
  advance(1001);
  expect(jar.documentRecords(url).map(c => c.name)).toEqual(["key"]);
});

test("cookie write results distinguish rejection, replacement and accepted expiry", () => {
  const {jar, advance} = fixture();
  jar.store(url, ["key=private; HttpOnly; Max-Age=1; Path=/"]);
  const write = header => jar.store(url, [header], {fromScript:true});
  expect(write("key=visible; Path=/")).toBe(0);
  expect(write("key=; Max-Age=0; Path=/")).toBe(0);
  expect(jar.header(url)).toBe("key=private");
  advance(1001);
  expect(write("key=visible; Path=/")).toBe(1);
  expect(jar.documentCookie(url)).toBe("key=visible");
  expect(write("key=; Max-Age=0; Path=/")).toBe(1);
  expect(jar.documentCookie(url)).toBe("");
  expect(write("bad=1; Domain=other.test")).toBe(0);
});

test("concurrent confirmed writes resolve by sequence after the authoritative snapshot", async () => {
  const {jar, mirror, snapshot, sent} = fixture();
  mirror.accept(snapshot());
  const first = mirror.setConfirmed(url, "visible=1; Path=/");
  const second = mirror.setConfirmed(url, "hidden=2; Path=/");
  expect(mirror.get(url)).toBe("");
  jar.store(url, ["visible=1; Path=/", "hidden=secret; Path=/; HttpOnly"]);
  const older = snapshot(sent[0].sequence), newer = snapshot(sent[1].sequence);
  mirror.confirm(newer, sent[1].sequence, false);
  mirror.confirm(older, sent[0].sequence, true);
  expect(await Promise.all([first, second])).toEqual([true, false]);
  expect(mirror.get(url)).toBe("visible=1");
});

test("repeated document.cookie reads respect expiry, paths, overwrites and snapshot replacement", () => {
  const { jar, advance } = fixture();
  jar.store(url, ["key=app; Path=/app; Max-Age=1", "key=root; Path=/"]);
  expect(jar.documentCookie(url)).toBe("key=app; key=root");
  expect(jar.documentCookie(url)).toBe("key=app; key=root");
  advance(1000);
  expect(jar.documentCookie(url)).toBe("key=root");
  jar.store(url, ["key=private; HttpOnly; Path=/"]);
  expect(jar.documentCookie(url)).toBe("");
  jar.store(url, ["key=next; Path=/app"]);
  expect(jar.documentCookie(url)).toBe("key=next");
  const target = new URL(url);
  expect(jar.documentCookie(target)).toBe("key=next");
  target.pathname = "/";
  expect(jar.documentCookie(target)).toBe("");
  expect(jar.documentCookie(target.href)).toBe("");
  expect(jar.documentCookie(url)).toBe("key=next");
  jar.replaceScriptSnapshot([]);
  expect(jar.documentCookie(url)).toBe("");
});
