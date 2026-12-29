import {decodeXML} from './entities-adapter.js';

const parsed = new WeakMap();
const attribute = /([^\t\r\n />="'<]+)[\t\r\n ]*=[\t\r\n ]*(?:"([^"<]*)"|'([^'<]*)')(?=[\t\r\n ]|$)/y;
const space = /[\t\r\n ]*/y;
const malformedReference = /&(?!(?:amp|apos|gt|lt|quot|#[0-9]+|#x[0-9a-fA-F]+);)/;
const escape = {'&':'&amp;', '"':'&quot;', '<':'&lt;', '>':'&gt;', '\t':'&#x9;', '\n':'&#xA;', '\r':'&#xD;'};

// Processing instruction attributes are a view of CharacterData, not DOM
// Attr nodes. Invalid XML-like input invalidates the entire list. Reparse if
// data changed through replaceData(), textContent, nodeValue or data itself.
export function instructionAttributes(node) {
  const data = node.data;
  const old = parsed.get(node);
  if (old?.data === data) return old.values;
  const values = new Map();
  let offset = 0;
  while (offset < data.length) {
    space.lastIndex = offset;
    space.exec(data);
    if (space.lastIndex === data.length) break;
    attribute.lastIndex = space.lastIndex;
    const match = attribute.exec(data);
    if (!match || values.has(match[1]) || malformedReference.test(match[0])) {
      values.clear();
      break;
    }
    const value = (match[2] ?? match[3]).replace(/[\t\r\n]/g,' ');
    values.set(match[1], value.includes('&') ? decodeXML(value) : value);
    offset = attribute.lastIndex;
  }
  parsed.set(node,{data,values});
  return values;
}

export function changeInstructionAttribute(node, name, value) {
  const values = new Map(instructionAttributes(node));
  if (value === null) {
    if (!values.delete(name)) return false;
  } else values.set(name, value);
  const fields = [];
  for (const [key, text] of values) fields.push(key + '="' + text.replace(/[&"<>\t\r\n]/g,c=>escape[c]) + '"');
  const data = fields.join(' ');
  node.data = data;
  parsed.set(node,{data,values});
  return true;
}
