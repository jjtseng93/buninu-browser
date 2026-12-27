import {expect, test} from 'bun:test';

test('a module awaiting a dynamically inserted stylesheet completes without a resize or geometry read', async () => {
  // Host scripting replaces globals such as fetch on the renderer's global
  // object. Keep it out of later tests that navigate to local documents.
  const child = Bun.spawn([process.execPath, Bun.fileURLToPath(new URL('./fixtures/dynamic-sheet-module.js', import.meta.url))], {
    stdout:'pipe', stderr:'pipe',
  });
  const [code, output, error] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ]);
  expect({code, error}).toEqual({code:0, error:''});
  expect(JSON.parse(output)).toEqual({requests:['https://sheet.test/theme.css'], title:'Ready'});
});
