// The browser never fetches a module. This optional maintainer check compares
// the files as shipped with the signed-off npm archive, without extracting it.
import { strict as assert } from "node:assert";

const version = "2.15.1";
const url = `https://registry.npmjs.org/@embedpdf/pdfium/-/pdfium-${version}.tgz`;
const integrity = "sha512-qDH4gEkGSQT0iM+07Hpm3LyvoB7PEFbW3Qyk6+LPkEYLJYfHagkHM1OzYlDq2EDOhJRguykTkzdMOT3/w27x5Q==";
const files = [
  ["dist/index.js", "vendor/pdfium/dist/index.js", "0e31ce6c207b371384392242c560b5e88d90221843dfbbaebf3f5cff1e22f2e0"],
  ["dist/pdfium.wasm", "vendor/pdfium/dist/pdfium.wasm", "5e4cd023c3dad4a895b3571ca573d3fc51bac6de48360d95283134385b954eaa"],
  ["LICENSE", "LICENSES/embedpdf.txt", "f5031b66adba8ef5ef57666deff980a7f2ccff5c8a8c22a8117e854d2b8dfcd3"],
  ["LICENSE.pdfium", "LICENSES/pdfium.txt", "b033ffb8fc19c23ca81f7e98019ab658cc6f4cf14587c7c6a2a67fb0f6ac0f5a"],
];

export async function checkPdfium(archive) {
  let entries;
  if (archive) {
    assert.equal("sha512-" + new Bun.CryptoHasher("sha512").update(archive).digest("base64"), integrity, "npm integrity");
    entries = await new Bun.Archive(archive).files();
  }
  for (const [source, path, hash] of files) {
    const bytes = await Bun.file(new URL("../" + path, import.meta.url)).bytes();
    assert.equal(new Bun.CryptoHasher("sha256").update(bytes).digest("hex"), hash, path);
    if (entries) assert(Buffer.from(bytes).equals(await entries.get("package/" + source).bytes()), source);
  }
}

if (import.meta.main) {
  const arg = Bun.argv[2];
  let archive;
  if (arg === "--upstream") {
    const response = await fetch(url);
    if (!response.ok) throw Error(`npm returned ${response.status}`);
    archive = await response.bytes();
  } else if (arg) archive = await Bun.file(arg).bytes();
  await checkPdfium(archive);
  console.log(`@embedpdf/pdfium@${version} matches ${archive ? "the npm archive" : "the pinned SHA-256 digests"}`);
}
