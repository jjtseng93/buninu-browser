// Runs in the browser dialog's own document. Use the same typed input
// implementation as the page for ISO week conversion and step validation.
function setupPicker(options) {
  const {kind,value,min,max,step,base}=options;
  const byId=id=>document.getElementById(id);
  const answer=byId('answer'),panel=byId('message'),ok=byId('ok');
  const color=kind==='color',clock=kind==='time'||kind==='datetime-local';
  const probe=document.createElement('input');
  probe.type=kind;
  probe.min=min;probe.max=max;probe.step=step;probe.defaultValue=base;
  const pad=n=>String(n).padStart(2,'0');
  const now=new Date();
  const today=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
  const time=pad(now.getHours())+':'+pad(now.getMinutes());
  function row(parent=panel){
    const el=document.createElement('div');
    el.className='row';parent.appendChild(el);return el;
  }
  function button(parent,text,action){
    const b=document.createElement('button');
    b.textContent=text;b.onclick=action;parent.appendChild(b);return b;
  }
  function valid(text){
    if(color)return /^#[0-9a-f]{6}$/i.test(text);
    probe.value=text;
    return !text||!!probe.value&&probe.validity.valid;
  }
  function update(text){
    if(answer.value!==text)answer.value=text;
    ok.disabled=!valid(text);
    answer.setAttribute('aria-invalid',String(ok.disabled));
    for(const b of panel.querySelectorAll('[data-value]')){
      b.className=b.dataset.value===text.split('T')[0]?'selected':'';
    }
  }
  function finish(accept){
    if(accept&&!valid(answer.value))return;
    window.__dialogAnswer={accept,promptText:answer.value};
  }
  window.__dialogAnswer=null;
  byId('cancel').onclick=()=>finish(false);
  ok.onclick=()=>finish(true);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();finish(false)}
    if(e.key==='Enter'){
      e.preventDefault();
      if(document.activeElement.tagName==='BUTTON')document.activeElement.click();
      else finish(true);
    }
  });
  answer.value=value;
  if(color){
    const preview=row();preview.id='preview';
    const sliders=[];
    function show(hex){
      update(hex);
      if(ok.disabled)return;
      preview.style.backgroundColor=hex;
      sliders.forEach((s,i)=>s.value=parseInt(hex.slice(1+i*2,3+i*2),16));
    }
    for(const palette of ['ef4444 f97316 f59e0b 16a34a 0284c7 7c3aed db2777',
                          'ffffff d1d5db 64748b 000000 164e63 1e40af 581c87']){
      const line=row();
      for(const hex of palette.split(' ')){
        const b=button(line,'',()=>show('#'+hex));
        b.style.backgroundColor='#'+hex;b.setAttribute('aria-label','#'+hex);
      }
    }
    for(const channel of 'RGB'){
      const line=row();line.textContent=channel;
      const s=document.createElement('input');s.type='range';s.max='255';
      s.setAttribute('aria-label',channel);
      s.oninput=()=>show('#'+sliders.map(e=>Number(e.value).toString(16).padStart(2,'0')).join(''));
      sliders.push(s);line.appendChild(s);
    }
    answer.oninput=()=>show(answer.value);
    show(value);
  }else{
    const converter=document.createElement('input');
    converter.type=kind==='datetime-local'?'date':kind;
    function dateValue(date){
      converter.valueAsDate=date;
      return converter.value;
    }
    const utcDay=text=>new Date(text+'T00:00:00Z');
    const current=kind==='time'?time:dateValue(utcDay(today))+(kind==='datetime-local'?'T'+time:'');
    function datePart(){return (answer.value||current).split('T')[0]}
    function timePart(){return (kind==='time'?answer.value:answer.value.split('T')[1])||time}
    let render=()=>{};
    if(kind!=='time'){
      const nav=row(),calendar=document.createElement('div');
      panel.appendChild(calendar);
      const month=kind==='month';
      let cursor;
      function shift(count){
        const next=new Date(cursor);
        next.setUTCMonth(next.getUTCMonth()+count);
        if(next.getUTCFullYear()>=1){cursor=next;draw()}
      }
      button(nav,'‹',()=>shift(month?-12:-1));
      const title=document.createElement('strong');nav.appendChild(title);
      button(nav,'›',()=>shift(month?12:1));
      function draw(){
        calendar.replaceChildren();
        const y=cursor.getUTCFullYear(),m=cursor.getUTCMonth();
        title.textContent=month?String(y):y+' / '+pad(m+1);
        const start=month?0:(cursor.getUTCDay()+6)%7;
        if(!month){
          const line=row(calendar);
          for(const label of ['Mo','Tu','We','Th','Fr','Sa','Su']){
            const span=document.createElement('span');span.textContent=label;line.appendChild(span);
          }
        }
        let line;
        for(let i=0;i<(month?12:42);i++){
          if(i%(month?3:7)===0)line=row(calendar);
          const day=new Date(cursor);
          if(month)day.setUTCMonth(i);
          else day.setUTCDate(1+i-start);
          if(!month&&day.getUTCMonth()!==m){line.appendChild(document.createElement('span'));continue}
          const iso=dateValue(day);
          const b=button(line,String(month?i+1:day.getUTCDate()),()=>{
            update(iso+(clock?'T'+timePart():''));
            answer.focus();
          });
          b.dataset.value=iso;b.setAttribute('aria-label',iso);
          b.disabled=!iso||!clock&&!valid(iso);
        }
        update(answer.value);
      }
      render=()=>{
        converter.value=datePart();
        cursor=converter.valueAsDate||utcDay(today);
        cursor.setUTCDate(1);draw();
      };
      render();
    }
    if(clock){
      const line=row();
      for(const [label,delta] of [['−1 h',-60],['−1 m',-1],['+1 m',1],['+1 h',60]]){
        button(line,label,()=>{
          const [h,m]=timePart().split(':');
          const t=(Number(h)*60+Number(m)+delta+1440)%1440;
          update((kind==='time'?'':datePart()+'T')+pad(Math.floor(t/60))+':'+pad(t%60)+timePart().slice(5));
          answer.focus();
        });
      }
    }
    const actions=row();
    button(actions,'Clear',()=>{update('');answer.focus()});
    button(actions,clock?'Now':'Today',()=>{update(current);render();answer.focus()});
    answer.oninput=()=>update(answer.value);
    update(value);
  }
  answer.focus();answer.select();
}

