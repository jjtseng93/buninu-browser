import CSSPropertySetParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/parsers/CSSPropertySetParser.ts';
import CSSPropertyGetParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/parsers/CSSPropertyGetParser.ts';
import {BACKGROUND_DEFAULTS,expandBackgroundValue,serializeBackground} from '../style/background-values.js';
import {systemColor} from '../style/system-colors.js';
// Foreground and background use the same two-color grammar. Leave the
// branch choice until computed-value time, after color-scheme is known.
const setColor=CSSPropertySetParser.getColor;
CSSPropertySetParser.getColor=function(value,important) {
  if(systemColor(value))return {color:{value:value.toLowerCase(),important}};
  if(!/^light-dark\(/i.test(value))return setColor.call(this,value,important);
  const parts=expandBackgroundValue('background-color',value);
  return parts?{color:{value:parts[0].value,important}}:null;
};
for(const name of ['background','background-position',...Object.keys(BACKGROUND_DEFAULTS)]) {
  const method=`get${name.replace(/(^|-)([a-z])/g,(_,dash,c)=>c.toUpperCase())}`;
  CSSPropertySetParser[method]=function(value,important) {
    const parts=expandBackgroundValue(name,value);
    return parts===null?null:Object.fromEntries(parts.map(part=>[part.name,{value:part.value,important}]));
  };
}
CSSPropertyGetParser.getBackground=properties=>serializeBackground(properties);
CSSPropertyGetParser.getBackgroundPosition=properties=>serializeBackground(properties,'background-position');
