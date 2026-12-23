---
'@ecopages/scripts-injector': patch
---

A held click is replayed as a copy of the original instead of with `.click()`. It keeps its modifier keys, and a click on a label works in Firefox. Held touch events are replayed in Safari, where copying them threw an error.
