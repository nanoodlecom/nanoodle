# Patchling

The editor and app builder import this self-hosted copy of Patchling 0.4.2: the [npm release](https://www.npmjs.com/package/patchling/v/0.4.2), which matches tag [`v0.4.2`](https://github.com/255BITS/patchling/releases/tag/v0.4.2) at commit `3a6e979e71fee009bbb06e1b2a5ecd35b57c7f8b`. The MIT license is included in [LICENSE](LICENSE).

`index.js` and every module it reaches are here. The review UI (`element.js`, `react.js`, `change-session.js`) and the type files are left out because nothing in Nanoodle loads them.

One file differs from upstream. `prompts.js` upstream reads its text with `import … from './parity/prompts.json' with { type: 'json' }`. Safari before 17.2, Firefox before 138 and Chrome before 123 cannot parse that line, and one module that fails to parse stops everything that imports it. Here the same JSON sits in `parity/prompts.js` as `export default { … };`. No other line is changed.

To re-sync, check out the release tag in 255BITS/patchling, copy `src/index.js`, the modules it reaches and `LICENSE` here, turn `src/parity/prompts.json` into `parity/prompts.js` as above, remove modules that are no longer reached, and update the version and commit. Then run `node scripts/check-patchling-vendor.mjs`. The application supplies its planner and apply models and streaming clients.
