import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('Connections catches first synchronous Loader request and follows same-handler target/enabled changes',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();
  await host.call('loadDocument',{url:'data:text/x-qml,connections-timing',contentType:'text/x-qml',source:`import QtQuick
Rectangle {
 id:root;width:300;height:200;property int received:0;property bool enabledLink:true;property int phase:0
 Component {id:dialog;Item {signal requested();function open(){requested()}}}
 Loader {id:loader;active:false;sourceComponent:dialog}
 Connections {target:loader.item;enabled:root.enabledLink;function onRequested(){root.received++}}
 Text {id:status;text:root.received}
 onClicked:{
  if(phase===0){loader.active=true;loader.item.open()}
  else if(phase===1){root.enabledLink=false;loader.item.open()}
  else if(phase===2){root.enabledLink=true;loader.item.open()}
  else if(phase===3){loader.active=false;loader.active=true;loader.item.open()}
  else loader.item.open()
  phase++
 }
}`});
  await host.call('whenLoaded');
  for(const count of [1,1,2,3,4]){
   await host.call('evaluate',"document.getElementById('root').click()");
   expect(await host.call('evaluate',"Number(document.getElementById('status').textContent)")).toBe(count);
  }
 }finally{host.close()}
},30000);

test('synchronous Loader reaches indirect item bindings before open returns',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();
  await host.call('loadDocument',{url:'data:text/x-qml,loader-chain',contentType:'text/x-qml',source:`import QtQuick
Rectangle {
 id:root;width:300;height:200;property int received:0
 readonly property var quickLook:loader.item
 property var preview:root.quickLook
 Component {id:dialog;Item {signal requested();function open(){requested()}}}
 Loader {id:loader;active:false;sourceComponent:dialog}
 Connections {target:loader.item;function onRequested(){root.received++}}
 Text {id:status;text:root.received}
 onClicked:{loader.active=true;root.preview.open()}
}`});
  await host.call('whenLoaded');
  await host.call('evaluate',"document.getElementById('root').click()");
  expect(await host.call('evaluate',"Number(document.getElementById('status').textContent)")).toBe(1);
 }finally{host.close()}
},30000);

test('initial property handlers can call child ListView methods in a lazy component',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();
  await host.call('loadDocument',{url:'data:text/x-qml,loader-child-methods',contentType:'text/x-qml',source:`import QtQuick
Rectangle {
 id:root;width:300;height:200;property int result:-9
 Component {id:preview;Item {
  property bool wrap:true
  onWrapChanged:root.result=list.indexAt(0,1)
  ListView {id:list;width:100;height:100;model:2;delegate:Rectangle {height:20;width:100}}
 }}
 Loader {id:loader;active:false;sourceComponent:preview}
 Text {id:status;text:root.result}
 onClicked:loader.active=true
}`});
  await host.call('whenLoaded');
  await host.call('evaluate',"document.getElementById('root').click()");
  expect(await host.call('evaluate',"Number(document.getElementById('status').textContent)")).toBe(0);
 }finally{host.close()}
},30000);

test('property Changed.connect synchronizes menu state before same-handler validation',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();
  await host.call('loadDocument',{url:'data:text/x-qml,menu-validation',contentType:'text/x-qml',source:`import QtQuick
Rectangle {
 id:root;width:300;height:200;property int result:-1;property int changes:0
 property bool preparing:false
 readonly property bool live:root.preparing || menu.opened
 Item {id:menu;property bool preparing:false;property bool opened:false;property int count:root.live ? 1 : 0}
 Component.onCompleted:menu.preparingChanged.connect(function(){root.preparing=menu.preparing;root.changes++})
 Text {id:status;text:root.result+":"+root.changes+":"+menu.count}
 onClicked:{menu.preparing=true;root.result=menu.count;menu.preparing=false}
}`});
  await host.call('whenLoaded');
  for(const changes of [2,4,6]){
   await host.call('evaluate',"document.getElementById('root').click()");
   expect(await host.call('evaluate',"document.getElementById('status').textContent")).toBe('1:'+changes+':0');
  }
 }finally{host.close()}
},30000);

test('repeated QML properties expose independent lazy notify signals with synchronous bindings',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();
  await host.call('loadDocument',{url:'data:text/x-qml,notify-receivers',contentType:'text/x-qml',source:`import QtQuick
Item {
 id:root
 Item { id:first; property int level:1; property int twice:level*2 }
 Item { id:second; property int level:1; property int twice:level*2 }
 Component.onCompleted:{
   const seen=[]
   const widths=[]
   first.widthChanged.connect(function(){widths.push(first.width)})
   second.widthChanged.connect(function(){widths.push(-second.width)})
   first.width=11
   second.width=12
   globalThis.widthChanges=widths
   const left=first.twiceChanged
   const right=second.twiceChanged
   const onLeft=function(){seen.push(first.twice)}
   const onRight=function(){seen.push(-second.twice)}
   left.connect(onLeft)
   right.connect(onRight)
   first.level=3
   second.level=4
   left.disconnect(onLeft)
   first.level=5
   second.level=6
   globalThis.notificationTest=[
     left===first.twiceChanged, left!==right, left!==first.levelChanged,
     Object.hasOwn(first,'twiceChanged'), Object.keys(first).includes('twiceChanged'),
     Object.getOwnPropertyDescriptor(first,'twiceChanged').get===Object.getOwnPropertyDescriptor(second,'twiceChanged').get,
     seen.join(',')
   ]
 }
}`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','JSON.stringify(globalThis.widthChanges)')).toBe('[11,-12]');
  expect(await host.call('evaluate','JSON.stringify(globalThis.notificationTest)')).toBe('[true,true,true,true,false,true,"6,-8,-12"]');
 }finally{host.close()}
},30000);

test('a literal property can become a live Qt.binding and then be detached',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.start();
  await host.call('loadDocument',{url:'data:text/x-qml,literal-binding',contentType:'text/x-qml',source:`import QtQuick
Item {
 id:root
 property int level:3
 property int value:7
 readonly property int fixed:42
 Component.onCompleted:{
   const seen=[value]
   root.valueChanged.connect(function(){seen.push(root.value)})
   root.value=Qt.binding(function(){return root.level*2})
   root.level=4
   root.value=8
   root.level=9
   seen.push(root.value)
   try { root.fixed=0 } catch (e) { seen.push(root.fixed) }
   globalThis.literalTest=seen.join(',')
 }
}`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','globalThis.literalTest')).toBe('7,6,8,8,42');
 }finally{host.close()}
},30000);
