import * as S from '../../vendor/happy-dom/packages/happy-dom/src/PropertySymbol.ts';

// CharacterData and child-list edits affect only endpoints at particular
// nodes. A weak index avoids walking the document's entire range registry.
const groups = new WeakMap(), records = new WeakMap();
const cleanup = new FinalizationRegistry(record => record.members.delete(record.ref));
const branches = new WeakSet();
function mark(node) {
  while (node && !branches.has(node)) {
    branches.add(node);
    node = node[S.parentNode];
  }
}

export function indexPoint(point) {
  const node = point.node;
  let members = groups.get(node);
  if (!members) groups.set(node, members = new Set());
  let record = records.get(point);
  if (record?.members === members) return;
  mark(node);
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

// Appending cannot move the parent's existing offsets. A newly connected
// subtree may itself already have live boundaries, including detached ones.
export function rangeSubtreeAttached(node) {
  if (branches.has(node)) mark(node[S.parentNode]);
}

export function insertedChildPoints(node) {
  const parent = node[S.parentNode];
  if (!parent) return;
  rangeSubtreeAttached(node);
  const members = groups.get(parent);
  if (!members?.size) return;
  const index = parent[S.nodeArray].indexOf(node);
  for (const ref of members) {
    const point = ref.deref();
    if (point?.node !== parent) members.delete(ref);
    else if (point.offset > index) point.offset++;
  }
}

export function removedChildPoints(parent, node) {
  const siblings = groups.get(parent);
  if (!siblings?.size && !branches.has(node)) return;
  const index = parent[S.nodeArray].indexOf(node);
  if (index < 0) return;
  if (siblings) for (const ref of siblings) {
    const point = ref.deref();
    if (point?.node !== parent) siblings.delete(ref);
    else if (point.offset > index) point.offset--;
  }
  if (!branches.has(node)) return;
  // Follow only marked paths, stopping at ordinary tree boundaries. A
  // range in a shadow tree survives removal of the host in its own tree.
  const pending = [node];
  while (pending.length) {
    const current = pending.pop(), members = groups.get(current);
    branches.delete(current);
    if (members) for (const ref of members) {
      const point = ref.deref();
      if (point?.node !== current) { members.delete(ref); continue; }
      point.node = parent;
      point.offset = index;
      indexPoint(point);
    }
    for (const child of current[S.nodeArray]) if (branches.has(child)) pending.push(child);
  }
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
      // Regular insertion already shifted points after this offset.
      else if (point.offset === at) point.offset++;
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
