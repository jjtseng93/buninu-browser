// Subresource Integrity §3.3. Invalid tokens do not participate in the
// choice of algorithm. Hash the original bytes once even for multiple pins.
const Hasher=Bun.CryptoHasher;
const token=/^(sha256|sha384|sha512)-([A-Za-z0-9+/_-]+={0,2})(?:\?[!-~]*)?$/;
const normalized=value=>value.replace(/=+$/,'').replaceAll('-','+').replaceAll('_','/');
export function matchesIntegrity(bytes,metadata){
  if(!metadata)return true;
  const expected=[];
  let strongest='';
  for(const item of metadata.split(/[\t\n\f\r ]+/)){
    const match=token.exec(item);
    if(!match||match[1]<strongest)continue;
    if(match[1]!==strongest){
      strongest=match[1];
      expected.length=0;
    }
    expected.push(normalized(match[2]));
  }
  if(!strongest)return true;
  const digest=new Hasher(strongest).update(bytes).digest('base64');
  return expected.includes(normalized(digest));
}
