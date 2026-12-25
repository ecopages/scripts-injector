/**
 * @packageDocumentation
 * The conditions a loading rule or a trigger waits for, and the events held meanwhile.
 */

import { holdEvent } from './event-replay.js';
import type { TriggerSpecificConfig } from './types.js';

type ConditionValue = TriggerSpecificConfig['value'];

const DEFAULT_ROOT_MARGIN = '50px 0px';

function createObserver(callback: IntersectionObserverCallback, value: ConditionValue): IntersectionObserver {
	const rootMargin = typeof value === 'string' && value !== 'true' && value.trim() ? value : DEFAULT_ROOT_MARGIN;
	try {
		return new IntersectionObserver(callback, { rootMargin });
	} catch (error) {
		console.error(`[scripts-injector] Invalid on:visible margin "${rootMargin}", using the default`, error);
		return new IntersectionObserver(callback, { rootMargin: DEFAULT_ROOT_MARGIN });
	}
}

/** Children that never have a box. */
const BOXLESS = 'script, style, template, link';

/** The elements whose boxes stand for `element`: itself, or those inside it when it has `display: contents`. */
function findBoxes(element: Element): Element[] {
	if (getComputedStyle(element).display !== 'contents') return [element];
	return Array.from(element.children)
		.filter((child) => !child.matches(BOXLESS))
		.flatMap(findBoxes);
}

/** The closest element around `element` that has a box, for one that holds only text and has none. */
function findBoxAround(element: Element): Element {
	const parent = element.parentElement;
	if (!parent) return element;
	return getComputedStyle(parent).display === 'contents' ? findBoxAround(parent) : parent;
}

/**
 * Calls `run` once the element is in the viewport, or within the margin `value` gives.
 *
 * @remarks
 * An observer never reports an element without a box, so what is inside a `display: contents` element is observed.
 */
export function whenVisible(element: Element, value: ConditionValue, run: () => void): () => void {
	const observer = createObserver((entries) => {
		if (!entries.some((entry) => entry.isIntersecting)) return;
		observer.disconnect();
		run();
	}, value);
	const boxes = findBoxes(element);
	for (const box of boxes.length > 0 ? boxes : [findBoxAround(element)]) observer.observe(box);
	return () => observer.disconnect();
}

/** The longest `on:idle` waits, so a page that is never idle still loads the scripts. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * Calls `run` when the browser is idle.
 *
 * @remarks
 * A browser without `requestIdleCallback` (many versions of Safari) runs it when the page has loaded, or after
 * {@link IDLE_TIMEOUT_MS} if that comes first.
 */
export function whenIdle(run: () => void): () => void {
	if (typeof window.requestIdleCallback === 'function') {
		const handle = window.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
		return () => window.cancelIdleCallback(handle);
	}

	let timer: ReturnType<typeof setTimeout>;
	const wait = (delay: number): void => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			cancel();
			run();
		}, delay);
	};
	const onLoad = (): void => wait(0);
	const cancel = (): void => {
		clearTimeout(timer);
		window.removeEventListener('load', onLoad);
	};
	wait(document.readyState === 'complete' ? 0 : IDLE_TIMEOUT_MS);
	if (document.readyState !== 'complete') window.addEventListener('load', onLoad);
	return cancel;
}

/**
 * Holds each of `types` until what `prepare` returns has settled, then replays it. `prepare` returns `undefined` when
 * there is nothing to wait for: the event then passes, and no later one is held.
 *
 * @remarks
 * Listens in the capture phase, so an event is held before any handler inside the element sees it. An event that is
 * already prevented has been handled, by a router that listens on `document` for example: it calls `prepare` and
 * passes, since a replay would do its work twice.
 *
 * @returns A function that stops holding. While an event waits, later ones wait behind it, so their order stays.
 */
export function holdEvents(
	element: Element,
	types: readonly string[],
	prepare: (event: Event) => Promise<void> | undefined,
): () => void {
	let released = false;
	let waiting: Promise<void> | undefined;

	const listener = async (event: Event): Promise<void> => {
		const ready = released ? waiting : prepare(event);
		if (!ready) {
			removeListeners();
			return;
		}
		if (event.defaultPrevented) return;

		const replay = holdEvent(event);
		waiting = ready;
		await ready;
		/** Removed first, or the replayed event would be held again. */
		removeListeners();
		replay();
	};
	const removeListeners = (): void => {
		for (const type of types) element.removeEventListener(type, listener, true);
	};

	for (const type of types) element.addEventListener(type, listener, true);
	return () => {
		released = true;
		if (!waiting) removeListeners();
	};
}

export function readEventTypes(value: ConditionValue): string[] {
	return (typeof value === 'string' ? value : '')
		.split(',')
		.map((type) => type.trim())
		.filter(Boolean);
}
