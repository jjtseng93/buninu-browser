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
    constructor(...args) {
      super(...args);
      // CDATA recognition uses the adjusted node's namespace, including
      // HTML integration points such as SVG title and MathML mtext. Other
      // tokens still follow the usual foreign-content integration rules.
      const parser=this, declaration=this.tokenizer._stateMarkupDeclarationOpen;
      this.tokenizer._stateMarkupDeclarationOpen=function(cp) {
        const previous=this.inForeignNode;
        this.inForeignNode=parser.currentNotInHTML;
        try { return declaration.call(this,cp); }
        finally { this.inForeignNode=previous; }
      };
    }

    _isSpecialElement(element,id) {
      return element.namespaceURI===html && element.localName==='search' || super._isSpecialElement(element,id);
    }

    // The bundled stack predates search as a special element and select
    // as a scope boundary. Extend its indexed queries only when needed.
    _searchBoundary(id) {
      this.searchId=id;
      for (const name of ['hasListItemBoundaryAbove','hasSpecialElementAbove']) {
        const check=this.openElements[name];
        this.openElements[name]=function(index) {
          return check.call(this,index) || this.indexOfTopmost(id)>index;
        };
      }
    }

    _selectBoundary(id) {
      this.selectId=id;
      for (const name of ['hasInScope','hasInButtonScope','hasInListItemScope']) {
        const check=this.openElements[name];
        this.openElements[name]=function(tag,element) {
          if (!check.call(this,tag,element)) return false;
          if (tag===id) return true;
          const boundary=this.indexOfTopmost(id);
          return boundary<0 || (element?this._indexOf(element):this.indexOfTopmost(tag))>boundary;
        };
      }
    }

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
      if (name === 'search' && this.searchId === undefined) this._searchBoundary(token.tagID);
      if (name === 'form' && stack.tmplCount && [8,12,13].includes(this.insertionMode)) {
        // Templates have an independent form scope. A form token directly
        // in a table is inserted and immediately popped, leaving the outer
        // document's form pointer untouched.
        this._insertElement(token, html);
        stack.pop();
        return;
      }
      if ((name === 'select' || name === 'input') && this.fragmentContext?.namespaceURI === html
        && this.fragmentContext.localName === 'select') return;
      if (name === 'select') {
        if (this.selectId === undefined) this._selectBoundary(token.tagID);
      }
      if (this.selectId !== undefined && stack.stackTop >= 0 && (name === 'select' || name === 'input'
        || name === 'hr' || name === 'option' || name === 'optgroup') && stack.hasInScope(this.selectId)) {
        if (name === 'select' || name === 'input') {
          stack.generateImpliedEndTags();
          stack.popUntilTagNamePopped(this.selectId);
          if (name === 'select') return;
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
const structuralTokens = /<\/?(?:table|tbody|thead|tfoot|tr|th|td|caption|colgroup|col|template|frameset|frame|noscript|math|foreignobject|select|optgroup|ruby|rb|rt|rp|rtc|applet|marquee|nobr|font|xmp|plaintext|listing|isindex|center|dir|summary|dt|dd|menuitem|search|basefont|bgsound|keygen)(?=[\t\n\f\r />])|\0/i;
// A malformed tag can end inside an attribute, look like a comment closer,
// or have end-tag attributes. These all require the tokenizer's tag states.
const irregularTag = /<\/(?:[^a-z]|br\b|[a-z][^\s<>/]*[\s/]+[^\s>])|<[a-z][^<>"']*(?:<\/|--!?>)|<[a-z][^\s<>/]*:\/|<svg\b[^<>]*\s(?:xml|xlink|xmlns):/i;
const formClose = /<(?:address|article|aside|div|fieldset|main|p|section|span)(?=[\t\n\f\r />])[^<>]*>[^<]*<\/form\b/i;
// Only visit the relevant tags. Repeating a lookahead per character can
// spend more time on a long run of plain text than the lightweight parser.
const boundaries = /<(\/?)(li|button|ol|ul|menu)(?=[\t\n\f\r />])/gi;
function hasImpliedClose(markup) {
  boundaries.lastIndex=0;
  let item=false, button=false, match;
  while ((match=boundaries.exec(markup))) {
    const tag=match[2].toLowerCase(), opening=!match[1];
    if (tag==='button') {
      if (opening && button) return true;
      button=opening;
    } else if (tag==='li') {
      if (opening && item) return true;
      item=opening;
    } else item=false;
  }
  return false;
}
const unusualDeclaration = /<\?|<!(?!doctype[\t\n\f\r ]+html[\t\n\f\r ]*>|--[^<>-]*-->)/i;
const earlyEndTag = /^[\t\n\f\r ]*(?:<!doctype[^>]*>[\t\n\f\r ]*)?(?:<html\b[^>]*>[\t\n\f\r ]*)?<\/[a-z]/i;
const formatting = /<(a|b|i|u|s|em|strong|small|big|code|tt|strike)(?=[\t\n\f\r />])[^<>]*>[^<]*<(?!\/\1[\t\n\f\r />])/i;
const unusualStructure = /<\/head\s*>[\t\n\f\r ]*<(?!body\b)|<\/html\s*>\s*\S|<p\s*>\s*<(?:button|search|section|details|dialog|main)\b|<\/[a-z][^<>]*$|<(head|button|menu|ol|ul)\b[^<>]*>[^<]*<\/(?!\1\b)/i;
const references = /&(?!(?:amp|lt|gt|quot|apos|nbsp);)(?:#[0-9x]|[a-z][a-z0-9]+)/i;
export function needsHTMLTreeBuilder(markup, context = null) {
  if (context) {
    if (context.namespaceURI !== html || specialContexts.has(context.localName)) return true;
    if (/<form[\t\n\f\r />]/i.test(markup)) return true;
  }
  if (structuralTokens.test(markup) || unusualDeclaration.test(markup) || formatting.test(markup)
    || unusualStructure.test(markup) || formClose.test(markup) || irregularTag.test(markup) || hasImpliedClose(markup)) return true;
  if (!context && (earlyEndTag.test(markup) || markup.includes('<!--') && !/<body\b/i.test(markup))) return true;
  if (/<\/head\b/i.test(markup) && !/<head\b/i.test(markup)
    || /<\/body\b/i.test(markup) && !/<body\b/i.test(markup)
    || /<\/html\b/i.test(markup) && !/<html\b/i.test(markup)) return true;
  return markup.includes('&') && references.test(markup);
}
