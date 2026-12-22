# IndexedDB backing-store compatibility

`SQLiteIDBStore` uses SQLite `PRAGMA user_version` for the browser's storage
format. This is independent of the version passed to `indexedDB.open()`.

Storage format 6 reads format-1 through format-5 value envelopes without
rewriting records. Ordinary values remain compact format 1. Geometry-only
records use format 2 and ImageData records format 3. FileList adds format 4,
with a private file table and neutral placeholders. Only a graph containing
FileList needs a second traversal to replace placeholders with the receiving
realm's indexed Proxy objects. Map keys, Set entries, cycles and Error causes
retain list identity. File entries use the same native clone graph as files
outside the list, preserving File identity as required by File API
sub-serialization. No file path is captured or opened during restoration.

ImageData stores independent 8-bit pixel bytes, dimensions and color space.
Float pixel formats and general structuredClone/postMessage support remain
separate work. Format 5 adds RTCCertificate records. The controller generates
self-signed certificates and wraps the private key with an AES-GCM profile key,
binding the origin, partition, expiry, algorithm and certificate. Only the
controller can unwrap it. Volatile storage keeps its wrapping key in memory.
The certificate API supports ECDSA P-256 and RSA 2048 with SHA-256. Peer
transport is still unavailable. Ordinary values incur no extra table or traversal.

Format 6 adds origin-private file and directory handles. The stored locator
contains the origin, bucket identity, entry kind and virtual path. File data
lives separately in the controller's `buckets/file-system.sqlite` or
`buckets/<uuid>/file-system.sqlite` under the IndexedDB directory. The
receiving context supplies its own authorized endpoint and partition. An old
handle cannot access a newly created bucket with the same name. Closing a
writable stream publishes its contents atomically. An existing handle reads
the latest committed contents while a stored File retains its snapshot.
Each file is limited to 64 MiB. No page-supplied name is used as a host
filesystem path.

Dedicated workers in secure contexts can open synchronous handles regardless
of cross-origin isolation. Exclusive default-bucket writes are buffered until
flush, close or history suspension. An active observer also triggers publication
of matching writes. Shared writers and named buckets commit each mutation in
the controller so concurrent readers see it and quota failures reach the caller.
Directory moves update the subtree and parent index in one transaction.
An incompatible lock can evict a suspended history entry. Active documents
retain their locks. Access via a first-party storage grant is scoped to its
permission lifetime and cannot be persisted as an ordinary locator.

Web Crypto keys use Bun's native structured clone and serializer with the
original key usages and extractability. Bun 1.5.0-canary.1 (086e1593d)
can clone a non-extractable AES-GCM key in memory but rejects its persistent
serialization with DataCloneError. That error uses the calling page's realm.
The browser never changes extractability or stores a plain object in its place.

Request results, cursor values and IDBRecord values deserialize on first access.
A successful read can throw DataCloneError from its value getter if the
receiving realm does not expose the stored interface. A Worker can still read
the keys or other records, and a Window can read the certificate later.

Opening a format-1 through format-5 database acquires an immediate SQLite transaction,
checks the required tables/columns and metadata row, verifies the storage
identity, then updates the compatibility marker to 6. Schema creation, identity
initialization and the marker update commit together; an error rolls them back
together. The page's database version, keys, values and indexes remain unchanged.
Unsupported versions are rejected; each new backing-store transaction also
checks that its connection still sees format 6. The migration performs structural
checks, not a full SQLite integrity scan or deserialization of every old record.

Older builds reject newly opened format-6 databases and format-6 envelopes. A
format-2/3/4/5 connection's transaction guard also rejects the newer marker before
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

## Transaction scheduling

The renderer sends consecutive, already serialized `add()` and `put()`
requests together, up to 32 writes and 256 KiB of encoded keys and values.
Larger records travel alone. Reads and schema operations end a batch.
The controller authorizes each write on its transaction and stops at the
first error. Results stay pending until the corresponding request task runs.
An error listener can cancel the error and allow the remaining requests to
proceed. Aborting discards undelivered results and rolls back the transaction.

Window and Worker both use an immediate task for each transaction event.
Listener microtasks and transaction cleanup still run between events.
Connection notifications use the normal task queue to preserve ordering
with timers created by upgrade completion and abort listeners.

Private `:memory:` databases allow overlapping readonly transactions and readers
whose object-store scopes do not overlap an earlier writer. Conflicts include
earlier waiting transactions, so a later reader cannot overtake a waiting writer
for its store. Writers remain globally serialized; versionchange is exclusive.

The sole in-process coordinator owns the SQLite connection. Logical readers
observe immutable scopes while a disjoint writer runs, allowing the physical SQL
transaction to restart without copying records or changing their observable
snapshot. Each operation checks its logical mode and scope: sharing a physical
write transaction never grants a reader write access. Aborting a reader cannot
roll back another transaction's writer. A failed SQL restart or uncertain rollback
closes the queue; a writer already committed successfully remains successful.
The ordinary single-transaction path skips conflict scans and round-robin work.

Persisted databases use independent readonly WAL snapshots with the same scope
ordering, while one writer uses the primary connection. Each reader verifies
the storage identity, format and database version inside its snapshot; a writer
commit never restarts an active reader. SQLite versions without the required
WAL fixes, or stores where WAL is unavailable, retain the single-connection FIFO
fallback. Identity and I/O errors remain errors rather than selecting that fallback.
Cross-browser-process connection/versionchange coordination also remains pending.

When an auxiliary page enters the back/forward cache, the renderer waits for
any active transactions, including work started by pagehide listeners, to
finish before suspension. It gives up caching after one second of pending
work. An upgrade or deletion that would block on a cached open database
evicts the suspended renderer and releases its connections. Returning to
an evicted entry reloads the page.

## Embedded documents and storage access

A cross-site ancestor keeps the normal IndexedDB factory partitioned, even
when the innermost document has the top document's origin. In a secure
document, `requestStorageAccess({indexedDB:true})` returns a separate
factory on the handle. In a partitioned context this requires an explicit
controller grant for the requesting origin and top-level origin. A sandbox
or Permissions Policy restriction can still deny access. The controller
checks the committed document and grant on every first-party request.
Revoking the grant retires that channel and its handles. A new grant does
not reactivate the old objects. An opaque or credentialless document cannot
obtain a first-party handle.
