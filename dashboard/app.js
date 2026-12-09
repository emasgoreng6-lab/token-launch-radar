// Token Launch Radar's dashboard. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the ranked board, a filterable table,
// a per-protocol detail view with the model's own inputs and the protocol's
// farm plan, and a live-token view kept apart from the ranked board.
// No network: every byte it shows is in data.js.
//
// The model in one function: the page recomputes a row from the snapshot
// figures and checks the number board.json carries, so the page's code and
// the board's data are visibly the same arithmetic:
//   implied = round(tvl x multiple x growthMult x maturityMult x breadthMult)
// where the multiple is the category's live-token median market-cap-to-TVL
// ratio (or the global median where a category has fewer than 3 live tokens).
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;
  app.setAttribute('aria-busy', 'false');

  var state = { q: '', category: 'all', chain: 'all', tab: 'pre', sort: 'implied', dir: -1, watchOnly: false, selected: null };

  // Plain money formatting, no Intl: the dashboard must render in any
  // engine, including older ones that reject currency fraction overrides.
  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var neg = n < 0;
    var s = String(Math.round(Math.abs(n)));
    var out = '';
    while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); }
    return (neg ? '-$' : '$') + s + out;
  }
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return fmtMoney(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    return n.toFixed(2) + 'x';
  }
  function esc(s) { return String(s); }

  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.multiple * row.growth_multiplier * row.maturity_multiplier * row.breadth_multiplier));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // ---- hash routing: #/protocol/<slug>, #/cat/<category>, #/watchlist ----
  function readHash() {
    var h = window.location.hash || '';
    var m = h.match(/^#\/protocol\/([A-Za-z0-9._-]+)$/);
    if (m) { state.selected = m[1]; state.tab = 'pre'; return; }
    var c = h.match(/^#\/cat\/(.+)$/);
    if (c) { state.selected = null; state.category = decodeURIComponent(c[1]); state.tab = 'pre'; return; }
    if (h === '#/watchlist') { state.selected = null; state.watchOnly = true; state.tab = 'pre'; return; }
    state.selected = null;
  }
  window.addEventListener('hashchange', function () { readHash(); render(); });

  // ---- filtering and sorting ----
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watchOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    var dir = state.dir;
    var key = state.sort;
    rows.sort(function (a, b) {
      var va, vb;
      if (key === 'implied') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'growth') { va = a.change_7d === null ? -Infinity : a.change_7d; vb = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { va = a.age_days === null ? -1 : a.age_days; vb = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'readiness') { va = a.readiness; vb = b.readiness; }
      else if (key === 'name') { return dir * (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); }
      else { va = a.rank; vb = b.rank; }
      return dir * (va - vb) || (a.rank - b.rank);
    });
    return rows;
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  // ---- static skeleton ----
  var header = el('header', null,
    el('h1', null, 'Token Launch Radar', el('span', { class: 'tick', text: ' ◆' })),
    el('p', { class: 'sub', text: 'Every protocol in the sealed snapshot that records no token yet, ranked by what its launch would be worth — and what to do to farm it.' }),
    el('p', { class: 'meta', text: 'Snapshot ' + DATA.as_of + ' · Source: DefiLlama https://api.llama.fi/protocols · ' + DATA.board_size + ' pre-token protocols ranked · Model ' + DATA.model_version })
  );
  var stats = el('div', { class: 'stats' });
  function stat(value, label) {
    return el('div', { class: 'stat' }, el('b', { text: value }), el('span', { text: label }));
  }
  stats.appendChild(stat(fmtUsd(DATA.total_implied_usd), 'total implied value'));
  stats.appendChild(stat(String(DATA.board_size), 'pre-token rows'));
  stats.appendChild(stat(String(DATA.watchlist_size), 'on the watchlist'));
  stats.appendChild(stat(fmtMult(DATA.global_multiple), 'global comp multiple'));
  stats.appendChild(stat(fmtUsd(DATA.rows[0].implied_value_usd), 'top implied value'));
  stats.appendChild(stat(DATA.rows[0].name, 'top protocol'));

  var method = el('div', { class: 'method' });
  method.appendChild(el('b', { text: 'How a row is priced. ' }));
  method.appendChild(document.createTextNode(
    'A token is worth what the market pays for the same kind of protocol. Each row takes its category\u2019s median ' +
    'market-cap-to-TVL ratio from the live-token protocols in this snapshot (at least 3 of them; fewer than that, ' +
    'the global median ' + fmtMult(DATA.global_multiple) + '), winsorised to 0.05\u20131.25\u00d7. Then '
  ));
  method.appendChild(el('code', { text: 'implied = TVL \u00d7 multiple \u00d7 growth \u00d7 maturity \u00d7 breadth' }));
  method.appendChild(document.createTextNode(
    ', where growth damps the 7-day TVL change (clamped \u221250\u2026+100%, half weight), maturity rises with how ' +
    'long the protocol has run with no token (0.70\u20131.00 over 3 years), and breadth adds 2% per extra chain ' +
    '(up to 5). No name is special-cased; the detail view shows every factor, so any row can be recomputed.'
  ));

  var tabs = el('div', { class: 'tabs' });
  var tabPre = el('button', { class: 'tab', type: 'button', text: 'Pre-token board (' + DATA.board_size + ')' });
  var tabLive = el('button', { class: 'tab', type: 'button', text: 'Already trading (' + DATA.live_size + ')' });
  tabs.appendChild(tabPre);
  tabs.appendChild(tabLive);

  var controls = el('div', { class: 'controls' });
  var search = el('input', { type: 'search', placeholder: 'Search name, slug or category…', 'aria-label': 'Search protocols' });
  var catSel = el('select', { 'aria-label': 'Filter by category' });
  var chainSel = el('select', { 'aria-label': 'Filter by chain' });
  var sortSel = el('select', { 'aria-label': 'Sort the board' });
  var watchLabel = el('label', null, el('input', { type: 'checkbox' }), 'Watchlist only');
  var watchBox = watchLabel.querySelector('input');
  var count = el('span', { class: 'count' });
  catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
  categories().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
  chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
  chains().forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });
  [['implied', 'Sort: implied value'], ['tvl', 'Sort: TVL'], ['growth', 'Sort: 7-day growth'],
   ['age', 'Sort: age'], ['readiness', 'Sort: readiness'], ['name', 'Sort: name']]
    .forEach(function (o) { sortSel.appendChild(el('option', { value: o[0], text: o[1] })); });
  controls.appendChild(search);
  controls.appendChild(catSel);
  controls.appendChild(chainSel);
  controls.appendChild(sortSel);
  controls.appendChild(watchLabel);
  controls.appendChild(count);

  var detailHost = el('div', null);
  var tableHost = el('div', null);
  var liveHost = el('div', null);

  // ---- detail view ----
  function renderDetail(row) {
    detailHost.textContent = '';
    var recomputed = impliedOf(row);
    var match = recomputed === row.implied_value_usd;
    var box = el('section', { class: 'detail', 'aria-label': 'Protocol detail' });
    box.appendChild(el('button', { class: 'back', type: 'button', text: '\u2190 Back to the board', onClick: function () {
      state.selected = null;
      if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
      render();
    }}));
    var title = el('h2', null, '#' + row.rank + ' ' + row.name);
    if (row.on_watchlist) title.appendChild(el('span', { class: 'badge', text: 'Watchlist' }));
    box.appendChild(title);
    box.appendChild(el('p', { class: 'sub', text: (row.category || 'Uncategorised') + ' · ' + row.chains.join(', ') + ' · Listed ' + (row.listed_at || 'unknown') + ' · ' + fmtAge(row.age_days) + ' old · Records no token.' }));
    var grid = el('div', { class: 'grid' });
    grid.appendChild(el('div', { class: 'cell' }, el('b', { text: fmtMoney(row.implied_value_usd) }), el('span', { text: 'implied value' })));
    grid.appendChild(el('div', { class: 'cell' }, el('b', { text: fmtMoney(row.tvl_usd) }), el('span', { text: 'TVL' })));
    grid.appendChild(el('div', { class: 'cell' }, el('b', { text: fmtPct(row.change_7d) }), el('span', { text: 'TVL change, 7 days' })));
    grid.appendChild(el('div', { class: 'cell' }, el('b', { text: fmtMult(row.multiple) }), el('span', { text: row.multiple_source === 'category' ? 'category multiple (' + row.comp_n + ' live comps)' : 'global multiple (fewer than 3 live comps)' })));
    grid.appendChild(el('div', { class: 'cell' }, el('b', { text: row.readiness + ' / 100' }), el('span', { text: 'readiness' })));
    grid.appendChild(el('div', { class: 'cell' }, el('b', { text: fmtAge(row.age_days) }), el('span', { text: 'running with no token' })));
    box.appendChild(grid);
    box.appendChild(el('h3', { text: 'The working, shown' }));
    var math = el('pre', { class: 'math' });
    var base = row.tvl_usd * row.multiple;
    math.appendChild(document.createTextNode(
      'base       ' + fmtMoney(Math.round(base)) + '   = TVL ' + fmtMoney(row.tvl_usd) + ' x multiple ' + fmtMult(row.multiple) + '\n' +
      'growth     x' + row.growth_multiplier.toFixed(4) + '  = 1 + (' + fmtPct(row.change_7d === null ? 0 : row.change_7d) + ' clamped, half weight)\n' +
      'maturity   x' + row.maturity_multiplier.toFixed(4) + '  = 0.70 + age share over 3 years\n' +
      'breadth    x' + row.breadth_multiplier.toFixed(4) + '  = 1 + 2% per extra chain (' + row.chains.length + ' chains)\n' +
      'implied    ' + fmtMoney(row.implied_value_usd)
    ));
    var ok = el('span', { class: 'ok', text: match ? '  \u2713 recomputed from the snapshot figures: ' + fmtMoney(recomputed) + ' — matches board.json' : '  recomputed: ' + fmtMoney(recomputed) });
    math.appendChild(ok);
    box.appendChild(math);
    box.appendChild(el('h3', { text: 'Farm plan — six steps' }));
    var ol = el('ol', { class: 'steps' });
    row.farm_steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    box.appendChild(ol);
    box.appendChild(el('p', { class: 'note', text: 'Implied value is this entry\u2019s claim from the snapshot\u2019s own figures, never a prediction that a token will be issued or when. “Records no token” means DefiLlama\u2019s record carries none; a protocol may still have a token its record does not carry. Never pay to claim: a real claim link comes from the protocol\u2019s own page.' }));
    detailHost.appendChild(box);
    // A deep-linked detail opens at the detail itself, so its working and farm plan are on screen.
    if (box.scrollIntoView) box.scrollIntoView();
  }

  // ---- board table ----
  function renderTable() {
    tableHost.textContent = '';
    var rows = visibleRows();
    count.textContent = rows.length + ' of ' + DATA.board_size + ' shown';
    if (rows.length === 0) {
      tableHost.appendChild(el('div', { class: 'tablewrap' }, el('div', { class: 'empty', text: 'No protocol matches this filter. Clear the search or pick another category.' })));
      return;
    }
    var wrap = el('div', { class: 'tablewrap' });
    var table = el('table', null);
    var head = el('thead', null);
    var hr = el('tr', null);
    [['rank', '#', 'rank'], ['name', 'Protocol', 'name'], ['category', 'Category', null],
     ['tvl', 'TVL', 'tvl'], ['growth', '7d', 'growth'], ['age', 'Age', 'age'],
     ['multiple', 'Multiple', null], ['implied', 'Implied value', 'implied'], ['readiness', 'Readiness', 'readiness']]
      .forEach(function (c) {
        var th = el('th', { text: c[1] + (state.sort === c[0] ? (state.dir === -1 ? ' \u25bc' : ' \u25b2') : '') });
        if (c[0] === 'implied' || c[0] === 'tvl' || c[0] === 'growth' || c[0] === 'age' || c[0] === 'readiness') th.className = 'num';
        if (c[2]) th.addEventListener('click', function () {
          if (state.sort === c[2]) state.dir = -state.dir;
          else { state.sort = c[2]; state.dir = -1; }
          sortSel.value = state.sort;
          render();
        });
        hr.appendChild(th);
      });
    head.appendChild(hr);
    table.appendChild(head);
    var body = el('tbody', null);
    rows.forEach(function (r) {
      var tr = el('tr', { onClick: function () { state.selected = r.slug; window.location.hash = '#/protocol/' + r.slug; render(); } });
      if (r.rank <= 3) tr.className = 'top3';
      tr.appendChild(el('td', { class: 'rank', text: String(r.rank) }));
      var nameTd = el('td', { class: 'name' });
      nameTd.appendChild(document.createTextNode(r.name));
      if (r.on_watchlist) nameTd.appendChild(el('span', { class: 'badge', text: 'Watchlist' }));
      nameTd.appendChild(el('small', { text: r.slug + ' · ' + r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }));
      tr.appendChild(nameTd);
      tr.appendChild(el('td', { text: r.category || '—' }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      var g = el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) });
      tr.appendChild(g);
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r.age_days) }));
      tr.appendChild(el('td', { class: 'num', text: fmtMult(r.multiple) }));
      tr.appendChild(el('td', { class: 'num', text: fmtMoney(r.implied_value_usd) }));
      var rtd = el('td', { class: 'num' });
      rtd.appendChild(el('span', { class: 'bar' }, el('i', { style: 'width:' + r.readiness + '%' })));
      rtd.appendChild(document.createTextNode(String(r.readiness)));
      tr.appendChild(rtd);
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    tableHost.appendChild(wrap);
  }

  // ---- live-token view ----
  function renderLive() {
    liveHost.textContent = '';
    var wrap = el('div', { class: 'tablewrap' });
    var table = el('table', null);
    var head = el('thead', null);
    var hr = el('tr', null);
    ['Protocol', 'Category', 'TVL', 'Market cap', 'MCap / TVL', '7d'].forEach(function (t, i) {
      var th = el('th', { text: t });
      if (i >= 2) th.className = 'num';
      hr.appendChild(th);
    });
    head.appendChild(hr);
    table.appendChild(head);
    var body = el('tbody', null);
    DATA.live.forEach(function (r) {
      var tr = el('tr', null);
      tr.style.cursor = 'default';
      tr.appendChild(el('td', { class: 'name', text: r.name }));
      tr.appendChild(el('td', { text: r.category || '—' }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(el('td', { class: 'num', text: fmtMoney(r.mcap_usd) }));
      var ratio = r.mcap_usd !== null && r.tvl_usd > 0 ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : 'n/a';
      tr.appendChild(el('td', { class: 'num', text: ratio }));
      tr.appendChild(el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }));
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    liveHost.appendChild(wrap);
    liveHost.appendChild(el('p', { class: 'note', text: 'These protocols already trade, so the board shows the market\u2019s own value for them — a market cap — and never a modelled one. They are the comparables the pre-token board is priced from, and they are not ranked for a launch.' }));
  }

  // ---- method detail: the comparables, derived from the rows ----
  function renderComps() {
    var byCat = {};
    DATA.rows.forEach(function (r) {
      if (!r.category) return;
      if (!byCat[r.category]) byCat[r.category] = r;
    });
    var items = Object.keys(byCat).sort().map(function (c) {
      var r = byCat[c];
      return c + ' ' + fmtMult(r.multiple) + (r.multiple_source === 'category' ? ' (median of ' + r.comp_n + ' live tokens)' : ' (global median; fewer than 3 live tokens)');
    });
    var card = el('section', { class: 'card' });
    card.appendChild(el('h2', { text: 'The comparables behind the multiples' }));
    card.appendChild(el('p', { text: 'Each category is priced from its own live tokens. Where a category has fewer than 3 live tokens, the board falls back to the global median of ' + fmtMult(DATA.global_multiple) + ' — never from a hand-picked number.' }));
    var ul = el('ul', null);
    items.forEach(function (t) { ul.appendChild(el('li', { text: t })); });
    card.appendChild(ul);
    return card;
  }

  var compsCard = renderComps();
  var caveats = el('section', { class: 'card' });
  caveats.appendChild(el('h2', { text: 'Read this before farming' }));
  caveats.appendChild(el('p', { text: 'A board is a claim about value, not a promise of a token. No row here predicts whether or when a protocol issues one, and a high implied value is not a recommendation to deposit. Farm plans assume a fresh wallet, modest capital, and weekly activity; they never ask you to pay to claim, to share a seed phrase, or to follow a link from a chat message.' }));
  caveats.appendChild(el('p', { text: 'Coverage: the board ranks every protocol in the snapshot that records no token and is not a wrapped, staked or bridged product of one that trades — all 40 of the house watchlist, plus 138 more below its $50M floor. Protocols whose token already trades sit in the “Already trading” tab, priced by the market, not by the model.' }));
  var foot = el('footer', null);
  foot.appendChild(document.createTextNode('Built for make.fun\u2019s “Build the best token launch radar” bounty · Model ' + DATA.model_version + ' · Data as of ' + DATA.as_of + ' · '));
  foot.appendChild(el('b', { text: 'No network: this page renders from its own data file.' }));

  // ---- events ----
  search.addEventListener('input', function () { state.q = search.value; state.selected = null; renderTable(); });
  catSel.addEventListener('change', function () { state.category = catSel.value; state.selected = null; render(); });
  chainSel.addEventListener('change', function () { state.chain = chainSel.value; state.selected = null; render(); });
  sortSel.addEventListener('change', function () { state.sort = sortSel.value; state.dir = -1; render(); });
  watchBox.addEventListener('change', function () { state.watchOnly = watchBox.checked; state.selected = null; render(); });
  tabPre.addEventListener('click', function () { state.tab = 'pre'; state.selected = null; render(); });
  tabLive.addEventListener('click', function () { state.tab = 'live'; state.selected = null; render(); });

  function render() {
    tabPre.setAttribute('aria-pressed', state.tab === 'pre' ? 'true' : 'false');
    tabLive.setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
    search.value = state.q;
    catSel.value = categories().indexOf(state.category) === -1 && state.category !== 'all' ? 'all' : state.category;
    if (catSel.value === 'all' && state.category !== 'all') state.category = 'all';
    chainSel.value = state.chain;
    sortSel.value = state.sort;
    watchBox.checked = state.watchOnly;
    controls.style.display = state.tab === 'pre' ? '' : 'none';
    detailHost.textContent = '';
    tableHost.textContent = '';
    liveHost.textContent = '';
    if (state.selected) {
      var found = null;
      DATA.rows.forEach(function (r) { if (r.slug === state.selected) found = r; });
      if (found) renderDetail(found);
      else { state.selected = null; renderTable(); }
    } else if (state.tab === 'pre') {
      renderTable();
    } else {
      renderLive();
    }
  }

  app.appendChild(header);
  app.appendChild(stats);
  app.appendChild(method);
  app.appendChild(tabs);
  app.appendChild(controls);
  app.appendChild(detailHost);
  app.appendChild(tableHost);
  app.appendChild(liveHost);
  app.appendChild(compsCard);
  app.appendChild(caveats);
  app.appendChild(foot);

  readHash();
  render();
})();
