import {test,expect} from 'bun:test';
import {createKeyboardActionDriver,keyboardDriverScript,keyboardActionPath} from './wpt/keyboard-actions.js';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';
const down=value=>({type:'keyDown',value}),up=value=>({type:'keyUp',value});
const key=(...actions)=>({id:'keys',type:'key',actions});

test('WPT key actions retain held modifiers across sends and distinguish repeated keydowns',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async(...args)=>calls.push(args));
  await driver([key(down('\uE009'),down('a'))]);
  await driver([key(down('a'),up('a'),up('a'),up('\uE009'))]);
  expect(calls).toEqual([
    ['Control',{eventType:'keydown',code:'ControlLeft',modifiers:2,repeat:false}],
    ['a',{eventType:'keydown',code:'KeyA',modifiers:2,repeat:false}],
    ['a',{eventType:'keydown',code:'KeyA',modifiers:2,repeat:true}],
    ['a',{eventType:'keyup',code:'KeyA',modifiers:2,repeat:false}],
    ['Control',{eventType:'keyup',code:'ControlLeft',modifiers:0,repeat:false}],
  ]);
});

test('right-hand modifier actions preserve physical codes and independent held masks',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async(name,event)=>calls.push([name,event.code,event.modifiers]));
  const keys=['\uE050','\uE051','\uE052','\uE053'];
  await driver([key(...keys.map(down),...keys.map(up))]);
  expect(calls).toEqual([
    ['Shift','ShiftRight',8],['Control','ControlRight',10],['Alt','AltRight',11],['Meta','MetaRight',15],
    ['Shift','ShiftRight',7],['Control','ControlRight',5],['Alt','AltRight',4],['Meta','MetaRight',0],
  ]);
});

test('WPT key actions reject unsupported sequences before any partial input or state change',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async(...args)=>calls.push(args));
  for(const actions of [null,[key(down('a')),{id:'mouse',type:'pointer',actions:[]}],
    [key(down('a'),down('ab'))],[key(down('a'),{type:'pause',duration:-1})],
    [key(down('a'),down('\uE100'))],[key(down('a')),key(up('a'))]])
    await expect(driver(actions)).rejects.toThrow('action_sequence');
  expect(calls).toEqual([]);
  await driver([key(up('a'))]);
  expect(calls).toEqual([]);
  await driver([key(down('a'),up('a'))]);
  expect(calls).toHaveLength(2);
});

test('WPT action ticks share a pause duration and serialize concurrent sequences',async()=>{
  const order=[],driver=createKeyboardActionDriver(async(key,options)=>{
    order.push(options.eventType+':'+key);await Promise.resolve();
  },async ms=>order.push(['pause',ms]));
  await Promise.all([
    driver([key(down('a'),up('a')),{id:'clock',type:'none',actions:[{type:'pause',duration:100}, {type:'pause',duration:0}]}]),
    driver([key(down('b'),up('b'))]),
  ]);
  expect(order.filter(item=>typeof item==='string')).toEqual(['keydown:a','keyup:a','keydown:b','keyup:b']);
  const pauses=order.filter(Array.isArray);
  expect(pauses).toHaveLength(1);expect(pauses[0][1]).toBeGreaterThan(0);expect(pauses[0][1]).toBeLessThanOrEqual(100);
});

test('WPT key sources combine modifier state without another source releasing a held modifier',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async(key,options)=>calls.push([key,options.modifiers]));
  await driver([key(down('\uE008')),{id:'second',type:'key',actions:[down('\uE008')]}]);
  await driver([key(up('\uE008'),down('A'),up('A'))]);
  expect(calls).toEqual([['Shift',8],['Shift',8],['Shift',8],['A',8],['A',8]]);
  await expect(driver([{id:'keys',type:'none',actions:[]}])).rejects.toThrow('type changed');
});

