const html = 'http://www.w3.org/1999/xhtml';

// A hash-name reference is literal text following the first '#'. Only map
// elements in this tree participate, even if an unrelated ID matches first.
function imageMap(image) {
  const value = image.getAttributeNS(null, 'usemap');
  const hash = value?.indexOf('#') ?? -1;
  if (hash < 0 || hash === value.length - 1) return null;
  const key = value.slice(hash + 1);
  for (const map of image.getRootNode().querySelectorAll('map')) {
    if (map.namespaceURI === html &&
        (map.getAttributeNS(null, 'id') === key || map.getAttributeNS(null, 'name') === key)) return map;
  }
  return null;
}

export function imageForArea(area) {
  const map = area.closest('map');
  if (!map || map.namespaceURI !== html) return null;
  for (const image of map.getRootNode().querySelectorAll('img[usemap]')) {
    if (image.namespaceURI === html && imageMap(image) === map) return image;
  }
  return null;
}

// HTML lists of floating-point numbers allow junk before the first number
// and ignore suffixes such as '%' up to the next ASCII separator.
function coordinates(value) {
  if (!value) return [];
  const numbers = [];
  for (const token of value.split(/[,;\t\n\f\r ]+/)) {
    const start = token.search(/[-.0-9]/);
    if (start < 0) continue;
    const number = parseFloat(token.slice(start));
    numbers.push(Number.isFinite(number) ? number : 0);
  }
  return numbers;
}

function insidePolygon(coords, x, y) {
  const length = coords.length - coords.length % 2;
  if (length < 6) return false;
  let odd = false;
  for (let a = length - 2, b = 0; b < length; a = b, b += 2) {
    const ax = coords[a], ay = coords[a + 1], bx = coords[b], by = coords[b + 1];
    if ((x - ax) * (by - ay) === (y - ay) * (bx - ax) && x >= Math.min(ax, bx) &&
        x <= Math.max(ax, bx) && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return true;
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) odd = !odd;
  }
  return odd;
}

export function areaAtPoint(image, x, y) {
  const map = imageMap(image);
  if (!map) return null;
  let fallback = null;
  for (const area of map.querySelectorAll('area')) {
    if (area.namespaceURI !== html) continue;
    const shape = area.getAttributeNS(null, 'shape')?.toLowerCase();
    if (shape === 'default') {
      fallback ??= area;
      continue;
    }
    const coords = coordinates(area.getAttributeNS(null, 'coords'));
    const [a, b, c, d] = coords;
    if (shape === 'circ' || shape === 'circle') {
      if (c > 0 && Math.hypot(x - a, y - b) <= c) return area;
    } else if (shape === 'poly' || shape === 'polygon') {
      if (insidePolygon(coords, x, y)) return area;
    } else if (coords.length >= 4 && x >= Math.min(a, c) && x <= Math.max(a, c) &&
        y >= Math.min(b, d) && y <= Math.max(b, d)) return area;
  }
  return fallback;
}
