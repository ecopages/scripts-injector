import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/dom';
import { initGlobalInjector } from './global-injector';
import './scripts-injector';

/**
 * Behaviour both injectors promise. Each case runs against `<scripts-injector>`
 * with an injector map and against the global injector with the same rules.
 */
type Rules = Record<string, unknown>;

let container: HTMLDivElement;
let disposers: (() => void)[] = [];
let sequence = 0;

const uniqueScript = (): string => `/fixtures/noop.js?contract-${sequence++}`;
const missingScript = (): string => `/fixtures/missing-${sequence++}.js`;

function mapScript(type: string, content: unknown): HTMLScriptElement {
	const script = document.createElement('script');
	script.type = type;
	script.textContent = JSON.stringify(content);
	return script;
}

function mountElement(rules: Rules, child?: HTMLElement): HTMLElement {
	const host = document.createElement('scripts-injector');
	host.style.display = 'block';
	host.appendChild(mapScript('ecopages/injector-map', rules));
	if (child) host.appendChild(child);
	container.appendChild(host);
	return host;
}

function mountGlobal(rules: Rules, child?: HTMLElement): HTMLElement {
	const host = document.createElement('div');
	host.setAttribute('data-eco-trigger', 'contract');
	if (child) host.appendChild(child);
	container.append(mapScript('ecopages/global-injector-map', { contract: rules }), host);
	const handle = initGlobalInjector();
	disposers.push(() => handle.cleanup());
	return host;
}

beforeEach(() => {
	container = document.createElement('div');
	document.body.appendChild(container);
});

afterEach(() => {
	for (const dispose of disposers) dispose();
	disposers = [];
	container.remove();
	document.querySelectorAll('script[src^="/fixtures/"]').forEach((el) => el.remove());
	vi.restoreAllMocks();
});

