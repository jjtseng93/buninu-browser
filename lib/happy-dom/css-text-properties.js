import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import {normalizeTextWrapping, normalizeTextDecorationStyle, textWrappingProperty} from '../style/css-text-values.js';
import CSSPropertySetParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/parsers/CSSPropertySetParser.ts';

CSSPropertySetParser.getTextIndent=function(value,important){
  const normalized=normalizeTextWrapping('text-indent',value);
  return normalized===null?null:{'text-indent':{value:normalized,important}};
};
import CSSPropertyList from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSPropertyList.ts';

CSSPropertyList.kebabCase['text-align-all'] = 'textAlignAll';
CSSPropertyList.camelCase.textAlignAll = 'text-align-all';

const set = CSSPropertyManager.prototype.set;
CSSPropertyManager.prototype.set = function(name, value, important) {
  name = textWrappingProperty(name);
  let normalized = value === null||name==='text-indent' ? undefined : normalizeTextWrapping(name, value);
  if (normalized === undefined && value !== null) normalized = normalizeTextDecorationStyle(name, value);
  if (normalized === null) return [];
  return set.call(this, name, normalized === undefined ? value : normalized, important);
};
for (const method of ['get', 'remove']) {
  const original = CSSPropertyManager.prototype[method];
  CSSPropertyManager.prototype[method] = function(name, ...args) {
    return original.call(this, textWrappingProperty(name), ...args);
  };
}
