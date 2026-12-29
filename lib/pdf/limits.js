// Check the draft before accepting a new mark and again in the worker.
// Stamps count by placement because PDFium writes an appearance for each.
export const MAX_STROKE_POINTS = 8192;

export function annotationBudget() {
  let marks = 0, points = 0, bytes = 0;
  return mark => {
    if (++marks > 2000 || (points += mark.points.length) > 100000)
      throw Error("Too many annotations or pen points. Save a copy before adding more.");
    if (mark.stamp && (bytes += mark.stamp.pixels.byteLength) > 32*1024*1024)
      throw Error("Text and image stamps exceed 32 MiB. Save a copy before adding more.");
  };
}