describe.each([
	['<scripts-injector>', mountElement],
	['global injector', mountGlobal],
])('%s', (_name, mount) => {
	it('runs a handler that already exists inside the host once per user event', async () => {
		const button = document.createElement('button');
		const onClick = vi.fn();
		button.addEventListener('click', onClick);
		const host = mount({ 'on:interaction': { value: 'click', scripts: [uniqueScript()] } }, button);

		button.click();
		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
		await waitFor(() => expect(onClick).toHaveBeenCalled());

		expect(onClick).toHaveBeenCalledTimes(1);
	});

	it.each(['while the click still loads the script', 'after it'])(
		'records the click that loaded a script, not an idle moment %s',
		async (moment) => {
			const idle: { run?: () => void } = {};
			vi.stubGlobal('requestIdleCallback', (run: () => void) => {
				idle.run = run;
				return 1;
			});
			vi.stubGlobal('cancelIdleCallback', () => {
				idle.run = undefined;
			});
			const onLoaded = vi.fn();
			document.addEventListener('data-loaded', onLoaded);
			disposers.push(() => {
				document.removeEventListener('data-loaded', onLoaded);
				vi.unstubAllGlobals();
			});
			const scripts = [uniqueScript()];
			const button = document.createElement('button');
			const host = mount({ 'on:idle': { scripts }, 'on:interaction': { value: 'click', scripts } }, button);

			button.click();
			if (moment !== 'after it') idle.run?.();
			await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
			idle.run?.();
			await new Promise((resolve) => setTimeout(resolve, 50));

			expect(host.getAttribute('data-load-reason')).toBe('interaction:click');
			expect(onLoaded).toHaveBeenCalledTimes(1);
		},
	);

	it('does not repeat a click a router has taken', async () => {
		const navigate = vi.fn((event: Event) => event.preventDefault());
		document.addEventListener('click', navigate, true);
		disposers.push(() => document.removeEventListener('click', navigate, true));
		const button = document.createElement('button');
		const host = mount({ 'on:interaction': { value: 'click', scripts: [uniqueScript()] } }, button);
		button.click();
		await waitFor(() => expect(host.getAttribute('data-load-reason')).toBe('interaction:click'));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(navigate).toHaveBeenCalledTimes(1);
	});

	it('replays an event whose target is the host itself', async () => {
		const host = mount({ 'on:interaction': { value: 'click', scripts: [uniqueScript()] } });
		const onClick = vi.fn();
		container.addEventListener('click', onClick);

		host.click();

		await waitFor(() => expect(onClick).toHaveBeenCalledTimes(1));
	});

	it('keeps the native default of a held keydown, so the typed character is not lost', async () => {
		const input = document.createElement('input');
		const onKeydown = vi.fn();
		input.addEventListener('keydown', onKeydown);
		mount({ 'on:interaction': { value: 'keydown', scripts: [uniqueScript()] } }, input);

		const event = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
		input.dispatchEvent(event);

		expect(event.defaultPrevented).toBe(false);
		expect(onKeydown).not.toHaveBeenCalled();
		await waitFor(() => expect(onKeydown).toHaveBeenCalledTimes(1));
	});

	it('submits the form, with its submitter, after holding a submit', async () => {
		const frame = document.createElement('iframe');
		frame.name = `submit-target-${sequence++}`;
		container.appendChild(frame);
		const form = document.createElement('form');
		form.action = '/fixtures/noop.js';
		form.target = frame.name;
		form.innerHTML = '<input name="q" value="1"><button name="action" value="save">Save</button>';
		mount({ 'on:interaction': { value: 'submit', scripts: [uniqueScript()] } }, form);

		form.querySelector('button')!.click();

		await waitFor(() => expect(frame.contentWindow!.location.search).toBe('?q=1&action=save'));
	});

	it('keeps the detail of a replayed custom event', async () => {
		const child = document.createElement('div');
		const details: unknown[] = [];
		child.addEventListener('rui-change', (event) => details.push((event as CustomEvent).detail));
		mount({ 'on:interaction': { value: 'rui-change', scripts: [uniqueScript()] } }, child);

		child.dispatchEvent(new CustomEvent('rui-change', { bubbles: true, detail: { value: 'B' } }));

		await waitFor(() => expect(details).toEqual([{ value: 'B' }]));
	});

	it('replays a pointer event as a pointer event', async () => {
		const child = document.createElement('div');
		const received: Event[] = [];
		child.addEventListener('pointerenter', (event) => received.push(event));
		mount({ 'on:interaction': { value: 'pointerenter,focusin', scripts: [uniqueScript()] } }, child);

		child.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'pen', pointerId: 7, clientX: 12 }));

		await waitFor(() => expect(received).toHaveLength(1));
		expect(received[0]).toBeInstanceOf(PointerEvent);
		expect(received[0]).toMatchObject({ pointerType: 'pen', pointerId: 7, clientX: 12 });
	});

	it('runs a click once when it arrives while a hover is still loading the script', async () => {
		const src = uniqueScript();
		const button = document.createElement('button');
		const loadedWhenClicked: boolean[] = [];
		button.addEventListener('click', () => {
			const tag = document.querySelector(`script[src="${src}"]`);
			loadedWhenClicked.push(tag?.hasAttribute('data-eco-loaded') ?? false);
		});
		const host = mount({ 'on:interaction': { value: 'mouseenter,click', scripts: [src] } }, button);

		host.dispatchEvent(new MouseEvent('mouseenter'));
		button.click();

		await waitFor(() => expect(loadedWhenClicked).toContain(true));
		expect(loadedWhenClicked).toEqual([true]);
	});

	it('requests the scripts of every rule an event matches at once, and replays it once', async () => {
		const scripts = [uniqueScript(), uniqueScript()];
		const tags = () => scripts.map((src) => document.querySelector(`script[src="${src}"]`));
		const button = document.createElement('button');
		const loadedWhenClicked: boolean[] = [];
		button.addEventListener('click', () => {
			loadedWhenClicked.push(tags().every((tag) => tag?.hasAttribute('data-eco-loaded')));
		});
		const host = mount(
			{
				'on:interaction:click': { value: 'click', scripts: [scripts[0]] },
				'on:interaction:click,focusin': { value: 'click,focusin', scripts: [scripts[1]] },
			},
			button,
		);

		button.click();

		expect(tags()).not.toContain(null);
		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(loadedWhenClicked).toEqual([true]);
	});

	it('reports a failed script as failed, not as loaded', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const loaded = uniqueScript();
		const missing = missingScript();
		const details: { loadedScripts: string[]; failedScripts: string[] }[] = [];
		const onLoaded = (event: Event) => details.push((event as CustomEvent).detail);
		document.addEventListener('data-loaded', onLoaded);
		disposers.push(() => document.removeEventListener('data-loaded', onLoaded));

		const host = mount({ 'on:idle': { scripts: [loaded, missing] } });

		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
		expect(host.getAttribute('data-error')).toBe(missing);
		expect(details).toEqual([{ loadedScripts: [loaded], failedScripts: [missing] }]);
	});

	it('reports a script that already failed for another host', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const missing = missingScript();
		const first = mount({ 'on:idle': { scripts: [missing] } });
		await waitFor(() => expect(first.hasAttribute('data-loaded')).toBe(true));
		first.remove();

		const second = mount({ 'on:idle': { scripts: [missing] } });

		await waitFor(() => expect(second.getAttribute('data-error')).toBe(missing));
	});

	it.each([true, 'true', '', 'not-a-margin'])('loads on visible when the margin is %j', async (value) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const child = document.createElement('div');
		child.style.height = '50px';
		const src = uniqueScript();

		const host = mount({ 'on:visible': { value, scripts: [src] } }, child);

		await waitFor(() => expect(host.getAttribute('data-load-reason')).toBe('visible'));
	});

	it('loads on visible for an element many times taller than the viewport', async () => {
		const child = document.createElement('div');
		child.style.height = `${window.innerHeight * 40}px`;

		const host = mount({ 'on:visible': { scripts: [uniqueScript()] } }, child);

		await waitFor(() => expect(host.getAttribute('data-load-reason')).toBe('visible'));
	});
});

