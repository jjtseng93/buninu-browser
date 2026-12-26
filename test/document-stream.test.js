import {test,expect} from 'bun:test';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {documentStream} from '../lib/happy-dom/document-stream.js';

test('document.open does not synthesize a doctype for markup with no declaration',()=>{
  const window=createInertWindow();
  try {
    const {document}=window;
    for(const markup of ['<!doctype html><p>one','<p>two','<!DoCtYpE html SYSTEM "about:legacy-compat"><p>three']){
      document.open();
      expect(document.doctype).toBeNull();
      const stream=documentStream(window,document,()=>{});
      for(const char of markup)stream.write(char);
      stream.close();
      const expected=markup.startsWith('<!');
      if(expected){
        expect(document.firstChild).toBe(document.doctype);
        expect(document.doctype.name).toBe('html');
        expect(document.doctype.systemId).toBe(markup.includes('SYSTEM')?'about:legacy-compat':'');
      }else{
        expect(document.doctype).toBeNull();
        expect(document.firstChild).toBe(document.documentElement);
      }
      expect(document.body.textContent).toBe(markup.split('<p>')[1]);
    }
  }finally {window.happyDOM.close();}
});
