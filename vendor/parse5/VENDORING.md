# HTML parser for document streams

`parser.js` bundles the JavaScript parser from [parse5 8.1.1](https://www.npmjs.com/package/parse5/v/8.1.1)
and its character decoder from [entities 9.0.0](https://www.npmjs.com/package/entities/v/9.0.0).
The renderer imports the bundle before enabling seccomp. The generated
`getParser()` initializes the parser tables on demand. It performs no file
access. [Third-party notices](../../THIRD_PARTY_NOTICES.md) lists both licenses.

## Rebuilding

The reference build used Bun `1.5.0-canary.1+086e1593d` on aarch64 Linux.
Start in an empty temporary directory. This extracts the pinned npm archives
as ordinary files and does not install dependencies or execute package scripts.

```sh
set -eu
mkdir -p node_modules
bun - <<'JS'
for (const [name, version, expected] of [
  ['parse5','8.1.1','EcR/6WDcU7b2N3vQSxKALCk9lXGtUMQxXio008OEMBE0kavu/7JLfBEeFPzi43nMqVDSbEn3QCK+BMCc9zO//w=='],
  ['entities','9.0.0','oJFNDJg3kTPwAD1cNn2+WmUq4wFoo09npc3Ydf1D7ED4smRiWrsKnaLxykrTWgyGEcusc87P5dxlAleol9kpkg==']
]) {
  const source = 'https://registry.npmjs.org/' + name + '/-/' + name + '-' + version + '.tgz';
  const bytes = await (await fetch(source)).bytes();
  if (Bun.SHA512.hash(bytes, 'base64') !== expected) throw Error('Bad digest for ' + name);
  for (const [path, file] of await new Bun.Archive(bytes).files()) {
    if (!/^package\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(path) || path.includes('..')) continue;
    await Bun.write('node_modules/' + name + '/' + path.slice(8), file);
  }
}
JS
printf "export function getParser(){return require('parse5').Parser;}\n" > parser-factory.js
bun build parser-factory.js --target=bun --outfile=parser.js
printf '%s  parser.js\n' 49d44bc3059d39da07dbcd74ef37872bb997cbd41430a646621887b60dd8e8aa | sha256sum -c -
```

Copy `parser.js` to `vendor/parse5/parser.js` and the two
`node_modules/<name>/LICENSE` files to `LICENSES/<name>.txt`.
Keep the adapter in `lib/happy-dom/` separate from this generated bundle.
