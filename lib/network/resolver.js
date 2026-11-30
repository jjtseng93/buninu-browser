/**
 * Host resolution for the controller's network service.
 *
 * glibc's getaddrinfo() for an unspecified family sends the A and AAAA
 * queries at the same moment from one UDP socket. Some network paths (NAT
 * and connection tracking, as on phones and in containers) drop one of two
 * such packets, and the resolver then waits its full timeout, 5 seconds by
 * default, before retrying. The usual cure is `options single-request-reopen`
 * in /etc/resolv.conf, which a browser cannot count on.
 *
 * So each family is looked up on its own (one query per getaddrinfo call,
 * each with its own socket), and requests connect to an address directly
 * while keeping the host name for the Host header and for TLS (SNI and
 * certificate verification). This also covers musl, which has no such option.
 *
 * `localhost` and `*.localhost` are loopback without asking anyone (RFC 6761
 * §6.3, as Chrome and Bun's own socket resolver do): node:dns hands them to
 * the system getaddrinfo(), which needs an /etc/hosts entry that minimal
 * systems (an initramfs, containers) may not have.
 */
import { lookup as systemLookup } from "node:dns/promises";
import { isIP } from "node:net";

const DEFAULT_TTL_MS = 60_000;
const LOOPBACK = Object.freeze([
  Object.freeze({ address: "127.0.0.1", family: 4 }),
  Object.freeze({ address: "::1", family: 6 }),
]);
const LOOPBACK_BATCHES = Object.freeze([Promise.resolve(LOOPBACK)]);
// Errors that mean "this address did not answer": try the next one.
const CONNECT_ERRORS = new Set([
  "ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "EADDRNOTAVAIL",
  "ConnectionRefused", "FailedToOpenSocket", "NetworkUnreachable", "HostUnreachable", "ConnectionTimedOut",
]);

export class HostResolver {
  #cache = new Map();
  #lookup;
  #ttl;
  #now;

  /**
   * @param {{ lookup?: typeof systemLookup, ttl?: number, now?: () => number }} options
   */
  constructor({ lookup = systemLookup, ttl = DEFAULT_TTL_MS, now = () => Date.now() } = {}) {
    this.#lookup = lookup;
    this.#ttl = ttl;
    this.#now = now;
  }

  /** Addresses for a host name, IPv4 first, then IPv6. */
  addresses(hostname) {
    return Promise.all(this.addressBatches(hostname)).then(groups => groups.flat());
  }

  /** Allows a connection to start once its preferred family is available. */
  addressBatches(hostname) {
    const name = hostname.toLowerCase();
    if (isLocalhostName(name)) return LOOPBACK_BATCHES;
    const cached = this.#cache.get(name);
    if (cached && cached.expires > this.#now()) return cached.batches;
    const errors = [];
    const ipv4 = this.#resolveFamily(name, 4, errors);
    const ipv6 = this.#resolveFamily(name, 6, errors);
    // Expose IPv4 immediately. Report a DNS error only after both families
    // have finished without addresses, through the same batch fetch consumes.
    const lastBatch = Promise.all([ipv4, ipv6]).then(([v4, v6]) => {
      if (v4.length || v6.length) return v6;
      const cause = errors.find(error => error?.code && error.code !== "ENOTFOUND" && error.code !== "ENODATA") ?? errors[0];
      throw resolutionError(name, cause);
    });
    const entry = { batches: [ipv4, lastBatch], expires: this.#now() + this.#ttl };
    this.#cache.set(name, entry);
    // A failed lookup is not remembered.
    lastBatch.catch(() => {
      if (this.#cache.get(name) === entry) this.#cache.delete(name);
    });
    return entry.batches;
  }

  async #resolveFamily(name, family, errors) {
    try {
      const result = await this.#lookup(name, { family, all: true });
      return result.map(({ address, family }) => ({ address, family }));
    } catch (error) {
      errors.push(error);
      return [];
    }
  }
}

/** `localhost` or a name under `.localhost` (one trailing dot allowed), lowercase. */
export function isLocalhostName(name) {
  const host = name.endsWith(".") ? name.slice(0, -1) : name;
  return host === "localhost" || host.endsWith(".localhost");
}

/**
 * fetch() that connects to a resolved address, keeping the host name for the
 * Host header and TLS. IP literals and non-HTTP URLs go to `fetchImpl` as is.
 */
export async function fetchResolved(fetchImpl, resolver, url, init = {}) {
  const target = new URL(url);
  const hostname = target.hostname.replace(/^\[(.*)\]$/, "$1");
  if (!["http:", "https:"].includes(target.protocol) || isIP(hostname)) return fetchImpl(url, init);
  const batches = typeof resolver.addressBatches === "function"
    ? resolver.addressBatches(hostname) : [resolver.addresses(hostname)];
  let lastError;
  for (const batch of batches) {
    for (const { address, family } of await batch) {
      const direct = new URL(target.href);
      direct.hostname = family === 6 ? `[${address}]` : address;
      const headers = new Headers(init.headers);
      headers.set("host", target.host);
      const tls = target.protocol === "https:" ? { ...init.tls, serverName: hostname } : init.tls;
      try {
        return await fetchImpl(direct.href, { ...init, headers, ...(tls ? { tls } : {}) });
      } catch (error) {
        if (!CONNECT_ERRORS.has(error?.code)) throw error;
        lastError = error;
      }
    }
  }
  throw lastError ?? resolutionError(hostname);
}

function resolutionError(hostname, cause) {
  const code = cause?.code ?? "ENOTFOUND";
  return Object.assign(new TypeError(`Unable to resolve ${hostname} (${code})`, { cause }), { code });
}
