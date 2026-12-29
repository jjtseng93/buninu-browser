import {contentEditable, designMode, isContentEditable} from './editable-state.js';

// Commands and user input share the same DOM edits. Only the latter has
// a cancelable beforeinput step. Never retain DOM positions across it.
const commands = new Map([
  ['inserttext','insertText'], ['insertparagraph','insertParagraph'], ['insertlinebreak','insertLineBreak'],
  ['delete','deleteContentBackward'], ['forwarddelete','deleteContentForward'],
  ['bold','formatBold'], ['italic','formatItalic'], ['underline','formatUnderline'],
]);
const formats = new Map([
  ['formatBold',['B','STRONG']], ['formatItalic',['I','EM']], ['formatUnderline',['U']],
]);
const settings = new WeakMap();
function preferences(document) {
  let prefs = settings.get(document);
  if (!prefs) settings.set(document, prefs = {separator:'div', typing:null, executing:false});
  return prefs;
}
const elementOf = node => node?.nodeType === 1 ? node : node?.parentElement;
const indexOf = node => Array.prototype.indexOf.call(node.parentNode.childNodes, node);
const lengthOf = node => node.nodeType === 3 ? node.length : node.childNodes.length;
const isControl = element => ['INPUT','TEXTAREA','SELECT','BUTTON'].includes(element?.tagName);
const isBreak = node => node?.tagName === 'BR';
const isBlock = style => ['block','list-item','flow-root','table-cell','flex','grid'].includes(style?.display);
const significant = style => ['pre','pre-line','pre-wrap','break-spaces'].includes(style?.whiteSpace);
const mayHaveParagraphs = element => ['DIV','BODY','ARTICLE','SECTION','MAIN','ASIDE','HEADER','FOOTER','NAV',
  'BLOCKQUOTE','FORM','FIELDSET','LI','DD','TD','TH','FIGCAPTION'].includes(element.tagName) || element.localName.includes('-');

function editingHost(element) {
  if (!element?.isConnected || isControl(element) || !isContentEditable(element)) return null;
  const doc = element.ownerDocument;
  while (element !== doc.body && element.parentElement && isContentEditable(element.parentElement)) {
    element = element.parentElement;
    if (isControl(element)) return null;
  }
  return element;
}
function hostFor(document, selection, command) {
  const active = document.activeElement;
  if (designMode(document) === 'on' && active === document.documentElement)
    return selection.rangeCount && editingHost(elementOf(selection.anchorNode)) || document.body;
  if (command && selection.rangeCount && (active === document.body || !active))
    return editingHost(elementOf(selection.anchorNode)) ?? editingHost(active);
  return editingHost(active);
}
function within(host, node) {
  if (!host.contains(node)) return false;
  for (let e = elementOf(node); e && e !== host; e = e.parentElement) {
    if (isControl(e) || contentEditable(e) === 'false') return false;
  }
  return true;
}
function firstPoint(node) {
  while (node.firstChild && !isBreak(node.firstChild) && !isControl(node.firstChild)
    && (node.firstChild.nodeType === 3 || node.firstChild.nodeType === 1 && contentEditable(node.firstChild) !== 'false')) {
    if (['IMG','HR','IFRAME','VIDEO','AUDIO','CANVAS'].includes(node.firstChild.tagName)) break;
    node = node.firstChild;
  }
  return [node, 0];
}
function editRange(host, selection, initial) {
  if (selection.rangeCount) {
    const range = selection.getRangeAt(0);
    if (host.contains(range.startContainer) || host.contains(range.endContainer)) {
      if (!within(host, range.startContainer) || !within(host, range.endContainer)) return null;
      if (range.startOffset > lengthOf(range.startContainer) || range.endOffset > lengthOf(range.endContainer)) return null;
      return range.cloneRange();
    }
  }
  if (!initial) return null;
  const range = host.ownerDocument.createRange();
  range.setStart(...firstPoint(host));
  range.collapse(true);
  return range;
}
function ancestor(node, host, match) {
  for (let e = elementOf(node); e && e !== host; e = e.parentElement) if (match(e)) return e;
  return null;
}
function inlineFormat(host, node, type) {
  return ancestor(node, host, e => formats.get(type).includes(e.tagName));
}
function activeTyping(prefs, selection) {
  const t = prefs.typing;
  if (t && selection.isCollapsed && t.node === selection.anchorNode && t.offset === selection.anchorOffset) return t;
  prefs.typing = null;
  return null;
}
export function queryEditCommand(document, command, query) {
  const type = commands.get(command);
  const separator = command === 'defaultparagraphseparator';
  if (!type && !separator) return query === 'value' ? '' : false;
  if (query === 'supported') return true;
  if (separator) return query === 'enabled' || (query === 'value' ? preferences(document).separator : false);
  if (query === 'value') return '';
  const selection = document.defaultView.getSelection(), host = hostFor(document, selection, true);
  if (!host) return false;
  if (query === 'enabled') return !formats.has(type) || contentEditable(host) !== 'plaintext-only';
  if (!formats.has(type)) return false;
  const typing = activeTyping(preferences(document), selection);
  const start = typing?.formats.get(type) ?? !!inlineFormat(host, selection.anchorNode, type);
  const mixed = !selection.isCollapsed && start !== !!inlineFormat(host, selection.focusNode, type);
  return query === 'indeterm' ? mixed : !mixed && start;
}

