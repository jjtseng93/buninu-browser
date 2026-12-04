import {nativeCustomElementDefinition} from '../../../../../../lib/happy-dom/custom-element-registry-state.js';
import type BrowserWindow from '../window/BrowserWindow.js';
import * as PropertySymbol from '../PropertySymbol.js';
import WindowBrowserContext from '../window/WindowBrowserContext.js';
import type Element from '../nodes/element/Element.js';

/**
 * Custom element reaction stack.
 *
 * @see https://html.spec.whatwg.org/multipage/custom-elements.html#custom-element-reactions-stack
 */
export default class CustomElementReactionStack {
	private window: BrowserWindow;

	/**
	 * Constructor.
	 *
	 * @param window Window.
	 */
	constructor(window: BrowserWindow) {
		this.window = window;
	}

	/**
	 * Enqueues a custom element reaction.
	 *
	 * @see https://html.spec.whatwg.org/multipage/custom-elements.html#enqueue-a-custom-element-callback-reaction
	 * @see https://html.spec.whatwg.org/multipage/custom-elements.html#enqueue-an-element-on-the-appropriate-element-queue
	 * @param element Element.
	 * @param callbackName Callback name.
	 * @param [args] Arguments.
	 */
	public enqueueReaction(element: Element, callbackName: string, args?: any[]): void {
		// If a polyfill is used, [PropertySymbol.registry] may be undefined
		const definition = nativeCustomElementDefinition(element);

		if (!definition) {
			return;
		}

		// Callback ownership follows the actual definition even after adoption.
		// A scoped definition may also create elements in another document.
		if (!(element instanceof definition.elementClass)) {
			return;
		}

		// According to the spec, we should use a queue for each element and then invoke the reactions in the order they were enqueued asynchronously.
		// However, the browser seem to always invoke the reactions synchronously.
		// TODO: Can we find an example where the reactions are invoked asynchronously? In that case we should use a queue for those cases.

		switch (callbackName) {
			case 'connectedCallback':
				if (definition.lifecycleCallbacks.connectedCallback) {
					const returnValue: any = definition.lifecycleCallbacks.connectedCallback?.call(element);

					/**
					 * It is common to import dependencies in the connectedCallback() method of web components.
					 * As Happy DOM doesn't have support for dynamic imports yet, this is a temporary solution to wait for imports in connectedCallback().
					 *
					 * @see https://github.com/capricorn86/happy-dom/issues/1442
					 */
					if (returnValue instanceof Promise) {
						const asyncTaskManager = new WindowBrowserContext(this.window).getAsyncTaskManager();
						if (asyncTaskManager) {
							const taskID = asyncTaskManager.startTask();
							returnValue
								.then(() => asyncTaskManager.endTask(taskID))
								.catch(() => asyncTaskManager.endTask(taskID));
						}
					}
				}
				break;
			case 'disconnectedCallback':
				if (definition.lifecycleCallbacks.disconnectedCallback) {
					definition.lifecycleCallbacks.disconnectedCallback.call(element);
				}
				break;
			case 'attributeChangedCallback':
				if (
					definition.lifecycleCallbacks.attributeChangedCallback &&
					args?.length &&
					definition.observedAttributes.has(args[0])
				) {
					definition.lifecycleCallbacks.attributeChangedCallback.apply(element, <any>args);
				}
				break;
		}
	}
}
