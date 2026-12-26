import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withDocument(check) {
  const host = new RendererHost();
  const load = async source => {
    await host.call('loadDocument', {url:'https://lexicals.test/', source:'<!doctype html>'+source});
    await host.call('whenLoaded');
  };
  try { await check(load, source=>host.call('evaluate',source)); }
  finally { host.close(); }
}

test('classic declarations shadow Window and named elements without replacing their properties', async()=>{
  await withDocument(async(load,evaluate)=>{
    await load(`<div id="parent"></div><div id="named"></div>
      <script>window.originalName=window.name;
        function earlier() { return [parent.id, name, named, typeof later, later] }
      </script>
      <script>
        const parent=document.getElementById('parent'), name='local';
        let {named,later}={named:0,later:null};
        class Reader { static read() { return named } }
        var visible=()=>named;
      </script>
      <script>
        named++;
        window.result=[window.parent===window,parent.id,name,window.name===originalName,
          named,window.named.id,typeof window.later,typeof window.Reader,Reader.read(),window.visible(),
          ...earlier(),Function("return parent.id")(),eval("named"),(0,eval)("named")];
      </script>`);
    expect(await evaluate('result')).toEqual([true,'parent','local',true,1,'named','undefined','undefined',
      1,1,'parent','local',1,'object',null,'parent',1,1]);
    expect(await evaluate('earlier.toString()')).toBe('function earlier() { return [parent.id, name, named, typeof later, later] }');
  });
});

test('lexical initialization, immutable writes and redeclaration errors preserve existing bindings', async()=>{
  await withDocument(async(load,evaluate)=>{
    await load(`<script>
      window.errors=[];
      window.onerror=(message,url,line,column,e)=>{errors.push(e.name);return true};
      try { typeof value } catch(e) { errors.push(e.name) }
      const value=7;
      var oldVar=6;
    </script>
    <script>try { value=3 } catch(e) { errors.push(e.name) }</script>
    <script>window.bad=true; let newName=0,value=4;</script>
    <script>window.bad=true; const oldVar=9;</script>
    <script>window.bad=true; var value=42;</script>
    <script>window.after=[value,oldVar,typeof newName,typeof bad];</script>`);
    expect(await evaluate('errors')).toEqual(['ReferenceError','TypeError','SyntaxError','SyntaxError','SyntaxError']);
    expect(await evaluate('after')).toEqual([7,6,'undefined','undefined']);
  });
});

test('cached scripts give each document fresh bindings and indirect eval keeps its declarations local',async()=>{
  await withDocument(async(load,evaluate)=>{
    const source=`<script>let v=3; function inc(){return ++v}</script>
      <script>window.local=(0,eval)("const v=23; v");window.after=inc();</script>
      <script type="module">window.fromModule=v;</script>`;
    for(let i=0;i<2;i++){
      await load(source);
      expect(await evaluate('[local,after,fromModule,inc(),typeof window.v]')).toEqual([23,4,4,5,'undefined']);
    }
  });
});