// Turn a text offset into a gap between siblings, splitting only at an
// interior offset. This also works for element offsets and an empty host.
function gap(node, offset) {
  if (node.nodeType !== 3) return [node, node.childNodes[offset] ?? null];
  const ref = !offset ? node : offset === node.length ? node.nextSibling : node.splitText(offset);
  return [node.parentNode, ref];
}
function splitTail(node, ref, root, paragraph = false) {
  // Split formatting ancestors with the paragraph. Only the left side
  // retains IDs. Move the original trailing nodes to preserve listeners.
  let tail;
  while (true) {
    const copy = node.cloneNode(false);
    copy.removeAttribute('id');
    // A split at the end of a styled run keeps an editable position
    // inside the same formatting on the following empty line.
    if (paragraph && !tail && !ref && node !== root) placeholder(copy);
    if (tail?.hasChildNodes()) copy.appendChild(tail);
    while (ref) {
      const next = ref.nextSibling;
      copy.appendChild(ref);
      ref = next;
    }
    if (node === root) return copy;
    tail = copy;
    ref = node.nextSibling;
    node = node.parentNode;
  }
}
function placeholder(element) {
  if (!element.hasChildNodes()) element.appendChild(element.ownerDocument.createElement('br'));
}
function lineBreak(host, point, styleOf, paragraph, prefs) {
  const [node, offset] = point, doc = host.ownerDocument;
  const style = styleOf(elementOf(node));
  const block = ancestor(node, host, e => isBlock(styleOf(e)));
  let [parent, ref] = gap(node, offset);
  // An editable title or raw-text element can be styled as a block. Neither
  // splitting the element nor inserting a BR represents a textual line break.
  if (parent.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      ['TITLE','STYLE','SCRIPT','XMP','IFRAME','NOEMBED','NOFRAMES','PLAINTEXT'].includes(parent.tagName)) {
    const line=doc.createTextNode(ref?'\n':'\n\n');
    parent.insertBefore(line,ref);
    return [line,1];
  }
  if (paragraph && contentEditable(host) !== 'plaintext-only' && (block || mayHaveParagraphs(host) && isBlock(styleOf(host)))) {
    const root = block ?? host;
    const inline = !block && parent !== root ? childOf(root, parent) : null;
    const needsBlock = inline && ['DIV','P','H1','H2','H3','H4','H5','H6','PRE'].includes(inline.tagName);
    // An inline-styled paragraph cannot create a visual break by being
    // split alone. A div can contain either half even if the preferred
    // separator is a p, which cannot itself contain another paragraph.
    if (needsBlock && !neighbor(node, offset, inline, true) && (!offset || node.nodeType !== 3)) {
      const next = doc.createElement('div'), copy = inline.cloneNode(false);
      copy.removeAttribute('id');
      placeholder(copy);
      next.appendChild(copy);
      host.insertBefore(next, inline);
      return firstPoint(inline);
    }
    const tail = splitTail(parent, ref, root, !ref && !neighbor(parent, parent.childNodes.length, root, false));
    if (block) {
      placeholder(block);
      placeholder(tail);
      block.parentNode.insertBefore(tail, block.nextSibling);
      return firstPoint(tail);
    }
    const next = doc.createElement(needsBlock ? 'div' : prefs.separator);
    if (!host.hasChildNodes() && tail.hasChildNodes()) {
      placeholder(next);
      host.appendChild(next);
      while (tail.firstChild) host.appendChild(tail.firstChild);
      return firstPoint(next.nextSibling);
    }
    if (!host.hasChildNodes()) {
      const empty = doc.createElement(prefs.separator);
      placeholder(empty);
      host.appendChild(empty);
    }
    while (tail.firstChild) next.appendChild(tail.firstChild);
    placeholder(next);
    host.appendChild(next);
    return firstPoint(next);
  }
  // BR and preformatted LF both need a placeholder on a trailing empty
  // line. An existing break or text to the right already supplies it.
  let following = ref;
  for (let e = parent; !following && e && e !== (block ?? host); e = e.parentElement) following = e.nextSibling;
  const br = significant(style) ? doc.createTextNode('\n') : doc.createElement('br');
  parent.insertBefore(br, ref);
  if (!following) parent.appendChild(doc.createElement('br'));
  return ref?.nodeType === 3 ? [ref, 0] : [parent, indexOf(br) + 1];
}

