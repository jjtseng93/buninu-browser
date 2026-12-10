import * as PropertySymbol from '../PropertySymbol.js';
import Event from './Event.js';
import type IEventListenerOptions from './IEventListenerOptions.js';
import EventPhaseEnum from './EventPhaseEnum.js';
import WindowBrowserContext from '../window/WindowBrowserContext.js';
import BrowserErrorCaptureEnum from '../browser/enums/BrowserErrorCaptureEnum.js';
import type { TEventListener } from './TEventListener.js';
import type { TEventListenerObject } from './TEventListenerObject.js';
import type { TEventListenerFunction } from './TEventListenerFunction.js';
import type BrowserWindow from '../window/BrowserWindow.js';
import {beginEventPath,currentEventPath,clearEventPath} from '../../../../../../lib/happy-dom/event-path.js';

// Listener selection is separate from exposed AT_TARGET eventPhase. A nested
// synchronous dispatch saves/restores this scalar rather than allocating state
// per listener. It is never exposed to page script.
let captureDispatchEvent: Event | null = null;
const listenerOrder = new WeakMap<IEventListenerOptions, number>();
let nextListenerOrder = 0;
export function isCapturingEvent(event: Event): boolean {
	return captureDispatchEvent === event;
}

/**
 * Handles events.
 */
export default class EventTarget {
	// Used by HTMLElement to upgrade an existing element in-place when a custom element is defined.
	public declare static [PropertySymbol.customElementUpgradeTarget]: EventTarget | null;

	// Injected by WindowContextClassExtender
	protected declare [PropertySymbol.window]: BrowserWindow;

	public declare readonly [PropertySymbol.listeners]: {
		capturing: Map<string, TEventListener[]>;
		bubbling: Map<string, TEventListener[]>;
	};
	public declare readonly [PropertySymbol.listenerOptions]: {
		capturing: Map<string, IEventListenerOptions[]>;
		bubbling: Map<string, IEventListenerOptions[]>;
	};

	/**
	 * Constructor.
	 */
	constructor() {
		// When upgrading a custom element in-place, constructor() returns the existing
		// element. This propagates through the entire super() chain so the custom element's
		// constructor runs with `this` = the existing element (same mechanism real browsers use)
		//
		// It's also important to not initialize properties
		if ((<typeof EventTarget>this.constructor)[PropertySymbol.customElementUpgradeTarget]) {
			return <EventTarget>(
				(<typeof EventTarget>this.constructor)[PropertySymbol.customElementUpgradeTarget]
			);
		}

		this[PropertySymbol.listeners] = {
			bubbling: new Map(),
			capturing: new Map()
		};
		this[PropertySymbol.listenerOptions] = {
			bubbling: new Map(),
			capturing: new Map()
		};
	}

	/**
	 * Return a default description for the EventTarget class.
	 */
	public get [Symbol.toStringTag](): string {
		return 'EventTarget';
	}

	/**
	 * Adds an event listener.
	 *
	 * @param type Event type.
	 * @param listener Listener.
	 * @param options An object that specifies characteristics about the event listener.(currently only once)
	 * @param options.once
	 * @param options.signal An AbortSignal. The listener will be removed when the given AbortSignal object's abort() method is called.
	 */
	public addEventListener(
		type: string,
		listener: TEventListener,
		options?: boolean | IEventListenerOptions
	): void {
		options = typeof options === 'boolean' ? { capture: options } : options || {};
		const eventPhase = options.capture ? 'capturing' : 'bubbling';

		let listeners: TEventListener[] | undefined =
			this[PropertySymbol.listeners][eventPhase].get(type);
		let listenerOptions: IEventListenerOptions[];

		if (listeners) {
			listenerOptions = this[PropertySymbol.listenerOptions][eventPhase].get(type)!;
		} else {
			listeners = [];
			listenerOptions = [];
			this[PropertySymbol.listeners][eventPhase].set(type, listeners);
			this[PropertySymbol.listenerOptions][eventPhase].set(type, listenerOptions);
		}

		if (listeners.includes(listener)) {
			return;
		}

		listeners.push(listener);
		const record = { ...options };
		listenerOptions.push(record);
		listenerOrder.set(record, nextListenerOrder++);

		if (options.signal && !options.signal.aborted) {
			options.signal.addEventListener('abort', () => {
				this.removeEventListener(type, listener);
			});
		}
	}

	/**
	 * Adds an event listener.
	 *
	 * @param type Event type.
	 * @param listener Listener.
	 */
	public removeEventListener(type: string, listener: TEventListener): void {
		const bubblingListeners = this[PropertySymbol.listeners].bubbling.get(type);
		if (bubblingListeners) {
			const index = bubblingListeners.indexOf(listener);
			if (index !== -1) {
				bubblingListeners.splice(index, 1);
				this[PropertySymbol.listenerOptions].bubbling.get(type)!.splice(index, 1);
				return;
			}
		}

		const capturingListeners = this[PropertySymbol.listeners].capturing.get(type);
		if (capturingListeners) {
			const index = capturingListeners.indexOf(listener);
			if (index !== -1) {
				capturingListeners.splice(index, 1);
				this[PropertySymbol.listenerOptions].capturing.get(type)!.splice(index, 1);
			}
		}
	}

