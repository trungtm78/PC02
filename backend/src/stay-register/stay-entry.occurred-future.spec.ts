import {
  assertOccurredNotAfterDetected,
  assertOccurredNotFuture,
} from './stay-entry.rules';
import { STAY_ERROR } from './stay-register.codes';
import { StayRuleError } from './stay-errors';

/** The offence day is not after today, today being the day in Việt Nam (the rule an incident without a receipt date is held to). */
describe('assertOccurredNotFuture', () => {
  // 09:00 on 13 December 2026 in Việt Nam = 02:00 UTC the same day.
  const today = new Date('2026-12-13T02:00:00Z');

  it('accepts today, any earlier day, and an empty cell', () => {
    expect(() =>
      assertOccurredNotFuture(new Date('2026-12-13T00:00:00Z'), today),
    ).not.toThrow();
    expect(() =>
      assertOccurredNotFuture(new Date('2018-03-08T00:00:00Z'), today),
    ).not.toThrow();
    expect(() => assertOccurredNotFuture(null, today)).not.toThrow();
    expect(() => assertOccurredNotFuture(undefined, today)).not.toThrow();
  });

  it('refuses tomorrow with its own code, naming the cell', () => {
    let caught: unknown;
    try {
      assertOccurredNotFuture(new Date('2026-12-14T00:00:00Z'), today);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StayRuleError);
    expect((caught as StayRuleError).code).toBe(STAY_ERROR.OCCURRED_IN_FUTURE);
    expect((caught as StayRuleError).getResponse()).toMatchObject({
      details: [{ field: 'occurredOn' }],
    });
  });

  it('judges the day in Việt Nam, not in UTC: 23:00 UTC on the 13th is already the 14th there', () => {
    expect(() =>
      assertOccurredNotFuture(new Date('2026-12-13T23:00:00Z'), today),
    ).toThrow(StayRuleError);
  });
});

/** The offence day is not after the detection day: calendar days in Việt Nam, either empty means nothing to compare. */
describe('assertOccurredNotAfterDetected', () => {
  it('accepts the same day, an earlier day and an empty cell on either side', () => {
    const day = new Date('2026-06-02T00:00:00Z');
    expect(() => assertOccurredNotAfterDetected(day, day)).not.toThrow();
    expect(() =>
      assertOccurredNotAfterDetected(new Date('2026-06-01T00:00:00Z'), day),
    ).not.toThrow();
    expect(() => assertOccurredNotAfterDetected(null, day)).not.toThrow();
    expect(() => assertOccurredNotAfterDetected(day, undefined)).not.toThrow();
  });

  it('treats 17:00 UTC (midnight in Việt Nam) and 00:00 UTC of the same Vietnamese day as equal', () => {
    expect(() =>
      assertOccurredNotAfterDetected(
        new Date('2026-06-02T00:00:00Z'),
        new Date('2026-06-01T17:00:00Z'),
      ),
    ).not.toThrow();
  });

  it('refuses a later day with its own code, naming the cell', () => {
    let caught: unknown;
    try {
      assertOccurredNotAfterDetected(
        new Date('2026-06-03T00:00:00Z'),
        new Date('2026-06-01T17:00:00Z'),
      );
    } catch (error) {
      caught = error;
    }
    expect((caught as StayRuleError).code).toBe(
      STAY_ERROR.OCCURRED_AFTER_DETECTED,
    );
    expect((caught as StayRuleError).getResponse()).toMatchObject({
      details: [{ field: 'occurredOn' }],
    });
  });
});