function insertText(host, point, text, typing) {
  const [node, offset] = point;
  if (!text) return point;
  let needWrapper = false;
  if (typing) {
    for (const [type, on] of typing.formats) {
      if (on !== !!inlineFormat(host, node, type)) needWrapper = true;
    }
  }
  if (node.nodeType === 3 && !needWrapper) {
    node.insertData(offset, text);
    return [node, offset + text.length];
  }
  let [parent, ref] = gap(node, offset);
  const doc = host.ownerDocument;
  if (isBreak(ref) && !ref.nextSibling) {
    ref.remove();
    ref = null;
  }
  if (needWrapper) {
    for (const [type, on] of typing.formats) {
      const wrapper = inlineFormat(host, parent, type);
      if (!on && wrapper) {
        const tail = splitTail(parent, ref, wrapper);
        parent = wrapper.parentNode;
        ref = wrapper.nextSibling;
        if (tail.hasChildNodes()) ref = parent.insertBefore(tail, ref);
        if (!wrapper.hasChildNodes()) wrapper.remove();
      }
    }
    for (const [type, on] of typing.formats) {
      if (!on || inlineFormat(host, parent, type)) continue;
      parent = parent.insertBefore(doc.createElement(formats.get(type)[0]), ref);
      ref = null;
    }
  }
  const previous = ref ? ref.previousSibling : parent.lastChild;
  if (previous?.nodeType === 3) {
    previous.appendData(text);
    return [previous, previous.length];
  }
  const added = parent.insertBefore(doc.createTextNode(text), ref);
  return [added, added.length];
}
function toggleFormat(host, range, selection, type, prefs) {
  const wrapper = inlineFormat(host, range.startContainer, type);
  if (range.collapsed) {
    const typing = activeTyping(prefs, selection) ?? {node:selection.anchorNode, offset:selection.anchorOffset, formats:new Map()};
    typing.formats.set(type, !(typing.formats.get(type) ?? !!wrapper));
    prefs.typing = typing;
    return false;
  }
  prefs.typing = null;
  // Isolate just the selected run when toggling part of an existing mark.
  const unwrap = wrapper?.contains(range.endContainer);
  const fragment = range.extractContents();
  const [parent, ref] = gap(range.startContainer, range.startOffset);
  const first = fragment.firstChild, last = fragment.lastChild;
  if (!first) return false;
  if (unwrap) {
    const tail = splitTail(parent, ref, wrapper);
    const owner = wrapper.parentNode, next = wrapper.nextSibling;
    owner.insertBefore(fragment, next);
    if (tail.hasChildNodes()) owner.insertBefore(tail, next);
    if (!wrapper.hasChildNodes()) wrapper.remove();
  } else {
    const mark = host.ownerDocument.createElement(formats.get(type)[0]);
    mark.appendChild(fragment);
    parent.insertBefore(mark, ref);
  }
  selection.setBaseAndExtent(first, 0, last, lengthOf(last));
  return true;
}

