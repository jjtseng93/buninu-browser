# WPT testing

## Targeted progress on 2026-12-29

The estimate at the fourth checkpoint is **66.33%** of the original 39,877
testharness URLs. These are targeted reruns on native Termux and a weighted
estimate for the remaining URLs. No full suite was rerun.

| Local snapshot | Near commit | Passing this round | All targeted passes | Remaining sample | Estimated passes | Estimate | 95% sampling interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| first-checkpoint | `07238e85` | 897 / 1,073 | 15,538 / 19,200 | 461 | 25,093 | 62.93% | 61.14–64.71% |
| second-checkpoint | `e0fefeae` | 1,585 / 2,117 | 16,193 / 19,887 | 442 | 25,514 | 63.98% | 62.24–65.73% |
| third-checkpoint | `8ced519e` | 2,631 / 3,388 | 17,222 / 20,915 | 422 | 26,160 | 65.60% | 63.92–67.28% |
| fourth-checkpoint | `38b4a8fd` | 2,931 / 3,811 | 17,508 / 21,199 | 415 | 26,449 | 66.33% | 64.65–68.00% |

Each URL contributes once, using its latest targeted run. Only complete
harness runs with status OK and zero failing subtests count as passes.
Timeouts and missing automation remain in the denominator. For the other
18,678 URLs we apply the previous stratified sample after removing overlap
with the expanded targeted set. The interval only covers sampling error.
The runs span multiple revisions and pending changes, so later regressions
can be missed.

Comparing the first and last results within this round, 620 URLs went from
failing to passing and zero went from passing to failing. This comparison
can hide intermediate changes. For example, `menuitem-activate.html` passed
6/6 checks in one run and 5/6 on the final rerun. It counts as failing.
Some historical failures passed on the first rerun. WPT
also allows conditional checks. In particular, 78 of the 89 passing
MediaRecorder URLs at checkpoint three tested or skipped unsupported
formats. Real VP8 and Opus recordings are separately decoded and checked
in `test/media-recorder.test.js`.

The fourth checkpoint adds media capture, menu and interest interactions,
scroll and view timelines, and flex baseline alignment. The runner provides
virtual camera and microphone inputs and automatically answers their
permission prompts, subject to explicit denials and permissions policy.
`test/microphone.test.js` separately verifies the PulseAudio capture path
and the decoded 900 Hz tone with a local protocol server. These results do
not establish whether a physical microphone works on any particular host.

Reproduce the local estimate with `SNAPSHOT=fourth-checkpoint bun estimate.js`
under `../wpt-run/high-impact-20261222/toward80/`. Substitute any snapshot
name in the table to reproduce earlier checkpoints.

## Estimated testharness pass rate on 2026-12-26

At `a21af86b`, the estimated pass rate was **60.75%** (about 24,223 of the
39,877 baseline cases). The approximate 95% sampling interval was **58.95–62.54%**.
It includes 60%, so the sample alone cannot confirm that the full suite clears
that threshold.

Targeted runs passed 14,650 of 18,495 distinct cases, keeping the latest result
per URL. For the remaining 21,382 cases, the estimate used 476 sampled cases
stratified by previous outcome. Each stratum's pass rate was weighted by its
remaining population. The earlier fixed sample gave a cross-check of 60.007%.
The interval covers sampling uncertainty only. Results span multiple commits
and may miss later regressions. No full rerun was performed. Visual reftests
are tracked separately.

The local experiment records are outside the repository in
`../wpt-run/high-impact-20261222/batch27/` (README.md, batches.json and
stratified-estimate.js with arguments `stratifiedB stratifiedD`).

## Recorded results

