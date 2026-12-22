import {test,expect} from 'bun:test';
import {registrableDomain} from '../lib/network/public-suffix.js';
import {siteOf,CookieJar} from '../lib/network/cookie-jar.js';

test('schemeful site keys honor public and private suffixes, exceptions and canonical hostnames',()=>{
  expect(siteOf('https://a.b.example.co.uk:8443')).toBe('https://example.co.uk');
  expect(siteOf('http://a.example.github.io')).toBe('http://example.github.io');
  expect(siteOf('http://a.example.github.io')).not.toBe(siteOf('http://other.github.io'));
  expect(siteOf('http://a.city.kawasaki.jp')).toBe('http://city.kawasaki.jp');
  expect(siteOf('http://a.b.ck')).toBe('http://a.b.ck');
  expect(siteOf('https://a.www.ck')).toBe('https://www.ck');
  expect(siteOf('https://localhost:123')).toBe('https://localhost');
  expect(siteOf('https://[::1]:123')).toBe('https://[::1]');
  expect(siteOf('http://127.0.0.1:123')).toBe('http://127.0.0.1');
  expect(registrableDomain('co.uk')).toBe(null);
  expect(siteOf('https://x.domain.公司.cn')).toBe('https://domain.xn--55qx5d.cn');
});

test('public suffix cookies cannot cross tenants',()=>{
  const jar=new CookieJar();
  jar.store('https://a.example.github.io/',['root=x; Domain=github.io','yes=y; Domain=example.github.io']);
  expect(jar.header('https://b.example.github.io/')).toBe('yes=y');
  expect(jar.header('https://other.github.io/')).toBe('');
  jar.store('https://co.uk/',['own=x; Domain=co.uk']);
  expect(jar.header('https://co.uk/')).toBe('own=x');
  expect(jar.header('https://other.co.uk/')).toBe('');
});
