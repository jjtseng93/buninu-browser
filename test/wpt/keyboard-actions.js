// Test-runner transport only: never imported by the shipping browser.
// Keyboard actions enter the same trusted input path as CDP/terminal frontends.
export const keyboardActionPath = '/__buninu_wpt__/key-actions';
const specials = new Map([
  ['\uE003',['Backspace','Backspace']], ['\uE004',['Tab','Tab']],
  ['\uE007',['Enter','NumpadEnter']], ['\uE008',['Shift','ShiftLeft',8]],
  ['\uE009',['Control','ControlLeft',2]], ['\uE00A',['Alt','AltLeft',1]],
  ['\uE00C',['Escape','Escape']], ['\uE00D',[' ','Space']],
  ['\uE00E',['PageUp','PageUp']], ['\uE00F',['PageDown','PageDown']],
  ['\uE010',['End','End']], ['\uE011',['Home','Home']],
  ['\uE012',['ArrowLeft','ArrowLeft']], ['\uE013',['ArrowUp','ArrowUp']],
  ['\uE014',['ArrowRight','ArrowRight']], ['\uE015',['ArrowDown','ArrowDown']],
  ['\uE016',['Insert','Insert']], ['\uE017',['Delete','Delete']],
  ['\uE03D',['Meta','MetaLeft',4]],
]);
const asciiCodes = new Map([
  [' ','Space'], ['`','Backquote'], ['~','Backquote'], ['-','Minus'], ['_','Minus'],
  ['=','Equal'], ['+','Equal'], ['[','BracketLeft'], ['{','BracketLeft'],
  [']','BracketRight'], ['}','BracketRight'], ['\\','Backslash'], ['|','Backslash'],
  [';','Semicolon'], [':','Semicolon'], ["'",'Quote'], ['"','Quote'],
  [',','Comma'], ['<','Comma'], ['.','Period'], ['>','Period'], ['/','Slash'], ['?','Slash'],
  ...[...')!@#$%^&*('].map((key,index)=>[key,'Digit'+index]),
]);
function keyDescriptor(value) {
  if (typeof value !== 'string' || [...value].length !== 1)
    throw new Error('action_sequence: only single-codepoint keys are supported');
  if (specials.has(value)) return specials.get(value);
  const point=value.codePointAt(0);
  if (point < 32 || point === 127 || point >= 0xE000 && point <= 0xF8FF)
    throw new Error('action_sequence: unsupported WebDriver key '+point.toString(16));
  return [value, /^[a-z]$/i.test(value) ? 'Key'+value.toUpperCase()
    : /^[0-9]$/.test(value) ? 'Digit'+value : asciiCodes.get(value) ?? '', 0];
}

export function createKeyboardActionDriver(press, sleep=ms=>Bun.sleep(ms)) {
  const sources=new Map();
  let tail=Promise.resolve();
  function validate(actions) {
    if (!Array.isArray(actions)) throw new Error('action_sequence: expected an array');
    const ids=new Set();
    return actions.map(source=>{
      if (!source || !['key','none'].includes(source.type) || typeof source.id !== 'string'
        || ids.has(source.id) || !Array.isArray(source.actions))
        throw new Error('action_sequence: only uniquely named key/none sources are supported');
      ids.add(source.id);
      if (sources.has(source.id) && sources.get(source.id).type !== source.type)
        throw new Error('action_sequence: input source type changed');
      return {id:source.id,type:source.type,actions:source.actions.map(action=>{
        if (action?.type === 'pause') {
          const duration=action.duration ?? 0;
          if (!Number.isSafeInteger(duration) || duration < 0)
            throw new Error('action_sequence: invalid pause duration');
          return {type:'pause',duration};
        }
        if (source.type !== 'key' || !['keyDown','keyUp'].includes(action?.type))
          throw new Error('action_sequence: unsupported action');
        return {type:action.type,key:keyDescriptor(action.value)};
      })};
    });
  }
  async function execute(actions) {
    // Validate the entire payload before sending any input or mutating state.
    const plan=validate(actions);
    for (const source of plan) if (!sources.has(source.id))
      sources.set(source.id,{type:source.type,pressed:new Map()});
    const modifiers=()=>{
      let mask=0;
      for (const source of sources.values()) for (const bit of source.pressed.values()) mask|=bit;
      return mask;
    };
    const ticks=Math.max(0,...plan.map(source=>source.actions.length));
    for(let index=0;index<ticks;index++) {
      let duration=0;
      const began=performance.now();
      for(const source of plan) {
        const action=source.actions[index];
        if (!action) continue;
        if (action.type === 'pause') {duration=Math.max(duration,action.duration);continue;}
        const pressed=sources.get(source.id).pressed;
        const [key,code,bit=0]=action.key, down=action.type==='keyDown',repeat=pressed.has(key);
        if (!down && !repeat) continue;
        if (down) pressed.set(key,bit); else pressed.delete(key);
        await press(key,{eventType:down?'keydown':'keyup',code,modifiers:modifiers(),repeat:down&&repeat});
      }
      const remaining=duration-(performance.now()-began);
      if (remaining>0) await sleep(remaining);
    }
  }
  return actions=>{
    const operation=tail.then(()=>execute(actions));
    tail=operation.catch(()=>{});
    return operation;
  };
}

export const keyboardDriverScript = `;(()=>{
  const internal=globalThis.test_driver_internal;
  if(!internal)return;
  const unsupported=internal.action_sequence;
  internal.action_sequence=function(actions,context=null){
    if(globalThis!==globalThis.top || (context!==null && context!==globalThis))
      return unsupported.apply(this,arguments);
    return fetch(${JSON.stringify(keyboardActionPath)},{method:'POST',body:JSON.stringify(actions)})
      .then(response=>response.json()).then(result=>{if(result.error)throw new Error(result.error);});
  };
})();`;
