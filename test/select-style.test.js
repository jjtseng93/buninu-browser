import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {supportsSelector} from '../lib/happy-dom/selector-syntax.js';

test('base select, nested options and picker styles use independent author cascades', () => {
  const {document,window} = parseHTMLDocument('<select><button>Choose</button><div><option>One</option></div><optgroup><option>Two</option></optgroup></select><select size=4><option>Three</option></select>');
  try {
    const styles = new StyleEngine({deferHidden:true}).compute(document, [`
      body { color:green; font-size:20px }
      select:first-of-type, ::picker(select) { appearance:base-select }
      select::picker(select) { color:blue; max-height:80px }
      select::picker-icon { color:orange }
      option::checkmark { color:red }
      option { padding-left:11px }
    `]);
    const [single,list] = document.querySelectorAll('select');
    const option = single.querySelector('option');
    expect(styles.get(single)).toMatchObject({appearance:'base-select',display:'inline-flex',fontSize:20,color:'rgba(0, 128, 0, 1)'});
    expect(styles.get(single.querySelector('button')).display).toBe('contents');
    expect(styles.get(option)).toMatchObject({display:'flex',minHeight:24});
    expect(styles.get(option).padding[3]).toBe(11);
    expect(styles.get(single.querySelector('optgroup'))).toMatchObject({display:'block',fontWeight:700});
    expect(styles.get(list)).toMatchObject({appearance:'auto',overflowScrollY:'auto'});
    expect(styles.get(list.querySelector('option')).display).toBe('block');
    expect(styles.getPseudo(single,'picker(select)')).toMatchObject({appearance:'base-select',position:'fixed',maxHeight:80,color:'rgba(0, 0, 255, 1)'});
    expect(styles.getResolvedPseudo(single,'picker-icon').color).toBe('rgba(255, 165, 0, 1)');
    expect(styles.getResolvedPseudo(option,'checkmark').color).toBe('rgba(255, 0, 0, 1)');
    for (const selector of ['select::picker(select)','::picker-icon','option::checkmark']) {
      expect(supportsSelector(selector)).toBeTrue();
      expect(document.querySelector(selector)).toBeNull();
    }
    expect(supportsSelector('::picker(button)')).toBeFalse();
    expect(supportsSelector('::picker()')).toBeFalse();
  } finally { window.happyDOM.abort(); }
});
