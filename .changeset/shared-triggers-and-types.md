---
'@ecopages/scripts-injector': patch
---

Remove the TypeScript `^5` peer dependency that 0.1.5 still declared, and publish type declarations that resolve on their own.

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
