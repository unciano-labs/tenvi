import { describe, it, expect } from 'vitest';
import {
  getMonthCalendarGrid,
  shiftYearMonth,
  expandDateRange,
  aggregatePropertyMonthLedger,
  buildBatchPropertyTransactions,
  filterLedgerItemsByMonth,
  areDatesContiguous,
  parseSingleAmountDates,
  buildCalendarSpanLayout,
  buildLiabilityInstallmentNoteTag,
  buildPaidInstallmentTxPayloads,
  deriveMissingPaidInstallmentTransactions,
  diffSyncedLiabilityInstallmentTransactions,
  type CalendarLedgerItem,
} from './propertyCalendar';
import type { Liability, PropertyCalendarEvent, Transaction } from '@/types';

describe('propertyCalendar pure helpers', () => {
  describe('getMonthCalendarGrid (Sunday-Saturday)', () => {
    it('starts on Sunday (dayOfWeek 0) and aligns December 2026 correctly', () => {
      // Dec 1, 2026 is Tuesday (dayOfWeek = 2) -> leading Sun Nov 29, Mon Nov 30
      const cells = getMonthCalendarGrid('2026-12', '2026-12-01');
      expect(cells[0].date).toBe('2026-11-29');
      expect(cells[0].dayOfWeek).toBe(0);
      expect(cells[0].isCurrentMonth).toBe(false);

      expect(cells[2].date).toBe('2026-12-01');
      expect(cells[2].isCurrentMonth).toBe(true);
      expect(cells[2].isToday).toBe(true);

      // Total cells must be a multiple of 7
      expect(cells.length % 7).toBe(0);
      expect(cells[cells.length - 1].dayOfWeek).toBe(6);
    });

    it('handles leap-year February 2024 (29 days)', () => {
      const cells = getMonthCalendarGrid('2024-02');
      const currentMonthDays = cells.filter((c) => c.isCurrentMonth);
      expect(currentMonthDays).toHaveLength(29);
      expect(currentMonthDays[28].date).toBe('2024-02-29');
    });
  });

  describe('shiftYearMonth & expandDateRange', () => {
    it('shifts across year boundaries cleanly', () => {
      expect(shiftYearMonth('2026-01', -1)).toBe('2025-12');
      expect(shiftYearMonth('2026-12', 1)).toBe('2027-01');
    });

    it('expands an inclusive date range in sorted order (even if reversed)', () => {
      const dates = expandDateRange('2026-12-05', '2026-12-01');
      expect(dates).toEqual([
        '2026-12-01',
        '2026-12-02',
        '2026-12-03',
        '2026-12-04',
        '2026-12-05',
      ]);
    });
  });

  describe('aggregatePropertyMonthLedger & filterLedgerItemsByMonth', () => {
    const sampleItems: CalendarLedgerItem[] = [
      {
        id: '1',
        kind: 'income',
        title: 'Boundary Mon',
        amount: 1200,
        occurredOn: '2026-12-01',
        paymentMethod: 'cash',
      },
      {
        id: '2',
        kind: 'income',
        title: 'Boundary Tue',
        amount: 1200,
        occurredOn: '2026-12-02',
        paymentMethod: 'gcash',
      },
      {
        id: '3',
        kind: 'expense',
        title: 'PMS Oil Change',
        amount: 2500.5,
        occurredOn: '2026-12-02',
        paymentMethod: 'cash',
      },
      {
        id: '4',
        kind: 'advance',
        title: 'Tires Advance',
        amount: 4000,
        occurredOn: '2026-11-28',
        paymentMethod: 'credit_card',
        isAdvance: true,
      },
    ];

    const sampleEvents: PropertyCalendarEvent[] = [
      {
        id: 'ev-1',
        website_id: 'w1',
        user_id: 'u1',
        property_id: 'p1',
        event_date: '2026-12-03',
        event_type: 'coding',
        note: 'Thursday Number Coding',
        created_at: '',
        updated_at: '',
        deleted_at: null,
      },
      {
        id: 'ev-2',
        website_id: 'w1',
        user_id: 'u1',
        property_id: 'p1',
        event_date: '2026-12-10',
        event_type: 'coding',
        note: 'Thursday Number Coding',
        created_at: '',
        updated_at: '',
        deleted_at: null,
      },
      {
        id: 'ev-3',
        website_id: 'w1',
        user_id: 'u1',
        property_id: 'p1',
        event_date: '2026-12-02',
        event_type: 'maintenance',
        note: 'PMS',
        created_at: '',
        updated_at: '',
        deleted_at: null,
      },
    ];

    it('calculates exact monthly totals and groups items & events by date', () => {
      const summary = aggregatePropertyMonthLedger(sampleItems, sampleEvents, '2026-12');
      expect(summary.totalIncome).toBe(2400);
      expect(summary.incomeCount).toBe(2);
      expect(summary.totalSpent).toBe(2500.5);
      expect(summary.expenseCount).toBe(1);
      expect(summary.netCashFlow).toBe(-100.5);
      expect(summary.codingDaysCount).toBe(2);
      expect(summary.maintenanceDaysCount).toBe(1);

      expect(summary.byDate['2026-12-02'].incomeTotal).toBe(1200);
      expect(summary.byDate['2026-12-02'].expenseTotal).toBe(2500.5);
      expect(summary.byDate['2026-12-02'].events).toHaveLength(1);
    });

    it('includes asset-connected debt payment transfers in totalSpent and day expenseTotal', () => {
      const itemsWithTransfer: CalendarLedgerItem[] = [
        ...sampleItems,
        {
          id: '5',
          kind: 'transfer',
          title: 'Payment for Car Loan (Principal)',
          amount: 32950,
          occurredOn: '2026-12-03',
          paymentMethod: 'bank_transfer',
        },
      ];
      const summary = aggregatePropertyMonthLedger(itemsWithTransfer, sampleEvents, '2026-12');
      expect(summary.totalSpent).toBe(35450.5);
      expect(summary.expenseCount).toBe(2);
      expect(summary.netCashFlow).toBe(-33050.5);
      expect(summary.byDate['2026-12-03'].expenseTotal).toBe(32950);
    });

    it('filters list items accurately by month or all', () => {
      expect(filterLedgerItemsByMonth(sampleItems, '2026-12')).toHaveLength(3);
      expect(filterLedgerItemsByMonth(sampleItems, '2026-11')).toHaveLength(1);
      expect(filterLedgerItemsByMonth(sampleItems, 'all')).toHaveLength(4);
    });
  });

  describe('buildBatchPropertyTransactions', () => {
    const base = {
      kind: 'income' as const,
      dates: ['2026-12-01', '2026-12-02', '2026-12-03'],
      paymentMethod: 'cash',
      propertyId: 'prop-1',
      sharedNote: 'Daily Boundary',
    };

    it('creates identical daily entries in same_per_day mode', () => {
      const rows = buildBatchPropertyTransactions({
        ...base,
        mode: 'same_per_day',
        singleAmount: 1200,
      });
      expect(rows).toHaveLength(3);
      expect(rows.map((r) => r.amount)).toEqual([1200, 1200, 1200]);
      expect(rows.map((r) => r.occurredOn)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    });

    it('splits a single amount evenly across a date range without penny drift in split_range mode', () => {
      const rows = buildBatchPropertyTransactions({
        ...base,
        mode: 'split_range',
        singleAmount: 1000,
      });
      expect(rows).toHaveLength(3);
      expect(rows[0].amount + rows[1].amount + rows[2].amount).toBe(1000);
      expect(rows.map((r) => r.amount)).toEqual([333.34, 333.33, 333.33]);
    });

    it('creates one consolidated transaction tagging the range in single_lump_sum mode', () => {
      const rows = buildBatchPropertyTransactions({
        ...base,
        mode: 'single_lump_sum',
        singleAmount: 6000,
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].amount).toBe(6000);
      expect(rows[0].occurredOn).toBe('2026-12-01');
      expect(rows[0].note).toContain('2026-12-01 to 2026-12-03');
    });

    it('creates distinct daily entries in each_day mode', () => {
      const rows = buildBatchPropertyTransactions({
        ...base,
        mode: 'each_day',
        perDayEntries: [
          { date: '2026-12-01', amount: 1100, note: 'Day 1' },
          { date: '2026-12-02', amount: 1350 },
          { date: '2026-12-03', amount: 0 }, // skipped
        ],
      });
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ occurredOn: '2026-12-01', amount: 1100, note: 'Day 1' });
      expect(rows[1]).toMatchObject({ occurredOn: '2026-12-02', amount: 1350, note: 'Daily Boundary' });
    });

    it('tags non-contiguous dates explicitly in single_lump_sum mode without false gap bridging', () => {
      const rows = buildBatchPropertyTransactions({
        ...base,
        dates: ['2026-12-01', '2026-12-04'],
        mode: 'single_lump_sum',
        singleAmount: 2500,
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].occurredOn).toBe('2026-12-01');
      expect(rows[0].note).toBe('Daily Boundary (2026-12-01, 2026-12-04)');
    });
  });

  describe('connected single-amount calendar span layout', () => {
    it('detects contiguous vs non-contiguous date arrays', () => {
      expect(areDatesContiguous(['2026-12-01', '2026-12-02', '2026-12-03'])).toBe(true);
      expect(areDatesContiguous(['2026-12-01', '2026-12-03'])).toBe(false);
    });

    it('parses contiguous and non-contiguous multi-date titles cleanly', () => {
      const contiguous = parseSingleAmountDates('Weekly Boundary (2026-12-04 to 2026-12-08)', '2026-12-04');
      expect(contiguous?.isContiguous).toBe(true);
      expect(contiguous?.cleanTitle).toBe('Weekly Boundary');
      expect(contiguous?.linkedDates).toEqual([
        '2026-12-04',
        '2026-12-05',
        '2026-12-06',
        '2026-12-07',
        '2026-12-08',
      ]);

      const noPrefixRange = parseSingleAmountDates('Date range: 2026-12-01 to 2026-12-02', '2026-12-01');
      expect(noPrefixRange?.isContiguous).toBe(true);
      expect(noPrefixRange?.cleanTitle).toBe('Range Entry');

      const nonContig = parseSingleAmountDates('Weekend Surge (2026-12-05, 2026-12-07)', '2026-12-05');
      expect(nonContig?.isContiguous).toBe(false);
      expect(nonContig?.cleanTitle).toBe('Weekend Surge');
      expect(nonContig?.linkedDates).toEqual(['2026-12-05', '2026-12-07']);

      expect(parseSingleAmountDates('Regular single expense')).toBeNull();
    });

    it('wraps contiguous spans across Saturday->Sunday weeks and stacks overlapping lanes', () => {
      const cells = getMonthCalendarGrid('2026-12');
      // Dec 4, 2026 is Friday (weekIdx 0, col 5); Dec 5 is Sat (col 6)
      // Dec 6 is Sunday (weekIdx 1, col 0); Dec 8 is Tue (col 2)
      const items: CalendarLedgerItem[] = [
        {
          id: 'span-1',
          kind: 'income',
          title: '5-Day Contract (2026-12-04 to 2026-12-08)',
          amount: 7500,
          occurredOn: '2026-12-04',
          paymentMethod: 'bank_transfer',
        },
        {
          id: 'span-2',
          kind: 'expense',
          title: 'Garage Rent (2026-12-07 to 2026-12-09)',
          amount: 1200,
          occurredOn: '2026-12-07',
          paymentMethod: 'cash',
        },
        {
          id: 'linked-only',
          kind: 'income',
          title: 'Two-Day Event (2026-12-12, 2026-12-15)',
          amount: 3000,
          occurredOn: '2026-12-12',
          paymentMethod: 'gcash',
        },
      ];

      const layout = buildCalendarSpanLayout(items, cells);

      // Week 0 (Nov 29..Dec 5): only span-1 cols 5..6
      expect(layout.weekSegments[0]).toHaveLength(1);
      expect(layout.weekSegments[0][0]).toMatchObject({
        startCol: 5,
        endCol: 6,
        lane: 0,
        continuesLeft: false,
        continuesRight: true,
      });

      // Week 1 (Dec 6..Dec 12): span-1 wraps to cols 0..2 on lane 0, span-2 stacks cols 1..3 on lane 1
      expect(layout.weekLaneCounts[1]).toBe(2);
      const w1Span1 = layout.weekSegments[1].find((s) => s.item.id === 'span-1');
      const w1Span2 = layout.weekSegments[1].find((s) => s.item.id === 'span-2');
      expect(w1Span1).toMatchObject({
        startCol: 0,
        endCol: 2,
        lane: 0,
        continuesLeft: true,
        continuesRight: false,
      });
      expect(w1Span2).toMatchObject({
        startCol: 1,
        endCol: 3,
        lane: 1,
        continuesLeft: false,
        continuesRight: false,
      });

      // Non-contiguous item appears on Dec 12 and Dec 15 only
      expect(layout.nonContiguousByDate['2026-12-12']).toHaveLength(1);
      expect(layout.nonContiguousByDate['2026-12-15']).toHaveLength(1);
      expect(layout.nonContiguousByDate['2026-12-13']).toBeUndefined();
      expect(layout.connectedItemIdsByDate['2026-12-08']?.has('span-1')).toBe(true);
    });
  });

  describe('amortization schedule sync across all liability types', () => {
    const baseLiability: Liability = {
      id: 'lib-mortgage-1',
      website_id: 'w1',
      user_id: 'u1',
      name: 'BDO Housing Mortgage',
      lender_name: 'BDO',
      liability_type: 'mortgage',
      original_principal: 1200000,
      current_principal_balance: 1180000,
      interest_rate_type: 'annual',
      interest_rate: 6,
      annual_interest_rate: 6,
      term_months: 12,
      monthly_payment: 103279.72,
      due_day: 15,
      start_date: '2026-09-01',
      property_id: 'prop-condo',
      status: 'active',
      paid_installment_numbers: [1, 2],
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };

    const cardInstallmentLiability: Liability = {
      ...baseLiability,
      id: 'lib-card-1',
      name: 'Solar Inverter Installment',
      liability_type: 'credit_card_installment',
      original_principal: 60000,
      current_principal_balance: 55000,
      interest_rate_type: 'monthly_addon',
      interest_rate: 0,
      annual_interest_rate: 0,
      term_months: 12,
      monthly_payment: 5000,
      paid_installment_numbers: [1],
    };

    it('builds principal & interest payloads for any asset-linked liability type', () => {
      const mortgagePayloads = buildPaidInstallmentTxPayloads(baseLiability);
      expect(mortgagePayloads).toHaveLength(4); // 2 installments x (principal + interest)
      expect(mortgagePayloads[0]).toMatchObject({
        installmentNumber: 1,
        property_id: 'prop-condo',
        kind: 'transfer',
        credit_card_id: null,
      });
      expect(mortgagePayloads[1]).toMatchObject({
        installmentNumber: 1,
        property_id: 'prop-condo',
        kind: 'expense',
        credit_card_id: null,
      });

      const zeroPercentCardPayloads = buildPaidInstallmentTxPayloads(cardInstallmentLiability);
      expect(zeroPercentCardPayloads).toHaveLength(1);
      expect(zeroPercentCardPayloads[0]).toMatchObject({
        installmentNumber: 1,
        amount: 5000,
        kind: 'transfer',
        note: 'Solar Inverter Installment — Installment #1',
      });
    });

    it('derives missing paid installments without duplicating persisted bili_transactions rows', () => {
      const persistedTag = buildLiabilityInstallmentNoteTag('BDO Housing Mortgage', 1);
      const existingTxs: Transaction[] = [
        {
          id: 'tx-persisted-1',
          website_id: 'w1',
          user_id: 'u1',
          kind: 'transfer',
          amount: 97279.72,
          payment_method: 'cash',
          property_id: 'prop-condo',
          occurred_on: '2026-10-15',
          note: `${persistedTag} (Principal)`,
          created_at: '2026-10-15T00:00:00Z',
        },
      ];

      const unlinkedLiability: Liability = {
        ...baseLiability,
        id: 'lib-unlinked',
        property_id: null,
      };

      const derived = deriveMissingPaidInstallmentTransactions(
        [baseLiability, cardInstallmentLiability, unlinkedLiability],
        existingTxs
      );

      // Installment #1 of BDO Housing Mortgage is skipped (already persisted),
      // Installment #2 of BDO Housing Mortgage (principal + interest) + Installment #1 of Solar Inverter are derived
      expect(derived.some((t) => (t.note || '').startsWith(persistedTag))).toBe(false);
      expect(
        derived.some((t) =>
          (t.note || '').startsWith('BDO Housing Mortgage — Installment #2')
        )
      ).toBe(true);
      expect(
        derived.some((t) => t.note === 'Solar Inverter Installment — Installment #1')
      ).toBe(true);
      expect(derived.some((t) => t.id.includes('lib-unlinked'))).toBe(false);
    });

    it('reconciles synced installment transactions when liability payment, date, or name is edited', () => {
      const updatedPayloads = buildPaidInstallmentTxPayloads({
        ...cardInstallmentLiability,
        name: 'Solar Inverter Loan',
        monthly_payment: 6000,
        original_principal: 72000,
        due_day: 20,
      });

      const existingTxs = [
        {
          id: 'tx-old-1',
          amount: 5000,
          occurred_on: '2026-10-15',
          kind: 'transfer',
          payment_method: 'cash',
          note: 'Solar Inverter Installment — Installment #1',
        },
        {
          id: 'tx-obsolete-2',
          amount: 5000,
          occurred_on: '2026-11-15',
          kind: 'transfer',
          payment_method: 'cash',
          note: 'Solar Inverter Installment — Installment #2',
        },
      ];

      const diff = diffSyncedLiabilityInstallmentTransactions({
        liabilityName: 'Solar Inverter Loan',
        previousLiabilityName: 'Solar Inverter Installment',
        expectedPayloads: updatedPayloads,
        existingTransactions: existingTxs,
      });

      expect(diff.toInsert).toHaveLength(0);
      expect(diff.toUpdate).toHaveLength(1);
      expect(diff.toUpdate[0]).toMatchObject({
        id: 'tx-old-1',
        payload: {
          amount: 6000,
          occurred_on: '2026-09-20',
          note: 'Solar Inverter Loan — Installment #1',
        },
      });
      expect(diff.toSoftDeleteIds).toEqual(['tx-obsolete-2']);
    });
  });
});
