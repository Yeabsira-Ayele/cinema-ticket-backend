import { SeatState } from '@prisma/client';
import {
  derivePublicSeatState,
  lowestPublicPrice,
} from './public-catalog.rules.js';

describe('public catalog rules', () => {
  it('treats expired holds as available and protected holds as held', () => {
    const asOf = new Date('2026-12-03T00:00:00.000Z');

    expect(
      derivePublicSeatState(
        SeatState.held,
        new Date('2026-12-02T23:59:59.000Z'),
        asOf,
      ),
    ).toBe(SeatState.available);
    expect(derivePublicSeatState(SeatState.held, null, asOf)).toBe(
      SeatState.held,
    );
    expect(
      derivePublicSeatState(
        SeatState.held,
        new Date('2026-12-03T00:00:01.000Z'),
        asOf,
      ),
    ).toBe(SeatState.held);
    expect(derivePublicSeatState(SeatState.booked, null, asOf)).toBe(
      SeatState.booked,
    );
  });

  it('returns the lowest default price as a two-decimal string', () => {
    expect(lowestPublicPrice(['500', '350.00', '600.5'])).toBe('350.00');
    expect(lowestPublicPrice([])).toBeNull();
  });
});
