import {expect,test} from 'bun:test';
import {NetworkService} from '../lib/network/network-service.js';

const site='https://forms.test',other='https://other.test',final='https://last.test';
const post={body:new TextEncoder().encode('q=text'),contentType:'application/x-www-form-urlencoded',referrer:site+'/'};
for(const frame of [true,false])test(`${frame?'iframe':'top-level'} navigation redirects strip GET Origin and taint cross-origin form POSTs`,async()=>{
 for(const code of [301,302,303,307,308])for(const foreign of [false,true]){
   const seen=[];
   const network=new NetworkService({fetch:async(url,init)=>{
     const {method,body}=init,headers=new Headers(init.headers);
     seen.push([method,headers.get('origin'),headers.get('content-type'),body?new TextDecoder().decode(body):null]);
     return seen.length===1?new Response(null,{status:code,headers:{location:final+'/continue'}})
       :seen.length===2?new Response(null,{status:307,headers:{location:site+'/done'}}):new Response('ok');
   }});
   const url=(foreign?other:site)+'/form';
   if(frame)await network.subresource(url,post.referrer,'iframe',{post});
   else await network.navigate(url,{post});
   const expected=code<=303?['GET',null,null,null]:['POST','null',post.contentType,'q=text'];
   expect(seen).toEqual([['POST',site,post.contentType,'q=text'],expected,expected]);
 }
});

test('a same-origin 307 preserves form Origin, encoding and body',async()=>{
 const seen=[];
 const network=new NetworkService({fetch:async(url,init)=>{
   seen.push([init.method,new Headers(init.headers).get('origin'),new TextDecoder().decode(init.body)]);
   return seen.length===1?new Response(null,{status:307,headers:{location:'/submit'}}):new Response('ok');
 }});
 await network.subresource(site+'/form',post.referrer,'iframe',{post});
 expect(seen).toEqual(Array(2).fill(['POST',site,'q=text']));
});
