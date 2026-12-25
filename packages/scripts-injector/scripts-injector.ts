import {
	addToListAttribute,
	announce,
	isScriptSettled,
	type LoadOutcome,
	loadScripts,
	ScriptInjectorEvents,
} from './script-loader.js';
import { bindRules, conditions, parseRules, type Rule } from './rules.js';
import type { OnDataLoadedEvent } from './types.js';

export { conditions };
export type * from './types.js';

const MAP_SELECTOR = 'script[type="ecopages/injector-map"]';

/** Lets the module be imported during server rendering, where there is no DOM. */
const BaseElement: typeof HTMLElement =
	typeof HTMLElement === 'undefined' ? (class {} as typeof HTMLElement) : HTMLElement;

/**
 * A custom element that loads scripts when a condition is met.
 *
 * @remarks
 * Rules come from an `ecopages/injector-map` script inside the element, or from its
 * `scripts` and `on:*` attributes. Injectors on a page share scripts: each is fetched once.
 *
 * @example
 * ```html
 * <scripts-injector scripts="/js/component.js" on:visible></scripts-injector>
 *
 * <scripts-injector scripts="/js/a.js,/js/b.js" on:idle></scripts-injector>
 *
 * <scripts-injector scripts="/js/widget.js" on:interaction="mouseenter,focusin">
 *   <div>Hover or focus me to load the widget</div>
 * </scripts-injector>
 * ```
 *
 * @fires data-loaded - On `document`, when a rule's scripts have loaded or failed
 *
 * @see {@link ScriptInjectorProps} for available attributes
 */
export class ScriptsInjector extends BaseElement {
	/** Scripts of any rule that have not loaded or failed yet. */
	private pending = new Set<string>();

	/** Scripts a rule has asked for. The first rule to ask records and announces them. */
	private requested = new Set<string>();

	private unbind: () => void = () => {};

	/** Waits for an injector map that is added after the element connects, as a streaming parser does. */
	private mapObserver: MutationObserver | null = null;

	connectedCallback(): void {
		if (this.hasAttribute('data-loaded')) return;

		const map = this.findMap();
		if (map) {
			this.start(this.readMap(map));
		} else if (this.hasAttribute('scripts')) {
			this.start(this.readAttributes());
		} else {
			this.waitForMap();
		}
	}

	disconnectedCallback(): void {
		this.stop();
	}

	private start(rules: Rule[]): void {
		this.pending = new Set(rules.flatMap((rule) => rule.scripts));
		this.requested.clear();
		document.addEventListener(ScriptInjectorEvents.DATA_LOADED, this.onDataLoaded);
		this.unbind = bindRules(this, rules, {
			load: (scripts, reason) => this.load(scripts, reason),
			settle: (outcome) => this.settle(outcome),
			isSettled: (url) => !this.pending.has(url) || isScriptSettled(url),
		});
	}

	private stop(): void {
		document.removeEventListener(ScriptInjectorEvents.DATA_LOADED, this.onDataLoaded);
		this.mapObserver?.disconnect();
		this.mapObserver = null;
		this.unbind();
	}

	/** Finds this element's own map, not that of an injector nested inside it. */
	private findMap(): Element | undefined {
		return Array.from(this.querySelectorAll(MAP_SELECTOR)).find((map) => map.closest('scripts-injector') === this);
	}

	private waitForMap(): void {
		this.mapObserver = new MutationObserver(() => {
			const map = this.findMap();
			if (!map) return;
			this.mapObserver?.disconnect();
			this.start(this.readMap(map));
		});
		this.mapObserver.observe(this, { childList: true, subtree: true });
	}

	/** Reads the rules of a map. A rule without a value takes it from the matching attribute. */
	private readMap(map: Element): Rule[] {
		try {
			return parseRules(JSON.parse(map.textContent ?? '')).map((rule) => ({
				...rule,
				value: rule.value || (this.getAttribute(rule.condition) ?? undefined),
			}));
		} catch (error) {
			console.error('[scripts-injector] Failed to parse injector-map JSON', error);
			return [];
		}
	}

	private readAttributes(): Rule[] {
		const scripts = (this.getAttribute('scripts') ?? '')
			.split(',')
			.map((url) => url.trim())
			.filter(Boolean);
		if (scripts.length === 0) return [];
		return conditions
			.filter((condition) => this.hasAttribute(condition))
			.map((condition) => ({ condition, value: this.getAttribute(condition) ?? undefined, scripts }));
	}

	private async load(scripts: string[], reason: string): Promise<void> {
		const isFirst = scripts.some((url) => !this.requested.has(url));
		for (const url of scripts) this.requested.add(url);
		const outcome = await loadScripts(scripts.filter((url) => this.pending.has(url)));
		if (!isFirst) return;
		this.setAttribute('data-load-reason', reason);
		this.settle(outcome);
		announce(outcome);
	}

	/** Records scripts as done and marks the element as loaded once none is pending. */
	private settle({ loaded, failed }: LoadOutcome): void {
		if (this.pending.size === 0) return;
		addToListAttribute(
			this,
			'data-error',
			failed.filter((url) => this.pending.has(url)),
		);
		for (const url of [...loaded, ...failed]) this.pending.delete(url);
		if (this.pending.size > 0) return;
		this.setAttribute('data-loaded', '');
		this.stop();
	}

	private onDataLoaded = (event: Event): void => {
		const { loadedScripts = [], failedScripts = [] } = (event as OnDataLoadedEvent).detail;
		this.settle({ loaded: loadedScripts, failed: failedScripts });
	};
}

if (typeof customElements !== 'undefined' && !customElements.get('scripts-injector')) {
	customElements.define('scripts-injector', ScriptsInjector);
}
