# Flea QML startup measurements

Run from native Termux, not inside proot. The application entry is
`file://.../flea-qml/ui/boot/shell.qml` in the sibling checkout. Measurements
include a fresh browser process; no persistent compiled-QML cache is used.
Do not run multiple benchmarks simultaneously.

## Headless renderer

```sh
bun test/manual-flea-startup.js --runs=3 --output="$TMPDIR/flea-headless-results"
```

Creates three temporary folders, checks their names and folder glyph through
CDP, and saves a PNG. Inspect the PNG: DOM text alone does not prove painting.
The timer ends when the CDP screenshot arrives, excluding terminal transport.
The 100ms polling interval and time spent awaiting a busy renderer affect the
observation; this is not an exact timestamp for the first painted pixel.
The 120-second watchdog belongs to the diagnostic, not browser startup policy.

## Casty and Kitty transport

```sh
bun test/manual-flea-casty-startup.js "$TMPDIR/flea-kitty-results"
bun test/manual-flea-casty-startup.js "$TMPDIR/flea-home-results" --path="$HOME"
```

Output directories must be empty. The default creates three temporary folders;
`--path` uses an existing directory and does not remove it during cleanup.
The test starts the sibling Casty checkout with `CASTY_BROWSER` pointing to
this browser, preserves the user's configuration, and supplies a 1280×800
Kitty peer supporting inline PNG. A manually configured incompatible image
format can prevent recording; inspect `terminal.log` if no PNG frames arrive.

For 15 seconds it records complete page image packets without evaluating page
JavaScript. `frames.json` contains packet-arrival times; inspect the PNGs to
find the first one with folder icons. URL-bar overlays are excluded. Packet
arrival does **not** measure WebView decoding, painting or screen presentation.
Owned Casty/browser processes are stopped after measurement.

## Recorded native Android results

Bun 1.4.4, ROG Phone 9 Pro Edition, 2026-11-15. These are sequential runs,
not a controlled thermal/frequency experiment; small differences are noise.

| Checkpoint | Headless screenshot completion, three runs |
| --- | --- |
| Before the final native optimization passes | 5.68 / 5.22 / 4.97 s |
| Skip disposable component DOM trees | 3.85 / 3.55 / 3.57 s |
| Reuse local declaration analysis | 3.73 / 3.39 / 3.46 s |
| Overlap initial blank and confirmed local QML renderer startup | 3.18 / 2.89 / 2.87 s |
| Read published style snapshots instead of serializing CSS | 3.17 / 2.85 / 2.88 s |

The large change after skipping disposable DOM also coincided with faster
unmodified phases, so it cannot all be attributed to that change. Startup logs
do confirm parallel renderer initialization for the overlap change.

Casty at 1280×800 received the complete three-folder frame at **3.10 s**.
The real home directory listed **408 items**; its first frame showing visible
folder icons arrived at **3.85 s**. These use a different viewport and endpoint
from the 900×600 headless test and are not interchangeable measurements.

The remaining work is mostly QML compilation/instance initialization and CSS
style computation, with additional delegate work for larger directories.
Existing isolation remains: only a successfully fetched local QML document
gets an application host; ordinary HTML stays sandboxed. Prepared hosts are
closed on failed startup or browser shutdown. Compiler caches are scoped to
one compilation; the optional script worker is closed with its renderer.

Final native regression check passed 46 tests across nine files: outline
painting, inline-block/math spacing, inline geometry/SVG text, MathML layout,
SVG text rasterization, QML language/style updates, spare-renderer lifecycle
and the Kitty measurement peer. A separate 42-test pass covered initial
renderer isolation, QML imports/dynamic components and lifecycle. These are
targeted regression runs, not a claim that the entire browser test suite passes.

## Paired Flea QML interaction check on 2026-12-28

Native Android arm64, Bun 1.5.0-canary.1 (`086e1593d`), Flea QML 0.3.6,
900 × 600 headless view. Each cell shows median milliseconds for npm
0.12.4 → `988684b4` across four pairs. The runs alternated which version
went first. Each sequence started a fresh process with its own HOME and
XDG directories.

- **Off** omits the cache flag.
- **First write** passes `--cache=js` on a fresh copy of the application
  for every launch. Check for zero hits, a rebuild on every miss and zero
  write failures in `navigator.buninu.qmlCache`.
- **Warm** passes `--cache=js` after priming that version and sequence in
  its own application directory. All 24 warm launches reported hits for
  every component and zero rebuilds.

Use a root with three folders and nine files. The first folder contains
a Markdown document, a JPEG and 38 text files in that order. Record
`Page.startScreencast` PNG arrival times. Start the first clock immediately
before spawning Bun and the others before dispatching each key over CDP.
Check the two visible list regions or the preview content in the frames.
The timings include PNG encoding and CDP transport. They exclude physical
display refresh and Casty transport.

Run the file actions in order with Right, Space, Space, Down, Space, Space,
Left. Launch separately for each terminal sequence. Press Ctrl-T, wait for
the visible prompt, type `lsfancy` and press Enter immediately or after
1,350 ms. Verify all 12 entries in the first matching list frame. The delay
is included in the delayed Ctrl-T to list measurement.

| Action | Off | First write | Warm |
| --- | ---: | ---: | ---: |
| Startup to file list | 4672 → 4282 | 4969 → 4239 | 4205 → 3588 |
| Open directory | 1192 → 923 | 1220 → 938 | 1155 → 878 |
| Preview Markdown | 855 → 580 | 903 → 561 | 655 → 513 |
| Close Markdown | 161 → 129 | 187 → 151 | 175 → 137 |
| Select next file | 81 → 71 | 77 → 69 | 80 → 64 |
| Preview JPEG | 463 → 373 | 462 → 377 | 450 → 385 |
| Close JPEG | 175 → 136 | 166 → 138 | 177 → 147 |
| Return to parent | 919 → 683 | 889 → 670 | 935 → 700 |
| Ctrl-T to tab title (immediate) | 763 → 621 | 704 → 591 | 700 → 585 |
| Ctrl-T to prompt (immediate) | 3239 → 2726 | 2816 → 2378 | 3058 → 2400 |
| Enter to list (immediate) | 476 → 293 | 490 → 299 | 567 → 314 |
| Ctrl-T to list (immediate) | 3715 → 3078 | 3381 → 2688 | 3584 → 2754 |
| Ctrl-T to tab title (delayed) | 766 → 598 | 724 → 624 | 722 → 562 |
| Ctrl-T to prompt (delayed) | 3415 → 2599 | 2932 → 2434 | 3050 → 2480 |
| Enter to list (delayed) | 273 → 192 | 215 → 136 | 212 → 179 |
| Ctrl-T to list (delayed) | 5106 → 4196 | 4538 → 3957 | 4668 → 4062 |

The 36 paired sequences produced 192 correlated timing comparisons.
`988684b4` was faster in 184 of them. All 48 medians fell by 8.3% to 44.6%.
CPU affinity was 0–5. Keeping only pairs with matching CPU frequency limits
at both ends of each run left two to four pairs per measurement. All 48
medians were still lower. Compare versions within a column. Cache modes
ran in separate batches under different frequency limits, and first-write
timings include both compilation and I/O.

Each first-write file sequence rebuilt 11 distinct components. Each terminal
sequence rebuilt seven. In one delayed run, a cache key change triggered
a second build of `ContextMenu.qml`. We retained all first-write samples.
There were no write failures. The default cache policy is unchanged.
