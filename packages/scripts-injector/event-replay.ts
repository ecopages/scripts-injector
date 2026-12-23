/**
 * @packageDocumentation
 * Holds a user event while scripts load, then plays it again on the element the user targeted.
 */

/**
 * Event types whose default action is cancelled while the event is held, because the
 * replay performs it again. Any other default action (typing, focus, the click that follows
 * a tap) cannot be repeated from script, so it is left to happen at once.
 */
const REPLAYED_DEFAULTS = new Set(['click', 'submit']);

/** Event interfaces a clone keeps, most specific first. Not every browser defines all of them. */
const EVENT_INTERFACES = [
	'PointerEvent',
	'WheelEvent',
	'DragEvent',
	'MouseEvent',
	'KeyboardEvent',
	'InputEvent',
	'FocusEvent',
	'CustomEvent',
] as const;

type EventConstructor = new (type: string, init?: EventInit) => Event;

/**
 * Clones an event with its interface and properties.
 *
 * @remarks
 * An event has a property for each member of its own init dictionary, so it can be passed as
 * that dictionary. `TouchEvent` is the exception: its lists have to be arrays.
 */
export function cloneEvent(event: Event): Event {
	if (typeof TouchEvent !== 'undefined' && event instanceof TouchEvent) {
		return new TouchEvent(event.type, {
			bubbles: event.bubbles,
			cancelable: event.cancelable,
			composed: event.composed,
			touches: Array.from(event.touches),
			targetTouches: Array.from(event.targetTouches),
			changedTouches: Array.from(event.changedTouches),
			ctrlKey: event.ctrlKey,
			shiftKey: event.shiftKey,
			altKey: event.altKey,
			metaKey: event.metaKey,
		});
	}

	for (const name of EVENT_INTERFACES) {
		const EventInterface = window[name] as EventConstructor | undefined;
		if (EventInterface && event instanceof EventInterface) return new EventInterface(event.type, event);
	}

	return new Event(event.type, event);
}

/**
 * Stops an event and returns a function that replays it.
 *
 * @remarks
 * A click replays with `.click()` and a submit with `requestSubmit()`, so navigation and form
 * submission still happen. Everything else replays as a clone. The target is read now, because
 * `composedPath()` is empty once dispatch ends; it sees through shadow roots, unlike `event.target`.
 */
export function holdEvent(event: Event): () => void {
	const target = event.composedPath()[0] ?? event.target;

	event.stopImmediatePropagation();
	if (REPLAYED_DEFAULTS.has(event.type)) event.preventDefault();

	if (event.type === 'click' && target instanceof HTMLElement) return () => target.click();

	if (event.type === 'submit' && target instanceof HTMLFormElement) {
		const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
		/** `requestSubmit()` throws for a submitter that has left the form since. */
		return () => target.requestSubmit(submitter?.form === target ? submitter : null);
	}

	const clone = cloneEvent(event);
	return () => target?.dispatchEvent(clone);
}
