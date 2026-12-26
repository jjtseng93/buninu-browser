import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import {normalizeShapeValue} from '../style/shape-values.js';

const set = CSSPropertyManager.prototype.set;
CSSPropertyManager.prototype.set = function(name,value,important) {
  if (value!==null && /^(?:shape-|clip-path$)/i.test(name)) {
    const key = name.toLowerCase(), normalized = normalizeShapeValue(key,value);
    if (normalized===null) return [];
    if (normalized!==undefined) return set.call(this,key,normalized,important);
  }
  return set.call(this,name,value,important);
};
