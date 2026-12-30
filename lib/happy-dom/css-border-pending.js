import {gridShorthandLonghands,gridShorthandMember,expandGridShorthand,serializeGridShorthand} from '../style/grid-shorthand.js';
import { gridPlacementLonghands, expandGridPlacement, serializeGridPlacement } from '../style/grid-placement.js';
import {animationLonghands,expandAnimation,serializeAnimation} from '../style/animation-values.js';
import {transitionLonghands,expandTransition,serializeTransition} from '../style/transition-values.js';
import './css-border-properties.js';
import './css-background-properties.js';
import './css-sizing-properties.js';
import './css-margin-properties.js';
import './css-padding-properties.js';
import './css-inset-properties.js';
import './css-table-properties.js';
import './css-overflow.js';
import './css-opacity.js';
import './css-box-shadow.js';
import './css-animation-properties.js';
import './css-text-properties.js';
import './css-layout-keywords.js';
import './css-integer-properties.js';
import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import CSSVariableFormatter from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/utilities/CSSVariableFormatter.ts';
import {registeredValueTokens} from '../style/registered-value-tokens.js';
import CSSTextParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/utilities/CSSTextParser.ts';
import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';
import {radiusSides,serializeBorderRadius} from '../style/border-radius-values.js';
import {serializeBorderImage,borderImageDefaults} from '../style/border-image-values.js';
import {borderLonghands,expandBorderValue} from '../style/border-values.js';
import {expandMask,maskLonghands,serializeMask,backgroundLonghands,expandBackgroundValue,serializeBackground} from '../style/background-values.js';
import {marginLonghands,expandMargin,compressMargin} from '../style/margin-values.js';
import {flowLonghands,flowShorthands,expandFlow,serializeFlow,fontResets} from '../style/flow-shorthands.js';
import {timelineShorthands,expandTimeline,serializeTimeline} from '../style/animation-timeline-values.js';
import {pageBreakAliases,expandPageBreak,serializePageBreak} from '../style/keyword-properties.js';
import {listStyleLonghands,expandListStyle,serializeListStyle} from '../style/list-style-values.js';
import {flexLonghands,expandFlex} from '../style/flex-factor-values.js';
import {scrollShorthands,expandScroll} from '../style/scroll-values.js';
import {paddingLonghands,expandPadding} from '../style/padding-values.js';
import {normalizeAnchorProperty} from '../style/anchor-position.js';
import {insetLonghands,expandInset} from '../style/inset-values.js';
import {decorationLonghands,expandDecoration,serializeDecoration} from '../style/text-decoration-values.js';
import {outlineLonghands,expandOutline,serializeOutline} from '../style/outline-values.js';
import {ruleLonghands,ruleShorthands,expandRule,serializeRule} from '../style/gap-decoration-values.js';
import {gapProperty,gapLonghands,expandGap} from '../style/gap-values.js';
import {alignmentLonghands,expandAlignment,serializeAlignment} from '../style/alignment-values.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import CSSPropertyList from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSPropertyList.ts';
import {isCSSOMPublishedManager,serializedManagers,resetApplies,removeResetProperties} from './css-declaration-mutations.js';