export function inputPickerContent(request){
  const label=({color:'Color',date:'Date',time:'Time',week:'Week',month:'Month','datetime-local':'Date and time'})[request.kind];
  if(typeof label!=='string')throw new Error('Unsupported picker');
  const {kind,value,base,min,max,step}=request;
  const data=JSON.stringify({kind,value,base,min,max,step}).replaceAll('<','\\u003c');
  return `<style>
#message{white-space:normal;margin-bottom:12px}
#answer{margin:0 0 12px}#answer[aria-invalid=true]{border:2px solid #c22}
.row{display:flex;align-items:center;gap:4px;margin:4px 0;text-align:center;font:14px sans-serif}
.row>*{flex:1 1 0;min-width:0;box-sizing:border-box}
.row strong{flex:3}.row button{height:32px;border:1px solid #d4d8df;background:#f4f6fa;padding:0}
.row input{margin:0;padding:0;height:24px}
.row button.selected{background:#1769d2;color:white}
button:disabled{opacity:.42}#preview{height:42px;border:1px solid #ccc;border-radius:6px}
</style><h2 id="heading">${label}</h2>
<input id="answer" aria-label="${label}" autocomplete="off">
<div id="message"></div><div id="buttons"><button id="cancel">Cancel</button><button id="ok">OK</button></div>
</section><script>(${setupPicker.toString()})(${data})</script>`;
}
