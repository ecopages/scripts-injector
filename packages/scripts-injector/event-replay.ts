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
	'TouchEvent',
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
 * that dictionary.
 */
export function cloneEvent(event: Event): Event {
	for (const name of EVENT_INTERFACES) {
		const EventInterface = window[name] as EventConstructor | undefined;
		if (EventInterface && event instanceof EventInterface) return new EventInterface(event.type, event);
	}

	return new Event(event.type, event);
}

/** Elements that handle a click themselves, so a label around them does not pass it to its control. */
const CLICK_OWNERS = 'a[href], button, input, select, textarea, label';

/**
 * Dispatches a replayed click, and makes sure a label still activates its control.
 *
 * @remarks
 * Firefox skips that default action for a synthetic click that follows a real mouse press, so the
 * control is clicked here when the browser has not done it.
 */
function dispatchClick(target: EventTarget, click: Event): void {
	const owner = target instanceof Element ? target.closest(CLICK_OWNERS) : null;
	const control = owner instanceof HTMLLabelElement ? owner.control : null;
	if (!control) {
		target.dispatchEvent(click);
		return;
	}

	let activated = false;
	const onControlClick = (): void => {
		activated = true;
	};
	control.addEventListener('click', onControlClick, true);
	const allowed = target.dispatchEvent(click);
	control.removeEventListener('click', onControlClick, true);
	if (allowed && !activated) control.click();
}

/**
 * Stops an event and returns a function that replays it.
 *
 * @remarks
 * A clone of a click performs the default action, as a user's click does. It is used rather than
 * `.click()` because it keeps modifier keys and coordinates. A clone of a submit does nothing, so
 * that one replays with `requestSubmit()`. Nothing is replayed on a target that has left the page: a click on a removed
 * link would still load its URL. The target is read now, because `composedPath()` is empty once dispatch ends; it
 * sees through shadow roots, unlike `event.target`.
 */
export function holdEvent(event: Event): () => void {
	const target = event.composedPath()[0] ?? event.target;

	event.stopImmediatePropagation();
	if (REPLAYED_DEFAULTS.has(event.type)) event.preventDefault();

	if (event.type === 'submit' && target instanceof HTMLFormElement) {
		const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null;
		/** `requestSubmit()` throws for a submitter that has left the form since. */
		return () => {
			if (target.isConnected) target.requestSubmit(submitter?.form === target ? submitter : null);
		};
	}

	const clone = cloneEvent(event);
	return () => {
		if (!target || (target instanceof Node && !target.isConnected)) return;
		if (event.type === 'click') dispatchClick(target, clone);
		else target.dispatchEvent(clone);
	};
}
