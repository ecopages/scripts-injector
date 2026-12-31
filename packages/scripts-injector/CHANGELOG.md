# @ecopages/scripts-injector

## 0.2.1

### Patch Changes

- [#16](https://github.com/ecopages/scripts-injector/pull/16) [`ee3fe50`](https://github.com/ecopages/scripts-injector/commit/ee3fe5067438b4fc2efd40eb18ef301c2ab02d6d) Thanks [@andeeplus](https://github.com/andeeplus)! - Interaction rules that share an event now load their scripts in parallel, and the event replays once all of them have loaded. Before, the second rule's scripts were requested only after the first rule's had loaded.

## 0.2.0

### Minor Changes

- [#14](https://github.com/ecopages/scripts-injector/pull/14) [`6171073`](https://github.com/ecopages/scripts-injector/commit/6171073f7bdd7e984d17dc037a3b55063f912d47) Thanks [@andeeplus](https://github.com/andeeplus)! - `on:idle` now waits until the browser is idle, after two seconds at most, instead of loading the scripts right after the element connects. A browser without `requestIdleCallback`, such as many versions of Safari, loads them at the page's `load` event or after two seconds, whichever is first. A script that must run as early as possible should be an ordinary `<script type="module">`.

    `@ecopages/scripts-injector/triggers` is a new entry. Its `bindTrigger(element, trigger, start)` runs a function on `on:idle`, `on:visible` or `on:interaction`, holds clicks and submits until the promise of that function settles, and then replays them.

    Fixes:

    - A click that a client-side router has already handled is no longer replayed, which navigated twice. Nothing is replayed on an element that has left the page.
    - `on:visible` works for an element with `display: contents`.
    - When a click loads a script before `on:idle` does, `data-load-reason` stays that of the click, and `data-loaded` is sent once.

## 0.1.6

### Patch Changes

- [#7](https://github.com/ecopages/scripts-injector/pull/7) [`63168ce`](https://github.com/ecopages/scripts-injector/commit/63168ce1861796d7663af5b5fe89f5b40008d5cb) Thanks [@andeeplus](https://github.com/andeeplus)! - Global `on:interaction` no longer swallows the first activation of a second trigger that shares an id with an already loaded one. Events pass through untouched when the scripts are loaded, are held while a script is still loading, and are replayed after load (clicks via `.click()`, other events cloned, including keyboard events and targets that are the trigger element itself).

- [#13](https://github.com/ecopages/scripts-injector/pull/13) [`af6c559`](https://github.com/ecopages/scripts-injector/commit/af6c559810cd23dcf3af3cc66f5bd8dec70efb55) Thanks [@andeeplus](https://github.com/andeeplus)! - A held click is replayed as a copy of the original instead of with `.click()`. It keeps its modifier keys, and a click on a label works in Firefox. Held touch events are replayed in Safari, where copying them threw an error.

- [#9](https://github.com/ecopages/scripts-injector/pull/9) [`1f0021c`](https://github.com/ecopages/scripts-injector/commit/1f0021c363853a313718e4f20b9d09dfdebdfe47) Thanks [@andeeplus](https://github.com/andeeplus)! - Remove the TypeScript `^5` peer dependency that 0.1.5 still declared, and publish type declarations that resolve on their own.

    Interaction replay:

    - A held `submit` now submits the form, with its submitter. It was cancelled and never sent.
    - Only `click` and `submit` have their default action held. Typing, focus and taps are no longer cancelled while scripts load.
    - `<scripts-injector>` holds events before handlers inside it run, so those handlers run once instead of twice, and it replays events that target the element itself.
    - Pointer, input, wheel and custom events keep their interface and properties, `detail` included.

    Loading:

    - A script that fails is reported in `data-error` and `failedScripts`, and no longer in `loadedScripts` or `data-loaded-scripts`.
    - `on:visible` loads as soon as any part of the element is within the margin, so very tall elements load too. An invalid margin or `true` falls back to the default instead of throwing.
    - An injector ignores the map of an injector nested inside it, and picks up a map added after it connects.

    Global injector:

    - `cleanup()` removes interaction listeners too, and a later `initGlobalInjector()` binds the elements again.
    - Copies of a bound element are bound, removed elements are released, and binding survives a replaced `<body>`.

    The package can be imported during server rendering.

## 0.1.5

### Patch Changes

- Refactor `@ecopages/scripts-injector/global` to be framework-agnostic by returning a handle from `initGlobalInjector()`:
    - `refresh()` to re-parse maps and re-bind trigger elements.
    - `cleanup()` to disconnect observers and disable further refresh processing.
- Remove built-in `eco:after-swap` coupling from the global injector.
- Improve global injector runtime correctness:
    - Keep per-element loaded script tracking for mixed rules.
    - Ensure `data-loaded` is set consistently when all rule scripts are satisfied.
    - Preserve listener teardown behavior to avoid interaction replay loops.
    - Emit `failedScripts` in `DATA_LOADED` detail and write `data-error` on failures.
- Expand and modernize the global injector test suite around idle/interaction/visible/mixed/binding/refresh lifecycles.

## 0.1.3

### Patch Changes

- [#3](https://github.com/ecopages/scripts-injector/pull/3) [`b37f8b0`](https://github.com/ecopages/scripts-injector/commit/b37f8b0b82c826e6370cb87b2d031ec2b4201e9f) Thanks [@andeeplus](https://github.com/andeeplus)! - feat(events-enhancements): enhance ScriptsInjector with event replay, race condition prevention, and error tracking

## 0.1.2

### Patch Changes

- [`e3cd579`](https://github.com/ecopages/scripts-injector/commit/e3cd57980931b15191927318e721640aec612b4e) - - Refactor to add TSDoc for all public methods
    - Improve cleanup in `disconnectedCallback`
    - Prevent duplicate script injections
    - Fix custom element re-registration issues for better HMR support

## 0.1.1

### Patch Changes

- [`b9ce9fa`](https://github.com/ecopages/scripts-injector/commit/b9ce9fabb534a2887dc2a91fbf151dbb8ab7bb1f) - Fixed exports in package.json

## 0.1.0

### Minor Changes

- [`68152e5`](https://github.com/ecopages/scripts-injector/commit/68152e54605d134a6b9f8fccb0bf5f9f273d77e4) - This update prepares the package for public release. It includes necessary configurations and optimizations to ensure the package is ready for distribution.
