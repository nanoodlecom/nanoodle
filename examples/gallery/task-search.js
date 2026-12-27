// Match the words people use for a job as well as model IDs and example names.
const filler = new Set(('a an and or be can do for from how i in into is it me my of on one our some that the this to up using want what with you your ' +
  'as could if its please show so these those add create generate get give have make need take turn use would like').split(' '));

function words(text) {
  return text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
}

function match(tokens, word) {
  // Preserve short terms like GLB, 3D, and SVG as distinct tokens.
  return tokens.some(t => t === word || (Math.min(word.length, t.length) >= 4 &&
    (t.startsWith(word) || word.startsWith(t))));
}

export function rankTasks(rows, { q = '', from = '', output = '' }) {
  const tokens = [...new Set(words(q.slice(0, 150)))];
  const meaningful = tokens.filter(w => !filler.has(w));
  const query = meaningful.length ? meaningful : tokens;
  const candidates = rows.filter(r => (!from || r.from.split(' ').includes(from)) && (!output || r.type === output));
  if (!query.length) return candidates.map(row => ({ row, partial: false }));
  const hits = candidates.map(row => {
    const goal = words(row.goal);
    const outcome = words(row.outcome);
    const tags = words(row.terms);
    const details = words(row.search);
    return { row, weights: query.map(w => match(goal, w) ? 5 : match(outcome, w) ? 3 : match(tags, w) ? 2 : match(details, w) ? 1 : 0) };
  });
  // Give rare terms more weight than "image" or "video". Require both words
  // in short queries, but tolerate extra words in a sentence.
  const rarity = query.map((_, i) => 1 + Math.log((1 + hits.length) / (1 + hits.filter(h => h.weights[i]).length)));
  const min = query.length <= 2 ? query.length : Math.max(2, Math.ceil(query.length * 0.45));
  return hits.filter(h => h.weights.filter(Boolean).length >= min)
    .map(({ row, weights }) => ({
      row, partial: weights.includes(0),
      score: weights.reduce((sum, w, i) => sum + (w ? w + 2 : 0) * rarity[i], 0),
    }))
    .sort((a, b) => b.score - a.score);
}

function setup(directory) {
  const list = directory.querySelector('.directory-list');
  const rows = Array.from(list.children, element => ({
    element, ...element.dataset,
    goal: element.querySelector('strong').textContent,
    outcome: element.querySelector('.port-label').textContent,
    sample: document.getElementById(element.querySelector('a').hash.slice(1)),
  }));
  for (const { element } of rows) {
    const hint = document.createElement('small');
    hint.textContent = 'Partial match';
    hint.hidden = true;
    element.querySelector('strong').after(hint);
  }
  const status = directory.querySelector('.directory-status');
  const controls = {
    q: directory.querySelector('#workflow-search'),
    from: directory.querySelector('#workflow-input'),
    output: directory.querySelector('#workflow-type'),
  };

  function filter(save) {
    const url = new URL(location.href);
    const state = {};
    for (const [key, field] of Object.entries(controls)) {
      if (!save) field.value = url.searchParams.get(key)?.slice(0, 150) || '';
      if (field.selectedIndex === -1) field.value = '';
      state[key] = field.value.trim();
      if (state[key]) url.searchParams.set(key, state[key]);
      else url.searchParams.delete(key);
    }
    if (save) {
      url.hash = 'workflow-index';
      history.replaceState(history.state, '', url);
    }
    const matches = rankTasks(rows, state);
    for (const row of rows) {
      row.element.hidden = !matches.some(m => m.row === row);
      // Featured and related links can point outside the filtered results.
      row.sample.hidden = row.element.hidden && !row.sample.matches(':target') && !row.sample.querySelector(':target');
      if (row.sample.hidden) {
        for (const player of row.sample.querySelectorAll('video, audio')) if (!player.paused) player.pause();
        row.sample.querySelector('.playable iframe + button')?.click();
      }
    }
    for (const { row, partial } of matches) {
      row.element.querySelector('small').hidden = !partial;
      list.append(row.element);
    }
    status.textContent = matches.length
      ? matches.length + ' of ' + rows.length + ' workflows'
      : 'No matching workflows. Try a shorter search or reset the filters.';
  }

  directory.querySelector('.directory-tools').hidden = status.hidden = false;
  for (const field of Object.values(controls)) {
    field.addEventListener(field === controls.q ? 'input' : 'change', () => filter(true));
  }
  directory.querySelector('#workflow-clear').addEventListener('click', () => {
    for (const field of Object.values(controls)) field.value = '';
    filter(true);
    controls.q.focus();
  });
  addEventListener('popstate', () => filter(false));
  filter(false);
}

if (typeof document !== 'undefined') setup(document.getElementById('workflow-index'));
