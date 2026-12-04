import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {parseLanguageRanges} from '../lib/happy-dom/selector-language.js';
import {sheetTraits} from '../lib/style/selector-traits.js';

test(':lang validates CSS grammar independently of language range grammar', () => {
  const {document, window} = parseHTMLDocument('<div lang=en id=target></div>');
  try {
    const target = document.getElementById('target');
    for (const selector of [':lang()', ':lang(en,)', ':lang(,en)', ':lang(en fr)', ':lang(*)', ':lang(1)', ':lang([en])'])
      expect(() => target.matches(selector)).toThrow();
    for (const selector of [':lang(en)', ':LANG(EN)', ':lang("EN")', ':lang(fr,en)', String.raw`:lang(\65 n)`, ':lang(/*a*/en/**/)'])
      expect(target.matches(selector)).toBeTrue();
    for (const selector of [':lang("bad_language")', ':lang("en-ninechars")', ':lang("1")'])
      expect(target.matches(selector)).toBeFalse();
    expect(parseLanguageRanges('"", "de-*-DE"')).toEqual(['', ['de', '*', 'de']]);
    expect(sheetTraits('div:LANG(en) {opacity:.5}').language).toBeTrue();
    expect(sheetTraits('.unrelated {opacity:.5}').language).toBeFalse();
  } finally { window.happyDOM.close(); }
});

test(':lang inherits across detached subtrees and shadow hosts, and xml:lang overrides lang', () => {
  const {document, window} = parseHTMLDocument('<main lang=en id=parent><div id=host><i id=light></i></div></main>');
  try {
    const parent=document.getElementById('parent'), host=document.getElementById('host'), light=document.getElementById('light');
    const shadow=host.attachShadow({mode:'closed'});shadow.innerHTML='<span id=inner></span><slot lang=fr></slot>';
    const inner=shadow.getElementById('inner');
    expect(inner.matches(':lang(en)')).toBeTrue();expect(light.matches(':lang(en)')).toBeTrue();
    parent.remove();expect(inner.matches(':lang(en)')).toBeTrue();
    parent.lang='fr';expect(inner.matches(':lang(en)')).toBeFalse();expect(inner.matches(':lang(fr)')).toBeTrue();
    host.lang='';expect(inner.matches(':lang(fr)')).toBeFalse();expect(inner.matches(':lang("")')).toBeTrue();
    host.removeAttribute('lang');host.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:lang','de');
    expect(inner.matches(':lang(de)')).toBeTrue();host.lang='en';expect(inner.matches(':lang(de)')).toBeTrue();
    host.removeAttributeNS('http://www.w3.org/XML/1998/namespace','lang');expect(inner.matches(':lang(en)')).toBeTrue();
    parent.removeAttribute('lang');host.removeAttribute('lang');expect(inner.matches(':lang("")')).toBeFalse();
    expect(inner.matches(':lang("*")')).toBeFalse();
    const foreign=document.createElementNS('urn:example','part');foreign.setAttribute('lang','de');
    expect(foreign.matches(':lang(de)')).toBeFalse();foreign.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:lang','de');
    expect(foreign.matches(':lang(de)')).toBeTrue();
  } finally { window.happyDOM.close(); }
});

test(':lang applies extended filtering without skipping singleton extension boundaries', () => {
  const {document, window}=parseHTMLDocument('<div id=target></div>');
  try {
    const target=document.getElementById('target');
    for(const language of ['de-DE','de-Latn-DE','DE-latn-de-1996']) {
      target.lang=language;
      for(const range of ['de-DE','de-*-DE','*-DE','de-*','*']) expect(target.matches(':lang("'+range+'")')).toBeTrue();
    }
    target.lang='fr-x-standard';expect(target.matches(':lang(fr-x)')).toBeTrue();expect(target.matches(':lang(fr-standard)')).toBeFalse();
    expect(target.matches(':lang("fr-*-standard")')).toBeFalse();
    target.lang='fr-ninechars';expect(target.matches(':lang(fr)')).toBeFalse();
    target.lang='enough';expect(target.matches(':lang(en)')).toBeFalse();
    target.lang=' en ';expect(target.matches(':lang(en)')).toBeFalse();
  } finally { window.happyDOM.close(); }
});
