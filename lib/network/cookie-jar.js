/**
 * An RFC 6265 cookie store for the controller.
 *
 * Parsing is done here rather than with Bun.Cookie because Bun.Cookie fills
 * in Path=/ and SameSite=Lax when they are absent, and RFC 6265 needs to know
 * whether they were given (default-path, §5.1.4).
 */
import {registrableDomain} from './public-suffix.js';
// Allow room for attributes in the IPC envelope. The 4096-byte limit
// applies to the name and value together, without '=' or the attributes.
export const maxCookieAssignmentLength = 65536;
function trimWSP(text) {
  let start = 0, end = text.length;
  while (start < end && (text[start] === " " || text[start] === "\t")) start++;
  while (end > start && (text[end-1] === " " || text[end-1] === "\t")) end--;
  return text.slice(start, end);
}
// Headers use ByteString. Keep the original octets even for malformed
// UTF-8, and decode only the copies returned to script or WebDriver.
// Buffer's UTF-8 decoder preserves a leading BOM in either field.
const nonASCII = /[^\x00-\x7f]/;
const bytes = value => nonASCII.test(value) ? Buffer.from(value).toString("latin1") : value;
const utf8 = value => nonASCII.test(value) ? Buffer.from(value,"latin1").toString("utf8") : value;
const decoded = cookie => ({...cookie,name:utf8(cookie.name),value:utf8(cookie.value)});
const cookiePair = cookie => cookie.name ? cookie.name + "=" + cookie.value : cookie.value;
const securePrefix = /^__(?:secure|host|http)-/i;
const httpPrefix = /^__(?:host-)?http-/i;
const maxLifetime = 400 * 86400000;

// The controller supplies the ancestor-chain partition for third-party
// frames. First-party partitions must also include the schemeful site.
function partitionKey(target,storagePartition,topSite){
  if(storagePartition && storagePartition!=="default")return storagePartition;
  const site=siteOf(target);
  return topSite && site!==topSite ? "third-party:"+topSite : site;
}

export function cookieIdentity(cookie) {
  return JSON.stringify([cookie.name,cookie.domain,cookie.hostOnly,cookie.path,cookie.partitionKey??""]);
}

export class CookieJar {
  #cookies = [];
  #persist;

