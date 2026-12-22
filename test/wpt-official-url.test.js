import {test,expect} from 'bun:test';
import {officialURL} from './wpt/official-url.js';

test('official WPT runners use the manifest HTTPS flags including generated service workers',()=>{
  for(const file of ['/a.any.serviceworker.html','/test/a.any.serviceworker-module.html?q=1',
    '/test.https.any.worker.html','/test.any.html?wpt_flags=h2&wpt_flags=https'])
    expect(officialURL({file})).toBe('https://web-platform.test:18443'+file);
  for(const file of ['/test.any.sharedworker.html','/test.https.x/a.html?q=.https.','/serviceworker.test.html'])
    expect(officialURL({file})).toBe('http://web-platform.test:18000'+file);
  expect(officialURL({file:'/x',meta:{https:true}})).toBe('https://web-platform.test:18443/x');
});
