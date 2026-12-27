// Both directories remain usable as ordinary linked pages without JavaScript.
(() => {
  const byId = id => document.getElementById(id);
  const search = byId('wf-search'), kind = byId('wf-kind'), count = byId('wf-count');
  const noun = kind ? 'workflow' : 'field note';
  const archive = byId('wf-archive');
  const normalize = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const groups = [...document.querySelectorAll('.wf-page section')].map(section => ({
    section,
    jump: document.querySelector(`.wf-jumps a[href="#${section.id}"]`),
    cards: [...section.querySelectorAll('.wf-card')].map(card => {
      // Search the descriptions, skipping repeated button and link labels.
      const visible = [...card.children].filter(el => el.matches('.wf-meta, .wf-note, h3, p'))
        .map(el => el.textContent);
      const text = normalize([card.id, section.querySelector('h2').textContent, ...visible].join(' '));
      const panels = [...card.querySelectorAll('details')].map(details => {
        const body = normalize([...details.querySelectorAll('p, .wf-models li')].map(p => p.textContent).join(' '));
        const panel = { details, body, expanded: false };
        details.querySelector('summary').addEventListener('click', () => { panel.expanded = false; });
        return panel;
      });
      return { card, text, panels };
    }),
  }));
  function filter() {
    const terms = normalize(search.value).split(' ').filter(Boolean);
    const input = kind?.value || '';
    let total = 0;
    for (const { section, jump, cards } of groups) {
      let matches = 0;
      for (const entry of cards) {
        const { card, text, panels } = entry;
        const missing = terms.filter(t => !text.includes(t));
        card.hidden = (input && card.dataset.input !== input) ||
          !missing.every(term => panels.some(p => p.body.includes(term)));
        if (!card.hidden) matches++;
        else card.querySelectorAll('audio,video').forEach(media => { if (!media.paused) media.pause(); });
        // A model and an observation may match in different sections.
        // Clear only the sections opened by the search itself.
        for (const panel of panels) {
          const reveal = !card.hidden && missing.some(term => panel.body.includes(term));
          if (reveal && !panel.details.open) {
            panel.details.open = true;
            panel.expanded = true;
          } else if (!reveal && panel.expanded) {
            panel.details.open = false;
            panel.expanded = false;
          }
        }
      }
      section.hidden = jump.hidden = !matches;
      jump.querySelector('span').textContent = matches;
      total += matches;
    }
    count.hidden = !terms.length && !input;
    count.textContent = total ? `${total} ${noun}${total === 1 ? '' : 's'} found` : 'No matches. Try another word or select Clear.';
  }
  function clear() {
    search.value = '';
    if (kind) kind.value = '';
  }
  function edit() {
    if (archive) archive.hidden = true;
    // A previous search or card link no longer describes this selection.
    if (location.hash && /^https?:$/.test(location.protocol)) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    filter();
  }
  function followLink() {
    // Keep saved card links usable without listing retired items in search.
    if (archive) {
      const slug = location.hash.slice(1);
      archive.hidden = !archive.dataset.retired.split(' ').includes(slug);
      if (!archive.hidden) {
        archive.querySelector('a').href = '/#library=' + slug;
        archive.scrollIntoView({ block: 'center' });
        return;
      }
    }
    // The editor passes search words in the fragment, local to this tab.
    if (location.hash.startsWith('#find=')) {
      clear();
      search.value = new URLSearchParams(location.hash.slice(1)).get('find').slice(0, search.maxLength);
      filter();
      byId('wf-filters').scrollIntoView({ block: 'center' });
      return;
    }
    const target = byId(location.hash.slice(1));
    if (target?.closest('[hidden]')) {
      clear();
      filter();
      target.scrollIntoView();
    }
  }
  search.addEventListener('input', edit);
  kind?.addEventListener('change', edit);
  byId('wf-clear').addEventListener('click', () => { clear(); edit(); search.focus(); });
  window.addEventListener('hashchange', followLink);
  byId('wf-filters').hidden = false;
  filter();
  followLink();
})();