describe('<scripts-injector> lifecycle', () => {
	it('ignores the injector map of a nested injector', async () => {
		const nestedScript = uniqueScript();
		const outerScript = uniqueScript();
		const nested = document.createElement('scripts-injector');
		nested.appendChild(
			mapScript('ecopages/injector-map', { 'on:interaction': { value: 'click', scripts: [nestedScript] } }),
		);
		const outer = document.createElement('scripts-injector');
		outer.setAttribute('scripts', outerScript);
		outer.setAttribute('on:idle', '');
		outer.appendChild(nested);
		container.appendChild(outer);

		await waitFor(() => expect(outer.hasAttribute('data-loaded')).toBe(true));
		expect(document.querySelector(`script[src="${outerScript}"]`)).not.toBeNull();
		expect(document.querySelector(`script[src="${nestedScript}"]`)).toBeNull();
	});

	it('does not load on idle when removed before the load starts', async () => {
		const src = uniqueScript();
		const host = mountElement({ 'on:idle': { scripts: [src] } });
		host.remove();
		await new Promise((resolve) => requestIdleCallback(() => setTimeout(resolve, 20)));

		expect(document.querySelector(`script[src="${src}"]`)).toBeNull();
	});

	it('reads an injector map that the parser adds after the element connects', async () => {
		const host = document.createElement('scripts-injector');
		container.appendChild(host);
		host.appendChild(mapScript('ecopages/injector-map', { 'on:idle': { scripts: [uniqueScript()] } }));

		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
	});

	it('lets events through when it is rendered already loaded', async () => {
		const button = document.createElement('button');
		const onClick = vi.fn();
		button.addEventListener('click', onClick);
		const host = document.createElement('scripts-injector');
		host.setAttribute('data-loaded', '');
		host.setAttribute('scripts', uniqueScript());
		host.setAttribute('on:interaction', 'click');
		host.appendChild(button);
		container.appendChild(host);

		const event = new MouseEvent('click', { bubbles: true, cancelable: true });
		button.dispatchEvent(event);
		host.remove();

		expect(event.defaultPrevented).toBe(false);
		expect(onClick).toHaveBeenCalledTimes(1);
	});
});

describe('global injector lifecycle', () => {
	it('binds again after cleanup and a second init', async () => {
		const src = uniqueScript();
		const host = mountGlobal({ 'on:interaction': { value: 'click', scripts: [src] } });
		disposers.pop()!();

		host.click();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(document.querySelector(`script[src="${src}"]`)).toBeNull();

		const second = initGlobalInjector();
		disposers.push(() => second.cleanup());
		host.click();
		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
	});

	it('binds a copy of a bound element', async () => {
		const host = mountGlobal({ 'on:interaction': { value: 'click', scripts: [uniqueScript()] } });
		const copy = host.cloneNode(true) as HTMLElement;
		container.appendChild(copy);
		await new Promise((resolve) => setTimeout(resolve, 0));

		copy.click();

		await waitFor(() => expect(copy.hasAttribute('data-loaded')).toBe(true));
	});

	it('keeps a moved element bound and marked as loaded', async () => {
		const host = mountGlobal({ 'on:idle': { scripts: [uniqueScript()] } });
		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));

		container.prepend(host);
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(host.getAttribute('data-eco-bound-trigger')).toBe('contract');
		expect(host.hasAttribute('data-loaded')).toBe(true);
	});

	it('releases an element that leaves the document and binds it when it returns', async () => {
		const host = mountGlobal({ 'on:interaction': { value: 'click', scripts: [uniqueScript()] } });
		host.remove();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(host.hasAttribute('data-eco-bound')).toBe(false);

		container.appendChild(host);
		await new Promise((resolve) => setTimeout(resolve, 0));
		host.click();
		await waitFor(() => expect(host.hasAttribute('data-loaded')).toBe(true));
	});

	it('stops watching the old trigger when the trigger id changes', async () => {
		const oldScript = uniqueScript();
		const host = mountGlobal({ 'on:visible': { value: '0px', scripts: [oldScript] } });
		host.style.cssText = 'position:absolute;top:500vh;height:50px;width:50px';
		host.setAttribute('data-eco-trigger', 'unknown');
		await new Promise((resolve) => setTimeout(resolve, 50));

		host.style.top = '0';
		await new Promise((resolve) => setTimeout(resolve, 150));

		expect(document.querySelector(`script[src="${oldScript}"]`)).toBeNull();
	});
});
