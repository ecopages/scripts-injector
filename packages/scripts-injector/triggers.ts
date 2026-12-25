/**
 * @packageDocumentation
 * The public `@ecopages/scripts-injector/triggers`: the loading conditions, for code that starts something other than a
 * script.
 */

import { holdEvents, readEventTypes, whenIdle, whenVisible } from './conditions.js';
import type { InteractionEventsString } from './types.js';

/** One loading condition, as a component declares it. */
export type LoadTrigger =
	| { 'on:idle': true; 'on:interaction'?: never; 'on:visible'?: never }
	| { 'on:interaction': InteractionEventsString; 'on:idle'?: never; 'on:visible'?: never }
	| { 'on:visible': true | string; 'on:idle'?: never; 'on:interaction'?: never };

/** The events held whatever the trigger is: losing one leaves the visitor with a control that did nothing. */
const ALWAYS_HELD = ['click', 'submit'];

/** How long events are held for a start that does not settle. A link that does nothing is worse than static HTML. */
const HOLD_LIMIT_MS = 10_000;

/**
 * Calls `start` once, when `trigger` fires for `element`, and keeps what the visitor does until it is ready.
 *
 * @remarks
 * For code that is more than a script tag, such as a component that has to hydrate: the promise `start` returns says
 * when the element can take events. The events of `on:interaction` are held until then and replayed in order. So are
 * `click` and `submit` under every trigger, and either starts it at once: a visitor who clicks does not wait for idle.
 * An event another handler has already prevented, such as a link click a router took, starts the element and is not
 * held.
 *
 * If `start` rejects, throws or takes longer than ten seconds, the error is logged and the events are replayed, so a
 * link or a form still works.
 *
 * @param start - Gets what fired: `idle`, `visible` or `interaction:<event>`.
 * @returns A function that removes the trigger. Call it when the element leaves the page. An event already held is
 * still replayed if its target is in the page by then.
 */
export function bindTrigger(
	element: Element,
	trigger: LoadTrigger,
	start: (reason: string) => Promise<void>,
): () => void {
	let ready: Promise<void> | undefined;
	/** `start` runs in a microtask, so `ready` is set when something it does, such as a focus, comes back here. */
	const begin = (reason: string): Promise<void> => {
		ready ??= withinLimit(Promise.resolve().then(() => start(reason)))
			.catch((error: unknown) => console.error('[scripts-injector] A trigger failed to start its element', error))
			.finally(unbind);
		return ready;
	};

	let interactions: string[] = [];
	let stopWaiting = (): void => {};
	if (trigger['on:idle'] !== undefined) stopWaiting = whenIdle(() => void begin('idle'));
	else if (trigger['on:visible'] !== undefined) {
		stopWaiting = whenVisible(element, trigger['on:visible'], () => void begin('visible'));
	} else interactions = readEventTypes(trigger['on:interaction']);

	const release = holdEvents(element, [...new Set([...interactions, ...ALWAYS_HELD])], (event) =>
		begin(`interaction:${event.type}`),
	);

	function unbind(): void {
		stopWaiting();
		release();
	}
	return unbind;
}

/** Rejects when `started` has not settled within {@link HOLD_LIMIT_MS}. */
function withinLimit(started: Promise<void>): Promise<void> {
	let timer: ReturnType<typeof setTimeout>;
	const limit = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new Error(`Not ready after ${HOLD_LIMIT_MS} ms`)), HOLD_LIMIT_MS);
	});
	return Promise.race([started, limit]).finally(() => clearTimeout(timer));
}
