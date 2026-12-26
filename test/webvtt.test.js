import {expect, test} from 'bun:test';
import {parseWebVTT} from '../lib/media/webvtt.js';

test('loads identified and anonymous WebVTT cues and skips comments', () => {
  const text = '\uFEFFWEBVTT captions\r\n\r\nNOTE ignored\r\nplain comment\r\n\r\nopening\r\n00:01.250 --> 01:01:01.500 align:start\r\n第一行\r\n第二行\r\n\r\n00:02.000 --> 00:03.000\r\nnext';
  expect(parseWebVTT(text)).toEqual([
    {id:'opening',startTime:1.25,endTime:3661.5,settings:'align:start',text:'第一行\n第二行'},
    {id:'',startTime:2,endTime:3,settings:'',text:'next'},
  ]);
});

test('WebVTT recovers a cue after a NOTE block and accepts adjacent timing separators', () => {
  const text = 'WEBVTT\n\nNOTE ignored\n00:00.000 --> 00:01.000\n\nNOTE a\nNOTE b\n00:02.000\f-->00:03.000\nText';
  expect(parseWebVTT(text)).toEqual([
    {id:'NOTE ignored',startTime:0,endTime:1,settings:'',text:''},
    {id:'',startTime:2,endTime:3,settings:'',text:'Text'},
  ]);
});

test('rejects an invalid signature and recovers after a malformed timestamp', () => {
  expect(parseWebVTT('not a WEBVTT file')).toBeNull();
  expect(parseWebVTT('WEBVTT\n\n00:65.000 --> 00:66.000\nbad\n\n00:00.000 --> 00:01.000\nvalid')).toEqual([
    {id:'',startTime:0,endTime:1,settings:'',text:'valid'},
  ]);
});

import {RendererHost} from '../lib/renderer/host.js';

test('page scripts can construct and edit cues and request independent cue fragments', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,source:'<!doctype html>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const cue=new VTTCue(1,2,'<v Ada><b>Hello &amp; welcome</b></v>');
      cue.endTime=4; cue.size=50;
      const fragment=cue.getCueAsHTML();
      return [cue instanceof TextTrackCue, cue.endTime, cue.size, fragment.firstChild.title,
        fragment.firstChild.firstChild.tagName, fragment.textContent, cue.getCueAsHTML()!==fragment];
    })()`)).toEqual([true,4,50,'Ada','B','Hello & welcome',true]);
  } finally {await host.close();}
});

test('media track lists reflect DOM order, cue ownership, timing and mode', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,source:'<video><track id="cc" label="中文"></video>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const video=document.querySelector('video'), list=video.textTracks, cc=list.getTrackById('cc');
      const t=video.addTextTrack('captions','English','en'), cues=t.cues, active=t.activeCues;
      const cue=new VTTCue(0,2,'hello'); cue.id='a'; t.addCue(cue);
      const result=[list instanceof TextTrackList,list.length,list[0]===cc,list[1]===t,cc.label,
        cc.cues===null,cues.getCueById('a')===cue,active[0]===cue];
      cc.addCue(cue); cc.mode='showing';
      document.getElementById('cc').remove();
      return [...result,cues.length,list.length,cc.cues[0]===cue,cue.track===cc];
    })()`)).toEqual([true,2,true,true,'中文',true,true,true,0,1,true,true]);
  } finally {await host.close();}
});