test('WPT bridge sends trusted input to the renderer, honors cancellation and keeps unsupported frames explicit',async()=>{
  let browser;
  const requests=[],driver=createKeyboardActionDriver((...args)=>browser.context.press(...args));
  const source=`<!doctype html><input id="field"><script>
    globalThis.events=[];
    const field=document.getElementById('field');
    for(const type of ['keydown','keyup','input'])field.addEventListener(type,e=>{
      events.push([e.type,e.key??'',e.isTrusted]);if(e.type==='keydown'&&e.key==='x')e.preventDefault();
    });
    globalThis.test_driver_internal={action_sequence(){throw Error('unsupported context')}};
    ${keyboardDriverScript}
    field.focus();
  </script>`;
  const network=new NetworkService({fetch:async(url,init={})=>{
    if(new URL(url).pathname===keyboardActionPath){
      const body=typeof init.body==='string'?init.body:new TextDecoder().decode(init.body);
      const payload=JSON.parse(body);requests.push(payload);
      try{await driver(payload);return Response.json({});}catch(error){return Response.json({error:String(error)});}
    }
    return new Response(source,{headers:{'content-type':'text/html'}});
  }});
  try {
    browser=await createBrowser({network,spareRenderer:false,rendererTimeout:15000});
    await browser.context.navigate('http://keyboard.test/');
    await browser.context.evaluate(`globalThis.inputDone=false;globalThis.inputError=null;test_driver_internal.action_sequence(${JSON.stringify([key(down('a'),up('a'),down('x'),up('x'))])}).then(()=>inputDone=true,error=>{inputError=String(error);inputDone=true})`);
    const deadline=Date.now()+10000;
    while(!await browser.context.evaluate('inputDone')&&Date.now()<deadline)await Bun.sleep(10);
    expect(await browser.context.evaluate('inputDone')).toBeTrue();
    expect(await browser.context.evaluate('inputError')).toBeNull();
    expect(await browser.context.evaluate('document.getElementById("field").value')).toBe('a');
    expect(JSON.parse(await browser.context.evaluate('JSON.stringify(events)'))).toEqual([
      ['keydown','a',true],['input','',true],['keyup','a',true],['keydown','x',true],['keyup','x',true],
    ]);
    expect(requests).toHaveLength(1);
    expect(await browser.context.evaluate(`(()=>{try{test_driver_internal.action_sequence([],{});return false}catch(e){return e.message==='unsupported context'}})()`)).toBeTrue();
    expect(requests).toHaveLength(1);
  } finally {browser?.close();}
},20000);

test('WPT pointer and wheel actions reject unsupported input before moving, and retain the pointer across calls',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async()=>{},async()=>{},{
    click:async(...args)=>calls.push(['click',...args]),move:async(...args)=>calls.push(['move',...args]),
    scroll:async(...args)=>calls.push(['wheel',...args]),
  });
  const mouse=(...actions)=>({id:'mouse',type:'pointer',actions});
  const move={type:'pointerMove',x:10,y:8};
  const scroll={id:'wheel',type:'wheel',actions:[{type:'scroll',x:15,y:8,deltaX:3,deltaY:27}]};
  for(const invalid of [
    [mouse(move,{type:'pointerDown',button:5})],
    [{...mouse(move),parameters:{pointerType:'unknown'}}],
    [mouse(move),{...mouse(move),id:'second'}],
    [mouse(move,{...move,pressure:1.5})],
    [mouse(move,{...move,origin:'unknown'})],
  ]) await expect(driver(invalid)).rejects.toThrow('action_sequence');
  expect(calls).toHaveLength(0);
  await driver([key(down('\uE008')),mouse(move,{type:'pointerDown',button:2})]);
  await driver([{...mouse({...move,x:5,y:0,origin:'pointer'},{type:'pointerUp',button:2}),id:'next-mouse'}]);
  await driver([key(up('\uE008')),scroll]);
  expect(calls).toEqual([
    ['move',10,8,{modifiers:8}],['click',10,8,{phase:'down',button:2,modifiers:8}],
    ['move',15,8,{modifiers:8}],['click',15,8,{phase:'up',button:2,modifiers:8}],
    ['wheel',3,27,{x:15,y:8},{modifiers:0}],
  ]);
});

