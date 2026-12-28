// Reproduce the site PR's companion revisions or exercise current upstreams.
// Use a new directory. Never reset a developer's sibling checkout.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const suite = ['nanoodle-js', 'nanoodle-py'];
const runners = [...suite, 'nanoodle-rs'];
const examples = [...suite, 'nanoodle-skill', 'noodle-skills', 'run-noodle-action', 'built-with-nanoodle', 'nanoodle-mcp'];
const all = [...new Set([...runners, ...examples])];
const groups = { parity: ['nanoodle-js'], suite, replays: runners, examples, all };
const file = new URL('./ci-companions.json', import.meta.url);
const url = repo => 'https://github.com/nanoodlecom/' + repo + '.git';
const git = (...args) => execFileSync('git', args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
}).trim();

function revision(repo, sha) {
  if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha) || /^0+$/.test(sha)) {
    throw new Error('Expected a full Git commit ID for ' + repo);
  }
  return sha;
}

function run([command, group, directory, mode, ...extra]) {
  const pins = JSON.parse(readFileSync(file, 'utf8'));
  for (const repo of all) revision(repo, pins[repo]);
  if (Object.keys(pins).length !== all.length) throw new Error('Unexpected repository in ci-companions.json');

  if ((command === 'status' || command === 'update') && group === undefined) {
    const current = {};
    for (const repo of all) {
      const [sha] = git('ls-remote', '--exit-code', url(repo), 'HEAD').split(/\s+/);
      current[repo] = revision(repo, sha);
      if (sha !== pins[repo]) console.log(repo, pins[repo], '->', sha);
    }
    if (all.every(repo => pins[repo] === current[repo])) console.log('All companion revisions are current.');
    else if (command === 'update') writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
    else process.exitCode = 1;
    return;
  }

  if (command !== 'checkout' || !Object.hasOwn(groups, group) || !directory ||
      (mode !== undefined && mode !== '--latest') || extra.length) {
    throw new Error('Usage: node scripts/ci-companions.mjs status | update | checkout <parity|suite|replays|examples|all> <new-directory> [--latest]');
  }
  const root = resolve(directory);
  mkdirSync(root);
  for (const repo of groups[group]) {
    const dir = join(root, repo);
    mkdirSync(dir);
    git('init', '--quiet', dir);
    git('-C', dir, 'fetch', '--quiet', '--no-tags', '--depth=1', url(repo), mode ? 'HEAD' : pins[repo]);
    git('-C', dir, 'checkout', '--quiet', '--detach', 'FETCH_HEAD');
    const head = revision(repo, git('-C', dir, 'rev-parse', 'HEAD'));
    if (!mode && head !== pins[repo]) throw new Error(repo + ' did not resolve to its pinned revision');
    console.log(repo, head, head === pins[repo] ? '(pinned)' : '(latest, pinned ' + pins[repo] + ')');
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
