# Buninu Browser

**Buninu Browser is a browser engine written in JavaScript and WebAssembly for Bun.**

Its first frontend is a headless shell intended to replace Chromium Headless
Shell in [Buninu Linux](https://github.com/jjtseng93/buninu-linux). The
engine's userspace components can be inspected, modified, and executed
directly as JavaScript and WebAssembly.

> [!WARNING]
> Buninu Browser is in an early stage, WPT ~60%.
> It's not yet a general-purpose browser engine or replacement for Chromium.
> Current frontends: Headless/Wayland, Casty(Kitty/Win32)

## Contents

- [Usage](#usage)
  - [Frontends](#frontends-and-command-routing)
  - [Clipboard and text editing](#clipboard-and-text-editing)
  - [Downloads](#downloads)
  - [PDF documents](#pdf-documents)
  - [Sound](#sound)
  - [Local QML compilation cache](#local-qml-compilation-cache)
  - [Screenshots and viewport size](#screenshots-and-viewport-size)
- [Why replace Chromium Headless Shell](#why-replace-chromium-headless-shell)
- [Design](#design)
- [Experimental Wayland frontend](#experimental-wayland-frontend)
- [Open-source components](#open-source-components)

## Usage

The default frontend, [Casty](https://github.com/jjtseng93/casty), displays web
pages in your terminal through the Kitty graphics protocol. It requires a
terminal that supports Kitty graphics.

### Requirements

- [Bun](https://bun.sh) 1.4.2 or
  later on `PATH`, also with npx:
  the engine and casty run on Bun.
- For casty, a terminal with the
  [Kitty graphics protocol](https://sw.kovidgoyal.net/kitty/graphics-protocol/)
  (kitty, Ghostty, WezTerm, Konsole):
  casty draws pages as images.
  `--headless` needs no terminal.

### Basic browsing

```sh
# Install Bun if you don't have it
npm i -g bun

# Open casty's home page
npx buninu-browser

# Open a URL
npx buninu-browser buninu.org
```

After opening a page, press **Alt+L** to edit the address, **Ctrl+E** to open
Casty's command line, or **Ctrl+Q** to quit. In the address bar, **Ctrl+C**
copies selected text and **Ctrl+V** pastes. See [Casty's controls](https://github.com/jjtseng93/casty#readme)
for the complete keyboard and mouse controls. Native Win32 uses the same Casty
controls; Wayland has its own [address bar](frontends/wayland/README.md).

The first terminal/Win32 run downloads this package
(about 53 MB including fonts, CanvasKit,
PDFium and the video decoder), then the terminal
frontend
[`@drxiaozhi/casty`](https://www.npmjs.com/package/@drxiaozhi/casty)
([source on GitHub](https://github.com/jjtseng93/casty)).
npx may ask for confirmation before installing a missing package.
Each Buninu Browser release is pinned to one exact casty version, the one it was
tested with (`scripts.casty` in `package.json`; `--version` shows it), so a new
casty release never changes what you run until Buninu Browser itself is updated.

The launcher sets `CASTY_BROWSER` to
this package's `buninu-browser.js`
and starts casty with `npx` when npx
and Bun are both installed, otherwise
with `bunx`, or `bun x`.
No adjacent casty checkout is needed. From a local Buninu Browser checkout,
`bun index.js [URL] [-- BROWSER_FLAGS...]` uses the same package-based launcher.

### Frontends and command routing

The frontend selector must be the first argument. Use `npx buninu-browser`,
`bunx buninu-browser`, or `bun index.js` from a local checkout with the same
arguments.

| First argument | Behavior |
| --- | --- |
| No selector, or `--casty` | Terminal frontend; remaining arguments go to Casty. Requires Kitty graphics. |
| `--headless` | Engine only, exposing the Chrome DevTools Protocol (CDP) for Casty or automation clients, without a local window. |
| `--win32` | Casty's native Windows window; remaining arguments go to Casty. Windows only. |
| `--wayland` | Experimental Wayland window for a URL or local file; accepts `--window-size=WIDTH,HEIGHT`. See [Wayland details](#experimental-wayland-frontend). |
| `--quickshell-wayland` | Experimental QML application in a Wayland window. |
| `--quickshell-headless` | Experimental QML application exposed through CDP. |
| `--quickshell-casty` | Experimental QML application displayed through Casty. |
| `--gtk`, `--appkit`, `--qt` | Reserved; not implemented. |

```sh
# Native Windows window
npx buninu-browser --win32 https://example.com

# Existing Wayland compositor (for example, buninu-land)
npx buninu-browser --wayland https://example.com --window-size=1280,800

# A local document through the terminal frontend
npx buninu-browser file:///absolute/path/to/document.html

# Run a QML file or a directory containing shell.qml
npx buninu-browser --quickshell-wayland -p /absolute/path/to/shell.qml

# Headless QML, with engine options after --
npx buninu-browser --quickshell-headless -p /absolute/path/to/config \
  -- --remote-debugging-port=9222 --window-size=1280,800

# Named QML configuration through Casty
# First -- separates QML options; second -- introduces engine options
npx buninu-browser --quickshell-casty -c my-config -- -- --chromium
```

The QML entries accept `-p`/`--path FILE_OR_DIRECTORY` and
`-c`/`--config NAME` (under `$XDG_CONFIG_HOME/quickshell`). Without either,
they use the default Quickshell configuration lookup. They also honor
`QS_CONFIG_PATH`, `QS_CONFIG_NAME` and `QML_IMPORT_PATH`. Arguments after `--`
go to the selected backend. This is the experimental Buninu QML runtime,
not native Qt/Quickshell; see [supported features and recipes](lib/qml/README.md).
Local QML runs as a trusted application with Bun/host capabilities, rather than
inside the ordinary web-page sandbox. Only run QML files you trust; see
[QML isolation](lib/qml/README.md#local-host-services-and-isolation).

### Mainly tested sites
- <https://buninu.org>
- <https://unkernel.dev>
- <https://npm.im/jsmdcui>
- <https://chatgpt.com>
- GitHub
  * Basic browsing & jumping
  * Commit history
  * Zip download
- YouTube
  * Playing > 60s only by luck
- <https://reddit.com/r/bun>

### Engine options

Pass these directly after `--headless`. With the Casty or Win32 frontend,
put engine options after `--`; options before it belong to Casty.
The standalone Wayland entry currently accepts a URL/file and `--window-size`,
not the full engine option set.

| Option | Behavior |
| --- | --- |
| `--remote-debugging-port=PORT` | CDP port; default `9222`, or `0` to choose a free port. |
| `--webkit` | Default desktop WebKit/Safari compatibility identity. |
| `--chromium` | Desktop Chromium compatibility identity. |
| `--mobile` | Phone identity, layout and touch media features; takes priority over desktop identity flags. |
| `--no-sandbox` | Accepted for Chromium CLI compatibility; ignored. |
| `--dangerously-allow-host-js` | Disables the page sandbox for every page; exposes host JavaScript capabilities. Only use with trusted content. |

For engine diagnostics, `BUNINU_LOG=1` writes `./buninu-browser.log`;
`BUNINU_LOG=/path/to/file.log` chooses a file. See [diagnostics](#diagnostics)
and [render scheduling](#render-scheduling) for further controls.

The network service reads `HTTP_PROXY` and `HTTPS_PROXY` for the corresponding
URL scheme, with an HTTP(S) proxy in `ALL_PROXY` as fallback. Lowercase names
take precedence. Proxied requests keep the hostname for the proxy to resolve.
With no applicable proxy, or for `localhost`, `*.localhost` and domains matching
`NO_PROXY`, the browser keeps its separate IPv4 and IPv6 lookups and can connect
as soon as IPv4 is ready. Localhost names use loopback without DNS.
These settings cover HTTP(S) fetches. WebSockets use a separate transport.

The engine defaults to a WebKit/Safari compatibility identity in casty,
headless, and screenshot modes. `--webkit` explicitly selects this default;
`--chromium` selects the previous desktop Chromium identity. Pass these flags
after `--` through casty, or directly after `--headless`. If both desktop flags
are supplied, the last one wins. `--mobile` takes priority over either desktop
identity and retains the Android phone profile. These flags select browser
identities, not native WebKit or Chromium engines. API callers can use
`createBrowser({ webkit: false })` to select the Chromium identity.

```sh
# WebKit/Safari compatibility identity is the default
npx buninu-browser https://youtu.be/jf-pn0a-Twk

# Switch back to the Chromium compatibility identity
npx buninu-browser buninu.org -- --chromium

# Arguments after -- go to the
# browser engine; --mobile presents
# it as a phone (mobile user agent,
# phone-width layout)
npx buninu-browser github.com \
  -- --mobile
```

For sound in the YouTube example, first start an [audio server](#sound).

### Help and documentation

```sh
npx buninu-browser --help
npx buninu-browser --casty --help
npx buninu-browser --headless --help
npx buninu-browser --wayland --help
npx buninu-browser --quickshell-wayland --help
npx buninu-browser --quickshell-headless --help
npx buninu-browser --quickshell-casty --help
npx buninu-browser --version
npx buninu-browser --readme
```

Launcher aliases: `-h`/`-help` for `--help`, `-V`/`-version` for
`--version`, and `--docs` for `--readme`. Casty's own options and commands
are documented in [Casty's README](https://github.com/jjtseng93/casty#readme).

### Dialogs and file selection

`alert()`, `confirm()` and `prompt()` show a browser-owned modal dialog in the
page image, including through Casty and the Wayland frontend. For example,
enter `javascript:alert(1+2)` in the address bar. Alert has an OK button;
confirm and prompt also have Cancel. Enter accepts, Escape dismisses, and
prompt initially selects its default text. Long messages scroll and their
text can be selected and copied. Page scripts wait synchronously for the
answer; confirm returns a boolean and a cancelled prompt returns `null`.
The dialog lives in a separate renderer, outside the page's DOM and realm.

CDP exposes `Page.javascriptDialogOpening`, `Page.javascriptDialogClosed`
and `Page.handleJavaScriptDialog` for automation. Ordinary pointer and
keyboard input can also operate the displayed dialog.

File inputs also use a browser-owned chooser: click folders or enter a folder
path, select files, then Open (or Cancel/Escape). Multiple selection and
asynchronous `FileReader` are supported. Only selected file contents and names
reach the page, not their host paths. The current chooser accepts at most
32 MiB per selection; it does not yet filter the listing by `accept`.

### Clipboard and text editing

Pages can copy or read text with `navigator.clipboard.writeText()` and
`navigator.clipboard.readText()` after a user click or key press on HTTPS
(or localhost). Each operation consumes that activation. The controller accesses the clipboard,
preferring `xclip -selection clipboard`, with platform clipboard commands as
fallbacks. Clipboard command access stays outside the page sandbox; failed
writes reject the promise instead of reporting host success. Reads always try the
host first, then retain the last local text on denied or empty reads, as in Land
(Android may return empty text while backgrounded). Without cached text, read
errors still reject. Explicitly writing empty text clears the cache; an external
clear cannot be distinguished from a denied empty read. Reads happen only on
request, with no clipboard polling. HTML inputs and textareas share selection,
caret blinking, Shift+arrows, and Ctrl+C/X/V editing with QML controls. Paste
replaces the selection, or inserts at the cursor. Up/Down currently follow
explicit textarea line breaks, not soft-wrapped visual lines.

Clipboard and Permissions operations return document-local promises, preserving
`Promise.resolve()` identity and microtask ordering. Invalid receivers and
argument conversions reject asynchronously with the operation's local error
types. Clipboard text conversion runs before activation is consumed or any host
write occurs; Symbols reject instead of being copied as text.

PowerShell clipboard quoting and newline handling are reused from jsmdcui
under its [MIT license](LICENSES/jsmdcui.txt).

### Viewing source

Open `view-source:https://example.org/` to read the original response as
escaped text. This also works with HTTP, `data:` and `about:blank`. Scripts
in the source do not run. The preview shows up to 256 KiB and casty's
`download` keeps the complete response.

For the current HTTP(S) GET document, the shell reuses the bytes already
held for downloads when the URL matches apart from its fragment. This
preserves the response even if page scripts changed the DOM. Reloading
the source, switching URLs, or viewing a response with `Cache-Control:
no-store` or `Vary: *` triggers a fresh GET. The shell never resubmits a
form POST to view its source.

### Downloads

Clicked `a download` links (including `data:` and `blob:` URLs up to 64 MB) and responses with `Content-Disposition: attachment`
save to the user's Downloads folder by default (including a relocated Windows
Downloads folder); the directory is created when needed. A CDP
client can set the directory with `Browser.setDownloadBehavior` and receive
`Browser.downloadWillBegin` and `Browser.downloadProgress` events. Standalone
text and structured-document previews have a Download button at the top right
that saves the original response bytes. As in Chromium, `allowAndName` saves
the file under its download GUID; `allow` keeps the suggested filename.

### PDF documents

Open a local or remote PDF like any other URL. **Download** and Casty's
`download` keep the original response. Attachments still download directly.
The viewer runs the [bundled PDFium WASM](vendor/pdfium/VENDORING.md) in a
dedicated Worker and renders nearby pages on the CPU. It uses the existing
CJK font for missing glyphs. It does not run scripts embedded in a PDF.

- Pages scroll continuously with a horizontal divider between sheets.
  Use the page field or press Left/Right, Page Up/Down, Home or End to jump.
  A URL ending in `#page=3` opens on page 3. Use +/− to zoom or **Fit** to
  return to automatic sizing.
- Drag across text to select it and press Ctrl+C, or use **Text** for a
  selectable copy of the current page. **Find** searches in both directions.
- **Edit** adds text, pen strokes, lines, boxes, highlights, images and
  handwritten signatures. Choose **Add text**, type and click the paper.
  **Image** accepts PNG, JPEG or WebP up to 16 MiB. Drag to set the width.
  **Pages** rotates, reorders or deletes sheets. Undo and Redo work until
  you leave the document. A draft accepts up to 2,000 marks, 100,000
  points and 32 MiB of decoded stamps. The viewer warns before adding a
  mark that would exceed a limit.
- **Save copy** downloads a new `-edited.pdf` through the normal download
  policy. Save before navigating away. Unsaved changes live only in the
  viewer. Text stamps store Unicode in the annotation and use a bitmap for
  the visible glyphs, including emoji. Original page text stays intact.
  Handwriting adds ink only. It does not digitally sign a file. Drawing over
  information leaves the underlying content readable.

Password-protected and digitally signed PDFs open read-only. Selection depends
on PDF text mappings and copy permissions. Scans have no OCR. The viewer
accepts up to 64 MiB and 10,000 pages, with a text preview for oversized or
unreadable files. A saved copy is limited to 64 MiB. Individual page rasters
are capped at 4096 pixels per side and about four megapixels.

### Sound

Sound, a video's included, plays through a PulseAudio native-protocol server
on `127.0.0.1:4713`, such as [jspulse](https://github.com/jjtseng93/jspulse)
or PulseAudio itself; without one, video plays silently. Start jspulse with
the backend appropriate for your platform:

```sh
npx @drxiaozhi/jspulse --sles   # Android OpenSL ES
npx @drxiaozhi/jspulse --alsa   # Linux ALSA
npx @drxiaozhi/jspulse --win32  # Windows waveform audio
```

Keep the server on its default port, `4713`, when using Buninu Browser.
Although jspulse supports `-p` / `--port`, the browser currently connects to
`127.0.0.1:4713` and does not read `PULSE_SERVER`.

### Websites with self-signed certificates

To browse a website with an untrusted self-signed HTTPS certificate, set
`NODE_TLS_REJECT_UNAUTHORIZED=0` for that invocation:

```sh
env NODE_TLS_REJECT_UNAUTHORIZED=0 npx buninu-browser https://localhost:8443

# From a local checkout
env NODE_TLS_REJECT_UNAUTHORIZED=0 bun index.js https://localhost:8443
```

This disables TLS certificate verification for the process and inherited
child processes, including requests to other sites. Use it only for trusted
test sites; avoid exporting it globally. Without this variable, certificate
verification remains enabled.

### Updating

When npx resolves an unversioned package through its download cache, it checks
for a newer version. A matching local or global installation can be reused,
so this is not a guarantee that every invocation updates both packages.
Casty prints its version on the last line when it exits.

To reinstall from scratch, remove
the cached copies:

```sh
# npm 11 or later.
# List what npx installed: a key,
# then the package it holds
npm cache npx ls
#   03ebb78f79e8ceae: buninu-browser
#   0a9f496dd562f3e1: @drxiaozhi/casty

# Remove the keys printed by your own listing. These hashes are examples:
# the complete package specification (including a version) affects the key.
npm cache npx rm BROWSER_KEY CASTY_KEY

# Or remove everything npx cached,
# other tools' packages too
npm cache npx rm --force

# When casty runs through bunx or
# bun x
bun pm cache rm
```

With an older npm, delete the npx
cache directory: `~/.npm/_npx`
(Windows:
`%LocalAppData%\npm-cache\_npx`).

### Local QML compilation cache

For local QML applications, `--cache` (or `--cache=js`) reuses compiled
JavaScript. `--cache=bytecode` additionally builds Bun bytecode:

```sh
bun index.js file:///absolute/path/shell.qml -- --cache=bytecode
bun index.js --wayland file:///absolute/path/shell.qml --cache=js
bun index.js --headless --cache=bytecode file:///absolute/path/shell.qml
```

This caches dynamic local components loaded through Loader / Qt.createComponent,
not the initial document or ordinary web pages. Cache files are stored beside
sources: `Card.qml.cjs`, `Card.qml.cjs.jsc` and `Card.qml.cjs.meta.json`.
Source/dependency changes, compiler changes and Bun/platform changes invalidate
cached results. Unwritable cache directories fall back to normal compilation.
Bytecode costs additional disk space and compilation time on the first run.
The `js` level does not generate bytecode; Bun may still use an existing valid
`.jsc` beside a cached module. Without `--cache`, neither level is used.

In the address bar, inspect this page's cache statistics:

```js
javascript:alert(JSON.stringify(navigator.buninu.qmlCache, null, 2))
```

This read-only API is exposed only to local QML applications. `entries` includes
per-component cache results, timings and invalidation reasons. Both levels enable
`BUN_JSC_verboseDiskCache=1` in QML renderer processes. The controller correlates
native JSC hit/miss output with each module load; `confirmedHits: null` means no
unambiguous native result was observed, not a successful hit. `hits` counts JS
cache reuse separately from bytecode hits (which can also occur immediately
after building a new cache). Diagnostics go to stderr and, when enabled, the
existing `BUNINU_LOG` file. Statistics reset with the QML document.

### Screenshots and viewport size

```sh
# The engine alone, as a CDP
# endpoint for any client
npx buninu-browser --headless \
  --remote-debugging-port=9222 --window-size=1280,800 https://example.com

# Attach from a Kitty graphics terminal; keep the remote viewport unchanged
bunx @drxiaozhi/casty --attach 9222

# capture a page and exit
npx buninu-browser --headless --screenshot=page.png \
  --window-size=1280,800 https://example.com
```

| Option | Behavior |
| --- | --- |
| `--window-size=WIDTH,HEIGHT` | Initial viewport in CSS pixels; default `800,600`. |
| `--screenshot[=FILE]` | Capture a page and exit; default `screenshot.png`. Extension selects PNG, JPEG or WebP. |
| `--screenshot-wait=MILLISECONDS` | Additional real-time wait after page load before capture. |

A supplied URL or local file loads automatically into one discoverable page
target. Casty `--attach` uses that existing target; it does not reload the page
or take ownership of the browser process. Without a URL, headless mode waits
for a CDP client to create and navigate a target. QML headless uses the same
mechanism for its selected `shell.qml`.

`--window-size=WIDTH,HEIGHT` sets the initial viewport for both headless CDP
and screenshot modes (default 800×600 CSS pixels, DPR 1). CDP clients can
subsequently change it with `Emulation.setDeviceMetricsOverride`.

Screenshot mode waits for the page's `load` event before capture. For content
that appears later, add `--screenshot-wait=1000` (real milliseconds). The output
format follows the filename extension: PNG, JPEG, or WebP. Chromium's
`--virtual-time-budget` is not implemented; a real-time delay does not advance
page timers the same way.

## Why replace Chromium Headless Shell

Buninu Browser exists to work together with
[casty](https://github.com/jjtseng93/casty), a terminal browser that renders
pages by driving a headless browser over the Chrome DevTools Protocol and
drawing its frames in the terminal. The fork linked here (of
[sanohiro/casty](https://github.com/sanohiro/casty)) adapts casty to Buninu
Linux. casty normally launches Chromium Headless Shell; Buninu Browser is
meant to take that place as a CDP backend written in JavaScript and
WebAssembly, so casty can run in Bun-only environments such as Buninu Linux
without a native Chromium binary.

Compatibility with casty is therefore part of the initial vertical slice
rather than a later layer: CDP discovery, target lifecycle, navigation,
screenshots and screencast, viewport, and input. Early development used Casty; current tests also exercise headless and
Wayland rendering. casty launches the
browser named by `CASTY_BROWSER` before looking for Chromium. The package
launcher sets this automatically and obtains casty through the package runner:

```sh
npx buninu-browser buninu.org
```

## Design

The existing Win32 and Wayland frontends, and future GTK, Android or other
windowed frontends, follow the same thin platform-adapter design. They provide a native window and drawing surface, forward
input, clipboard, and IME events, and present frames produced by the shared
engine; DOM, JavaScript, navigation, layout, paint, networking, and automation
remain in the platform-independent core.

Original Buninu Browser code is licensed under the MIT License. Standalone
graphics and font assets live under [`usr/`](usr/); Buninu Linux packages use
symlinks to their system copies instead. See [`usr/README.md`](usr/README.md)
and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
Video decoding uses the separately stored `vendor/wasmpeg/dist/cpu.wasm`,
which contains FFmpeg code under LGPL-2.1-or-later. The MIT license does not
cover that third-party component. Its license, notice, exact release source,
build instructions, and replacement path are documented in
[`vendor/wasmpeg/VENDORING.md`](vendor/wasmpeg/VENDORING.md).

It implements its own browser lifecycle, rendering pipeline, process model,
layout integration, and automation interface while building on selected
open-source implementations of web standards.

The package entry [`index.js`](index.js) is the `npx buninu-browser`
launcher and re-exports the engine's API. The engine itself is
[`buninu-browser.js`](buninu-browser.js), which `--headless` runs. Both keep
their command lines behind `import.meta.main`, so importing the package does
not start a browser process or CDP listener.

### Page sandbox

Each document and dedicated worker has its own `DOMException` constructor,
prototype and getter functions. Constructor arguments use DOMString conversion;
author conversion exceptions keep their identity. Native exception slots survive
structured cloning, messages and IndexedDB storage, and received exceptions use
the receiving environment's prototype. `Error.isError()` recognizes these
exceptions even after their public prototype is replaced.

`TextEncoder` uses Bun's UTF-8 codec and exposes newly allocated byte arrays,
buffers, and `encodeInto()` result records in the encoder's originating
environment. Borrowed methods preserve that ownership and leave the caller's
destination buffer unchanged apart from the encoded bytes. Argument errors use
the invoked method's captured error constructor; replacing page globals does
not redirect allocation or error creation.

`navigator.languages` is a cached frozen array belonging to its Navigator's
environment. Its Array prototype remains the document's ordinary mutable
prototype, including for iteration and mapping. Workers receive independent
snapshots from trusted language settings, unaffected by page replacements.

Some older bindings, including failures generated inside Bun's native
`structuredClone`, still throw backend-owned DOMExceptions. They retain legacy
`instanceof` compatibility through a constructor hook, but their constructor
ownership is not yet browser-correct. The hook is an additional own symbol on
the constructor. Author-thrown errors are never rewritten to hide this gap.

Direct calls to an `eval` replacement obtained through `with` retain that
object as their receiver. The callable is resolved before its arguments,
including arguments that suspend with `await` or `yield`; nested environments,
`Symbol.unscopables`, and dynamically created function bindings participate in
resolution. Native direct eval also resolves names found only on an enclosing
`with` object, including properties added later, writes, calls, and closures
that outlive the statement. Nested evals retain that environment and respect
intervening lexical and dynamically declared function bindings. Reads, calls,
`typeof`, and deletion keep their distinct reference behavior.

An assignment whose RHS changes `Symbol.unscopables` keeps its originally
resolved binding, following ECMAScript and native JSC; Chromium currently
resolves that assignment again. The unfiltered comparison fixture records this
difference. Author `with` proxies can still observe compiler helper lookups;
this implementation does not claim full `with`/Proxy conformance.

The legacy `Image`, `Audio`, and `Option` factories retain their HTML interface
prototypes and brands, convert their arguments, and support subclassing.
Their `newTarget.prototype` lookup happens once before argument conversion;
a non-object prototype falls back to the target function's document-owned
`Object.prototype`, including through bound functions and callable Proxies.
These two legacy details follow Chromium's observed behavior rather than the
current Web IDL conversion-first and interface-prototype fallback algorithms.
Native errors checking a Proxy trap against an already revoked target still
have backend error ownership; author-thrown getter errors retain their identity.

Ordinary web pages use the following isolation mechanisms:

1. **SES and bindings.** The renderer calls `lockdown()`, and each document
   gets its own compartment. That compartment sees only project-owned DOM
   and Web API bindings, never Bun, `process`, or Happy DOM objects.
2. **Process isolation.** The controller spawns one renderer per origin with
   a restricted environment and talks to it over IPC. Startup and navigation
   have no deadline; a method watchdog is only enabled when an API caller
   explicitly configures `rendererTimeout`. Cookies, CORS, redirects, and
   history stay in the controller. A cross-origin navigation moves to a fresh, pre-warmed
   process. Isolation is per origin rather than per site because no Public
   Suffix List is bundled.
3. **seccomp (Linux/Android).** On supported systems, the renderer installs
   a syscall allowlist modelled on Chromium's baseline policy. This layer is
   not installed on Windows or macOS; startup logs report whether installation
   succeeded.

`--no-sandbox` is accepted for Chromium compatibility but ignored.
`--dangerously-allow-host-js` turns the sandbox off for every page.
Local QML uses a dedicated host-capable renderer with SES and seccomp disabled;
it is trusted application code, not sandboxed website content. Clipboard host
commands remain controller-owned for ordinary pages; see [clipboard access](#clipboard-and-text-editing).

### Raster image compatibility

Bun.Image metadata is a header probe, not a required format whitelist. If it
cannot recognize a valid image, the shared image loader still tries the bundled
CanvasKit decoder. Decoded dimensions come from that decoder; allocation limits
remain enforced. This applies to HTML images, CSS backgrounds, canvas images and
QML Image, with a matching fallback in the DOM image-size adapter.

Native regression fixtures cover ICO (PNG and DIB payloads), CUR, WBMP and BMP
variants rejected by Bun's probe: 1/4/8-bit palettes, 16-bit RGB, RLE4/RLE8 and
OS/2 core headers. PNG, JPEG, WebP, GIF and ordinary 24-bit BMP remain covered.
This fallback does not add codecs absent from the bundled Skia build.
Unsupported/corrupt images follow the normal error/alt and rejected `decode()`
path and can recover when `src` is replaced. Run `bun test test/raster-codecs.test.js`
for the generated format fixtures and page-level loading tests.

Animated GIFs play in ordinary images, CSS backgrounds, and standalone image
documents using the bundled CPU CanvasKit decoder. Frame delays, transparency,
disposal, and finite/infinite loops are supported; no video backend is required.
Animation updates repaint without relayout and release their decoders on source
replacement or document disposal. Animated WebP/APNG are not enabled by this path.

### SVG rendering

Inline SVG and SVG image resources share a CPU painter using the bundled
CanvasKit. The normal image loader accepts SVG for `<img>`, `Image.decode()`,
CSS backgrounds, canvas `drawImage()` and QML Image. Image resources retain a
raster snapshot for canvas/background consumers; ordinary image elements draw
vector geometry at their displayed size rather than stretching that snapshot.

Supported static features include basic paths/shapes, transforms, nested SVG
viewports, `preserveAspectRatio`, local `<use>` references, linear/radial
gradients, clip paths, group opacity and stroke caps/joins/dashes. This is not
complete SVG support: SVG text, patterns, masks, filters, animation and external
SVG resources are not implemented. Referenced `<use>` instances currently inherit
presentation attributes but do not fully implement shadow-tree CSS styling;
object-bounding-box clips on groups and mixed clip rules are approximate.
SVG images are parsed inertly: scripts and foreign objects are not executed,
and source size, element count, traversal depth and raster allocation are bounded.

[Bun's Press Kit](https://bun.com/press-kit) exercises actual SVG image sources
(`/logo.svg` and `/icon.svg`), not raster thumbnails. Additional regression tests
cover gradients, references/cycles, clipping, opacity, image ownership and the
HTML/QML loading paths:

```sh
bun test test/svg.test.js test/svg-image.test.js test/svg-integration.test.js
```

### Rendering and loading

Each renderer starts with a main thread and a compositor thread.

- The **main thread** runs page scripts, style, layout, and raster.
- The **compositor thread** is a Worker that keeps the latest raster tile. It
  answers screenshots and scrolling over its own socket to the controller,
  so the page stays visible and scrollable while the main thread is busy
  with a relayout or a long script.

When idle, the main thread rasterizes a tile reaching half a viewport above
and one viewport below the visible area, so the compositor can scroll
without waiting. Standard screenshots are encoded with `Bun.Image`.

Casty can negotiate raw RGBA/BGRA file screenshots with native bunterm. Raw
pixels travel over the compositor's binary channel to the controller, which
owns a private temporary directory and returns a versioned file descriptor
through CDP. The renderer cannot create files: its seccomp policy is unchanged.
Each delivery has a unique file, bounded to 16 outstanding files / 128 MiB;
abandoned files expire on subsequent writes after 60 seconds, and closing the
host removes the directory. Standard PNG/JPEG/WebP output and CLI screenshots
retain their existing behavior. Casty falls back to its configured codec when
raw transport is unsupported.

Standard CDP `clip` rectangles also apply to raw captures. Fractional CSS
width/height are retained until physical-pixel rounding, so a 1.75× viewport
can deliver exactly 1918×1053 pixels. At `clip.scale: 1`, a full-width crop
borrows a contiguous raster view instead of rescaling; encoded output uses
the same crop. `Page.getLayoutMetrics` provides the viewport position so
Casty can follow document scrolling.

Casty also sends a private `clip` on `Page.startScreencast`. It takes precedence over fallback max limits and crops at native pixel density, without resizing. Width/height are CSS units; output pixels still follow device scale. This extension is not standard CDP. A clip with both width and height equal to zero requests update notifications only: the server sends a fixed 1×1 PNG placeholder without rendering or encoding a preview. Ordinary captureScreenshot still rejects zero-sized clips.

Read-only captures interrupted by an origin renderer swap retry once against
its replacement, after the new renderer has loaded its document. Scroll
commands are never replayed, avoiding duplicate input.

DOM-triggered rendering coalesces updates with a 16 ms minimum wait, increased
to twice the last style/layout rebuild time for expensive documents. This is
separate from Casty's screenshot interval and is not a 60 FPS guarantee:
raster work and frame delivery still take time. More frequent updates can
increase CPU usage on continuously animated pages.

The compositor now connects to an authenticated, length-prefixed loopback
socket before the sandbox is installed, instead of reading numeric fd 3.
It connects directly to the controller, so a busy page main thread cannot
block screenshot or scroll requests. The same transport is used on Windows instead of disabling the compositor
there. No additional native library is used.

`bun tools/bench-raw-capture.js` measures changing-viewport capture delivery
(including controller file writes for raw), not terminal FPS.

Documents load in stages:

1. **Preview.** If stylesheets and images take longer than 300 ms, the
   document is shown first with only the user-agent defaults and its inline
   `<style>` sheets.
2. **Styled page.** When the stylesheets and images arrive, the styled page
   replaces the preview and keeps the scroll position.
3. **Scripts.** Scripts run after that.

`Page.navigate` returns at the first paint. `DOMContentLoaded` and `load`
are reported over CDP when the page reaches them. Every visible change
pushes a screencast frame.

### Experimental CPU WebGL

`canvas.getContext('webgl')` has a software-only triangle rendering subset for
basic Three.js scenes. It uses the bundled CanvasKit shader compiler, with a
bounded numeric JavaScript shader path for supported expressions. Unsupported
numeric syntax keeps the CanvasKit path. It does not require a GPU or a new
native dependency. Depth testing, perspective varyings and basic 2D image/canvas
textures are supported; this is not a conformant or complete WebGL implementation
(framebuffers, cube maps, mipmaps and general blending remain incomplete).

Supported WebGL extensions have cached, non-cloneable interface objects with
readonly prototype constants and no global constructors. Document contexts
keep these prototypes in their originating document, including borrowed calls
from another iframe. `OES_element_index_uint` is exposed only for WebGL 1;
unsigned integer indices are core functionality in WebGL 2. Worker extensions
have the same brands and constants. OffscreenCanvas still uses interfaces from
the backing document, which is private to the thread for isolated workers.
Worker prototype ownership remains incomplete.

The renderer defers unobserved draws, caches exact geometry/shading results while
reapplying current depth, and skips polygon clipping for meshes wholly inside
the view. CSS rotation, canvas-local pointer coordinates, HTML drag events and
detached image loading use the ordinary browser paths rather than Three.js
special cases.

The interactive reference is the [Three.js stereo scene](https://drjohnjstest.blogspot.com/2023/11/3dsbsthreejsdemo.html).
Run `bun test/manual-threejs-scene.js` for its buttons, prompt, orientation and
drag checks. Pass a folder containing `floor.jpg` and `wall.jpg` to also exercise
the file chooser and room textures; optional `小凱L.png` / `小凱R.png` exercise
stereo-image import. A second argument sets the output directory. This network
check is separate from `bun test`; Copy was also checked through the existing
browser clipboard callback without replacing the user's clipboard.

For completed-frame timings, run
`bun test/manual-webgl-benchmark.js buninu /path/to/assets`; replace `buninu`
with `chromium` for a reference (select a software Vulkan ICD when comparing CPU
rendering). It records both canvas sizes, frame times and a screenshot. These
timings exclude CDP screenshot encoding and terminal presentation.

### WebGPU adapter discovery

Secure documents and workers expose WebGPU adapter discovery through
`navigator.gpu`. There is currently no WebGPU device backend or WGSL compiler:
`requestAdapter()` validates its options and resolves to `null`, and
`wgslLanguageFeatures` is an empty read-only set. `getPreferredCanvasFormat()`
returns `rgba8unorm`. This supports capability checks and fallback selection;
it does not provide WebGPU rendering, compute, or device/resource interfaces.

### Dedicated workers

In the SES renderer, cross-origin isolated documents run dedicated workers
on independent Bun threads. Each thread loads the browser's worker engine
and evaluates page scripts inside a locked-down compartment. Nested workers
can share WebAssembly memory and wake a parent blocked in `Atomics.wait`.
The renderer owns the thread tree and terminates descendants with their owner.

Each thread reaches the renderer directly for script loads, fetch, XHR,
WebSocket and storage requests. These operations can finish while a parent
worker waits. The browser still controls network access and storage scope.
Workers share the live Blob URL registry with their origin, receive permission
changes and forward console messages to the owning document. BroadcastChannel
subscriptions also reach other renderers in the same browser partition.
Transferred MessagePorts connect their current owners directly, even when
the worker that created the channel has gone to sleep or exited.

An isolated worker starts its own CanvasKit instance on first graphics use.
Threads reuse the compiled Wasm module and keep separate heaps. Text operations
load the bundled fonts on demand. An OffscreenCanvas can move between a page
and its workers before it acquires a context. The worker sends pixels back
to the original HTML canvas when it draws on a transferred placeholder.

The limit is 16 dedicated threads per renderer and eight levels of nesting.
Isolated pages report the runtime's hardware concurrency capped at 16.
Other pages and host mode retain cooperative scheduling and report one
concurrent script thread.

Run `bun test test/worker-parallel.test.js test/worker-broadcast.test.js test/offscreen-canvas.test.js`
to check the thread bridges and canvas presentation.

### Shared workers

In the default SES mode, a Window can open a classic or module
`SharedWorker`. Its global runs in a separate sandboxed renderer with a
private, inert document for the engine bindings. Each connection has a
distinct `MessagePort`. The controller matches workers by browser partition,
creator origin, script URL and name. The last owning document leaving, or
`close()` in the worker, ends that instance. Embedders can share a
`sharedWorkerPartition` object between browser views that use the same
network and storage context. Incognito browsers always have a private partition.

The controller accepts same-origin HTTP(S) scripts, creator-owned Blob
snapshots and opaque data scripts from HTTP(S) pages. It caps active shared
workers at 16 per partition. Messages copy serialized bytes between processes.
MessagePort and ArrayBuffer transfers are supported, with no shared memory.
Cross-process canvas transfer, extended lifetime and a complete cross-process
BroadcastChannel service remain unsupported. Classic `importScripts()` has
the same literal-URL prefetch limitation as dedicated workers.

### Historical Window bars

Window exposes the six historical `BarProp` objects (`locationbar`, `menubar`,
`personalbar`, `scrollbars`, `statusbar`, and `toolbar`). Their `visible` property
reports an ordinary browsing context, independent of actual frontend controls.
Popup creation is not implemented. Retained bars from detached frames return
`false`, matching Chromium; the current HTML specification instead says `true`
when the browsing context is absent. The attributes are replaceable, and bars
cannot be constructed or structured-cloned.

### Location ancestor origins

`location.ancestorOrigins` exposes a stable `DOMStringList` snapshot, ordered
from the nearest parent to the top-level document. Repeated and opaque origins
are retained. A removed frame's Location returns a stable empty list; lists
obtained before removal retain their contents. Worker locations do not expose
this attribute. A cross-origin Window has a restricted Location object that
denies reads, including borrowed ancestorOrigins getters. WorkerLocation's
interface brand remains incomplete.
Readonly indexed writes to `DOMStringList` return `false` as specified by Web
IDL; the Chromium reference build returns `true` while ignoring those writes.

### Remote frames and auxiliary windows

In SES mode, ordinary cross-origin HTTP(S) iframes use separate sandboxed
renderers. The embedding page receives the painted viewport and communicates
through postMessage and transferred ports. The controller checks embedded
response policies and binds IndexedDB storage to the frame origin and
schemeful top-level site, including any cross-site ancestor. Auxiliary HTTP(S)
windows use their own browsing contexts, support opener messages and can
be closed by their creator. Remote handles do not provide synchronous
same-origin DOM access across processes. Sandboxed cross-origin frame
navigations, remote form submissions and named window reuse are limited.

The headless CDP shell (including Casty) and the Wayland frontend show
`window.open()` popups and `target="_blank"` links as tabs. Newly opened
tabs take focus when ready. With multiple tabs, **←** in the top left
cycles in reverse opening order (C → B → A → C). **×** in the top right
closes the visible tab. Closing a popup, including via `self.close()`,
returns to its opener when available. The original tab can also be closed.
The buttons are compositor overlays outside the page DOM. They disappear
and stop capturing input when one tab remains. Switching keeps each
document, its typed text, scroll position and history. The attached CDP
viewport follows the selection, including URL and history events. These
controls do not expose a separate CDP target per popup.

Embedded `createBrowser()` clients can opt in with `tabControls: true`.
By default they keep their original document selected and the parent
renderer owns the lifetime of auxiliary windows. In that mode an
auxiliary window opened without an opener can keep one previous document
alive for back/forward traversal. Eligible pages pause timers, finish outstanding
IndexedDB transactions and resume on return. An upgrade or deletion that needs
a suspended connection evicts that page. Navigations with active workers,
subframes, pending network activity or a no-store response can require a
new load. The main shell continues to reload documents on traversal.

### Mobile presentation

Pages see a desktop browser unless `--mobile` is given. With it, requests
and `navigator.userAgent` use an Android 16 Chrome user agent, and the
`hover`/`pointer` media features report a touch screen (`hover: none`,
`pointer: coarse`). User agent overrides sent over CDP are ignored so the
flag stays in effect under clients that set a desktop user agent, such as
casty. A viewport wider than 412 CSS pixels, a phone's width, is laid out
412 pixels wide and scaled up to fill it, so frames keep the size the client
asked for; input coordinates are scaled back, and pages see the factor as
`visualViewport.scale`.

```sh
npx buninu-browser github.com -- --mobile
```

### Video and audio

`<video>` can decode and display MP4 video frames with basic playback and
seeking. Video bytes are fetched through the controller; the renderer uses
vendored wasmpeg JavaScript and WebAssembly without native media bindings.
Audio plays through a PulseAudio server on 127.0.0.1:4713, such as jspulse.
No npm install is needed for the decoder.

#### Microphone recording

Microphone access is off by default. To pre-authorize one trusted origin
for this browser session, start a local PulseAudio server such as jspulse
on `127.0.0.1:4713` and set `BUNINU_MICROPHONE_ORIGIN` when launching the
browser or casty. On Android, the app running jspulse needs the
`RECORD_AUDIO` permission.

```sh
CASTY_BROWSER="$PWD/buninu-browser.js" BUNINU_MICROPHONE_ORIGIN=https://example.org \
  bun ../casty/index.js https://example.org/
```

Replace the example origin with the one site you trust to record without
another prompt. Only HTTPS or loopback HTTP origins are accepted. Include
a non-default port and omit the path. Embedders can pass
`createBrowser({microphoneOrigin:'https://example.org'})` and optionally
`microphonePort`. The grant is scoped to that origin as both the top-level
and requesting origin. Frame permissions policy still applies.

`navigator.mediaDevices.getUserMedia({audio:true})` opens the default input
as mono 48 kHz PCM. Stopping the last live track, revoking permission or
navigating away closes it. There is no browser echo cancellation or noise
suppression. End the browser session and unset the variable to remove the
startup grant.

For automated testing, `createBrowser({virtualMedia:true})`
provides color bars and a synthetic microphone signal. Each input requires
an explicit camera or microphone permission grant for the document origin,
subject to the frame's permissions policy. Revoking that grant ends the
corresponding live tracks, including clones. The WPT runner uses
`virtualMedia:'auto-accept'` to answer prompts for these software sources
within a single document. An explicit denial still takes precedence.
Neither setting opens physical devices.

`MediaRecorder` can record microphone audio, a canvas, Web Audio or test inputs
using VP8 video and Opus audio in WebM or Matroska. Check
`MediaRecorder.isTypeSupported()` before selecting a container and codec.

The default desktop WebKit/Safari compatibility identity (also selectable with
`--webkit`) matches Bun's JavaScriptCore more closely than the optional
`--chromium` identity. It presents macOS Safari 27.0 even on other operating systems, sets the
matching navigator vendor/platform, and omits Chromium User-Agent Client Hints.
This can help pages that compare their declared browser with JavaScript engine
behavior. The flag applies to every site and keeps the page sandbox enabled.

```sh
npx buninu-browser https://youtu.be/jf-pn0a-Twk -- --webkit
```

The casty package version must support non-Chromium CDP backends without
replacing their advertised identity or applying Chrome-specific page patches.
The default and explicit
`--webkit` profiles ignore CDP user-agent overrides. The same flag works with
`--headless` and screenshot mode. This is a compatibility workaround, not a
guarantee that a service will accept every session.

`<video>` and `<audio>` share one pipeline; an `<audio controls>` is a
300x32 control bar with no picture. Clicking plays or pauses, clicking the
progress track seeks, and page script has `play()`, `pause()`,
`currentTime` (settable), `duration`, `paused`, `ended` and the matching
events. wasmpeg decodes what its LGPL build supports (H.264, HEVC, VP8/VP9,
MPEG-4, Theora, MPEG-1/2; MP3, AAC, FLAC, Vorbis, Opus, WAV).

Sound uses the [audio server configured in Usage](#sound).

The controller
holds the connection, since renderers cannot open sockets. For media playback
it polls the server's playback cursor and measured sink latency; video follows
the reported audio progress, not the amount of PCM submitted or elapsed wall
time. Missing timing feedback holds the clock and is logged, rather than being
replaced by a fixed A/V delay. Audio queued ahead is bounded, including across
network stalls and decoder reopens.

Synchronization requires the standard PulseAudio timing query and an output
backend that reports its measured queue latency. jspulse provides a common
timing interface across ALSA, Windows, and OpenSL ES: ALSA uses hardware delay
and software queue measurements; Windows and OpenSL ES track buffer completion.
The shared Windows/ALSA mixer accounts for each stream separately.
Use a jspulse version that includes this timing support; older OpenSL ES
backends lack it. A server reporting zero latency while retaining an
unreported device queue cannot provide accurate synchronization.
Buffer-completion timing has buffer-sized resolution and does not measure
additional unreported downstream latency, such as Bluetooth output latency.
With `BUNINU_LOG`, `media sync` records reported audio progress, the latest
rendered video position, and the output queue/latency for diagnosis.

### Web Audio synthesis and sample playback

The initial [Web Audio](https://www.w3.org/TR/webaudio-1.1/) subset provides
`AudioContext` (`webkitAudioContext` is an alias), `OscillatorNode`, `GainNode`
and `AudioParam` scheduling. Sine, square, sawtooth and triangle oscillators
are synthesized in JavaScript in 128-sample blocks. Connected voices share
one stereo PCM stream per context through the existing audio output above;
no GPU or additional native library is needed. Suspend, close and navigation
release the context's output. `AudioBuffer`, `createBuffer()`,
`decodeAudioData()` and `AudioBufferSourceNode` support decoded sample playback,
offsets, duration, looping, rate/detune and ended events. Compressed audio uses
the existing WASM decoder and is resampled to the context rate; the current
software graph downmixes buffer channels before stereo output.
`BiquadFilterNode` provides software filtering through `createBiquadFilter()`.
Offline contexts and AudioWorklets are not implemented yet.

[Clumsy Bird](https://ellisonleao.github.io/clumsy-bird/) is an interactive
reference for sample playback, Canvas image patterns, detached image dimensions
and page-local primitive prototype extensions. Start with a click or Space;
Space also makes the bird fly. The page remains under SES and the renderer's
seccomp policy; shared host prototypes are not unfrozen. Prototype extension
methods belong to the page and are discarded on navigation. The live check
`bun test/manual-clumsy-bird.js buninu /tmp/clumsy-bird` records menu and gameplay
screenshots and verifies pointer/Space input with the ordinary headless backend.

The interactive reference is the [text-to-numbered musical notation page](https://drjohnjstest.blogspot.com/2023/10/text-to-numbered-musical-notation.html).
Its Play button and two-part playback use changing oscillator frequencies.
To run the live reference test, including a screenshot:

```sh
bun test/manual-numbered-music.js buninu /tmp/numbered-music
# Optional comparison; requires /usr/local/bin/chromium-headless-shell.
bun test/manual-numbered-music.js chromium /tmp/numbered-music-chromium
```

### WebAssembly address sizes

Web page renderers enable JavaScriptCore's Memory64 and Table64 support.
Bun currently disables these features by default. To use 32-bit Wasm
addresses only, start the browser with `BUNINU_WASM_MEMORY64=0`. The
controller and QML host retain their own runtime settings.

Some versions of JavaScriptCore accept ill-typed instructions in unreachable
code. On these versions the renderer scans the instruction stream and
runs a second check with [wasmparser](vendor/wasmparser/VENDORING.md)
when an unconditional branch may leave unchecked instructions. This
also applies to workers, streaming compilation and WebAssembly modules
loaded through the ES module map.

### Render scheduling

Set `BUNINU_RENDER_MIN_INTERVAL` to adjust the minimum delay before coalesced
DOM/Canvas redraws. The default is 16 ms; try 8 ms for more frequent updates:

```sh
env BUNINU_RENDER_MIN_INTERVAL=8 bun index.js --wayland URL
env BUNINU_RENDER_MIN_INTERVAL=8 bun index.js URL
```

Accepts integer milliseconds from 0 to 60000. Invalid values warn and fall back
to 16 ms. Zero removes the minimum delay, but retains asynchronous coalescing
and the adaptive delay based on the previous layout cost. This is not an FPS
guarantee or Casty's capture interval; shorter waits can increase CPU usage.
Restart the browser after changing it. The setting also applies to iframe
renderers, and only its validated numeric value is forwarded to the renderer
process; the ordinary renderer does not inherit the host environment.

Set `BUNINU_IDLE_PRIORITY=1` (experimental) to prioritize timed
`requestIdleCallback` requests at renderer task boundaries. Each scheduler
serves the earliest deadline first, breaking ties in registration order.
Callbacks share a 10 ms budget per boundary. Expired requests report zero
time remaining. New requests made during a callback wait for another
boundary. A running callback can still exceed the budget and delay rendering.
Untimed requests keep their normal scheduling.

```sh
env BUNINU_IDLE_PRIORITY=1 bun index.js URL
```

### Diagnostics

[`test/fixtures/browser-raw-demo.html`](test/fixtures/browser-raw-demo.html)
is a self-contained animated page for checking rendering, scrolling, and links
through Casty and bunterm. Serve it over a local HTTP server to reuse the visual
demo; it does not require external assets.

casty does not show the browser's stderr. Set `BUNINU_LOG=1` to also write
it to `buninu-browser.log` in the working directory, or set
`BUNINU_LOG=<path>` to choose the file. The log includes:

- page errors and page `console` output;
- per-phase load timings;
- classic script and ES module preparation, including `[script-cache] hit` or `miss`, script basename, source bytes, and milliseconds;
- renderer crashes and explicitly enabled watchdog kills.

The default SES renderer reuses prepared HTTP(S) classic scripts and ES modules of at least
64 KiB across browser runs. Modules up to 4 MiB qualify for disk reuse.
Larger modules use ordinary preparation. This leaves the separate 2 MiB
per-source limit for speculative in-page module preparation unchanged.
The controller hashes the fetched bytes and the
rewrite version with SHA-256. Module entries also retain import specifiers and attributes. Each page resolves
those imports and evaluates the code in its own realm. Large entries use lossless compression within the same disk budget.
Responses with `Cache-Control: no-store` skip the disk cache.
For explicitly public classic scripts from 1 to 16 MiB, the cache can also
reuse a rewrite when only verified literals change. It keeps compressed
source and literal positions separately by document and script origin.
These records expire after 24 hours and share a 32 MiB budget.
To clear it, remove the `buninu-browser/scripts` directory under
`$XDG_CACHE_HOME` (default `~/.cache`), `~/Library/Caches` on macOS, or
`%LOCALAPPDATA%` on Windows. The cache retains up to 256 MiB.

### Optional website data profiles

Cookies and Web Storage use memory by default. To retain persistent cookies,
localStorage, IndexedDB and Cache Storage between runs, set
`BUNINU_PERSISTENT=1`. For example, to use a separate test profile, run

```sh
BUNINU_PERSISTENT=1 bun index.js --headless --user-data-dir=/tmp/test-browser
```

The shell stores its files under `/tmp/test-browser/buninu-browser/` in
this example. Casty supplies its own root, typically `~/.casty/profile`.
The flag alone leaves persistence disabled. Without a root, Buninu uses
`$XDG_CONFIG_HOME/buninu-browser` (default `~/.config/buninu-browser`)
on Linux and Termux, `%LOCALAPPDATA%\buninu-browser` on Windows, or
`~/Library/Application Support/buninu-browser` on macOS. One browser
controller may write a profile at a time. Profile contents include unencrypted
login data. Keep this directory private.

Set **both** `BUNINU_PERSISTENT=1` and `BUNINU_RESTORE_SESSION=1` on
each run to also retain session cookies and the primary tab's sessionStorage
after clean shutdown. This restores storage only. It does not reopen URLs.
Closing a target explicitly clears its sessionStorage. An ordinary persistent
launch without restore ends the previous session. Forced termination can
lose pending changes. Embedders should await `browser.close()` and pass a
stable `restoreTabId` to `createBrowser` when restoring the same tab.

`BUNINU_INDEXEDDB_DIR` independently selects the directory for IndexedDB
and Cache Storage. It takes precedence over the profile's `indexeddb/`
subdirectory. Embedders can pass `indexedDBDirectory` to `createBrowser`
or `RendererHost`. An explicit `null` keeps these two stores in memory.
The directory can contain hashed database filenames, origin and database
metadata, and `cache-storage.sqlite`. Close the browser before deleting any files.

`--incognito` keeps all of the above website data in memory, even when a
directory was specified. The separate script cache described above is unchanged.
See [profile design and tests](test/PERSISTENCE.md) for fallback paths,
write scheduling and limitations.

Renderer and video-worker startup have no deadline. Document navigation also
waits until completion, failure, or explicit close. The browser does not enable
the renderer method watchdog by default: slow initialization or page work must
not kill the renderer. Internal callers can opt into a method watchdog through
`rendererTimeout`; this does not impose a startup or navigation deadline.

Renderers cannot open files under seccomp, so the controller collects their
output and writes the log.

```sh
BUNINU_LOG=1 npx buninu-browser github.com
```

## Experimental Wayland frontend

`bun index.js --wayland URL` opens a standard Wayland SHM window using
`WAYLAND_DISPLAY` and `XDG_RUNTIME_DIR`. Casty remains the default.
See [frontend details and limitations](frontends/wayland/README.md).
See the [experimental QML runtime and Flea/Omastorm container recipes](lib/qml/README.md)
for local QML applications. This does not yet provide full Quickshell/Flea/Omastorm
compatibility. For input checks, open `test/manual-pointer-scroll.html` through
either frontend.

## Open-source components

Thank you to the contributors and maintainers of the projects below.
In particular, we thank the [PDFium developers](https://pdfium.googlesource.com/pdfium/)
for the PDF engine and the [EmbedPDF team](https://github.com/embedpdf/embed-pdf-viewer/tree/v2/packages/pdfium)
for making it available to JavaScript through WebAssembly.

The integration form is intentionally different for each upstream:

| Component | Role | Source policy |
|---|---|---|
| **Happy DOM** | DOM, HTML elements, events, Web APIs, and selector matching | Vendored at an exact tag; accessed through project-owned adapters, with local changes recorded in [`patches/happy-dom/`](patches/happy-dom/) |
| **Happy DOM HTMLParser** | Fast path for ordinary HTML documents and fragments | Use through the project parser adapter. Keep scripts and subresource loading disabled until the renderer scheduler owns their lifecycle. |
| **parse5 and entities** | Tree construction for HTML with context-sensitive insertion modes, formatting recovery or complex character references, and streams from `document.open()` and `document.write()` | Pinned JavaScript bundle with [rebuild instructions](vendor/parse5/VENDORING.md). The adapter creates Happy DOM nodes and hands scripts to the renderer scheduler. |
| **Dropflow** | Structural reference for block formatting, anonymous boxes, and margin collapsing | Reference only: the layout is a clean reimplementation and no Dropflow source is copied; vendor an exact commit first if code is ever ported |
| **TermDOM** | Flex, grid, table, and invalidation references; hand-derived test cases | Port selected tests with per-file attribution (flex and grid so far); algorithms are written from the CSS specifications |
| **Chromium** | Behavioural reference; Linux syscall tables and the renderer seccomp policy structure | Use only BSD-3-Clause files, with attribution; Blink files under other licenses (such as the LGPL `html.css`) are not used |
| **WHATWG HTML Standard** | User-agent default styles | Adapt the suggested rendering rules (§15.3) with attribution under CC BY 4.0 |
| **CanvasKit** | Skia-based WASM rasterization and text shaping (SkParagraph with its bundled HarfBuzz) | Pin the official `canvaskit-wasm` release artifacts and integrity; do not vendor the full Skia repository or a separate HarfBuzz |
| **SES (Hardened JavaScript)** | First sandbox layer for page scripts: `lockdown()` and one compartment per document | Vendored at an exact npm release in [`vendor/ses/`](vendor/ses/), with local changes recorded in [`patches/ses/`](patches/ses/); page globals are project-owned bindings, never Happy DOM objects |
| **Acorn** | JavaScript parser used to give classic scripts browser-style shared globals under SES | Vendored unmodified at an exact npm release in [`vendor/acorn/`](vendor/acorn/) |
| **wasmparser** | Supplemental WebAssembly validation | An import-free Wasm build of wasmparser 0.264.0 with [reproduction instructions](vendor/wasmparser/VENDORING.md) |
| **PDFium** | CPU PDF rendering and editing | [@embedpdf/pdfium 2.15.1](vendor/pdfium/VENDORING.md), delivered as JS and WebAssembly. See [third-party notices](THIRD_PARTY_NOTICES.md). |
| **wasmpeg / FFmpeg** | CPU WebAssembly video decoding | Vendored `@wasmpeg/cpu` 1.0.1 under [`vendor/wasmpeg/`](vendor/wasmpeg/), licensed LGPL-2.1-or-later; the WASM remains a separate, replaceable file. See its [`VENDORING.md`](vendor/wasmpeg/VENDORING.md) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) |
| **Web Platform Tests** | Conformance testing | Use a pinned external checkout or sparse test snapshot; do not place the complete WPT repository in the runtime vendor tree |

These projects retain their respective licenses and attribution. Material that
is actually distributed in this repository is recorded in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), with license texts under
[`LICENSES/`](LICENSES/). Buninu Browser maintains its own render tree, browser
lifecycle, security model, layout integration, display list, and automation API.
