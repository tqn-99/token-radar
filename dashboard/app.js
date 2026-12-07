// Token Radar dashboard: renders window.RADAR (written by main.ts into ../data.js).
// No network, no framework. Sortable and filterable board, a detail view per protocol with
// the four model factors and the eight-step farm plan, and the live-token set kept apart.
// Deep links for screenshots: ?detail=<slug> opens a protocol, ?cat=<category>,
// ?chain=<chain>, ?q=<text> and ?watchlist=1 filter the board.

(function () {
  'use strict';
  var R = window.RADAR;
  if (!R || !Array.isArray(R.rows)) {
    document.getElementById('rows').innerHTML = '<tr><td colspan="8">No radar data. Run main.ts first.</td></tr>';
    window.__shotReady = true;
    return;
  }

  var WATCH = new Set(R.watchlist || []);
  var params = new URLSearchParams(location.search);

  /* ---------- formatting ---------- */
  function money(n) {
    if (n === null || n === undefined) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function age(n) {
    if (n === null || n === undefined) return '—';
    if (n < 30) return n + 'd';
    if (n < 365) return Math.round(n / 30) + 'mo';
    return (n / 365).toFixed(1) + 'y';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- stats ---------- */
  var stats = document.getElementById('stats');
  stats.innerHTML =
    '<div><dt>Watchlist</dt><dd>' + R.watchlist_size + '</dd></div>' +
    '<div><dt>Board rows</dt><dd>' + R.board_size + '</dd></div>' +
    '<div><dt>Live set aside</dt><dd>' + R.live_size + '</dd></div>' +
    '<div><dt>Snapshot</dt><dd>' + esc(R.as_of) + '</dd></div>' +
    '<div><dt>Model</dt><dd>' + esc(R.model_version) + '</dd></div>';

  /* ---------- filter controls ---------- */
  var cats = [], chains = [];
  R.rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  var catSel = document.getElementById('cat');
  cats.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });
  var chainSel = document.getElementById('chain');
  chains.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o); });

  var qEl = document.getElementById('q');
  var watchEl = document.getElementById('watch');
  qEl.value = params.get('q') || '';
  catSel.value = params.get('cat') || '';
  chainSel.value = params.get('chain') || '';
  watchEl.checked = params.get('watchlist') === '1';

  /* ---------- sorting ---------- */
  var sortKey = 'rank';
  var sortDir = 1;
  var ths = document.querySelectorAll('#board th[data-sort]');
  function setSort(key) {
    if (sortKey === key) { sortDir = -sortDir; }
    else { sortKey = key; sortDir = key === 'name' || key === 'category' ? 1 : -1; }
    ths.forEach(function (th) {
      th.removeAttribute('aria-sort');
      if (th.getAttribute('data-sort') === sortKey) th.setAttribute('aria-sort', sortDir === 1 ? 'ascending' : 'descending');
    });
    render();
  }
  ths.forEach(function (th) {
    th.addEventListener('click', function () { setSort(th.getAttribute('data-sort')); });
  });
  document.querySelector('#board th[data-sort="rank"]').setAttribute('aria-sort', 'ascending');

  /* ---------- filtering + rendering ---------- */
  var rowsEl = document.getElementById('rows');
  var countEl = document.getElementById('count');
  var openSlug = null;

  function filtered() {
    var q = qEl.value.trim().toLowerCase();
    var cat = catSel.value;
    var chain = chainSel.value;
    var watchOnly = watchEl.checked;
    var out = R.rows.filter(function (r) {
      if (watchOnly && !WATCH.has(r.slug)) return false;
      if (cat && r.category !== cat) return false;
      if (chain && (r.chains || []).indexOf(chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    out.sort(function (a, b) {
      var av = a[sortKey], bv = b[sortKey];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'string') return av.localeCompare(bv) * sortDir;
      return (av - bv) * sortDir;
    });
    return out;
  }

  function rowHtml(r) {
    var chg = r.change_7d;
    var cls = chg === null ? '' : (chg >= 0 ? 'up' : 'down');
    var badge = WATCH.has(r.slug) ? '<span class="badge" title="On the watchlist">W</span>' : '';
    return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === openSlug ? ' class="open"' : '') + '>' +
      '<td>' + r.rank + '</td>' +
      '<td><span class="name">' + esc(r.name) + '</span>' + badge + '<span class="slug">' + esc(r.slug) + '</span></td>' +
      '<td>' + esc(r.category || '—') + '</td>' +
      '<td>' + esc((r.chains || []).slice(0, 3).join(', ')) + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num ' + cls + '">' + pct(chg) + '</td>' +
      '<td class="num">' + age(r.age_days) + '</td>' +
      '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong></td>' +
      '</tr>';
  }

  function render() {
    var list = filtered();
    rowsEl.innerHTML = list.slice(0, 100).map(rowHtml).join('');
    countEl.textContent = list.length + ' of ' + R.board_size + ' rows' + (list.length > 100 ? ' (first 100 shown)' : '');
    rowsEl.querySelectorAll('tr').forEach(function (tr) {
      tr.addEventListener('click', function () { openDetail(tr.getAttribute('data-slug')); });
    });
  }

  /* ---------- detail view ---------- */
  var detailEl = document.getElementById('detail');
  function openDetail(slug) {
    var r = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) { r = R.rows[i]; break; }
    if (!r) return;
    openSlug = slug;
    var base = r.tvl_usd * r.category_multiple;
    var steps = r.farm_steps.map(function (s) {
      var m = s.match(/^(.*?)\s*Cost:\s*(.*?)\s*Time:\s*(.*?)\s*\.?$/);
      if (!m) return '<li>' + esc(s) + '</li>';
      var cost = m[2].replace(/\.+$/, '');
      var time = m[3].replace(/\.+$/, '');
      return '<li>' + esc(m[1]) + ' <span class="ct">Cost: ' + esc(cost) + '. Time: ' + esc(time) + '.</span></li>';
    }).join('');
    detailEl.innerHTML =
      '<h2>' + esc(r.name) + (WATCH.has(r.slug) ? ' <span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="meta">' + esc(r.slug) + ' · ' + esc(r.category || 'uncategorised') + ' · ' + esc((r.chains || []).join(', ')) +
      ' · TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · age ' + age(r.age_days) + '</p>' +
      '<h3>Implied value: ' + money(r.implied_value_usd) + '</h3>' +
      '<dl class="factors">' +
      '<div><dt>TVL × sector</dt><dd>' + money(Math.round(base)) + '<small>' + money(r.tvl_usd) + ' × ' + r.category_multiple.toFixed(2) + ' (' + esc(r.category || 'default') + ')</small></dd></div>' +
      '<div><dt>Growth ×' + r.growth_multiplier.toFixed(2) + '</dt><dd>' + pct(r.change_7d) + '<small>7-day TVL change, clamped −50…+100%</small></dd></div>' +
      '<div><dt>Age ×' + r.age_multiplier.toFixed(2) + '</dt><dd>' + age(r.age_days) + '<small>trust rises, launch odds peak at 6–24 months</small></dd></div>' +
      '<div><dt>Chains ×' + r.chain_multiplier.toFixed(2) + '</dt><dd>' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + '<small>broader distribution for a launch</small></dd></div>' +
      '</dl>' +
      '<h3>Farm plan — eight steps</h3>' +
      '<ol class="steps">' + steps + '</ol>';
    detailEl.hidden = false;
    render();
    detailEl.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- live table ---------- */
  var liveEl = document.getElementById('liverows');
  liveEl.innerHTML = R.live.map(function (p) {
    var chg = p.change_7d;
    var cls = chg === null ? '' : (chg >= 0 ? 'up' : 'down');
    return '<tr><td><span class="name">' + esc(p.name) + '</span><span class="slug">' + esc(p.slug) + '</span></td>' +
      '<td>' + esc(p.category || '—') + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num"><strong>' + money(p.mcap_usd) + '</strong></td>' +
      '<td class="num ' + cls + '">' + pct(chg) + '</td></tr>';
  }).join('');

  /* ---------- events + deep links ---------- */
  [qEl, catSel, chainSel, watchEl].forEach(function (el) {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });
  render();
  var detailSlug = params.get('detail');
  if (detailSlug) openDetail(detailSlug);
  window.__shotReady = true;
})();
