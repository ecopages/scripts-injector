---
'@ecopages/scripts-injector': minor
---

`on:idle` now waits until the browser is idle, after two seconds at most, instead of loading the scripts right after the element connects. A browser without `requestIdleCallback`, such as many versions of Safari, loads them at the page's `load` event or after two seconds, whichever is first. A script that must run as early as possible should be an ordinary `<script type="module">`.

`@ecopages/scripts-injector/triggers` is a new entry. Its `bindTrigger(element, trigger, start)` runs a function on `on:idle`, `on:visible` or `on:interaction`, holds clicks and submits until the promise of that function settles, and then replays them.

Fixes:

- A click that a client-side router has already handled is no longer replayed, which navigated twice. Nothing is replayed on an element that has left the page.
- `on:visible` works for an element with `display: contents`.
- When a click loads a script before `on:idle` does, `data-load-reason` stays that of the click, and `data-loaded` is sent once.
