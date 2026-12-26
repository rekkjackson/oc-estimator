// Lead capture cannot depend on the pricing database. The fallback is metadata only.
export async function capturePriceContext(kind, withdrawal, readCurrent, baseline) {
  if (withdrawal || kind === 'commercial') return { prices: baseline, priceUnavailable: false };
  try {
    const prices = await readCurrent();
    if (!prices || typeof prices.built !== 'string' || !Array.isArray(prices.offerings)) throw Error('invalid price list');
    return { prices, priceUnavailable: false };
  } catch {
    return { prices: baseline, priceUnavailable: true };
  }
}
