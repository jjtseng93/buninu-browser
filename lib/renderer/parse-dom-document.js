import {parseXMLTree} from '../happy-dom/xml-tree-parser.js';
import {setDocumentEncoding} from '../document-encoding.js';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

const ERROR_NAMESPACE='http://www.mozilla.org/newlayout/xml/parsererror.xml';

/** DOMParser's XML path shares the namespace-aware tree builder with XML
 * navigation, but never activates its document or installs a browsing context.
 * The caller supplies an inert parser window and already converted arguments,
 * then calls prepareDetachedDocument to attach its own URL/origin/factories. */
export function parseDOMXMLDocument(window,source,contentType) {
  // XML parsing consumes Unicode scalar values; lone UTF-16 surrogates become
  // replacement characters, while a valid pair remains one scalar value.
  const result=parseXMLTree(window,source.toWellFormed());
  let document=result.document;
  if(!result.valid){
    // Discard the partial tree. A legitimate author <parsererror> is accepted
    // when parsing succeeds; error detection uses parser state, not a selector.
    document=new window.XMLDocument();
    const error=document.createElementNS(ERROR_NAMESPACE,'parsererror');
    error.textContent=`XML parsing error: ${result.error||'Malformed XML'}`;
    document.appendChild(error);
  }
  document[S.contentType]=contentType;
  document[S.defaultView]=null;
  // DOMParser starts from a JS string, irrespective of an XML encoding
  // declaration or the surrounding document's legacy charset.
  setDocumentEncoding(document,'UTF-8');
  return document;
}
