# IndexedDB backing-store compatibility

`SQLiteIDBStore` uses SQLite `PRAGMA user_version` for the browser's storage
format. This is independent of the version passed to `indexedDB.open()`.

Storage format 3 reads existing format-1 and format-2 value envelopes without
rewriting records. Geometry still uses format 2. ImageData uses format 3 and
stores independent 8-bit pixel bytes, dimensions and color space. Ordinary
values remain compact format 1; geometry-only values do not acquire an empty
image table. The database carries marker 3 because any later write may store an
ImageData. Float pixel formats and general structuredClone/postMessage support
remain separate work.

Opening a format-1 or format-2 database acquires an immediate SQLite transaction,
checks the required tables/columns and metadata row, verifies the storage
identity, then updates the compatibility marker to 3. Schema creation, identity
initialization and the marker update commit together; an error rolls them back
together. The page's database version, keys, values and indexes remain unchanged.
Unsupported versions are rejected; each new backing-store transaction also
checks that its connection still sees format 3. The migration performs structural
checks, not a full SQLite integrity scan or deserialization of every old record.

Older builds reject newly opened format-3 databases and format-3 envelopes. A
format-2 connection's transaction guard also rejects the newer marker before
subsequent work. **Close older browser processes before upgrading a profile.**
The oldest format-1 implementation does not have that guard; SQLite locking
cannot retroactively add it. The in-process coordinator still does not coordinate
separate browser processes. Changing the marker back is not a supported downgrade.

The value codec retains Bun's native structured clone and JSC serialization.
Geometry uses empty placeholders and a side table within the same cloned graph,
so repeated references, cycles, Map keys, Set entries and Error causes keep their
identity. Only private platform slots are captured; author getters, `toJSON`,
prototype changes and extra properties do not control geometry serialization.

Host key-path evaluation and index rebuilding use neutral placeholders, never
geometry coordinates or wire metadata. Only the receiving Window or Worker
hydrates the validated placeholders with its trusted geometry factories, before
Blob/File exposure. Generated inline keys are injected after reading, preserving
the restored brand. Like other extra properties on a serializable platform
object, an injected key is not copied by a subsequent geometry serialization;
put the geometry inside an ordinary object when that key must be retained.

This adds one SQLite version query per transaction and bounded brand lookups
while visiting candidate objects. It does not add a second graph clone or a
per-CRUD deserialize. Performance checks should cover ordinary values and
transactions as well as the new geometry path.

ImageData uses its own side table in the same graph. Repeated image references
retain identity, including Map/Set entries and Error causes. Its pixel array is
copied when that image is visited, independently of any separate reference to the
original array or its buffer. Later author getters cannot change that snapshot.
Deserialization validates all side tables before hydrating any target; only the
receiving trusted factory installs private slots/prototypes. Host indexing sees
neutral image placeholders, as it does for geometry. Detached images are rejected.

Workers currently inherit their parent's ImageData and OffscreenCanvas factory.
IDB restores through that captured factory too, preserving their existing
instanceof relationship. This does not claim independent Worker interface realms.
Canvas readback still shares the array it already owns; storage-specific pixel
copying happens only on the IDB path.
