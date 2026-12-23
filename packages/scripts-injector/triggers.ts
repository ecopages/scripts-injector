/**
 * @packageDocumentation
 * Turns loading rules into observers and listeners. Shared by both injectors.
 */

import { holdEvent } from './event-replay.js';
import { isScriptSettled, type LoadOutcome, settledOutcome } from './script-loader.js';
import type { InjectorMapConfig, TriggerSpecificConfig } from './types.js';

/**
 * The available loading conditions.
 *
 * @remarks
 * - `on:visible` - Load when the element enters the viewport
 * - `on:idle` - Load right after the current synchronous work, without waiting for the browser to be idle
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

function bindVisible(element: Element, rule: Rule, host: RuleHost): () => void {
	const observer = createObserver((entries) => {
		if (!entries.some((entry) => entry.isIntersecting)) return;
		observer.disconnect();
		void host.load(rule.scripts, 'visible');
	}, rule.value);
	observer.observe(element);
	return () => observer.disconnect();
}

function bindIdle(rule: Rule, host: RuleHost): () => void {
	let active = true;
	queueMicrotask(() => {
		if (active) void host.load(rule.scripts, 'idle');
	});
	return () => {
		active = false;
	};
}

/**
 * Listens in the capture phase, so an event is held before any handler inside the element sees it.
 */
function bindInteraction(element: Element, rule: Rule, host: RuleHost): () => void {
	const eventTypes = (typeof rule.value === 'string' ? rule.value : '')
		.split(',')
		.map((type) => type.trim())
		.filter(Boolean);
	const isSettled = host.isSettled ?? isScriptSettled;

	const listener = async (event: Event): Promise<void> => {
		if (rule.scripts.every((url) => isSettled(url))) {
			unbind();
			host.settle(settledOutcome(rule.scripts));
			return;
		}

		const replay = holdEvent(event);
		await host.load(rule.scripts, `interaction:${event.type}`);
		/** Unbind first, or the replayed event would be held again. */
		unbind();
		replay();
	};
	const unbind = (): void => {
		for (const type of eventTypes) element.removeEventListener(type, listener, true);
	};

	for (const type of eventTypes) element.addEventListener(type, listener, true);
	return unbind;
}

/** Puts the rules in place and returns a function that removes them. An event already held is still replayed. */
export function bindRules(element: Element, rules: Rule[], host: RuleHost): () => void {
	const unbinders = rules.map((rule) => {
		if (rule.condition === 'on:idle') return bindIdle(rule, host);
		if (rule.condition === 'on:visible') return bindVisible(element, rule, host);
		return bindInteraction(element, rule, host);
	});
	return () => {
		for (const unbind of unbinders) unbind();
	};
}
