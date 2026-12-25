---
'@ecopages/scripts-injector': minor
---

`on:idle` now waits until the browser is idle, after two seconds at most, instead of loading the scripts right after the element connects. A browser without `requestIdleCallback`, such as many versions of Safari, loads them after the page has loaded. A script that must run as early as possible should be an ordinary `<script type="module">`.

`@ecopages/scripts-injector/triggers` is a new entry. Its `bindTrigger(element, trigger, start)` runs a function on `on:idle`, `on:visible` or `on:interaction`, holds clicks and submits until the promise of that function settles, and then replays them.
