import { expect, test } from "bun:test";
import { fetchResolved as resolveRequest, HostResolver, isLocalhostName } from "../lib/network/resolver.js";

// Resolver-only tests must not depend on the developer's proxy environment.
const fetchResolved = (send, resolver, url, init) => resolveRequest(send, resolver, url, init, {});

const lookupFrom = (table, calls = []) => async (name, { family }) => {
  calls.push(`${name}/${family}`);
  const addresses = table[`${name}/${family}`];
  if (!addresses) throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
  return addresses.map((address) => ({ address, family }));
};

test("looks each family up separately, IPv4 first, and caches for the TTL", async () => {
  const calls = [];
  let now = 0;
  const resolver = new HostResolver({
    lookup: lookupFrom({ "a.test/4": ["192.0.2.1"], "a.test/6": ["2001:db8::1"] }, calls), ttl: 1000, now: () => now,
  });
  expect(await resolver.addresses("A.test")).toEqual([
    { address: "192.0.2.1", family: 4 }, { address: "2001:db8::1", family: 6 },
  ]);
  await resolver.addresses("a.test");
  expect(calls).toEqual(["a.test/4", "a.test/6"]);
  now = 1001;
  await resolver.addresses("a.test");
  expect(calls).toHaveLength(4);
  // One family missing is fine; none is an error that is not cached.
  const v6only = new HostResolver({ lookup: lookupFrom({ "b.test/6": ["2001:db8::2"] }) });
  expect(await v6only.addresses("b.test")).toEqual([{ address: "2001:db8::2", family: 6 }]);
  await expect(v6only.addresses("c.test")).rejects.toThrow("Unable to resolve c.test");
});

test("both resolver entry points report a temporary DNS failure and retry on the next request", async () => {
  const temporary = Object.assign(new Error("temporary failure"), { code: "EAI_AGAIN" });
  const absent = Object.assign(new Error("no records"), { code: "ENOTFOUND" });
  for (const failingFamily of [4, 6]) {
    let recovered = false;
    const resolver = new HostResolver({ lookup: async (_name, { family }) => {
      if (family !== failingFamily) throw absent;
      if (!recovered) throw temporary;
      return [{ address: family === 4 ? "127.0.0.1" : "::1", family }];
    } });
    const fetch = () => fetchResolved(url => new Response(url), resolver, "http://a.test/");
    const expected = { code: "EAI_AGAIN", message: "Unable to resolve a.test (EAI_AGAIN)", cause: temporary };
    await expect(resolver.addresses("a.test")).rejects.toMatchObject(expected);
    await expect(fetch()).rejects.toMatchObject(expected);
    recovered = true;
    expect(await (await fetch()).text()).toBe(failingFamily === 4 ? "http://127.0.0.1/" : "http://[::1]/");
  }
});

test("reports a missing host when both families have no records", async () => {
  const resolver = new HostResolver({ lookup: lookupFrom({}) });
  await expect(fetchResolved(() => { throw new Error("unexpected connection"); }, resolver, "https://missing.test/"))
    .rejects.toMatchObject({ code: "ENOTFOUND", message: "Unable to resolve missing.test (ENOTFOUND)" });
});