	/**
	 * Dispatches an event.
	 *
	 * @see https://www.w3.org/TR/DOM-Level-3-Events/#event-flow
	 * @see https://www.quirksmode.org/js/events_order.html#link4
	 * @param event Event.
	 * @returns The return value is false if event is cancelable and at least one of the event handlers which handled this event called Event.preventDefault().
	 */
	public dispatchEvent(event: Event): boolean {
		if (!(event instanceof Event)) {
			throw new this[PropertySymbol.window].TypeError(
				`Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.`
			);
		}

		// The "load" event is a special case. It should not bubble up to the window from the document.
		if (
			!event[PropertySymbol.dispatching] &&
			(event[PropertySymbol.type] !== 'load' || !event[PropertySymbol.target])
		) {
			event[PropertySymbol.dispatching] = true;
			event[PropertySymbol.target] = (<any>this)[PropertySymbol.proxy] || this;

			if (!currentEventPath(event)) beginEventPath(event,event[PropertySymbol.target]);
			try { this.#goThroughDispatchEventPhases(event); }
			finally {
				clearEventPath(event);
				event[PropertySymbol.dispatching] = false;
				event[PropertySymbol.eventPhase] = EventPhaseEnum.none;
				event[PropertySymbol.currentTarget] = null;
			}

			return !(event[PropertySymbol.cancelable] && event[PropertySymbol.defaultPrevented]);
		}

		this.#callDispatchEventListeners(event);

		return !(event[PropertySymbol.cancelable] && event[PropertySymbol.defaultPrevented]);
	}

	/**
	 * Adds an event listener.
	 *
	 * TODO:
	 * Was used by with IE8- and Opera. React believed Happy DOM was a legacy browser and used them, but that is no longer the case, so we should remove this method after that this is verified.
	 *
	 * @deprecated
	 * @param type Event type.
	 * @param listener Listener.
	 */
	public attachEvent(type: string, listener: TEventListener): void {
		this.addEventListener(type.replace('on', ''), listener);
	}

	/**
	 * Removes an event listener.
	 *
	 * TODO:
	 * Was used by IE8- and Opera. React believed Happy DOM was a legacy browser and used them, but that is no longer the case, so we should remove this method after that this is verified.
	 *
	 * @deprecated
	 * @param type Event type.
	 * @param listener Listener.
	 */
	public detachEvent(type: string, listener: TEventListener): void {
		this.removeEventListener(type.replace('on', ''), listener);
	}

	/**
	 * Destroys the node.
	 */
	public [PropertySymbol.destroy](): void {
		this[PropertySymbol.listeners].capturing.clear();
		this[PropertySymbol.listeners].bubbling.clear();
		this[PropertySymbol.listenerOptions].capturing.clear();
		this[PropertySymbol.listenerOptions].bubbling.clear();
	}

	/**
	 * Goes through dispatch event phases.
	 *
	 * @param event Event.
	 */
	#goThroughDispatchEventPhases(event: Event): void {
		const path = currentEventPath(event)!;
		// Direct non-Node targets (Window, Worker, AbortSignal, EventTarget)
		// invoke one listener list at AT_TARGET in registration order. DOM
		// paths still visit capture and bubble listeners in separate phases.
		if (path.length === 1 && !(<any>path[0].node)[PropertySymbol.nodeType]) {
			event[PropertySymbol.eventPhase] = EventPhaseEnum.atTarget;
			event[PropertySymbol.currentTarget] = path[0].node;
			this.#callDispatchEventListeners(event, true);
			return;
		}
		const previousCapture = captureDispatchEvent;
		captureDispatchEvent = event;
		try {
			for (let i = path.length - 1; i >= 0; i--) {
				event[PropertySymbol.eventPhase] = path[i].atTarget
					? EventPhaseEnum.atTarget : EventPhaseEnum.capturing;
				event[PropertySymbol.currentTarget] = path[i].node;
				path[i].node.dispatchEvent(event);
				if (event[PropertySymbol.propagationStopped] || event[PropertySymbol.immediatePropagationStopped]) {
					event[PropertySymbol.eventPhase] = EventPhaseEnum.none;
					event[PropertySymbol.currentTarget] = null;
					return;
				}
			}
		} finally {
			captureDispatchEvent = previousCapture;
		}
		for (let i = 0; i < path.length; i++) {
			const atTarget = path[i].atTarget;
			if (!atTarget && !event[PropertySymbol.bubbles]) continue;
			event[PropertySymbol.eventPhase] = atTarget ? EventPhaseEnum.atTarget : EventPhaseEnum.bubbling;
			event[PropertySymbol.currentTarget] = path[i].node;
			path[i].node.dispatchEvent(event);
			if (event[PropertySymbol.propagationStopped] || event[PropertySymbol.immediatePropagationStopped]) break;
		}
		event[PropertySymbol.eventPhase] = EventPhaseEnum.none;
		event[PropertySymbol.currentTarget] = null;
	}