let graphemes;
function nextOffset(text, offset, backwards) {
  if (offset === (backwards ? 0 : text.length)) return offset;
  const i = backwards ? offset - 1 : offset;
  // Use extended grapheme boundaries for combining marks and emoji.
  if (text.charCodeAt(i) < 128 && (i + 1 === text.length || text.charCodeAt(i + 1) < 128))
    return offset + (backwards ? -1 : 1);
  graphemes ??= new Intl.Segmenter(undefined, {granularity:'grapheme'});
  const part = graphemes.segment(text).containing(i);
  return backwards ? part.index : part.index + part.segment.length;
}
function neighbor(node, offset, root, backwards) {
  if (node.nodeType !== 3) {
    const child = node.childNodes[backwards ? offset - 1 : offset];
    if (child) return child;
  }
  for (let e = node; e && e !== root; e = e.parentNode) {
    const sibling = backwards ? e.previousSibling : e.nextSibling;
    if (sibling) return sibling;
  }
  return null;
}

function edgeLeaf(host, node, offset, backwards, styleOf, gaps) {
  if (node.nodeType === 3 && (backwards ? offset > 0 : offset < node.length)) return node;
  while ((node = neighbor(node, offset, host, backwards))) {
    if (!within(host, node)) return null;
    if (node.nodeType === 3) {
      if (!/^[\t\n\r ]*$/.test(node.data) || significant(styleOf(node.parentElement))) return node;
      gaps.push(node);
    } else if (!node.firstChild) return node;
    offset = backwards ? lengthOf(node) : 0;
  }
  return null;
}

