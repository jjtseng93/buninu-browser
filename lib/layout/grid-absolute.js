// CSS Grid §9. Out-of-flow descendants may use existing grid lines,
// including the implicit grid. They never create or size tracks.
function lineIndex(line, axis, areas, end) {
  if (!line || line === 'auto' || line.span) return null;
  const {explicit, names, key} = axis;
  if (line.name) {
    const named = areas?.areas?.[line.name];
    if (named && !line.line) return named[end ? key+'End' : key];
    const suffix = /^(.*)-(start|end)$/.exec(line.name);
    const area = suffix && areas?.areas?.[suffix[1]];
    if (area && !line.line) return area[suffix[2] === 'end' ? key+'End' : key];
    const fromEnd = line.line < 0;
    let count = Math.abs(line.line ?? 1);
    for (let i = 0; i <= explicit; i++) {
      const index = fromEnd ? explicit-i : i;
      if (names[index]?.includes(line.name) && !--count) return index;
    }
    return fromEnd ? -count : explicit+count;
  }
  return line.line > 0 ? line.line-1 : explicit+1+line.line;
}

function edges(axis, start, end, areas, low, size) {
  let first = lineIndex(start, axis, areas, false);
  let last = lineIndex(end, axis, areas, true);
  if (first != null && last != null) {
    if (first === last) last = null;
    else if (first > last) [first,last] = [last,first];
  }
  if (first != null && end?.span) last = first + end.span;
  if (last != null && start?.span) first = last - start.span;
  const {sizes,starts,reverse,origin,offset=0,between=0} = axis;
  if (!sizes.length) return [low,size];
  // A gutter belongs to neither adjacent track. Each line therefore
  // supplies a different edge for the start and end of a grid area.
  const at = (line, trailing, fallback) => {
    if (line == null) return fallback;
    line += axis.start ?? 0;
    if (line < 0 || line > sizes.length) return fallback;
    const after = line === sizes.length || (trailing && line > 0);
    const index = after ? line-1 : line;
    const distance = starts[index]+offset+(axis.ordinals?.[index] ?? index)*between+(after ? sizes[index] : 0);
    return origin+(reverse ? -distance : distance);
  };
  const a = at(first,false,reverse ? low+size : low);
  const b = at(last,true,reverse ? low : low+size);
  return reverse ? [b,Math.max(0,a-b)] : [a,Math.max(0,b-a)];
}

export function absoluteGridArea(grid, style, block) {
  const [x,width] = edges(grid.columns,grid.vertical?style.gridRowStart:style.gridColumnStart,
    grid.vertical?style.gridRowEnd:style.gridColumnEnd,grid.areas,block.x,block.width);
  const [y,height] = edges(grid.rows,grid.vertical?style.gridColumnStart:style.gridRowStart,
    grid.vertical?style.gridColumnEnd:style.gridRowEnd,grid.areas,block.y,block.height);
  return {x,y,width,height};
}