[BASELINE.md](BASELINE.md) documents the completed 39,877-case official-server
testharness run and separately lists targeted retests for patches 001–025.
[BASELINE.json](BASELINE.json) stores counts and provenance. The baseline rates
are **10.33% of supported attempted cases** and a **3.00865% verified lower bound
across the whole manifest**. These are frozen-base results, not a score for the
current patched browser. Replacing matching baseline outcomes with 44 distinct
saved targeted retests gives an approximate post-patch **10.42%** tested-case rate
and **3.03517%** whole-manifest passing share. This assumes other cases remain
unchanged and is not a full patched rerun. See BASELINE.md for details and caveats.
The later mainline ledger, including the uniform audit and functional follow-ups
through `0c2cc8e`, estimates **11.69443%** of eligible cases and **3.40500%** of the
whole manifest (4,493 complete passes). This is also a mixed-results estimate,
not a full rerun of the latest revision. The historical patch-only estimate above
is retained separately. See BASELINE.md for exact scope and remaining failures.
The earlier static sample is no longer retained here.

## JavaScript shell entries

Manifest entries with `jsshell: true` run in a fresh SES compartment with the
browser's Wasm bindings and script compiler. The adapter loads the checkout's
`testharness.js` and the declared META scripts in order. WPT selects its own
ShellTestEnvironment. Reports identify these rows by `environment: "jsshell"`.
They are separate from the Window and worker variants of the same source.
When comparing with older runs, note that loading a raw `.any.js` file as a
document did not run its tests.

## Complete testharness run with the official server

The current runner traverses **every official testharness manifest case**, with
no directory filter or sampling. It uses unmodified upstream **wptserve** and
the browser's production `createBrowser` controller. This is our browser
adapter, not an official wptrunner/WebDriver implementation.

The adapter opts into the virtual WebXR Test API. It starts without a device.
A test can attach a virtual display, request inline and immersive sessions,
supply viewer poses and render through the CPU WebGL backend. Spatial tracking
respects Permissions Policy. Presentation is confined to virtual framebuffers,
with no headset or sensor access. Normal launches leave the provider disabled.

Install upstream's Python dependencies outside this project:

```sh
python3 -m venv ../wpt-run/venv
../wpt-run/venv/bin/pip install -r ../wpt/tools/wpt/requirements.txt -r ../wpt/tools/serve/requirements.txt
../wpt-run/venv/bin/python test/wpt/serve.py ../wpt --config test/wpt/server.json
```

`python3-venv` may need installing on Debian. `serve.py` only imports upstream's
vendored modules and calls its original entry point. No production browser
code is changed, and no node_modules are installed here.

Generate the official manifest as described below, then run:

```sh
bun test/wpt/all.js --manifest=../wpt-run/MANIFEST.json --jobs=4 --output=../wpt-run/results
```

Inspect saved progress, or watch a resumed run without affecting its workers:

```sh
bun test/wpt/watch.js
bun test/wpt/watch.js ../wpt-run/results --interval=5
bun test/wpt/watch.js --once
```

The monitor defaults to `../wpt-run/native-all` relative to this repository,
refreshes every two seconds, and exits with Ctrl-C. It displays both case-level
pass rates, progress, outcome counts and an estimated remaining time. A temporary
partial write retains the last complete snapshot. Early results follow directory
order and must not be treated as a representative compatibility estimate.

The same command resumes completed cases. It rejects changed browser/WPT
revisions, runner code, runtime, manifest or budgets; use a new output directory
for a different setup. `results.jsonl` is appended once per completed case;
`progress.json` reports counts and both requested percentages. `manifest.json`
records the complete case inventory and provenance. All large outputs stay
outside the project. Stop with Ctrl-C/SIGTERM; active worker process groups are
terminated and incomplete cases are retried on resume.

To start a new revision while explicitly trusting previous passes, supply
`--seed-passes=/path/to/passes.jsonl` in a **new** output directory. Each seed row
must be a complete passing manifest case, with `file`, `done`, harness `status`
and `results`; retain its original provenance in `inheritedFrom`. Only those
passes are skipped. All other manifest cases are attempted, including prior
failures and infrastructure limitations. Keep the seed unchanged when resuming.
Completed attempts in the new round, including failures, are not repeated on
ordinary resume; an interrupted active case is retried.

