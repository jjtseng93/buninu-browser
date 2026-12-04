import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

test('required functional selector arguments reject empty and whitespace-only values on every query path',()=>{
 const {window,document}=parseHTMLDocument('<div id="x"><span></span></div>');
 try{
  const element=document.getElementById('x');
  for(const name of ['not','has','host','host-context','nth-child','nth-last-child','nth-of-type','nth-last-of-type','lang','dir','state']){
   for(const argument of ['', ' ', '\n\t'])for(const query of [s=>document.querySelector(s),s=>document.querySelectorAll(s),s=>element.matches(s),s=>document.querySelector('.absent'+s),s=>document.createDocumentFragment().querySelector(s)]){
    let error;try{query(':'+name+'('+argument+')')}catch(e){error=e}
    expect(error?.name).toBe('SyntaxError');
   }
  }
  for(const name of ['is','where'])for(const argument of ['', ' ', '\n\t']){
   expect(element.matches(':'+name+'('+argument+')')).toBeFalse();
   expect(document.querySelector(':'+name+'('+argument+')')).toBeNull();
  }
  expect(document.querySelector(':is(:not(),#x)')).toBe(element);
  expect(document.querySelector(':not(#absent)')).toBe(document.documentElement);
 }finally{window.happyDOM.close()}
});
