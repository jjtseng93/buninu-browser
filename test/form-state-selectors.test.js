import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

function exercise(html, run) {
  const {document,window} = parseHTMLDocument(html);
  try { run(document, selector => [...document.querySelectorAll(selector)].map(e => e.id)); }
  finally { window.happyDOM.abort(); }
}

test('checked and default track current and initial states independently', () => {
  exercise('<input id=c type=checkbox checked><select><option id=a selected>A</option><option id=b>B</option></select>', (doc, ids) => {
    expect(ids(':checked')).toEqual(['c','a']);
    const c = doc.querySelector('input');
    c.indeterminate = true;
    expect(ids(':checked:indeterminate')).toEqual(['c']);
    c.checked = false;
    doc.querySelector('select').selectedIndex = 1;
    expect(ids(':checked')).toEqual(['b']);
    expect(ids(':default')).toEqual(['c','a']);
    c.type = 'text';
    expect(ids(':default')).toEqual(['a']);
    expect(ids(':indeterminate')).toEqual([]);
  });
});

test('indeterminate accounts for owner-scoped radio groups and valueless progress', () => {
  exercise('<input id=a name=r type=radio><input id=b name=r type=radio><form><input id=c name=r type=radio checked></form><progress id=p></progress>', (doc,ids) => {
    expect(ids(':indeterminate')).toEqual(['a','b','p']);
    doc.getElementById('b').checked = true;
    expect(ids(':indeterminate')).toEqual(['p']);
    doc.getElementById('p').setAttribute('value','0');
    expect(ids(':indeterminate')).toEqual([]);
  });
});

test('default submitters and required support are re-evaluated after input type changes', () => {
  exercise('<input id=i type=image form=f required><form id=f><button id=b>ok</button><textarea id=t></textarea></form>', (doc,ids) => {
    expect(ids(':default')).toEqual(['i']);
    expect(ids(':required')).toEqual([]);
    expect(ids(':optional')).toEqual(['i','b','t']);
    doc.getElementById('i').type = 'text';
    expect(ids(':default')).toEqual(['b']);
    expect(ids(':required')).toEqual(['i']);
  });
});

test('open applies to HTML disclosure controls and dialogs', () => {
  exercise('<details open id=d></details><dialog id=m></dialog><div open id=v></div>', (doc,ids) => {
    expect(ids(':open')).toEqual(['d']);
    doc.getElementById('m').setAttribute('open','');
    expect(ids(':open')).toEqual(['d','m']);
  });
});
