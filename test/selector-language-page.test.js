import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('language attribute mutations invalidate inherited subjects and relational selectors',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://language.test/',source:`<style>
      .subject {opacity:.1}.subject:lang(en){opacity:.4}.subject:lang(fr){opacity:.8}
      #outside {opacity:.2}#outside:has(.subject:lang(fr)){opacity:.6}
      #branch:lang(fr) + #sibling {opacity:.7}
      </style><main id=outside><div id=branch lang=en><span class=subject id=leaf></span></div><aside id=sibling></aside></main>`});
    await host.call('whenLoaded');
    const read=()=>host.call('evaluate',`JSON.stringify(['leaf','outside','sibling'].map(id=>getComputedStyle(document.getElementById(id)).opacity))`);
    expect(JSON.parse(await read())).toEqual(['0.4','0.2','1']);
    await host.call('evaluate',`document.getElementById('branch').lang='fr'`);
    expect(JSON.parse(await read())).toEqual(['0.8','0.6','0.7']);
    await host.call('evaluate',`document.getElementById('branch').removeAttribute('lang')`);
    expect(JSON.parse(await read())).toEqual(['0.1','0.2','1']);
    await host.call('evaluate',`document.getElementById('outside').lang='en'`);
    expect(JSON.parse(await read())).toEqual(['0.4','0.2','1']);
    await host.call('evaluate',`document.getElementById('branch').setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:lang','fr')`);
    expect(JSON.parse(await read())).toEqual(['0.8','0.6','0.7']);
  }finally{await host.close();}
},30000);

test('language matching and part styles follow host and local language overrides',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://language.test/',source:`<style>#host::part(inner){opacity:.1}#host::part(inner):lang(en){opacity:.4}#host::part(inner):lang(fr){opacity:.8}#host::part(inner):lang(""){opacity:.6}</style><div id=host lang=en></div><script>
      globalThis.owner=document.getElementById('host');globalThis.root=owner.attachShadow({mode:'closed'});
      root.innerHTML='<span part=inner></span>';globalThis.inner=root.firstChild;</script>`});
    await host.call('whenLoaded');
    const read=()=>host.call('evaluate',`getComputedStyle(inner).opacity`);
    expect(await read()).toBe('0.4');
    await host.call('evaluate',`owner.lang='fr'`);expect(await read()).toBe('0.8');
    await host.call('evaluate',`inner.lang='en'`);expect(await read()).toBe('0.4');
    await host.call('evaluate',`inner.lang=''`);expect(await read()).toBe('0.6');
    await host.call('evaluate',`inner.removeAttribute('lang')`);expect(await read()).toBe('0.8');
    await host.call('evaluate',`owner.removeAttribute('lang')`);expect(await read()).toBe('0.1');
  }finally{await host.close();}
},30000);
