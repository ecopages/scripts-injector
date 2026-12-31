---
'@ecopages/scripts-injector': patch
---

Interaction rules that share an event now load their scripts in parallel, and the event replays once all of them have loaded. Before, the second rule's scripts were requested only after the first rule's had loaded.
