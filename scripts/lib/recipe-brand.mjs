// Standalone recipes can't import pages.css. Keep the same colors and vector
// artwork here without fetching fonts, adding scripts or changing their CSP.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inlineWordmark, syncConnector } from './brand-icons.mjs';

const asset = name => readFileSync(new URL('../../brand/' + name, import.meta.url), 'utf8').trim();
const tokens = asset('nanoodle-v1.0.0/tokens/tokens.css');
const connector = syncConnector('<svg data-nano-connector="26"></svg>');
const wordmark = inlineWordmark();

const page = `
:root, body {
  --canvas:var(--nano-color-canvas); --panel:var(--nano-color-panel); --raised:var(--nano-color-raised);
  --text:var(--nano-color-ink); --subtle:var(--nano-color-muted); --rule:var(--nano-color-line);
  --action:var(--nano-color-accent); --link:var(--nano-color-accent-ink);
  color-scheme:dark; color:var(--text); background:var(--canvas); font-family:var(--nano-font-body);
  accent-color:var(--action);
}
.nn-nav { display:flex; gap:.75rem; align-items:center; flex-wrap:wrap; min-height:4rem;
  width:min(94%,72rem); margin:auto; border-bottom:1px solid var(--rule) }
.nn-nav a { display:inline-flex; align-items:center; min-height:44px; gap:.4rem;
  color:var(--subtle); font:700 .875rem/1.4 var(--nano-font-body); text-decoration:none }
.nn-nav a:hover { color:var(--text); text-decoration:underline }
.nn-nav a:first-child { margin-right:auto }
.nn-nav svg { display:block; width:96px; height:auto; border-radius:0 }
.nn-nav svg:first-child { width:1.6rem; height:1.6rem }
main h2, main h3 { font-family:var(--nano-font-body) }
main h1 { color:var(--text); font-family:var(--nano-font-display); font-weight:700; font-style:normal; letter-spacing:-.035em }
body :focus-visible, body label:focus-within { outline:2px solid var(--link); outline-offset:3px }
@media(max-width:25rem){.nn-nav{gap:.5rem}.nn-nav a{font-size:.8rem}}
`;

// Theme only the surrounding interface. Leave puzzle pieces, visual cues,
// illustrations, caption tracks and the actual video inside each player alone.
const fields = `
main :is(button,select,textarea), main input[type=number] {
  color:var(--text); background:var(--raised); border:1px solid var(--nano-color-control-line);
  border-radius:var(--nano-radius-control); min-height:var(--nano-control-height)
}
main :is(button,select):enabled:hover { border-color:var(--link) }
`;

