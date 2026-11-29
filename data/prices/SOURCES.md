# Price data sources

Daily OHLCV, unadjusted, stitched from public CSVs on GitHub (later sources win on overlapping dates):

- SPY: quantstart/qstrader `data/SPY.csv` (2000 to 2016), chrisconlan/algorithmic-trading-with-python `data/SPY.csv` (2010 to 2019), fja05680/brownbear `symbol-cache/SPY.csv` (2019 to Aug 2026)
- QQQ: 11bblandin/quantfiction `data/QQQ.csv` (1999 to 2018), jiewwantan/StarTrader `data/QQQ.csv` (2009 to 2019), fja05680/brownbear `symbol-cache/QQQ.csv` (2019 to Aug 2026)

- Forex & Commodities desk: azataiot/FE-Data `data/ohlcv/` (Yahoo Finance daily, Apr 2013 to Apr 2023): EURUSD=X, GBPUSD=X, JPY=X (saved as USDJPY), AUDUSD=X, GC=F (XAUUSD), SI=F (XAGUSD), BZ=F (BRENT), HG=F (COPPER). Cleaned: duplicate dates dropped, highs/lows widened to contain open and close (Yahoo FX bars sometimes don't), non-positive prices dropped. WTI (CL=F) left out because of the negative price on 20 Apr 2020.

Checked for splice jumps: the only daily moves over 12% are real market days (Oct 2008, Apr 2025, early 2000s Nasdaq).

Run `node scripts/fetch-data.js` to re-download these files from the same GitHub sources (needs internet; no key). For FX data newer than April 2023 you'll need a feed (OANDA or a broker API) once keys are added.