// Move only the first visual line of a paragraph. When the break is
// inside inline markup, retain a wrapper on each side of that break.
function takeLine(container, first, styleOf) {
  const pieces = [];
  for (let node = first; node;) {
    const next = node.nextSibling;
    if (isBreak(node)) {
      node.remove();
      return {pieces, stopped:true};
    }
    if (node.nodeType === 1 && (isBlock(styleOf(node)) || contentEditable(node) === 'false' || isControl(node)))
      return {pieces, stopped:true};
    const whiteSpace = styleOf(elementOf(node))?.whiteSpace ?? 'normal';
    if (node.nodeType === 3 && significant(styleOf(container))) {
      const end = node.data.indexOf('\n');
      if (end !== -1) {
        if (end) pieces.push({node:node.ownerDocument.createTextNode(node.data.slice(0, end)), whiteSpace});
        node.deleteData(0, end + 1);
        if (!node.length) node.remove();
        return {pieces, stopped:true};
      }
    } else if (node.nodeType === 1 && node.firstChild) {
      const line = takeLine(node, node.firstChild, styleOf);
      const split = node.hasChildNodes();
      const part = split ? node.cloneNode(false) : node;
      if (split) part.removeAttribute('id');
      else node.remove();
      for (const piece of line.pieces) part.appendChild(piece.node);
      if (part.firstChild) pieces.push({node:part, whiteSpace});
      if (line.stopped) return {pieces, stopped:true};
      node = next;
      continue;
    }
    node.remove();
    pieces.push({node, whiteSpace});
    node = next;
  }
  return {pieces, stopped:false};
}
function childOf(parent, node) {
  while (node.parentNode !== parent) node = node.parentNode;
  return node;
}
function joinBoundary(host, range, backwards, styleOf) {
  const {startContainer:start, endContainer:end, startOffset, endOffset} = range;
  // Ordinary character deletion stays on the short path.
  if (range.collapsed) {
    if (start.nodeType === 3 && startOffset !== (backwards ? 0 : start.length)) return null;
  } else if (start === end || start.nodeType === 3 && startOffset !== start.length ||
    end.nodeType === 3 && endOffset !== 0) return null;
  const gaps = [];
  const left = edgeLeaf(host, start, startOffset, true, styleOf, gaps);
  const right = edgeLeaf(host, end, endOffset, false, styleOf, gaps);
  if (!left || !right || left.nodeType !== 3 || right.nodeType !== 3) return null;
  if (!range.collapsed && edgeLeaf(host, left, left.length, false, styleOf, gaps) !== right) return null;
  const paragraph = node => ancestor(node, host, e => isBlock(styleOf(e))) ?? host;
  const to = paragraph(left), from = paragraph(right);
  if (to === from || ['TD','TH','TR','TABLE'].includes(to.tagName) || ['TD','TH','TR','TABLE'].includes(from.tagName))
    return null;
  const before = to.contains(from) ? childOf(to, from) : null;
  const first = childOf(from, right);
  const source=styleOf(from),destination=styleOf(to);
  const inheritedSpace=element=>styleOf(element.parentElement)?.whiteSpace??'normal';
  const destinationSpace=destination?.defaultPreformatted?inheritedSpace(to):destination?.whiteSpace??'normal';
  const sourceSpace=source?.defaultPreformatted?inheritedSpace(from):source?.whiteSpace;
  const {pieces} = takeLine(from, first, styleOf);
  for (const gap of gaps) gap.remove();
  const point = [left, left.length];
  for (const piece of pieces) {
    let node = piece.node;
    const space=piece.whiteSpace===source?.whiteSpace?sourceSpace:piece.whiteSpace;
    if (space !== destinationSpace) {
      // Carry inherited white-space to the new context, even when the
      // removed paragraph acquired it via a stylesheet or a class.
      if (node.nodeType === 3) {
        const span = host.ownerDocument.createElement('span');
        span.appendChild(node);
        node = span;
      }
      if (node.nodeType === 1 && node.style) node.style.whiteSpace = space;
    }
    to.insertBefore(node, before);
  }
  for (let node = from; node !== host && node !== to && !node.hasChildNodes();) {
    const parent = node.parentNode;
    node.remove();
    node = parent;
  }
  return point;
}
function erase(host, point, backwards, styleOf) {
  let [node, offset] = point;
  const root = ancestor(node, host, e => isBlock(styleOf(e))) ?? host;
  while (node) {
    if (node.nodeType === 3) {
      const next = nextOffset(node.data, offset, backwards);
      if (next !== offset) {
        const start = Math.min(offset, next);
        node.deleteData(start, Math.abs(offset - next));
        if (node.length) return [node, start];
        const parent = node.parentNode, index = indexOf(node);
        node.remove();
        placeholder(root);
        return [parent, index];
      }
    }
    const adjacent = neighbor(node, offset, root, backwards);
    if (!adjacent) {
      if (root === host) return null;
      const other = backwards ? root.previousSibling : root.nextSibling;
      if (other?.nodeType !== 1 || !within(host, other) || !isBlock(styleOf(other))) return null;
      const left = backwards ? other : root, right = backwards ? root : other;
      if (isBreak(left.lastChild)) left.lastChild.remove();
      const end = left.childNodes.length;
      while (right.firstChild) left.appendChild(right.firstChild);
      right.remove();
      placeholder(left);
      return [left, end];
    }
    if (!within(host, adjacent)) return null;
    if (isBreak(adjacent) || ['IMG','HR'].includes(adjacent.tagName)) {
      const parent = adjacent.parentNode, index = indexOf(adjacent);
      adjacent.remove();
      placeholder(root);
      return [parent, index];
    }
    node = adjacent;
    offset = backwards ? lengthOf(node) : 0;
  }
  return null;
}

