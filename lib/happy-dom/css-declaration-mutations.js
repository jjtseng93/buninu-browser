import {trimCSSWhitespace} from '../style/css-value-tokens.js';
import CSSStyleDeclaration from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSStyleDeclaration.ts';
import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import Element from '../../vendor/happy-dom/packages/happy-dom/src/nodes/element/Element.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// Keep mutation semantics at the shared declaration layer: page bindings,
// native DOM setters and rule declarations all use the same property manager.
const originalSet = CSSStyleDeclaration.prototype.setProperty;
const originalRemove = CSSStyleDeclaration.prototype.removeProperty;
const originalManager = CSSStyleDeclaration.prototype[S.getPropertyManager];
const cssText = Object.getOwnPropertyDescriptor(CSSStyleDeclaration.prototype, 'cssText');
// Reflecting a CSSOM change must retain pending substitution records. A direct
// style attribute assignment instead reparses the text, even if identical.
// Consume the marker before invoking hooks so reentrant page mutations are
// treated as external changes, not mistaken for this reflection.
const reflectingStyle=new WeakSet();
const publishedManagers=new WeakSet();
const publicationRevisions=new WeakMap();
export function isCSSOMPublishedManager(manager) {return publishedManagers.has(manager);}
// The vendor's declaration proxy binds setters to its raw target. Both views
// share the cache object, which also survives replacement of its manager.
export function cssDeclarationRevision(declaration) {return publicationRevisions.get(declaration?.[S.cache])??0;}
function markPublished(declaration,manager) {
  publishedManagers.add(manager);
  publicationRevisions.set(declaration[S.cache],cssDeclarationRevision(declaration)+1);
}
// Partially overwritten shorthands have empty public longhands. Their pending
// sources can change without changing cssText, so serialization is not a full
// mutation identity. Keep this transient comparison local to one CSSOM call.
function pendingIdentity(manager) {
  let values;
  const properties=manager.properties;
  for(const name of Object.keys(properties)) {
    const p=properties[name];
    if(p.pendingBorder||p.overflowSource)
      (values??=[]).push([name,p.pendingBorder,p.borderSource,p.overflowSource,Boolean(p.important)]);
  }
  return values?JSON.stringify(values):'';
}
function reflectStyle(element,value) {
  reflectingStyle.add(element);
  try {element.setAttributeNS(null,'style',value);}finally {reflectingStyle.delete(element);}
}
const setAttribute=Element.prototype[S.onSetAttribute];
Element.prototype[S.onSetAttribute]=function(attribute,replaced) {
  if(attribute[S.namespaceURI]===null&&attribute[S.localName]==='style') {
    const own=reflectingStyle.delete(this),style=this[S.style];
    if(!own&&style) {style[S.cache].propertyManager=null;style[S.cache].attributeValue=null;}
  }
  return setAttribute.call(this,attribute,replaced);
};
// Inline declarations reflect only the null-namespace style attribute. A
// namespaced attribute with the same qualified name is an unrelated Attr.
CSSStyleDeclaration.prototype[S.getPropertyManager] = function() {
  const element = this[S.element];
  if (!element || this[S.computed]) return originalManager.call(this);
  const cache = this[S.cache], value = element.getAttributeNS(null, 'style') ?? '';
  if (!cache.propertyManager || cache.attributeValue !== value) {
    cache.propertyManager = new CSSPropertyManager({cssText:value});
    cache.attributeValue = value;
  }
  return cache.propertyManager;
};
// Delegate trees and UI libraries assign identical inline declarations to
// many elements. Keep a small document-local pool of unpublished templates.
// No manager, mutable property record or publication state escapes the pool.
export const serializedManagers=new WeakMap();
const inlineTemplates=new WeakMap();
function inlineDeclaration(document,cssText) {
  if(!document || cssText.length<64 || cssText.length>1024) {
    const manager=new CSSPropertyManager({cssText});
    return {manager,serialized:manager.toString()};
  }
  let pool=inlineTemplates.get(document);
  if(!pool)inlineTemplates.set(document,pool=new Map());
  let template=pool.get(cssText);
  if(!template) {
    const parsed=new CSSPropertyManager({cssText});
    template={parsed,serialized:parsed.toString()};
    if(pool.size>=128)pool.delete(pool.keys().next().value);
    pool.set(cssText,template);
  }
  // Property records contain scalar values, including shorthand provenance.
  // Copy each record since an adapter can edit it directly after publishing.
  const {parsed,serialized}=template, manager=new CSSPropertyManager();
  manager.definedPropertyNames={...parsed.definedPropertyNames};
  const properties=parsed.properties;
  for(const name of Object.keys(properties))manager.properties[name]={...properties[name]};
  // The cached serialization stores detached scalar snapshots. Each new
  // manager still validates its own records before accepting the cache.
  const cached=serializedManagers.get(parsed);
  if(cached)serializedManagers.set(manager,cached);
  return {manager,serialized};
}
Object.defineProperty(CSSStyleDeclaration.prototype, 'cssText', {...cssText, set(value) {
  const element = this[S.element];
  if (this[S.computed]) return cssText.set.call(this, value);
  if (!element) {
    cssText.set.call(this,value);
    const manager=this[S.cache].propertyManager;
    if(manager)markPublished(this,manager);
    return;
  }
  const source=String(value);
  const {manager,serialized}=inlineDeclaration(element[S.ownerDocument],source);
  this[S.cache].propertyManager = manager;
  this[S.cache].attributeValue = serialized;
  markPublished(this,manager);
  reflectStyle(element, serialized);
}});
function publish(declaration, manager, before, pendingBefore) {
  const after = manager.toString();
  if (after === before && pendingIdentity(manager)===pendingBefore) return;
  markPublished(declaration,manager);
  const element = declaration[S.element];
  if (element) {
    declaration[S.cache].attributeValue = after;
    // An empty declaration is still an existing style attribute. Use one
    // ordinary attribute mutation so observers/reactions see the original value.
    reflectStyle(element, after);
  }
}
// Custom properties and the two bidi controls are outside the all reset.
export const resetApplies=name=>!name.startsWith('--')&&name!=='direction'&&name!=='unicode-bidi';
export function removeResetProperties(manager,keepAll=false){
  for(const records of [manager.properties,manager.definedPropertyNames]){
    for(const key of Object.keys(records))if(resetApplies(key)&&(!keepAll||key!=='all'))delete records[key];
  }
}
// CSSOM "set a CSS declaration": keep an existing property's position
// unless a later declaration uses the other mapping in its logical group.
// A repeated write in that case can change the cascade even at equal value.
const oppositeMapping=new Map();
function mappingGroup(physical,logical){
  for(const name of physical)oppositeMapping.set(name,logical);
  for(const name of logical)oppositeMapping.set(name,physical);
}
const edges=['top','right','bottom','left'];
const directions=['block-start','block-end','inline-start','inline-end'];
for(const name of ['inset','margin','padding','scroll-padding','scroll-margin']){
  mappingGroup(name==='inset'?edges:edges.map(edge=>name+'-'+edge),directions.map(edge=>name+'-'+edge));
}
for(const suffix of ['color','style','width']){
  mappingGroup(edges.map(edge=>'border-'+edge+'-'+suffix),directions.map(edge=>'border-'+edge+'-'+suffix));
}
for(const prefix of ['','min-','max-','contain-intrinsic-']){
  mappingGroup([prefix+'width',prefix+'height'],[prefix+'inline-size',prefix+'block-size']);
}
for(const name of ['overflow','overscroll-behavior']){
  mappingGroup([name+'-x',name+'-y'],[name+'-block',name+'-inline']);
}
for(const suffix of ['radius','shape']){
  mappingGroup(['top-left','top-right','bottom-right','bottom-left'].map(edge=>(suffix==='shape'?'corner-':'border-')+edge+'-'+suffix),
    ['start-start','start-end','end-end','end-start'].map(edge=>(suffix==='shape'?'corner-':'border-')+edge+'-'+suffix));
}
function canKeepSlot(properties,name,order){
  if(properties.all||order===undefined)return false;
  const aliases=oppositeMapping.get(name);
  if(aliases)for(const key of aliases)if(properties[key]?.declarationOrder>order)return false;
  return true;
}
CSSStyleDeclaration.prototype.setProperty = function(name, value, priority = '') {
  if (this[S.computed]) return originalSet.call(this, name, value, priority);
  name = String(name);value = value == null ? '' : String(value);priority = priority == null ? '' : String(priority);
  if (!name.startsWith('--')) name = name.toLowerCase();
  if (value === '') { this.removeProperty(name); return; }
  if (priority && priority.toLowerCase() !== 'important') return;
  const manager=this[S.getPropertyManager](),properties=manager.properties;
  const old=properties[name],order=old?.declarationOrder;
  const keep=old&&canKeepSlot(properties,name,order)&&!old.pendingBorder&&!old.overflowSource&&!old.systemFont;
  const text=trimCSSWhitespace(value),important=Boolean(priority);
  if(keep&&old.value===text&&Boolean(old.important)===important)return;
  const before=manager.toString(),pendingBefore=pendingIdentity(manager);
  const keys=manager.set(name,text,important);
  if(name==='all'&&keys.length)removeResetProperties(manager,true);
  if(keep&&keys.length===1&&keys[0]===name)properties[name].declarationOrder=order;
  else if(old||keys.length>1&&before){
    // Indexed access uses insertion order. Keep it aligned with the new
    // declaration order for shorthands and reordered longhands.
    for(const key of keys){
      const property=properties[key];
      if(!property)continue;
      delete properties[key];properties[key]=property;
    }
  }
  publish(this, manager, before,pendingBefore);
};
CSSStyleDeclaration.prototype.removeProperty = function(name) {
  if (this[S.computed]) return originalRemove.call(this, name);
  name = String(name);
  if (!name.startsWith('--')) name = name.toLowerCase();
  const manager = this[S.getPropertyManager](), before = manager.toString(), pendingBefore=pendingIdentity(manager);
  const previous = manager.get(name)?.value ?? '';
  manager.remove(name);
  publish(this, manager, before,pendingBefore);
  return previous;
};
