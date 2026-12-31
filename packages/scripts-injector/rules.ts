/**
 * @packageDocumentation
 * Turns loading rules into observers and listeners. Shared by both injectors.
 */

import { holdEvents, readEventTypes, whenIdle, whenVisible } from './conditions.js';
import { isScriptSettled, type LoadOutcome, settledOutcome } from './script-loader.js';
import type { InjectorMapConfig, TriggerSpecificConfig } from './types.js';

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

/** Reads the rules of an injector map. Entries with no known condition or no scripts are left out. */
export function parseRules(map: InjectorMapConfig | null | undefined): Rule[] {
	return Object.entries(map ?? {}).flatMap(([key, config]) => {
		const condition = conditions.find((name) => key.startsWith(name));
		if (!condition || !Array.isArray(config?.scripts)) return [];
		const scripts = config.scripts.filter(Boolean);
		return scripts.length > 0 ? [{ condition, value: config.value, scripts }] : [];
	});
}

/**
 * Returns what an interaction rule's listener waits for.
 *
 * @remarks
 * The listener that holds an event stops it from reaching those of the other rules, so it loads every rule that names
 * the event, all at once, before the one replay.
 */
function prepareInteraction(rules: Rule[], host: RuleHost): (event: Event) => Promise<void> | undefined {
	const isSettled = host.isSettled ?? isScriptSettled;
	const interactions = rules
		.filter((rule) => rule.condition === 'on:interaction')
		.map(({ value, scripts }) => ({ types: readEventTypes(value), scripts }));

	return (event) => {
		const loads = interactions
			.filter(({ types }) => types.includes(event.type))
			.flatMap(({ scripts }) => {
				if (!scripts.every((url) => isSettled(url))) return [host.load(scripts, `interaction:${event.type}`)];
				host.settle(settledOutcome(scripts));
				return [];
			});
		return loads.length > 1 ? Promise.all(loads).then(() => undefined) : loads[0];
	};
}

/**
 * Puts the rules in place and returns a function that removes them.
 *
 * @remarks
 * An event already held is still replayed if its target is in the page by then, and events that follow it wait for it.
 */
export function bindRules(element: Element, rules: Rule[], host: RuleHost): () => void {
	const prepare = prepareInteraction(rules, host);
	const unbinders = rules.map((rule) => {
		if (rule.condition === 'on:idle') return whenIdle(() => void host.load(rule.scripts, 'idle'));
		if (rule.condition === 'on:visible') {
			return whenVisible(element, rule.value, () => void host.load(rule.scripts, 'visible'));
		}
		return holdEvents(element, readEventTypes(rule.value), prepare);
	});
	return () => {
		for (const unbind of unbinders) unbind();
	};
}
