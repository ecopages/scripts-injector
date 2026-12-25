import { expect, type Page } from '@playwright/test';
import { BOTH_INJECTORS, type PackageServer, test } from './fixtures/package-server';

/**
 * Runs the built package files in a page with real user input. Both injectors get the same
 * cases, because they are published as separate bundles.
 */
type Mount = (rules: Record<string, unknown>, content: string) => string;

const element: Mount = (rules, content) =>
	`<scripts-injector id="host"><script type="ecopages/injector-map">${JSON.stringify(rules)}</script>${content}</scripts-injector>`;

const global: Mount = (rules, content) =>
	`<script type="ecopages/global-injector-map">${JSON.stringify({ host: rules })}</script><div id="host" data-eco-trigger="host">${content}</div>`;

const interaction = (value: string, ...scripts: string[]) => ({
	'on:interaction': { value, scripts: scripts.length > 0 ? scripts : ['/lazy.js'] },
});

/** A lazy script that logs the given events on `#target`, as late-loaded UI code would. */
const logEvents = (...types: string[]): string => `
	window.log = [];
	for (const type of ${JSON.stringify(types)}) {
		document.querySelector('#target').addEventListener(type, (event) => window.log.push(event.key ? type + ':' + event.key : type));
	}
	window.lazyLoaded = true;`;

const log = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { log: string[] }).log ?? []);

async function open(page: Page, server: PackageServer, body: string): Promise<void> {
	/** Not `load`: a script the test holds would delay it. */
	await page.goto(server.page('/', `<body>${body}${BOTH_INJECTORS}</body>`), { waitUntil: 'domcontentloaded' });
	await expect(page.locator('html[data-ready]')).toBeAttached();
}

