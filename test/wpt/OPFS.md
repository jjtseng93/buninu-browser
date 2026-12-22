# Origin private file system WPT results

Browser `07f730c3` ran on native Termux arm64 with Bun 1.5.0-canary.1
(`086e1593d`) on 2026-12-23. Each URL used a separate browser process
through [official-case.js](official-case.js), with the normal SES sandbox.
A page passes only when the harness completes successfully and every
reported subtest passes.

| Selection | Pages passed | Subtests passed |
| --- | ---: | ---: |
| Pinned WPT, `/fs/` before the changes at browser `b955697f` | 71/102 | 900/1116 |
| Pinned WPT, `/fs/` first run after the changes | 97/102 | 1106/1110 |
| Pinned WPT, `/fs/` including one isolated retry | 98/102 | 1117/1121 |
| Pinned WPT, related cases | 10/11 | 162/164 |
| Updated `/fs/`, regular | 90/90 | 922/922 |
| Updated `/fs/`, tentative | 13/13 | 201/201 |
| Updated related cases | 13/13 | 201/201 |

The first two pinned runs had three and one harness errors respectively,
so their subtest counts differ. The retry of
`FileSystemBaseHandle-getUniqueId.https.any.worker.html` passed all
11 subtests in 1.3 seconds.

## Reproduce the pinned selection

Use WPT `f6789b0b5c0034ab9a7c87c9f651bf135719015d`, the corresponding
manifest and the [official server setup](README.md#complete-testharness-run-with-the-official-server).

```sh
bun test/wpt/official.js --manifest=../wpt-run/MANIFEST.json \
  --directory=fs --timeout=20000 --long-timeout=75000 --jobs=2 \
  --output=../wpt-run/opfs.json
bun test/wpt/official.js --manifest=../wpt-run/MANIFEST.json \
  --cases=test/wpt/opfs-related-cases.json --timeout=20000 --long-timeout=75000 \
  --jobs=1 --output=../wpt-run/opfs-related.json
```

The pinned suite has two issues.

- Four realms run the same `createWritable()` case. In
  `fs/script-tests/FileSystemWritableFileStream.js`, the helpers
  `createDirectory(name, parent)` and `createEmptyFile(name, parent)`
  receive an extra leading test argument. This makes a string the parent.
  Chromium 156.0.8078.79 reproduced all four failures. Both engines passed
  the four updated pages.
- The pinned `file-system-access/opaque-origin.https.window.js` expects
  `FileSystemDirectoryHandle` to be absent in a secure parent's data iframe.
  The pinned `fs/opaque-origin.https.window.js` expects it to be present.
  Both updated tests expect it to be present. The local Chromium 156 build
  still hides the interface and fails that assertion in `/fs/`. Buninu exposes
  it while retaining the opaque origin, so directory access rejects with
  `SecurityError`.

## Updated selection

The second server used the pinned WPT resources with the unmodified
`fs/` and `file-system-access/` directories from WPT
`d7752c34647e9419771b850f5c9f45a2e02eea4b` mounted at their usual paths.
Each file was checked against its upstream Git blob ID. The run used one
case at a time with 20 s and 75 s budgets. The updated manifest adds a
worker test for bucket quotas under `fs/`. For related coverage use the
[pinned list](opfs-related-cases.json) plus both of these URLs.

- `/file-system-access/showPicker-cross-origin.https.window.html`
- `/file-system-access/showPicker-insecure-context.window.html`

All 116 URLs and 1,324 subtests passed in one run with no harness, network
or automation errors. This covers OPFS and the listed related APIs.
The two BiDi tests selecting actual host files and directories
(`showOpenFilePicker.https.sub.html` and `showDirectoryPicker.https.sub.html`)
are outside this selection. The headless picker methods validate arguments
and permissions, then return `AbortError` when there is no selection.
They grant no host filesystem handles.

## Application check

Two fresh Termux profiles ran unkernel with the default sandbox and
`BUNINU_IDLE_PRIORITY=1`. The guest wrote a marker to `/data` on IndexedDB
and ran `sync` before choosing **Migrate**. Both guests booted on three
CPUs and read the marker from the OPFS disk.

| Mode | Copied blocks | OPFS files | Copy time reported by the page |
| --- | ---: | ---: | ---: |
| Volatile | 631 | 14 | 1.57 s |
| `BUNINU_PERSISTENT=1` | 634 | 14 | 2.12 s |

The volatile run left its profile directory absent. The persistent guest
overwrote the marker after migration and ran `sync` again. After a full
browser restart the guest mounted OPFS directly and read the second value.
These are functional checks with different data sets.
