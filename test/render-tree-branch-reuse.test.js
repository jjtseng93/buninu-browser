import { expect, test } from 'bun:test';

test('retained render branches match full builds after style-only and geometry reads', async () => {
  const child = Bun.spawn([process.execPath, new URL('./fixtures/render-tree-branch-reuse.js', import.meta.url).pathname],
    {stdout:'pipe',stderr:'pipe'});
  const [code,out,error]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
  expect({code,error}).toEqual({code:0,error:''});
  expect(out).toContain('retained branches identical');
},20_000);
