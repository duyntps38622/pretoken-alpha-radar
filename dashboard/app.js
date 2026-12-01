// Pre-Token Alpha Radar Dashboard — Offline Institutional Terminal (No Network Requests)
(function () {
  'use strict';

  const DATA = window.RADAR;
  if (!DATA) return;

  const root = document.getElementById('app');
  const state = {
    tab: 'all', // all | watchlist | early | live
    q: '',
    category: 'all',
    chain: 'all',
    capital: 'all',
    sortKey: 'implied_value_usd',
    sortDir: -1,
    selectedSlug: DATA.rows[0] ? DATA.rows[0].slug : null,
  };

  function readHashParams() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    const p = new URLSearchParams(raw);
    if (p.get('tab')) state.tab = p.get('tab');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('capital')) state.capital = p.get('capital');
    if (p.get('p')) state.selectedSlug = p.get('p');
  }

  function writeHashParams() {
    const p = new URLSearchParams();
    if (state.tab !== 'all') p.set('tab', state.tab);
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.capital !== 'all') p.set('capital', state.capital);
    if (state.selectedSlug) p.set('p', state.selectedSlug);
    const next = p.toString();
    history.replaceState(null, '', next ? '#' + next : window.location.pathname);
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function fmtPct(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
    return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return 'n/a';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function getFilteredRows() {
    if (state.tab === 'live') {
      return DATA.live.filter((r) => {
        if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
        if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
        if (state.q) {
          const q = state.q.toLowerCase();
          if (!r.name.toLowerCase().includes(q) && !r.slug.toLowerCase().includes(q)) return false;
        }
        return true;
      });
    }

    const q = state.q.trim().toLowerCase();
    const filtered = DATA.rows.filter((r) => {
      if (state.tab === 'watchlist' && !r.in_watchlist) return false;
      if (state.tab === 'early' && r.in_watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (state.capital !== 'all' && String(r.capital_tier_usd) !== state.capital) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category || ''} ${(r.chains || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const av = a[state.sortKey] ?? -Infinity;
      const bv = b[state.sortKey] ?? -Infinity;
      if (av === bv) return a.rank - b.rank;
      return av < bv ? -state.sortDir : state.sortDir;
    });
    return filtered;
  }

  function renderTopBar() {
    return el('header', { class: 'topbar' },
      el('div', null,
        el('h1', { class: 'brand-title' },
          el('span', { class: 'brand-dot' }),
          'Pre-Token Alpha Radar'
        ),
        el('p', { class: 'brand-sub', text: `Model ${DATA.model_version}: Implied FDV = TVL × SectorM × Momentum × Maturity × Breadth (Global live median ${DATA.global_median_multiple.toFixed(3)}x)` })
      ),
      el('div', { class: 'meta-pills' },
        el('div', { class: 'pill' }, 'Snapshot ', el('strong', { text: DATA.as_of })),
        el('div', { class: 'pill' }, 'Watchlist ', el('strong', { text: `${DATA.watchlist_size}/${DATA.watchlist_size}` })),
        el('div', { class: 'pill' }, 'Pre-Token ', el('strong', { text: String(DATA.board_size) })),
        el('div', { class: 'pill' }, 'Live Peers ', el('strong', { text: String(DATA.live_size) }))
      )
    );
  }

  function renderKpis(rows) {
    const isLive = state.tab === 'live';
    const totalTvl = rows.reduce((acc, r) => acc + (r.tvl_usd || 0), 0);
    const totalVal = rows.reduce((acc, r) => acc + (isLive ? r.mcap_usd : r.implied_value_usd), 0);
    const sortedVals = rows.map((r) => (isLive ? r.mcap_usd : r.implied_value_usd)).sort((a, b) => a - b);
    const medVal = sortedVals.length ? sortedVals[Math.floor(sortedVals.length / 2)] : 0;
    const topMover = [...rows].filter((r) => typeof r.change_7d === 'number').sort((a, b) => b.change_7d - a.change_7d)[0];

    return el('section', { class: 'kpis' },
      el('div', { class: 'kpi' },
        el('div', { class: 'kpi-label', text: isLive ? 'Filtered Live TVL' : 'Tokenless TVL (Filtered)' }),
        el('div', { class: 'kpi-val', text: fmtUsd(totalTvl) }),
        el('div', { class: 'kpi-sub', text: `${rows.length} protocols in current view` })
      ),
      el('div', { class: 'kpi' },
        el('div', { class: 'kpi-label', text: isLive ? 'Aggregate Live Mcap' : 'Implied Launch FDV Pool' }),
        el('div', { class: 'kpi-val', text: fmtUsd(totalVal) }),
        el('div', { class: 'kpi-sub', text: isLive ? 'Market-observed capitalization' : 'Empirical sector-calibrated value' })
      ),
      el('div', { class: 'kpi' },
        el('div', { class: 'kpi-label', text: isLive ? 'Median Live Mcap' : 'Median Implied FDV' }),
        el('div', { class: 'kpi-val', text: fmtUsd(medVal) }),
        el('div', { class: 'kpi-sub', text: `Floor ${fmtUsd(DATA.floor_usd)} watchlist` })
      ),
      el('div', { class: 'kpi' },
        el('div', { class: 'kpi-label', text: 'Strongest 7d TVL Momentum' }),
        el('div', { class: 'kpi-val pos', text: topMover ? fmtPct(topMover.change_7d) : 'n/a' }),
        el('div', { class: 'kpi-sub', text: topMover ? `${topMover.name} (${topMover.category || 'Other'})` : 'No mover' })
      )
    );
  }

  function renderBenchmarks() {
    const topBench = DATA.sector_benchmarks.slice(0, 8);
    return el('div', { class: 'benchmarks' },
      el('span', { class: 'bench-label', text: 'Live Sector Multiples (Mcap/TVL):' }),
      ...topBench.map((b) =>
        el('button', {
          class: `chip${state.category === b.category ? ' active' : ''}`,
          type: 'button',
          text: `${b.category} ${b.shrunk_multiple.toFixed(2)}x (n=${b.live_count})`,
          onclick: () => {
            state.category = state.category === b.category ? 'all' : b.category;
            render();
          },
        })
      )
    );
  }

  function renderControls() {
    const categories = [...new Set(DATA.rows.map((r) => r.category || 'Uncategorized'))].sort();
    const chains = [...new Set(DATA.rows.flatMap((r) => r.chains || []))].sort();

    const tabs = [
      ['all', `All Pre-Token (${DATA.board_size})`],
      ['watchlist', `Watchlist >=$50M (${DATA.watchlist_size})`],
      ['early', `Early Alpha <$50M (${DATA.early_size})`],
      ['live', `Live Comparables (${DATA.live_size})`],
    ];

    return el('section', { class: 'controls' },
      el('div', { class: 'tabs' },
        ...tabs.map(([id, label]) =>
          el('button', {
            type: 'button',
            class: `tab-btn${state.tab === id ? ' active' : ''}`,
            text: label,
            onclick: () => {
              state.tab = id;
              render();
            },
          })
        )
      ),
      el('div', { class: 'filters' },
        el('input', {
          class: 'input',
          type: 'search',
          placeholder: 'Search protocol, slug, chain...',
          value: state.q,
          oninput: (e) => {
            state.q = e.target.value;
            render();
          },
        }),
        el('select', {
          class: 'select',
          onchange: (e) => {
            state.category = e.target.value;
            render();
          },
        },
          el('option', { value: 'all', text: 'All Categories' }),
          ...categories.map((c) => {
            const opt = el('option', { value: c, text: c });
            if (state.category === c) opt.selected = true;
            return opt;
          })
        ),
        el('select', {
          class: 'select',
          onchange: (e) => {
            state.chain = e.target.value;
            render();
          },
        },
          el('option', { value: 'all', text: 'All Chains' }),
          ...chains.map((c) => {
            const opt = el('option', { value: c, text: c });
            if (state.chain === c) opt.selected = true;
            return opt;
          })
        ),
        el('select', {
          class: 'select',
          onchange: (e) => {
            state.capital = e.target.value;
            render();
          },
        },
          ...[['all', 'All Capital Tiers'], ['50', '$50 Tier'], ['100', '$100 Tier'], ['200', '$200 Tier']].map(([v, label]) => {
            const opt = el('option', { value: v, text: label });
            if (state.capital === v) opt.selected = true;
            return opt;
          })
        ),
        el('button', {
          type: 'button',
          class: 'btn-reset',
          text: 'Reset',
          onclick: () => {
            state.tab = 'all';
            state.q = '';
            state.category = 'all';
            state.chain = 'all';
            state.capital = 'all';
            state.sortKey = 'implied_value_usd';
            state.sortDir = -1;
            render();
          },
        })
      )
    );
  }

  function renderProtocolDetail(row) {
    if (!row) {
      return el('aside', { class: 'detail-card' },
        el('p', { class: 'proto-meta', text: 'Select a protocol row to inspect its empirical valuation breakdown and farming playbook.' })
      );
    }

    const formulaText = `${fmtUsd(row.tvl_usd)} TVL × ${row.sector_multiple.toFixed(3)}x Sector × ${row.momentum_multiplier.toFixed(3)}x Mom × ${row.maturity_multiplier.toFixed(3)}x Mat × ${row.breadth_multiplier.toFixed(2)}x Chain = ${fmtUsd(row.implied_value_usd)}`;

    return el('aside', { class: 'detail-card' },
      el('div', { class: 'detail-header' },
        el('div', null,
          el('h2', { class: 'detail-title', text: `#${row.rank} ${row.name}` }),
          el('div', { class: 'proto-meta' },
            el('span', { class: `badge ${row.in_watchlist ? 'badge-wl' : 'badge-early'}`, text: row.in_watchlist ? 'WATCHLIST' : 'EARLY ALPHA' }),
            ' ',
            `${row.category || 'Uncategorized'} · ${(row.chains || []).slice(0, 3).join(', ') || 'Multi-chain'}`
          )
        ),
        el('div', { class: 'detail-implied' },
          el('div', { class: 'kpi-label', text: 'Implied FDV' }),
          el('div', { class: 'big', text: fmtUsd(row.implied_value_usd) })
        )
      ),
      el('div', { class: 'factor-grid' },
        el('div', { class: 'factor' },
          el('div', { class: 'k', text: 'Locked TVL & 7d Δ' }),
          el('div', { class: 'v', text: `${fmtUsd(row.tvl_usd)} (${fmtPct(row.change_7d)})` })
        ),
        el('div', { class: 'factor' },
          el('div', { class: 'k', text: 'Empirical Sector Mult' }),
          el('div', { class: 'v', text: `${row.sector_multiple.toFixed(3)}x (${row.sector_live_peers} peers)` })
        ),
        el('div', { class: 'factor' },
          el('div', { class: 'k', text: 'Momentum × Maturity' }),
          el('div', { class: 'v', text: `${row.momentum_multiplier.toFixed(2)}x × ${row.maturity_multiplier.toFixed(2)}x (${fmtAge(row.age_days)})` })
        ),
        el('div', { class: 'factor' },
          el('div', { class: 'k', text: 'Chain Breadth & Tier' }),
          el('div', { class: 'v', text: `${row.breadth_multiplier.toFixed(2)}x (${(row.chains || []).length} chains) · $${row.capital_tier_usd}` })
        )
      ),
      el('div', { class: 'formula-box', text: formulaText }),
      el('h3', { class: 'steps-title', text: 'Actionable Farming Playbook (Cost & Time)' }),
      el('ol', { class: 'steps-list' },
        ...(row.farm_steps || []).map((step, i) =>
          el('li', { class: 'step-item' },
            el('span', { class: 'step-num', text: `0${i + 1}` }),
            step
          )
        )
      )
    );
  }

  function sortHeader(label, key, isNum) {
    const arrow = state.sortKey === key ? (state.sortDir === -1 ? ' ↓' : ' ↑') : '';
    return el('th', {
      class: isNum ? 'num' : '',
      text: label + arrow,
      onclick: () => {
        if (state.sortKey === key) state.sortDir *= -1;
        else {
          state.sortKey = key;
          state.sortDir = key === 'rank' ? 1 : -1;
        }
        render();
      },
    });
  }

  function renderTable(rows) {
    const isLive = state.tab === 'live';
    if (isLive) {
      return el('section', { class: 'table-card' },
        el('div', { class: 'table-head' },
          el('span', { text: `Showing ${rows.length} live-token reference comparables` }),
          el('span', { class: 'mono', text: 'Market-observed Mcap / TVL ratios' })
        ),
        el('div', { class: 'table-wrap' },
          el('table', null,
            el('thead', null,
              el('tr', null,
                el('th', { text: 'Protocol' }),
                el('th', { text: 'Category' }),
                el('th', { class: 'num', text: 'TVL' }),
                el('th', { class: 'num', text: 'Live Mcap' }),
                el('th', { class: 'num', text: 'Mcap/TVL' }),
                el('th', { class: 'num', text: '7d Δ' })
              )
            ),
            el('tbody', null,
              ...rows.map((r) =>
                el('tr', null,
                  el('td', null, el('div', { class: 'proto-name', text: r.name }), el('div', { class: 'proto-meta', text: (r.chains || []).slice(0, 2).join(', ') })),
                  el('td', { text: r.category || 'Other' }),
                  el('td', { class: 'num mono', text: fmtUsd(r.tvl_usd) }),
                  el('td', { class: 'num mono', text: fmtUsd(r.mcap_usd) }),
                  el('td', { class: 'num mono', text: `${r.fdv_tvl_ratio.toFixed(3)}x` }),
                  el('td', { class: `num ${(r.change_7d ?? 0) >= 0 ? 'pos' : 'neg'}`, text: fmtPct(r.change_7d) })
                )
              )
            )
          )
        )
      );
    }

    return el('section', { class: 'table-card' },
      el('div', { class: 'table-head' },
        el('span', { text: `Showing ${rows.length} pre-token protocols (click any row for detail & farm plan)` }),
        el('span', { class: 'mono', text: `Sorted by ${state.sortKey}` })
      ),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null,
            el('tr', null,
              sortHeader('Rank', 'rank', false),
              el('th', { text: 'Protocol' }),
              sortHeader('TVL', 'tvl_usd', true),
              sortHeader('7d Δ', 'change_7d', true),
              sortHeader('Mult', 'sector_multiple', true),
              sortHeader('Implied FDV', 'implied_value_usd', true),
              sortHeader('Age', 'age_days', true)
            )
          ),
          el('tbody', null,
            ...rows.map((r) =>
              el('tr', {
                class: state.selectedSlug === r.slug ? 'selected' : '',
                onclick: () => {
                  state.selectedSlug = r.slug;
                  render();
                },
              },
                el('td', { class: 'mono', text: `#${r.rank}` }),
                el('td', null,
                  el('div', { class: 'proto-name' },
                    r.name,
                    el('span', { class: `badge ${r.in_watchlist ? 'badge-wl' : 'badge-early'}`, text: r.in_watchlist ? 'WL' : 'EARLY' })
                  ),
                  el('div', { class: 'proto-meta', text: `${r.category || 'Other'} · ${(r.chains || [])[0] || 'Multi'} · $${r.capital_tier_usd} tier` })
                ),
                el('td', { class: 'num mono', text: fmtUsd(r.tvl_usd) }),
                el('td', { class: `num ${(r.change_7d ?? 0) >= 0 ? 'pos' : 'neg'}`, text: fmtPct(r.change_7d) }),
                el('td', { class: 'num mono', text: `${r.sector_multiple.toFixed(2)}x` }),
                el('td', { class: 'num mono', text: fmtUsd(r.implied_value_usd) }),
                el('td', { class: 'num mono', text: fmtAge(r.age_days) })
              )
            )
          )
        )
      )
    );
  }

  function render() {
    const rows = getFilteredRows();
    let activeProto = null;
    if (state.tab !== 'live') {
      activeProto = rows.find((r) => r.slug === state.selectedSlug) || rows[0] || DATA.rows[0] || null;
      if (activeProto) state.selectedSlug = activeProto.slug;
    } else {
      activeProto = DATA.rows.find((r) => r.slug === state.selectedSlug) || DATA.rows[0] || null;
    }
    writeHashParams();

    root.innerHTML = '';
    root.appendChild(renderTopBar());
    root.appendChild(renderKpis(rows));
    root.appendChild(renderBenchmarks());
    root.appendChild(renderControls());
    root.appendChild(
      el('main', { class: 'workspace' },
        renderTable(rows),
        renderProtocolDetail(activeProto)
      )
    );
    root.setAttribute('aria-busy', 'false');
  }

  readHashParams();
  render();
})();

