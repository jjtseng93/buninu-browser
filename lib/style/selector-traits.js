/**
 * What a style sheet's selectors make sensitive to DOM changes, for the
 * renderer's style invalidation (see selectorTraitsFor in page-renderer.js).
 */
import {asciiLower,inQuirksMode} from '../happy-dom/document-mode.js';
import {styleSelectorList} from '../happy-dom/stylesheet-selectors.js';
import {selectorAttributeNames} from '../happy-dom/selector-matcher.js';
import {selectorSubjectKeys} from './selector-keys.js';
import {decodeSelectorIdentifier, normalizeSelectorPseudos} from '../happy-dom/selector-pseudo-tokens.js';
import {parseCSSComponentValues,stripCSSComments} from './css-value-tokens.js';

// Keep both braces as boundaries. Only the last opening brace before
// each closing brace can start a leaf, even inside nested rule groups.
function stripLeafDeclarations(text) {
  let start = 0, close = -1, result = "";
  for (let open = text.indexOf("{"); open !== -1;) {
    if (close < open) close = text.indexOf("}", open + 1);
    if (close === -1) break;
    const next = text.indexOf("{", open + 1);
    if (next === -1 || next > close) {
      result += text.slice(start, open + 1);
      start = close;
    }
    open = next;
  }
  return result + text.slice(start);
}

/** One sheet's selector traits (sibling combinators, :has(), structural pseudo-classes, invalidation features). */
export function foldSelectorFeatures(features) {
  for(let i=0;i<features.length;i++)
    if(features[i][0]==='.' || features[i][0]==='#') features[i]=asciiLower(features[i]);
  return features;
}

