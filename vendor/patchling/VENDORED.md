# Patchling

The editor and app builder import this self-hosted copy of [Patchling 0.4.2](https://www.npmjs.com/package/patchling/v/0.4.2). All 47 files in the npm package match tag [`v0.4.2`](https://github.com/255BITS/patchling/releases/tag/v0.4.2) at commit [`3a6e979e71fee009bbb06e1b2a5ecd35b57c7f8b`](https://github.com/255BITS/patchling/commit/3a6e979e71fee009bbb06e1b2a5ecd35b57c7f8b). The MIT license is included in [LICENSE](LICENSE).

`index.js` and every module it reaches are here. The review UI (`element.js`, `react.js`, `change-session.js`) and the type files are left out because nothing in Nanoodle loads them.

One file differs from upstream. `prompts.js` upstream reads its text with `import … from './parity/prompts.json' with { type: 'json' }`. Safari before 17.2, Firefox before 138 and Chrome before 123 cannot parse that line, and one module that fails to parse stops everything that imports it. Here the same JSON sits in `parity/prompts.js` as `export default { … };`. No other line is changed.

To re-sync, verify the npm package against the release tag in 255BITS/patchling. Copy `src/index.js`, the modules it reaches and `LICENSE` here, turn `src/parity/prompts.json` into `parity/prompts.js` as above, remove modules that are no longer reached, and update the version and commit.

Downloaded apps use [`vendor/patchling-app.js`](../patchling-app.js), built from the smaller entry point in `nanoodle-js/src/patchling`. With `NANOODLE_JS` pointing to the SDK checkout carrying the same Patchling release, run `node scripts/gen-js-engine.mjs` and then `node scripts/check-patchling-vendor.mjs` to test both copies. The application supplies its planner and apply models and streaming clients.
