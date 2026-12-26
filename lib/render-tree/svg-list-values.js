// Strict, contiguous scanning for reflected number/point lists and shapes.
// A non-number invalidates the list. An unmatched final x is discarded.
const number=/[\t\n\r ]*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[\t\n\r ]*(,?)[\t\n\r ]*/y;
export function svgListNumbers(text,pairs=false) {
  const values=[];
  if(!text)return values;
  number.lastIndex=0;
  while(number.lastIndex<text.length){
    const match=number.exec(text);
    if(!match)return [];
    const value=Math.fround(Number(match[1]));
    if(!Number.isFinite(value))return [];
    values.push(value);
    if(number.lastIndex===text.length&&match[2]&&!(pairs&&values.length%2))return [];
  }
  if(pairs&&values.length%2)values.pop();
  return values;
}
