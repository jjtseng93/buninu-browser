import {parseCSSComponentValues} from './css-value-tokens.js';
import {isTreeCount} from './animation-numeric-values.js';

// Track only actual tree-count consumers. Old dependencies are weak so
// removing a subtree or moving an element cannot retain an obsolete tree.
export class TreeCounting {
  #parents = new WeakMap();

  invalidate(parent, mark) {
    const readers = this.#parents.get(parent);
    if (!readers) return;
    for (const element of parent.children) if (readers.has(element)) mark(element);
  }

  resolve(input, subject, contextDepth, pass) {
    const parsed = parseCSSComponentValues(input,true);
    if (!parsed || !subject) return input;
    let result = '', at = 0, numbers;
    const visit = tokens => {
      for (const token of tokens) {
        if (isTreeCount(token)) {
          numbers ??= this.#read(subject,contextDepth,pass);
          // Preserve math-function range handling (e.g. steps() clamps
          // a calculation but rejects an out-of-range literal).
          result += input.slice(at,token.start) + 'calc('+(token.name==='sibling-index' ? numbers.index : numbers.count)+')';
          at = token.end;
        } else if (token.args && token.name!=='url') visit(token.args);
      }
    };
    visit(parsed.tokens);
    return at ? result+input.slice(at) : input;
  }

  #read(subject,contextDepth,pass) {
    // A declaration in an outer tree (e.g. ::part) cannot inspect the
    // private sibling order of an inner shadow tree.
    if (contextDepth!==undefined) {
      let root = subject.getRootNode();
      while (root?.host) {
        if (contextDepth-- <= 0) return {index:0,count:0};
        root = root.host.getRootNode();
      }
    }
    const parent = subject.parentNode;
    if (!parent?.children) return {index:1,count:1};
    let readers = this.#parents.get(parent);
    if (!readers) this.#parents.set(parent,readers=new WeakSet());
    readers.add(subject);
    // Share a single pass over a sibling list for an entire restyle. A
    // subsequent style computation creates a new pass after any mutation.
    const lists = pass.treeIndices ??= new WeakMap();
    let entry = lists.get(parent);
    if (!entry) {
      const indices = new WeakMap();
      let count=0;
      for (const child of parent.children) indices.set(child,++count);
      lists.set(parent,entry={indices,count});
    }
    return {index:entry.indices.get(subject)??1,count:entry.count};
  }
}