test('enabled track loads a WebVTT resource and replaces cues after changing src', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,source:'<video><track></video>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`(() => {
      const el=document.querySelector('track'), t=el.track;
      window.events=[];
      el.addEventListener('load',()=>events.push([el.readyState,t.cues.length,t.cues[0].text]));
      el.src='data:text/vtt,'+encodeURIComponent('WEBVTT\\n\\n00:00.000 --> 00:01.000\\nfirst');
      t.mode='hidden';
    })()`);
    async function events(count) {
      for (let i=0;i<50;i++) {
        const result=await host.call('evaluate','window.events.slice()');
        if(result.length>=count)return result;
        await Bun.sleep(10);
      }
    }
    expect(await events(1)).toEqual([[2,1,'first']]);
    await host.call('evaluate',`document.querySelector('track').src='data:text/vtt,'+encodeURIComponent('WEBVTT\\n\\n00:01.000 --> 00:02.000\\nsecond')`);
    expect(await events(2)).toEqual([[2,1,'first'],[2,1,'second']]);
  } finally {await host.close();}
});

test('default markup starts loading without script accessing a track', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.start();
    const source = '<video><track default src="data:text/vtt,WEBVTT%0A%0A00:00.000%20--%3E%2000:02.000%0AHello"></video>';
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,source});
    await host.call('whenLoaded');
    await Bun.sleep(30);
    expect(await host.call('evaluate',`(() => {
      const el=document.querySelector('track');
      return [el.readyState,el.track.mode,el.track.activeCues[0]?.text];
    })()`)).toEqual([2,'showing','Hello']);
  } finally {await host.close();}
});

test('changing cue membership dispatches enter, exit and cuechange', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,source:'<video></video>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`(() => {
      window.log=[]; window.t=document.querySelector('video').addTextTrack('metadata');
      window.c=new VTTCue(0,2,'entry');
      c.addEventListener('enter',()=>log.push('enter'));
      c.addEventListener('exit',()=>log.push('exit'));
      t.addEventListener('cuechange',()=>log.push('changed'));
      t.addCue(c);
    })()`);
    expect(await host.call('evaluate','log.slice()')).toEqual(['enter','changed']);
    await host.call('evaluate','t.removeCue(c)');
    expect(await host.call('evaluate','log.slice()')).toEqual(['enter','changed','exit','changed']);
  } finally {await host.close();}
});

test('showing captions paint into the video; hidden cues remain accessible', async () => {
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,
      source:'<video width="320" height="180"></video>'});
    await host.call('whenLoaded');
    const original=await host.call('screenshot');
    await host.call('evaluate',`window.t=document.querySelector('video').addTextTrack('captions');t.addCue(new VTTCue(0,10,'字幕 Hello'));t.mode='showing'`);
    const centered=await host.call('screenshot');
    expect(centered).not.toBe(original);
    await host.call('evaluate',"window.c=t.cues[0];c.position=25;c.size=40;c.snapToLines=false;c.line=10;c.align='left'");
    expect(await host.call('screenshot')).not.toBe(centered);
    await host.call('evaluate',"c.position='auto';c.size=100;c.line='auto';c.align='center'");
    expect(await host.call('screenshot')).toBe(centered);
    await host.call('evaluate',"t.mode='hidden'");
    expect(await host.call('screenshot')).toBe(original);
    expect(await host.call('evaluate','t.activeCues[0].text')).toBe('字幕 Hello');
  } finally {await host.close();}
});

test('indexed textTracks delivers add, mode change and removal events',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',status:200,source:'<video></video>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`window.v=document.querySelector('video');window.list=v.textTracks;window.log=[];
      list.onaddtrack=e=>log.push(e.track.label);
      list.addEventListener('removetrack',e=>log.push('removed '+e.track.label));
      list.onchange=()=>log.push('changed');
      v.addTextTrack('metadata','script').mode='showing';
      window.el=document.createElement('track');el.label='element';v.appendChild(el);el.remove()`);
    for(let n=0;n<50 && await host.call('evaluate','log.length')<4;n++)await Bun.sleep(10);
    expect(await host.call('evaluate','log.slice().sort()')).toEqual(['changed','element','removed element','script']);
  } finally {await host.close();}
});

test('cue fragments preserve inline WebVTT timestamps within voice and language spans', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',source:'<video></video>'});
    expect(await host.call('evaluate', `(() => {
      const fragment = new VTTCue(0, 5, '<v.speaker Ada><lang en>Hello<00:01.250> there<60:00.000><001:02:03.004').getCueAsHTML();
      const voice = fragment.firstChild, lang = voice.firstChild;
      return [voice.title, voice.className, lang.lang, [...lang.childNodes].map(node =>
        node.nodeType === 7 ? [node.target,node.data] : node.textContent)];
    })()`)).toEqual(['Ada','speaker','en',['Hello',['timestamp','00:00:01.250'],' there',['timestamp','01:02:03.004']]]);
  } finally { await host.close(); }
});

test('cue text decodes named and numeric references once without interpreting decoded markup', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',source:'<video></video>'});
    expect(await host.call('evaluate', `(() => {
      const cue = new VTTCue(0,1,'<v &copy; Ada>&ClockwiseContourIntegral;&notit; &#x80 &#0; &lt;b&gt;&amp;lt;</v>');
      const span = cue.getCueAsHTML().firstChild;
      return [span.title, span.textContent, span.childElementCount];
    })()`)).toEqual(['© Ada','∲¬it; € � <b>&lt;',0]);
  } finally { await host.close(); }
});

test('cue start tags preserve annotation whitespace, class separators and implicit end of input', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://video.test/',contentType:'text/html',source:'<video></video>'});
    expect(await host.call('evaluate', `(() => {
      const parse = text => new VTTCue(0,1,text).getCueAsHTML().firstChild;
      return [parse('<b').localName, parse('<c.').hasAttribute('class'),
        parse('<v..one..two.   Ada  >').className, parse('<v..one..two.   Ada  >').title,
        parse('<lang en\\n US >').lang, parse('<c.a b>').className];
    })()`)).toEqual(['b',false,'one  two ','  Ada  ','en\n US ','a b']);
  } finally { await host.close(); }
});

test('detached default tracks load after insertion and reset the live cue list on src changes', async () => {
  const host = new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument', {url:'https://video.test/',contentType:'text/html',status:200,source:'<!doctype html>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `(async () => {
      const video = document.createElement('video'), track = document.createElement('track');
      track.default = true;
      track.kind = 'metadata';
      track.srclang = 'en';
      track.src = 'data:text/vtt,' + encodeURIComponent('WEBVTT\\n\\n00:01.000 --> 00:02.000\\nfirst');
      video.append(track);
      const before = [track.track.mode, track.readyState, track.hasAttribute('default')];
      const added = new Promise(resolve => video.textTracks.onaddtrack = e => resolve(e.track === track.track));
      await new Promise(resolve => track.onload = resolve);
      const cues = track.track.cues, cue = cues[0];
      const loaded = [track.track.mode, track.track.language, track.readyState, cue.text];
      track.src = '';
      const cleared = [cues === track.track.cues, cues.length, cue.track];
      await new Promise(resolve => track.onerror = resolve);
      const empty = new VTTCue(0, 1, '').getCueAsHTML();
      return [before, await added, loaded, cleared, track.readyState, empty.firstChild instanceof Text];
    })()`)).toEqual([['disabled',0,true], true, ['hidden','en',2,'first'], [true,0,null], 3, true]);
  } finally { await host.close(); }
});

test('regions follow the latest definition, reject invalid compound settings and repaint on anchor edits',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    const payload=['WEBVTT','','REGION','id:box width:20%','','REGION','id:box width:50% lines:2',
      'regionanchor:0%,0% viewportanchor:10%,10% viewportanchor:90%,invalid','',
      '0:00:00.000 --> 00:12.000 region:box line:1.5,unknown','Top','',
      '00:15.000 --> 00:17.000 region:box line:'+ '9'.repeat(350),'Later','',
      '00:20.000 --> 00:21.000 region:box line:1.5,center','Outside'].join('\n');
    await host.call('loadDocument',{url:'https://video.test/',source:
      '<video width="320" height="180"><track default src="data:text/vtt,'+encodeURIComponent(payload)+'"></video>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const [a,b,c]=document.querySelector('track').track.cues;
      const r=window.captionRegion=a.region;
      return [r instanceof VTTRegion,r===b.region,r.width,r.viewportAnchorX,r.viewportAnchorY,
        a.line,b.line,c.region,c.line,c.lineAlign];
    })()`)).toEqual([true,true,50,10,10,'auto','auto',null,1.5,'center']);
    const left=await host.call('screenshot');
    await host.call('evaluate','captionRegion.viewportAnchorX=50');
    expect(await host.call('screenshot')).not.toBe(left);
    await host.call('evaluate','captionRegion.viewportAnchorX=10');
    expect(await host.call('screenshot')).toBe(left);
  } finally {await host.close();}
},25000);