const parse=CSSTextParser.parse,set=CSSPropertyManager.prototype.set,get=CSSPropertyManager.prototype.get;
const toString=CSSPropertyManager.prototype.toString,remove=CSSPropertyManager.prototype.remove;
const wide=new Set(['initial','inherit','unset','revert','revert-layer','revert-rule']);
const borderInitials=['medium','none','currentcolor'];
const physicalSide=/^border-(?:top|right|bottom|left)$/;
const physicalAxis=/^border-(?:width|style|color)$/;
const pending=manager=>Object.values(manager.properties).some(property=>property.pendingBorder);
const orderStates=new WeakMap();
// One declaration-order/provenance domain for pending shorthands. The older
// pendingBorder field is internal; its value names either source family.
// CSSOM property families are fixed. Cache classification, including misses,
// across declarations, without retaining arbitrary custom property names.
const families=new Map();
function propertyFamily(name) {
  if(name.startsWith('--'))return null;
  const cached=families.get(name);
  if(cached!==undefined)return cached;
  let family=null;
  for(const [lookup,expand] of propertyFamilies) {
    const names=lookup(name);
    if(names) {
      family={names,expand};
      break;
    }
  }
  if(name.length<=64) {
    if(families.size>=512)families.clear();
    families.set(name,family);
  }
  return family;
}
const propertyFamilies=[
  [gridShorthandLonghands,expandGridShorthand],
  [maskLonghands,expandMask],[alignmentLonghands,expandAlignment],[gapLonghands,expandGap],
  [name=>timelineShorthands.get(name),expandTimeline],
  [gridPlacementLonghands,expandGridPlacement],[name=>scrollShorthands.get(name),expandScroll],
  [name=>pageBreakAliases.has(name)?[pageBreakAliases.get(name)]:undefined,expandPageBreak],
  [listStyleLonghands,expandListStyle],[flexLonghands,expandFlex],[flowLonghands,expandFlow],[ruleLonghands,expandRule],[outlineLonghands,expandOutline],
  [decorationLonghands,expandDecoration],
  [insetLonghands,expandInset],[paddingLonghands,expandPadding],[marginLonghands,expandMargin],
  [backgroundLonghands,expandBackgroundValue],[borderLonghands,expandBorderValue],
  [animationLonghands,(name,value)=>name==='animation'?expandAnimation(value):undefined],
  [transitionLonghands,(name,value)=>name==='transition'?expandTransition(value):undefined],
];
const longhands=name=>propertyFamily(name)?.names;
// Some flow longhands use the generic parser, so propertyFamily() only
// recognizes their shorthand. They still participate in CSSOM serialization.
const flowMembers=new Set([...flowShorthands.values()].flat());
// These declarations use a separate parser or a single stored record.
// The computed declaration still exposes them by name, never by index.
const otherShorthands=new Set([...pageBreakAliases.keys(),'all','font','grid','grid-template','marker','overflow','container',
  'grid-gap','-webkit-text-stroke']);
export function isDeclarationShorthand(name){
  return otherShorthands.has(name)||longhands(name)?.length>1;
}
function expand(name,value) {
  if(name==='all'){
    if(wide.has(value.toLowerCase()))return [{name,value:value.toLowerCase()}];
    return parseCSSComponentValues(value)?.pending?undefined:null;
  }
  if(name==='mask')return expandMask(value);
  const lower=name.toLowerCase();
  const family=propertyFamily(lower);
  // Individual mask fields are handled by the underlying CSSOM manager.
  if(family && family.expand!==expandMask)return family.expand(name,value);
  const anchor = normalizeAnchorProperty(lower,value);
  if (anchor !== undefined) return anchor === null ? null : [{name:lower,value:anchor}];
  // Logical corner radii have a CSSOM grammar but no physical shorthand family.
  if(lower.startsWith('border-'))return expandBorderValue(name,value);
}

CSSTextParser.parse=function(input) {
  const result=parse(input);
  const expanded=result.rules.flatMap(rule=>{
    const values=expand(rule.name,rule.value);
    return values===undefined?[rule]:values===null?[]:values.map(value=>({...rule,...value,
      value:value.pendingBorder?{borderSource:value.value,pendingBorder:value.pendingBorder}:value.value}));
  });
  // Resolve shorthand priority per physical longhand before the vendor's
  // constructor. Keep the winner at its actual source position across all.
  const winners=new Map();
  for(const rule of expanded)if(longhands(rule.name)?.length===1||rule.name.startsWith('border-image-'))
    if(rule.important||!winners.get(rule.name)?.important)winners.set(rule.name,rule);
  result.rules=expanded.filter(rule=>!winners.has(rule.name)||winners.get(rule.name)===rule);
  // Keep the reset compact even in rules used by thousands of elements.
  // Resolve source priority once, before the vendor constructs the manager.
  if(result.rules.some(rule=>rule.name==='all')){
    let reset=-1;
    for(const [i,rule] of result.rules.entries())if(rule.name==='all'&&
      (rule.important||!result.rules[reset]?.important))reset=i;
    const important=result.rules[reset].important;
    result.rules=result.rules.filter(({name,important:priority},i)=>!resetApplies(name)||i===reset||
      name!=='all'&&(Boolean(priority)===Boolean(important)?i>reset:priority));
  }
  return result;
};

