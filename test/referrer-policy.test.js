import {expect, test} from 'bun:test';
import {NetworkService} from '../lib/network/network-service.js';
import {determineReferrer, parseReferrerPolicy, referrerPolicy, responseReferrerPolicy} from '../lib/network/referrer-policy.js';

const page = 'https://a.test/private?q=one#hash', full = 'https://a.test/private?q=one', origin = 'https://a.test/';
const other = 'https://b.test/', downgrade = 'http://b.test/';
test('policy keywords, legacy meta and ordered response header lists', () => {
  expect(parseReferrerPolicy(' , origin, SAME-ORIGIN, unknown')).toBe('same-origin');
  expect(responseReferrerPolicy([['Referrer-Policy','same-origin'],['referrer-policy',' unknown, never']])).toBe('same-origin');
  expect(responseReferrerPolicy([['Referrer-Policy','origin'],['referrer-policy','origin no-referrer']])).toBe('');
  expect(parseReferrerPolicy('bad token, origin')).toBe('');
  expect(parseReferrerPolicy('origin, never', true)).toBe('no-referrer');
  expect(referrerPolicy('always', true)).toBe('unsafe-url');
  expect(referrerPolicy('same-origin, origin')).toBe('');
  expect(referrerPolicy(' default ')).toBe('');
});
test('referrer reduction considers origin, trustworthy targets, credentials, fragments and 4096 bytes', () => {
  for (const [policy,same,cross,down] of [
    ['no-referrer','','',''], ['same-origin',full,'',''], ['origin',origin,origin,origin],
    ['strict-origin',origin,origin,''], ['origin-when-cross-origin',full,origin,origin],
    ['strict-origin-when-cross-origin',full,origin,''], ['no-referrer-when-downgrade',full,full,''],
    ['unsafe-url',full,full,full], ['',full,origin,''],
  ]) {
    expect([origin,other,downgrade].map(url=>determineReferrer(page,new URL(url),policy))).toEqual([same,cross,down]);
  }
  expect(determineReferrer(page,new URL('http://localhost/'),'strict-origin')).toBe(origin);
  expect(determineReferrer('https://user:pass@a.test/p#secret',new URL(other),'unsafe-url')).toBe(origin+'p');
  expect(determineReferrer('data:,hello',new URL(other),'unsafe-url')).toBe('');
  for (const n of [4096,4097]) {
    const source = origin.padEnd(n,'a');
    expect(determineReferrer(source,new URL(origin),'unsafe-url')).toBe(n===4096?source:origin);
  }
});
test('redirects accept the last known policy but cannot resurrect a removed path or header', async () => {
  const calls = [];
  const network = new NetworkService({fetch: async (url,init) => {
    calls.push(new Headers(init.headers).get('referer'));
    return calls.length===4 ? new Response('ok') : new Response(null,{status:302,headers:{
      location: origin+'hop'+calls.length, 'referrer-policy': calls.length===2?'unsafe-url, no-referrer, invalid':'unsafe-url',
    }});
  }});
  const result = await network.navigate(other,{referrer:page});
  expect(calls).toEqual([origin,origin,null,null]);
  expect(result.referrer).toBe('');
});
test('custom referrers cannot impersonate a foreign document or change CORS and fetch metadata', async () => {
  const calls = [];
  const network = new NetworkService({fetch:async (url,init)=>{
    const headers = new Headers(init.headers);
    calls.push(['referer','origin','sec-fetch-site'].map(k=>headers.get(k)));
    return new Response('ok',{headers:{'access-control-allow-origin':'https://a.test'}});
  }});
  for (const referrer of ['',origin+'p#hash',other+'spoof']) {
    await network.pageFetch({url:'https://a.test:444/',referrerPolicy:'unsafe-url',referrer},page);
  }
  expect(calls).toEqual([null,origin+'p',full].map(v=>[v,'https://a.test','same-site']));
});
test('different referrer policies separate inflight requests and Vary: Referer cache entries', async () => {
  const calls = [];
  const network = new NetworkService({fetch:async (url,init)=>{
    const value = new Headers(init.headers).get('referer');
    calls.push(value);
    return new Response(value,{headers:{vary:'Referer','cache-control':'max-age=120'}});
  }});
  const load = referrerPolicy => network.subresource(other,page,'image',{referrerPolicy});
  await Promise.all([load('unsafe-url'),load('no-referrer')]);
  expect(calls).toEqual([full,null]);
  await load('origin');
  await load('origin');
  expect(calls).toEqual([full,null,origin]);
});