for (const [name, mount] of [
	['<scripts-injector>', element],
	['global injector', global],
] as const) {
	test.describe(`package: ${name}`, () => {
		test('keeps every character typed while the script loads, and replays the keys', async ({ page, server }) => {
			server.script('/lazy.js', logEvents('keydown'));
			const release = server.hold('/lazy.js');
			await open(page, server, mount(interaction('focusin,keydown'), '<input id="target">'));

			await page.locator('#target').click();
			await page.keyboard.type('hey');
			await expect(page.locator('#target')).toHaveValue('hey');
			release();

			await expect.poll(() => log(page)).toEqual(['keydown:h', 'keydown:e', 'keydown:y']);
			await page.keyboard.type('!');
			await expect(page.locator('#target')).toHaveValue('hey!');
		});

		test('runs one click when the pointer enters and clicks during the load', async ({ page, server }) => {
			server.script('/lazy.js', logEvents('click'));
			const release = server.hold('/lazy.js');
			await open(page, server, mount(interaction('mouseenter,click'), '<button id="target">Open</button>'));

			await page.locator('#target').click();
			expect(await log(page)).toEqual([]);
			release();

			await expect.poll(() => log(page)).toEqual(['click']);
			await page.locator('#target').click();
			await expect.poll(() => log(page)).toEqual(['click', 'click']);
			expect(server.count('/lazy.js')).toBe(1);
		});

		test('activates a button once when Enter is pressed during the load', async ({ page, server }) => {
			server.script('/lazy.js', logEvents('keydown', 'click'));
			const release = server.hold('/lazy.js');
			await open(page, server, mount(interaction('keydown,click'), '<button id="target">Open</button>'));

			await page.locator('#target').press('Enter');
			release();

			await expect.poll(() => log(page)).toEqual(['keydown:Enter', 'click']);
		});

		test('toggles a checkbox once when its label is clicked', async ({ page, server }) => {
			server.script('/lazy.js', logEvents('click', 'change'));
			await open(
				page,
				server,
				mount(interaction('click'), '<label>Accept <input type="checkbox" id="target"></label>'),
			);

			await page.getByText('Accept').click();

			await expect(page.locator('#target')).toBeChecked();
			expect(await log(page)).toEqual(['click', 'change']);
		});

		test('leaves the checkbox alone when a link inside its label is clicked', async ({ page, server }) => {
			server.script('/lazy.js', '');
			await open(
				page,
				server,
				mount(
					interaction('click'),
					'<label>Accept the <a href="#terms">terms</a> <input type="checkbox"></label>',
				),
			);

			await page.getByRole('link').click();

			await expect(page).toHaveURL(/#terms$/);
			await expect(page.getByRole('checkbox')).not.toBeChecked();
		});

		test('follows a link clicked during the load', async ({ page, server }) => {
			server.script('/lazy.js', '');
			server.page('/next', '<h1>Next</h1>');
			await open(page, server, mount(interaction('click'), '<a href="/next">Go</a>'));

			await page.getByRole('link').click();

			await expect(page.getByRole('heading')).toHaveText('Next');
		});

		test('keeps the modifier keys of a held click', async ({ page, server }) => {
			server.script(
				'/lazy.js',
				`document.querySelector('#target').addEventListener('click', (event) => { document.title = 'shift: ' + event.shiftKey; });`,
			);
			await open(page, server, mount(interaction('click'), '<button id="target">Open</button>'));

			await page.locator('#target').click({ modifiers: ['Shift'] });

			await expect(page).toHaveTitle('shift: true');
		});

		test('submits a form with the Enter key', async ({ page, server }) => {
			server.script('/lazy.js', '');
			server.page('/search', '<h1>Results</h1>');
			const form =
				'<form action="/search"><input name="q"><button name="from" value="button">Search</button></form>';
			await open(page, server, mount(interaction('submit'), form));

			await page.locator('input').fill('chair');
			await page.locator('input').press('Enter');

			await expect(page).toHaveURL(`${server.origin}/search?q=chair&from=button`);
		});

		test('lets the loaded script stop a held submit', async ({ page, server }) => {
			server.script(
				'/lazy.js',
				`document.querySelector('form').addEventListener('submit', (event) => { event.preventDefault(); document.title = 'Validated'; });`,
			);
			await open(
				page,
				server,
				mount(interaction('submit'), '<form action="/search"><button>Search</button></form>'),
			);

			await page.getByRole('button').click();

			await expect(page).toHaveTitle('Validated');
			expect(server.count('/search?')).toBe(0);
		});

		test('replays a click inside a shadow root on the inner element', async ({ page, server }) => {
			server.script('/lazy.js', `window.lazyLoaded = true;`);
			await open(page, server, mount(interaction('click'), '<div id="shadow"></div>'));
			await page.evaluate(() => {
				const root = document.querySelector('#shadow')!.attachShadow({ mode: 'open' });
				root.innerHTML = '<button>Inner</button>';
				root.querySelector('button')!.addEventListener('click', () => {
					document.title = `clicked, loaded: ${'lazyLoaded' in window}`;
				});
			});

			await page.getByRole('button', { name: 'Inner' }).click();

			await expect(page).toHaveTitle('clicked, loaded: true');
		});

		test('still delivers the click when the script fails to load', async ({ page, server }) => {
			await open(
				page,
				server,
				mount(interaction('click', '/missing.js'), `<button onclick="document.title = 'Clicked'">Go</button>`),
			);

			await page.getByRole('button').click();

			await expect(page).toHaveTitle('Clicked');
			await expect(page.locator('#host')).toHaveAttribute('data-error', '/missing.js');
			await page.evaluate(() => (document.title = ''));
			await page.getByRole('button').click();
			await expect(page).toHaveTitle('Clicked');
			expect(server.count('/missing.js')).toBe(1);
		});

		test('loads on visible only once the element is scrolled near', async ({ page, server }) => {
			server.script('/lazy.js', '');
			await open(
				page,
				server,
				`<div style="height: 300vh"></div>${mount({ 'on:visible': { value: '50px', scripts: ['/lazy.js'] } }, '<p>Below</p>')}`,
			);
			await page.waitForTimeout(200);
			expect(server.count('/lazy.js')).toBe(0);

			await page.getByText('Below').scrollIntoViewIfNeeded();

			await expect(page.locator('#host')).toHaveAttribute('data-load-reason', 'visible');
			expect(server.count('/lazy.js')).toBe(1);
		});
	});
}

test.describe('package: touch', () => {
	test.use({ hasTouch: true });

	for (const [name, mount] of [
		['<scripts-injector>', element],
		['global injector', global],
	] as const) {
		test(`${name} keeps the click of a tap whose touchstart was held`, async ({ page, server }) => {
			server.script(
				'/lazy.js',
				`${logEvents('touchstart', 'click')}
				document.querySelector('#target').addEventListener('touchstart', (event) => window.log.push('touches:' + event.touches.length));`,
			);
			const release = server.hold('/lazy.js');
			await open(page, server, mount(interaction('touchstart,click'), '<button id="target">Tap</button>'));

			await page.locator('#target').tap();
			release();

			await expect.poll(() => log(page)).toEqual(['touchstart', 'touches:1', 'click']);
		});
	}
});

test.describe('package: page lifecycle', () => {
	test('both bundles share one request for a script they both need', async ({ page, server }) => {
		server.script('/lazy.js', 'window.runs = (window.runs ?? 0) + 1;');
		const release = server.hold('/lazy.js');
		const idle = { 'on:idle': { scripts: ['/lazy.js'] } };
		await open(page, server, element(idle, '').replace('id="host"', 'id="element"') + global(idle, ''));
		release();

		await expect(page.locator('#element')).toHaveAttribute('data-loaded', '');
		await expect(page.locator('#host')).toHaveAttribute('data-loaded', '');
		expect(server.count('/lazy.js')).toBe(1);
		expect(await page.evaluate(() => (window as unknown as { runs: number }).runs)).toBe(1);
	});

	test('binds the new page after a client navigation that replaces the body and the map', async ({
		page,
		server,
	}) => {
		server.script('/first.js', '');
		server.script('/second.js', '');
		await open(page, server, global(interaction('click', '/first.js'), '<button>First</button>'));

		const next = global(interaction('click', '/second.js'), '<button>Second</button>').replaceAll('host', 'next');
		await page.evaluate((html) => {
			const body = document.createElement('body');
			body.innerHTML = html;
			document.body.replaceWith(body);
			(window as unknown as { injector: { refresh(): void } }).injector.refresh();
		}, next);
		await page.getByRole('button', { name: 'Second' }).click();

		await expect(page.locator('#next')).toHaveAttribute('data-loaded-scripts', '/second.js');
		expect(server.count('/first.js')).toBe(0);
	});

	test('binds elements inserted into a replaced body without a refresh', async ({ page, server }) => {
		server.script('/lazy.js', '');
		await open(page, server, global(interaction('click'), '<button>Old</button>'));

		await page.evaluate(() => {
			document.body.replaceWith(document.createElement('body'));
			document.body.innerHTML = '<div id="late" data-eco-trigger="host"><button>Late</button></div>';
		});
		await page.getByRole('button', { name: 'Late' }).click();

		await expect(page.locator('#late')).toHaveAttribute('data-loaded', '');
	});

	test('stops after cleanup and works again after a second init', async ({ page, server }) => {
		server.script('/lazy.js', '');
		await open(page, server, global(interaction('click'), '<button>Go</button>'));

		await page.evaluate(() => (window as unknown as { injector: { cleanup(): void } }).injector.cleanup());
		await page.getByRole('button').click();
		await page.waitForTimeout(100);
		expect(server.count('/lazy.js')).toBe(0);

		await page.evaluate(() => (window as unknown as { initGlobalInjector(): void }).initGlobalInjector());
		await page.getByRole('button').click();
		await expect(page.locator('#host')).toHaveAttribute('data-loaded', '');
	});

	test('reads content that is still streaming in when the bundles run', async ({ page, server }) => {
		server.script('/element.js', '');
		server.script('/global.js', '');
		const idle = (script: string) => ({ 'on:idle': { scripts: [script] } });
		const [open, close] = element(idle('/element.js'), '')
			.replace('id="host"', 'id="element"')
			.split('<script type');
		await page.goto(
			server.page(
				'/',
				`<head><script type="ecopages/global-injector-map">${JSON.stringify({ late: idle('/global.js') })}</script></head>` +
					`<body>${BOTH_INJECTORS.replace('type="module"', 'type="module" async')}`,
				open,
				`<script type${close}`,
				'<div id="late" data-eco-trigger="late"></div>',
				'</body>',
			),
		);

		await expect(page.locator('#element')).toHaveAttribute('data-loaded', '');
		await expect(page.locator('#late')).toHaveAttribute('data-loaded', '');
	});
});

test.describe('package: triggers', () => {
	const COMPONENT = `
		export const start = () => {
			window.starts = (window.starts ?? 0) + 1;
			window.log = [];
			document.querySelector('#target').addEventListener('click', () => window.log.push('click'));
		};`;
	const starts = (page: Page) => page.evaluate(() => (window as unknown as { starts?: number }).starts);

	async function openTrigger(page: Page, server: PackageServer, trigger: string, before = ''): Promise<() => void> {
		server.script('/component.js', COMPONENT);
		const release = server.hold('/component.js');
		const bind = `<script type="module">
			import { bindTrigger } from '/dist/triggers.js';
			bindTrigger(document.querySelector('#host'), ${trigger}, async () => (await import('/component.js')).start());
			document.documentElement.dataset.ready = '';
		</script>`;
		await page.goto(
			server.page('/', `<body>${before}<div id="host"><button id="target">Buy</button></div>${bind}</body>`),
			{
				waitUntil: 'domcontentloaded',
			},
		);
		await expect(page.locator('html[data-ready]')).toBeAttached();
		return release;
	}

	for (const trigger of [
		`{ 'on:interaction': 'mouseenter,focusin' }`,
		`{ 'on:visible': true }`,
		`{ 'on:idle': true }`,
	]) {
		test(`keeps the first click with ${trigger}`, async ({ page, server }) => {
			const release = await openTrigger(page, server, trigger);
			await page.locator('#target').click();
			release();

			await expect.poll(() => log(page)).toEqual(['click']);
			await page.locator('#target').click();
			await expect.poll(() => log(page)).toEqual(['click', 'click']);
			expect(await starts(page)).toBe(1);
			expect(server.count('/component.js')).toBe(1);
		});
	}

	test('follows a link once when a router takes the click before the component is ready', async ({
		page,
		server,
	}) => {
		const router = `<script>
			window.visits = [];
			document.addEventListener('click', (event) => {
				const link = event.target.closest('a');
				if (!link || event.defaultPrevented) return;
				event.preventDefault();
				window.visits.push(link.getAttribute('href'));
			}, true);
		</script>`;
		const release = await openTrigger(page, server, `{ 'on:interaction': 'mouseenter' }`, router);
		await page
			.locator('#target')
			.evaluate((button) => button.insertAdjacentHTML('afterend', '<a href="/next">Next</a>'));
		await page.getByRole('link').click();
		release();

		await expect.poll(() => starts(page)).toBe(1);
		await page.waitForTimeout(50);
		expect(await page.evaluate(() => (window as unknown as { visits: string[] }).visits)).toEqual(['/next']);
	});

	test('sees an element with display: contents come into view', async ({ page, server }) => {
		const tall = '<style>#host { display: contents }</style><div style="height: 5000px"></div>';
		(await openTrigger(page, server, `{ 'on:visible': true }`, tall))();
		await page.waitForTimeout(200);
		expect(server.count('/component.js')).toBe(0);
		await page.locator('#target').scrollIntoViewIfNeeded();
		await expect.poll(() => starts(page)).toBe(1);
	});

	test('loads nothing until the element is near, and starts when idle without input', async ({ page, server }) => {
		const tall = '<div style="height: 5000px"></div>';
		(await openTrigger(page, server, `{ 'on:visible': true }`, tall))();
		await page.waitForTimeout(200);
		expect(server.count('/component.js')).toBe(0);
		await page.locator('#host').scrollIntoViewIfNeeded();
		await expect.poll(() => starts(page)).toBe(1);

		(await openTrigger(page, server, `{ 'on:idle': true }`))();
		await expect.poll(() => starts(page)).toBe(1);
	});
});
