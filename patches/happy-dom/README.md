# Happy DOM patch queue

The vendored Happy DOM tree is based on upstream tag `v20.14.5`, commit
`0d4cdbe7442af49d16b49ddf1acf7cc9684ed318`:

- Upstream: <https://github.com/capricorn86/happy-dom>
- Vendored tree: `vendor/happy-dom`
- Patch paths are relative to the root of the upstream Happy DOM repository.

Every patch applies in numeric order to a checkout of that commit, and the
whole queue reproduces `vendor/happy-dom/packages/happy-dom/src` exactly:

```sh
for patch in patches/happy-dom/0*.patch; do
  git -C vendor/happy-dom apply --check "../../$patch" &&
  git -C vendor/happy-dom apply "../../$patch"
done
```

For the already-patched vendored tree, check each patch independently in
reverse without modifying files (this is not a sequential queue removal):

```sh
for patch in $(ls -r patches/happy-dom/0*.patch); do
  git -C vendor/happy-dom apply --reverse --check "../../$patch"
done
```

## Patch manifest

| Patch | Modified upstream file | Reason | Verification |
|---|---|---|---|
| `0020-selector-functions-and-sibling-query-order.patch` | `query-selector/SelectorParser.ts`, `query-selector/QuerySelector.ts` | Parse multiline pseudo arguments and preserve real subject tree order in sibling queries. | `bun test test/selector-query-order.test.js` |

