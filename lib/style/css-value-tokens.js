import {attributeSyntax} from './attribute-syntax.js';
import {validConditional} from './conditional-values.js';

// CSS whitespace excludes NBSP and the other Unicode spaces used in identifiers.
const space = c => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
export function trimCSSWhitespace(text) {
  // Preserve the existing replace protocol for non-string public callers.
  if (typeof text !== 'string') return text.replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '');
  let start = 0, end = text.length;
  while (start < end && space(text[start])) start++;
  while (end > start && space(text[end - 1])) end--;
  // Most declarations are already trimmed. Avoid a RegExp/replace on every
  // element's literal values and recursively substituted custom properties.
  return start === 0 && end === text.length ? text : text.slice(start, end);
}
const newline = c => c === '\n' || c === '\r' || c === '\f';
// These helpers see one UTF-16 code unit (or undefined at a boundary). Avoid
// running a RegExp for every character of every property value during restyle.
const nameChar = c => {
  if (c === undefined) return false;
  const code = c.charCodeAt(0);
  return code >= 0x80 || code >= 65 && code <= 90 || code >= 97 && code <= 122 ||
    code >= 48 && code <= 57 || code === 45 || code === 95;
};

// Preserve token boundaries without splitting compounds such as .a/**/.b.
// A comment between two names (including an attribute value and its flag)
// must not fuse them into a single identifier. Never touch quoted text.
export function stripCSSComments(source) {
  const text = String(source);
  if (!text.includes('/*')) return text;
  let result = '', copied = 0, match;
  const syntax = /[\\'"]|\/\*/g;
  while ((match = syntax.exec(text))) {
    const from = match.index, c = match[0];
    if (c === '\\') { syntax.lastIndex++; continue; }
    if (c !== '/*') {
      let i = from + 1;
      for (; i < text.length; i++) {
        if (text[i] === c || newline(text[i])) break;
        if (text[i] === '\\') i++;
      }
      syntax.lastIndex = i + 1;
      continue;
    }
    result += text.slice(copied, from);
    do {
      const end = text.indexOf('*/', syntax.lastIndex);
      if (end < 0) return result;
      copied = syntax.lastIndex = end + 2;
      if (!text.startsWith('/*', copied)) break;
      syntax.lastIndex += 2;
    } while (true);
    if (nameChar(text[from - 1]) && (nameChar(text[copied]) || text[copied] === '\\')) result += ' ';
  }
  return copied ? result + text.slice(copied) : text;
}

// A small component-value tokenizer: identifiers are decoded before keyword
// matching; comments separate tokens; functions/blocks keep their own commas.
// This also avoids treating "var(...)" inside a quoted string as substitution.
export function parseCSSComponentValues(text, trackIdentifierPositions = false, closeAtEOF = false) {
  let at = 0, pending = false;
  function identifier() {
    let value = '';
    while (at < text.length) {
      const c = text[at];
      if (nameChar(c)) { value += c; at++; continue; }
      if (c !== '\\') break;
      at++;
      if (at === text.length || newline(text[at])) return null;
      const hex = /^[\da-f]{1,6}/i.exec(text.slice(at, at + 6));
      if (hex) {
        const code = parseInt(hex[0], 16);
        value += String.fromCodePoint(!code || code > 0x10ffff || code >= 0xd800 && code <= 0xdfff ? 0xfffd : code);
        at += hex[0].length;
        if (text[at] === '\r' && text[at + 1] === '\n') at++;
        if (space(text[at])) at++;
      } else value += text[at++];
    }
    return value;
  }
  function list(close = '', depth = 0) {
    if (depth > 128) return null;
    const tokens = [];
    while (at < text.length) {
      const c = text[at];
      if (space(c)) { at++; continue; }
      if (c === '/' && text[at + 1] === '*') {
        const end = text.indexOf('*/', at + 2); at = end < 0 ? text.length : end + 2; continue;
      }
      if (c === close) { at++; return tokens; }
      if (')]}'.includes(c) || !depth && (c === ';' || c === '!')) return null;
      if (c === '"' || c === "'") {
        const start=at;at++; let ended = false;
        while (at < text.length) {
          const next = text[at++];
          if (next === c) { ended = true; break; }
          if (newline(next)) return null;
          if (next === '\\' && at < text.length) {
            if(text[at]==='\r'&&text[at+1]==='\n')at++;
            at++;
          }
        }
        if (!ended) return null;
        tokens.push({kind:'string',source:text.slice(start,at)}); continue;
      }
      if ('([{'.includes(c)) {
        const start=at++;
        const args = list({'(':')','[':']','{':'}'}[c], depth + 1);
        if (!args) return null;
        const token={kind:c === '{' ? 'brace' : 'block', bracket:c, args};
        if(trackIdentifierPositions)token.source=text.slice(start,at);
        tokens.push(token); continue;
      }
      if (c === '#' && (nameChar(text[at + 1]) || text[at + 1] === '\\')) {
        at++; const value = identifier();
        if (value === null) return null;
        tokens.push({kind:'hash', value}); continue;
      }
      const number = (c === '+' || c === '-' || c === '.' || c >= '0' && c <= '9') ? /^[+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(at)) : null;
      if (number) {
        at += number[0].length;
        let kind = 'number', unit = '';
        if (nameChar(text[at]) || text[at] === '\\') { unit = identifier(); if (unit === null) return null; kind = 'dimension'; }
        else if (text[at] === '%') { at++; kind = 'dimension'; unit = '%'; }
        tokens.push({kind, value:number[0], unit}); continue;
      }
      if (nameChar(c) && !(c === '-' && !nameChar(text[at + 1]) && text[at + 1] !== '\\') || c === '\\') {
        const start = at, value = identifier();
        if (value === null) return null;
        if (text[at] === '(') {
          at++; const args = list(')', depth + 1), name = value.toLowerCase();
          if (!args) return null;
          if (name === 'var' || name === 'env') {
            if (args[0]?.kind !== 'ident' || name === 'var' && (!args[0].value.startsWith('--') || args[0].value.length < 3)) return null;
            let i = 1;
            if (name === 'env') while (args[i]?.kind === 'number' && /^[+-]?\d+$/.test(args[i].value) && Number(args[i].value) >= 0) i++;
            if (args[i] && args[i].kind !== ',') return null;
            if (args.slice(i + 1).some(token => token.kind === ';' || token.kind === '!')) return null;
            pending = true;
          }
          if (name === 'attr') {
            const comma=args.findIndex(token=>token.kind===',');
            if(!attributeSyntax(comma===-1?args:args.slice(0,comma),true)||
              args.some(token=>token.kind===';'||token.kind==='!'))return null;
            pending=true;
          }
          if(name==='if'){
            if(!validConditional(args))return null;
            pending=true;
          }
          // url(var(...)) is a bad URL token, not a variable reference.
          if (name === 'url' && args.some(token => token.kind === 'function' || token.kind === 'block' || token.kind === 'brace')) return null;
          const fn = {kind:'function', name, args, source:text.slice(start, at)};
          if (trackIdentifierPositions) { fn.start = start; fn.end = at; }
          tokens.push(fn);
        } else {
          const token = {kind:'ident', value,source:text.slice(start,at)};
          // Selector dependency parsing needs the exact `of` boundary. Keep
          // position fields absent for ordinary property-value tokenization.
          if (trackIdentifierPositions) { token.start = start; token.end = at; }
          tokens.push(token);
        }
        continue;
      }
      const spaced = space(text[at - 1]) && space(text[at + 1]);
      at++;
      if(trackIdentifierPositions&&(c===':'||c===';'))tokens.push({kind:c,spaced,start:at-1,end:at});
      else tokens.push({kind:c,spaced});
    }
    // CSS Syntax consumes an open function or simple block up to EOF.
    // Keep strict balance for callers parsing a fragment of a longer rule.
    if(close&&closeAtEOF){text+=close;at++;return tokens;}
    return close ? null : tokens;
  }
  const tokens = list();
  // Ordinary properties reject a {} block positioned beside other values,
  // including pending substitutions (CSS Syntax declaration-value grammar).
  if (tokens?.length > 1 && tokens.some(token => token.kind === 'brace')) return null;
  return tokens ? {tokens, pending} : null;
}

export function decodeCssString(value) {
  const text = String(value ?? "").trim();
  const quoted = /^(?:"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)')$/.exec(text);
  return (quoted ? quoted[1] ?? quoted[2] : text).replace(/\\(?:([\da-f]{1,6})\s?|([\s\S]))/gi,
    (_, hex, literal) => hex ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex, 16)) || 0xfffd)
      : /[\r\n\f]/.test(literal) ? "" : literal);
}
