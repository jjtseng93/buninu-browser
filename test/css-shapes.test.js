import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';

test('shape declarations share one grammar and reject invalid updates before replacing important values', () => {
  const {document,window} = parseHTMLDocument('<div></div>');
  try {
    const style = document.querySelector('div').style;
    for (const [input,expected] of [
      ['circle(closest-side at left)','circle(at left center)'],
      ['margin-box ellipse(20% 5em at top right)','ellipse(20% 5em at right top)'],
      ['padding-box polygon(nonzero, 0 0, 1px 0, 1em 2%)','polygon(0px 0px, 1px 0px, 1em 2%) padding-box'],
      ['inset(0 5px 0 5px round 12px / 12px)','inset(0px 5px round 12px)'],
      ['shape(from center, curve by 0 1px with 2px 0 from start, close)','shape(from center center, curve by 0px 1px with 2px 0px, close)'],
    ]) {
      expect(supportsDeclaration('shape-outside',input)).toBe(true);
      style.shapeOutside = input;
      expect(style.shapeOutside).toBe(expected);
    }
    style.setProperty('shape-outside','circle(5%)','important');
    for (const input of ['circle(-1%)','ellipse(12px)','inset(10% round -1px)','polygon(evenodd, 1px)',
      'path("l0 2")','border-box circle() content-box','circle(at left 1px top)','shape(from 0 0, arc by 2px 2px of 2px cw ccw)']) {
      expect(supportsDeclaration('shape-outside',input)).toBe(false);
      style.shapeOutside = input;
      expect(style.shapeOutside).toBe('circle(5%)');
      expect(style.getPropertyPriority('shape-outside')).toBe('important');
    }
  } finally { window.happyDOM.close(); }
});

test('shape lengths resolve once in the declaring font, preserving percentage bases and invalid variable resets', () => {
  const {document,window} = parseHTMLDocument('<section><div></div></section>');
  try {
    const parent=document.querySelector('section'), child=parent.firstElementChild;
    const styles = new StyleEngine().compute(document,[`
      section{font-size:20px;shape-outside:ellipse(1em 20% at bottom 1em right 10%) content-box;
        shape-image-threshold:170%;shape-margin:calc(20% + 2em)}
      div{font-size:10px;shape-outside:inherit;shape-image-threshold:inherit;shape-margin:1px;
        --bad:-1em;shape-margin:var(--bad);clip-path:xywh(10% 1em 3em 40px)}
    `]);
    expect(styles.get(parent).shapeOutside).toBe('ellipse(20px 20% at 90% calc(100% - 20px)) content-box');
    expect(styles.get(child).shapeOutside).toBe(styles.get(parent).shapeOutside);
    expect(styles.get(child).shapeImageThreshold).toBe(1);
    expect(styles.get(parent).shapeMargin).toBe('calc(20% + 40px)');
    expect(styles.get(child).shapeMargin).toBe('0px');
    expect(styles.get(child).clipPathValue).toBe('inset(10px calc(90% - 30px) calc(100% - 50px) 10%)');
  } finally {window.happyDOM.close();}
});
