import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// CharacterData and child-list edits affect only endpoints at particular
// nodes. A weak index avoids walking the document's entire range registry.
const groups = new WeakMap(), records = new WeakMap();
const cleanup = new FinalizationRegistry(record => record.members.delete(record.ref));

export function indexPoint(point) {
  const node = point.node;
  let members = groups.get(node);
  if (!members) groups.set(node, members = new Set());
  let record = records.get(point);
  if (record?.members === members) return;
  if (record) {
    record.members.delete(record.ref);
    record.members = members;
  } else {
    record = {members, ref:new WeakRef(point)};
    records.set(point, record);
    cleanup.register(point, record);
  }
  members.add(record.ref);
}

export function changeDataPoints(node, start, count, added) {
  const members = groups.get(node);
  if (!members) return;
  const end = start + count;
  for (const ref of members) {
    const point = ref.deref();
    if (point?.node !== node) members.delete(ref);
    else if (point.offset > start)
      point.offset = point.offset <= end ? start : point.offset + added - count;
  }
}

export function splitTextPoints(node, offset, next) {
  const parent = node[S.parentNode];
  if (!parent) return;
  const siblings = groups.get(parent);
  if (siblings?.size) {
    const at = parent[S.nodeArray].indexOf(next);
    for (const ref of siblings) {
      const point = ref.deref();
      if (point?.node !== parent) siblings.delete(ref);
      else if (point.offset >= at) point.offset++;
    }
  }
  const members = groups.get(node);
  if (!members) return;
  for (const ref of members) {
    const point = ref.deref();
    if (point?.node !== node) members.delete(ref);
    else if (point.offset > offset) {
      point.node = next;
      point.offset -= offset;
      indexPoint(point);
    }
  }
}
