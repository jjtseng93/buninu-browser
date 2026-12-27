import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';
import {keywordSnapshot} from '../lib/style/keyword-properties.js';

test('page-break shorthands use the narrower legacy grammar and serialize the modern name',()=>{
  const {window,document}=parseHTMLDocument('<div></div>');
  try {
    const style=document.querySelector('div').style;
    style.cssText='page-break-before:always!important; break-before:column; page-break-inside:avoid';
    expect(style.breakBefore).toBe('page');
    expect(style.getPropertyPriority('page-break-before')).toBe('important');
    expect(style.breakInside).toBe('avoid');
    expect(style.cssText).toBe('break-before: page !important; break-inside: avoid;');
    expect(style.removeProperty('page-break-before')).toBe('always');
    expect(style.breakBefore).toBe('');
    style.breakAfter='always';
    expect(style.pageBreakAfter).toBe('');
    style.pageBreakAfter='column';
    expect(style.breakAfter).toBe('always');
    expect(supportsDeclaration('page-break-after','page')).toBeFalse();
    expect(supportsDeclaration('page-break-inside','avoid')).toBeTrue();
    expect(supportsDeclaration('page-break-inside','left')).toBeFalse();
  } finally { window.happyDOM.close(); }
});

test('page-break variables expand in the legacy syntax after substitution',()=>{
  const {window,document}=parseHTMLDocument('<div></div>');
  try {
    const div=document.querySelector('div');
    div.style.pageBreakBefore='var(--next)';
    expect(div.style.pageBreakBefore).toBe('var(--next)');
    expect(div.style.breakBefore).toBe('');
    expect(div.style.cssText).not.toContain('page-break-before');
    const styles=new StyleEngine().compute(document,['div{--next:always; break-after:column;page-break-inside:avoid}']);
    const result=keywordSnapshot(styles.get(div));
    expect(result).toMatchObject({breakBefore:'page',pageBreakBefore:'always',breakAfter:'column',
      pageBreakAfter:'',breakInside:'avoid',pageBreakInside:'avoid'});
  } finally {window.happyDOM.close();}
});
