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

test('WPT key actions reject unsupported sequences before any partial input or state change',async()=>{
  const calls=[],driver=createKeyboardActionDriver(async(...args)=>calls.push(args));
  for(const actions of [null,[key(down('a')),{id:'mouse',type:'pointer',actions:[]}],
    [key(down('a'),down('ab'))],[key(down('a'),{type:'pause',duration:-1})],
    [key(down('a'),down('\uE050'))],[key(down('a')),key(up('a'))]])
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