	/**
	 * Handles dispatch event listeners.
	 *
	 * @param event Event.
	 */
	#callDispatchEventListeners(event: Event, direct = false): void {
		const window = this[PropertySymbol.window];
		const browserSettings = window ? new WindowBrowserContext(window).getSettings() : null;
		const capturing = !direct && isCapturingEvent(event);
		const eventPhase = capturing ? 'capturing' : 'bubbling';

		// We need to clone the arrays because the listeners may remove themselves while we are iterating.
		let listeners = this[PropertySymbol.listeners][eventPhase].get(event.type)?.slice();
		let optionsList = this[PropertySymbol.listenerOptions][eventPhase].get(event.type)?.slice();
		if (direct) {
			const entries = ['capturing', 'bubbling'].flatMap(phase =>
				(this[PropertySymbol.listeners][phase].get(event.type) ?? []).map((listener, index) => ({
					listener, options:this[PropertySymbol.listenerOptions][phase].get(event.type)![index]
				})));
			entries.sort((a, b) => listenerOrder.get(a.options)! - listenerOrder.get(b.options)!);
			listeners = entries.map(entry => entry.listener);
			optionsList = entries.map(entry => entry.options);
		}

		if (listeners && listeners.length) {
			const listenerOptions = optionsList!;

			for (let i = 0, max = listeners.length; i < max; i++) {
				const listener = listeners[i];
				const options = listenerOptions[i];

				if (options?.passive) {
					event[PropertySymbol.isInPassiveEventListener] = true;
				}

				// We can end up in a never ending loop if the listener for the error event on Window also throws an error.
				if (
					window &&
					(this !== <EventTarget>window || event.type !== 'error') &&
					!browserSettings?.disableErrorCapturing &&
					browserSettings?.errorCapture === BrowserErrorCaptureEnum.tryAndCatch
				) {
					if ((<TEventListenerObject>listener).handleEvent) {
						let result: any;
						try {
							result = (<TEventListenerObject>listener).handleEvent.call(listener, event);
						} catch (error) {
							window[PropertySymbol.dispatchError](<Error>error);
						}

						if (result instanceof Promise) {
							result.catch((error) => window[PropertySymbol.dispatchError](error));
						}
					} else {
						let result: any;
						try {
							result = (<TEventListenerFunction>listener).call(this, event);
						} catch (error) {
							window[PropertySymbol.dispatchError](<Error>error);
						}

						if (result instanceof Promise) {
							result.catch((error) => window[PropertySymbol.dispatchError](error));
						}
					}
				} else {
					if ((<TEventListenerObject>listener).handleEvent) {
						(<TEventListenerObject>listener).handleEvent.call(listener, event);
					} else {
						(<TEventListenerFunction>listener).call(this, event);
					}
				}

				event[PropertySymbol.isInPassiveEventListener] = false;

				if (options?.once) {
					// At this time, listeners and listenersOptions are cloned arrays. When the original value is deleted,
					// The value corresponding to the cloned array is not deleted. So we need to delete the value in the cloned array.
					listeners.splice(i, 1);
					listenerOptions.splice(i, 1);
					this.removeEventListener(event.type, listener);
					i--;
					max--;
				}

				if (event[PropertySymbol.immediatePropagationStopped]) {
					return;
				}
			}
		}

		if (!capturing) {
			// Only call on* handlers if they are defined as part of the class interface (via
			// propertyEventListeners or as an own property on a non-EventTarget class), not arbitrary
			// properties assigned at runtime on plain EventTarget instances. (issue #1895)
			const onEventName = 'on' + event.type.toLowerCase();
			const propertyEventListeners = (<any>this)[PropertySymbol.propertyEventListeners];

			// Check if this on* handler is defined as part of the class interface:
			// 1. Via propertyEventListeners Map (used by Element, Document, etc.)
			//    For these classes, we always try to get the listener since the getter handles
			//    lazy evaluation of attribute-based event listeners.
			// 2. As an own property on a subclass of EventTarget that defines on* handlers
			//    (used by MediaQueryList, AbortSignal, etc.)
			//    Plain EventTarget instances should not have arbitrary on* properties called.
			const hasClassDefinedHandler =
				!propertyEventListeners &&
				Object.hasOwn(this, onEventName) &&
				this.constructor.name !== 'EventTarget';

			if (propertyEventListeners || hasClassDefinedHandler) {
				const eventListener = propertyEventListeners?.get(onEventName) ?? (<any>this)[onEventName];

				if (typeof eventListener === 'function') {
					// We can end up in a never ending loop if the listener for the error event on Window also throws an error.
					if (
						window &&
						(this !== <EventTarget>window || event.type !== 'error') &&
						!browserSettings?.disableErrorCapturing &&
						browserSettings?.errorCapture === BrowserErrorCaptureEnum.tryAndCatch
					) {
						let result: any;
						try {
							result = eventListener(event);
						} catch (error) {
							window[PropertySymbol.dispatchError](<Error>error);
						}

						if (result instanceof Promise) {
							result.catch((error) => window[PropertySymbol.dispatchError](error));
						}
					} else {
						eventListener(event);
					}
				}
			}
		}
	}
}