// Keep a pending substitution intact until the declaration has a subject.
// Older property parsers otherwise treat attr() as a literal or discard it.
const variable=CSSVariableFormatter.getVariable;
CSSVariableFormatter.getVariable=function(value) {
  if(/(?:attr|if)\(/i.test(value)&&parseCSSComponentValues(value)?.pending)return value;
  return variable.call(this,value);
};

CSSPropertyManager.prototype.set=function(name,value,important) {
  name=name==='font-width'?'font-stretch':gapProperty(name);
  // A CSS-wide value sets exactly the same longhands as initial.
  const revertRule=typeof value==='string'&&/^revert-rule$/i.test(value);
  if(revertRule)value='initial';
  if(typeof value==='string'&&/(?:attr|if)\(/i.test(value)){
    const parsed=registeredValueTokens(value);
    if(!parsed)return [];
    value=parsed.source;
  }
  let state=orderStates.get(this);
  if(!state) {
    state={next:Object.values(this.properties).reduce((next,p)=>Math.max(next,p.declarationOrder??0),0),depth:0};
    orderStates.set(this,state);
  }
  const outer=state.depth++===0,order=outer?++state.next:state.next;
  let keys=[];
  try {
    if(value&&typeof value==='object'&&typeof value.borderSource==='string') {
      keys=set.call(this,name,'initial',important);
      this.properties[name]={value:'',important,pendingBorder:value.pendingBorder,borderSource:value.borderSource};
    } else {
      const values=value===null?undefined:expand(name,value);
      if(values===null)return [];
      if(values===undefined)keys=set.call(this,name,value,important);
      else for(const part of values) {
        keys.push(...set.call(this,part.name,part.pendingBorder?'initial':part.value,important));
        if(part.pendingBorder)this.properties[part.name]={value:'',important,pendingBorder:part.pendingBorder,borderSource:part.value};
      }
    }
    // A single order domain covers border, overflow and ordinary declarations.
    // Cloning the vendor's property records retains this metadata; weak state
    // belongs to the manager and does not keep any document alive.
    if(revertRule)for(const key of keys)if(this.properties[key])this.properties[key].value='revert-rule';
    if(outer)for(const key of keys)if(this.properties[key])this.properties[key].declarationOrder=order;
    return keys;
  } finally {state.depth--;}
};

const vendorResetKeys=new Map();
function resetKeys(name){
  let keys=vendorResetKeys.get(name);
  if(!keys){
    const probe=new CSSPropertyManager();
    set.call(probe,name,'initial',false);
    vendorResetKeys.set(name,keys=Object.keys(probe.properties));
  }
  return keys;
}
function resetCovers(reset,property){
  return !property||property.value===reset.value&&Boolean(property.important)===Boolean(reset.important);
}
CSSPropertyManager.prototype.get=function(name) {
  name=name==='font-width'?'font-stretch':gapProperty(name);
  if(pageBreakAliases.has(name)){
    const part=this.get(pageBreakAliases.get(name));
    if(!part)return null;
    const value=part.pendingBorder===name?part.borderSource:serializePageBreak(name,part.value);
    return value?{value,important:part.important}:null;
  }
  const names=longhands(name);
  const reset=this.properties.all;
  if(reset&&resetApplies(name)){
    if(name==='all')return Object.keys(this.properties).every(key=>!resetApplies(key)||
      resetCovers(reset,this.properties[key]))?reset:null;
    if(!this.properties[name]&&(names||Object.hasOwn(CSSPropertyList.kebabCase,name))){
      const keys=names??(isDeclarationShorthand(name)?resetKeys(name):[name]);
      if(keys.every(key=>resetCovers(reset,this.properties[key])))return reset;
      if(keys.some(key=>!this.properties[key]))return null;
    }
  }
  if(!names||names.length===1){
    if(this.properties[name]?.systemFont)return null;
    return get.call(this,name);
  }
  // Serializers probe many unrelated shorthands on sparse declarations.
  if (!this.properties[names[0]]) return null;
  const parts=names.map(name=>this.properties[name]);
  if(name==='font-variant'&&parts.some(part=>part?.systemFont)&&parts.some(part=>part&&!part.systemFont)){
    for(let i=0;i<parts.length;i++)if(parts[i]?.systemFont)parts[i]={value:'normal',important:parts[i].important};
  }
  if(parts.some(part=>!part||part.systemFont)||parts.some(part=>Boolean(part.important)!==Boolean(parts[0].important)))return null;
  if(parts.some(part=>part.pendingBorder))return parts.every(part=>part.pendingBorder===name&&part.borderSource===parts[0].borderSource)
    ?{value:parts[0].borderSource,important:parts[0].important}:null;
  if(gridShorthandLonghands(name)){
    const value=serializeGridShorthand(parts.map(part=>part.value));
    return value?{value,important:parts[0].important}:null;
  }
  if(name==='list-style'){
    const value=serializeListStyle(parts.map(part=>part.value));
    return value?{value,important:parts[0].important}:null;
  }
  if (name === '-webkit-text-stroke') {
    const values=parts.map(part=>part.value);
    if(values.every(v=>v===values[0]) && wide.has(values[0])) return {value:values[0],important:parts[0].important};
    const explicit=values.filter(v=>v!=='initial');
    if(explicit.some(v=>wide.has(v)||parseCSSComponentValues(v)?.pending))return null;
    return {value:explicit.join(' '),important:parts[0].important};
  }
  if(name==='border-image'){
    if(parts.some(part=>part.value.includes('(')&&parseCSSComponentValues(part.value)?.pending))return null;
    if(parts.slice(1).every((part,i)=>part.value===borderImageDefaults[names[i+1]]) && !wide.has(parts[0].value))
      return {value:parts[0].value,important:parts[0].important};
    const value=serializeBorderImage(parts.map(part=>part.value));
    return value===null?null:{value,important:parts[0].important};
  }
  const physical=name==='border'?parts.slice(0,12):parts;
  if(physical.some(part=>wide.has(part.value)))return parts.every(part=>part.value===parts[0].value)
    ?{value:parts[0].value,important:parts[0].important}:null;
  if(name==='border'||physicalSide.test(name)||physicalAxis.test(name)){
    if(physical.some(part=>part.value.includes('(')&&parseCSSComponentValues(part.value)?.pending))return null;
    if(physicalAxis.test(name))return {value:compressMargin(physical.map(part=>part.value)),important:parts[0].important};
    if(name==='border'){
      // A border also resets border-image. Never discard a non-initial image.
      if(parts.slice(12).some((part,i)=>part.value!=='initial'&&part.value!==borderImageDefaults[names[12+i]]))return null;
      for(let i=3;i<12;i++)if(parts[i].value!==parts[i%3].value)return null;
    }
    const value=physical.slice(0,3).map(part=>part.value).filter((v,i)=>v!==borderInitials[i]).join(' ');
    return {value:value||'none',important:parts[0].important};
  }
  if(radiusSides.has(name)){
    const value=serializeBorderRadius(parts.map(part=>part.value));
    return value===null?null:{value,important:parts[0].important};
  }
  if (/^border-(block|inline)(-|$)/.test(name)) {
    if (parts.some(part => parseCSSComponentValues(part.value)?.pending)) return null;
    const values = parts.map(part => part.value);
    if (values.length === 2) return {value:compressMargin(values), important:parts[0].important};
    if (values.length === 6 && values.slice(3).some((v,i) => v !== values[i])) return null;
    const components = values.slice(0,3);
    const value = values.length === 3 ? components.slice(0,components[2]==='currentcolor'?2:3).join(' ')
      : components.filter((v,i) => v !== ['medium','none','currentcolor'][i]).join(' ') || 'none';
    return {value, important:parts[0].important};
  }
  if(name==='animation')return serializeAnimation(parts);
  if(name==='transition')return serializeTransition(parts);
  if(name==='mask')return serializeMask(parts);
  if(name==='flex'){
    if(parts.some(part=>parseCSSComponentValues(part.value)?.pending))return null;
    return {value:parts.map(part=>part.value).join(' '),important:parts[0].important};
  }
  if(alignmentLonghands(name)) {
    // Equal var() sources on separate longhands are not a pending shorthand:
    // substitution must validate each longhand independently on a round trip.
    if(parts.some(part=>parseCSSComponentValues(part.value)?.pending))return null;
    return {value:serializeAlignment(...parts.map(part=>part.value)),important:parts[0].important};
  }
  if(gridPlacementLonghands(name))return {value:serializeGridPlacement(parts.map(part=>part.value)),important:parts[0].important};
  if(name==='outline'||name==='text-decoration') {
    if(parts.some(part=>parseCSSComponentValues(part.value)?.pending))return null;
    const serialize = name==='outline' ? serializeOutline : serializeDecoration;
    return {value:serialize(parts.map(part=>part.value)),important:parts[0].important};
  }
  if(ruleLonghands(name)) {
    if(parts.some(part=>parseCSSComponentValues(part.value)?.pending))return null;
    const value=serializeRule(name,parts.map(part=>part.value));
    return value===null?null:{value,important:parts[0].important};
  }
  if(flowShorthands.has(name)) {
    const value=serializeFlow(name,parts.map(part=>part.value));
    return value?{value,important:parts[0].important}:null;
  }
  if(timelineShorthands.has(name)) {
    if(parts.some(part=>parseCSSComponentValues(part.value)?.pending))return null;
    const value=serializeTimeline(name,parts.map(part=>part.value));
    return value?{value,important:parts[0].important}:null;
  }
  if(scrollShorthands.has(name)||gapLonghands(name)||marginLonghands(name)||paddingLonghands(name)||insetLonghands(name)){
    // Independent substitutions can each expand to several tokens. Joining
    // them into a shorthand would change which declarations remain valid.
    if(parts.some(part=>part.value.includes('(')&&parseCSSComponentValues(part.value)?.pending))return null;
    return {value:compressMargin(parts.map(part=>part.value)),important:parts[0].important};
  }
  if(backgroundLonghands(name))return serializeBackground(this.properties,name);
  return get.call(this,name);
};

CSSPropertyManager.prototype.remove=function(name) {
  if(name==='all')return removeResetProperties(this);
  if(pageBreakAliases.has(name))return remove.call(this,pageBreakAliases.get(name));
  name=name==='font-width'?'font-stretch':gapProperty(name);
  if(name==='font'){
    for(const key of fontResets.keys())remove.call(this,key);
  }
  const logicalBorder = /^border-(block|inline)(-|$)/.test(name) && longhands(name)?.length > 1;
  if (logicalBorder || name==='list-style' || name==='flex' || name==='text-decoration' || radiusSides.has(name) || flowShorthands.has(name) || ruleLonghands(name)?.length>1 || timelineShorthands.has(name) || scrollShorthands.has(name) || name==='animation' || name==='transition' || name==='mask' || name==='-webkit-text-stroke' ||
      /^border-(top|right|bottom|left)$/.test(name) || alignmentLonghands(name)?.length>1 ||
      gapLonghands(name)?.length>1 || gridShorthandLonghands(name) || gridPlacementLonghands(name)?.length>1 || marginLonghands(name)?.length>1 ||
      paddingLonghands(name)?.length>1 || insetLonghands(name)?.length>1) {
    for(const longhand of longhands(name))remove.call(this,longhand);
    return;
  }
  return remove.call(this,name);
};

function declarations(manager,names=Object.keys(manager.properties)) {
  const entries=[];
  let previous=-Infinity,ordered=true;
  for(let index=0;index<names.length;index++) {
    const name=names[index],property=manager.properties[name];
    const order=property.declarationOrder??index;
    if(order<previous)ordered=false;
    previous=order;
    entries.push({name,property,index,order});
  }
  return ordered?entries:entries.sort((a,b)=>a.order-b.order||a.index-b.index);
}
// Any member can come first in declaration order. Keep the candidates for
// each longhand in priority order so serialization can stop at the first fit.
function shorthandIndex() {
  const index=new Map();
  const priority=[
    'grid','grid-template',
    'font','list-style','flex','mask','animation','transition','-webkit-text-stroke','place-content','place-items','place-self','gap','grid-area','grid-row','grid-column',
    ...timelineShorthands.keys(),...scrollShorthands.keys(),...flowShorthands.keys(),...ruleShorthands,
    'inset','inset-block','inset-inline','margin','margin-block','margin-inline',
    'padding','padding-block','padding-inline','background','background-position',
    'border-block','border-inline','border-block-start','border-block-end','border-inline-start','border-inline-end',
    'border-block-width','border-block-style','border-block-color','border-inline-width','border-inline-style','border-inline-color',
    'text-decoration','outline','border','border-width','border-style','border-color',
    'border-top','border-right','border-bottom','border-left','overflow','border-radius',...radiusSides.keys(),'border-image',
  ];
  for(const name of priority) {
    let names=longhands(name);
    const vendorExpansion=!names && name!=='overflow';
    if(name==='overflow')names=['overflow-x','overflow-y'];
    if(vendorExpansion) {
      const probe=new CSSPropertyManager();
      set.call(probe,name,'initial',false);
      names=Object.keys(probe.properties);
    }
    if(names.length<2)continue;
    const physical=name==='border'||physicalSide.test(name)||physicalAxis.test(name);
    const family={name,keys:new Set(names),vendorExpansion,physical};
    for(const key of family.keys) {
      if(!index.has(key))index.set(key,[]);
      index.get(key).push(family);
    }
  }
  return index;
}
// Each property occurs once. A run with the right length, members and
// priority is complete, without moving anything past all or a logical alias.
function coversRun(entries,start,keys,used) {
  const end=start+keys.size;
  if(end>entries.length)return false;
  const important=Boolean(entries[start].property.important);
  for(let i=start+1;i<end;i++) {
    const {name,property}=entries[i];
    if(!keys.has(name)||used?.has(name)||Boolean(property.important)!==important)return false;
  }
  return true;
}
// CSSOM prefers border-width/style/color over the three-part side
// shorthands. An override can split them across the other sides and image
// resets. Never reorder a physical edge across a logical one or all.
function coversSplitBorder(entries,start,keys,used,properties) {
  if(start+keys.size>entries.length)return false;
  for(const name of keys)if(!properties[name]||used?.has(name))return false;
  const important=Boolean(entries[start].property.important);
  let needed=keys.size-1;
  for(let i=start+1;i<entries.length;i++) {
    const {name,property}=entries[i];
    if(keys.has(name)) {
      if(Boolean(property.important)!==important)return false;
      if(!--needed)return true;
    }else if(name==='all'||name.startsWith('border-inline-')||name.startsWith('border-block-'))return false;
  }
  return false;
}
let familiesByLonghand;
function ruleText(name,property) {
  return `${name==='font-stretch'?'font-width':name}: ${property.value}${property.important?' !important':''};`;
}
function serialize(manager,entries,snapshot) {
  const rules=[];
  if(manager.properties.all&&manager.get('all'))
    entries=entries.filter(({name})=>name==='all'||!resetApplies(name));
  familiesByLonghand??=shorthandIndex();
  let used;
  for(let index=0;index<entries.length;index++) {
    let {name,property}=entries[index];
    if(used?.has(name))continue;
    const candidates=familiesByLonghand.get(name);
    // Only a standalone declaration can be replaced without rechecking
    // the adjacent shorthand runs. An all reset can hide other properties.
    if(!candidates&&!manager.properties.all)snapshot[entries[index].index].slot=rules.length;
    if(candidates)for(const family of candidates) {
      if(family.vendorExpansion && Object.hasOwn(manager.properties,family.name))continue;
      const run=coversRun(entries,index,family.keys,used);
      if(!run&&(!family.physical||!coversSplitBorder(entries,index,family.keys,used,manager.properties)))continue;
      const value=manager.get(family.name);
      if(!value)continue;
      name=family.name;
      property=value;
      if(run)index+=family.keys.size-1;
      else {
        used??=new Set();
        for(const key of family.keys)used.add(key);
      }
      break;
    }
    rules.push(ruleText(name,property));
  }
  return rules;
}
// Keep only the latest serialization per manager. Check the actual records,
// rather than invalidating only in set(): shorthand adapters and cloned
// managers also edit records directly. Check insertion order and the values
// used by the serializer before allocating and sorting declaration records.
function reuseSerialization(manager,cached,properties,names,defined) {
  let changed=-1;
  if(cached.entries.length!==names.length||cached.defined.length!==defined.length)return false;
  for(let i=0;i<defined.length;i++)if(cached.defined[i]!==defined[i])return false;
  for(let i=0;i<names.length;i++) {
    const name=names[i],property=properties[name],old=cached.entries[i];
    if(property.value!==old.value) {
      if(old.slot<0||changed!==-1)return false;
      changed=i;
    }
    if(name!==old.name||property.important!==old.important||
      property.declarationOrder!==old.declarationOrder||property.pendingBorder!==old.pendingBorder||
      property.systemFont!==old.systemFont||property.borderSource!==old.borderSource||property.overflowSource!==old.overflowSource)return false;
  }
  if(changed===-1)return cached.text;
  // The immutable snapshot can be shared by cssText templates and their
  // clones. Copy just the changed record and the two arrays of references.
  const old=cached.entries[changed],property=properties[old.name];
  const rules=cached.rules.with(old.slot,ruleText(old.name,property));
  const entries=cached.entries.with(changed,{...old,value:property.value});
  const text=rules.join(' ');
  serializedManagers.set(manager,{text,defined,entries,rules});
  return text;
}
CSSPropertyManager.prototype.toString=function() {
  const names=Object.keys(this.properties),cached=serializedManagers.get(this);
  let defined;
  if(cached) {
    defined=Object.keys(this.definedPropertyNames);
    const text=reuseSerialization(this,cached,this.properties,names,defined);
    if(text!==false)return text;
  }
  // Preserve the established serializer for declarations outside these families.
  if(!this.properties.all && !Object.hasOwn(this.properties,"overflow-x") &&
    !names.some(name=>name==='font-stretch'||gridShorthandMember(name)||flowMembers.has(name)||longhands(name)))return toString.call(this);
  const entries=names.map(name=>{
    const {value,important,declarationOrder,pendingBorder,borderSource,overflowSource,systemFont}=this.properties[name];
    return {name,value,important,declarationOrder,pendingBorder,borderSource,overflowSource,systemFont,slot:-1};
  });
  const rules=serialize(this,declarations(this,names),entries),text=rules.join(' ');
  serializedManagers.set(this,{text,defined:defined??Object.keys(this.definedPropertyNames),entries,rules});
  return text;
};

// One complete snapshot, not independent border/overflow index spaces. It is
// internal data only: pending longhand getters still expose the empty string.
export function pendingBorderDeclarations(style) {
  const cache=style?.[S.cache],element=style?.[S.element],manager=cache?.propertyManager;
  if(!manager||!isCSSOMPublishedManager(manager)||element&&cache.attributeValue!==(element.getAttributeNS(null,'style')??'')||!pending(manager))return null;
  return declarations(manager).map(({name,property},declarationIndex)=>({name,
    value:property.borderSource??property.overflowSource??property.value,
    important:Boolean(property.important),pendingBorder:property.pendingBorder,
    pendingOverflow:Boolean(property.overflowSource),declarationIndex}));
}
export function inlinePendingBorder(element) {return pendingBorderDeclarations(element?.[S.style]);}
export function restoreBorderDeclarations(map,snapshot) {return snapshot?new Map(snapshot.map(declaration=>[declaration.name,{...declaration}])):map;}
const sheetSnapshots=new WeakMap();
export function borderSheetSource(text,snapshots) {
  if(!snapshots.size)return text;
  const source=typeof text==='object'?text:Object.freeze({toString:()=>text});
  sheetSnapshots.set(source,snapshots);return source;
}
export function borderSheetSnapshots(source) {return typeof source==='object'&&source!==null?sheetSnapshots.get(source):undefined;}
