// The hidden attribute is enumerated. Missing and empty are distinct.
export function hiddenState(value) {
  if (value == null) return false;
  return /^until-found$/i.test(value) ? 'until-found' : true;
}
