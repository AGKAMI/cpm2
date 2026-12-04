/** VANTA GARAGE — automatic coin-to-Rand pricing.
 *
 * Owner's rule: 1,000 coins = R30 base; every +500 coins above 1,000 adds R5.
 * Cars at or below 1,000 coins all price at R30.
 */
export function coinToRand(coins: number): number {
  if (coins <= 1000) return 30;
  return 30 + Math.floor((coins - 1000) / 500) * 5;
}
