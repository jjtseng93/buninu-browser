const encodings = new WeakMap();
// Encoding's canonical names (TextDecoder.encoding deliberately lowercases).
const encodingNames = new Map(('UTF-8 IBM866 ISO-8859-2 ISO-8859-3 ISO-8859-4 ISO-8859-5 ISO-8859-6 ISO-8859-7 ISO-8859-8 ISO-8859-8-I ISO-8859-10 ISO-8859-13 ISO-8859-14 ISO-8859-15 ISO-8859-16 KOI8-R KOI8-U GBK Big5 EUC-JP ISO-2022-JP Shift_JIS EUC-KR UTF-16BE UTF-16LE')
  .split(' ').map(name => [name.toLowerCase(), name]));
export function documentEncoding(document) { return encodings.get(document) ?? 'UTF-8'; }
export function setDocumentEncoding(document, encoding) {
  encodings.set(document, encodingNames.get(encoding.toLowerCase()) ?? encoding);
}
