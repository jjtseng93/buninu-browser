import { expect, test } from "bun:test";
import { sheetTraits, observedSheetAttributes } from "../lib/style/selector-traits.js";

test('state dependencies preserve adjacent pseudos, boundaries and nested groups', () => {
  expect(sheetTraits('@media all{input:VALID:disabled:lang(en):dir(ltr){color:red}}')).toMatchObject({
    validity:true, textValueState:true, controlState:true, language:true, directionality:true,
  });
  expect(sheetTraits('input:user-invalid:enabled-extra:lang:dir{}')).toMatchObject({
    validity:false, textValueState:true, controlState:false, language:false, directionality:false,
  });
  expect(sheetTraits('input:invalid-extra:autofill-more{}').textValueState).toBeFalse();
});

test("validity dependencies include nested and escaped selectors but not declaration text", () => {
  expect(sheetTraits('@media (min-width:1px) { form:invalid > label { color:red } }').validity).toBeTrue();
  expect(sheetTraits(String.raw`fieldset:v\61lid { color:green }`).validity).toBeTrue();
  expect(sheetTraits('.ordinary { content:":invalid" }').validity).toBeFalse();
  expect(sheetTraits('input:user-invalid { color:red }').validity).toBeFalse();
});

test("finds :has() compounds and sibling-target compounds in a sheet", () => {
  const traits = sheetTraits(`
    /* .ignored:has(a) {} */
    .a:has(> img), .b .c:has(+ .d)::before { color: red }
    @media (min-width: 1px) { .e { color: blue } }
    .f:has(.g) .h, .i { color: green }
    li:first-child + li .x, ul > li:last-child ~ li { color: black }
    .esc\\:a .y:not([data-z="a b"]) { color: white }
  `);
  expect([...traits.hasCompounds]).toEqual([".a:has(> img)", ".c:has(+ .d)", ".f:has(.g)"]);
  expect(traits.hasSiblings).toBe(true);
  expect([...traits.siblingTargetCompounds]).toEqual(["li:first-child + li"]);
  expect([...traits.structuralCompounds]).toEqual(["li:first-child", "li:last-child"]);
  expect(traits.descendantFeatures.has(".esc:a")).toBe(true);
  expect(traits.firstChild && traits.lastChild).toBe(true);
});

test("focus pseudo-class features retain their complete names", () => {
  const traits = sheetTraits('.a:focus .x{}.b:focus-visible .x{}.c:focus-within .x{}');
  expect(traits.descendantStateCompounds.map(entry=>entry.states)).toEqual([[":focus"],[":focus-visible"],[":focus-within"]]);
});

test("media conditions and hex escape terminators cannot create state-dependent ancestors", () => {
  const rules = sheetTraits(String.raw`
    @layer components {
      @media (hover:hover) and (pointer:fine) {
        .\[\&\:not\(\:focus-within\)\]\:sr-only:not(:focus-within) { color:green }
        .\31 23:hover > .icon { color:blue }
        .parent:focus-within .label { color:red }
      }
    }`);
  expect(rules.descendantStateCompounds).toEqual([
    {states:[":hover"], required:[".123"], alternatives:[]},
    {states:[":focus-within"], required:[".parent"], alternatives:[]},
  ]);
  expect(sheetTraits('@media (hover:hover) and (pointer:fine) { .box {} }').hover).toBeFalse();
  // A second space after the hex terminator really is a combinator.
  expect(sheetTraits(String.raw`.a\62  :hover .icon{}`).descendantFeatures.has(".ab")).toBeTrue();
});

test("repeated compounds retain each rule's descendant targets and sibling dependencies", () => {
  const traits = sheetTraits(String.raw`
    .menu\:wide:hover > .first {}
    .menu\:wide:hover > #second {}
    .menu\:wide:hover + .neighbor .third {}
  `);
  expect([...traits.descendantTargets.get(".menu:wide")]).toEqual([".first", "#second"]);
  expect(traits.siblingFeatures.has(".menu:wide")).toBeTrue();
  expect(traits.siblingStateFeatures.has(":hover")).toBeTrue();
  expect([...traits.descendantTargets.get(".neighbor")]).toEqual([".third"]);
});

test("nested rule groups retain their first selector's invalidation dependencies", () => {
  const traits=sheetTraits('@media(min-width:1px){@layer app{.panel:focus-within .label{color:red}.panel:has([data-open]){color:blue}}}');
  expect(traits.descendantStateCompounds.map(entry=>entry.states)).toEqual([[":focus-within"]]);
  expect([...traits.hasCompounds]).toEqual(['.panel:has([data-open])']);
  expect(traits.descendantFeatures.has('.panel')).toBe(true);
});

test("functional alternatives constrain state invalidation without assuming negated requirements", () => {
  const traits = sheetTraits(':is(.a,.b):focus-within .x{}:where(.outer > .target,button):focus .x{}:not(:is(.a,.b)):focus .x{}');
  expect(traits.descendantStateCompounds.map(entry=>entry.alternatives))
    .toEqual([[[[".a"],[".b"]]],[[[".target"],["t:button"]]],[]]);
});

test("observed attributes include nested, subject and escaped selectors", () => {
  const traits = sheetTraits(String.raw`@media (min-width:1px){[data-open] .x:has([aria-expanded="true"]){} }
    :is([title],[data-foo\:bar]){}.x[DATA-STATE]{}[ns|data-mode]{}[|data-empty]{}[data\2d escaped]{}`);
  expect([...traits.observedAttributes].sort()).toEqual(["aria-expanded","data-empty","data-escaped","data-foo:bar","data-mode","data-open","data-state","title"]);
});

test('upgrade and fragment dependencies use normalized pseudo names', () => {
  for (const sheet of ['x-foo:DEFINED{} #bar:Target{}', String.raw`@media all{x-foo:d\65 fined{} #bar:t\61 rget{}}`]) {
    expect(sheetTraits(sheet)).toMatchObject({defined:true, target:true});
  }
  expect(sheetTraits('x-foo:defined-other{} #bar:target-extra{} p{content:":defined :target"}'))
    .toMatchObject({defined:false, target:false});
});

test('adjacent nested rules retain selector dependencies across empty and nonempty blocks', () => {
  const result = sheetTraits(`
    @layer app { @media all {
      .a:hover .b { content: ":disabled" }
      .c:valid .d {}
    } }
    .e:lang(en) > .f { content: ":target" }
  `);
  expect(result.validity).toBeTrue();
  expect(result.language).toBeTrue();
  expect(result.target).toBeFalse();
  expect(result.controlState).toBeFalse();
  for (const name of ['.a', '.c', '.e']) expect(result.descendantFeatures.has(name)).toBeTrue();
});

test('only simple host arguments exclude ordinary light DOM attribute dependencies', () => {
  const {all, nonHost} = observedSheetAttributes(`
    :host([wide]:not([src])) .content {}
    :host([src]:not([wide])) {}
    :host(:has([data-child])) {}
    :host-context([data-parent]) {}
    ::slotted([wide]) {}`);
  expect([...all].sort()).toEqual(['data-child', 'data-parent', 'src', 'wide']);
  expect([...nonHost].sort()).toEqual(['data-child', 'data-parent', 'wide']);
});
