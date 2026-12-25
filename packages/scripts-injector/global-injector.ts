/**
 * @packageDocumentation
 * Loads scripts for plain elements. A `<script type="ecopages/global-injector-map">` maps
 * trigger ids to rules, and an element opts in with `data-eco-trigger="<id>"`.
 */

import { addToListAttribute, announce, type LoadOutcome, loadScripts } from './script-loader.js';
import { bindRules, parseRules } from './rules.js';
import type { GlobalInjectorHandle, GlobalInjectorMapConfig } from './types.js';

export type * from './types.js';

type Binding = { triggerId: string; unbind: () => void };

const LOAD_STATE_ATTRIBUTES = ['data-loaded-scripts', 'data-loaded', 'data-load-reason', 'data-error'];

/**
 * Merges every trigger map in the document. A later tag wins for a duplicate id.
 * Removing stale tags is left to the caller.
 */
function parseTriggerMap(): GlobalInjectorMapConfig {
	const merged: GlobalInjectorMapConfig = {};
	for (const script of document.querySelectorAll('script[type="ecopages/global-injector-map"]')) {
		if (!script.textContent) continue;
		try {
			Object.assign(merged, JSON.parse(script.textContent));
		} catch (error) {
			console.error('[global-injector] Failed to parse global-injector-map JSON', error);
		}
	}
	return merged;
}

/**
 * Starts the global injector on the current page.
 *
 * @remarks
 * Binds every `[data-eco-trigger]` element, then watches the document for elements that are
 * added or removed and for trigger ids that change.
 *
 * @returns A handle to call from your framework's navigation and teardown hooks.
 */
export function initGlobalInjector(): GlobalInjectorHandle {
	let triggerMap = parseTriggerMap();
	let active = true;
	const bindings = new Map<Element, Binding>();

	const release = (element: Element): void => {
		bindings.get(element)?.unbind();
		bindings.delete(element);
		element.removeAttribute('data-eco-bound');
		element.removeAttribute('data-eco-bound-trigger');
	};

	const bindTrigger = (element: Element): void => {
		if (!(element instanceof HTMLElement)) return;

		const triggerId = element.getAttribute('data-eco-trigger');
		const current = bindings.get(element);
		if (current?.triggerId === triggerId) return;
		if (current) {
			release(element);
			for (const name of LOAD_STATE_ATTRIBUTES) element.removeAttribute(name);
		}

		if (!triggerId || !triggerMap[triggerId]) return;
		const rules = parseRules(triggerMap[triggerId]);
		const pending = new Set(rules.flatMap((rule) => rule.scripts));
		/** Scripts a rule has asked for. The first rule to ask records and announces them. */
		const requested = new Set<string>();

		/** Scripts may settle after the element was released or given another trigger: then record nothing. */
		const settle = ({ loaded, failed }: LoadOutcome): void => {
			if (bindings.get(element) !== binding) return;
			addToListAttribute(element, 'data-loaded-scripts', loaded);
			addToListAttribute(element, 'data-error', failed);
			for (const url of [...loaded, ...failed]) pending.delete(url);
			if (pending.size === 0) element.setAttribute('data-loaded', '');
		};
		const load = async (scripts: string[], reason: string): Promise<void> => {
			const isFirst = scripts.some((url) => !requested.has(url));
			for (const url of scripts) requested.add(url);
			const outcome = await loadScripts(scripts);
			if (!isFirst) return;
			if (bindings.get(element) === binding) element.setAttribute('data-load-reason', reason);
			settle(outcome);
			announce(outcome);
		};

		const binding: Binding = { triggerId, unbind: bindRules(element, rules, { load, settle }) };
		bindings.set(element, binding);
		element.setAttribute('data-eco-bound', 'true');
		element.setAttribute('data-eco-bound-trigger', triggerId);
	};

	const bindAll = (root: ParentNode): void => root.querySelectorAll('[data-eco-trigger]').forEach(bindTrigger);

	const mutationObserver = new MutationObserver((mutations) => {
		for (const { type, target, addedNodes } of mutations) {
			if (type === 'attributes') bindTrigger(target as Element);
			for (const node of addedNodes) {
				if (!(node instanceof Element) || !node.isConnected) continue;
				bindTrigger(node);
				bindAll(node);
			}
		}
		/** Checked after the whole batch, so an element that was only moved stays bound. */
		for (const element of bindings.keys()) {
			if (!element.isConnected) release(element);
		}
	});

	bindAll(document);
	/** The root element, not `<body>`: it exists before the body is parsed and outlives a body swap. */
	mutationObserver.observe(document.documentElement, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ['data-eco-trigger'],
	});

	return {
		refresh() {
			if (!active) return;
			triggerMap = parseTriggerMap();
			bindAll(document);
		},
		cleanup() {
			active = false;
			mutationObserver.disconnect();
			for (const element of bindings.keys()) release(element);
		},
	};
}
