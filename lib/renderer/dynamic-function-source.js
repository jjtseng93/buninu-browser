import {Parser} from '../../vendor/acorn/dist/acorn.mjs';
import {encodingString} from './encoding-string.js';

// CreateDynamicFunction converts parameters from left to right, then the body.
// The parameter and body grammar boundaries must survive concatenation: an
// injected closing brace must never turn the body into an evaluated script.
export function dynamicFunctionSource(keyword, args, error) {
  const values=[];
  for(let index=0;index<args.length;index++)values.push(encodingString(args[index],error));
  const body=values.length?values.pop():'';
  const prefix=`(${keyword} anonymous(${values.join(',')}\n) `;
  const source=`${prefix}{\n${body}\n})`;
  let program;
  try {program=Parser.parse(source,{ecmaVersion:'latest'});}
  catch {throw error('SyntaxError','Invalid dynamic function source');}
  const expression=program.body[0]?.expression;
  if(program.body.length!==1||expression?.type!=='FunctionExpression'
    ||expression.start!==1||expression.end!==source.length-1||expression.body.start!==prefix.length)
    throw error('SyntaxError','Invalid dynamic function source');
  return source;
}
