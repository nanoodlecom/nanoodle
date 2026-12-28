// Exercise real fetches against a local two-commit remote. No network or user Git configuration.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'nanoodle-companions-'));
const remote = join(root, 'remote');
const file = join(root, 'ci-companions.json');
const options = {
  cwd: root, encoding: 'utf8',
  env: {
    HOME: root, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Test', GIT_COMMITTER_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_EMAIL: 'test@example.invalid',
  },
};
const git = (...args) => execFileSync('git', args, options).trim();
function run(status, ...args) {
  const result = spawnSync(process.execPath, ['ci-companions.mjs', ...args], options);
  assert.equal(result.status, status, args.join(' ') + '\n' + result.stderr + result.stdout);
  return result.stdout + result.stderr;
}

try {
  const lock = JSON.parse(readFileSync(new URL('./ci-companions.json', import.meta.url)));
  const names = Object.keys(lock);
  for (const sha of Object.values(lock)) assert.match(sha, /^(?!0{40})[a-f0-9]{40}$/);
  copyFileSync(new URL('./ci-companions.mjs', import.meta.url), join(root, 'ci-companions.mjs'));
  git('init', '--quiet', remote);
  for (const repo of names) {
    git('config', '--file', join(root, '.gitconfig'), '--add', 'url.' + pathToFileURL(remote).href + '.insteadOf',
      'https://github.com/nanoodlecom/' + repo + '.git');
  }
  const commit = label => {
    git('-C', remote, 'commit', '-q', '--allow-empty', '-m', label);
    return git('-C', remote, 'rev-parse', 'HEAD');
  };
  const before = commit('before');
  const after = commit('after');
  const pins = Object.fromEntries(names.map(repo => [repo, before]));
  const write = changes => writeFileSync(file, JSON.stringify({ ...pins, ...changes }));
  write({ 'nanoodle-py': after });
  run(0, 'checkout', 'replays', 'locked');
  assert.deepEqual(readdirSync(join(root, 'locked')).sort(), ['nanoodle-js', 'nanoodle-py', 'nanoodle-rs']);
  const head = path => git('-C', path, 'rev-parse', 'HEAD');
  assert.equal(head('locked/nanoodle-js'), before);
  assert.equal(head('locked/nanoodle-py'), after);
  run(0, 'checkout', 'parity', 'current', '--latest');
  assert.equal(head('current/nanoodle-js'), after);
  run(2, 'checkout', 'parity', 'locked', '--latest');
  assert.equal(head('locked/nanoodle-js'), before);
  assert.match(run(1, 'status'), /nanoodle-js/);
  assert.equal(JSON.parse(readFileSync(file))['nanoodle-js'], before);
  run(0, 'update');
  run(0, 'status');
  assert.deepEqual(Object.values(JSON.parse(readFileSync(file))), names.map(() => after));
  run(0, 'checkout', 'examples', 'examples');
  assert.deepEqual(readdirSync(join(root, 'examples')).sort(), names.filter(n => n !== 'nanoodle-rs').sort());

  write({ 'nanoodle-js': 'main' });
  assert.match(run(2, 'checkout', 'suite', 'invalid'), /full Git commit ID/);
  write({ 'nanoodle-js': undefined });
  assert.match(run(2, 'checkout', 'suite', 'missing'), /full Git commit ID/);
  write({ 'nanoodle-js': 'f'.repeat(40) });
  run(2, 'checkout', 'suite', 'unavailable');
  write({});
  git('config', '--file', join(root, '.gitconfig'), '--unset',
    'url.' + pathToFileURL(remote).href + '.insteadOf', 'nanoodle-mcp');
  run(2, 'update');
  assert.deepEqual(JSON.parse(readFileSync(file)), pins);

  console.log('✓ companion revisions stay pinned across upstream changes, report drift and reject missing commits');
} finally {
  rmSync(root, { recursive: true, force: true });
}
