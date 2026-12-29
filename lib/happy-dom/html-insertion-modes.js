import {getParser} from '../../vendor/parse5/parser.js';

const html = 'http://www.w3.org/1999/xhtml';
// InsertionMode values in the pinned parse5 parser. Its pre-customizable
// select insertion modes suppress most elements, including the select button.
const inBody = 6, inSelect = 15, inSelectTable = 16;
const tableModes = new Map([['table',8],['caption',10],['colgroup',11],
  ['tbody',12],['thead',12],['tfoot',12],['tr',13],['td',14],['th',14]]);
const optionClosers = new Set(['dd','dt','li','option','p','rb','rp','rt','rtc']);
let Builder;

// HTML now handles select tokens in the body insertion mode. Keep parse5's
// tokenizer, stack, adoption agency algorithm and namespace integration.
export function htmlTreeBuilder() {
  if (Builder) return Builder;
  return Builder = class HTMLTreeBuilder extends getParser() {
    // The synthetic fragment root isn't an open template. Form tokens still
    // use template semantics, without introducing a fake stack entry at EOF.
    _formInTemplate(token) {
      return token.tagName === 'form' && this.fragmentContext?.namespaceURI === html
        && this.fragmentContext.localName === 'template' && !this.openElements.tmplCount;
    }

    onStartTag(token) {
      if (!this._formInTemplate(token)) return super.onStartTag(token);
      this.openElements.tmplCount++;
      try { super.onStartTag(token); }
      finally { this.openElements.tmplCount--; }
    }

    onEndTag(token) {
      if (!this._formInTemplate(token)) return super.onEndTag(token);
      this.openElements.tmplCount++;
      try { super.onEndTag(token); }
      finally { this.openElements.tmplCount--; }
    }

    _resetInsertionModeForSelect(index) {
      // A select in a table, row or cell retains that insertion context.
      // Look through the select when resetting after a nested template.
      this.insertionMode = inBody;
      for (let i = index - 1; i > 0; i--) {
        const node = this.openElements.items[i];
        if (node.namespaceURI !== html) continue;
        if (node.localName === 'template') {
          this.insertionMode = this.tmplInsertionModeStack.at(-1) ?? inBody;
          break;
        }
        if (tableModes.has(node.localName)) {
          this.insertionMode = tableModes.get(node.localName);
          break;
        }
      }
    }

    _startTagOutsideForeignContent(token) {
      const name = token.tagName, stack = this.openElements;
      if (name === 'form' && stack.tmplCount && [8,12,13].includes(this.insertionMode)) {
        // Templates have an independent form scope. A form token directly
        // in a table is inserted and immediately popped, leaving the outer
        // document's form pointer untouched.
        this._insertElement(token, html);
        stack.pop();
        return;
      }
      if (name === 'select') {
        if (this.fragmentContext?.namespaceURI === html && this.fragmentContext.localName === 'select') return;
        this.selectId = token.tagID;
      }
      if (this.selectId !== undefined && stack.stackTop >= 0 && (name === 'select' || name === 'input'
        || name === 'hr' || name === 'option' || name === 'optgroup') && stack.hasInScope(this.selectId)) {
        if (name === 'select') {
          stack.generateImpliedEndTags();
          stack.popUntilTagNamePopped(this.selectId);
          return;
        }
        if (name === 'input') {
          const parent = stack.current;
          if (parent.localName === 'option' || parent.localName === 'optgroup'
            || parent.localName === 'select' && parent.options.length) {
            stack.generateImpliedEndTags();
            stack.popUntilTagNamePopped(this.selectId);
          }
        } else if (name === 'option') {
          while (stack.current.namespaceURI === html && optionClosers.has(stack.current.localName)) stack.pop();
        } else stack.generateImpliedEndTags();
      }
      super._startTagOutsideForeignContent(token);
      if (this.insertionMode === inSelect) this.insertionMode = inBody;
      else if (this.insertionMode === inSelectTable) this._resetInsertionModeForSelect(stack.stackTop);
    }

    _endTagOutsideForeignContent(token) {
      if (token.tagName !== 'select') return super._endTagOutsideForeignContent(token);
      if (this.openElements.stackTop >= 0 && this.openElements.hasInScope(token.tagID)) {
        this.openElements.generateImpliedEndTags();
        this.openElements.popUntilTagNamePopped(token.tagID);
      }
    }
  };
}

// Keep ordinary well-formed markup on the lightweight tree builder. Use
// the full tokenizer when a fragment starts in a different insertion mode,
// or when markup needs foster parenting, foreign-content integration,
// active formatting recovery, or context-sensitive character references.
const specialContexts = new Set(['html','head','template','table','tbody','thead','tfoot','tr','td','th',
  'caption','colgroup','select','optgroup','option','frameset','noscript','form']);
const structuralTokens = /<\/?(?:table|tbody|thead|tfoot|tr|th|td|caption|colgroup|col|template|frameset|frame|noscript|math|foreignobject|select|optgroup|ruby|rb|rt|rp|rtc|applet|marquee|nobr|font|xmp|plaintext|listing|isindex|center|dir|summary|dt|dd)(?=[\t\n\f\r />])|\0/i;
const unusualDeclaration = /<\?|<!(?!doctype[\t\n\f\r ]+html[\t\n\f\r ]*>|--[^<>-]*-->)/i;
const formatting = /<(a|b|i|u|s|em|strong|small|big|code|tt|strike)(?=[\t\n\f\r />])[^<>]*>[^<]*<(?!\/\1[\t\n\f\r />])/i;
const unusualStructure = /<\/head\s*>[\t\n\f\r ]*<(?!body\b)|<\/html\s*>[\t\n\f\r ]*<|<p\s*>\s*<(?:button|search|section|details|dialog|main)\b|<\/[a-z][^<>]*$/i;
const references = /&(?!(?:amp|lt|gt|quot|apos|nbsp);)(?:#[0-9x]|[a-z][a-z0-9]+)/i;
export function needsHTMLTreeBuilder(markup, context = null) {
  if (context) {
    if (context.namespaceURI !== html || specialContexts.has(context.localName)) return true;
    if (/<form[\t\n\f\r />]/i.test(markup)) return true;
  }
  if (structuralTokens.test(markup) || unusualDeclaration.test(markup) || formatting.test(markup)
    || unusualStructure.test(markup)) return true;
  if (!context && markup.includes('<!--') && !/<body\b/i.test(markup)) return true;
  if (/<\/head\b/i.test(markup) && !/<head\b/i.test(markup)
    || /<\/html\b/i.test(markup) && !/<html\b/i.test(markup)) return true;
  return markup.includes('&') && references.test(markup);
}
