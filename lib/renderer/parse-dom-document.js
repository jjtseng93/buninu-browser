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
  source=source.toWellFormed();
  const result=parseXMLTree(window,source);
  let document=result.document;
  if(!result.valid){
    // Keep a complete prolog if the input ended before the document element.
    // The XML validator requires a root, so validate this case separately
    // before moving the comments and instructions into the error document.
    document=new window.XMLDocument();
    if (/^[\t\n\r ]*<(?:\?|!--)/.test(source)) {
      const prolog=parseXMLTree(window,source+'<root/>');
      if (prolog.valid) {
        const root=prolog.document;
        while (root.firstChild && [7,8].includes(root.firstChild.nodeType))
          document.appendChild(root.firstChild);
      }
    }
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
