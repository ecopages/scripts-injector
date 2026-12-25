# Scripts Injector

The Scripts Injector is a custom element designed to dynamically load scripts into your web page. It provides a way to load scripts based on certain conditions and events.

## Usage

To use the Scripts Injector, you need to include it in your HTML:

```tsx
<scripts-injector></scripts-injector>
```

## Web Component Examples

### Load on idle

```tsx
<scripts-injector scripts="/analytics.js" on:idle>
	<div>Content</div>
</scripts-injector>
```

### Load on interaction

```tsx
<scripts-injector scripts="/heavy-chart.js" on:interaction="mouseenter,focusin">
	<button>Open chart</button>
</scripts-injector>
```

### Load using injector map

```html
<scripts-injector>
	<script type="ecopages/injector-map">
		{
			"on:idle": { "scripts": ["/_assets/tracker.js"] },
			"on:interaction": {
				"value": "click",
				"scripts": ["/_assets/heavy-ui.js"]
			}
		}
	</script>
	<div class="my-component">...</div>
</scripts-injector>
```

## Global Injector Examples (No Web Component)

### 1) Define a global trigger map

```html
<script type="ecopages/global-injector-map">
{
	"analytics-trigger": {
		"on:idle": { "scripts": ["/_assets/tracker.js"] }
	},
	"card-trigger": {
		"on:interaction": {
			"value": "click",
			"scripts": ["/_assets/card-interactions.js"]
		}
	}
}
</script>
```

### 2) Bind standard elements with `data-eco-trigger`

```html
<div data-eco-trigger="analytics-trigger"></div>
<button data-eco-trigger="card-trigger">Open Card</button>
```

### 3) Initialize

```ts
import { initGlobalInjector } from '@ecopages/scripts-injector/global';

const injector = initGlobalInjector();

// Call after SPA route changes / page swaps when new trigger-map tags or
// new [data-eco-trigger] elements are inserted by your framework.
injector.refresh();

// Call during app teardown if needed.
injector.cleanup();
```

`initGlobalInjector()` returns a handle with:

- `refresh()` — re-parse all global maps and bind any unbound elements with `data-eco-trigger`. Elements already bound keep their rules
- `cleanup()` — remove every listener and observer and disable `refresh()`. A later `initGlobalInjector()` binds the elements again

