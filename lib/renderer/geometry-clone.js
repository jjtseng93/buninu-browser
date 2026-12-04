// Host-only bridge for IndexedDB. The factories read their private brands and
// slots; no author property, constructor, prototype or toJSON is consulted.
// Keep this module free of renderer/DOM imports so storage code never creates
// a realm just to interpret stored values.
export function geometryCloneAdapter(geometry,matrices){
  return {
    snapshot(value){return geometry.snapshot(value)??(matrices.isMatrix(value)?matrices.snapshot(value):null);},
    hydrate(target,record){
      if(record.kind==='DOMMatrix'||record.kind==='DOMMatrixReadOnly'){
        let values=record.values;
        if(record.is2D){
          const [a,b,c,d,e,f]=values;
          values=[a,b,0,0,c,d,0,0,0,0,1,0,e,f,0,1];
        }
        return matrices.hydrate(target,record.kind,values,record.is2D);
      }
      return geometry.hydrate(target,record.kind,record.values);
    },
  };
}
