// The full list remains in the HTML for browsers with scripts disabled.
(() => {
  const byId = id => document.getElementById(id);
  const search = byId('wf-search'), kind = byId('wf-kind'), count = byId('wf-count');
  const normalize = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const groups = [...document.querySelectorAll('.wf-page section')].map(section => ({
    section,
    jump: document.querySelector(`.wf-jumps a[href="#${section.id}"]`),
    cards: [...section.querySelectorAll('.wf-card')].map(card => ({
      card, text: normalize([card.id, section.querySelector('h2').textContent, card.textContent].join(' ')),
    })),
  }));
  function filter() {
    const terms = normalize(search.value).split(' ').filter(Boolean);
    let total = 0;
    for (const { section, jump, cards } of groups) {
      let matches = 0;
      for (const { card, text } of cards) {
        card.hidden = (kind.value && card.dataset.input !== kind.value) || !terms.every(t => text.includes(t));
        if (!card.hidden) matches++;
      }
      section.hidden = jump.hidden = !matches;
      jump.querySelector('span').textContent = matches;
      total += matches;
    }
    count.hidden = !terms.length && !kind.value;
    count.textContent = total ? `${total} workflow${total === 1 ? '' : 's'} found` : 'No matches. Try another word or clear the input filter.';
  }
  function clear() {
    search.value = kind.value = '';
    filter();
  }
  search.addEventListener('input', filter);
  kind.addEventListener('change', filter);
  byId('wf-clear').addEventListener('click', () => { clear(); search.focus(); });
  window.addEventListener('hashchange', () => {
    const target = byId(location.hash.slice(1));
    if (target?.closest('[hidden]')) {
      clear();
      target.scrollIntoView();
    }
  });
  byId('wf-filters').hidden = false;
  filter();
})();
