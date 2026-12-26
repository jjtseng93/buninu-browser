// Layout runs index the collapsed stream. Build the reverse mapping only
// for text where whitespace disappeared and a client actually needs a
// DOM boundary (hit testing, range queries or selection painting).
const tables=new WeakMap();
function table(mapping) {
  let offsets=tables.get(mapping);
  if(offsets)return offsets;
  const {source,skip,base}=mapping;
  offsets=new Uint32Array(mapping.length+1);
  const whitespace=/[\t\n\f\r ]+/g;
  let read=0,write=0,match;
  while((match=whitespace.exec(source))){
    while(read<match.index)offsets[write++]=base+read++;
    if(read!==0||!skip)offsets[write++]=base+read;
    read=whitespace.lastIndex;
  }
  while(read<=source.length)offsets[write++]=base+read++;
  tables.set(mapping,offsets);
  return offsets;
}

export function sourceOffset(run,offset) {
  const start=run.sourceStart??0;
  return run.collapsedSource?table(run.collapsedSource)[start-run.collapsedSource.base+offset]??start+offset:start+offset;
}

export function runOffset(run,offset) {
  const start=run.sourceStart??0;
  if(!run.collapsedSource)return offset-start;
  const values=table(run.collapsedSource);
  let lo=0,hi=values.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(values[mid]<offset)lo=mid+1;
    else hi=mid;
  }
  return lo+run.collapsedSource.base-start;
}
