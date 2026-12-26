const plans = new Map();
export function fftPlan(size) {
  let plan = plans.get(size);
  if (plan) return plan;
  const reverse = new Uint16Array(size);
  const cos = new Float64Array(size / 2), sin = new Float64Array(size / 2);
  for (let i = 1; i < size; i++) reverse[i] = (reverse[i >> 1] >> 1) | ((i & 1) * size / 2);
  for (let k = 0; k < size / 2; k++) {
    cos[k] = Math.cos(2 * Math.PI * k / size);
    sin[k] = Math.sin(2 * Math.PI * k / size);
  }
  plan = (real, imag, inverse) => {
    for (let i = 0; i < size; i++) {
      const j = reverse[i];
      if (j <= i) continue;
      const r = real[i], b = imag[i];
      real[i] = real[j]; imag[i] = imag[j]; real[j] = r; imag[j] = b;
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const a = start + k, b = a + half, c = cos[k * step], s = inverse ? sin[k * step] : -sin[k * step];
          const r = c * real[b] - s * imag[b], j = s * real[b] + c * imag[b];
          real[b] = real[a] - r; imag[b] = imag[a] - j;
          real[a] += r; imag[a] += j;
        }
      }
    }
    if (inverse) for (let i = 0; i < size; i++) real[i] /= size;
  };
  plans.set(size, plan);
  return plan;
}
