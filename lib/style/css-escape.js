// CSSOM serialize an identifier, shared by CSS.escape and Typed OM.
export function cssEscape(value) {
  const input = String(value);
  let output = "";
  for (let index = 0; index < input.length; index++) {
    const code = input.codePointAt(index);
    const character = String.fromCodePoint(code);
    if (code > 0xffff) index++;
    if (code === 0) { output += "\uFFFD"; continue; }
    if ((code >= 1 && code <= 31) || code === 127
      || (index === 0 && code >= 48 && code <= 57)
      || (index === 1 && input[0] === "-" && code >= 48 && code <= 57)) {
      output += `\\${code.toString(16)} `;
    } else if (index === 0 && character === "-" && input.length === 1) {
      output += "\\-";
    } else if (code >= 128 || character === "-" || character === "_"
      || (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      output += character;
    } else {
      output += `\\${character}`;
    }
  }
  return output;
}

// CSSOM serialize a string (not JSON: control characters use CSS hex escapes).
export function serializeCssString(value) {
  let result='"';
  for (const character of String(value)) {
    const code=character.codePointAt(0);
    if (code===0) result+='\uFFFD';
    else if (code<=31||code===127) result+='\\'+code.toString(16)+' ';
    else result+=(character==='"'||character==='\\'?'\\':'')+character;
  }
  return result+'"';
}
