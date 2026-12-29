// The HTML tokenizer's processing-instruction grammar is narrower than the
// XML Name syntax used by createProcessingInstruction. The final '?' is
// optional in HTML and the first '>' ends the data, even inside a quote.
const target = /^\?([a-zA-Z_][a-zA-Z_0-9-]*)(?=[\t\n\f\r ?]|$)[\t\n\f\r ]*/;
const reserved = /^(?:xml|xml-stylesheet)$/i;

export function enableProcessingInstructions(parser) {
  // parse5 currently sends <?...> through its bogus-comment state. Only
  // this opener starts a comment token with one consumed character. Keep
  // normal comments, including <!--?name-->, on the comment path.
  const {tokenizer}=parser;
  const create=tokenizer._createCommentToken;
  tokenizer._createCommentToken=function(offset) {
    create.call(this,offset);
    if(offset===1)this.currentToken.instruction=true;
  };
  const append=parser._appendCommentNode;
  parser._appendCommentNode=function(token,parent) {
    if(token.instruction) {
      const raw=token.data, match=target.exec(raw);
      const stream=tokenizer.preprocessor;
      const eof=stream.pos>=stream.html.length;
      if(eof&&raw==='?')return;
      if(match&&!reserved.test(match[1])) {
        if(eof)return;
        const data=raw.slice(match[0].length,raw.endsWith('?')?-1:undefined);
        const doc=parent.ownerDocument??parent;
        const node=doc.createProcessingInstruction(match[1],data);
        this.treeAdapter.appendChild(parent,node);
        return;
      }
    }
    append.call(this,token,parent);
  };
}