function replace(host, range, selection, type, value, styleOf, prefs) {
  if (formats.has(type)) return toggleFormat(host, range, selection, type, prefs);
  const deleting = type === 'deleteContentBackward' || type === 'deleteContentForward';
  const typing = activeTyping(prefs, selection);
  prefs.typing = null;
  const selected = !range.collapsed;
  if (deleting) {
    const joined = joinBoundary(host, range, type === 'deleteContentBackward', styleOf);
    if (joined) {
      selection.collapse(...joined);
      return true;
    }
  }
  if (selected) {
    range.deleteContents();
    range.collapse(true);
  }
  let point = [range.startContainer, range.startOffset];
  if (deleting) {
    if (!selected) point = erase(host, point, type === 'deleteContentBackward', styleOf);
    if (!point) return false;
    placeholder(host);
  } else if (type === 'insertParagraph' || type === 'insertLineBreak') {
    point = lineBreak(host, point, styleOf, type === 'insertParagraph', prefs);
  } else {
    if (!value && !selected) return false;
    if (value.includes('\n')) {
      const lines = value.split('\n');
      point = insertText(host, point, lines[0], typing);
      for (let i = 1; i < lines.length; i++) {
        point = lineBreak(host, point, styleOf, true, prefs);
        point = insertText(host, point, lines[i], typing);
      }
    } else point = insertText(host, point, value, typing);
  }
  if (typing && (type === 'insertParagraph' || type === 'insertLineBreak' || type === 'insertText' && value.endsWith('\n')))
    prefs.typing = {node:point[0], offset:point[1], formats:typing.formats};
  selection.collapse(...point);
  return true;
}

/** Apply one native editing action. Native nodes never cross into script. */
export function editContent(document, action, value, {command = false, dispatch, prepare, styleOf, changed}) {
  const type = command ? commands.get(action) : action;
  const prefs = preferences(document);
  if (command && prefs.executing) return false;
  if (command && action === 'defaultparagraphseparator') {
    if (['div','p'].includes(value.toLowerCase())) prefs.separator = value.toLowerCase();
    return true;
  }
  if (!type) return false;
  const win = document.defaultView, selection = win.getSelection();
  const host = hostFor(document, selection, command);
  if (!host || formats.has(type) && contentEditable(host) === 'plaintext-only') return false;
  let range = editRange(host, selection, true);
  if (!range) return false;
  const text = String(value).replace(/\r\n?/g, '\n');
  const data = type === 'insertText' && text !== '\n' ? text : null;
  const event = (name, cancelable) => {
    const input = new win.InputEvent(name, {inputType:type, data, bubbles:true, composed:true, cancelable});
    // The underlying constructor converts null to an empty string.
    if (data === null) input.data = null;
    return dispatch(host, input, range);
  };
  if (command) prefs.executing = true;
  try {
    if (!command) {
      if (!selection.rangeCount || !host.contains(selection.anchorNode))
        selection.collapse(range.startContainer, range.startOffset);
      if (event('beforeinput', true)) return true;
      if (hostFor(document, selection, false) !== host) return true;
      range = editRange(host, selection, false);
      if (!range) return true;
    }
    if (type !== 'insertText' || text.includes('\n')) prepare();
    if (replace(host, range, selection, type, text, styleOf, prefs)) {
      changed(host);
      event('input', false);
    }
    return true;
  } finally {
    if (command) prefs.executing = false;
  }
}
