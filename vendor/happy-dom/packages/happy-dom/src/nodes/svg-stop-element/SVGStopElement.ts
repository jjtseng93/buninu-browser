import * as PropertySymbol from '../../PropertySymbol.js';
import SVGAnimatedNumber from '../../svg/SVGAnimatedNumber.js';
import SVGElement from '../svg-element/SVGElement.js';

// The offset accepts an SVG number or percentage, including values outside [0, 1].
function readOffset(value: string | null): string | null {
	const match = /^[\t\n\r ]*([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(%?)[\t\n\r ]*$/.exec(value ?? '');
	if (!match) return null;
	const number = Math.fround(Number(match[1]));
	return Number.isFinite(number) ? String(match[2] ? Math.fround(number / 100) : number) : null;
}

/**
 * SVG Stop Element.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/API/SVGStopElement
 */
export default class SVGStopElement extends SVGElement {
	// Internal properties
	public [PropertySymbol.offset]: SVGAnimatedNumber | null = null;

	/**
	 * Returns offset.
	 *
	 * @returns Offset.
	 */
	public get offset(): SVGAnimatedNumber {
		if (!this[PropertySymbol.offset]) {
			this[PropertySymbol.offset] = new SVGAnimatedNumber(
				PropertySymbol.illegalConstructor,
				this[PropertySymbol.window],
				{
					getAttribute: () => readOffset(this.getAttribute('offset')),
					setAttribute: (value) => this.setAttribute('offset', value)
				}
			);
		}
		return this[PropertySymbol.offset];
	}
}
