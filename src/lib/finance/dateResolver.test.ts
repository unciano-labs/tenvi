import { describe, it, expect } from 'vitest';
import {
  clampMonthEndDay,
  formatISODate,
  formatISODateUTC,
  shiftToNextBankingDayUTC,
  resolveCycleDueDate,
  resolveRepresentativeDueDay,
  resolveFirstInstallmentDueDate,
  resolveInstallmentItemStatus,
} from './dateResolver';

describe('dateResolver', () => {
  describe('clampMonthEndDay', () => {
    it('clamps to 28 for non-leap year February', () => {
      // February is month 1 (0-indexed)
      expect(clampMonthEndDay(2026, 1, 31)).toBe(28);
      expect(clampMonthEndDay(2027, 1, 30)).toBe(28);
    });

    it('clamps to 29 for leap year February', () => {
      expect(clampMonthEndDay(2028, 1, 31)).toBe(29);
      expect(clampMonthEndDay(2024, 1, 30)).toBe(29);
    });

    it('clamps to 30 for 30-day months', () => {
      // April (3), June (5), September (8), November (10)
      expect(clampMonthEndDay(2026, 3, 31)).toBe(30);
      expect(clampMonthEndDay(2026, 8, 31)).toBe(30);
    });

    it('keeps target day for 31-day months', () => {
      expect(clampMonthEndDay(2026, 0, 31)).toBe(31); // January
      expect(clampMonthEndDay(2026, 2, 31)).toBe(31); // March
      expect(clampMonthEndDay(2026, 9, 25)).toBe(25); // October day 25
    });
  });

  describe('formatISODate', () => {
    it('formats dates to YYYY-MM-DD padded with zeros', () => {
      const d = new Date(2026, 4, 9); // May 9, 2026
      expect(formatISODate(d)).toBe('2026-05-09');
    });
  });

  describe('resolveFirstInstallmentDueDate', () => {
    it('honors explicitFirstPaymentDate clamping its day to target dueDay', () => {
      const firstDue = resolveFirstInstallmentDueDate({
        transactionDate: '2026-10-05',
        dueDay: 27,
        explicitFirstPaymentDate: '2026-12-01',
      });
      expect(firstDue).toBe('2026-12-27');
    });

    it('calculates first due date for standard loan before dueDay', () => {
      // Transaction on Oct 5, dueDay 25 -> first payment on Oct 25
      const firstDue = resolveFirstInstallmentDueDate({
        transactionDate: '2026-10-05',
        dueDay: 25,
      });
      expect(firstDue).toBe('2026-10-25');
    });

    it('calculates first due date for standard loan after dueDay (rolls to next month)', () => {
      // Transaction on Oct 26, dueDay 25 -> first payment on Nov 25
      const firstDue = resolveFirstInstallmentDueDate({
        transactionDate: '2026-10-26',
        dueDay: 25,
      });
      expect(firstDue).toBe('2026-11-25');
    });

    it('calculates first due date for credit card with statement cutoff cycle', () => {
      // Swipe Oct 5, statement cutoff 15, payment due day 5
      // Swipe <= 15: billed in Oct statement (Oct 15). Payment due on Nov 5.
      const firstDue = resolveFirstInstallmentDueDate({
        transactionDate: '2026-10-05',
        statementDay: 15,
        dueDay: 5,
      });
      expect(firstDue).toBe('2026-11-05');
    });

    it('rolls credit card statement to following month when swipe date > statementDay', () => {
      // Swipe Oct 20, statement cutoff 15, payment due day 5
      // Swipe > 15: billed in Nov statement (Nov 15). Payment due on Dec 5.
      const firstDue = resolveFirstInstallmentDueDate({
        transactionDate: '2026-10-20',
        statementDay: 15,
        dueDay: 5,
      });
      expect(firstDue).toBe('2026-12-05');
    });
  });

  describe('resolveInstallmentItemStatus', () => {
    it('returns "paid" when isPaid is true regardless of due date', () => {
      expect(resolveInstallmentItemStatus('2026-01-01', true, '2026-10-16')).toBe('paid');
      expect(resolveInstallmentItemStatus('2027-01-01', true, '2026-10-16')).toBe('paid');
    });

    it('returns "overdue" when unpaid and dueDate is in the past', () => {
      expect(resolveInstallmentItemStatus('2026-05-15', false, '2026-10-16')).toBe('overdue');
    });

    it('returns "upcoming" when unpaid and dueDate is today or in the future', () => {
      expect(resolveInstallmentItemStatus('2026-10-16', false, '2026-10-16')).toBe('upcoming');
      expect(resolveInstallmentItemStatus('2026-11-20', false, '2026-10-16')).toBe('upcoming');
    });
  });

  describe('shiftToNextBankingDayUTC', () => {
    it('moves Saturday (+2 days) to Monday', () => {
      // Dec 5, 2026 is Saturday (day 6)
      const res = shiftToNextBankingDayUTC(2026, 11, 5, true);
      expect(res.rawDayOfWeek).toBe(6);
      expect(res.wasShifted).toBe(true);
      expect(formatISODateUTC(res.rawDateObj)).toBe('2026-12-05');
      expect(formatISODateUTC(res.dateObj)).toBe('2026-12-07'); // Monday
    });

    it('moves Sunday (+1 day) to Monday', () => {
      // Dec 6, 2026 is Sunday (day 0)
      const res = shiftToNextBankingDayUTC(2026, 11, 6, true);
      expect(res.rawDayOfWeek).toBe(0);
      expect(res.wasShifted).toBe(true);
      expect(formatISODateUTC(res.rawDateObj)).toBe('2026-12-06');
      expect(formatISODateUTC(res.dateObj)).toBe('2026-12-07'); // Monday
    });

    it('keeps weekdays unchanged', () => {
      // Dec 4, 2026 is Friday (day 5)
      const res = shiftToNextBankingDayUTC(2026, 11, 4, true);
      expect(res.rawDayOfWeek).toBe(5);
      expect(res.wasShifted).toBe(false);
      expect(formatISODateUTC(res.dateObj)).toBe('2026-12-04');
    });

    it('handles month and year rollovers cleanly when shifting', () => {
      // Dec 30, 2028 is Saturday -> Jan 1, 2029 Monday
      const res = shiftToNextBankingDayUTC(2028, 11, 30, true);
      expect(res.rawDayOfWeek).toBe(6);
      expect(res.wasShifted).toBe(true);
      expect(formatISODateUTC(res.dateObj)).toBe('2029-01-01');
    });

    it('leaves weekend intact when disabled', () => {
      const res = shiftToNextBankingDayUTC(2026, 11, 5, false);
      expect(res.wasShifted).toBe(false);
      expect(formatISODateUTC(res.dateObj)).toBe('2026-12-05');
    });
  });

  describe('resolveCycleDueDate (dynamic N days + banking day shift)', () => {
    const config = {
      statementDay: 15,
      dueDay: 5,
      dueDateMode: 'days_after_statement' as const,
      paymentDueDays: 20,
      shiftWeekendDueDate: true,
    };

    it('adds N days after statement cutoff and shifts Saturday due date to Monday', () => {
      // Nov 15, 2026 + 20 days = Dec 5, 2026 (Saturday) -> shifted to Mon Dec 7, 2026
      const novCycle = resolveCycleDueDate(2026, 10, config);
      expect(novCycle.rawDueDate).toBe('2026-12-05');
      expect(novCycle.dueDate).toBe('2026-12-07');
      expect(novCycle.wasShiftedFromWeekend).toBe(true);
    });

    it('handles 31-day December cycle cleanly without shifting Monday', () => {
      // Dec 15, 2026 + 20 days = Jan 4, 2027 (Monday)
      const decCycle = resolveCycleDueDate(2026, 11, config);
      expect(decCycle.rawDueDate).toBe('2027-01-04');
      expect(decCycle.dueDate).toBe('2027-01-04');
      expect(decCycle.wasShiftedFromWeekend).toBe(false);
    });

    it('adapts dynamically to 28-day February (shifts Sunday Mar 7 to Monday Mar 8)', () => {
      // Feb 15, 2027 (non-leap) + 20 days = Mar 7, 2027 (Sunday) -> Mon Mar 8, 2027
      const febCycle = resolveCycleDueDate(2027, 1, config);
      expect(febCycle.rawDueDate).toBe('2027-03-07');
      expect(febCycle.dueDate).toBe('2027-03-08');
      expect(febCycle.wasShiftedFromWeekend).toBe(true);
    });

    it('adapts dynamically to 29-day leap-year February', () => {
      // Feb 15, 2024 (leap) + 20 days = Mar 6, 2024 (Wednesday)
      const leapFebCycle = resolveCycleDueDate(2024, 1, config);
      expect(leapFebCycle.rawDueDate).toBe('2024-03-06');
      expect(leapFebCycle.dueDate).toBe('2024-03-06');
      expect(leapFebCycle.wasShiftedFromWeekend).toBe(false);
    });

    it('supports weekend shifting in fixed_day mode too', () => {
      // Nov 15, 2026 with fixed dueDay 5 -> Dec 5, 2026 (Sat) -> Mon Dec 7, 2026
      const fixedShifted = resolveCycleDueDate(2026, 10, {
        statementDay: 15,
        dueDay: 5,
        dueDateMode: 'fixed_day',
        shiftWeekendDueDate: true,
      });
      expect(fixedShifted.rawDueDate).toBe('2026-12-05');
      expect(fixedShifted.dueDate).toBe('2026-12-07');
      expect(fixedShifted.wasShiftedFromWeekend).toBe(true);
    });
  });

  describe('resolveRepresentativeDueDay', () => {
    it('computes a valid 1-31 representative day for fallback sorting', () => {
      expect(resolveRepresentativeDueDay(15, 20)).toBe(5);
      expect(resolveRepresentativeDueDay(1, 20)).toBe(21);
      expect(resolveRepresentativeDueDay(31, 25)).toBe(26);
    });
  });
});
