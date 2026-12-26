import {Parser} from './source-imports.js';
import {encodingString} from './encoding-string.js';

// CreateDynamicFunction converts parameters from left to right, then the body.
// The parameter and body grammar boundaries must survive concatenation: an
// injected closing brace must never turn the body into an evaluated script.
export function dynamicFunctionSource(keyword, args, error, compilation) {
  const values=[];
  let trusted=args.length!==0;
  for(const arg of args){
    const inner=compilation?.scriptText(arg);
    if(inner===undefined)trusted=false;
    values.push(inner??encodingString(arg,error));
  }
  const body=values.length?values.pop():'';
  const prefix=`(${keyword} anonymous(${values.join(',')}\n) `;
  const source=`${prefix}{\n${body}\n})`;
  compilation?.check(source.slice(1,-1),trusted,'Function');
  let program;
  try {program=Parser.parse(source,{ecmaVersion:'latest'});}
  catch {throw error('SyntaxError','Invalid dynamic function source');}
  const expression=program.body[0]?.expression;
  if(program.body.length!==1||expression?.type!=='FunctionExpression'
    ||expression.start!==1||expression.end!==source.length-1||expression.body.start!==prefix.length)
    throw error('SyntaxError','Invalid dynamic function source');
  return source;
}
