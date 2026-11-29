// Position sizing for a real, small account (R10,000). Every number is in rand.
// A desk gets its share of the account; each live strategy gets a slice of the desk; the risk level's
// leverage scales the slice; then the size is rounded DOWN to what the broker can actually trade
// (minimum size and size step). A slice below the broker minimum cannot be traded at all.

export const accountOf = (config) => config.trading.account || { currency: 'ZAR', startingEquity: config.trading.paper.startingEquity, allocation: {} };

export function deskEquity(config, deskId) {
  const acc = accountOf(config);
  const desk = config.trading.desks.find((d) => d.id === deskId);
  if (desk?.parked) return desk.paperEquityZar ?? 5000; // parked: virtual test balance, not part of the real account
  const n = config.trading.desks.length;
  return acc.startingEquity * (acc.allocation?.[deskId] ?? 1 / n);
}

export const sliceFor = (config, n) => 1 / Math.min(config.trading.paper.maxStrategies, Math.max(n, config.trading.paper.minSlices ?? 4));

/** Rounded position per strategy for a desk at a given equity and leverage. */
export function sizePositions(config, desk, nStrategies, leverage, equity) {
  const slice = sliceFor(config, Math.max(1, nStrategies));
  const target = equity * slice * leverage;
  const step = desk.sizeStepZar || 1, min = desk.minPositionZar || 0;
  const rounded = Math.floor(target / step) * step;
  const position = rounded >= min ? rounded : 0;
  return { target: Math.round(target), position, tradable: position > 0, weight: equity > 0 ? position / equity : 0, slice, min, step };
}

/** One summary per risk level: what each position would be and whether the broker can fill it. */
export function sizingTable(config, desk, nStrategies, equity = deskEquity(config, desk.id)) {
  return config.trading.risk.levels.map((lv) => {
    const s = sizePositions(config, desk, nStrategies, lv.leverage, equity);
    return { level: lv.level, leverage: lv.leverage, targetZar: s.target, positionZar: s.position, tradable: s.tradable, effectiveLeverage: +(s.weight * Math.max(1, nStrategies)).toFixed(2), exposureZar: s.position * nStrategies };
  });
}
