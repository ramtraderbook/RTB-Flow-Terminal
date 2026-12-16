/**
 * The coins the service records (its folders are named by them, in lower case): BTC with its books and trade side, the others their trade
 * side only (flow, liquidations, open interest, large trades). The same list as hlm-history's `alt_coins` (config/hlm-history.production.json),
 * the twenty most traded after BTC when it was set (2026-11-02), then the two stock-index markets of `SINGLE_MARKETS` (2026-12-16).
 */
export const RECORDED_COINS: readonly string[] = ['BTC', 'ETH', 'SOL', 'ZEC', 'HYPE', 'PEPE', 'XRP', 'NEAR', 'TRUMP', 'XPL', 'LIT', 'UNI', 'DOGE', 'BNB', 'PUMP', 'AAVE', 'ENA', 'LINK', 'WLD', 'TRX', 'SUI', 'SP500', 'XYZ100'];
