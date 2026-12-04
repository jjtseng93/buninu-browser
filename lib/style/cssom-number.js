// CSSOM numeric output follows Blink's CSSNumericLiteralValue::FormatNumber
// (BSD): six significant decimal digits, shortest fixed/scientific spelling
// for that precision, and round-to-even. This is an output boundary only.
// JS toPrecision() rounds exact midpoints away from zero. Round the exact
// IEEE-754 fraction instead, including subnormals and decimal exponent carry.
const bits = new DataView(new ArrayBuffer(8));
const fractionMask = (1n << 52n) - 1n;
export function serializeCSSNumber(value) {
  if (value === 0) return '0';
  if (!Number.isFinite(value)) return value === Infinity ? 'infinity' : value === -Infinity ? '-infinity' : 'NaN';
  if (Number.isInteger(value) && Math.abs(value) <= 999999) return String(value);
  const negative = value < 0, magnitude = Math.abs(value);
  let exponent = Number(magnitude.toExponential().split('e')[1]);
  bits.setFloat64(0, magnitude);
  const encoded = bits.getBigUint64(0), binaryExponent = Number(encoded >> 52n);
  let numerator = encoded & fractionMask, denominator = 1n;
  if (binaryExponent) numerator |= 1n << 52n;
  const shift = binaryExponent ? binaryExponent - 1075 : -1074;
  if (shift >= 0) numerator <<= BigInt(shift); else denominator <<= BigInt(-shift);
  const scale = 5 - exponent;
  if (scale >= 0) numerator *= 10n ** BigInt(scale); else denominator *= 10n ** BigInt(-scale);
  let digits = numerator / denominator;
  const remainder = numerator % denominator, twice = remainder * 2n;
  if (twice > denominator || twice === denominator && digits % 2n) digits++;
  if (digits >= 1000000n) {digits /= 10n;exponent++;}
  const significand = String(digits).replace(/0+$/, '');
  let text;
  if (exponent < -4 || exponent >= 6) {
    const fraction = significand.length > 1 ? '.' + significand.slice(1) : '';
    text = significand[0] + fraction + 'e' + (exponent < 0 ? '-' : '+') + String(Math.abs(exponent)).padStart(2, '0');
  } else if (exponent < 0) text = '0.' + '0'.repeat(-exponent - 1) + significand;
  else {
    const point = exponent + 1;
    text = significand.length <= point ? significand.padEnd(point, '0')
      : significand.slice(0, point) + '.' + significand.slice(point);
  }
  return negative ? '-' + text : text;
}
