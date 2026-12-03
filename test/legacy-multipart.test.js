import {test,expect} from 'bun:test';
import {legacyMultipart} from '../lib/renderer/legacy-multipart.js';

test('legacy multipart encodes names, values and filenames but preserves file bytes',async()=>{
 const file=new File([new Uint8Array([0,255,128,13,10])],'中文"\r\n.txt',{type:'application/octet-stream'});
 const result=await legacyMultipart([['中文\n"','中文\r🙂'],['upload',file]],'big5');
 const boundary=result.contentType.split('boundary=')[1];
 const raw=Buffer.from(result.body).toString('latin1');
 const chinese='\xa4\xa4\xa4\xe5';
 expect(result.method).toBe('POST');
 expect(raw).toBe(`--${boundary}\r\nContent-Disposition: form-data; name="${chinese}%0D%0A%22"\r\n\r\n${chinese}\r\n&#128578;\r\n--${boundary}\r\nContent-Disposition: form-data; name="upload"; filename="${chinese}%22%0D%0A.txt"\r\nContent-Type: application/octet-stream\r\n\r\n\0\xff\x80\r\n\r\n--${boundary}--\r\n`);
});

test('legacy multipart uses native File metadata without invoking author getters',async()=>{
 const file=new File(['payload'],'safe');
 Object.defineProperties(file,{name:{get(){throw Error('name')}},type:{get(){throw Error('type')}},arrayBuffer:{value(){throw Error('bytes')}}});
 const result=await legacyMultipart([['f',file]],'windows-1252');
 const raw=new TextDecoder().decode(result.body);
 expect(raw).toContain('filename="safe"');expect(raw).toContain('application/octet-stream');expect(raw).toContain('payload');
});
