# IndexedDB backing-store compatibility

`SQLiteIDBStore` uses SQLite `PRAGMA user_version` for the browser's storage
format. This is independent of the version passed to `indexedDB.open()`.

Storage format 2 reads existing format-1 value envelopes without rewriting
records. New geometry values use format-2 envelopes, which can preserve DOMPoint,
DOMPointReadOnly, DOMRect, DOMRectReadOnly, DOMMatrix and DOMMatrixReadOnly.
ImageData and other serializable platform interfaces are separate work.
Ordinary values continue to use compact format-1 envelopes without an empty
geometry table; the database still carries marker 2 because any later write
can introduce a geometry value.

Opening a format-1 database acquires an immediate SQLite transaction, checks the
required tables/columns and metadata row, verifies the storage identity, then
updates the compatibility marker to 2. Schema creation,
identity initialization and the marker update commit together; an error rolls
them back together. The page's database version, keys, values and indexes remain
unchanged. Unsupported versions are rejected; each new backing-store transaction
also checks that its connection still sees format 2.
The migration performs structural checks, not a full SQLite integrity scan or
a deserialization of every old record.

Older browser builds accept only markers 0 and 1, so they reject a newly opened
format-2 database. They also reject format-2 value envelopes. **Close older
browser processes before opening the same profile with a new build.** An older
process with a connection opened before the migration does not implement the new
per-transaction guard. SQLite locking cannot retroactively add that check, and
the in-process database coordinator does not coordinate separate browser
processes. Changing the marker back to 1 is not a supported downgrade.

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