Results are appended per case, a torn final JSONL append is discarded on resume,
and progress snapshots are replaced atomically. `runner.pid` prevents concurrent
runners using one output directory. SIGINT/SIGTERM stops workers and drains
pending result writes. Send signals to the PID in that file, not a remembered PID.
The monitor follows `../wpt-run/active.json` when present, using its `directory`
relative to `../wpt-run`; an explicit directory argument still overrides it.
Inherited passes are displayed separately and combined rates are mixed-history
estimates, not a full validation of the current revision.

For disjoint shards across machines/environments, use `--shard=0/2` and
`--shard=1/2` with different output directories. Serve the same WPT checkout.
This local adapter uses loopback: Termux and its proot can share the server,
but genuinely remote machines need their own server or a network adapter.
Keep per-case runtime/platform records when combining results, and deduplicate
by manifest test URL, including its query variant.

- Official routes handle Python handlers, `.sub` substitutions, `.headers`,
  response pipes, generated `.any`/`.window` pages and URL variants.
- Configured WPT domains are routed to loopback while preserving document
  origins and HTTP Host headers. Official nonexistent hosts stay nonexistent.
  `domains.json` comes from upstream `ConfigBuilder`'s domain sets. Update it
  if a newer upstream changes its test-domain configuration.
- HTTP/HTTPS and HTTP/2 servers are enabled. Local HTTPS test certificate
  validation is bypassed only by the test fetch adapter; certificate trust and
  transport-specific browser behavior are not conformance-tested by that bypass.
- Normal cookies, CORS, redirects, document decoding, navigation and renderer
  isolation use the production browser paths. The upstream test bodies and
  assertions are unchanged. A result collector is appended to testharness.js.
  As in wptrunner without pause-after-test, testharnessreport.js disables
  the interactive report with `setup({output:false})`. Replacing the body
  during a test can detach the report. The collector still requires the
  completion callback, a successful harness status and all subtests passing.
- Testdriver pages are **not excluded merely for importing testdriver**. The
  adapter records an unsupported automation command only if it is invoked,
  including its name. It does not fabricate successful clicks or permissions.
- Normal cases get 20 seconds; upstream `timeout: long` cases get 75 seconds.
  Override with `--timeout` / `--long-timeout`. A separate watchdog allows
  12 seconds for cleanup/RPC completion. Unfinished cases remain nonpasses;
  a timeout is not proof of a particular browser bug.
- The two rates are fully passing cases / supported attempted cases and fully
  passing cases / all official manifest cases. The latter is a verified lower
  bound. Untested cases are unknown, not failures. Partial results in directory
  order are not a statistically representative sample.

Actual infrastructure gaps are recorded separately:

- The local testdriver adapter supports top-level keyboard actions, `send_keys`,
  clicks, one mouse and wheel actions through the browser's input controller.
  An element origin is resolved at dispatch of the sequence, so an element
  that moves between ticks can give a different target from WebDriver.
  File input `send_keys` accepts public test files from the configured WPT
  root and transfers their bytes through the controller. The standalone
  runner reads `WPT_ROOT` (default `../wpt`).
  The controller supports `get_window_rect`, `set_window_rect` and
  `minimize_window` in the requesting window. Minimizing changes the
  visibility of the real document tree. Setting its rectangle restores it.
  The controller can click in uniquely addressable auxiliary documents and
  grant or revoke `storage-access` and `persistent-storage` for the requesting
  origin and its top-level origin. Cookie deletion uses the document URL.
  Pen, touch, arbitrary context selection, other permissions, virtual devices
  and additional multi-window commands still require automation support.
- PAC proxy setup is recorded when the manifest requires it. Page WebSockets to
  WPT domains go through the same loopback adapter as HTTP (NetworkService's
  `webSocket` option), keeping the original Host header; HTTP/3/WebTransport,
  unusual hostnames, certificate trust and transport-specific setups need
  additional work.
