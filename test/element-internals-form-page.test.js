import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source) {
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://face.test/',source:'<p>forms</p>'});
    return await host.call('evaluate',source);
  } finally {await host.close();}
}

test('FACE submission uses branded FormData snapshots and File identity through the existing form API',async()=>{
  expect(await run(String.raw`(()=>{
    class Control extends HTMLElement {static formAssociated=true;constructor(){super();this.i=this.attachInternals()}}
    customElements.define('form-control',Control);
    document.body.innerHTML='<form id=f><label for=c>Label</label><form-control name=item id=c></form-control></form>';
    const form=document.getElementById('f'),control=document.getElementById('c'),i=control.i;
    i.setFormValue('first');const first=[...new FormData(form)];
    const file=new File(['file'],'file.txt'),data=new FormData();data.append('a','old');data.append('b',file);
    data[Symbol.iterator]=()=>{throw Error('author iterator is not the entry list')};
    i.setFormValue(data);data.set('a','new');const copy=new FormData(form);
    i.setFormValue(undefined);const absent=new FormData(form).has('item');
    const labels=i.labels,expectedLabel=form.querySelector('label');expectedLabel.remove();
    return {first,a:copy.get('a'),file:copy.get('b')===file,absent,
      owner:i.form===form,listed:form.elements[0]===control,stableLabels:labels===i.labels,labels:labels.length,
      labelControl:expectedLabel.control===null};
  })()`)).toEqual({first:[['item','first']],a:'old',file:true,absent:false,owner:true,listed:true,stableLabels:true,labels:0,labelControl:true});
},30000);

test('FACE validity is live, respects disabledness and updates control/form selectors without events from matching',async()=>{
  expect(await run(String.raw`(()=>{
    class Control extends HTMLElement {static formAssociated=true;constructor(){super();this.i=this.attachInternals()}}
    customElements.define('valid-control',Control);
    document.body.innerHTML='<form id=f><valid-control id=c tabindex=0></valid-control></form>';
    const c=document.getElementById('c'),f=document.getElementById('f'),i=c.i,v=i.validity,events=[];
    c.addEventListener('invalid',event=>{events.push([event.isTrusted,event.bubbles,event.cancelable]);event.preventDefault()});
    i.setValidity({valueMissing:true},'missing\r\nvalue',c);
    const invalid=[!v.valid,v.valueMissing,i.validationMessage,c.matches(':invalid'),f.matches(':invalid'),events.length];
    const checked=i.checkValidity(),reported=i.reportValidity(),formChecked=f.checkValidity();
    c.setAttribute('disabled','');const barred=[i.willValidate,i.checkValidity(),c.matches(':invalid'),c.matches(':disabled')];
    c.removeAttribute('disabled');i.setValidity({});
    return {invalid,checked,reported,formChecked,events,barred,stable:v===i.validity,valid:[v.valid,c.matches(':valid'),f.matches(':valid')]};
  })()`)).toEqual({invalid:[true,true,'missing\nvalue',true,true,0],checked:false,reported:false,formChecked:false,
    events:[[true,false,true],[true,false,true],[true,false,true]],barred:[false,true,false,true],stable:true,valid:[true,true,true]});
},30000);

test('FACE converts arguments before state checks and keeps failed validity updates atomic',async()=>{
  expect(await run(String.raw`(()=>{
    class Plain extends HTMLElement{}
    class Control extends HTMLElement {static formAssociated=true;constructor(){super();this.i=this.attachInternals()}}
    customElements.define('plain-control',Plain);customElements.define('error-control',Control);
    const plain=new Plain().attachInternals(),c=new Control(),i=c.i,error=fn=>{try{fn();return 'none'}catch(e){return e.name}};
    const unsupported=[()=>plain.setFormValue(''),()=>plain.form,()=>plain.setValidity({}),()=>plain.willValidate,
      ()=>plain.validity,()=>plain.validationMessage,()=>plain.checkValidity(),()=>plain.reportValidity(),()=>plain.labels].map(error);
    const sentinel=new Error('author');let identity=false;
    try{plain.setFormValue({toString(){throw sentinel}})}catch(e){identity=e===sentinel}
    i.setValidity({customError:true},'original');
    const failures=[()=>i.setValidity({valueMissing:true}),()=>i.setValidity({},'',document.body),
      ()=>i.setValidity({},'',null),()=>i.setValidity(),()=>i.setFormValue()].map(error);
    const retained=[i.validity.customError,i.validationMessage];
    const order=[],flags={};
    for(const k of ['badInput','customError','patternMismatch','rangeOverflow','rangeUnderflow','stepMismatch','tooLong','tooShort','typeMismatch','valueMissing'])
      Object.defineProperty(flags,k,{get(){order.push(k);return false}});
    i.setValidity(flags,{toString(){order.push('message');return ''}});
    return {unsupported,identity,failures,retained,order,valid:i.validity.valid};
  })()`)).toEqual({unsupported:Array(9).fill('NotSupportedError'),identity:true,
    failures:['TypeError','NotFoundError','TypeError','TypeError','TypeError'],retained:[true,'original'],
    order:['badInput','customError','patternMismatch','rangeOverflow','rangeUnderflow','stepMismatch','tooLong','tooShort','typeMismatch','valueMissing','message'],valid:true});
},30000);
