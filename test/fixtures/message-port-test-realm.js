import {parseHTMLDocument} from '../../lib/happy-dom/parser.js';
import {BindingRealm,eventConstructors,eventTargetConstructor} from '../../lib/renderer/bindings.js';
import {createPorts} from '../../lib/renderer/messaging.js';

const {window}=parseHTMLDocument('<!doctype html>');
export function createTestPorts(queueTask=queueMicrotask){
  let targets;
  const realm=new BindingRealm(window,{pageGlobal:()=>globalThis,targetOf:real=>targets.targetOf(real),call:Reflect.apply});
  realm.inputValueIntrinsics={TypeError,DOMException,ArrayPrototype:Array.prototype};
  targets=eventTargetConstructor(realm);eventConstructors(realm);
  return createPorts({eventTargets:targets,DOMException,queueTask,makeEvent:(data,ports)=>realm.messageEvent('message',{data,ports})});
}