| Patch | Modified upstream file | Reason | Verification |
|---|---|---|---|
| `0001-use-bun-entity-adapter.patch` | `packages/happy-dom/src/utilities/XMLEncodeUtility.ts` | Route entity decoding through the project-owned `Bun.markdown.render()` adapter instead of installing the external `entities` package. | `bun test test/entities-adapter.test.js` |
| `0002-use-bun-platform-adapters.patch` | `packages/happy-dom/src/file/FileReader.ts`, `packages/happy-dom/src/nodes/html-image-element/HTMLImageElement.ts`, `packages/happy-dom/src/web-socket/WebSocket.ts` | Route the remaining static package imports through project-owned adapters backed by Bun APIs, so importing the DOM tree does not require installing npm dependencies. | `bun test test/html-parser.test.js test/happy-dom-platform-adapters.test.js` |
| `0003-defer-script-events-to-renderer.patch` | `packages/happy-dom/src/nodes/html-script-element/HTMLScriptElement.ts` | Suppress Happy DOM's synthetic load/error event when its own script loader is disabled; the renderer fetches and executes scripts and dispatches the real outcome itself. | `bun test test/page-scripts.test.js` (`page-inserted scripts run; innerHTML scripts do not; on* handlers fire`) |
| `0004-insert-adjacent-html-in-order.patch` | `packages/happy-dom/src/nodes/element/Element.ts` | `insertAdjacentHTML` inserted the parsed nodes one at a time, which reversed their order at `afterbegin` and `afterend`; insert the parsed fragment as a whole. | `bun test test/page-scripts.test.js` (`insertAdjacentHTML keeps the order of the inserted nodes at every position`) |
| `0005-invalidate-matches-on-structure-changes.patch` | `packages/happy-dom/src/query-selector/QuerySelector.ts` | `Element.matches()` cached results that were invalidated only by changes to the elements the matcher visited, so structural pseudo-classes and sibling combinators stayed stale after a child list change, and `:has()` after any change in the subtree; register the parent of every visited element, and do not cache `:has()` matches. | `bun test test/happy-dom-matches.test.js` |
| `0006-parse-css-escapes-in-selectors.patch` | `packages/happy-dom/src/query-selector/SelectorParser.ts` | The group scan treated a comma, space, quote, or parenthesis that belonged to a CSS escape (`\,`, `\31 `, `\"`, `\(`) as a combinator or grouping character, and a type selector stopped at the first backslash, so `\64 iv` and `my\-el` did not parse. Escapes are consumed first (CSS Syntax §4.3.7) and every identifier is decoded with `cssUnescape`, which maps zero, surrogates and code points past U+10FFFF to U+FFFD instead of throwing `RangeError`. | `bun test test/page-scripts.test.js -t "selectors with CSS escapes"` |
| `0007-scope-content-models-to-html-namespace.patch` | `packages/happy-dom/src/html-parser/HTMLParser.ts` | HTML content-model rules (implied end tags, forbidden descendants) apply only to elements in the HTML namespace, not to SVG or MathML elements that share a local name. | `bun test test/html-rcdata.test.js` |
| `0008-serialize-cdata-sections.patch` | `packages/happy-dom/src/xml-serializer/XMLSerializer.ts` | Preserve CDATA sections in the existing recursive XML serializer, including nested nodes and namespace state. | `bun test test/cdata-section.test.js` |
| `0009-defer-all-image-loading-to-renderer.patch` | `packages/happy-dom/src/nodes/html-image-element/HTMLImageElement.ts` | Disabled image loading also covers data URLs and invalid-source errors, so they do not race the renderer. Depends on `0002`. | `bun test test/raster-codecs.test.js test/happy-dom-platform-adapters.test.js` |
| `0010-parse-title-and-textarea-as-rcdata.patch` | `packages/happy-dom/src/config/HTMLElementConfig.ts`, `packages/happy-dom/src/config/HTMLElementConfigContentModelEnum.ts`, `packages/happy-dom/src/html-parser/HTMLParser.ts` | `<title>` and `<textarea>` were parsed as ordinary elements, so markup inside them became child elements. Parse their content as RCDATA (HTML §13.2.5.2): text up to the matching end tag, with character references decoded, CR/CRLF normalised, NUL replaced, and one leading LF dropped in a textarea. Only HTML-namespace elements take this path. | `bun test test/html-rcdata.test.js` |
| `0011-keep-empty-mutation-old-value.patch` | `packages/happy-dom/src/mutation-observer/MutationRecord.ts` | `oldValue` used `||`, so an empty old value was reported as `null`; use `??`. | `bun test test/mutation-record-old-value.test.js` |
| `0012-parse-mathml-namespace.patch` | `packages/happy-dom/src/html-parser/HTMLParser.ts` | `<math>` and its descendants were created in the HTML namespace. Put them in the MathML namespace (HTML §13.2.6.5), return to HTML for start tags inside the text integration points `mi`, `mo`, `mn`, `ms` and `mtext` (except `mglyph` and `malignmark`), let MathML elements self-close like SVG ones, and let an end tag close the latest open element in either spelling, so `</mtext>` closes an HTML child of the `mtext`. | `bun test test/mathml-parsing.test.js` |
| `0013-defer-iframe-loading-to-renderer.patch` | `packages/happy-dom/src/nodes/html-iframe-element/HTMLIFrameElement.ts` | With Happy DOM's own frame loading disabled, a `srcdoc` iframe still got a Happy DOM child frame holding a second parsed copy of the document, plus a synthetic `load` beside the renderer's real one, and an iframe with `src` got a synthetic `error`. The renderer loads every frame and fires its outcome, so build no child frame and dispatch nothing. | `bun test test/qml-webengine.test.js test/iframe-srcdoc-sandbox.test.js` |
| `0014-scan-compound-selector-groups-once.patch` | `packages/happy-dom/src/query-selector/QuerySelector.ts` | Collect independent compound selector matches in one document-order traversal with one dependency per visited descendant. | `bun test test/happy-dom-matches.test.js test/selector-api-errors.test.js` |
| `0015-record-insertion-siblings.patch` | `packages/happy-dom/src/nodes/node/Node.ts` | Capture the siblings at append and insertion time so structural selectors update across batched moves. | `bun test test/sibling-state-invalidation.test.js` |
| `0016-trim-stale-selector-dependencies.patch` | `packages/happy-dom/src/query-selector/QuerySelector.ts` | Discard invalidated selector dependencies when a query revisits an element. | `bun test test/happy-dom-matches.test.js` |
| `0017-match-type-selector-lists-by-tag.patch` | `packages/happy-dom/src/query-selector/QuerySelector.ts` | Match lists of type selectors with one tag lookup per descendant while retaining query invalidation and tree order. | `bun test test/happy-dom-matches.test.js test/resource-elements.test.js` |
| `0018-inert-template-contents.patch` | HTML parser, document, node, HTML element and template element | Use the template contents document during parsing and cloning. Defer custom-element upgrades until import into a live document or insertion. | `bun test test/node-document-transfer.test.js test/declarative-shadow-dom.test.js` |
| `0019-history-url-without-hashchange.patch` | History and Location | Update the inert DOM URL without firing hashchange for a History API rewrite. | `bun test test/cdp-navigation-url.test.js` |
| `0021-shadow-host-at-target-dispatch.patch` | `packages/happy-dom/src/event/EventTarget.ts`, `packages/happy-dom/src/nodes/html-label-element/HTMLLabelElement.ts` | Separate capture-listener selection from AT_TARGET phase, dispatch composed nonbubbling events to shadow hosts, and keep label activation out of capture. | `bun test test/shadow-focus-delegation.test.js test/event-dispatch-state.test.js test/form-disabled.test.js` |

