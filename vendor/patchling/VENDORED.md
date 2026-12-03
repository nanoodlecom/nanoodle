# Patchling

The editor and app builder import this self-hosted copy of Patchling. All eight JavaScript files match `src/*.js` in the [tagged GitHub prerelease](https://github.com/255BITS/patchling/releases/tag/main-9e08992e1e3e24bfe1a141a7b9753a4ad1350d7b) at commit `9e08992e1e3e24bfe1a141a7b9753a4ad1350d7b`. The upstream package manifest at this commit declares version `0.3.2`. The MIT license is included in [LICENSE](LICENSE).

To re-sync, check out the desired release tag in 255BITS/patchling, copy its complete `src/*.js` set and `LICENSE` here, remove any obsolete modules, and update the tag and commit above. The application supplies its planner and apply models and streaming clients.
