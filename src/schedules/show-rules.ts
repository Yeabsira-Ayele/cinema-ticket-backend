export interface EffectiveBuffers {
  setupMinutes: number;
  cleanupMinutes: number;
}

export function resolveEffectiveBuffers(
  show: { setupMinutes?: number | null; cleanupMinutes?: number | null },
  event: { setupBufferMinutes?: number | null; cleanupBufferMinutes?: number | null },
  auditorium: { defaultSetupMinutes: number; defaultCleanupMinutes: number },
): EffectiveBuffers {
  return {
    setupMinutes:
      show.setupMinutes ??
      event.setupBufferMinutes ??
      auditorium.defaultSetupMinutes,
    cleanupMinutes:
      show.cleanupMinutes ??
      event.cleanupBufferMinutes ??
      auditorium.defaultCleanupMinutes,
  };
}

export interface PriceSnapshot {
  seatCategoryId: string;
  price: string;
  currency: string;
}

export function copyEventPrices(
  prices: readonly PriceSnapshot[],
): PriceSnapshot[] {
  return prices.map(({ seatCategoryId, price, currency }) => ({
    seatCategoryId,
    price,
    currency,
  }));
}
