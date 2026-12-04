// Copyright 2017 The Chromium Authors. BSD-3-Clause, see LICENSES/chromium.txt.
// Numeric Typed OM property types derived from Chromium css_properties.json5.
// Source commit: 251dafce093abafd988de84ab36d1a9e289ecdbd
// Source SHA-256: 0e23fed82d6de44c7aff99a674aa31b0db2cca52ebbe70451ce8a784a3cab4af
// Generated with tools/generate-typed-property-types.js; do not edit names.
// Empty masks mean this property accepts no CSSNumericValue, not that the
// CSS property itself is invalid. Keywords/images/unparsed values are separate.
export const typedNumericBits=Object.freeze({"number":1,"length":2,"angle":4,"time":8,"frequency":16,"resolution":32,"flex":64,"percent":128});
const groups=[
  [1,"-alternative-webkit-line-clamp-longhand -webkit-animation-iteration-count -webkit-column-count -webkit-flex-grow -webkit-flex-shrink -webkit-order -webkit-shape-image-threshold animation-iteration-count column-count flex-grow flex-line-count flex-shrink font-size-adjust font-weight line-clamp math-depth max-lines order orphans reading-order shape-image-threshold stroke-miterlimit widows z-index"],
  [2,"-webkit-border-after-width -webkit-border-before-width -webkit-border-end-width -webkit-border-start-width -webkit-column-rule-width -webkit-column-width -webkit-perspective border-block-end-width border-block-start-width border-bottom-width border-inline-end-width border-inline-start-width border-left-width border-right-width border-top-width column-height column-rule-width column-width contain-intrinsic-block-size contain-intrinsic-inline-size outline-offset outline-width path-length perspective row-rule-width scroll-margin-block-end scroll-margin-block-start scroll-margin-bottom scroll-margin-inline-end scroll-margin-inline-start scroll-margin-left scroll-margin-right scroll-margin-top"],
  [3,"border-image-outset tab-size"],
  [4,"offset-rotate"],
  [8,"-webkit-animation-delay -webkit-animation-duration -webkit-transition-delay -webkit-transition-duration animation-delay animation-duration transition-delay transition-duration"],
  [128,"-webkit-text-size-adjust font-stretch text-size-adjust"],
  [129,"-webkit-opacity border-image-slice fill-opacity flood-opacity opacity stop-opacity stroke-opacity"],
  [130,"-webkit-background-size -webkit-border-bottom-left-radius -webkit-border-bottom-right-radius -webkit-border-top-left-radius -webkit-border-top-right-radius -webkit-column-gap -webkit-flex-basis -webkit-logical-height -webkit-logical-width -webkit-margin-after -webkit-margin-before -webkit-margin-end -webkit-margin-start -webkit-max-logical-height -webkit-max-logical-width -webkit-min-logical-height -webkit-min-logical-width -webkit-padding-after -webkit-padding-before -webkit-padding-end -webkit-padding-start -webkit-shape-margin background-size baseline-shift block-size border-bottom-left-radius border-bottom-right-radius border-end-end-radius border-end-start-radius border-start-end-radius border-start-start-radius border-top-left-radius border-top-right-radius bottom column-gap column-rule-inset-cap-end column-rule-inset-cap-start column-rule-inset-junction-end column-rule-inset-junction-start cx cy fit-tolerance flex-basis font-size grid-column-gap grid-row-gap height inline-size inset-block-end inset-block-start inset-inline-end inset-inline-start left letter-spacing margin-block-end margin-block-start margin-bottom margin-inline-end margin-inline-start margin-left margin-right margin-top max-block-size max-height max-inline-size max-width min-block-size min-height min-inline-size min-width offset-distance padding-block-end padding-block-start padding-bottom padding-inline-end padding-inline-start padding-left padding-right padding-top r right row-gap row-rule-inset-cap-end row-rule-inset-cap-start row-rule-inset-junction-end row-rule-inset-junction-start rx ry scroll-padding-block-end scroll-padding-block-start scroll-padding-bottom scroll-padding-inline-end scroll-padding-inline-start scroll-padding-left scroll-padding-right scroll-padding-top shape-margin stroke-dashoffset stroke-width text-decoration-inset text-decoration-thickness text-indent text-underline-offset top vertical-align width word-spacing x y"],
  [131,"border-image-width line-height"],
  [194,"grid-auto-columns grid-auto-rows"],
];
let byProperty;
export function typedNumericPropertyMask(name){
  if(!byProperty){
    byProperty=new Map();
    for(const [mask,names]of groups)for(const name of names.split(" "))byProperty.set(name,mask);
  }
  return byProperty.get(name)??0;
}
