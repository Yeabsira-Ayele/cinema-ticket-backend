import { describe, expect, it } from 'vitest';
import { copyEventPrices, resolveEffectiveBuffers } from './show-rules.js';

describe('show scheduling rules', () => {
  it('resolves each buffer from show override, then event override, then auditorium default', () => {
    expect(
      resolveEffectiveBuffers(
        { setupMinutes: 7, cleanupMinutes: null },
        { setupBufferMinutes: 12, cleanupBufferMinutes: 18 },
        { defaultSetupMinutes: 20, defaultCleanupMinutes: 25 },
      ),
    ).toEqual({ setupMinutes: 7, cleanupMinutes: 18 });

    expect(
      resolveEffectiveBuffers(
        { setupMinutes: null, cleanupMinutes: undefined },
        { setupBufferMinutes: null, cleanupBufferMinutes: undefined },
        { defaultSetupMinutes: 20, defaultCleanupMinutes: 25 },
      ),
    ).toEqual({ setupMinutes: 20, cleanupMinutes: 25 });
  });

  it('copies event price snapshots without sharing mutable price objects', () => {
    const eventPrices = [
      { seatCategoryId: 'standard', price: '350.00', currency: 'ETB' },
      { seatCategoryId: 'vip', price: '600.00', currency: 'ETB' },
    ];

    const copied = copyEventPrices(eventPrices);

    expect(copied).toEqual(eventPrices);
    expect(copied[0]).not.toBe(eventPrices[0]);
  });
});
