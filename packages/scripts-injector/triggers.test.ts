import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindTrigger, type LoadTrigger } from './triggers';
import * as entry from './triggers';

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
	vi.useRealTimers();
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
			await settle();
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

	it('starts for a click a router has taken, and does not repeat it', async () => {
		const { start, resolve } = deferredStart();
		const navigate = vi.fn((event: Event) => event.preventDefault());
		document.addEventListener('click', navigate, true);
		const link = document.createElement('a');
		link.href = '#elsewhere';
		host.append(link);
		bindTrigger(host, { 'on:visible': '0px' }, start);

		link.click();
		await settle();
		expect(start).toHaveBeenCalledTimes(1);
		resolve();
		await settle();
		document.removeEventListener('click', navigate, true);
		expect(navigate).toHaveBeenCalledTimes(1);
	});

	it('does not replay an event on an element that has left the page', async () => {
		const { start, resolve } = deferredStart();
		const onClick = vi.fn((event: Event) => event.preventDefault());
		const form = document.createElement('form');
		const onSubmit = vi.fn((event: Event) => event.preventDefault());
		form.addEventListener('submit', onSubmit);
		button.addEventListener('click', onClick);
		host.append(form);
		bindTrigger(host, { 'on:interaction': 'click' }, start);

		button.click();
		form.requestSubmit();
		button.remove();
		form.remove();
		resolve();
		await settle();
		expect(onClick).not.toHaveBeenCalled();
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it('starts once when the start causes the event it waits for', async () => {
		const focus = () => button.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
		const start = vi.fn(async (): Promise<void> => {
			if (start.mock.calls.length < 4) focus();
		});
		bindTrigger(host, { 'on:interaction': 'focusin' }, start);

		focus();
		await settle();
		expect(start).toHaveBeenCalledTimes(1);
	});

	it.each([
		['a child', '<p>text</p>'],
		['a child of such a child', '<script></script><div style="display: contents"><p>text</p></div>'],
		['text alone', 'text'],
	])('sees a display: contents element with %s come into view', async (_name, html) => {
		const { start, resolve } = deferredStart();
		const section = document.createElement('section');
		section.style.marginTop = '5000px';
		host.replaceWith(section);
		section.append(host);
		host.style.display = 'contents';
		host.innerHTML = html;
		const unbind = bindTrigger(host, { 'on:visible': true }, start);
		await settle(100);
		expect(start).not.toHaveBeenCalled();

		section.scrollIntoView();
		await vi.waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith('visible'));
		resolve();
		unbind();
		section.remove();
	});

	it('takes one trigger', async () => {
		vi.stubGlobal('requestIdleCallback', () => 1);
		vi.stubGlobal('cancelIdleCallback', () => undefined);
		const { start } = deferredStart();
		// @ts-expect-error Two triggers at once.
		const both: LoadTrigger = { 'on:idle': true, 'on:visible': true };
		const unbind = bindTrigger(host, both, start);
		await settle(100);
		expect(start).not.toHaveBeenCalled();
		unbind();
	});

	it('keeps the order of a held click and one after the trigger is removed', async () => {
		const { start, resolve } = deferredStart();
		const seen: number[] = [];
		button.addEventListener('click', (event) => seen.push(event.detail));
		const click = (detail: number) => button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
		const unbind = bindTrigger(host, { 'on:interaction': 'click' }, start);

		click(1);
		unbind();
		click(2);
		expect(seen).toEqual([]);
		resolve();
		await settle();
		click(3);
		expect(seen).toEqual([1, 2, 3]);
	});

	it('replays what it holds after ten seconds when start does not settle', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const { start } = deferredStart();
		const onClick = vi.fn();
		button.addEventListener('click', onClick);
		bindTrigger(host, { 'on:interaction': 'click' }, start);

		button.click();
		await vi.advanceTimersByTimeAsync(9999);
		expect(onClick).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(onClick).toHaveBeenCalledTimes(1);
		expect(log).toHaveBeenCalledTimes(1);
		button.click();
		expect(onClick).toHaveBeenCalledTimes(2);
		expect(start).toHaveBeenCalledTimes(1);
	});

	it('publishes nothing else', () => {
		expect(Object.keys(entry)).toEqual(['bindTrigger']);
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
	it('asks the browser for an idle moment, with a time limit', async () => {
		const request = vi.fn((_run: () => void, _options?: IdleRequestOptions) => 1);
		vi.stubGlobal('requestIdleCallback', request);
		vi.stubGlobal('cancelIdleCallback', () => undefined);
		const { start } = deferredStart();
		bindTrigger(host, { 'on:idle': true }, start);

		expect(start).not.toHaveBeenCalled();
		expect(request.mock.calls[0][1]).toEqual({ timeout: 2000 });
		request.mock.calls[0][0]();
		await settle();
		expect(start).toHaveBeenCalledExactlyOnceWith('idle');
	});

	it('stops waiting for the load event after two seconds, unless it is removed before', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		const { start } = deferredStart();
		const { start: removed } = deferredStart();
		bindTrigger(host, { 'on:idle': true }, start);
		const unbind = bindTrigger(host, { 'on:idle': true }, removed);

		await vi.advanceTimersByTimeAsync(1999);
		expect(start).not.toHaveBeenCalled();
		unbind();
		await vi.advanceTimersByTimeAsync(1);
		expect(start).toHaveBeenCalledExactlyOnceWith('idle');
		window.dispatchEvent(new Event('load'));
		await vi.advanceTimersByTimeAsync(5000);
		expect(start).toHaveBeenCalledTimes(1);
		expect(removed).not.toHaveBeenCalled();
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