- Reftests require readiness handling and screenshot/reference comparison with
  fuzzy tolerances; they are not testharness pages. Print reftests need printing.
  Visual/manual tests require a separate procedure; wdspec needs WebDriver;
  test262 needs its JavaScript language-test execution adapter. Their manifest
  counts remain in the whole-suite denominator, never silently disappear.

## Targeted retests

See [OPFS coverage](OPFS.md) for the origin private file system results,
related cases and the differences between the two WPT revisions.

Use `official.js --directory=PATH` to select every testharness URL beneath
one source directory in the manifest. This keeps all generated worker and
query variants and includes cases which require testdriver. Unavailable
capabilities still count against the total. Add `--list-only` to print the
URL list without starting a browser. For example, with wptserve running,

```sh
bun test/wpt/official.js --manifest=../wpt-run/MANIFEST.json \
  --directory=IndexedDB --timeout=20000 --long-timeout=75000 --jobs=2 \
  --output=../wpt-run/indexeddb-retest.json
```

The 2026-12-22 IndexedDB testharness run used browser `fbbd8ae8` and WPT
`f6789b0b5c0034ab9a7c87c9f651bf135719015d` on native Termux arm64,
Bun 1.5.0-canary.1 (`086e1593d`). Each URL ran in a fresh process via
`official-case.js` against wptserve, with two concurrent cases and the
20 s and 75 s limits above. The manifest contains 230 source files.
The audit compared all URLs and query variants with the manifest and
checked the browser revision, completion, harness status and every subtest
in each raw result. There were no infrastructure failures or missing cases.

| Environment | URLs passed | Subtests passed |
| --- | ---: | ---: |
| Window | 235/235 | 1,628/1,628 |
| DedicatedWorker | 215/215 | 1,541/1,541 |
| SharedWorker | 185/185 | 1,342/1,342 |
| ServiceWorker | 185/185 | 1,342/1,342 |
| Total | 820/820 | 5,853/5,853 |

These counts cover only the IndexedDB testharness directory at the stated
revisions. A separate run on browser `a0447265` and the same WPT revision
passed all 23 URLs and 55 subtests in
[indexeddb-interop-cases.json](indexeddb-interop-cases.json) with one
concurrent case. This selection covers file handles, anonymous iframes,
shared buffers, service workers, prerendering, storage access, storage
buckets, quota estimates and WebAssembly. No cases in the selection had
harness, network or infrastructure errors.

```sh
bun test/wpt/official.js --manifest=../wpt-run/MANIFEST.json \
  --cases=test/wpt/indexeddb-interop-cases.json --timeout=20000 \
  --long-timeout=75000 --jobs=1 --output=../wpt-run/idb-interop.json
```

Long-lived profiles and platform restrictions such as native key
serialization need separate coverage. See
[backing-store compatibility](../../lib/indexeddb/README.md).

The target can also be a nested path such as `IndexedDB/crashtests`. Use
`--cases=LIST.json` instead to provide explicit manifest URLs. The default
sample is separate and still excludes testdriver sources. `official-case.js`
runs a single case as follows.

```sh
bun test/wpt/official-case.js http://web-platform.test:18000/dom/nodes/ChildNode-before.html ../wpt-run/child-before-retest.json 20000
```

On slow devices, set `WPT_TIMEOUT_MULTIPLIER=2` to pass a timeout multiplier
to testharness via the automated reporter in every frame. The default is 1.
This scales testharness timeouts and steps that use its timer helpers. Choose
a sufficient outer case deadline separately. Single-case JSON records a
non-default factor in `timeoutMultiplier`. Keep these results separate from
runs using the default timing.

Run from the checkout you intend to measure. Keep patched retests separate;
never merge their passes into the frozen baseline snapshot. `run.js` remains a
legacy static-resource diagnostic tool, not the current baseline runner.
`count-manifest.js` and `summarize.js` remain available for manifest counting
and legacy report inspection.
