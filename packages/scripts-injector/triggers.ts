/**
 * @packageDocumentation
 * Turns loading rules into observers and listeners. Shared by both injectors, and public as
 * `@ecopages/scripts-injector/triggers` for code that starts something other than a script.
 */

import { holdEvent } from './event-replay.js';
import { isScriptSettled, type LoadOutcome, settledOutcome } from './script-loader.js';
import type { InjectorMapConfig, InteractionEventsString, TriggerSpecificConfig } from './types.js';

/**
 * The available loading conditions.
 *
 * @remarks
 * - `on:visible` - Load when the element enters the viewport
 * - `on:idle` - Load when the browser is idle, after two seconds at most
 * - `on:interaction` - Load when the user interacts with the element
 */
export const conditions = ['on:visible', 'on:idle', 'on:interaction'] as const;

export type Rule = TriggerSpecificConfig & { condition: (typeof conditions)[number] };

/** What an injector does for the element its rules are bound to. */
export interface RuleHost {
	/** Loads a rule's scripts and records the outcome. Must not reject. */
	load(scripts: string[], reason: string): Promise<void>;
	/** Records scripts that had already settled when the rule fired. */
	settle(outcome: LoadOutcome): void;
	/** Whether the host has nothing left to load for this URL. Defaults to {@link isScriptSettled}. */
	isSettled?(url: string): boolean;
}

const DEFAULT_ROOT_MARGIN = '50px 0px';

/** Reads the rules of an injector map. Entries with no known condition or no scripts are left out. */
export function parseRules(map: InjectorMapConfig | null | undefined): Rule[] {
	return Object.entries(map ?? {}).flatMap(([key, config]) => {
		const condition = conditions.find((name) => key.startsWith(name));
		if (!condition || !Array.isArray(config?.scripts)) return [];
		const scripts = config.scripts.filter(Boolean);
		return scripts.length > 0 ? [{ condition, value: config.value, scripts }] : [];
	});
}

function createObserver(callback: IntersectionObserverCallback, value: Rule['value']): IntersectionObserver {
	const rootMargin = typeof value === 'string' && value !== 'true' && value.trim() ? value : DEFAULT_ROOT_MARGIN;
	try {
		return new IntersectionObserver(callback, { rootMargin });
	} catch (error) {
		console.error(`[scripts-injector] Invalid on:visible margin "${rootMargin}", using the default`, error);
		return new IntersectionObserver(callback, { rootMargin: DEFAULT_ROOT_MARGIN });
	}
}

/** Calls `run` once the element is in the viewport, or within the margin `value` gives. */
function whenVisible(element: Element, value: Rule['value'], run: () => void): () => void {
	const observer = createObserver((entries) => {
		if (!entries.some((entry) => entry.isIntersecting)) return;
		observer.disconnect();
		run();
	}, value);
	observer.observe(element);
	return () => observer.disconnect();
}

/** The longest `on:idle` waits, so a page that is never idle still loads the scripts. */
const IDLE_TIMEOUT_MS = 2000;

/**
 * Calls `run` when the browser is idle.
 *
 * @remarks
 * A browser without `requestIdleCallback` (many versions of Safari) runs it after the page has loaded.
 */
function whenIdle(run: () => void): () => void {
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
 * Listens in the capture phase, so an event is held before any handler inside the element sees it.
 */
function holdEvents(
	element: Element,
	types: readonly string[],
	prepare: (event: Event) => Promise<void> | undefined,
): () => void {
	const listener = async (event: Event): Promise<void> => {
		const ready = prepare(event);
		if (!ready) {
			unbind();
			return;
		}

		const replay = holdEvent(event);
		await ready;
		/** Unbind first, or the replayed event would be held again. */
		unbind();
		replay();
	};
	const unbind = (): void => {
		for (const type of types) element.removeEventListener(type, listener, true);
	};

	for (const type of types) element.addEventListener(type, listener, true);
	return unbind;
}

function readEventTypes(value: Rule['value']): string[] {
	return (typeof value === 'string' ? value : '')
		.split(',')
		.map((type) => type.trim())
		.filter(Boolean);
}

function bindInteraction(element: Element, rule: Rule, host: RuleHost): () => void {
	const isSettled = host.isSettled ?? isScriptSettled;
	return holdEvents(element, readEventTypes(rule.value), (event) => {
		if (!rule.scripts.every((url) => isSettled(url))) {
			return host.load(rule.scripts, `interaction:${event.type}`);
		}
		host.settle(settledOutcome(rule.scripts));
		return undefined;
	});
}

/** One loading condition, as a component declares it. */
export type LoadTrigger =
	{ 'on:idle': true } | { 'on:interaction': InteractionEventsString } | { 'on:visible': true | string };

/** The events held whatever the trigger is: losing one leaves the visitor with a control that did nothing. */
const ALWAYS_HELD = ['click', 'submit'];

/**
 * Calls `start` once, when `trigger` fires for `element`, and keeps what the visitor does until it is ready.
 *
 * @remarks
 * For code that is more than a script tag, such as a component that has to hydrate: the promise `start` returns says
 * when the element can take events. The events of `on:interaction` are held until then and replayed in order. So are
 * `click` and `submit` under every trigger, and either starts it at once: a visitor who clicks does not wait for idle.
 * If `start` rejects or throws, the error is logged and the events are replayed, so a link or a form still works.
 *
 * @returns A function that removes the trigger. An event already held is still replayed.
 */
export function bindTrigger(
	element: Element,
	trigger: LoadTrigger,
	start: (reason: string) => Promise<void>,
): () => void {
	let ready: Promise<void> | undefined;
	const begin = (reason: string): Promise<void> => {
		ready ??= (async () => start(reason))()
			.catch((error: unknown) => console.error('[scripts-injector] A trigger failed to start its element', error))
			.finally(unbind);
		return ready;
	};

	const interactions = 'on:interaction' in trigger ? readEventTypes(trigger['on:interaction']) : [];
	const release = holdEvents(element, [...new Set([...interactions, ...ALWAYS_HELD])], (event) =>
		begin(`interaction:${event.type}`),
	);
	let stopWaiting: (() => void) | undefined;
	if ('on:idle' in trigger) stopWaiting = whenIdle(() => void begin('idle'));
	if ('on:visible' in trigger) {
		stopWaiting = whenVisible(element, trigger['on:visible'], () => void begin('visible'));
	}

	function unbind(): void {
		stopWaiting?.();
		release();
	}
	return unbind;
}

/** Puts the rules in place and returns a function that removes them. An event already held is still replayed. */
export function bindRules(element: Element, rules: Rule[], host: RuleHost): () => void {
	const unbinders = rules.map((rule) => {
		if (rule.condition === 'on:idle') return whenIdle(() => void host.load(rule.scripts, 'idle'));
		if (rule.condition === 'on:visible') {
			return whenVisible(element, rule.value, () => void host.load(rule.scripts, 'visible'));
		}
		return bindInteraction(element, rule, host);
	});
	return () => {
		for (const unbind of unbinders) unbind();
	};
}