`on:interaction` events are held and replayed as described in [Event Replay](#event-replay).

## Triggers Without Scripts

`@ecopages/scripts-injector/triggers` has the same conditions for code that starts something other than a script, such as a component that hydrates:

```ts
import { bindTrigger } from '@ecopages/scripts-injector/triggers';

const unbind = bindTrigger(element, { 'on:visible': '200px 0px' }, async (reason) => {
	const { hydrate } = await import('./component.js');
	await hydrate(element);
});
```

`bindTrigger()` takes one trigger: `{ 'on:idle': true }`, `{ 'on:visible': true | '<margin>' }` or `{ 'on:interaction': 'mouseenter,focusin' }`.

- **It calls the function once**, with the reason: `idle`, `visible` or `interaction:<event>`.
- **It holds events until the promise of the function settles**: those of `on:interaction`, and `click` and `submit` under every trigger, which also start it at once. They are then replayed as described in [Event Replay](#event-replay).
- **If the promise rejects or takes longer than ten seconds**, the error is logged and the events are replayed, so a link still works.
- **Call `unbind()` when the element leaves the page.** An event already held is still replayed if its target is in the page by then.
- **`on:visible` works for an element with `display: contents`**: it watches what is inside.

## Props

The ScriptInjectorProps type defines the properties that can be used to control the behavior of the scripts-injector custom element. Here are the available properties:

`"on:idle"`: Loads the scripts when the browser is idle (`requestIdleCallback`), after two seconds at most. A browser without `requestIdleCallback`, such as many versions of Safari, loads them at the page's `load` event or after two seconds, whichever is first. For example, `<scripts-injector scripts="/analytics.js" on:idle></scripts-injector>`.

`"on:interaction"`: This optional property allows you to specify a series of events that will trigger the loading of the script. It is a comma-separated list of event names, such as "click" or "mouseenter,focusin". For example, `<scripts-injector on:interaction="mouseenter,focusin"></scripts-injector>` will load the script when the user either mouses over the element or focuses on it.

`"on:visible"`: This optional property can be either a string or a boolean. If it's a string, it should specify the root margin for an Intersection Observer that will load the script when the element comes into view. If it's a boolean and it's true, the script will be loaded when the element comes into view with a default root margin. For example, `<scripts-injector on:visible="50px 1px"></scripts-injector>` will load the script when the element comes into view, with a root margin of 50px 1px. The default is `50px 0px`; an invalid margin is logged and replaced by the default.

`scripts`: This property should be a comma-separated string of scripts to be loaded. For example, `<scripts-injector scripts="script1.js,script2.js"></scripts-injector>` will load script1.js and script2.js.

## Behaviour

### Event Replay

The first `on:interaction` event is stopped before any handler inside the element sees it. Once the scripts have loaded it is **replayed** on the element the user targeted, so each handler runs once, including the ones the scripts just added. An event that another handler has already prevented, such as a link click a client-side router took, loads the scripts and is not held. Nothing is replayed on an element that has left the page.

- **`click`**: the default action is held too, and the replay performs it, so links, checkboxes and submit buttons still work. Modifier keys are kept.
- **`submit`**: the default action is held too, and the replay is `form.requestSubmit()` with the original submitter, so the form is submitted unless a handler prevents it.
- **Any other event**: the default action happens at once (the character is typed, the field gets focus), because a script cannot repeat it. Handlers get a clone with the same interface and properties, such as `key`, `clientX`, `pointerType`, `touches` or a custom event's `detail`. Calling `preventDefault()` on the clone has no effect.

### Race Condition Prevention

Multiple injectors requesting the same script coordinate so the script is fetched once, even when they trigger at the same moment. Coordination happens through the `<script>` tags themselves, so it also works between `<scripts-injector>` and the Global Injector, which ship as separate bundles:

- Every tag the injector adds gets `data-eco-injected`, then `data-eco-loaded` when it loads or `data-eco-failed` when it fails. A failed script is not retried.
- A tag that is still loading is waited on, not treated as loaded. An interaction that arrives meanwhile is held and replayed once the script has loaded.
- A `<script src>` already in the page that the injector did not add, such as server-rendered output, counts as loaded.
- Once every script for an interaction is loaded, later events on any element that uses those scripts pass through untouched: they are not intercepted, prevented or replayed.

### Trusted Types

The injector assigns script URLs to `script.src` as plain strings. If your CSP enforces `require-trusted-types-for 'script'`, define a [`default` policy](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API#the_default_policy) so those assignments are allowed, and decide there which URLs to trust:

```ts
trustedTypes.createPolicy('default', {
  createScriptURL: (url) => url, // replace with your own allowlist
});
```

The CSP must then allow the name, for example `trusted-types default`.

### Load Reason Tracking

After loading, the element receives a `data-load-reason` attribute indicating what triggered the load:

- `idle` - Loaded via `on:idle`
- `visible` - Loaded via `on:visible`
- `interaction:click`, `interaction:mouseenter`, etc. - Loaded via the specific interaction event

### Error Tracking

If any scripts fail to load, the element receives a `data-error` attribute containing the comma-separated list of failed script URLs. The `data-loaded` event on `document` lists them in `failedScripts`, and only the scripts that did load in `loadedScripts`.

```tsx
// Listen for load completion with error info
document.addEventListener('data-loaded', (event) => {
	const { loadedScripts, failedScripts } = event.detail;
	if (failedScripts.length > 0) {
		console.warn('Some scripts failed to load:', failedScripts);
	}
});
```

## Typical usage

The scripts load when the user hovers or focuses the element. If several injectors need the same script, it is fetched once.

```tsx
<scripts-injector on:interaction="mouseenter,focusin" scripts="/path/to/my-element.js">
	<lit-counter class="lit-counter" count={8}></lit-counter>
</scripts-injector>
```

## Alternative Usage: Multi-Trigger Configuration

To avoid deeply nested `<scripts-injector>` instances when different scripts inside a single component require different triggers, you can use the JSON map configuration approach. This allows you to flatten the DOM structure and configure multiple triggers simultaneously on a single injector element:

```html
<scripts-injector>
	<script type="ecopages/injector-map">
		{
			"on:idle": { "scripts": ["/_assets/tracker.js"] },
			"on:interaction": {
				"value": "click",
				"scripts": ["/_assets/heavy-ui.js"]
			}
		}
	</script>
	<!-- Component Content -->
	<div class="my-component">...</div>
</scripts-injector>
```

## Supported Events

`on:interaction` accepts any event name, custom events included. These are the ones `InteractionEvent` suggests, plus pointer events:

- **Pointer:** `pointerenter`, `pointerdown` and the other pointer events
- **Mouse:** `click`, `dblclick`, `mousedown`, `mouseup`, `mouseenter`, `mouseleave`, `mousemove`, `mouseover`, `mouseout`
- **Touch:** `touchstart`, `touchend`, `touchmove`, `touchcancel`
- **Focus:** `focus`, `blur`, `focusin`, `focusout`
- **Keyboard:** `keydown`, `keypress`, `keyup`
- **Form:** `input`, `change`, `submit`
- **UI:** `scroll`, `resize`

## Data Attributes

After script loading completes, the following attributes are set on the element:

| Attribute          | Description                                                                        |
| ------------------ | ---------------------------------------------------------------------------------- |
| `data-loaded`      | Present when all scripts have been loaded (or attempted)                           |
| `data-load-reason` | The trigger that caused scripts to load (`idle`, `visible`, `interaction:<event>`) |
| `data-error`       | Comma-separated list of script URLs that failed to load (only if errors occurred)  |

## Inspiration

This is undeniably heavily influenced by [11ty/is-land](https://github.com/11ty/is-land), [Astro island](https://docs.astro.build/en/concepts/islands/) and the "component island" concept, originally introduced by Etsy's frontend architect, Katie Sylor-Miller.
