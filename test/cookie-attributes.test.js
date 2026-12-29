import {test, expect} from "bun:test";
import {CookieJar} from "../lib/network/cookie-jar.js";

const url = "https://shop.example.com/app/page";
const http = url.replace("https:", "http:");

test("prefixes constrain both header and document cookies, even for root default paths", () => {
  const jar = new CookieJar();
  const root = new URL("/", url);
  const invalid = ["__Host-a=v; Secure", "__HOST-a=v; Secure; Path=",
    "__Host-a=v; Secure; Path=/; Path=/app", "__HoSt-a=v; Secure; Path=/; Domain=shop.example.com",
    "__Secure-b=v", "__sEcUrE-b=v; HttpOnly", "__Http-c=v; Secure",
    "__Host-Http-c=v; Secure; HttpOnly", "=__Secure-b=v", "__Host-a", "x=v; SameSite=None"];
  for (const fromScript of [true,false]) expect(jar.store(root, invalid, {fromScript})).toBe(0);
  expect(jar.store(root, ["__Host-a=v; Secure; Path=/", "__Host-Http-c=v; Secure; Path=/; HttpOnly"])).toBe(2);
  const records = jar.recordsFor(url);
  expect(records.map(c=>c.httpOnly)).toEqual([false,true]);
  records[1].httpOnly = false;
  expect(jar.documentCookie(url)).toBe("__Host-a=v");
  expect(jar.header(url)).toBe("__Host-a=v; __Host-Http-c=v");
  expect(jar.store(http, ["__Host-a=; Path=/; Secure; Max-Age=0", "__Secure-b=v; Secure"])).toBe(0);
  expect(jar.header(url)).toBe("__Host-a=v; __Host-Http-c=v");
});

test("reject insecure overlays at matching and narrower paths, including expiration", () => {
  const jar = new CookieJar();
  jar.store(url, ["sid=kept; Secure; Path=/app"]);
  expect(jar.store(http, ["sid=; Max-Age=0", "sid=other; Path=/app/page; Domain=example.com"])).toBe(0);
  expect(jar.store(http, ["sid=any; Path=/"])).toBe(1);
  expect(jar.documentCookie(url)).toBe("sid=kept; sid=any");
});

test("cookie parsing preserves nameless values and enforces byte limits on separate components", () => {
  const jar = new CookieJar();
  expect(jar.store(url, [" \t a\t=\tx ", "plain", "=b=c", "=", "a=2; ignored=\x01",
    "a=3;\x7F", "n=v; Domain=invalid.test; Domain=example.com", "n=q; Path=/"+"x".repeat(1024)])).toBe(5);
  expect(jar.documentCookie(url)).toBe("a=x; b=c; n=v; n=q");
  expect(jar.store(url, ["\u00a0a=two\u00a0"])).toBe(1);
  expect(jar.documentCookie(url)).toContain("\u00a0a=two\u00a0");
  const full = "é".repeat(2047)+"z";
  expect(jar.store(url, ["k="+full+"; Secure; Path=/", "k="+full+"z; Path=/"])).toBe(1);
  expect(jar.documentCookie(url)).toContain("k="+full);
});
