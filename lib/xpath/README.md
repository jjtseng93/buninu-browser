# XPath engine core

`compileXPath(source, resolvePrefix)` returns an internal syntax tree. The
optional resolver is a normalized callable from the renderer's Web IDL bridge;
it is invoked only when a prefixed name test is compiled. Its exceptions are
preserved and it is not retained in the resulting tree. Unresolved prefixes
throw `NamespaceError`; invalid expressions throw `SyntaxError`.

`evaluateXPath(tree, contextNode)` accepts real engine DOM nodes, not page
wrappers. It returns a string, number, boolean, or a document-ordered array of
engine nodes with duplicates removed. The renderer is responsible for wrapping
nodes, result type conversion, Web IDL argument checks, per-realm prototypes and
iterator invalidation. There is no DOM mutation hook or startup work here.

Evaluation includes XPath 1.0 expressions, axes, predicates and the core
function library. Namespace nodes are not represented, matching Chromium's
empty namespace-axis result. Detached and shadow tree roots remain separate;
`id()` uses the context tree scope (document or shadow root). Ordering maps are
local to one evaluation, so later DOM changes cannot reuse stale ordering.
The parser never creates executable JavaScript from XPath text.

References: XPath 1.0 (`https://www.w3.org/TR/1999/REC-xpath-19991116/`), local
WPT `domxpath/`, and the permissively licensed Blink files listed in `NOTICE`.
No external runtime dependency, native binding or generated parser is used.