### `0006` against upstream `SelectorParser.ts`

Upstream `v20.14.5` splits a selector with `SELECTOR_GROUP_REGEXP`. Its groups
are a combinator (` `, `,`, `+`, `>`, `~`) and a grouping character (`(`, `)`,
`[`, `]`, `"` or `'`). A backslash is not special there, so the character after
it is what the scan sees. The type-selector alternative is
`[a-zA-Z0-9\u00A0-\uFFFF-]+`, which also stops at `\`.

| Selector | Upstream | With `0006` |
|---|---|---|
| `style\=\"\"` | each `"` changes the quote depth, then the type selector stops at `\`, so the selector is rejected | both escapes stay in one type selector; `cssUnescape` yields `style=""` |
| `.x\,y > span` | the comma starts another selector in the list | `\,` stays in the class; `>` is still the child combinator |
| `\64 iv` | the space after the hex escape is a descendant combinator, and `\` is not a type-selector character | `\64 ` is one escape (U+0064), so the type is `div` |
| `my\-el` | the type selector matches `my` and then fails on `\-el` | the type is `my-el` |
| `#\110000 x` | `String.fromCodePoint` throws `RangeError` | the escape decodes to U+FFFD, as in Chromium's `ConsumeEscape` |

The patched group expression matches an escape first
(`\[0-9a-fA-F]{1,6}\s?` or `\[\s\S]`) and skips it. Combinators and grouping
characters move to groups 2 and 3. Type selectors, ids, classes and attribute
names may contain the same escapes and are all decoded with `cssUnescape`.

### `0007` and `0010`: HTML parsing rules do not apply to SVG

`HTMLParser.ts` must use HTML content-model rules and the RCDATA fast path
only for nodes in the HTML namespace. Treating an SVG `<title>` as HTML
RCDATA repeatedly consumed later markup without closing the lowercase SVG
node, deleting following controls and preventing Hextris initialization.
`0007` scopes the content models; `0010` adds RCDATA with the same namespace
check. Validation: `bun test test/html-rcdata.test.js`; live game
<https://hextris.io/>. The same rule preserves SVG title text and following
SVG/HTML siblings.

### `0008`: XML CDATA serialization

The project DOM adapter supplies genuine CDATA nodes. The XML serializer uses a
private recursive method, so its type switch needs one local branch to emit the
CDATA delimiters without escaping its data. HTML fragment serialization remains
in the project adapter and escapes CDATA as ordinary text.

### `0009`: renderer-owned image loading

Previously data URLs and invalid sources escaped the disabled-loading setting
and raced the renderer, dispatching duplicate load/error events and probing
encoded images twice. DOM-only adapter tests explicitly enable loading; page
images remain owned by the renderer.

Keep each local Happy DOM change in a separate numbered patch and add it to
this table with its reason and focused test. When updating Happy DOM, regenerate
and re-check the queue against the new pinned commit before changing the version
record in `THIRD_PARTY_NOTICES.md`.

### `0020`: multiline function arguments and sibling-query order

Functional pseudo-class arguments accept CSS newlines and empty lists; the
project parser then validates each function's grammar. The tokenizer no longer
misreads `:is(\n.x)` as a simple `:is` pseudo.