test('::cue selectors paint active cue nodes without exposing them to DOM queries', async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://cue.test/',source:
      '<style></style><video width="320" height="160"></video>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const t=document.querySelector('video').addTextTrack('captions');
      window.c=new VTTCue(0,10,'Left <c.hot>Middle</c> <v Ana>Right</v>');
      t.addCue(c); t.mode='showing';
      window.sheet=document.querySelector('style');
      return ['::cue','::cue(*)','video::cue(v, .hot)','::cue(v .hot)','::cue()',':cue(v)']
        .map(s=>CSS.supports('selector('+s+')'));
    })()`)).toEqual([true,true,true,false,false,false]);
    const normal=await host.call('screenshot');
    await host.call('evaluate',`sheet.textContent='video::cue(.hot) {color:red}';void 0`);
    const hot=await host.call('screenshot');
    expect(hot).not.toBe(normal);
    await host.call('evaluate',`sheet.textContent+='::cue(v[voice="Ana"]) {color:blue}';void 0`);
    const both=await host.call('screenshot');
    expect(both).not.toBe(hot);
    expect(await host.call('evaluate',`document.querySelector('v, .hot, video::cue(.hot)')===null`)).toBe(true);
    await host.call('evaluate',`sheet.textContent='video::cue(#title){color:lime}';void 0`);
    expect(await host.call('screenshot')).toBe(normal);
    await host.call('evaluate',`c.id='title'`);
    expect(await host.call('screenshot')).not.toBe(normal);
    await host.call('evaluate',`sheet.textContent='';void 0`);
    expect(await host.call('screenshot')).toBe(normal);
  }finally{await host.close()}
},25000);
