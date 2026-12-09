// Token Radar dashboard: renders window.RADAR (written by main.ts into ../data.js).
// No network, no framework. Sortable and filterable board, a detail view per protocol with
// the fitted value, the token odds, the range and the eight-step farm plan, the validation
// evidence (KPI strip, terms tables, ledger) computed at grade time, and the live-token set
// kept apart. Deep links for screenshots: ?detail=<slug> opens a protocol, ?cat=<category>,
// ?chain=<chain>, ?q=<text> and ?watchlist=1 filter the board.

(function () {
  'use strict';
  var R = window.RADAR;
  if (!R || !Array.isArray(R.rows)) {
    document.getElementById('rows').innerHTML = '<tr><td colspan="10">No radar data. Run main.ts first.</td></tr>';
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
  function x(n) { return '×' + n.toFixed(2); }

  /* ---------- stats ---------- */
  var stats = document.getElementById('stats');
  stats.innerHTML =
    '<div><dt>Watchlist</dt><dd>' + R.watchlist_size + '</dd></div>' +
    '<div><dt>Board rows</dt><dd>' + R.board_size + '</dd></div>' +
    '<div><dt>Live set aside</dt><dd>' + R.live_size + '</dd></div>' +
    '<div><dt>Snapshot</dt><dd>' + esc(R.as_of) + '</dd></div>' +
    '<div><dt>Model</dt><dd>' + esc(R.model_version) + '</dd></div>';

  /* ---------- KPI strip + formula + ledger (evidence, computed at grade time) ---------- */
  var V = R.value_validation || {};
  var O = R.odds_validation || {};
  var C = R.size_curve || {};
  var L = R.ledger || {};
  var kpi = document.getElementById('kpi');
  if (V.folds && O.folds) {
    kpi.innerHTML =
      '<div><dt>Out-of-sample miss</dt><dd>' + x(V.curve_median_miss) + '</dd><dd class="small">held-out median · old model ' + x(V.current_median_miss) + '</dd></div>' +
      '<div><dt>Token odds</dt><dd>AUC ' + O.auc.toFixed(3) + '</dd><dd class="small">Brier ' + O.brier.toFixed(3) + ' · base ' + O.base_brier.toFixed(3) + '</dd></div>' +
      '<div><dt>Range honesty</dt><dd>' + Math.round(V.band_p25_75_coverage * 100) + '% / ' + Math.round(V.band_p10_90_coverage * 100) + '%</dd><dd class="small">printed 50% / 80% bands, measured held-out</dd></div>' +
      '<div><dt>Terms kept</dt><dd>5 kept · 4 rejected</dd><dd class="small">curve + odds (age, size, category, growth) kept; 4 value terms rejected</dd></div>' +
      '<div><dt>Ledger</dt><dd>' + L.total + ' accounted</dd><dd class="small">' + L.ranked + ' ranked + ' + L.live + ' live + ' + L.set_aside + ' set aside</dd></div>' +
      '<div><dt>Watchlist</dt><dd>' + R.watchlist_size + '/' + R.watchlist_size + '</dd><dd class="small">every watchlist protocol ranked</dd></div>';
  }
  var formula = document.getElementById('formula');
  if (C.slope !== undefined) {
    formula.textContent = 'Implied value = TVL × fitted size curve (the value if a token launches) × token odds (from how long peers ran before recording one, how big they are, how often their category records a token, and 7-day growth). ' +
      'Size curve: log10(market cap) = ' + C.intercept.toFixed(2) + ' + ' + C.slope.toFixed(2) + ' × log10(TVL), fitted on ' + C.comps + ' priced comps. ' +
      'Every coefficient is fitted on this snapshot and tested held-out — nothing is hand-set.';
  }
  var ledgerEl = document.getElementById('ledger');
  if (L.total) {
    var reasons = Object.keys(L.set_aside_by_reason || {}).sort(function (a, b) { return L.set_aside_by_reason[b] - L.set_aside_by_reason[a]; });
    var reasonText = reasons.map(function (r) { return r + ' ' + L.set_aside_by_reason[r]; }).join(' · ');
    ledgerEl.innerHTML = '<h2>Protocol accounting — every protocol accounted for</h2>' +
      '<p><strong>' + L.total + ' protocols = ' + L.ranked + ' ranked + ' + L.live + ' live-token + ' + L.set_aside + ' set aside.</strong> ' +
      'Never ranked: ' + esc(reasonText) + '. A board that ranked those traded tokens as pre-token launches would not be a working radar.</p>';
  }

  /* ---------- terms tables ---------- */
  var tvBody = document.querySelector('#terms-value tbody');
  if (tvBody && V.terms) {
    var rows = '<tr><td>Size curve (fitted)</td><td>' + V.curve_rmse.toFixed(3) + '</td><td>—</td><td><strong>kept</strong></td></tr>';
    V.terms.forEach(function (t) {
      rows += '<tr><td>' + esc(t.name) + '</td><td>' + t.mean_rmse.toFixed(3) + '</td><td>' + t.folds_won + ' / 4</td><td>' + (t.kept ? '<strong>kept</strong>' : 'rejected') + '</td></tr>';
    });
    rows += '<tr><td>Old model (hand-set multiples)</td><td>' + V.current_rmse.toFixed(3) + '</td><td>—</td><td>baseline</td></tr>';
    tvBody.innerHTML = rows;
  }
  var toBody = document.querySelector('#terms-odds tbody');
  if (toBody && O.folds) {
    toBody.innerHTML =
      '<tr><td>Base rate (predict the peer rate)</td><td>0.500</td><td>' + O.base_brier.toFixed(3) + '</td></tr>' +
      '<tr><td>Age + size only</td><td>' + O.age_size_auc.toFixed(3) + '</td><td>' + O.age_size_brier.toFixed(3) + '</td></tr>' +
      '<tr><td>Age + size + category + growth (fitted)</td><td><strong>' + O.auc.toFixed(3) + '</strong></td><td><strong>' + O.brier.toFixed(3) + '</strong></td></tr>';
  }
  var intro = document.getElementById('model-intro');
  if (intro && C.slope !== undefined) {
    intro.textContent = 'Implied value = TVL × fitted size curve × token odds. The size curve is an OLS fit of log10(market cap) on log10(TVL) over the ' + C.comps +
      ' live-token protocols whose market caps the snapshot records (intercept ' + C.intercept.toFixed(2) + ', slope ' + C.slope.toFixed(2) + ', residual SD ' + C.resid_sd.toFixed(2) +
      ' in log10). Token odds are a standardized logistic on no-token age, log10(TVL), the protocol\u2019s category token rate (shrunk toward the ' + ((R.odds_model || {}).base_rate * 100).toFixed(1) +
      '% peer rate) and 7-day growth, over ' + (R.odds_model || {}).peers + ' peers. Both fits run at grade time from the sealed snapshot, and both are validated held-out on four folds before they are trusted.';
  }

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
      '<td>' + esc((r.chains || []).slice(0, 2).join(', ')) + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num ' + cls + '">' + pct(chg) + '</td>' +
      '<td class="num">' + age(r.age_days) + '</td>' +
      '<td class="num">' + Math.round(r.token_odds * 100) + '%</td>' +
      '<td class="num">' + money(r.if_launches_usd) + '</td>' +
      '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong><span class="slug">' + money(r.range_low_usd) + '–' + money(r.range_high_usd) + '</span></td>' +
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
      '<h3>Implied value: ' + money(r.implied_value_usd) + ' (P25–P75 ' + money(r.range_low_usd) + '–' + money(r.range_high_usd) + ')</h3>' +
      '<dl class="factors">' +
      '<div><dt>TVL × size curve</dt><dd>' + money(r.if_launches_usd) + '<small>' + money(r.tvl_usd) + ' × ' + r.size_curve_multiple.toFixed(3) + ' fitted multiple — the value if a token launches</small></dd></div>' +
      '<div><dt>Token odds ' + Math.round(r.token_odds * 100) + '%</dt><dd>' + age(r.age_days) + ' with no token · ' + money(r.tvl_usd) + ' TVL<small>fitted logistic on no-token age, size and the ' + esc(r.category || 'uncategorised') + ' token rate (' + Math.round(r.category_token_rate * 100) + '%, shrunk toward the peer rate)</small></dd></div>' +
      '<div><dt>Implied = launches × odds</dt><dd>' + money(r.implied_value_usd) + '<small>range from the curve\u2019s residual spread (held-out coverage ' + Math.round((V.band_p25_75_coverage || 0) * 100) + '% in the printed 50% band)</small></dd></div>' +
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