Queries containing sibling combinators visit subject elements in tree order
and match the complete chain right-to-left. The former forward walk could reach
a parent's following sibling before a matching nested child, fabricate sibling
positions, duplicate results or leave an Element query's subtree. Existing
compound/descendant-only paths are unchanged. Native dependency registration
remains shared with matches(). Focused checks: `bun test test/selector-query-order.test.js`.

### 0022 — Scoped custom-element registry associations

Private registry identity selects native element construction, parser creation,
cloning and upgrade callbacks. Waiting/null shadow roots remain unupgraded until
initialize() associates them. Existing upgraded elements retain their definition
for lifecycle callbacks after adoption. The page-facing implementation lives in
lib/renderer/custom-element-registry.js and the private association/construction
helpers; the patch does not expose native registry maps or symbols.

Written independently with Chromium BSD behavior as a reference; Happy DOM
source changes remain under its existing MIT license. No new dependencies.

`0025-template-child-traversal.patch` keeps parsed template contents in their
DocumentFragment so a document TreeWalker continues past the template to its siblings.

`0026-range-boundary-order.patch` compares range endpoints at their common
ancestor and uses a validated cursor for sequential sibling traversal.
`0027-letter-spacing-normal.patch` accepts the initial CSS keyword when setting
letter spacing through CSSOM.

`0028-ascii-token-boundaries.patch` preserves Unicode spaces in DOMTokenList names.

`0029-selector-identifier-spaces.patch` keeps non-ASCII spaces inside selector identifiers.
`0030-validate-before-query-cache.patch` parses selectors before caching first matches so invalid selectors consistently throw.
`0031-query-compound-lists-once.patch` shares a document-order traversal for independent compound lists and stops at the first querySelector match.

`0032-pre-listing-leading-newline.patch` consumes the first line feed immediately
after an HTML pre or listing start tag. Covered by `test/html-rcdata.test.js`.

`0033-html-headings-foreign-integration.patch` closes headings at the appropriate
level, recognizes HTML image tokens and MathML HTML integration points, and
parses xmp, noembed and noframes as raw text. Covered by `test/html-rcdata.test.js`.

`0034-foreign-html-boundaries.patch` uses the current namespace for CDATA,
foreign attributes and HTML breakout tokens. Covered by `test/mathml-parsing.test.js`
and the HTML foreign-fragment cases.

`0035-html-implicit-head-end.patch` ignores duplicate head start tags and
switches to the existing body for non-metadata elements or non-whitespace
text in the head. Covered by `test/html-parser.test.js`.

`0036-unquoted-attribute-values.patch` follows the HTML unquoted attribute
value state. Keep equals signs in query parameters and recover embedded
quotes and other unexpected characters. Covered by `test/html-parser.test.js`.

`0037-document-open-doctype.patch` leaves a newly opened stream without
a doctype until the parser actually emits one. Covered by
`test/document-stream.test.js`.

`0038-open-without-synthetic-tree.patch` moves the inert parser's scaffold
to its own write path. The renderer starts its document stream from an empty
tree, without reporting insertions of synthetic nodes to mutation observers.
Covered by `test/document-stream.test.js`.

`0039-document-write-input-continuation.patch` retains the character run
immediately following a parser script for incomplete written tokens and
prevents a stray comment end marker from duplicating its leading text.
Covered by `test/document-write-insertion.test.js`.

`0040-ascii-start-tag-open.patch` requires an ASCII letter after `<` to start a tag.
This keeps text like `<3` and MathML operators intact and lets a following
`<` introduce a real start or end tag. Covered by `test/html-parser.test.js`.

`0041-is-value-serialization.patch` checks for an authored `is` attribute
through the DOM API before serializing a customized built-in's internal
value. This avoids relying on the backing map's attribute-key encoding.
Covered by `test/html-sanitizer.test.js`.

`0042-shadow-template-references.patch` serializes a shadow root's reference
target and non-global custom element registry after the existing flags.
Covered by `test/shadow-reference-target.test.js`.

`0043-sourced-submit-event.patch` composes the native submit event when
a submitter exists, allowing the event path to reach the submitter's tree
scope. A submission without a submitter exposes null.
Covered by `test/shadow-reference-target.test.js`.
