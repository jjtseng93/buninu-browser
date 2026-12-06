import MouseEvent from './MouseEvent.js';
import type IPointerEventInit from './IPointerEventInit.js';

const halfPi = Math.PI / 2;
const radians = Math.PI / 180;

function principalTilt(degrees: number): number {
	const angle = degrees % 180;
	return angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle;
}

function wrapAngle(value: number, period: number): number {
	if (value >= 0 && value <= period) return value;
	const remainder = value % period;
	return remainder < 0 || (remainder === 0 && value > 0) ? remainder + period : remainder;
}

/**
 *
 */
export default class PointerEvent extends MouseEvent {
	public readonly pointerId: number;
	public readonly width: number;
	public readonly height: number;
	public readonly pressure: number;
	public readonly tangentialPressure: number;
	public readonly tiltX: number;
	public readonly tiltY: number;
	public readonly twist: number;
	public readonly altitudeAngle: number;
	public readonly azimuthAngle: number;
	public readonly pointerType: string;
	public readonly isPrimary: boolean;
	public readonly coalescedEvents: PointerEvent[];
	public readonly predictedEvents: PointerEvent[];

	/**
	 * Constructor.
	 *
	 * @param type Event type.
	 * @param [eventInit] Event init.
	 */
	constructor(type: string, eventInit: IPointerEventInit | null = null) {
		super(type, eventInit);

		this.pointerId = eventInit?.pointerId ?? 0;
		this.width = eventInit?.width ?? 1;
		this.height = eventInit?.height ?? 1;
		this.pressure = eventInit?.pressure ?? 0;
		this.tangentialPressure = eventInit?.tangentialPressure ?? 0;
		this.tiltX = eventInit?.tiltX ?? 0;
		this.tiltY = eventInit?.tiltY ?? 0;
		this.twist = eventInit?.twist ?? 0;
		this.altitudeAngle = eventInit?.altitudeAngle ?? halfPi;
		this.azimuthAngle = eventInit?.azimuthAngle ?? 0;
		const hasTilt = eventInit?.tiltX !== undefined || eventInit?.tiltY !== undefined;
		const hasAngles = eventInit?.altitudeAngle !== undefined || eventInit?.azimuthAngle !== undefined;
		if (hasTilt && !hasAngles) {
			const x = principalTilt(this.tiltX), y = principalTilt(this.tiltY);
			const flat = Math.abs(x) === 90 || Math.abs(y) === 90;
			const tx = Math.tan(x * radians), ty = Math.tan(y * radians);
			this.altitudeAngle = flat ? 0 : x === 0 || y === 0
				? halfPi - Math.abs(x || y) * radians : Math.atan2(1, Math.hypot(tx, ty));
			this.azimuthAngle = flat && x !== 0 && y !== 0 ? 0 : wrapAngle(Math.atan2(ty, tx), 2 * Math.PI);
		} else if (hasAngles && !hasTilt) {
			const altitude = wrapAngle(this.altitudeAngle, halfPi);
			const azimuth = wrapAngle(this.azimuthAngle, 2 * Math.PI);
			if (altitude === 0) {
				this.tiltX = azimuth === halfPi || azimuth === 3 * halfPi ? 0 : 90 * Math.sign(Math.cos(azimuth));
				this.tiltY = azimuth % Math.PI === 0 ? 0 : 90 * Math.sign(Math.sin(azimuth));
			} else {
				const slope = Math.tan(altitude);
				this.tiltX = Math.round(Math.atan(Math.cos(azimuth) / slope) / radians) || 0;
				this.tiltY = Math.round(Math.atan(Math.sin(azimuth) / slope) / radians) || 0;
			}
		}
		this.pointerType = eventInit?.pointerType ?? '';
		this.isPrimary = eventInit?.isPrimary ?? false;
		this.coalescedEvents = eventInit?.coalescedEvents ?? [];
		this.predictedEvents = eventInit?.predictedEvents ?? [];
	}

	public getCoalescedEvents = (): PointerEvent[] => this.coalescedEvents;

	public getPredictedEvents = (): PointerEvent[] => this.predictedEvents;
}
