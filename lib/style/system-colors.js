// A stable headless palette. The host UI need not expose its theme or
// preferences, and inherited colors have already been resolved to sRGB.
const light=new Map(), dark=new Map();
for (const [names,day,night=day] of [
  ['accentcolor','#0075ff'],
  ['activetext','#ff0000'],
  ['linktext','#0000ee','#9e9eff'],
  ['visitedtext','#551a8b','#d0adf0'],
  ['highlight','rgba(0, 65, 198, 0.8)','#99c8ff'],
  ['selecteditem','#1967d2','#99c8ff'],
  ['mark','#ffff00'],
  ['marktext','#000000'],
  ['accentcolortext','#ffffff'],
  ['highlighttext','#ffffff','#121212'],
  ['buttonborder buttontext canvastext fieldtext activeborder captiontext inactiveborder infotext menutext threeddarkshadow threedhighlight threedlightshadow threedshadow windowframe windowtext','#000000','#ffffff'],
  ['canvas activecaption appworkspace background inactivecaption infobackground menu scrollbar window','#ffffff','#121212'],
  ['field selecteditemtext','#ffffff','#3b3b3b'],
  ['buttonface buttonhighlight buttonshadow threedface','#efefef','#6b6b6b'],
  ['graytext inactivecaptiontext','#808080'],
]) {
  for (const name of names.split(' ')) {
    light.set(name,day);
    dark.set(name,night);
  }
}

export function systemColor(value,scheme) {
  if (typeof value!=='string' || value.length>20 || !/^[a-z]+$/i.test(value)) return undefined;
  return (scheme==='dark' ? dark : light).get(value.toLowerCase());
}
