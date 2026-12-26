import {getParser} from '../../vendor/parse5/parser.js';
import {quirksMode} from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Mode belongs to a parsing operation, not the mutable doctype node.
// Limited quirks uses standards-mode selector matching and compatMode.
export function initializeDocumentMode(document, srcdoc=false) {
  const type=document.doctype;
  if (srcdoc || type?.name==='html' && !type.publicId && !type.systemId) {
    document[quirksMode]=false;
  } else if (!type || type.name!=='html') {
    document[quirksMode]=true;
  } else {
    // Use the same legacy public/system identifier tables as document.write.
    // Normal HTML and absent doctypes never need to initialize parse5.
    const parser=new (getParser())();
    parser.onDoctype({name:type.name, publicId:type.publicId||null, systemId:type.systemId||null});
    document[quirksMode]=parser.document.mode==='quirks';
  }
}

export function inQuirksMode(document) {
  return document?.[quirksMode]===true;
}

export function asciiLower(value) {
  return value && /[A-Z]/.test(value) ? value.replace(/[A-Z]/g,c=>c.toLowerCase()) : value;
}