const skins = {
  'clock-check': fields + `
body { padding-top:0 }
.nn-nav { width:min(100%,740px); margin-bottom:1.5rem }
main { background:var(--panel); border:1px solid var(--rule); border-radius:var(--nano-radius-card); box-shadow:none }
main header span, main summary, main .save, main .save:hover { color:var(--link) }
main .save, main .save:hover { background:none; border:none }
main .row { border-color:var(--rule) }
main input[type=checkbox] { accent-color:var(--action) }
main .actions button:not(.secondary) { color:var(--canvas); background:var(--action); border-color:transparent }
main .actions .secondary { color:var(--text); background:var(--raised) }
main .actions .secondary:hover { background:var(--panel) }
#answer { background:var(--raised); color:var(--nano-color-success) }
`,
  'float-check': fields + `
:root { --paper:var(--panel); --teal:var(--link); --edge:var(--rule); --rust:var(--nano-color-error) }
main .target, #cargo b { color:var(--canvas) }
#cargo button, #cargo button:disabled[aria-pressed=false], dialog textarea { background:var(--raised); box-shadow:none }
#cargo button[aria-pressed=true], main .primary { background:var(--action); color:var(--canvas); border-color:transparent; box-shadow:none }
main .primary:hover:not(:disabled) { background:var(--link) }
main .primary:disabled { background:var(--rule); color:var(--subtle) }
main .result, body dialog { background:var(--panel); color:var(--text) }
main footer { color:var(--subtle) }
`,
  'contour-check': `
:root { --teal:var(--link); --paper:var(--panel); --line:var(--rule) }
main header p, main .explain, main details p, main .small { color:var(--subtle) }
main .turn, main details input, main button:not(.hit), main select { color:var(--text); background:var(--raised); border-color:var(--nano-color-control-line); border-radius:var(--nano-radius-control) }
main .switch button[aria-pressed=true], #score { color:var(--canvas); background:var(--action); border-color:transparent }
#score:hover:enabled { background:var(--link) }
`,
  'morse-check': fields + `
:root { --dark:var(--text); --sand:var(--panel); --muted:var(--subtle); --sea:var(--link); --mint:var(--raised); --line:var(--rule) }
main header, #keyTable, main .group { background:var(--raised); border-color:var(--rule) }
main header .label, main header p { color:var(--subtle) }
main .panel { border-color:var(--rule) }
main .dark { background:var(--action); color:var(--canvas); border-color:transparent }
#letters div, #meter span { background:var(--canvas) }
#meter .press { background:var(--action) }
#meter .now { background:var(--nano-color-warning) }
#loadError { color:var(--nano-color-error) }
`,
  'lens-check': fields + `
main figure, main header, main footer { border-color:var(--rule); box-shadow:none }
main footer label, main footer button, main footer label:hover, main footer button:hover { color:var(--link); background:none; border-color:transparent }
main button.primary { color:var(--canvas); background:var(--action); border-color:transparent }
#zoom { background:var(--canvas) }
#error { color:var(--nano-color-error) }
`,
  'kanizsa-check': `
main nav button, main label { color:var(--text); background:var(--panel); border-color:var(--nano-color-control-line); border-radius:var(--nano-radius-control) }
main nav button:hover, main label:hover, main nav button.active { color:var(--text); background:var(--raised); border-color:var(--link) }
#shuffle { background:var(--action); color:var(--canvas); border-color:transparent }
#shuffle:hover { background:var(--link) }
#status { color:var(--subtle) }
`,
  'knight-check': `
:root { --paper:var(--text); --soft:var(--subtle); --line:var(--rule) }
main button:not(.square), main select, main textarea, main input, #history, main .journey { background:var(--panel); border-color:var(--nano-color-control-line); border-radius:var(--nano-radius-control) }
main button.primary, main button[aria-pressed=true] { background:var(--action); color:var(--canvas) }
`,
  'life-check': fields + `
:root { --line:var(--rule); --fog:var(--subtle) }
body { padding-top:0 }
.nn-nav { width:min(100%,1010px); margin-bottom:clamp(1.25rem,4vw,3rem) }
main .primary { color:var(--canvas); background:var(--action); border-color:transparent }
main .primary:hover { background:var(--link) }
`,
  'read-my-lips': `
:root { --surface:var(--panel); --note:var(--subtle) }
body { grid-template-rows:auto 1fr }
main article { box-shadow:none; border-color:var(--rule); border-radius:var(--nano-radius-card) }
main button { background:var(--raised); border-radius:var(--nano-radius-control) }
#primary { background:var(--action); color:var(--canvas) }
#primary:hover { background:var(--link) }
`,
  'caption-the-clip': `
:root { --ink:var(--subtle); --edge:var(--rule); --accent:var(--link) }
main { margin-top:1.5rem }
main aside, main textarea { color:var(--text); background:var(--panel) }
main button, main .file { background:var(--raised); color:var(--text); border-color:var(--nano-color-control-line); border-radius:var(--nano-radius-control) }
#save, #play { background:var(--action); color:var(--canvas) }
`,
  'reframe-the-clip': fields + `
:root { --muted:var(--subtle) }
body { padding-top:0 }
.nn-nav { width:100%; margin-bottom:1.5rem }
main button[aria-pressed=true], #play { color:var(--canvas); background:var(--action) }
`,
};

const block = content => '<!-- Nanoodle page -->\n' + content + '\n<!-- /Nanoodle page -->\n';

// Recover the exact reviewed bytes for the offline hash check. The caller
// compares the whole file, including both generated blocks, on every --check.
export function originalPlayer(bytes) {
  return Buffer.from(bytes.toString().replace(/<!-- Nanoodle page -->\n[\s\S]*?\n<!-- \/Nanoodle page -->\n/g, ''));
}

export function brandPlayer(slug, bytes) {
  const html = bytes.toString();
  assert(skins[slug], 'Review the interface for ' + slug);
  assert.equal(html.split('</style>\n').length, 2);
  assert.equal(html.split('<main>').length, 2);
  const style = block(`<meta name="theme-color" content="#0b0d12">
<style>
${tokens}
${page}${skins[slug]}</style>`);
  const bar = block(`<div class="nn-nav" role="navigation" aria-label="Nanoodle">
  <a href="/" aria-label="Nanoodle home">${connector}${wordmark}</a>
  <a href="/examples/library/play/#${slug}">Activities</a>
  <a href="/examples/library/#${slug}">Recipe</a>
</div>`);
  return Buffer.from(html.replace('</style>\n', () => '</style>\n' + style).replace('<main>', () => bar + '<main>'));
}
