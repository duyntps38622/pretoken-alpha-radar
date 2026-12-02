(() => {
  const R = window.RADAR;
  if (!R) return;

  const state = {
    tab: 'radar',
    q: '',
    lane: 'all',
    cat: 'all',
    verdict: 'all',
    sort: 'rank',
    selectedSlug: R.rows[0]?.slug ?? null,
  };

  const fmtUsd = (n) => {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n)}`;
  };
  const fmtPct = (n) => (n === null || n === undefined ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  document.getElementById('metaLine').textContent =
    `Snapshot ${R.as_of} · Model ${R.model_version} · ${R.validation.live_peers} live peers · Floor ${fmtUsd(R.floor_usd)}`;

  // Integrity strip accounting for all 758 protocols
  const acc = R.accounting;
  const val = R.validation;
  const keptNames = val.terms.filter((t) => t.kept).map((t) => t.name).join(' + ');
  document.getElementById('integrityStrip').innerHTML = [
    `<span class="pill info"><strong>${acc.total_protocols}</strong> Protocols Accounted</span>`,
    `<span class="pill"><strong>${acc.watchlist_count}</strong> Watchlist + <strong>${acc.early_pretoken_count}</strong> Early = <strong>${acc.ranked_total}</strong> Ranked</span>`,
    `<span class="pill"><strong>${acc.live_token_count}</strong> Live Token</span>`,
    `<span class="pill"><strong>${acc.excluded_derivative_count}</strong> Excluded (Bridge/Staked/CEX)</span>`,
    `<span class="pill good">2&times; Held-Out CV: ${val.baseline_rmse_a.toFixed(3)} &rarr; ${val.model_rmse_a.toFixed(3)} RMSE (${esc(keptNames)})</span>`,
  ].join('');

  // KPI cards
  const farmNow = R.rows.filter((r) => r.farm_verdict === 'FARM NOW');
  const topNetHr = Math.max(...R.rows.map((r) => r.net_per_hour_usd));
  const totalImplied = R.rows.reduce((s, r) => s + r.implied_value_usd, 0);
  const rmseGain = ((1 - val.model_rmse_a / val.baseline_rmse_a) * 100).toFixed(1);

  document.getElementById('kpiGrid').innerHTML = [
    { l: 'Ranked Pre-Token Value', v: fmtUsd(totalImplied), n: `${R.board_size} protocols (${R.watchlist_size} watchlist)` },
    { l: 'Top Net $/hr Farm', v: `$${topNetHr.toFixed(0)}/hr`, n: `${farmNow.length} FARM NOW opportunities` },
    { l: '2× Held-Out RMSE Gain', v: `-${rmseGain}%`, n: `Spearman ρ = ${val.oos_spearman.toFixed(3)} (OOS)` },
    { l: 'Global Live Median', v: `${R.global_median_multiple.toFixed(3)}×`, n: `FDV/TVL across ${val.live_peers} peers` },
  ].map((k) => `<div class="kpi"><div class="kpi-label">${k.l}</div><div class="kpi-val">${k.v}</div><div class="kpi-note">${k.n}</div></div>`).join('');

  // Category filter options
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorized'))].sort();
  const catSel = document.getElementById('catSelect');
  cats.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    catSel.appendChild(opt);
  });

  function filteredRows() {
    const q = state.q.trim().toLowerCase();
    const list = R.rows.filter((r) => {
      if (state.lane === 'watchlist' && !r.in_watchlist) return false;
      if (state.lane === 'early' && r.in_watchlist) return false;
      if (state.cat !== 'all' && (r.category || 'Uncategorized') !== state.cat) return false;
      if (state.verdict !== 'all' && r.farm_verdict !== state.verdict) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category || ''} ${r.chains.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const cmp = {
      rank: (a, b) => a.rank - b.rank,
      ev: (a, b) => b.risk_adjusted_value_usd - a.risk_adjusted_value_usd,
      odds: (a, b) => b.token_odds - a.token_odds,
      nethr: (a, b) => b.net_per_hour_usd - a.net_per_hour_usd,
      tvl: (a, b) => b.tvl_usd - a.tvl_usd,
      growth: (a, b) => (b.change_7d ?? -999) - (a.change_7d ?? -999),
    }[state.sort];
    return [...list].sort(cmp || ((a, b) => a.rank - b.rank));
  }

  function renderDetail(row) {
    const pane = document.getElementById('detailPane');
    if (!row) {
      pane.innerHTML = `<div class="empty-detail">No matching protocol selected.</div>`;
      return;
    }
    const vClass = row.farm_verdict === 'FARM NOW' ? 'b-farm' : row.farm_verdict === 'MONITOR' ? 'b-mon' : 'b-low';
    pane.innerHTML = `
      <div class="detail-head">
        <div>
          <h2 class="detail-title">#${row.rank} ${esc(row.name)}</h2>
          <div class="detail-meta">${esc(row.category || 'Uncategorized')} · ${esc(row.chains.slice(0, 3).join(', ') || 'Multi-chain')} · ${row.age_days ?? '?'}d live</div>
        </div>
        <span class="badge ${vClass}">${row.farm_verdict}</span>
      </div>
      <div class="detail-metrics">
        <div class="d-box"><div class="lbl">Implied Value (OOS P10–P90)</div><div class="val">${fmtUsd(row.implied_value_usd)}</div><div class="detail-meta">${fmtUsd(row.value_low_usd)} – ${fmtUsd(row.value_high_usd)}</div></div>
        <div class="d-box"><div class="lbl">Token Odds &amp; Risk-Adj EV</div><div class="val">${Math.round(row.token_odds * 100)}% · ${fmtUsd(row.risk_adjusted_value_usd)}</div><div class="detail-meta">Sector peer prior</div></div>
        <div class="d-box"><div class="lbl">TVL &amp; 7d Growth</div><div class="val">${fmtUsd(row.tvl_usd)} (${fmtPct(row.change_7d)})</div><div class="detail-meta">${row.in_watchlist ? 'Watchlist >= $50M' : 'Early < $50M'}</div></div>
        <div class="d-box"><div class="lbl">Farm Net $/hr Verdict</div><div class="val pos">$${row.net_per_hour_usd.toFixed(1)}/hr</div><div class="detail-meta">Gas $${row.est_cost_usd} · ${row.est_minutes} min · $${row.est_airdrop_usd} EV</div></div>
      </div>
      <div class="section-title">Kept Model Terms</div>
      <div class="detail-meta">Sector Multiple: <strong>${row.sector_multiple.toFixed(3)}&times;</strong> (${row.sector_live_peers} peers) · TVL Scale Adj: <strong>${row.log_tvl_adj.toFixed(3)}&times;</strong></div>
      <div class="section-title">Costed Farm Playbook</div>
      <ol class="steps">${row.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    `;
  }

  function render() {
    const tableWrap = document.getElementById('tableWrap');
    const auditWrap = document.getElementById('auditWrap');
    const controls = document.getElementById('controlsBar');

    if (state.tab === 'audit') {
      controls.classList.add('hidden');
      tableWrap.classList.add('hidden');
      auditWrap.classList.remove('hidden');
      auditWrap.innerHTML = `
        <div class="audit-grid">
          <div>
            <div class="section-title">2&times; Held-Out Cross-Validation Term Selection (${val.live_peers} Live Peers)</div>
            <table>
              <thead><tr><th>Term</th><th class="num">Kept</th><th class="num">Weight</th><th class="num">Split A ΔRMSE</th><th class="num">Split B ΔRMSE</th></tr></thead>
              <tbody>${val.terms.map((t) => `<tr><td>${esc(t.label)}</td><td class="num">${t.kept ? '<span class="pos">YES</span>' : '<span class="neg">PRUNED</span>'}</td><td class="num">${t.weight.toFixed(4)}</td><td class="num">${t.split_a_delta_rmse.toFixed(4)}</td><td class="num">${t.split_b_delta_rmse.toFixed(4)}</td></tr>`).join('')}</tbody>
            </table>
          </div>
          <div>
            <div class="section-title">Sector Benchmarks (Shrunk FDV/TVL &amp; Empirical Token Rate)</div>
            <table>
              <thead><tr><th>Category</th><th class="num">Peers</th><th class="num">Token Rate</th><th class="num">Raw Median</th><th class="num">Shrunk</th></tr></thead>
              <tbody>${R.sector_benchmarks.slice(0, 14).map((b) => `<tr><td>${esc(b.category)}</td><td class="num">${b.live_count}/${b.total_count}</td><td class="num">${Math.round(b.token_rate * 100)}%</td><td class="num">${b.raw_median.toFixed(3)}&times;</td><td class="num">${b.shrunk_multiple.toFixed(3)}&times;</td></tr>`).join('')}</tbody>
            </table>
          </div>
        </div>`;
      return;
    }

    auditWrap.classList.add('hidden');
    tableWrap.classList.remove('hidden');

    if (state.tab === 'live') {
      controls.classList.add('hidden');
      tableWrap.innerHTML = `
        <table>
          <thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">MCap</th><th class="num">FDV/TVL</th><th class="num">7d</th></tr></thead>
          <tbody>${R.live.slice(0, 120).map((l) => `<tr><td><strong>${esc(l.name)}</strong></td><td>${esc(l.category || '—')}</td><td class="num">${fmtUsd(l.tvl_usd)}</td><td class="num">${fmtUsd(l.mcap_usd)}</td><td class="num">${l.fdv_tvl_ratio.toFixed(2)}&times;</td><td class="num ${(l.change_7d ?? 0) >= 0 ? 'pos' : 'neg'}">${fmtPct(l.change_7d)}</td></tr>`).join('')}</tbody>
        </table>`;
      return;
    }

    controls.classList.remove('hidden');
    const rows = filteredRows();
    if (!rows.some((r) => r.slug === state.selectedSlug)) {
      state.selectedSlug = rows[0]?.slug ?? null;
    }
    const sel = rows.find((r) => r.slug === state.selectedSlug) ?? rows[0] ?? null;
    renderDetail(sel);

    tableWrap.innerHTML = `
      <table>
        <thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Implied</th><th class="num">Odds</th><th class="num">Net $/hr</th><th>Verdict</th></tr></thead>
        <tbody>${rows.map((r) => {
          const vc = r.farm_verdict === 'FARM NOW' ? 'b-farm' : r.farm_verdict === 'MONITOR' ? 'b-mon' : 'b-low';
          const lc = r.in_watchlist ? 'b-watch' : 'b-early';
          return `<tr data-slug="${esc(r.slug)}" class="${r.slug === state.selectedSlug ? 'selected' : ''}">
            <td class="num">${r.rank}</td>
            <td><strong>${esc(r.name)}</strong> <span class="badge ${lc}">${r.in_watchlist ? 'WL' : 'EARLY'}</span><br><span class="detail-meta">${esc(r.category || 'Uncategorized')}</span></td>
            <td class="num">${fmtUsd(r.tvl_usd)}</td>
            <td class="num"><strong>${fmtUsd(r.implied_value_usd)}</strong></td>
            <td class="num">${Math.round(r.token_odds * 100)}%</td>
            <td class="num pos">$${r.net_per_hour_usd.toFixed(0)}</td>
            <td><span class="badge ${vc}">${r.farm_verdict}</span></td>
          </tr>`;
        }).join('')}</tbody>
      </table>`;

    tableWrap.querySelectorAll('tr[data-slug]').forEach((tr) => {
      tr.addEventListener('click', () => {
        state.selectedSlug = tr.getAttribute('data-slug');
        render();
      });
    });
  }

  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.tab = btn.dataset.tab;
      render();
    });
  });

  document.getElementById('qInput').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  document.getElementById('laneSelect').addEventListener('change', (e) => { state.lane = e.target.value; render(); });
  document.getElementById('catSelect').addEventListener('change', (e) => { state.cat = e.target.value; render(); });
  document.getElementById('verdictSelect').addEventListener('change', (e) => { state.verdict = e.target.value; render(); });
  document.getElementById('sortSelect').addEventListener('change', (e) => { state.sort = e.target.value; render(); });

  render();
})();
