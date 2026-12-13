// Both directories remain usable as ordinary linked pages without JavaScript.
(() => {
  const byId = id => document.getElementById(id);
  const search = byId('wf-search'), kind = byId('wf-kind'), count = byId('wf-count');
  const noun = kind ? 'workflow' : 'field note';
  const normalize = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const groups = [...document.querySelectorAll('.wf-page section')].map(section => ({
    section,
    jump: document.querySelector(`.wf-jumps a[href="#${section.id}"]`),
    cards: [...section.querySelectorAll('.wf-card')].map(card => {
      const details = card.querySelector('details');
      // A search for “recipe” should find the cooking task, not every Recipe link.
      const visible = [...card.children].filter(el => el.matches('.wf-meta, .wf-note, h3, p'))
        .map(el => el.textContent);
      const text = normalize([card.id, section.querySelector('h2').textContent, ...visible].join(' '));
      const extra = normalize([...details.querySelectorAll('p')].map(p => p.textContent).join(' '));
      const entry = { card, text, extra, details, expanded: false };
      details.querySelector('summary').addEventListener('click', () => { entry.expanded = false; });
      return entry;
    }),
  }));
  function filter() {
    const terms = normalize(search.value).split(' ').filter(Boolean);
    const input = kind?.value || '';
    let total = 0;
    for (const { section, jump, cards } of groups) {
      let matches = 0;
      for (const entry of cards) {
        const { card, text, extra, details } = entry;
        const missing = terms.filter(t => !text.includes(t));
        card.hidden = (input && card.dataset.input !== input) || !missing.every(t => extra.includes(t));
        if (!card.hidden) matches++;
        else card.querySelectorAll('audio,video').forEach(media => { if (!media.paused) media.pause(); });
        // Reveal a matching model or article title inside the disclosure.
        // Clearing a search should leave manually opened details alone.
        const reveal = !card.hidden && missing.length > 0;
        if (reveal && !details.open) {
          details.open = true;
          entry.expanded = true;
        } else if (!reveal && entry.expanded) {
          details.open = false;
          entry.expanded = false;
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
    // A previous search or card link no longer describes this selection.
    if (location.hash && /^https?:$/.test(location.protocol)) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    filter();
  }
  function followLink() {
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