test('WPT click and send_keys use trusted events, default actions and element coordinates',async()=>{
  let browser;
  const driver=createKeyboardActionDriver((...args)=>browser.context.press(...args),undefined,{
    move:(...args)=>browser.context.move(...args),click:(...args)=>browser.context.click(...args),
  });
  const source=`<!doctype html><input type="checkbox" id="check"><input id="field" value="hi"><button id="after">Next</button>
    <script>globalThis.test_driver_internal={};${keyboardDriverScript}
    const api=test_driver_internal;
    const box=document.getElementById('check'),field=document.getElementById('field');
    window.events=[];
    for(const type of ['pointerdown','pointerup','click','input'])box.addEventListener(type,e=>events.push([type,e.isTrusted]));
    window.start=async()=>{
      const r=box.getBoundingClientRect();
      await api.click(box,{x:r.left+r.width/2,y:r.top+r.height/2});
      await api.action_sequence([{id:'other',type:'pointer',actions:[{type:'pointerMove',x:0,y:0,origin:field}]}]);
      await api.send_keys(field,'ab\\uE003c');
      const keys=[];
      document.addEventListener('keydown',event=>keys.push([event.key,event.target.tagName]));
      await api.send_keys(document.documentElement,'d');
      field.focus();
      await api.send_keys(document.body,'e');
      await api.send_keys(document.body,'\\uE004');
      const focused=document.activeElement.id;
      const frame=document.createElement('iframe');
      frame.style='position:absolute;top:80px;left:110px;border:6px solid;padding:3px';
      document.body.appendChild(frame);
      const inner=frame.contentDocument.createElement('input');
      inner.type='checkbox';
      frame.contentDocument.body.appendChild(inner);
      const rect=inner.getBoundingClientRect();
      await api.click(inner,{x:rect.left+rect.width/2,y:rect.top+rect.height/2});
      const first=inner.checked;
      await api.action_sequence([{id:'child',type:'pointer',actions:[
        {type:'pointerMove',x:0,y:0,origin:inner},{type:'pointerDown',button:0},{type:'pointerUp',button:0},
      ]}]);
      const subfield=frame.contentDocument.createElement('input');
      frame.contentDocument.body.appendChild(subfield);
      await api.send_keys(subfield,'XY\\uE003');
      const reveal=document.createElement('button'),target=document.createElement('button');
      reveal.textContent='Reveal';
      target.textContent='Target';
      target.hidden=true;
      document.body.append(reveal,target);
      const drag=[];
      reveal.onmousedown=()=>{target.hidden=false;drag.push('down');};
      target.onmouseup=()=>drag.push('up');
      await api.action_sequence([{id:'drag',type:'pointer',actions:[
        {type:'pointerMove',x:0,y:0,origin:reveal},{type:'pointerDown',button:0},
        {type:'pointerMove',x:0,y:0,origin:target},{type:'pointerUp',button:0},
      ]}]);
      window.done=[box.checked,field.value,events,keys,focused,first,inner.checked,subfield.value,drag];
    };
    </script>`;
  const network=new NetworkService({fetch:async(url,init)=>{
    if(new URL(url).pathname!==keyboardActionPath)return new Response(source,{headers:{'content-type':'text/html'}});
    const body=typeof init.body==='string'?init.body:new TextDecoder().decode(init.body);
    await driver(JSON.parse(body));
    return Response.json({});
  }});
  try {
    browser=await createBrowser({network,spareRenderer:false,rendererTimeout:15000});
    await browser.context.navigate('http://mouse.test/');
    await browser.context.evaluate("void start().catch(e=>window.done=String(e))");
    const deadline=Date.now()+8000;
    while(!await browser.context.evaluate('!!window.done') && Date.now()<deadline)await Bun.sleep(15);
    expect(JSON.parse(await browser.context.evaluate('JSON.stringify(window.done??null)'))).toEqual([
      true,'hiac',[['pointerdown',true],['pointerup',true],['click',true],['input',true]],[['d','BODY'],['e','BODY'],['Tab','BODY']],'after',true,false,'X',['down','up'],
    ]);
  }finally{await browser?.close()}
},20000);

test('WebDriver keeps distinct touch and pen IDs, coordinates and transducer properties across ticks',async()=>{
  const calls=[], driver=createKeyboardActionDriver(async()=>{},async()=>{},{
    click:async(...args)=>calls.push(args),move:async()=>{},
  });
  const source=(pointerType,x)=>({type:'pointer',id:pointerType,parameters:{pointerType},actions:[
    {type:'pointerMove',x,y:10},{type:'pointerDown',button:0,pressure:0.4,tiltX:4},
  ]});
  await driver([source('pen',20),source('touch',30)]);
  await driver(['touch','pen'].map(id=>({...source(id),actions:[{type:'pointerUp',button:0}]})));
  expect(calls.map(([x,y,p])=>[x,y,p.pointerType,p.pointerId,p.pressure,p.tiltX,p.phase])).toEqual([
    [20,10,'pen',2,0.4,4,'down'],[30,10,'touch',3,0.4,4,'down'],
    [30,10,'touch',3,undefined,undefined,'up'],[20,10,'pen',2,undefined,undefined,'up'],
  ]);
});

test('an idle action source may change device but a pressed pointer keeps its identity',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async()=>{},async()=>{},{
    click:async(x,y,options)=>calls.push([options.pointerType??'mouse',options.phase]),move:async()=>{},
  });
  const device=(pointerType,action)=>[{id:'input',type:'pointer',parameters:{pointerType},
    actions:[{type:action,button:0}]}];
  await driver(device('mouse','pointerDown'));
  await expect(driver(device('touch','pointerDown'))).rejects.toThrow('pointer type changed');
  await driver(device('mouse','pointerUp'));
  await driver(device('touch','pointerDown'));
  await driver(device('touch','pointerUp'));
  expect(calls).toEqual([['mouse','down'],['mouse','up'],['touch','down'],['touch','up']]);
});
