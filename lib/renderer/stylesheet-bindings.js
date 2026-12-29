import {mediaQueryMatches,supportsCSS} from "../style/computed-style.js";
import {mediaQueryList,mediaText} from '../style/media-list.js';
import {cssEscape, serializeCssString} from "../style/css-escape.js";
import {parseKeyframeRule, keyframeSelectorText, parseCSSOMRules, renderStyleSheet, sheetNamespaces} from './stylesheet-parser.js';
import * as symbols from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {bindingNumber, ruleStyleBinding} from './bindings.js';
import {observableSheets} from './adopted-stylesheets.js';
import {setAdoptedSheets, associatedSheet, associateSheet} from './stylesheet-state.js';

const listStates = new WeakMap();
const styleRules = new WeakSet();
export const isStyleRule = value => styleRules.has(value);

// Wrap the existing parser's objects; never forward raw DOM/parser properties.
export function createStyleSheetBindings(window, realm, getSource) {
  const sheetStates=new WeakMap(), ruleStates=new WeakMap();
  const fail=(name,message)=>{
    const Exception=realm.inputValueIntrinsics?.DOMException??DOMException;
    throw new Exception(message,name);
  };
  function listInterface(name) {
    function state(receiver) {
      const record = listStates.get(receiver);
      if (record?.name !== name) throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
      return record;
    }
    const Interface = class {
      constructor() { throw new realm.inputValueIntrinsics.TypeError("Illegal constructor"); }
      get length() { return state(this).read().length; }
      item(index) {
        const {read, wrap} = state(this);
        if (!arguments.length) throw new realm.inputValueIntrinsics.TypeError("A list index is required");
        const position = bindingNumber(index, realm, "list index") >>> 0;
        return wrap(read()[position]) ?? null;
      }
      *[Symbol.iterator]() {
        const {read, wrap} = state(this);
        for (const value of read()) yield wrap(value);
      }
    };
    Object.defineProperty(Interface, "name", {value:name, configurable:true});
    Object.defineProperty(Interface.prototype, Symbol.toStringTag, {value:name, configurable:true});
    for (const key of ["length","item"]) Object.defineProperty(Interface.prototype, key, {enumerable:true});
    return Interface;
  }
  const CSSRuleList = listInterface("CSSRuleList"), StyleSheetList = listInterface("StyleSheetList");
  function list(read, wrap, Interface = CSSRuleList) {
    const index = key => typeof key === "string" && /^(0|[1-9]\d*)$/.test(key) && Number(key) < 0xffffffff;
    const proxy = new Proxy(Object.create(Interface.prototype), {
      get(target,key,receiver) {
        return index(key) ? wrap(read()[Number(key)]) : Reflect.get(target,key,receiver);
      },
      has(target,key) { return (index(key) && Number(key)<read().length) || Reflect.has(target,key); },
      ownKeys(target) { return [...read().keys()].map(String).concat(Reflect.ownKeys(target)); },
      getOwnPropertyDescriptor(target,key) {
        if (index(key)) {
          const values = read();
          if (Number(key)<values.length) return {value:wrap(values[Number(key)]),enumerable:true,configurable:true};
        }
        return Reflect.getOwnPropertyDescriptor(target,key);
      },
      set(target,key,value,receiver) { return !index(key) && Reflect.set(target,key,value,receiver); },
      defineProperty(target,key,descriptor) { return !index(key) && Reflect.defineProperty(target,key,descriptor); },
      deleteProperty(target,key) { return !(index(key) && Number(key)<read().length) && Reflect.deleteProperty(target,key); },
      preventExtensions() { return false; },
    });
    listStates.set(proxy, {name:Interface === CSSRuleList ? "CSSRuleList" : "StyleSheetList",read,wrap});
    return proxy;
  }
  function typeError(message) { return new (realm.inputValueIntrinsics?.TypeError ?? TypeError)(message); }
  function ruleState(receiver,expected) {
    const rule = ruleStates.get(receiver);
    if (rule && (expected === undefined || expected === rule.raw.type ||
      expected === "condition" && [4,12,20].includes(rule.raw.type) ||
      expected === "group" && rule.raw.type !== 7 && rule.raw.cssRules)) return rule;
    throw typeError("Illegal invocation");
  }
  function state(sheet){const s=sheetStates.get(sheet);if(!s)throw typeError('Illegal invocation');return s;}
  function readable(s){if(!s.readable)fail('SecurityError','Stylesheet is not origin-clean');return s;}
  // Enumerating sheets or reading metadata does not need CSSOM declaration
  // objects. Build them only for rule access/mutation, after the origin check.
  function ensureRules(s){
    if(!s.parsed){s.raw.cssRules=parseCSSOMRules(window,s.source,s.raw);s.parsed=true;}
    return s.raw;
  }
  function changed(s){
    s.changed=true;s.text=renderStyleSheet(s.raw.cssRules);
    realm.hooks.touch(s.owner, [], 'stylesheet');
  }
  function wrapRule(raw,s,parent=null){
    if(!raw)return undefined;
    let result=s.rules.get(raw);if(result)return result;
    const Proto=raw.type===21?CSSNestedDeclarations.prototype:raw.type===20?CSSContainerRule.prototype:raw.type===19?CSSScopeRule.prototype:raw.type===7?CSSKeyframesRule.prototype:raw.type===8?CSSKeyframeRule.prototype:raw.type===5?CSSFontFaceRule.prototype:raw.type===10?CSSNamespaceRule.prototype:raw.type===18?CSSPropertyRule.prototype:raw.type===1?CSSStyleRule.prototype:raw.type===12?CSSSupportsRule.prototype:raw.type===4?CSSMediaRule.prototype:raw.cssRules?CSSGroupingRule.prototype:CSSRule.prototype;
    result=Object.create(Proto);
    if (raw.type === 7) {
      result = new Proxy(result, {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key))
            return wrapRule(raw.cssRules[Number(key)], s, result);
          return Reflect.get(target, key, receiver);
        },
      });
    }
    if(raw.type===1)styleRules.add(result);
    s.rules.set(raw,result);
    ruleStates.set(result,{raw,s,parent,list:null,style:null});return result;
  }
  function insert(raw,s,text,index,parent){
    const position=+index>>>0;
    if(position>raw.cssRules.length)fail('IndexSizeError','Rule index out of range');
    // Parse in isolation before mutating the target; exactly one rule is required.
    const parsed=parseCSSOMRules(window,''+text,s.raw,parent,0,sheetNamespaces(s.raw));
    if(parsed.length!==1)fail('SyntaxError','Expected one CSS rule');
    const rule=parsed[0];
    if(rule.type===3&&s.constructed)fail('SyntaxError','Constructed sheets cannot contain @import');
    // Imports precede namespace declarations, which precede style rules.
    // Do not disturb the prefixes already used by a parsed rule.
    const rules=raw.cssRules, next=rules[position]?.type;
    if (rule.type===3 && position && ![3,17].includes(rules[position-1].type) ||
        rule.type!==3 && rule.type!==17 && (next===3 || next===10 && rule.type!==10) ||
        rule.type===10 && position && ![3,10].includes(rules[position-1].type))
      fail('HierarchyRequestError','Invalid CSS rule order');
    if (rule.type===10 && rules.some(item=>item.type!==3 && item.type!==10))
      fail('InvalidStateError','Cannot add a namespace after style rules are present');
    rule[symbols.parentStyleSheet]=s.raw;
    rule[symbols.parentRule]=parent;
    raw.cssRules.splice(position,0,rule);changed(s);return position;
  }
  function remove(raw,s,index){
    const position=+index>>>0,rules=raw.cssRules;
    if(position>=rules.length)fail('IndexSizeError','Rule index out of range');
    if(rules[position].type===10 && rules.some(rule=>rule.type!==3 && rule.type!==10))
      fail('InvalidStateError','Cannot remove a namespace used by style rules');
    rules.splice(position,1);changed(s);
  }
  class CSSRule {
    constructor(){throw typeError('Illegal constructor');}
    get type(){const type=ruleState(this).raw.type;return type>=16?0:type;}
    get cssText(){return ruleState(this).raw.cssText;}
    get parentRule(){return ruleState(this).parent;}
    get parentStyleSheet(){const rule=ruleState(this);return rule.detached ? null : rule.s.view;}
  }
  class CSSNamespaceRule extends CSSRule {
    get prefix(){return ruleState(this,10).raw.prefix;}
    get namespaceURI(){return ruleState(this,10).raw.namespaceURI;}
  }
  class CSSPropertyRule extends CSSRule {
    get name(){return ruleState(this,18).raw.name;}
    get syntax(){return ruleState(this,18).raw.syntax;}
    get inherits(){return ruleState(this,18).raw.inherits;}
    get initialValue(){return ruleState(this,18).raw.initialValue;}
  }
  class CSSGroupingRule extends CSSRule {
    get cssRules(){const r=ruleState(this,"group");return r.list??=list(()=>r.raw.cssRules,raw=>wrapRule(raw,r.s,this));}
    insertRule(text,index=0){if(!arguments.length)throw typeError('insertRule requires a rule');const r=ruleState(this,"group");return insert(r.raw,r.s,text,index,r.raw);}
    deleteRule(index){if(!arguments.length)throw typeError('deleteRule requires an index');const r=ruleState(this,"group");remove(r.raw,r.s,index);}
  }
  class CSSScopeRule extends CSSGroupingRule {
    get start(){return ruleState(this,19).raw.start;}
    get end(){return ruleState(this,19).raw.end;}
  }
  class CSSNestedDeclarations extends CSSRule {
    get style(){return declarationFor(this,21);}
    set style(value){declarationFor(this,21).cssText=value;}
  }
  class CSSStyleRule extends CSSGroupingRule {
    get selectorText(){return ruleState(this,1).raw.selectorText;}
    set selectorText(value){
      const r=ruleState(this,1),parsed=parseCSSOMRules(window,`${value} {}`,r.s.raw,r.raw[symbols.parentRule],0,sheetNamespaces(r.s.raw));
      if(parsed.length!==1||parsed[0].type!==1)return;
      r.raw[symbols.selectorText]=parsed[0].selectorText;changed(r.s);
    }
    get style() { return declarationFor(this,1); }
    set style(value){declarationFor(this,1).cssText=value;}
  }
  function declarationFor(rule,type) {
    const state = ruleState(rule,type);
    return state.style ??= ruleStyleBinding(state.raw.style, realm, rule, () => changed(state.s));
  }
  class CSSKeyframesRule extends CSSRule {
    get name() { return ruleState(this,7).raw.conditionText; }
    set name(value) {
      const r = ruleState(this,7), name = '' + value;
      const serialized = !name || /^(initial|inherit|unset|revert|revert-layer|default|none)$/i.test(name)
        ? serializeCssString(name) : cssEscape(name);
      r.raw.conditionText = name;
      r.raw.renderPrelude = '@keyframes ' + serialized;
      changed(r.s);
    }
    get length() { return ruleState(this,7).raw.cssRules.length; }
    get cssRules() {
      const r = ruleState(this,7);
      return r.list ??= list(() => r.raw.cssRules, raw => wrapRule(raw, r.s, this));
    }
    appendRule(text) {
      if (!arguments.length) throw new realm.inputValueIntrinsics.TypeError('Expected a keyframe');
      const r = ruleState(this,7), frame = parseKeyframeRule(window, '' + text, r.s.raw, r.raw);
      if (frame) { r.raw.cssRules.push(frame); changed(r.s); }
    }
    findRule(selector) {
      if (!arguments.length) throw new realm.inputValueIntrinsics.TypeError('Expected a selector');
      const r = ruleState(this,7), key = keyframeSelectorText('' + selector);
      const frame = r.raw.cssRules.findLast(raw => raw.selectorText === key);
      return wrapRule(frame, r.s, this) ?? null;
    }
    deleteRule(selector) {
      if (!arguments.length) throw new realm.inputValueIntrinsics.TypeError('Expected a selector');
      const r = ruleState(this,7), key = keyframeSelectorText('' + selector);
      const index = r.raw.cssRules.findLastIndex(raw => raw.selectorText === key);
      if (index < 0) return;
      const [removed] = r.raw.cssRules.splice(index, 1);
      const wrapper = r.s.rules.get(removed);
      if (wrapper) {
        const state = ruleStates.get(wrapper);
        state.parent = null;
        state.detached = true;
      }
      changed(r.s);
    }
  }
  class CSSKeyframeRule extends CSSRule {
    get keyText() { return ruleState(this,8).raw.selectorText; }
    set keyText(value) {
      const rule = ruleState(this,8);
      const selector = keyframeSelectorText('' + value);
      if (selector === null) fail('SyntaxError', 'Invalid keyframe selector');
      rule.raw[symbols.selectorText] = selector;
      changed(rule.s);
    }
    get style() { return declarationFor(this,8); }
    set style(value) { declarationFor(this,8).cssText = value; }
  }
  class CSSFontFaceRule extends CSSRule {
    get style() { return declarationFor(this,5); }
    set style(value) { declarationFor(this,5).cssText = value; }
  }
  class CSSConditionRule extends CSSGroupingRule {
    get conditionText() { return ruleState(this,"condition").raw.conditionText; }
  }
  class CSSContainerRule extends CSSConditionRule {
    get containerName() {
      const {conditions} = ruleState(this,20).raw;
      return conditions.length === 1 ? conditions[0].name : '';
    }
    get containerQuery() {
      const {conditions} = ruleState(this,20).raw;
      return conditions.length === 1 ? conditions[0].query : '';
    }
    get conditions() {
      const rule = ruleState(this,20);
      return rule.conditions ??= Object.freeze(rule.raw.conditions.map(({name,query}) => ({name,query})));
    }
  }
  class CSSSupportsRule extends CSSConditionRule {
    get matches() { return supportsCSS(ruleState(this,12).raw.conditionText); }
  }
  const mediaStates = new WeakMap();
  function queries(list) {
    const state=mediaStates.get(list);
    if(!state)throw new realm.inputValueIntrinsics.TypeError("Illegal invocation");
    const text=state.read();
    if(state.source!==text){
      state.source=text;
      state.queries=mediaQueryList(text);
    }
    return state.queries;
  }
  function singleQuery(value,count){
    if(!count)throw new realm.inputValueIntrinsics.TypeError('A medium is required');
    const values=mediaQueryList(''+value);
    return values.length===1?values[0]:null;
  }
  class MediaList {
    constructor() { throw new realm.inputValueIntrinsics.TypeError('Illegal constructor'); }
    get mediaText() { return queries(this).join(', '); }
    set mediaText(value) {
      mediaStates.get(this).write(mediaText(value===null?'':''+value));
    }
    get length() { return queries(this).length; }
    item(index) {
      const values=queries(this);
      if(!arguments.length)throw typeError("A medium index is required");
      return values[bindingNumber(index,realm,"medium index") >>> 0] ?? null;
    }
    appendMedium(value) {
      const query=singleQuery(value,arguments.length),items=queries(this);
      if (query && !items.includes(query))
        mediaStates.get(this).write([...items, query].join(', '));
    }
    deleteMedium(value) {
      const query=singleQuery(value,arguments.length),items=queries(this);
      if(query===null)return;
      if (!items.includes(query)) fail('NotFoundError', 'Medium not found');
      mediaStates.get(this).write(items.filter(item => item !== query).join(', '));
    }
    toString() { return queries(this).join(', '); }
    *[Symbol.iterator]() { yield* queries(this); }
  }
  function mediaList(read, write) {
    const view = new Proxy(Object.create(MediaList.prototype), {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key)) return queries(view)[+key];
        return Reflect.get(target, key, receiver);
      },
    });
    mediaStates.set(view, {read, write});
    return view;
  }
  class CSSMediaRule extends CSSConditionRule {
    get matches() { return mediaQueryMatches(ruleState(this,4).raw.conditionText,realm.hooks.viewport?.()); }
    get media() {
      const rule = ruleState(this,4);
      return rule.media ??= mediaList(() => rule.raw.conditionText, text => {
        if (text === rule.raw.conditionText) return;
        rule.raw.conditionText = text;
        rule.raw.renderPrelude = '@media ' + text;
        changed(rule.s);
      });
    }
    set media(value) { this.media.mediaText = value; }
  }
  class StyleSheet {
    constructor(token) {
      if (token !== sheetStates) throw new realm.inputValueIntrinsics.TypeError('Illegal constructor');
    }
    get type(){state(this);return 'text/css';}
    get ownerNode(){return realm.wrap(state(this).owner);}
    get href(){return state(this).href;}
    get title(){return state(this).owner?.getAttribute('title')??null;}
    get parentStyleSheet(){state(this);return null;}
    get disabled(){const s=state(this);return s.owner ? Boolean(s.owner.disabled) : s.disabled;}
    set disabled(value){const s=state(this);s.disabled=Boolean(value);if(s.owner)s.owner.disabled=s.disabled;realm.hooks.touch(s.owner, [], 'stylesheet');}
    get media(){return state(this).media;}
  }
  class CSSStyleSheet extends StyleSheet {
    constructor(options={}){
      super(sheetStates);
      const disabled=!!options?.disabled,initialMedia=options?.media??'';
      const s=initialize(this,{constructed:true,source:'',owner:null,readable:true,href:null,mediaText:''+initialMedia});
      s.disabled=disabled;
    }
    get cssRules(){const s=readable(state(this));ensureRules(s);return s.list;}
    get rules(){return this.cssRules;}
    get ownerRule(){state(this);return null;}
    insertRule(text,index=0){if(!arguments.length)throw typeError('insertRule requires a rule');const s=readable(state(this));return insert(ensureRules(s),s,text,index,null);}
    deleteRule(index){if(!arguments.length)throw typeError('deleteRule requires an index');const s=readable(state(this));remove(ensureRules(s),s,index);}
    replaceSync(text){
      const s=state(this);if(!s.constructed)fail('NotAllowedError','Only constructed sheets can be replaced');
      if(!arguments.length)throw typeError('replaceSync requires text');
      replaceRules(s,''+text);
      changed(s);
    }
    async replace(text){if(!arguments.length)throw typeError('replace requires text');this.replaceSync(text);return this;}
  }
  function initialize(view,options){
    const raw={cssRules:[]};
    const s={...options,raw,view,parsed:options.source==='',disabled:false,changed:false,text:options.source,rules:new WeakMap()};
    s.list=list(()=>s.raw.cssRules,rule=>wrapRule(rule,s));
    let constructedMedia = options.mediaText ?? '';
    s.media = mediaList(() => s.owner?.getAttribute('media') ?? constructedMedia, text => {
      if (s.owner) s.owner.setAttribute('media', text);
      else constructedMedia = text;
      realm.hooks.touch(s.owner, [], 'stylesheet');
    });
    sheetStates.set(view,s);return s;
  }
  function sheetFor(node){
    const source=getSource(node);if(!source)return null;
    let s=associatedSheet(node);
    if(!s||!sheetStates.has(s.view)||s.source!==source.text||s.href!==source.href){
      const view=Object.create(CSSStyleSheet.prototype);
      s=initialize(view,{constructed:false,source:source.text,owner:node,href:source.href,readable:source.readable});
      associateSheet(node,s);
    }
    return s.view;
  }
  // WebIDL operations and attributes are enumerable on their declaring
  // prototype. Rule type constants are immutable on both interface objects.
  for (const ctor of [StyleSheet,CSSStyleSheet,MediaList,CSSRule,CSSStyleRule,CSSGroupingRule,
    CSSNamespaceRule,CSSPropertyRule,CSSNestedDeclarations,CSSKeyframesRule,CSSKeyframeRule,
    CSSFontFaceRule,CSSScopeRule,CSSConditionRule,CSSContainerRule,CSSMediaRule,CSSSupportsRule]) {
    for (const key of Object.getOwnPropertyNames(ctor.prototype)) if (key !== "constructor")
      Object.defineProperty(ctor.prototype,key,{enumerable:true});
  }
  Object.defineProperty(StyleSheet,"length",{value:0,configurable:true});
  for(const [name,type] of Object.entries({STYLE_RULE:1,CHARSET_RULE:2,IMPORT_RULE:3,MEDIA_RULE:4,FONT_FACE_RULE:5,PAGE_RULE:6,KEYFRAMES_RULE:7,KEYFRAME_RULE:8,MARGIN_RULE:9,NAMESPACE_RULE:10,COUNTER_STYLE_RULE:11,SUPPORTS_RULE:12,FONT_FEATURE_VALUES_RULE:14})){
    Object.defineProperty(CSSRule,name,{value:type,enumerable:true});Object.defineProperty(CSSRule.prototype,name,{value:type,enumerable:true});
  }
  const documentLists=new WeakMap();
  function sheetsFor(document){
    let sheets=documentLists.get(document);
    if(!sheets){sheets=list(()=>[...document.querySelectorAll('style, link[rel~="stylesheet"]')].map(sheetFor).filter(Boolean),value=>value,StyleSheetList);documentLists.set(document,sheets);}
    return sheets;
  }
  const adoptions=new WeakMap();
  function adoption(node){
    let record=adoptions.get(node);
    if(!record){
      record=observableSheets(sheet=>{
        const s=sheetStates.get(sheet);
        if(!s)throw typeError('Expected a CSSStyleSheet from this document');
        if(!s.constructed)fail('NotAllowedError','Only constructed stylesheets can be adopted');
      },sheets=>{
        setAdoptedSheets(node,sheets.map(sheet=>state(sheet)));
        realm.hooks.touch(node, [], 'stylesheet');
      });
      adoptions.set(node,record);
    }
    return record;
  }
  function replaceRules(s,source){
    const parsed=parseCSSOMRules(window,source,s.raw);
    s.raw.cssRules.splice(0,s.raw.cssRules.length,...parsed.filter(rule=>rule.type!==3));
  }
  function moduleStyleSheet(source){
    const sheet=new CSSStyleSheet();
    const s=state(sheet);
    replaceRules(s,source);
    s.text=renderStyleSheet(s.raw.cssRules);
    return sheet;
  }
  return {adoption,moduleStyleSheet,StyleSheetList,CSSRuleList,MediaList,CSSRule,CSSNestedDeclarations,CSSNamespaceRule,CSSPropertyRule,CSSKeyframesRule,CSSKeyframeRule,CSSFontFaceRule,CSSStyleRule,CSSGroupingRule,CSSScopeRule,CSSConditionRule,CSSContainerRule,CSSSupportsRule,CSSMediaRule,StyleSheet,CSSStyleSheet,sheetFor,sheetsFor};
}
