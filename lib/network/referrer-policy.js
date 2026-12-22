// Referrer Policy §8. Header lists, markup keywords and RequestInit enums
// have different parsing rules. An empty policy means "inherit".
export const defaultReferrerPolicy = "strict-origin-when-cross-origin";
const policies = new Set(["no-referrer", "no-referrer-when-downgrade", "origin",
  "origin-when-cross-origin", "same-origin", "strict-origin", defaultReferrerPolicy, "unsafe-url"]);

export function referrerPolicy(value, legacy = false) {
  if (typeof value !== "string") return "";
  const keyword = value.toLowerCase();
  if (policies.has(keyword)) return keyword;
  if (legacy) switch (keyword) {
    case "never": case "none": return "no-referrer";
    case "always": return "unsafe-url";
    case "default": return defaultReferrerPolicy;
    case "origin-when-crossorigin": return "origin-when-cross-origin";
  }
  return "";
}

export function parseReferrerPolicy(value, legacy = false) {
  if (!value) return "";
  let result = "";
  for (const part of value.split(",")) {
    const token = part.trim();
    // Unknown keywords can be future extensions. A malformed token
    // (e.g. two keywords without the comma) invalidates the entire list.
    if (/[^a-z\t -]/i.test(part) || /[\t ]/.test(token)) return "";
    result = referrerPolicy(token, legacy) || result;
  }
  return result;
}

export function responseReferrerPolicy(headers) {
  let list = "";
  for (const [key,value] of headers ?? []) {
    if (key.toLowerCase() === "referrer-policy") list += "," + value;
  }
  return parseReferrerPolicy(list);
}

export function trustworthyHttpUrl(url) {
  const local = url.hostname === "localhost" || url.hostname.endsWith(".localhost")
    || url.hostname === "[::1]" || /^127(?:\.\d+){3}$/.test(url.hostname);
  return url.protocol === "https:" || (url.protocol === "http:" && local);
}

// The controller supplies the authoritative document URL. An explicit
// Fetch referrer may suppress the header or select a same-origin URL, but
// cannot rewrite the origin used for CORS, cookies or fetch metadata.
export function referrerSource(documentUrl, explicit) {
  if (explicit === "") return "";
  if (typeof explicit === "string" && explicit !== "about:client") {
    try {
      const url = new URL(explicit);
      if (url.origin !== "null" && url.origin === new URL(documentUrl).origin) return url.href;
    } catch {}
  }
  return documentUrl;
}

export function determineReferrer(referrer, target, policy) {
  if (!referrer || policy === "no-referrer") return "";
  const from = new URL(referrer);
  if (from.protocol !== "https:" && from.protocol !== "http:") return "";
  from.username = ""; from.password = ""; from.hash = "";
  const origin = from.origin + "/";
  const full = from.href.length > 4096 ? origin : from.href;
  const same = from.origin === target.origin;
  switch (policy) {
    case "unsafe-url": return full;
    case "origin": return origin;
    case "origin-when-cross-origin": return same ? full : origin;
    case "same-origin": return same ? full : "";
  }
  if (trustworthyHttpUrl(from) && !trustworthyHttpUrl(target)) return "";
  if (policy === "no-referrer-when-downgrade") return full;
  return policy === "strict-origin" || !same ? origin : full;
}
