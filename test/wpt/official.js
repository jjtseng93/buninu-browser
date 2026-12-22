import {officialURL} from "./official-url.js";
import {resolve} from 'node:path';
const option=(key,value)=>process.argv.find(a=>a.startsWith(key+'='))?.slice(key.length+1)??value;
const root=resolve(option('--root','../wpt'));
const manifestPath=option('--manifest','/tmp/buninu-wpt-MANIFEST.json');
const output=option('--output','/tmp/buninu-wpt-official.json');
const perGroup=Number(option('--per-group','20')), timeout=Number(option('--timeout','15000'));
const explicit=option('--cases',null),directory=option('--directory',null);
if(process.argv.includes('--directory'))throw Error('Expected --directory=PATH');
if(directory!==null&&explicit!==null)throw Error('Choose either --directory or --cases');
const longTimeout=Number(option('--long-timeout',directory===null?timeout:Math.max(75000,timeout)));
const jobs=Number(option('--jobs','2'));
if(!Number.isInteger(jobs)||jobs<1||!Number.isFinite(timeout)||timeout<1000||
   !Number.isFinite(longTimeout)||longTimeout<timeout)throw Error('Invalid jobs or timeout');
const manifest=await Bun.file(manifestPath).json();
const groups=['dom/nodes','dom/events','dom/ranges','dom/traversal','dom/collections','css/cssom','css/cssom-view','css/selectors','css/css-values','html/semantics/forms/the-input-element','html/webappapis/timers','hr-time','performance-timeline','user-timing','url','encoding','fetch','xhr','WebIDL','html/webappapis/atob','html/webappapis/microtask-queuing','html/semantics/embedded-content/the-canvas-element','html/semantics/embedded-content/media-elements','webstorage','workers','streams','webmessaging','FileAPI','html/dom','html/semantics/scripting-1'];
const all=[];
function walk(node,path=''){
 if(Array.isArray(node)){for(const [url,meta] of node.slice(1))all.push({file:'/'+(url??path).replace(/^\//,''),source:path,meta});return;}
 for(const [key,value] of Object.entries(node))walk(value,path?path+'/'+key:key);
}
walk(manifest.items.testharness);
const selected=[],excluded=[];
const sourceCache=new Map();
if(directory!==null){
 // Select on the source path, retaining every generated URL, realm and query
 // variant, including tests requiring capabilities the adapter may lack.
 const group=directory.replace(/^\/+|\/+$/g,'');
 if(!group||group.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('Invalid --directory');
 for(const item of all)if(item.source.startsWith(group+'/'))selected.push({...item,group});
 if(!selected.length)throw Error('No testharness cases in directory: '+directory);
 selected.sort((a,b)=>a.file.localeCompare(b.file));
}else if(explicit!==null){
 const items=new Map(all.map(item=>[item.file,item]));
 for(const name of new Set((await Bun.file(explicit).json()).map(v=>'/'+v.replace(/^\//,'')))){
  const item=items.get(name);
  if(!item)throw Error('Not in manifest: '+name);
  selected.push({...item,group:'explicit'});
 }
}else for(const group of groups){
 const rows=[];
 for(const item of all.filter(x=>x.source.startsWith(group+'/'))){
  // These require a browser automation bridge beyond the HTTP server.
  let source=sourceCache.get(item.source);
  if(source===undefined){source=await Bun.file(resolve(root,item.source)).text();sourceCache.set(item.source,source);}
  const reason=/testdriver(?:-vendor)?\.js|test_driver\./.test(source)?'testdriver excluded from default sample':null;
  if(reason){excluded.push({...item,group,reason});continue;}
  rows.push({...item,group});
 }
 rows.sort((a,b)=>a.file.localeCompare(b.file));
 const n=Math.min(perGroup,rows.length);
 for(let i=0;i<n;i++)selected.push(rows[Math.floor(i*rows.length/n)]);
}
if(process.argv.includes('--list-only')){
 console.log(JSON.stringify(selected.map(row=>row.file),null,2));
 process.exit(0);
}
const rev=async(path)=>(await new Response(Bun.spawn(['git','-C',path,'rev-parse','HEAD'],{stdout:'pipe'}).stdout).text()).trim();
const report={revision:await rev(root),browserRevision:await rev('.'),officialManifest:manifestPath,
 scope:'Official wptserve with createBrowser, test-only loopback routing, testharness collector and partial testdriver support',
 started:new Date().toISOString(),deadline:timeout,longDeadline:longTimeout,manifest:selected,excluded,results:[]};
const resumePath=option('--resume',null);
const resume=resumePath?await Bun.file(resumePath).json():null;
if(resume&&(resume.revision!==report.revision||resume.browserRevision!==report.browserRevision||
 resume.deadline!==timeout||(resume.longDeadline??resume.deadline)!==longTimeout))throw Error('Resume revision/timeout mismatch');
await Bun.write(output,JSON.stringify(report));
const children=new Set();
function stopChild(child){try{process.kill(-child.pid,'SIGKILL');}catch{child.kill();}}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{for(const child of children)stopChild(child);process.exit(130);});
let next=0, save=Promise.resolve();
async function worker(){
while(next<selected.length){
 const index=next++,item=selected[index];

 const url=officialURL(item);
 const resultPath=output+'.case-'+index+'.json';
 const previous=resume?.results.find(row=>row.file===item.file&&row.url===url);
 let result;
 if(previous){result={...previous,reused:true};}else{
 const budget=item.meta?.timeout==='long'?longTimeout:timeout;
 const child=Bun.spawn([process.execPath,resolve('test/wpt/official-case.js'),url,resultPath,String(budget),root],{stdout:'ignore',stderr:'ignore',detached:true});
 children.add(child);
 let timedOut=false;
 const timer=setTimeout(()=>{timedOut=true;stopChild(child);},budget+12000);
 const code=await child.exited;clearTimeout(timer);children.delete(child);
 result=code===0&&!timedOut?await Bun.file(resultPath).json():{results:[],done:false,classification:'incomplete',runnerError:timedOut?'Runner watchdog':'Worker exited '+code};
 }
 if(item.meta?.pac)result={...result,classification:'unsupported-infrastructure'};
 report.results.push({...item,...result,url});
 const classification={};for(const row of report.results)classification[row.classification]=(classification[row.classification]??0)+1;
 const eligible=report.results.filter(r=>r.classification!=='unsupported-infrastructure');
 report.summary={files:report.results.length,classification,eligibleFiles:eligible.length,fullyPassingFiles:classification.pass??0,fullyPassingFilePercent:100*(classification.pass??0)/eligible.length};
 report.updated=new Date().toISOString();
 const snapshot=JSON.stringify(report);
 save=save.then(()=>Bun.write(output,snapshot));await save;
 console.log(`${report.results.length}/${selected.length} ${result.classification} ${item.file} ${result.ms??'?'}ms`);
}
}
await Promise.all(Array.from({length:jobs},()=>worker()));
console.log(JSON.stringify(report.summary));
