import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindTrigger } from './triggers';

let host: HTMLDivElement;
let button: HTMLButtonElement;

const settle = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
	host = document.createElement('div');
	button = document.createElement('button');
	host.append(button);
	document.body.append(host);
});

afterEach(() => {
	host.remove();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** A start that ends when the test says so. */
function deferredStart() {
	let resolve = (): void => {};
	let reject = (_reason: Error): void => {};
	const promise = new Promise<void>((onResolve, onReject) => {
		resolve = onResolve;
		reject = onReject;
	});
	return { start: vi.fn((_reason: string) => promise), resolve, reject };
}

describe('bindTrigger', () => {
	it('holds the events of on:interaction until start settles, and replays each once in order', async () => {
		const { start, resolve } = deferredStart();
		const seen: string[] = [];
		for (const type of ['focusin', 'click']) button.addEventListener(type, () => seen.push(type));
		bindTrigger(host, { 'on:interaction': 'focusin' }, start);

		button.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		button.click();
		button.click();
		await settle();
		expect(seen).toEqual([]);
		expect(start.mock.calls).toEqual([['interaction:focusin']]);

		resolve();
		await settle();
		expect(seen).toEqual(['focusin', 'click', 'click']);
		button.click();
		expect(seen).toHaveLength(4);
		expect(start).toHaveBeenCalledTimes(1);
	});

	it.each([{ 'on:visible': true } as const, { 'on:idle': true } as const])(
		'starts %o at once for a click that comes first',
		async (trigger) => {
			vi.stubGlobal('requestIdleCallback', () => 1);
			vi.stubGlobal('cancelIdleCallback', () => undefined);
			host.style.marginTop = '5000px';
			const { start, resolve } = deferredStart();
			const onClick = vi.fn();
			button.addEventListener('click', onClick);
			bindTrigger(host, trigger, start);

			button.click();
			expect(start).toHaveBeenCalledExactlyOnceWith('interaction:click');
			resolve();
			await settle();
			expect(onClick).toHaveBeenCalledTimes(1);
		},
	);

	it('waits until the element is near the viewport, and starts once', async () => {
		const { start, resolve } = deferredStart();
		host.style.marginTop = '5000px';
		host.append('text');
		bindTrigger(host, { 'on:visible': true }, start);
		await settle(100);
		expect(start).not.toHaveBeenCalled();

		host.scrollIntoView();
		await vi.waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith('visible'));
		resolve();
	});

	it('submits a held form once with its submitter', async () => {
		const { start, resolve } = deferredStart();
		const form = document.createElement('form');
		button.name = 'save';
		form.append(button);
		host.append(form);
		const submitters: (HTMLElement | null)[] = [];
		form.addEventListener('submit', (event) => {
			event.preventDefault();
			submitters.push(event.submitter);
		});
		bindTrigger(host, { 'on:visible': '0px' }, start);

		form.requestSubmit(button);
		resolve();
		await settle();
		expect(submitters).toEqual([button]);
	});

	it('replays the click when start fails, so a link still works', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { start, reject } = deferredStart();
		const onClick = vi.fn();
		button.addEventListener('click', onClick);
		bindTrigger(host, { 'on:interaction': 'click' }, start);

		button.click();
		reject(new Error('gone'));
		await settle();
		expect(onClick).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledTimes(1);
	});

	it('treats a start that throws like one that rejects, and does not start again', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const start = vi.fn((): Promise<void> => {
			throw new Error('gone');
		});
		const onClick = vi.fn();
		button.addEventListener('click', onClick);
		bindTrigger(host, { 'on:interaction': 'click' }, start);

		button.click();
		expect(onClick).not.toHaveBeenCalled();
		await settle();
		button.click();
		expect(onClick).toHaveBeenCalledTimes(2);
		expect(start).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledTimes(1);
	});

	it('never starts once it is removed', async () => {
		const { start } = deferredStart();
		bindTrigger(host, { 'on:idle': true }, start)();
		button.click();
		await settle(100);
		expect(start).not.toHaveBeenCalled();
	});
});

describe('on:idle', () => {
	it('asks the browser for an idle moment, with a time limit', () => {
		const request = vi.fn((_run: () => void, _options?: IdleRequestOptions) => 1);
		vi.stubGlobal('requestIdleCallback', request);
		vi.stubGlobal('cancelIdleCallback', () => undefined);
		const { start } = deferredStart();
		bindTrigger(host, { 'on:idle': true }, start);

		expect(start).not.toHaveBeenCalled();
		expect(request.mock.calls[0][1]).toEqual({ timeout: 2000 });
		request.mock.calls[0][0]();
		expect(start).toHaveBeenCalledExactlyOnceWith('idle');
	});

	it('waits for the load event where the browser has no idle callback', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
		const { start } = deferredStart();
		bindTrigger(host, { 'on:idle': true }, start);
		await settle(50);
		expect(start).not.toHaveBeenCalled();

		state.mockReturnValue('complete');
		window.dispatchEvent(new Event('load'));
		await vi.waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith('idle'));
	});
});
