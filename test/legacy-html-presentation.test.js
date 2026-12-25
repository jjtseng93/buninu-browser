import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source, code) {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://legacy.test/', contentType:'text/html', source:'<!doctype html>' + source});
    await host.call('whenLoaded');
    return await host.call('evaluate', '(() => {' + code + '})()');
  } finally { await host.close(); }
}

test('column spans, cell spacing and cell padding update without replacing the table', async () => {
  expect(await page(`<table cellpadding=0 cellspacing=0 style="width:200px;table-layout:fixed">
    <colgroup><col width=50 span=2><col></colgroup>
    <tr><td width=10>A<td>B<td>C<tr><td colspan=2>D<td>E</table>`, `
    const c=document.querySelector('col'), t=document.querySelector('table'), cells=document.querySelectorAll('td');
    const read=()=>[...cells].map(td=>td.offsetWidth);
    const result=[read(),c.offsetWidth,getComputedStyle(cells[0]).paddingLeft];
    c.setAttribute('span','1'); cells[3].setAttribute('colspan','1');
    result.push(read(),c.offsetWidth);
    t.setAttribute('cellpadding','6'); t.setAttribute('cellspacing','5');
    return [...result,read(), getComputedStyle(cells[0]).paddingLeft];
  `)).toEqual([[50,50,100,100,100],100,'0px',[50,75,75,50,75],50,[50,65,65,50,65],'6px']);
});

test('center positions inline and fixed-width block children until CSS overrides alignment', async () => {
  expect(await page('<center style="width:300px"><div style="width:80px;height:10px"></div><span style="display:inline-block;width:60px;height:10px"></span></center>', `
    const c=document.querySelector("center"), s=getComputedStyle(c);
    const offsets=()=>[...c.children].map(child=>child.getBoundingClientRect().x-c.getBoundingClientRect().x);
    const result=[s.display,s.textAlign,offsets()];
    c.style.textAlign="left";
    return [...result,offsets()];
  `)).toEqual(['block','-webkit-center',[110,120],[0,0]]);
});

test('font hints use legacy colors, sizes and face below author rules and update after mutations', async () => {
  expect(await page('<style>.override {font:20px serif;color:green}</style><font color=red size=+2 face=monospace>X</font>', `
    const f=document.querySelector("font");
    function read(){const s=getComputedStyle(f);return [s.color,s.fontSize,s.fontFamily]}
    const result=[read()];
    f.color='chucknorris'; f.size='-5'; f.face='sans-serif'; result.push(read());
    f.color='00ff00'; f.size='9'; result.push(read());
    f.className='override'; result.push(read());
    return result;
  `)).toEqual([['rgb(255, 0, 0)','24px','monospace'],['rgb(192, 0, 0)','10px','sans-serif'],
    ['rgb(0, 255, 0)','48px','sans-serif'],['rgb(0, 128, 0)','20px','serif']]);
});

test('document color IDL follows the current body and Window status strings are independent', async () => {
  expect(await page('<body bgcolor=red><a href="/">link</a>', `
    const b=document.body, a=document.querySelector('a');
    const result=[document.bgColor, b.bgColor, document.fgColor, window.status, window.defaultStatus];
    document.fgColor="green"; b.link="blue"; document.alinkColor="orange"; b.vLink="purple";
    window.status=42; window.defaultStatus="ready";
    result.push(b.text,document.linkColor,b.aLink,document.vlinkColor,window.status,window.defaultStatus,
      getComputedStyle(b).backgroundColor,getComputedStyle(b).color,getComputedStyle(a).color);
    document.linkColor="red"; result.push(getComputedStyle(a).color);
    b.bgColor=null; document.fgColor=null; result.push(document.bgColor,b.getAttribute("text"));
    document.body=document.createElement("body");result.push(document.linkColor);
    document.body.remove();document.bgColor="black";result.push(document.bgColor);
    return result;
  `)).toEqual(['red','red','','','','green','blue','orange','purple','42','ready',
    'rgb(255, 0, 0)','rgb(0, 128, 0)','rgb(0, 0, 255)','rgb(255, 0, 0)','','','','']);
});

test('table alignment is inherited from rows, updates on cells, and yields to author text-align', async () => {
  expect(await page(`<style>td,th{padding:0;width:120px}span{display:inline-block;width:20px;height:10px}
    .override{text-align:left}</style><table><tr align=right><td align=CeNtEr><span></span></td><th><span></span></th></tr></table>`, `
    const td=document.querySelector('td'), th=document.querySelector('th');
    const read=c=>[getComputedStyle(c).textAlign,c.firstChild.getBoundingClientRect().x-c.getBoundingClientRect().x];
    const result=[read(td),read(th)];
    td.removeAttribute('align'); result.push(read(td));
    td.align='middle'; result.push(read(td));
    td.className='override'; result.push(read(td));
    th.align='left'; result.push(read(th));
    return result;
  `)).toEqual([['-webkit-center',50],['-webkit-right',100],['-webkit-right',100],
    ['-webkit-center',50],['left',0],['-webkit-left',0]]);
});

test('default styles for menu, mark, datalist, search, hgroup and titled abbreviations', async () => {
  expect(await page('<datalist><option>hidden</option></datalist><mark>marked</mark><menu><li>a</li></menu><search></search><hgroup></hgroup><abbr title>ABC</abbr>', `
    const css=tag=>getComputedStyle(document.querySelector(tag));
    const abbr=document.querySelector('abbr'), mark=document.querySelector('mark');
    const result=['datalist','menu','search','hgroup'].map(tag=>css(tag).display);
    result.push(css('menu').paddingLeft,css('menu').marginTop,css('mark').backgroundColor,css('mark').color);
    result.push(css('abbr').textDecorationLine,css('abbr').textDecorationStyle);
    abbr.removeAttribute('title');
    result.push(css('abbr').textDecorationLine);
    abbr.title='expanded';
    abbr.style.textDecoration='none';
    mark.style.backgroundColor='red';
    result.push(css('abbr').textDecorationLine,css('mark').backgroundColor);
    return result;
  `)).toEqual(['none','block','block','block','40px','16px','rgb(255, 255, 0)','rgb(0, 0, 0)',
    'underline','dotted','none','none','rgb(255, 0, 0)']);
});

test('image loading folds known keywords but preserves the original content attribute', async () => {
  expect(await page('<img loading="LAZY">',`
    const img=document.querySelector('img'), result=[img.loading];
    img.loading='EaGeR';
    result.push(img.loading,img.getAttribute('loading'));
    img.loading=' lazy ';
    result.push(img.loading);
    img.removeAttribute('loading');
    return [...result,img.loading];
  `)).toEqual(['lazy','eager','EaGeR','auto','auto']);
});