test("connects to the address with the host name in Host and TLS, falling back on connect errors", async () => {
  const resolver = new HostResolver({ lookup: lookupFrom({ "a.test/4": ["192.0.2.1"], "a.test/6": ["2001:db8::1"] }) });
  const seen = [];
  const fakeFetch = async (url, init) => {
    seen.push({ url, host: new Headers(init.headers).get("host"), serverName: init.tls?.serverName });
    if (url.includes("192.0.2.1")) throw Object.assign(new Error("refused"), { code: "ConnectionRefused" });
    return new Response("ok");
  };
  const response = await fetchResolved(fakeFetch, resolver, "https://a.test:8443/p?q=1", { headers: { accept: "*/*" } });
  expect(await response.text()).toBe("ok");
  expect(seen).toEqual([
    { url: "https://192.0.2.1:8443/p?q=1", host: "a.test:8443", serverName: "a.test" },
    { url: "https://[2001:db8::1]:8443/p?q=1", host: "a.test:8443", serverName: "a.test" },
  ]);
  // IP literals are not resolved; other errors are not retried.
  seen.length = 0;
  await fetchResolved(fakeFetch, resolver, "http://[::1]/", {});
  expect(seen[0].url).toBe("http://[::1]/");
  const failing = async () => { throw Object.assign(new Error("bad cert"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" }); };
  await expect(fetchResolved(failing, resolver, "https://a.test/", {})).rejects.toThrow("bad cert");
});

test("localhost names are loopback without a lookup (no /etc/hosts needed)", async () => {
  const resolver = new HostResolver({ lookup: async () => { throw Object.assign(new Error("no hosts"), { code: "ENOTFOUND" }); } });
  const loopback = [{ address: "127.0.0.1", family: 4 }, { address: "::1", family: 6 }];
  for (const name of ["localhost", "LocalHost", "localhost.", "app.localhost", "a.b.localhost."]) {
    expect(await resolver.addresses(name)).toEqual(loopback);
  }
  for (const name of ["localhost.com", "notlocalhost", "localhost..", "my-localhost"]) {
    expect(isLocalhostName(name)).toBe(false);
  }
});

test("IPv4 starts while the IPv6 lookup is pending, using the same cached lookups for fallback", async () => {
  const v6 = Promise.withResolvers(), firstCall = Promise.withResolvers();
  let calls = 0;
  const resolver = new HostResolver({ lookup: async (_host, {family}) => {
    calls++;
    return family === 4 ? [{ address: "192.0.2.1", family }] : v6.promise;
  } });
  const visited = [];
  const pending = fetchResolved(async url => {
    visited.push(url);
    firstCall.resolve();
    if (visited.length === 1) throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
    return new Response("fallback");
  }, resolver, "https://a.test/");
  await Promise.race([firstCall.promise, Bun.sleep(200).then(() => { throw new Error("IPv4 was blocked by IPv6 resolution"); })]);
  expect(visited).toEqual(["https://192.0.2.1/"]);
  v6.resolve([{ address: "2001:db8::1", family: 6 }]);
  expect(await (await pending).text()).toBe("fallback");
  expect(visited).toEqual(["https://192.0.2.1/", "https://[2001:db8::1]/"]);
  await resolver.addresses("a.test");
  expect(calls).toBe(2);
});

test("only the applicable proxy keeps a hostname and bypasses both DNS lookups", async () => {
  const calls = [];
  const resolver = new HostResolver({lookup: lookupFrom({"a.test/4":["192.0.2.1"]}, calls)});
  const send = (url, init) => [url, init.proxy];
  const origin = "https://a.test:8443/request";
  const proxy = "http://proxy.test:8000";
  for (const env of [{}, {HTTP_PROXY:proxy}, {https_proxy:""}, {ALL_PROXY:"socks5://proxy.test:8000"}]) {
    expect(await resolveRequest(send, resolver, origin, {}, env)).toEqual(["https://192.0.2.1:8443/request", undefined]);
  }
  expect(calls).toEqual(["a.test/4", "a.test/6"]);
  const noDNS = {addresses() { throw Error("unexpected local lookup"); }};
  for (const env of [
    {HTTPS_PROXY:proxy}, {https_proxy:proxy, HTTPS_PROXY:"http://other.test"}, {https_proxy:"", HTTPS_PROXY:proxy},
    {all_proxy:proxy}, {ALL_PROXY:"proxy.test:8000"}, {HTTPS_PROXY:proxy, NO_PROXY:"a.test:443"},
    {HTTPS_PROXY:proxy, NO_PROXY:"not-a.test, test.invalid"}, {HTTPS_PROXY:proxy, no_proxy:"elsewhere", NO_PROXY:"*"},
  ]) {
    expect(await resolveRequest(send, noDNS, origin, {}, env)).toEqual([origin, {url:proxy, respectNoProxy:false}]);
  }
});

test("bypassed HTTPS uses the original Host and SNI without waiting for a stalled AAAA lookup", async () => {
  const calls = [];
  const resolver = new HostResolver({lookup: async (name,{family}) => {
    calls.push([name,family]);
    return family === 4 ? [{address:"192.0.2.1",family}] : new Promise(()=>{});
  }});
  for (const list of ["*", "a.test", "TEST", ".test", "*.test", "a.test.", "other.test a.test:0443", "a.test:443"]) {
    const env = {HTTPS_PROXY:"http://proxy.test", no_proxy:"", NO_PROXY:list};
    const send = (url, init) => [url,init.headers.get("host"),init.tls.serverName,init.proxy];
    expect(await resolveRequest(send,resolver,"https://a.test./path",{},env))
      .toEqual(["https://192.0.2.1/path","a.test.","a.test.",false]);
  }
  expect(calls).toEqual([["a.test.",4],["a.test.",6]]);
}, 1500);

test("native proxy routing survives redirects, localhost and a refused HTTPS tunnel", async () => {
  // Run the real fetch with proxy environment variables confined to this child.
  const child = Bun.spawn([process.execPath, new URL("fixtures/resolver-proxy.js", import.meta.url).pathname],
    {stdout:"pipe", stderr:"pipe"});
  const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  expect({code, err}).toEqual({code:0, err:""});
  expect(JSON.parse(out)).toEqual({
    proxy:["GET http://outside.invalid/start HTTP/1.1","CONNECT secure.invalid:443 HTTP/1.1"],
    direct:["app.internal.invalid","app.localhost"],
    dns:[["app.internal.invalid",4],["app.internal.invalid",6]],
  });
}, 10000);
