import {actuallyDisabled} from '../happy-dom/form-disabled.js';
import {rangeBounds,parseNumberAttribute} from '../happy-dom/input-value-types.js';
import {stepInputValue} from '../happy-dom/input-value-api.js';
import {thumbSize} from '../paint/input.js';

export function inputActions({bounds,style,dirty,dispatch}){
  let drag=null;
  function changed(input,previous,commit=true){
    if(input.value===previous)return;
    dirty(input);
    dispatch(input,'input');
    if(commit)dispatch(input,'change');
  }
  function assign(input,value,commit=true){
    const previous=input.value;
    input.value=value;
    changed(input,previous,commit);
  }
  function move(x){
    if(!drag)return;
    const {input}=drag;
    const box=bounds(input);
    if(!box||!input.isConnected||actuallyDisabled(input)||input.type!=='range'){drag=null;return}
    const size=thumbSize(box.width,box.height);
    if(box.width<=size)return;
    let t=Math.max(0,Math.min(1,(x-box.left-size/2)/(box.width-size)));
    if(style(input)?.direction==='rtl')t=1-t;
    const {min,max}=rangeBounds(input);
    assign(input,String((1-t)*min+t*max),false);
  }
  function start(input,x){
    if(input.tagName!=='INPUT'||input.type!=='range'||actuallyDisabled(input))return;
    drag={input,initial:input.value};
    move(x);
  }
  function end(x){
    if(!drag)return;
    move(x);
    const last=drag;
    drag=null;
    if(last&&last.input.value!==last.initial)dispatch(last.input,'change');
  }
  function step(input,direction,page=false){
    const previous=input.value;
    if(input.step?.toLowerCase()==='any'){
      const {min,max}=rangeBounds(input);
      const delta=input.type==='range'?(max-min)/(page?10:100):1;
      input.value=String((Number(previous)||0)+direction*delta);
    }else{
      let count=1;
      if(page){
        const {min,max}=rangeBounds(input);
        const amount=parseNumberAttribute(input.step);
        count=Math.max(1,Math.round((max-min)/10/(amount>0?amount:1)));
      }
      stepInputValue(input,direction*count);
    }
    changed(input,previous);
  }
  function key(input,event){
    if(input?.tagName!=='INPUT'||actuallyDisabled(input)||event.ctrlKey||event.metaKey||event.altKey)return false;
    const {key}=event,type=input.type;
    if(type==='range'){
      if(key==='Home'||key==='End'){
        const {min,max}=rangeBounds(input);
        assign(input,String(key==='Home'?min:max));
      }else if(key==='ArrowRight'||key==='ArrowLeft'){
        step(input,(key==='ArrowRight')!==(style(input)?.direction==='rtl')?1:-1);
      }else if(['ArrowUp','ArrowDown','PageUp','PageDown'].includes(key)){
        step(input,key.endsWith('Up')?1:-1,key.startsWith('Page'));
      }else return false;
      return true;
    }
    if(type==='number'&&!input.readOnly&&(key==='ArrowUp'||key==='ArrowDown')){
      step(input,key==='ArrowUp'?1:-1);return true;
    }
    if(type==='search'&&!input.readOnly&&key==='Escape'&&input.value){
      assign(input,'');dispatch(input,'search');return true;
    }
    return false;
  }
  function click(input,x,y){
    if(input.tagName!=='INPUT'||actuallyDisabled(input)||input.readOnly||style(input)?.appearance==='none')return;
    const box=bounds(input);
    if(!box||x<box.left+box.width-17)return;
    if(input.type==='number')step(input,y<box.top+box.height/2?1:-1);
    if(input.type==='search'&&input.value){assign(input,'');dispatch(input,'search')}
  }
  return {start,move,end,key,click,assign,clear(){drag=null}};
}
