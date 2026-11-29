// Go-live gates: what paper trading must prove before the first real rand goes in.
// Everything here is checked against the real R10k account settings.

export function goLiveChecklist(config, s, desks, { brokerConnected = false } = {}) {
  const g = config.trading.goLive || {};
  return config.trading.desks.map((d) => {
    if (d.parked) return { desk: d.id, short: d.short, parked: true, ready: false, passed: 0, total: 0, items: [{ label: 'Parked by Shaun: paper testing only, low priority', ok: false, detail: 'no money allocated' }] };
    const r = desks?.[d.id];
    const live = s.desksLive?.[d.id];
    const lv = s.risk.levels[d.id];
    const sz = r?.sizing?.find((x) => x.level === lv);
    const nLive = r?.leaderboard?.filter((c) => c.promotable).length || 0;
    const days = live?.history?.length || 0;
    const trades = live?.trades || 0;
    if (d.kind === 'scalp') {
      const maxLv = g.maxLevelByDesk?.[d.id] ?? g.maxLevel ?? 3;
      const fits = sz ? sz.per.some((x) => x.tradable) : false;
      const items = [
        { label: 'At least one 5m strategy survives costs, the gates and the hold-out', ok: nLive > 0, detail: `${nLive} on the live board` },
        { label: `Trades fit 0.01-lot sizing on R10k at level ${lv} (${sz?.riskPct ?? '?'}% risk)`, ok: nLive > 0 && fits, detail: sz ? sz.per.filter((x) => !x.none).map((x) => `${x.symbol}: ${x.tradable ? `${x.lots} lots, R${x.riskZar} at risk` : 'too small'}`).join('; ') || 'no live strategy' : 'no sizing yet' },
        { label: `${g.minPaperDays ?? 60}+ paper trading days`, ok: days >= (g.minPaperDays ?? 60), detail: `${days} so far` },
        { label: `${g.minPaperTrades ?? 20}+ paper trades`, ok: trades >= (g.minPaperTrades ?? 20), detail: `${trades} so far` },
        { label: `Kill switch (-${d.limits.maxDrawdownKillPct}%) never hit on paper`, ok: !(live?.drawdownPct >= d.limits.maxDrawdownKillPct), detail: `max drawdown now ${(live?.drawdownPct || 0).toFixed(2)}%` },
        { label: `Risk level ${maxLv} or lower for the first live month`, ok: lv <= maxLv, detail: `level ${lv}` },
        { label: 'Broker account opened and API key added (needs Shaun)', ok: brokerConnected, detail: brokerConnected ? 'connected' : 'not connected' },
      ];
      return { desk: d.id, short: d.short, ready: items.every((i) => i.ok), passed: items.filter((i) => i.ok).length, total: items.length, items };
    }
    const items = [
      { label: 'At least one strategy survives costs and the hold-out', ok: nLive > 0, detail: `${nLive} live` },
      { label: `Positions are above the broker minimum at level ${lv}`, ok: !!sz?.tradable && nLive > 0, detail: sz ? `R${sz.positionZar} vs minimum R${d.minPositionZar}` : 'no sizing yet' },
      { label: `${g.minPaperDays ?? 60}+ paper trading days`, ok: days >= (g.minPaperDays ?? 60), detail: `${days} so far` },
      { label: `${g.minPaperTrades ?? 20}+ paper trades`, ok: trades >= (g.minPaperTrades ?? 20), detail: `${trades} so far` },
      { label: 'Kill switch never hit on paper', ok: !(live?.drawdownPct > config.trading.paper.maxDrawdownKillPct), detail: `max drawdown now ${(live?.drawdownPct || 0).toFixed(2)}%` },
      { label: `Risk level ${g.maxLevel ?? 3} or lower for the first live month`, ok: lv <= (g.maxLevel ?? 3), detail: `level ${lv}` },
      { label: 'Broker account chosen and connected (needs Shaun)', ok: false, detail: 'not connected' },
    ];
    return { desk: d.id, short: d.short, ready: items.every((i) => i.ok), passed: items.filter((i) => i.ok).length, total: items.length, items };
  });
}