  /** Attach only to the controller jar. Script mirrors never read the database. */
  attachPersistence(rows, persist) {
    if (this.#persist || this.#cookies.length) throw Error("Profile requires a fresh CookieJar");
    this.#cookies = rows;
    this.#generation++;
    this.#documentCache = undefined;
    this.#persist = persist;
    return () => { this.#persist = undefined; };
  }

  #now;
  #documentCache;
  #generation = 0;
  #observers;

  /** Controller-only subscription. The ordinary path allocates no listeners. */
  observe(callback) {
    (this.#observers ??= new Set()).add(callback);
    return () => {
      this.#observers?.delete(callback);
      if (!this.#observers?.size) this.#observers = undefined;
    };
  }

  get generation() { return this.#generation; }

  constructor({ now = () => Date.now() } = {}) {
    this.#now = now;
  }

  /** Stores Set-Cookie header values received for `url`. `fromScript` rejects HttpOnly (document.cookie). */
  store(url, setCookies, { fromScript = false, receivedAt = this.#now(), storagePartition, topSite, headerBytes=false } = {}) {
    const target = new URL(url);
    let accepted = 0;
    for (const header of setCookies) {
      const cookie = parseSetCookie(headerBytes ? header : bytes(String(header)), target, receivedAt);
      if (!cookie) continue;
      if (fromScript && cookie.httpOnly) continue;
      if (cookie.partitionKey) cookie.partitionKey = partitionKey(target, storagePartition, topSite);
      if (target.protocol !== "https:" && !isLocalhost(target.hostname)) {
        // HTTP cannot shadow an existing Secure cookie at the same or a
        // more specific path, including through Max-Age=0 assignments.
        if (cookie.secure || this.#cookies.some(previous => previous.secure &&
            previous.name === cookie.name && previous.partitionKey === cookie.partitionKey && previous.expires > this.#now() &&
            (hostMatchesDomain(previous.domain, cookie.domain) || hostMatchesDomain(cookie.domain, previous.domain)) &&
            pathMatches(previous.path, cookie.path))) continue;
      }
      const existing = this.#cookies.findIndex((entry) =>
        entry.name === cookie.name && entry.domain === cookie.domain && entry.path === cookie.path &&
        entry.hostOnly === cookie.hostOnly && entry.partitionKey === cookie.partitionKey);
      if (existing >= 0) {
        // A script may not overwrite an HttpOnly cookie (RFC 6265bis §5.6).
        const previous = this.#cookies[existing];
        if (previous.expires > this.#now()) {
          if (fromScript && previous.httpOnly) continue;
          cookie.created = previous.created;
        }
        this.#cookies.splice(existing, 1);
      }
      this.#generation++;
      this.#documentCache = undefined;
      accepted++;
      if (this.#persist) this.#persist(cookie, existing >= 0);
      if (cookie.expires <= this.#now()) continue;
      this.#cookies.push(cookie);
    }
    if (accepted && this.#observers) for (const notify of this.#observers) notify();
    return accepted;
  }

  /**
   * The Cookie header value for a request.
   * @param {string} url request URL
   * @param {{ site?: string | null, topLevelNavigation?: boolean, method?: string, includeHttpOnly?: boolean }} context
   *   `site` is the site of the document making the request (null for browser-initiated navigations).
   */
  header(url, context) {
    return this.#matching(url, context).map(cookiePair).join("; ");
  }

  #matching(url, { site = null, topLevelNavigation = false, method = "GET", includeHttpOnly = true, storagePartition, topSite } = {}) {
    const target = new URL(url);
    const now = this.#now();
    const live = this.#cookies.filter((cookie) => cookie.expires > now);
    if (live.length !== this.#cookies.length) this.#documentCache = undefined;
    this.#cookies = live;
    const crossSite = site !== null && siteOf(target) !== site;
    let key;
    const selected = this.#cookies.filter((cookie) => {
      if (cookie.partitionKey && cookie.partitionKey !== (key ??= partitionKey(target,storagePartition,topSite))) return false;
      if (!domainMatches(cookie, target.hostname)) return false;
      if (!pathMatches(cookie.path, target.pathname || "/")) return false;
      if (cookie.secure && target.protocol !== "https:" && !isLocalhost(target.hostname)) return false;
      if (!includeHttpOnly && cookie.httpOnly) return false;
      if (crossSite) {
        if (cookie.sameSite === "strict") return false;
        const safeMethod = ["GET", "HEAD"].includes(method.toUpperCase());
        if (cookie.sameSite !== "none" && !(topLevelNavigation && safeMethod)) return false;
      }
      return true;
    });
    // Longer paths first, then earlier creation (§5.4 step 2).
    selected.sort((left, right) => right.path.length - left.path.length || left.created - right.created);
    return selected;
  }

  /** document.cookie for a document URL: same-site, non-HttpOnly. */
  documentCookie(url) {
    // Keep one exact URL only. A URL object may change its path between reads.
    if (typeof url !== "string") return utf8(this.header(url, { includeHttpOnly: false }));
    const cached = this.#documentCache;
    if (cached?.url === url && cached.expires > this.#now()) return cached.value;
    const cookies = this.#matching(url, { includeHttpOnly: false });
    let expires = Infinity;
    for (const cookie of cookies) expires = Math.min(expires, cookie.expires);
    const value = utf8(cookies.map(cookiePair).join("; "));
    this.#documentCache = { url, expires, value };
    return value;
  }

  /** Independent records visible to script at this document path, in Cookie header order. */
  documentRecords(url,storagePartition) {
    return this.#matching(url, { includeHttpOnly: false,storagePartition }).map(decoded);
  }

  /** Copies for controller operations such as WebDriver. Includes HttpOnly cookies. */
  recordsFor(url) {
    return this.#matching(url).map(decoded);
  }

  // Controller operation for deleting cookies associated with a document.
  // Include HttpOnly, retaining cookies at other paths, schemes and hosts.
  deleteFor(url) {
    const matches=new Set(this.#matching(url));
    if(!matches.size)return 0;
    this.#cookies=this.#cookies.filter(cookie=>!matches.has(cookie));
    this.#generation++;
    this.#documentCache=undefined;
    if(this.#persist)for(const cookie of matches)this.#persist({...cookie,expires:0},true);
    if (this.#observers) for (const notify of this.#observers) notify();
    return matches.size;
  }

  /** Non-HttpOnly records a renderer of this origin may mirror, including all paths. */
  scriptSnapshot(url,storagePartition) {
    const target = new URL(url), now = this.#now();
    let key;
    return this.#cookies.filter(cookie => !cookie.httpOnly && cookie.expires > now
      && (!cookie.partitionKey || cookie.partitionKey === (key ??= partitionKey(target,storagePartition)))
      && domainMatches(cookie, target.hostname)
      && (!cookie.secure || target.protocol === "https:" || isLocalhost(target.hostname)))
      // A mirror sees only its own partition and never chooses the key.
      .map(cookie => cookie.partitionKey ? {...cookie,partitionKey:siteOf(target)} : {...cookie});
  }

  /** Replace a renderer's script-only mirror with a trusted controller snapshot. */
  replaceScriptSnapshot(cookies) {
    this.#generation++;
    this.#documentCache = undefined;
    const now = this.#now();
    this.#cookies = cookies.filter(cookie => !cookie.httpOnly && cookie.expires > now)
      .map(cookie => ({ ...cookie, httpOnly: false }));
  }

  get size() {
    return this.#cookies.length;
  }
}

/** Schemeful site, using the host itself when it has no registrable domain. */
export function siteOf(url) {
  const target = typeof url === "string" ? new URL(url) : url;
  if (target.protocol !== "http:" && target.protocol !== "https:") return `${target.protocol}opaque`;
  const host = target.hostname;
  return `${target.protocol}//${registrableDomain(host)??host}`;
}

function parseSetCookie(header, url, now) {
  header = String(header);
  if (/[\x00-\x08\x0a-\x1f\x7f]/.test(header)) return null;
  const [pair, ...attributes] = header.split(";");
  const equals = pair.indexOf("=");
  const name = equals < 0 ? "" : trimWSP(pair.slice(0, equals));
  const value = trimWSP(pair.slice(equals + 1));
  if (!name && (!value || securePrefix.test(value))) return null;
  if (name.length + value.length > 4096) return null;
  const cookie = {
    name,
    value,
    domain: url.hostname.toLowerCase(),
    hostOnly: true,
    path: defaultPath(url),
    expires: Infinity,
    secure: false,
    httpOnly: false,
    sameSite: "lax",
    created: now,
  };
  let maxAge = null, domain = "", path;
  for (const attribute of attributes) {
    const index = attribute.indexOf("=");
    const key = trimWSP(index < 0 ? attribute : attribute.slice(0, index)).toLowerCase();
    const argument = index < 0 ? "" : trimWSP(attribute.slice(index + 1));
    if (argument.length > 1024) continue;
    switch (key) {
      case "expires": {
        const time = Date.parse(argument);
        if (Number.isFinite(time)) cookie.expires = time;
        break;
      }
      case "max-age":
        if (/^-?\d+$/.test(argument)) maxAge = Number(argument);
        break;
      case "domain":
        if (argument) domain = argument.replace(/^\./, "").toLowerCase();
        break;
      case "path":
        path = argument;
        break;
      case "partitioned":
        cookie.partitionKey = true;
        break;
      case "secure":
        cookie.secure = true;
        break;
      case "httponly":
        cookie.httpOnly = true;
        break;
      case "samesite": {
        const mode = argument.toLowerCase();
        cookie.sameSite = ["strict", "lax", "none"].includes(mode) ? mode : "lax";
        break;
      }
      default:
        break;
    }
  }
  if ((cookie.partitionKey || securePrefix.test(name)) && !cookie.secure) return null;
  if (httpPrefix.test(name) && !cookie.httpOnly) return null;
  if (/^__host-/i.test(name) && (domain || path !== "/")) return null;
  if (cookie.sameSite === "none" && !cookie.secure) return null;
  if (domain) {
    if (!hostMatchesDomain(cookie.domain, domain)) return null;
    const suffix = !registrableDomain(domain);
    if (suffix && domain !== cookie.domain) return null;
    cookie.domain = domain;
    cookie.hostOnly = suffix;
  }
  if (path?.startsWith("/")) cookie.path = path;
  if (maxAge !== null) cookie.expires = maxAge <= 0 ? -Infinity : now + Math.min(maxLifetime, maxAge * 1000);
  else if (cookie.expires !== Infinity) cookie.expires = Math.min(cookie.expires, now + maxLifetime);
  return cookie;
}

/** RFC 6265 §5.1.4 default-path: the request path up to (not including) its last "/". */
function defaultPath(url) {
  const path = url.pathname || "/";
  if (!path.startsWith("/")) return "/";
  const last = path.lastIndexOf("/");
  return last <= 0 ? "/" : path.slice(0, last);
}

function hostMatchesDomain(host, domain) {
  return host === domain || (host.endsWith(`.${domain}`) && !/^[\d.]+$/.test(host));
}

function domainMatches(cookie, host) {
  const hostname = host.toLowerCase();
  return cookie.hostOnly ? hostname === cookie.domain : hostMatchesDomain(hostname, cookie.domain);
}

/** RFC 6265 §5.1.4 path-match. */
function pathMatches(cookiePath, requestPath) {
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  return cookiePath.endsWith("/") || requestPath[cookiePath.length] === "/";
}

function isLocalhost(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}
