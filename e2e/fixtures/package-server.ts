import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test as base } from '@playwright/test';

const DIST = new URL('../../packages/scripts-injector/dist/', import.meta.url);

/** Imports the element, and starts the global injector as `window.injector`. */
export const BOTH_INJECTORS = `<script type="module">
	import '/dist/scripts-injector.js';
	import { initGlobalInjector } from '/dist/global-injector.js';
	window.initGlobalInjector = initGlobalInjector;
	window.injector = initGlobalInjector();
	document.documentElement.dataset.ready = '';
</script>`;

export class PackageServer {
	/** Paths requested so far, in order, with their query. */
	readonly requests: string[] = [];
	private readonly files = new Map<string, { type: string; chunks: string[] }>();
	private readonly held = new Map<string, Promise<void>>();
	private readonly server = http.createServer((request, response) => void this.respond(request, response));

	async start(): Promise<void> {
		await new Promise<void>((resolve) => this.server.listen(0, resolve));
	}

	async stop(): Promise<void> {
		this.server.closeAllConnections();
		await new Promise((resolve) => this.server.close(resolve));
	}

	get origin(): string {
		return `http://localhost:${(this.server.address() as AddressInfo).port}`;
	}

	/** Serves a page. With several chunks, each is sent after a pause, as a streaming server does. */
	page(path: string, ...chunks: string[]): string {
		this.files.set(path, { type: 'text/html', chunks: ['<!doctype html><title>Test</title>', ...chunks] });
		return this.origin + path;
	}

	script(path: string, source: string): void {
		this.files.set(path, { type: 'text/javascript', chunks: [source] });
	}

	/** Keeps a script in flight until the returned function is called. */
	hold(path: string): () => void {
		let release = (): void => {};
		this.held.set(path, new Promise((resolve) => (release = resolve)));
		return release;
	}

	count(path: string): number {
		return this.requests.filter((request) => request === path).length;
	}

	private async respond(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
		const url = request.url ?? '/';
		const path = url.split('?')[0];
		this.requests.push(url);
		await this.held.get(path);

		if (path.startsWith('/dist/')) {
			response.writeHead(200, { 'content-type': 'text/javascript' });
			response.end(await readFile(new URL(path.slice('/dist/'.length), DIST)));
			return;
		}
		const file = this.files.get(path);
		if (!file) {
			response.writeHead(404).end();
			return;
		}
		response.writeHead(200, { 'content-type': file.type });
		for (const [index, chunk] of file.chunks.entries()) {
			if (index > 1) await new Promise((resolve) => setTimeout(resolve, 150));
			response.write(chunk);
		}
		response.end();
	}
}

/** `test` with a server for the built package files, one per test. */
export const test = base.extend<{ server: PackageServer }>({
	// oxlint-disable-next-line no-empty-pattern
	server: async ({}, use) => {
		const server = new PackageServer();
		await server.start();
		await use(server);
		await server.stop();
	},
});
