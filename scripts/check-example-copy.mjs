#!/usr/bin/env node
// Exercise the exact clipboard helpers used by the editor, shared apps
// and standalone exports. The browser checks also exercise a real dialog.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const text = 'First line\n\n  a <symbol> & a second line  \n';
for (const file of ['index.html', 'play.html']) {
  const html = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const source = html.match(/async function copyText\([^\n]+\n[\s\S]*?\n\}/g);
  assert.equal(source?.length, 1, file + ' clipboard helper');
  for (const mode of ['clipboard', 'dialog', 'scope', 'rejected', 'exception', 'detached']) {
    const calls = [];
    const success = ['clipboard', 'dialog', 'scope', 'detached'].includes(mode);
    let attached, selected, restored = 0;
    const body = { appendChild: el => { attached = body; } };
    const dialog = { appendChild: el => { attached = dialog; } };
    const button = {
      isConnected: mode !== 'detached',
      closest: tag => mode === 'dialog' && tag === 'dialog' ? dialog : null,
      focus: options => { if (options.preventScroll) restored++; },
    };
    const navigator = { clipboard: { async writeText(value) {
      calls.push(value);
      if (mode !== 'clipboard') throw new Error('Access declined');
    } } };
    const document = {
      body, activeElement: button,
      createElement(tag) {
        assert.equal(tag, 'textarea');
        return {
          style: {},
          select() { selected = this.value; },
          remove() { attached = undefined; },
        };
      },
      execCommand(cmd) {
        calls.push([cmd, selected, attached === dialog ? 'dialog' : attached === body ? 'body' : 'missing']);
        if (mode === 'exception') throw new Error('Copy unavailable');
        return mode !== 'rejected';
      },
    };
    const copy = runInNewContext('(' + source[0] + ')', { document, navigator });
    const label = file + ' / ' + mode;
    assert.equal(await copy(text, mode === 'scope' ? dialog : undefined), success, label);
    const host = ['dialog', 'scope'].includes(mode) ? 'dialog' : 'body';
    assert.deepEqual(calls, mode === 'clipboard' ? [text] : [text, ['copy', text, host]], label);
    assert.equal(attached, undefined, label + ' leaked text');
    assert.equal(restored, Number(mode !== 'clipboard' && button.isConnected), label + ' focus');
  }
}
console.log('Checked literal text, dialog selection, focus and cleanup in both clipboard helpers');
