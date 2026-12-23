/**
 * @packageDocumentation
 * Loads scripts once per page. State lives on the `<script>` tags themselves, so the
 * custom element and the global injector agree even though they ship as separate bundles.
 */

/** Events dispatched on `document` by both injectors. */
export enum ScriptInjectorEvents {
	/**
	 * Dispatched after a rule's scripts have settled, so other injectors can stop waiting for them.
	 *
	 * @eventProperty detail.loadedScripts - URLs that are loaded
	 * @eventProperty detail.failedScripts - URLs that failed to load
	 */
	DATA_LOADED = 'data-loaded',
}

/** What became of a set of script URLs once none of them is in flight. */
export type LoadOutcome = { loaded: string[]; failed: string[] };

/** Set on every tag this package adds. Tags without it (SSR output, other loaders) count as loaded. */
const INJECTED_ATTR = 'data-eco-injected';
/** Set once an injected tag's `load` event has fired. */
const LOADED_ATTR = 'data-eco-loaded';
/** Set once an injected tag's `error` event has fired. The tag stays, so a failure is not retried. */
const FAILED_ATTR = 'data-eco-failed';

function resolveUrl(url: string): string | undefined {
	try {
		return new URL(url, document.baseURI).href;
	} catch {
		return undefined;
	}
}

/**
 * Finds a `<script src>` by its raw attribute or its resolved URL, so `/x.js` and its
 * absolute form are the same script. Iterates so that URLs need no selector escaping.
 */
function findScript(url: string): HTMLScriptElement | undefined {
	const resolved = resolveUrl(url);
	return Array.from(document.scripts).find(
		(script) => script.getAttribute('src') === url || (resolved !== undefined && script.src === resolved),
	);
}

function isSettled(script: HTMLScriptElement): boolean {
	return !script.hasAttribute(INJECTED_ATTR) || script.hasAttribute(LOADED_ATTR) || script.hasAttribute(FAILED_ATTR);
}

/** Whether the script is in the page and no longer in flight, whether it loaded or failed. */
export function isScriptSettled(url: string): boolean {
	const script = findScript(url);
	return script !== undefined && isSettled(script);
}

/** Splits URLs that have settled into loaded and failed. */
export function settledOutcome(urls: string[]): LoadOutcome {
	const outcome: LoadOutcome = { loaded: [], failed: [] };
	for (const url of urls) {
		outcome[findScript(url)?.hasAttribute(FAILED_ATTR) ? 'failed' : 'loaded'].push(url);
	}
	return outcome;
}

function injectScript(url: string): HTMLScriptElement {
	const script = document.createElement('script');
	script.src = url;
	script.type = 'module';
	script.async = true;
	script.setAttribute(INJECTED_ATTR, '');
	script.onload = () => script.setAttribute(LOADED_ATTR, '');
	script.onerror = (error) => {
		script.setAttribute(FAILED_ATTR, '');
		console.error(`[scripts-injector] Failed to load script: ${url}`, error);
	};
	document.head.appendChild(script);
	return script;
}

/** Resolves to whether the script loaded. Waits for a tag that is already in flight instead of adding another. */
function loadScript(url: string): Promise<boolean> {
	const existing = findScript(url);
	if (existing && isSettled(existing)) return Promise.resolve(!existing.hasAttribute(FAILED_ATTR));

	const script = existing ?? injectScript(url);
	return new Promise((resolve) => {
		script.addEventListener('load', () => resolve(true), { once: true });
		script.addEventListener('error', () => resolve(false), { once: true });
	});
}

/** Loads the scripts as ES modules, in parallel, and resolves once all have settled. Never rejects. */
export async function loadScripts(urls: string[]): Promise<LoadOutcome> {
	const results = await Promise.all(urls.map(loadScript));
	return {
		loaded: urls.filter((_, index) => results[index]),
		failed: urls.filter((_, index) => !results[index]),
	};
}

/** Tells every injector on the page what has settled. */
export function announce({ loaded, failed }: LoadOutcome): void {
	document.dispatchEvent(
		new CustomEvent(ScriptInjectorEvents.DATA_LOADED, {
			detail: { loadedScripts: loaded, failedScripts: failed },
		}),
	);
}

/** Adds URLs to a comma-separated list attribute, without duplicates. */
export function addToListAttribute(element: Element, name: string, urls: string[]): void {
	if (urls.length === 0) return;
	const current = (element.getAttribute(name) ?? '').split(',').filter(Boolean);
	element.setAttribute(name, Array.from(new Set([...current, ...urls])).join(','));
}
