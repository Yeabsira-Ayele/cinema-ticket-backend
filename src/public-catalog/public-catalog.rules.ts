import { Prisma, SeatState } from '@prisma/client';

export function derivePublicSeatState(
  state: SeatState,
  holdExpiresAt: Date | null,
  asOf: Date,
): SeatState {
  if (state === SeatState.booked) return SeatState.booked;
  if (
    state === SeatState.held &&
    (holdExpiresAt === null || holdExpiresAt > asOf)
  ) {
    return SeatState.held;
  }
  return SeatState.available;
}

export function lowestPublicPrice(
  prices: readonly (string | number | { toString(): string })[],
): string | null {
  if (prices.length === 0) return null;

  let lowest = new Prisma.Decimal(prices[0]!.toString());
  for (const price of prices.slice(1)) {
    const candidate = new Prisma.Decimal(price.toString());
    if (candidate.lessThan(lowest)) lowest = candidate;
  }
  return lowest.toFixed(2);
}

