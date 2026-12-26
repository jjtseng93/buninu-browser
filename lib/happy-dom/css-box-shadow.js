import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import CSSPropertyList from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSPropertyList.ts';
import {normalizeBoxShadow,shadowLonghands} from '../style/box-shadow-values.js';

for(const [name,part] of shadowLonghands){
  const idl='boxShadow'+part[0].toUpperCase()+part.slice(1);
  CSSPropertyList.kebabCase[name]=idl;
  CSSPropertyList.camelCase[idl]=name;
}

const set = CSSPropertyManager.prototype.set;
CSSPropertyManager.prototype.set = function(name, value, important) {
  const normalized = value === null ? undefined : normalizeBoxShadow(name, value);
  if (normalized === null) return [];
  return set.call(this, normalized === undefined ? name : name.toLowerCase(),
    normalized === undefined ? value : normalized, important);
};
