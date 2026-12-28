// The markup is already a complete, weakest-first list. Sort and filter those same rows.
const metrics = ['fun', 'utility', 'originality', 'results'];

export function readView(params, current = false) {
  const sort = params.get('sort');
  const status = params.get('status');
  return {
    sort: metrics.includes(sort) ? sort : 'score',
    order: params.get('order') === 'desc' ? 'desc' : 'asc',
    status: status === 'updated' || (!current && status === 'retired') ? status : 'all',
    q: (params.get('q') || '').slice(0, 128),
  };
}

const defaults = readView(new URLSearchParams());

export function viewQuery(view, current) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(view)) {
    if (current && key === 'status' && value === 'retired') continue;
    if (value !== defaults[key]) params.set(key, value);
  }
  return params.toString();
}

export function terms(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function selectRecipes(rows, { sort, order, status, q }) {
  const words = terms(q).split(' ');
  return rows.filter(r => (status === 'all' || status === r.status) && words.every(w => r.text.includes(w)))
    .sort((a, b) => (order === 'asc' ? 1 : -1) * (a[sort] - b[sort] || a.rank - b.rank));
}

function mount() {
  const byId = id => document.getElementById(id);
  const list = byId('recipes') || byId('examples'), search = byId('query'), metric = byId('metric');
  const filters = byId('filters'), order = byId('order'), reset = byId('reset');
  const rows = Array.from(list.children, node => {
    const { rank, status, category, score, alias } = node.dataset;
    const text = terms([node.querySelector('h2').firstChild.textContent, alias, category, node.id].join(' '));
    const ratings = Array.from(node.querySelectorAll('meter'), el => el.value);
    return { node, rank: +rank, status, score: +score, text,
      ...Object.fromEntries(metrics.map((key, i) => [key, ratings[i]])) };
  });
  const current = list.hasAttribute('data-retired');
  const editions = document.querySelectorAll('#editions a, a.tag');
  let view;
  function render() {
    const selected = selectRecipes(rows, view);
    list.replaceChildren(...selected.map(r => r.node));
    byId('empty').hidden = selected.length > 0;
    const total = rows.length + ' ' + list.id;
    byId('count').textContent = selected.length === rows.length ? total : selected.length + ' of ' + total;
    for (const [group, choice] of [[filters, view.status], [order, view.order]]) {
      for (const button of group?.children || []) button.setAttribute('aria-pressed', String(button.value === choice));
    }
    reset.hidden = Object.keys(view).every(key => view[key] === defaults[key]);
    // The same query can find a recipe by either title. Retired entries exist only in the original.
    const row = location.hash && byId(location.hash.slice(1));
    for (const link of editions) {
      const url = new URL(link.pathname, location.origin);
      const active = url.pathname.endsWith('/current/');
      url.search = viewQuery(view, active);
      if (link.classList.contains('tag')) url.hash = link.hash;
      else if (row && row.matches('li') && !(active && row.dataset.status === 'retired')) url.hash = row.id;
      link.href = url.href;
    }
  }
  function restore() {
    const saved = byId(location.hash.slice(1));
    if (saved?.matches('a.archived-result')) {
      location.replace(saved.href);
      return;
    }
    // A bookmark to a retired row still has its original review and graph.
    if (current && list.dataset.retired.split(' ').includes(location.hash.slice(1))) {
      location.replace('../' + location.hash);
      return;
    }
    const params = new URLSearchParams(location.search);
    if (!filters) params.delete('status');
    view = readView(params, current);
    search.value = view.q;
    metric.value = view.sort;
    render();
    if (location.hash) byId(location.hash.slice(1))?.scrollIntoView();
  }
  function change(patch, historyMethod = 'pushState') {
    const url = new URL(location.pathname, location.origin);
    view = { ...view, ...patch };
    url.search = viewQuery(view, current);
    if (location.href === url.href) return;
    history[historyMethod](null, '', url);
    render();
  }
  search.addEventListener('input', () => change({ q: search.value }, 'replaceState'));
  metric.addEventListener('change', () => change({ sort: metric.value }));
  for (const button of filters?.children || []) button.addEventListener('click', () => change({ status: button.value }));
  for (const button of order.children) button.addEventListener('click', () => change({ order: button.value }));
  reset.addEventListener('click', () => {
    change(defaults);
    metric.value = defaults.sort;
    search.value = '';
    search.focus();
  });
  window.addEventListener('popstate', restore);
  byId('tools').hidden = false;
  restore();
}

if (typeof document !== 'undefined') mount();
