import {createAnimatedImage} from './animated-image.js';
import { decodeRasterImage } from './raster-image.js';
import { isSvgImage, decodeSvgImage } from './svg-image.js';

const hostPerformance = globalThis.performance;

/**
 * Coalesce concurrent requests for the same image within one document. Each
 * consumer gets its own CanvasKit handle, sharing the underlying pixels, so
 * removing one element cannot delete another element's image. Completed
 * requests are dropped; HTTP freshness and persistent caching belong to the
 * controller's network service.
 */
export function imageCrossOrigin(element) {
  const value = element.getAttribute("crossorigin");
  return value === null ? null : value.toLowerCase() === "use-credentials" ? "include" : "same-origin";
}

export function imageRequestKey(src, credentials) {
  return JSON.stringify([src, credentials]);
}

// The document's list of available images contains completed requests,
// independent of network coalescing. A weak owner prevents the list from
// extending a decoded handle's lifetime after source removal or collection.
export class AvailableImages {
  #entries=new Map();
  clear() {this.#entries.clear();}
  add(element,resource) {
    if (!resource || resource.animation || element.tagName!=='IMG') return;
    const key=imageRequestKey(resource.requestedURL,resource.crossOrigin);
    if (this.#entries.size>=256) this.#entries.delete(this.#entries.keys().next().value);
    this.#entries.set(key,new WeakRef(element));
  }
  copy(resources,url,credentials,density) {
    const key=imageRequestKey(url,credentials);
    const owner=this.#entries.get(key)?.deref();
    const resource=owner && resources.get(owner);
    if (!resource || resource.requestedURL!==url || resource.crossOrigin!==credentials || resource.animation) {
      this.#entries.delete(key);
      return null;
    }
    return Object.freeze({...resource, density, image:resource.image.clone()});
  }
}

export function createImageResourceLoader(CanvasKit, fetchResource, fetchCors, imageChanged = () => {}, policyFor = null) {
  const documents = new WeakMap();
  const corsRequests = new WeakMap();
  const loadImage = function (document, url, credentials = null, referrerPolicy = "", initiatorUrl=null, parserElement=undefined, location=null, initiator="image", density=1) {
    const policy = policyFor?.(document);
    let redirectPolicy;
    if (policy) {
      const target = new URL(url);
      redirectPolicy = policy(target, parserElement, location??initiatorUrl);
      if (redirectPolicy === false) return Promise.reject(new TypeError('Image blocked by Content Security Policy'));
      url = target.href;
    }
    let requests = documents.get(document);
    if (!requests) documents.set(document, requests = new Map());
    // A later meta policy can change which redirects are permitted.
    const key = referrerPolicy + imageRequestKey(url, credentials)
      + (redirectPolicy ? JSON.stringify(redirectPolicy.redirects) : '');
    let entry = requests.get(key);
    if (!entry) {
      entry = { consumers: 0, ready: (async () => {
        let response;
        if (credentials !== null) {
          const request = fetchCors({ url, method: "GET", headers: [], body: null,
            mode: "cors", credentials, redirect: "follow", referrerPolicy, redirectPolicy },initiatorUrl,initiator);
          let pending = corsRequests.get(document);
          if (!pending) corsRequests.set(document, pending = new Set());
          pending.add(request);
          try {
            const result = await request;
            const body = result.body == null || result.body instanceof Uint8Array ? result.body : await Bun.readableStreamToBytes(result.body);
            response = { ...result, body };
          } finally { pending.delete(request); }
        } else response = await fetchResource(url, "image", false, false, null, false, false, initiator, referrerPolicy,
          undefined, initiatorUrl, redirectPolicy ? {redirectPolicy} : null);
        // HTML image validity depends on the returned bytes, including
        // bodies of HTTP error responses. Network and CORS errors still fail.
        if (response.status===0) throw new Error("Image network error");
        if (!response.body?.byteLength) throw new Error(`Empty image response (HTTP ${response.status})`);
        const decoded = isSvgImage(response)
          ? decodeSvgImage(CanvasKit, response.body, response.url ?? url)
          : await decodeRasterImage(CanvasKit, response.body);
        const {width, height, image} = decoded;
        const gif=response.body.length>=6 && /^GIF8[79]a$/.test(Buffer.from(response.body.subarray(0,6)).toString('ascii'));
        return { width, height, image, ...(gif ? {animationBytes:response.body} : {}), ...(decoded.svg ? {svg: decoded.svg} : {}), url: response.url ?? url, requestedURL: url, crossOrigin: credentials,
          decodedAt:hostPerformance.now(), encodedBytes:response.body.byteLength,
          originClean: credentials !== null ? true : undefined };
      })() };
      requests.set(key, entry);
    }
    entry.consumers++;
    return entry.ready.then(resource => {
      const {animationBytes,...fields}=resource;
      if (density !== 1) fields.density=density;
      const animation=animationBytes && createAnimatedImage(CanvasKit,animationBytes,()=>imageChanged(document));
      return animation ? Object.freeze({...fields,animation,get image(){return animation.image;}})
        : Object.freeze({...fields,image:resource.image.clone()});
    }).finally(() => {
      if (--entry.consumers) return;
      requests.delete(key);
      // All successful consumers already own their clone. Failures have no
      // image to release, and must allow a later request to try again.
      entry.ready.then(resource => resource.image.delete(), () => {});
    });
  };
  loadImage.cancelDocument = (document) => {
    for (const request of corsRequests.get(document) ?? []) request.abort?.();
    corsRequests.delete(document);
  };
  return loadImage;
}