export function sheetTraits(sheet, quirks=false) {
  const text = stripCSSComments(sheet);
  const hasCompounds = new Set(), followedHas = new Set();
  let hasSiblings = false;
  // Strip leaf declaration blocks without swallowing a nested group's first
  // selector. State invalidation must see selectors inside @media/@layer.
  // Group conditions such as (hover:hover) are not state selectors on an
  // arbitrary ancestor. Keep the braces and every nested rule boundary.
  const selectorsOnly = normalizeSelectorPseudos(stripLeafDeclarations(text)
    .replace(/(^|[{};])\s*@(?:media|supports|container)(?=[\s(])[^{};]*(?=\{)/gi, "$1"));
  for (const block of hasBlocks(selectorsOnly)) {
    for (const selector of splitTopLevelText(block.slice(0, -1), ",")) {
      for (const {compound,combinator} of complexParts(selector)) {
        if (!compound.includes(":has(")) continue;
        // Track the same surviving alternatives as the cascade. Compiling
        // raw author text as a strict DOM query can drop the entire check.
        const checked=compound.includes(',') ? styleSelectorList(compound)?.[0] ?? compound : compound;
        const anchor=checked.replace(/::[\w-]+(\([^)]*\))?$/, "");
        hasCompounds.add(anchor);
        if (combinator==="+" || combinator==="~") followedHas.add(anchor);
        if (/(?::has\(|,)\s*[+~]/.test(compound)) hasSiblings = true;
      }
    }
  }
  // Structural pseudo-classes: which siblings a child list change can
  // affect, and the compounds where they are not the subject (".a:last-child .b"),
  // whose matches decide whether a sibling's subtree must restyle too.
  const structural = /:(?:nth-child|nth-last-child|first-child|last-child|only-child|nth-of-type|nth-last-of-type|first-of-type|last-of-type|only-of-type)\b/;
  const structuralCompounds = new Set(), structuralParents = new Map();
  // Invalidation features (class ".x", id "#x", attribute "[x", tag "t:x",
  // state ":state", anything "*") of compounds that are not a selector's
  // subject: left of a descendant/child combinator, a change to them can
  // restyle the element's subtree; left of + / ~, its later siblings.
  const descendantFeatures = new Set();
  const descendantTargets = new Map();
  const siblingFeatures = new Set();
  const descendantStateCompounds = [];
  const seenStateCompounds = new Set();
  // Selectors ending in a compound right of + / ~ that is not the subject
  // (".a + .b" of ".a + .b .c"): a later sibling's subtree restyles only
  // when its match of one of them changes.
  const siblingTargetCompounds = new Set();
  const siblingStateFeatures = new Set();
  const siblingStates = new Map();
  const nthOfFeatures = new Set();
  const nthOfAncestorFeatures = new Set();
  const observedAttributes = attributeNames(text);
  const featuresByCompound = new Map();
  function featuresFor(compound) {
    let result = featuresByCompound.get(compound);
    if (!result) {
      result = compoundFeatures(compound);
      if (quirks) foldSelectorFeatures(result);
      featuresByCompound.set(compound, result);
    }
    return result;
  }
  // Dependency sets accumulate across all rules, including conditional groups.
  // Repeated selectors contribute the same ancestor and sibling dependencies.
  const seenComplexSelectors = new Set();
  const blocks = /[^{}]*\{/g;
  let block;
  while ((block = blocks.exec(selectorsOnly))) {
    const prelude = block[0];
    if (structural.test(prelude)) {
      for (const selector of splitTopLevelText(prelude.slice(0, -1), ",")) {
        const parts = complexParts(selector);
        for (let i = 0; i + 1 < parts.length; i++) {
          const { compound } = parts[i];
          if (!structural.test(compound)) continue;
          structuralCompounds.add(compound);
          // .group > :last-child .item only observes child-list changes
          // under a .group. Any unguarded use keeps the general fallback.
          const parent = parts[i - 1];
          if (parent?.combinator !== ">" || quirks || !/^([.][\w-]+)+$/.test(parent.compound)) {
            structuralParents.set(compound, null);
          } else if (structuralParents.get(compound) !== null) {
            if (!structuralParents.has(compound)) structuralParents.set(compound, new Set());
            structuralParents.get(compound).add(parent.compound.split('.')[1]);
          }
        }
      }
    }
    if (!/[\s>+~]/.test(prelude) && !prelude.includes(":nth-")) continue;
    // Only a leading @ introduces an at-rule. An @ inside an attribute
    // value or escaped identifier must not discard earlier dependencies.
    const list = prelude.slice(0, -1).trimStart();
    for (const selector of splitTopLevelText(list.startsWith("@") ? list.slice(1) : list, ",")) {
      if (selector.includes(":nth-")) for (const filter of nthOfSelectors(selector))
        for (const feature of featuresFor(filter.selector)) if (feature !== '*') {
          nthOfFeatures.add(feature);
          if (filter.observesDescendants) nthOfAncestorFeatures.add(feature);
        }
      // A lone compound cannot add a descendant or sibling dependency.
      // Check anywhere in the string so nested relatives still take the full path.
      if (!/[\s>+~]/.test(selector)) continue;
      if (seenComplexSelectors.has(selector)) continue;
      seenComplexSelectors.add(selector);
      const parts = complexParts(selector);
      // A feature on an ancestor can only change subjects of these rules.
      // Keep unknown/universal subjects conservative; nested combinators can
      // observe a relation outside the changed element's ordinary subtree.
      let targets;
      parts.forEach(({ compound, combinator }, index) => {
        // A terminal :has(> compound) observes its direct child. hasChanges
        // already checks the parent when that child changes. No descendant
        // of the changed child can become this subject through that relation.
        if (index === parts.length - 1 && hasCompounds.has(compound)
          && SIMPLE_CHILD_HAS.test(compound)) return;
        const nested = compound.includes("(") && /\([^)]*[\s>+~][^)]*\)/.test(compound); // :is(.a .b) hides combinators
        const previous = parts[index - 1]?.combinator;
        if ((previous === "+" || previous === "~") && index < parts.length - 1) {
          // With what is left of it ("li:first-child + li"): the relation to
          // the earlier sibling can end while the compound still matches.
          const left = parts.slice(0, index).map((part) => `${part.compound} ${part.combinator === " " ? "" : part.combinator + " "}`).join("");
          siblingTargetCompounds.add(left + compound);
          // These cached prefixes can change after their own or an ancestor's
          // features change, even when no sibling relation changed yet.
          for (const part of parts.slice(0, index + 1))
            for (const feature of featuresFor(part.compound)) siblingStateFeatures.add(feature);
        }
        // A pointer transition can only change relations involving that
        // state. Keep immediate and general siblings separate, including
        // terminal selectors which affect the sibling but not its subtree.
        if (combinator === "+" || combinator === "~" || (nested && /[+~]/.test(compound))) {
          const states = featuresFor(compound).filter(feature => feature.startsWith(":"));
          if (states.length) {
            const indirect = compound.includes("\\") || compound.includes(":has(") || nested;
            // A chain such as :hover + i + b reaches beyond the neighbor.
            const following = parts[index + 1]?.combinator;
            const general = combinator === "~" || nested || following === "+" || following === "~";
            const prefix = index + 2 < parts.length && (combinator === "+" || combinator === "~");
            const right = parts[index + 1]?.compound;
            // A mandatory class on the immediate sibling stays fixed
            // during a state-only change. Mixed class edits invalidate
            // through their own mutation records.
            const neighbor = !general && /^\.[\w-]+$/.test(right) ? right : null;
            const key = JSON.stringify([compound, general, prefix, neighbor]);
            if (!siblingStates.has(key)) {
              const required = indirect ? [] : positiveCompoundFeatures(compound);
              const alternatives = indirect ? [] : positiveSelectorAlternatives(compound);
              const adjacent = neighbor ? [neighbor] : [];
              if (quirks) {
                foldSelectorFeatures(required);
                foldSelectorFeatures(adjacent);
                for (const group of alternatives) group.forEach(foldSelectorFeatures);
              }
              siblingStates.set(key, { states, required, alternatives, general, prefix, adjacent });
            }
          }
        }
        if (index === parts.length - 1 && !nested) return;
        const features = featuresFor(compound);
        if (nested || combinator === " " || combinator === ">") {
          let states;
          for (const feature of features) {
            descendantFeatures.add(feature);
            if (feature.startsWith(":")) {
              (states ??= []).push(feature);
              continue;
            }
            const previous = descendantTargets.get(feature);
            if (previous === null) continue;
            if (targets === undefined) {
              const subject = nested || /:host\b|::slotted\(/.test(selector) ? null : selectorSubjectKeys(selector);
              targets = subject?.map(key => ({id:'#',class:'.',attr:'[',tag:'t:'})[key.kind] + key.name) ?? null;
              if (quirks && targets) foldSelectorFeatures(targets);
            }
            if (nested || !targets?.length) descendantTargets.set(feature, null);
            else {
              const set = previous ?? new Set();
              for (const target of targets) set.add(target);
              descendantTargets.set(feature, set);
            }
          }
          if (states && !seenStateCompounds.has(compound)) {
            seenStateCompounds.add(compound);
            const required = positiveCompoundFeatures(compound);
            const alternatives = positiveSelectorAlternatives(compound);
            if (quirks) {
              foldSelectorFeatures(required);
              for (const group of alternatives) group.forEach(foldSelectorFeatures);
            }
            descendantStateCompounds.push({ states, required, alternatives });
          }
        }
        if (nested || combinator === "+" || combinator === "~") for (const feature of features) siblingFeatures.add(feature);
      });
    }
  }
  // These states are sparse on large sheets. Find them in one scan of
  // the unescaped selectors, keeping functional and identifier boundaries.
  const unescapedSelectors = cssUnescape(selectorsOnly);
  const states = /:(?:(dir|lang)\(|(heading|defined|target|valid|invalid|blank|placeholder-shown|user-valid|user-invalid|autofill|in-range|out-of-range|enabled|disabled|read-only|read-write)(?![\w-]))/gi;
  let defined = false, target = false;
  let directionality = false, language = false, heading = false, validity = false, controlState = false, textValueState = false;
  let state;
  while ((state = states.exec(unescapedSelectors))) {
    switch ((state[1] ?? state[2]).toLowerCase()) {
      case 'defined': defined = true; break;
      case 'target': target = true; break;
      case 'dir': directionality = true; break;
      case 'lang': language = true; break;
      case 'heading': heading = true; break;
      case 'enabled': case 'disabled': case 'read-only': case 'read-write':
        controlState = true; break;
      case 'valid': case 'invalid': case 'in-range': case 'out-of-range':
        validity = textValueState = true; break;
      default: textValueState = true;
    }
  }
  return {
    hasCompounds, followedHas, hasSiblings, structuralCompounds, structuralParents, descendantFeatures, descendantTargets, siblingFeatures, descendantStateCompounds, siblingTargetCompounds, siblingStateFeatures, siblingStateCompounds: [...siblingStates.values()], nthOfFeatures, nthOfAncestorFeatures, observedAttributes,
    forward: /:(?:nth-child|nth-of-type|first-of-type|only-of-type)\b/.test(selectorsOnly),
    firstChild: /:(?:first-child|only-child)\b/.test(selectorsOnly),
    backward: /:(?:nth-last-child|nth-last-of-type|last-of-type|only-of-type)\b/.test(selectorsOnly),
    lastChild: /:(?:last-child|only-child)\b/.test(selectorsOnly),
    defined, target,
    hover: /:hover(?![\w-])/i.test(selectorsOnly),
    active: /:active(?![\w-])/i.test(selectorsOnly),
    "focus-visible": /:focus-visible(?![\w-])/i.test(selectorsOnly),
    textValueState, directionality, language, heading, validity, controlState,
  };
}

/** Merge sheet-local subject keys; any universal dependency keeps its fallback. */
export function mergeDescendantTargets(parts, key = 'descendantTargets') {
  const result = new Map();
  for (const part of parts) for (const [feature, targets] of part[key]) {
    if (targets === null) { result.set(feature, null); continue; }
    const previous = result.get(feature);
    if (previous === null) continue;
    const merged = previous ?? new Set();
    for (const target of targets) merged.add(target);
    result.set(feature, merged);
  }
  return result;
}

/**
 * Queue ordinary ancestor-feature changes without walking DOM per mutation.
 * The changed element itself is always restyled by the caller. State and
 * unknown selectors retain the caller's existing complete-subtree path.
 */
export function queueDescendantInvalidation(pending, roots, element, features, targetsByFeature) {
  if (roots.has(element)) return;
  for (const feature of features) {
    if (!targetsByFeature.has(feature)) continue;
    const targets = targetsByFeature.get(feature);
    if (targets === null) { roots.add(element); pending.delete(element); return; }
    let queued = pending.get(element);
    if (!queued) pending.set(element, queued = new Set());
    for (const target of targets) queued.add(target);
  }
}

/**
 * Walk overlapping invalidated subtrees once, selecting only possible rule
 * subjects. The style engine propagates any changed inherited/custom values
 * from those self checks. Full dirty roots already cover their descendants.
 */
export function collectDescendantInvalidations(pending, roots, self, document) {
  if (!pending.size) return;
  // Separate counts let a class-only invalidation avoid reading every
  // attribute and id, and use DOM names directly without prefix allocation.
  const tags = new Map(), ids = new Map(), classes = new Map(), attrs = new Map();
  const quirks = inQuirksMode(document);
  const kinds = {t: tags, '#': ids, '.': classes, '[': attrs};
  const matches = element => {
    if (tags.size && tags.has(element.localName.toLowerCase())) return true;
    if (ids.size) {
      const id = element.getAttribute('id');
      if (ids.has(quirks ? asciiLower(id) : id)) return true;
    }
    if (classes.size) for (const name of element.classList) if (classes.has(quirks ? asciiLower(name) : name)) return true;
    if (attrs.size) for (const name of selectorAttributeNames(element)) if (attrs.has(name)) return true;
    return false;
  };
  const visit = element => {
    if (roots.has(element)) return;
    if (matches(element)) self.add(element);
    const targets = pending.get(element);
    if (targets) for (const target of targets) {
      const group = kinds[target[0]], name = target.slice(group === tags ? 2 : 1);
      group.set(name, (group.get(name) ?? 0) + 1);
    }
    for (const child of element.children) visit(child);
    if (targets) for (const target of targets) {
      const group = kinds[target[0]], name = target.slice(group === tags ? 2 : 1);
      const count = group.get(name) - 1;
      if (count) group.set(name, count); else group.delete(name);
    }
  };
  for (const element of pending.keys()) {
    if (!element.isConnected || element.ownerDocument !== document) continue;
    let covered = roots.has(element);
    for (let node = element.parentElement; node && !covered; node = node.parentElement)
      covered = pending.has(node) || roots.has(node);
    if (!covered) visit(element);
  }
}

// Accept only plain subjects and one compound child. Functional, escaped and
// selector-list arguments retain the conservative nested-combinator path.
const SIMPLE_CHILD_HAS = /^[\w.#*-]+:has\(\s*>\s*(?:[\w.#*-]|\[[^\[\]\\]*\])+\s*\)$/;
const HAS_BLOCK = /[^{}]*:has\([^{]*\{/y;

/**
 * The matches of /[^{}]*:has\([^{]*\{/g in `text`. Searched globally, that
 * expression retries at every position of every brace-free run; a match can
 * only start where such a run starts (after a brace, where the previous
 * match ended) and contains ":has(", so only those runs are tried.
 */
function* hasBlocks(text) {
  let end = 0;
  for (let at = text.indexOf(":has("); at !== -1; at = text.indexOf(":has(", Math.max(at + 1, end))) {
    const start = Math.max(text.lastIndexOf("{", at), text.lastIndexOf("}", at)) + 1;
    if (start < end) continue;
    HAS_BLOCK.lastIndex = start;
    const match = HAS_BLOCK.exec(text);
    if (!match) continue;
    end = HAS_BLOCK.lastIndex;
    yield match[0];
  }
}

/** Splits at top-level `separator` (outside (), [] and quotes). */
function splitTopLevelText(text, separator) {
  if (!text.includes(separator)) {
    const value = text.trim();
    return value ? [value] : [];
  }
  const parts = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quote) { if (character === "\\") index++; else if (character === quote) quote = ""; continue; }
    if (character === '"' || character === "'") quote = character;
    else if (character === "\\") index++;
    else if (character === "(" || character === "[") depth++;
    else if (character === ")" || character === "]") depth--;
    else if (character === separator && depth === 0) { parts.push(text.slice(start, index).trim()); start = index + 1; }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

const STATE_PSEUDO = /:(?:dir|lang|heading|state|checked|indeterminate|default|disabled|enabled|placeholder-shown|valid|invalid|in-range|out-of-range|required|optional|read-only|read-write|user-valid|user-invalid|autofill|open|popover-open|interest-source|interest-target|tool-form-active|tool-submit-active|modal|target|focus|focus-visible|focus-within|hover|active|visited|link|any-link|defined|fullscreen)(?![\w-])/g;

// A state/attribute change can alter the filtered sibling order even when no
// child was inserted. Extract these filters once while constructing traits.
function* nthOfSelectors(selector) {
  for (const match of selector.matchAll(/:nth-(?:last-)?child\(/g)) {
    const start = match.index + match[0].length;
    let depth = 1, quote = '', end = start;
    for (; end < selector.length && depth; end++) {
      const c = selector[end];
      if (c === '\\') end++;
      else if (quote) {if (c === quote) quote = '';}
      else if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
    }
    if (depth) continue;
    const argumentsText = selector.slice(start, end - 1);
    const tokens = parseCSSComponentValues(argumentsText, true)?.tokens;
    const ofIndex = tokens?.findIndex(token => token.kind === 'ident' && token.value.toLowerCase() === 'of') ?? -1;
    if (ofIndex < 0) continue;
    const of = tokens[ofIndex];
    yield {
      selector: argumentsText.slice(of.end),
      observesDescendants: containsHas(tokens.slice(ofIndex + 1)),
    };
  }
}

function containsHas(tokens) {
  return tokens.some(token => token.kind === 'function' && token.name === 'has'
    || token.args && containsHas(token.args));
}

/** Outer :is/:where groups require at least one subject alternative to fit.
 * Requirements inside :not/:has cannot constrain this element positively.
 * Nested functional conditions remain conservative rather than excluding
 * a possible match. Complex alternatives constrain their rightmost subject.
 */
function positiveSelectorAlternatives(compound) {
  const groups = [];
  let depth = 0;
  for (let index = 0; index < compound.length; index++) {
    const character = compound[index];
    if (character === "\\") { index++; continue; }
    if (character === "(" || character === "[") { depth++; continue; }
    if (character === ")" || character === "]") { depth--; continue; }
    if (depth || character !== ":") continue;
    const match = /^:(?:is|where)\(/.exec(compound.slice(index));
    if (!match) continue;
    const start = index + match[0].length;
    let end = start, nested = 1, quote = "";
    for (; end < compound.length && nested; end++) {
      const char = compound[end];
      if (char === "\\") end++;
      else if (quote) { if (char === quote) quote = ""; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === "(") nested++;
      else if (char === ")") nested--;
    }
    if (nested) continue;
    groups.push(splitTopLevelText(compound.slice(start,end-1), ",")
      .map(selector => positiveCompoundFeatures(complexParts(selector).at(-1)?.compound ?? "")));
    index = end - 1;
  }
  return groups;
}

/** CSS escapes in an identifier (".\\:popover-open", "\\31 a") resolved. */
function cssUnescape(text) {
  return text.includes("\\") ? decodeSelectorIdentifier(text) : text;
}

/** Invalidation features a compound selector mentions (see selectorTraitsFor). */
function compoundFeatures(compound) {
  if (/^[.#][\w-]+$/.test(compound)) return [compound];
  if (/^[a-zA-Z][\w-]*$/.test(compound)) return ["t:" + compound.toLowerCase()];
  const features = [];
  const plain = !compound.includes("[") ? compound : compound.replace(/\[[^\]]*\]/g, (attribute) => {
    const name = /^\[\s*([\w-]+)/.exec(attribute)?.[1];
    if (name) features.push("[" + name.toLowerCase());
    return "";
  });
  if (plain.includes(".") || plain.includes("#"))
    for (const match of plain.matchAll(/([.#])((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w\u00a0-\uffff-])+)/g)) {
      features.push(match[1] === "." && plain[match.index + match[0].length] === "*"
        ? "[class" : match[1] + cssUnescape(match[2]));
    }
  const tag = /^(?:[a-zA-Z][\w-]*)/.exec(plain)?.[0];
  if (tag) features.push("t:" + tag.toLowerCase());
  if (plain.includes(":")) for (const match of plain.matchAll(STATE_PSEUDO)) features.push(match[0]);
  // Nothing but a universal selector or pseudo-classes: it can match anything.
  if (!features.length || /^\*/.test(plain)) features.push("*");
  return features;
}

/** Positive outer-compound requirements that must hold regardless of pseudo state. */
function positiveCompoundFeatures(compound) {
  const features = [];
  const tag = /^[a-zA-Z][\w-]*/.exec(compound)?.[0];
  if (tag) features.push("t:" + tag.toLowerCase());
  let depth = 0;
  for (let index = 0; index < compound.length; index++) {
    const character = compound[index];
    if (character === "\\") { index++; continue; }
    if (character === "(") { depth++; continue; }
    if (character === ")") { depth--; continue; }
    if (depth) continue;
    if (character === "[") {
      const name = /^\s*([\w-]+)/.exec(compound.slice(index + 1))?.[1];
      if (name) features.push("[" + name.toLowerCase());
      let quote = "";
      for (index++; index < compound.length; index++) {
        const inner = compound[index];
        if (inner === "\\") index++;
        else if (quote) { if (inner === quote) quote = ""; }
        else if (inner === '"' || inner === "'") quote = inner;
        else if (inner === "]") break;
      }
    } else if (character === "." || character === "#") {
      const match = /^((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w\u00a0-\uffff-])+)/.exec(compound.slice(index + 1));
      if (match) features.push(character === "." && compound[index + 1 + match[0].length] === "*"
        ? "[class" : character + cssUnescape(match[1]));
    }
  }
  return features;
}

/** The features an element has (for a sibling it inserts next to, for example). */
export function elementFeatures(element) {
  const features = ["t:" + element.localName];
  const id = element.getAttribute("id");
  if (id) features.push("#" + id);
  for (const name of element.classList) features.push("." + name);
  for (const name of selectorAttributeNames(element)) features.push("[" + name);
  return inQuirksMode(element.ownerDocument) ? foldSelectorFeatures(features) : features;
}

/** Whether a character code is JavaScript white space (what /\s/ matches and trim() removes). */
function isSpace(code) {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d) || code === 0xa0 || code === 0x1680
    || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f
    || code === 0x205f || code === 0x3000 || code === 0xfeff;
}

const GREATER = 0x3e, PLUS = 0x2b, TILDE = 0x7e;
const hexEscape = /\\[\da-fA-F]{1,6}(?:\r\n|[\t\n\f\r ])?/y;

/**
 * Calls `separator(index, code)` at each top-level combinator character of
 * a complex selector (white space, ">", "+", "~" outside (), [], quotes and
 * escapes) and returns nothing; the text between separators is a compound.
 */
function forEachSeparator(selector, separator) {
  let depth = 0;
  let quote = 0;
  for (let index = 0; index < selector.length; index++) {
    const code = selector.charCodeAt(index);
    if (quote) {
      if (code === 0x5c) index++;
      else if (code === quote) quote = 0;
      continue;
    }
    if (code === 0x22 || code === 0x27) { quote = code; continue; }
    if (code === 0x5c) {
      // A single whitespace character can terminate a hex escape inside
      // an identifier. Only subsequent spaces separate compounds.
      hexEscape.lastIndex = index;
      index = hexEscape.test(selector) ? hexEscape.lastIndex - 1 : index + 1;
      continue;
    }
    if (code === 0x28 || code === 0x5b) depth++;
    else if (code === 0x29 || code === 0x5d) depth--;
    else if (depth === 0 && (code === GREATER || code === PLUS || code === TILDE || isSpace(code))) separator(index, code);
  }
}

/** A complex selector's compounds with the combinator after each (" ", ">", "+", "~", or null for the subject). */
function complexParts(selector) {
  const parts = [];
  let start = 0;
  forEachSeparator(selector, (index, code) => {
    if (index > start) parts.push({ compound: selector.slice(start, index), combinator: null });
    start = index + 1;
    if (!isSpace(code) && parts.length) parts.at(-1).combinator = selector[index];
    else if (parts.length && parts.at(-1).combinator === null) parts.at(-1).combinator = " ";
  });
  if (selector.length > start) parts.push({ compound: selector.slice(start), combinator: null });
  return parts;
}

export function observedSheetAttributes(sheet) {
  const text = stripCSSComments(sheet);
  const all = attributeNames(text);
  // A simple :host() argument tests the host itself. Do not let those
  // attributes invalidate ordinary light children of unrelated components.
  // Keep relational, escaped and ambiguous arguments conservative, including
  // :host-context(), :host(:has(...)) and every ::slotted() attribute.
  const ordinary = text.replace(/:host\((?:\[[\w-]+\]|:not\(\[[\w-]+\]\))+\)/gi, '');
  return {all, nonHost:ordinary === text ? all : attributeNames(ordinary)};
}

function attributeNames(text) {
  const observedAttributes = new Set();
  // Scan the original sheet so nested at-rules retain their selectors. A
  // bracket in a declaration can conservatively add an unused dependency.
  // Names can be escaped; namespace prefixes do not change the local name.
  for (const match of text.matchAll(/\[\s*(?:(?:[\w*-]*)\|)?((?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w\u00a0-\uffff-])+)/g)) {
    observedAttributes.add(cssUnescape(match[1]).toLowerCase());
  }
  return observedAttributes;
}
