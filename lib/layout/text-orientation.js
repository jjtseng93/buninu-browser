// CSS Writing Modes §5.1. Keep common East Asian scripts and emoji upright
// in mixed text. A sideways run is shaped as a unit to preserve kerning.
export const UPRIGHT_TEXT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\p{Emoji_Presentation}\u3000-\u303f\uff01-\uff60]/u;
export function hasUprightText(text, style) {
  return style?.textOrientation !== "sideways" && (style?.textOrientation === "upright" || UPRIGHT_TEXT.test(text));
}
