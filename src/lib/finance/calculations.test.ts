import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getTodayManila,
  getTodayManilaString,
  getCardUrgency,
  getUsageLevel,
  calculateCardCycleDates,
  clampDayOfMonth,
  calculateTrueNetWorth,
  calculateMonthlyAmortizationPayment,
  calculateLiabilityAmortization,
  calculateAmortizationSchedule,
  calculateNextAmortizationSplit,
  calculateStraightLineDepreciation,
  calculateCardSpending,
  calculatePropertyFinancials,
  calculatePropertyLoanAmortization,
  groupTransactionsByStatementDate,
  calculateCardDueDetails,
  getDueSoonCardItems,
  calculateNextDueDate,
} from './calculations';

describe('TNV-015: getTodayManila()', () => {
  it('correctly calculates Manila date across midnight boundaries', () => {
    // 2026-10-08 16:30:00 UTC is 2026-10-09 00:30:00 in Manila (+8)
    const refDate = new Date('2026-10-08T16:30:00.000Z');
    const manilaToday = getTodayManila(refDate);

    expect(manilaToday.getUTCFullYear()).toBe(2026);
    expect(manilaToday.getUTCMonth()).toBe(9); // 0-indexed October
    expect(manilaToday.getUTCDate()).toBe(9);

    const str = getTodayManilaString(refDate);
    expect(str).toBe('2026-10-09');
  });

  it('normalizes to 00:00:00 UTC cleanly', () => {
    const refDate = new Date('2026-10-09T03:45:12.345Z');
    const manilaToday = getTodayManila(refDate);
    expect(manilaToday.getUTCHours()).toBe(0);
    expect(manilaToday.getUTCMinutes()).toBe(0);
    expect(manilaToday.getUTCSeconds()).toBe(0);
  });
});

describe('TNV-014: getUsageLevel()', () => {
  it('returns healthy below 50%', () => {
    const res = getUsageLevel(49);
    expect(res.level).toBe('healthy');
    expect(res.label).toBe('Healthy usage');
    expect(res.variant).toBe('success');
  });

  it('returns high at boundary 50%', () => {
    const res = getUsageLevel(50);
    expect(res.level).toBe('high');
    expect(res.label).toBe('High usage');
    expect(res.variant).toBe('warning');
  });

  it('returns high at boundary 79%', () => {
    const res = getUsageLevel(79);
    expect(res.level).toBe('high');
    expect(res.label).toBe('High usage');
    expect(res.variant).toBe('warning');
  });

  it('returns maxed at boundary 80%', () => {
    const res = getUsageLevel(80);
    expect(res.level).toBe('maxed');
    expect(res.label).toBe('Near limit');
    expect(res.variant).toBe('danger');
  });

  it('handles 0% and extreme values', () => {
    expect(getUsageLevel(0).level).toBe('healthy');
    expect(getUsageLevel(120).level).toBe('maxed');
  });
});

describe('TNV-013: getCardUrgency()', () => {
  const asOf = new Date(Date.UTC(2026, 9, 15)); // Oct 15, 2026

  it('returns none when billedAmount is 0 or less', () => {
    const resZero = getCardUrgency(new Date(Date.UTC(2026, 9, 16)), 0, asOf);
    expect(resZero.urgency).toBe('none');
    expect(resZero.label).toBe('Nothing to pay right now');

    const resNegative = getCardUrgency(new Date(Date.UTC(2026, 9, 10)), -50, asOf);
    expect(resNegative.urgency).toBe('none');
  });

  it('returns overdue when due date has passed with unpaid balance', () => {
    const pastDue = new Date(Date.UTC(2026, 9, 13)); // 2 days ago
    const res = getCardUrgency(pastDue, 5000, asOf);
    expect(res.urgency).toBe('overdue');
    expect(res.label).toBe('Overdue by 2 days');
    expect(res.variant).toBe('danger');
  });

  it('returns urgent when 3 days or fewer remaining', () => {
    // Due today
    const dueToday = new Date(Date.UTC(2026, 9, 15));
    expect(getCardUrgency(dueToday, 2500, asOf).urgency).toBe('urgent');
    expect(getCardUrgency(dueToday, 2500, asOf).label).toBe('Due today');

    // Due tomorrow (1 day)
    const dueTomorrow = new Date(Date.UTC(2026, 9, 16));
    expect(getCardUrgency(dueTomorrow, 2500, asOf).urgency).toBe('urgent');
    expect(getCardUrgency(dueTomorrow, 2500, asOf).label).toBe('Due tomorrow');

    // Due in 3 days
    const dueIn3Days = new Date(Date.UTC(2026, 9, 18));
    expect(getCardUrgency(dueIn3Days, 2500, asOf).urgency).toBe('urgent');
    expect(getCardUrgency(dueIn3Days, 2500, asOf).label).toBe('Due in 3 days');
  });

  it('returns soon when 4 to 7 days remaining', () => {
    const dueIn5Days = new Date(Date.UTC(2026, 9, 20));
    const res5 = getCardUrgency(dueIn5Days, 4000, asOf);
    expect(res5.urgency).toBe('soon');
    expect(res5.label).toBe('Due in 5 days');
    expect(res5.variant).toBe('warning');

    const dueIn7Days = new Date(Date.UTC(2026, 9, 22));
    const res7 = getCardUrgency(dueIn7Days, 4000, asOf);
    expect(res7.urgency).toBe('soon');
    expect(res7.label).toBe('Due in 7 days');
  });

  it('returns ok when more than 7 days remaining', () => {
    const dueIn12Days = new Date(Date.UTC(2026, 9, 27));
    const res = getCardUrgency(dueIn12Days, 12000, asOf);
    expect(res.urgency).toBe('ok');
    expect(res.label).toBe('Due in 12 days');
    expect(res.variant).toBe('success');
  });
});

describe('TNV-016: Cycle and due date arithmetic & month-end clamping', () => {
  it('clamps days 29, 30, 31 for shorter months and leap years', () => {
    // February 2026 (non-leap year): max 28 days
    expect(clampDayOfMonth(2026, 1, 31)).toBe(28);
    expect(clampDayOfMonth(2026, 1, 29)).toBe(28);

    // February 2028 (leap year): max 29 days
    expect(clampDayOfMonth(2028, 1, 31)).toBe(29);
    expect(clampDayOfMonth(2028, 1, 29)).toBe(29);

    // April (month 3): max 30 days
    expect(clampDayOfMonth(2026, 3, 31)).toBe(30);
  });

  it('handles due day earlier than statement day (cross-month billing cycle)', () => {
    // Statement on the 25th, payment due on the 10th of next month
    const asOf = new Date(Date.UTC(2026, 9, 10)); // Oct 10
    const dates = calculateCardCycleDates(25, 10, asOf);

    // Current cycle ends Oct 25
    expect(dates.cycleEnd.getUTCDate()).toBe(25);
    expect(dates.cycleEnd.getUTCMonth()).toBe(9);

    // Payment due Nov 10
    expect(dates.dueDate.getUTCDate()).toBe(10);
    expect(dates.dueDate.getUTCMonth()).toBe(10); // November
    expect(dates.daysToPay).toBe(31);
  });

  it('detects when cutoff falls exactly on today', () => {
    const asOf = new Date(Date.UTC(2026, 9, 25)); // Oct 25
    const dates = calculateCardCycleDates(25, 15, asOf);
    expect(dates.isCutoffToday).toBe(true);
  });

  it('correctly advances to next cycle when today is past current cutoff', () => {
    const asOf = new Date(Date.UTC(2026, 9, 26)); // Oct 26 (cutoff was 25th)
    const dates = calculateCardCycleDates(25, 15, asOf);

    // Next cycle ends Nov 25
    expect(dates.cycleEnd.getUTCMonth()).toBe(10); // Nov
    expect(dates.cycleEnd.getUTCDate()).toBe(25);
  });
});

describe('FIN-05: calculateTrueNetWorth()', () => {
  it('correctly aggregates assets, liabilities, and calculates net worth', () => {
    const result = calculateTrueNetWorth({
      savings: [
        { current_balance: 100000, is_active: true },
        { current_balance: 50000, is_active: true },
        { current_balance: 99999, is_active: false },
      ],
      loans: [
        { balance_remaining: 25000, status: 'unpaid' },
        { balance_remaining: 15000, status: 'partial' },
        { balance_remaining: 50000, status: 'paid' },
      ],
      properties: [
        { estimated_value: 2000000, status: 'active' },
        { estimated_value: 500000, status: 'sold' },
      ],
      creditCards: [
        { latest_statement: { billed_amount: 30000, paid_amount: 10000 } },
      ],
      liabilities: [
        { current_principal_balance: 1200000, status: 'active' },
        { current_principal_balance: 300000, status: 'paid_off' },
      ],
    });

    expect(result.liquidSavings).toBe(150000);
    expect(result.receivables).toBe(40000);
    expect(result.fixedAssets).toBe(2000000);
    expect(result.totalAssets).toBe(2190000);
    expect(result.creditCardBalances).toBe(20000);
    expect(result.longTermLiabilities).toBe(1200000);
    expect(result.totalLiabilities).toBe(1220000);
    expect(result.netWorth).toBe(970000);
    expect(result.debtToAssetRatio).toBe(56);
  });

  it('handles empty / zero balances safely without division by zero', () => {
    const result = calculateTrueNetWorth({
      savings: [],
      loans: [],
      properties: [],
    });

    expect(result.totalAssets).toBe(0);
    expect(result.totalLiabilities).toBe(0);
    expect(result.netWorth).toBe(0);
    expect(result.debtToAssetRatio).toBe(0);
  });
});

describe('calculateLiabilityAmortization()', () => {
  it('calculates monthly add-on rate amortization accurately', () => {
    // Principal: 120,000, 12 months, 1% monthly add-on
    // (120,000 / 12) + (120,000 * 0.01) = 10,000 + 1,200 = 11,200.00
    const result = calculateLiabilityAmortization({
      principal: 120000,
      termMonths: 12,
      interestRate: 1.0,
      rateType: 'monthly_addon',
    });
    expect(result).toBe(11200.0);
  });

  it('calculates real-world credit-to-cash auto loan add-on amortization', () => {
    // ₱700,000 principal, 60 months, 0.55% monthly add-on
    // (700,000 / 60) + (700,000 * 0.0055) = 11,666.67 + 3,850 = 15,516.67
    const result = calculateLiabilityAmortization({
      principal: 700000,
      termMonths: 60,
      interestRate: 0.55,
      rateType: 'monthly_addon',
    });
    expect(result).toBe(15516.67);
  });

  it('calculates standard annual rate compound reducing-balance amortization', () => {
    // ₱1,000,000 at 6% annual for 10 years (120 months)
    const result = calculateLiabilityAmortization({
      principal: 1000000,
      termMonths: 120,
      interestRate: 6.0,
      rateType: 'annual',
    });
    expect(result).toBe(11102.05);
  });

  it('handles 0% interest and edge cases gracefully', () => {
    expect(
      calculateLiabilityAmortization({
        principal: 50000,
        termMonths: 10,
        interestRate: 0,
        rateType: 'monthly_addon',
      })
    ).toBe(5000.0);

    expect(
      calculateLiabilityAmortization({
        principal: 0,
        termMonths: 12,
        interestRate: 5,
        rateType: 'annual',
      })
    ).toBe(0);

    expect(
      calculateLiabilityAmortization({
        principal: 100000,
        termMonths: 0,
        interestRate: 5,
        rateType: 'annual',
      })
    ).toBe(0);
  });
});

describe('Task 3.1: Reducing-Balance Amortization Mathematical Engine', () => {
  it('calculates monthly amortization payment for 0% interest', () => {
    const pmt = calculateMonthlyAmortizationPayment(120000, 0, 12);
    expect(pmt).toBe(10000.0);
  });

  it('calculates commercial mortgage payment with compound interest', () => {
    // ₱1,000,000 at 6% per annum for 10 years (120 months)
    const pmt = calculateMonthlyAmortizationPayment(1000000, 6, 120);
    expect(pmt).toBe(11102.05);
  });

  it('generates complete schedule and converges exactly to zero without penny drift', () => {
    const summary = calculateAmortizationSchedule({
      principal: 500000,
      annualInterestRate: 8.5,
      termMonths: 36,
      startDate: '2026-01-01',
      monthlyDueDay: 15,
    });

    expect(summary.schedule.length).toBe(36);
    expect(summary.totalPrincipal).toBe(500000);
    expect(summary.monthlyPayment).toBe(15783.77);

    // Verify first installment
    const firstRow = summary.schedule[0];
    expect(firstRow.installmentNumber).toBe(1);
    expect(firstRow.interestAmount).toBe(3541.67); // 500000 * 0.085 / 12
    expect(firstRow.principalAmount).toBe(12242.1); // 15783.77 - 3541.67
    expect(firstRow.remainingBalance).toBe(487757.9);

    // Verify final installment convergence
    const finalRow = summary.schedule[35];
    expect(finalRow.installmentNumber).toBe(36);
    expect(finalRow.remainingBalance).toBe(0); // Perfect zero convergence

    // Verify cumulative totals
    expect(summary.totalPayment).toBe(
      Number((summary.totalPrincipal + summary.totalInterest).toFixed(2))
    );
  });

  it('calculates next upcoming amortization principal vs interest split', () => {
    const split = calculateNextAmortizationSplit({
      currentBalance: 1000000,
      annualInterestRate: 6,
      monthlyPayment: 11102.05,
    });

    // 1,000,000 * (0.06 / 12) = 5,000 interest
    expect(split.interestPortion).toBe(5000.0);
    // 11,102.05 - 5,000 = 6,102.05 principal
    expect(split.principalPortion).toBe(6102.05);
    // 1,000,000 - 6,102.05 = 993,897.95 remaining
    expect(split.newBalance).toBe(993897.95);
  });

  it('handles edge cases (zero balance, empty parameters) safely', () => {
    const emptySummary = calculateAmortizationSchedule({
      principal: 0,
      annualInterestRate: 5,
      termMonths: 0,
    });
    expect(emptySummary.schedule).toEqual([]);
    expect(emptySummary.totalPayment).toBe(0);

    const zeroSplit = calculateNextAmortizationSplit({
      currentBalance: 0,
      annualInterestRate: 6,
      monthlyPayment: 1000,
    });
    expect(zeroSplit.principalPortion).toBe(0);
    expect(zeroSplit.interestPortion).toBe(0);
    expect(zeroSplit.newBalance).toBe(0);
  });

  it('handles monthly add-on interest rate schedules correctly with perfect zero convergence', () => {
    // 700,000 principal at 0.55% / mo add-on for 60 months
    // Fixed monthly interest = 700,000 * (0.55 / 100) = 3,850.00
    // Monthly principal = 700,000 / 60 = 11,666.67
    // Total monthly payment = 15,516.67
    const summary = calculateAmortizationSchedule({
      principal: 700000,
      annualInterestRate: 0.55,
      rateType: 'monthly_addon',
      interestRate: 0.55,
      termMonths: 60,
      startDate: '2026-10-05',
      monthlyDueDay: 27,
    });

    expect(summary.schedule.length).toBe(60);
    expect(summary.totalPrincipal).toBe(700000);
    expect(summary.totalInterest).toBe(231000); // 3850 * 60 = 231,000
    expect(summary.totalPayment).toBe(931000);

    // Verify first installment due date inherits credit card day 27 in current month
    const firstRow = summary.schedule[0];
    expect(firstRow.installmentNumber).toBe(1);
    expect(firstRow.dueDate).toBe('2026-10-27');
    expect(firstRow.interestAmount).toBe(3850);
    expect(firstRow.principalAmount).toBe(11666.67);
    expect(firstRow.paymentAmount).toBe(15516.67);

    // Verify second installment
    expect(summary.schedule[1].dueDate).toBe('2026-11-27');

    // Verify final installment convergence
    const finalRow = summary.schedule[59];
    expect(finalRow.installmentNumber).toBe(60);
    expect(finalRow.remainingBalance).toBe(0);
  });

  it('inherits credit card due day accurately based on approval date vs due day', () => {
    // Case 1: Approved before card due day (Oct 5 with due day 27) -> First due is Oct 27
    const scheduleBefore = calculateAmortizationSchedule({
      principal: 100000,
      annualInterestRate: 6,
      termMonths: 12,
      startDate: '2026-10-05',
      monthlyDueDay: 27,
    });
    expect(scheduleBefore.schedule[0].dueDate).toBe('2026-10-27');
    expect(scheduleBefore.schedule[1].dueDate).toBe('2026-11-27');

    // Case 2: Approved after card due day (Oct 28 with due day 27) -> First due is Nov 27
    const scheduleAfter = calculateAmortizationSchedule({
      principal: 100000,
      annualInterestRate: 6,
      termMonths: 12,
      startDate: '2026-10-28',
      monthlyDueDay: 27,
    });
    expect(scheduleAfter.schedule[0].dueDate).toBe('2026-11-27');
  });

  it('supports Buy Now Pay Later (BNPL) with custom firstPaymentDate', () => {
    // Approved Oct 5, 2026, but customer opts to start payments in Dec 2026
    const bnplSchedule = calculateAmortizationSchedule({
      principal: 150000,
      annualInterestRate: 0.55,
      rateType: 'monthly_addon',
      interestRate: 0.55,
      termMonths: 12,
      startDate: '2026-10-05',
      firstPaymentDate: '2026-12-27',
      monthlyDueDay: 27,
    });

    expect(bnplSchedule.schedule.length).toBe(12);
    expect(bnplSchedule.schedule[0].dueDate).toBe('2026-12-27');
    expect(bnplSchedule.schedule[1].dueDate).toBe('2027-01-27');
    expect(bnplSchedule.schedule[11].dueDate).toBe('2027-11-27');
    expect(bnplSchedule.schedule[11].remainingBalance).toBe(0);
  });

  it('respects manually overridden monthly amortization in schedule breakdown', () => {
    const overriddenSchedule = calculateAmortizationSchedule({
      principal: 700000,
      annualInterestRate: 6.6,
      termMonths: 60,
      startDate: '2026-10-05',
      monthlyDueDay: 27,
      monthlyPayment: 13729.12,
      isAmortizationOverridden: true,
    });

    expect(overriddenSchedule.monthlyPayment).toBe(13729.12);
    expect(overriddenSchedule.schedule[0].paymentAmount).toBe(13729.12);
    expect(overriddenSchedule.schedule[59].remainingBalance).toBe(0);
  });
});

describe('Task 3.2: Vehicle & Asset Straight-Line Depreciation Engine', () => {
  it('correctly calculates mid-life depreciation with default 10% salvage value', () => {
    // ₱1,200,000 purchased 24 months ago with 5-year (60 mo) useful life
    // Cost: 1,200,000; Salvage: 120,000; Depreciable: 1,080,000
    // Monthly: 18,000; 24 mo accumulated: 432,000; Book value: 768,000
    const purchaseDate = new Date('2024-01-15');
    const asOfDate = new Date('2026-01-15'); // Exactly 24 months later

    const result = calculateStraightLineDepreciation({
      purchasePrice: 1200000,
      purchaseDate,
      usefulLifeYears: 5,
      asOfDate,
    });

    expect(result.costBasis).toBe(1200000);
    expect(result.salvageValue).toBe(120000);
    expect(result.elapsedMonths).toBe(24);
    expect(result.monthlyDepreciation).toBe(18000);
    expect(result.accumulatedDepreciation).toBe(432000);
    expect(result.currentBookValue).toBe(768000);
    expect(result.percentDepreciated).toBe(40);
    expect(result.isFullyDepreciated).toBe(false);
  });

  it('floors book value at salvage value once useful life is exceeded', () => {
    // 72 months on a 60 month life
    const purchaseDate = new Date('2020-01-01');
    const asOfDate = new Date('2026-01-01');

    const result = calculateStraightLineDepreciation({
      purchasePrice: 1000000,
      purchaseDate,
      salvageValue: 100000,
      usefulLifeYears: 5,
      asOfDate,
    });

    expect(result.accumulatedDepreciation).toBe(900000); // capped at cost - salvage
    expect(result.currentBookValue).toBe(100000); // exactly salvage value
    expect(result.isFullyDepreciated).toBe(true);
    expect(result.percentDepreciated).toBe(100);
  });

  it('handles zero or negative purchase price safely', () => {
    const result = calculateStraightLineDepreciation({
      purchasePrice: 0,
      purchaseDate: '2026-01-01',
    });

    expect(result.costBasis).toBe(0);
    expect(result.currentBookValue).toBe(0);
    expect(result.accumulatedDepreciation).toBe(0);
  });
});

describe('calculateCardSpending()', () => {
  const cardA = { id: 'card-a', credit_limit: 50000 };
  const cardB = { id: 'card-b', credit_limit: 100000 };

  it('correctly calculates direct spend and available spending', () => {
    const transactions = [
      { id: '1', credit_card_id: 'card-a', kind: 'expense', amount: 5000, loan_id: null },
      { id: '2', credit_card_id: 'card-a', kind: 'expense', amount: 3000, loan_id: null },
      { id: '3', credit_card_id: 'card-b', kind: 'expense', amount: 15000, loan_id: null },
      { id: '4', credit_card_id: 'card-a', kind: 'income', amount: 2000, loan_id: null },
    ];

    const result = calculateCardSpending(cardA, transactions, []);
    expect(result.directSpend).toBe(8000);
    expect(result.loansSpend).toBe(0);
    expect(result.totalUsed).toBe(8000);
    expect(result.availableToSpend).toBe(42000); // 50000 - 8000
    expect(result.utilizationPercent).toBe(16); // 8000 / 50000 * 100
  });

  it('excludes loan-linked expenses to avoid double counting with loans balance', () => {
    const transactions = [
      // Regular expense on card
      { id: '1', credit_card_id: 'card-a', kind: 'expense', amount: 5000, loan_id: null },
      // Loan expense on card (recorded when swiping for a friend)
      { id: '2', credit_card_id: 'card-a', kind: 'expense', amount: 10000, loan_id: 'loan-1' },
      // Installment expense linked to loan
      { id: '3', credit_card_id: 'card-a', kind: 'expense', amount: 2500, loan_id: 'loan-2' },
    ];

    const loans = [
      { id: 'loan-1', credit_card_id: 'card-a', balance_remaining: 10000, status: 'active' },
      { id: 'loan-2', credit_card_id: 'card-a', balance_remaining: 2500, status: 'active' },
    ];

    const result = calculateCardSpending(cardA, transactions, loans);
    // directSpend must only include regular expenses, NOT loan-linked expenses
    expect(result.directSpend).toBe(5000);
    expect(result.loansSpend).toBe(12500);
    expect(result.totalUsed).toBe(17500); // 5000 + 12500, NOT 5000 + 10000 + 2500 + 12500
    expect(result.availableToSpend).toBe(32500); // 50000 - 17500
  });

  it('ignores paid loans in loansSpend', () => {
    const loans = [
      { id: 'loan-1', credit_card_id: 'card-a', balance_remaining: 0, status: 'paid' },
      { id: 'loan-2', credit_card_id: 'card-a', balance_remaining: 5000, status: 'active' },
      { id: 'loan-3', credit_card_id: 'card-b', balance_remaining: 20000, status: 'active' },
    ];

    const result = calculateCardSpending(cardA, [], loans);
    expect(result.loansSpend).toBe(5000);
    expect(result.totalUsed).toBe(5000);
    expect(result.availableToSpend).toBe(45000);
  });

  it('clamps available spending to 0 when over limit', () => {
    const transactions = [
      { id: '1', credit_card_id: 'card-a', kind: 'expense', amount: 60000, loan_id: null },
    ];

    const result = calculateCardSpending(cardA, transactions, []);
    expect(result.totalUsed).toBe(60000);
    expect(result.availableToSpend).toBe(0);
    expect(result.utilizationPercent).toBe(100);
  });

  it('handles empty data and cards with 0 credit limit safely', () => {
    const cardZero = { id: 'card-zero', credit_limit: 0 };
    const result = calculateCardSpending(cardZero, [], []);
    expect(result.directSpend).toBe(0);
    expect(result.loansSpend).toBe(0);
    expect(result.totalUsed).toBe(0);
    expect(result.availableToSpend).toBe(0);
    expect(result.utilizationPercent).toBe(0);
  });

  it('handles pre-filtered arrays where credit_card_id is omitted', () => {
    const preFilteredTx = [
      { kind: 'expense', amount: 2000, loan_id: null },
      { kind: 'expense', amount: 1500, loan_id: null },
    ];
    const preFilteredLoans = [
      { balance_remaining: 3500, status: 'active' },
    ];

    const result = calculateCardSpending(cardA, preFilteredTx as any, preFilteredLoans as any);
    expect(result.directSpend).toBe(3500);
    expect(result.loansSpend).toBe(3500);
    expect(result.totalUsed).toBe(7000);
    expect(result.availableToSpend).toBe(43000);
  });

  it('deducts card-linked mortgages and debt liabilities from available credit limit', () => {
    // Card with ₱100,000 credit limit
    const card = { id: 'card-c', credit_limit: 100000 };
    const transactions = [
      { id: '1', credit_card_id: 'card-c', kind: 'expense', amount: 10000, loan_id: null },
    ];
    // Active Credit2Cash loan on card with ₱60,000 remaining principal
    const liabilities = [
      { id: 'lib-1', credit_card_id: 'card-c', current_principal_balance: 60000, status: 'active' },
      { id: 'lib-2', credit_card_id: 'card-c', current_principal_balance: 0, status: 'paid_off' },
      { id: 'lib-3', credit_card_id: 'other-card', current_principal_balance: 20000, status: 'active' },
    ];

    const result = calculateCardSpending(card, transactions, [], liabilities);
    expect(result.directSpend).toBe(10000);
    expect(result.loansSpend).toBe(60000); // Only active liability on this card
    expect(result.totalUsed).toBe(70000); // 10000 + 60000
    expect(result.availableToSpend).toBe(30000); // 100000 - 70000
    expect(result.utilizationPercent).toBe(70); // 70% utilization
  });

  it('aggregates both p2p loans and mortgage liabilities linked to the same card', () => {
    const card = { id: 'card-d', credit_limit: 200000 };
    const p2pLoans = [
      { id: 'p2p-1', credit_card_id: 'card-d', balance_remaining: 25000, status: 'active' },
    ];
    const liabilities = [
      { id: 'lib-1', credit_card_id: 'card-d', current_principal_balance: 75000, status: 'active' },
    ];

    const result = calculateCardSpending(card, [], p2pLoans, liabilities);
    expect(result.loansSpend).toBe(100000); // 25000 + 75000
    expect(result.totalUsed).toBe(100000);
    expect(result.availableToSpend).toBe(100000); // 200000 - 100000
    expect(result.utilizationPercent).toBe(50);
  });

  it('deducts credit_card_installment liability from available credit limit', () => {
    const card = { id: 'card-inst', credit_limit: 150000 };
    const transactions = [
      { id: '1', credit_card_id: 'card-inst', kind: 'expense', amount: 15000, loan_id: null },
    ];
    // Active 0% installment for ₱72,000 purchase
    const liabilities = [
      {
        id: 'inst-1',
        credit_card_id: 'card-inst',
        liability_type: 'credit_card_installment',
        current_principal_balance: 72000,
        status: 'active',
      },
    ];

    const result = calculateCardSpending(card, transactions, [], liabilities);
    expect(result.directSpend).toBe(15000);
    expect(result.loansSpend).toBe(72000);
    expect(result.totalUsed).toBe(87000); // 15000 + 72000
    expect(result.availableToSpend).toBe(63000); // 150000 - 87000
    expect(result.utilizationPercent).toBe(58); // 87000 / 150000 = 58%
  });

  it('generates 0% installment promo schedule with zero interest charges across all terms', () => {
    // 60,000 principal at 0% add-on for 12 months with Day 27 card due date
    const summary = calculateAmortizationSchedule({
      principal: 60000,
      annualInterestRate: 0,
      rateType: 'monthly_addon',
      interestRate: 0,
      termMonths: 12,
      startDate: '2026-10-05',
      monthlyDueDay: 27,
    });

    expect(summary.schedule.length).toBe(12);
    expect(summary.totalPrincipal).toBe(60000);
    expect(summary.totalInterest).toBe(0);
    expect(summary.totalPayment).toBe(60000);
    expect(summary.monthlyPayment).toBe(5000);

    // Verify first installment
    const firstRow = summary.schedule[0];
    expect(firstRow.installmentNumber).toBe(1);
    expect(firstRow.dueDate).toBe('2026-10-27');
    expect(firstRow.paymentAmount).toBe(5000);
    expect(firstRow.principalAmount).toBe(5000);
    expect(firstRow.interestAmount).toBe(0);
    expect(firstRow.remainingBalance).toBe(55000);

    // Verify final installment
    const finalRow = summary.schedule[11];
    expect(finalRow.installmentNumber).toBe(12);
    expect(finalRow.dueDate).toBe('2027-09-27');
    expect(finalRow.remainingBalance).toBe(0);
  });

  describe('Installment Schedule Auto-Paid & Manual Status Handling', () => {
    it('automatically marks past due dates as Paid and future dates as Unpaid on backdated schedule', () => {
      // 12-month loan starting 2026-05-10, asOfDate 2026-10-16, dueDay 25
      // Installments:
      // Month 1: 2026-05-25 (Past -> Paid)
      // Month 2: 2026-06-25 (Past -> Paid)
      // Month 3: 2026-07-25 (Past -> Paid)
      // Month 4: 2026-08-25 (Past -> Paid)
      // Month 5: 2026-09-25 (Past -> Paid)
      // Month 6: 2026-10-25 (Future -> Unpaid)
      // Months 7-12: Future -> Unpaid
      const summary = calculateAmortizationSchedule({
        principal: 120000,
        annualInterestRate: 0,
        rateType: 'monthly_addon',
        interestRate: 0,
        termMonths: 12,
        startDate: '2026-05-10',
        monthlyDueDay: 25,
        asOfDate: '2026-10-16',
      });

      expect(summary.schedule.length).toBe(12);
      expect(summary.paidCount).toBe(5);
      expect(summary.unpaidCount).toBe(7);
      expect(summary.paidPrincipal).toBe(50000); // 5 * 10,000
      expect(summary.unpaidPrincipal).toBe(70000); // 7 * 10,000
      expect(summary.remainingUnpaidBalance).toBe(70000);

      // Verify row statuses
      expect(summary.schedule[0].isPaid).toBe(true);
      expect(summary.schedule[4].isPaid).toBe(true);
      expect(summary.schedule[5].isPaid).toBe(false);
      expect(summary.schedule[11].isPaid).toBe(false);
    });

    it('respects manual paid / unpaid toggles override over date-based status', () => {
      // Suppose Month 5 was NOT paid yet, but borrower pre-paid Month 6 in advance
      const summary = calculateAmortizationSchedule({
        principal: 120000,
        annualInterestRate: 0,
        rateType: 'monthly_addon',
        interestRate: 0,
        termMonths: 12,
        startDate: '2026-05-10',
        monthlyDueDay: 25,
        asOfDate: '2026-10-16',
        paidInstallmentNumbers: [1, 2, 3, 4, 6], // 5 excluded (unpaid), 6 included (advance paid)
      });

      expect(summary.paidCount).toBe(5);
      expect(summary.unpaidCount).toBe(7);
      expect(summary.schedule[4].installmentNumber).toBe(5);
      expect(summary.schedule[4].isPaid).toBe(false); // Overridden to unpaid
      expect(summary.schedule[5].installmentNumber).toBe(6);
      expect(summary.schedule[5].isPaid).toBe(true); // Overridden to paid
      expect(summary.remainingUnpaidBalance).toBe(70000);
    });

    it('syncs remaining balance and credit limit utilization when installments are paid off', () => {
      const card: any = {
        id: 'card-1',
        name: 'Platinum Mastercard',
        credit_limit: 100000,
        due_day: 25,
        statement_day: 10,
      };

      // 60,000 purchase over 6 months (10,000 / mo)
      // Initially, months 1 and 2 are paid -> remaining unpaid principal is 40,000
      const liabilitiesInitial: any = [
        {
          id: 'lib-1',
          name: 'MacBook Pro',
          original_principal: 60000,
          current_principal_balance: 40000, // 4 terms unpaid
          term_months: 6,
          monthly_payment: 10000,
          paid_installment_numbers: [1, 2],
          status: 'active',
          credit_card_id: 'card-1',
        },
      ];

      const spendBefore = calculateCardSpending(card, [], [], liabilitiesInitial);
      expect(spendBefore.loansSpend).toBe(40000);
      expect(spendBefore.availableToSpend).toBe(60000); // 100,000 - 40,000

      // Now month 3 is toggled as paid -> remaining principal is 30,000
      const summaryAfter = calculateAmortizationSchedule({
        principal: 60000,
        annualInterestRate: 0,
        rateType: 'monthly_addon',
        interestRate: 0,
        termMonths: 6,
        startDate: '2026-07-01',
        monthlyDueDay: 25,
        paidInstallmentNumbers: [1, 2, 3],
      });

      expect(summaryAfter.paidCount).toBe(3);
      expect(summaryAfter.unpaidCount).toBe(3);
      expect(summaryAfter.remainingUnpaidBalance).toBe(30000);

      const liabilitiesUpdated: any = [
        {
          ...liabilitiesInitial[0],
          current_principal_balance: summaryAfter.remainingUnpaidBalance,
          paid_installment_numbers: [1, 2, 3],
        },
      ];

      const spendAfter = calculateCardSpending(card, [], [], liabilitiesUpdated);
      // Available credit limit increases immediately by the paid installment's principal!
      expect(spendAfter.loansSpend).toBe(30000);
      expect(spendAfter.availableToSpend).toBe(70000); // 10,000 released back to card!
    });
  });
});

describe('calculatePropertyFinancials() with loan records', () => {
  const property = {
    id: 'prop-1',
    name: 'Condo Unit 402',
    monthly_amortization: 15000,
    amortization_due_day: 10,
    annual_insurance_amount: 24000,
    insurance_renewal_date: '2027-05-15',
  };

  const sampleTransactions = [
    { property_id: 'prop-1', kind: 'income' as const, amount: 35000 },
    { property_id: 'prop-1', kind: 'expense' as const, amount: 5000 },
  ];

  it('falls back to property manual fields when no loan records exist', () => {
    const fin = calculatePropertyFinancials(property, sampleTransactions, []);
    expect(fin.monthlyAmortization).toBe(15000);
    expect(fin.computedFromLoans).toBe(false);
    expect(fin.linkedLoanCount).toBe(0);
    expect(fin.monthlyCommitment).toBe(15000 + 24000 / 12);
    expect(fin.amortizationDue).not.toBeNull();
  });

  it('includes asset-linked debt payment transfers in totalExpense and netCashFlow', () => {
    const txsWithDebtPayment = [
      ...sampleTransactions,
      { property_id: 'prop-1', kind: 'transfer' as const, amount: 15000 },
    ];
    const fin = calculatePropertyFinancials(property, txsWithDebtPayment, []);
    expect(fin.totalIncome).toBe(35000);
    expect(fin.totalExpense).toBe(20000);
    expect(fin.expenseCount).toBe(2);
    expect(fin.netCashFlow).toBe(15000);
  });

  it('automatically computes monthly loan amortization from single active liability', () => {
    const liabilities = [
      {
        id: 'lib-1',
        property_id: 'prop-1',
        name: 'BDO Mortgage',
        lender_name: 'BDO Unibank',
        status: 'active',
        monthly_payment: 28500,
        due_day: 15,
      },
    ];

    const fin = calculatePropertyFinancials(property, sampleTransactions, liabilities);
    expect(fin.monthlyAmortization).toBe(28500);
    expect(fin.computedFromLoans).toBe(true);
    expect(fin.linkedLoanCount).toBe(1);
    expect(fin.activeLoansSummary).toHaveLength(1);
    expect(fin.activeLoansSummary![0]).toEqual({
      id: 'lib-1',
      name: 'BDO Mortgage',
      lenderName: 'BDO Unibank',
      monthlyPayment: 28500,
      dueDay: 15,
    });
    expect(fin.monthlyCommitment).toBe(28500 + 24000 / 12);
  });

  it('automatically sums multiple active loan records and resolves due dates', () => {
    const liabilities = [
      {
        id: 'lib-1',
        property_id: 'prop-1',
        name: '1st Mortgage',
        lender_name: 'BDO',
        status: 'active',
        monthly_payment: 25000,
        due_day: 15,
      },
      {
        id: 'lib-2',
        property_id: 'prop-1',
        name: 'Home Improvement Financing',
        lender_name: 'Security Bank',
        status: 'active',
        monthly_payment: 12000,
        due_day: 5,
      },
      // Paid off liability should NOT be counted in active amortization
      {
        id: 'lib-3',
        property_id: 'prop-1',
        name: 'Settled Bridge Loan',
        lender_name: 'Metrobank',
        status: 'paid_off',
        monthly_payment: 8000,
        due_day: 20,
      },
      // Other property liability should NOT be counted
      {
        id: 'lib-4',
        property_id: 'prop-2',
        name: 'Other Car Loan',
        lender_name: 'BPI',
        status: 'active',
        monthly_payment: 18000,
        due_day: 25,
      },
    ];

    const fin = calculatePropertyFinancials(property, sampleTransactions, liabilities);
    expect(fin.monthlyAmortization).toBe(37000); // 25,000 + 12,000 (excluding 8,000 paid_off)
    expect(fin.computedFromLoans).toBe(true);
    expect(fin.linkedLoanCount).toBe(2);
    expect(fin.activeLoansSummary).toHaveLength(2);
  });

  it('factors in installment payables if present', () => {
    const payables = [
      {
        id: 'loan-1',
        reason: 'Solar Panel Advance',
        status: 'unpaid',
        is_installment: true,
        monthly_amount: 6000,
        monthly_due_day: 20,
      },
      {
        id: 'loan-2',
        reason: 'Paid Cash Advance',
        status: 'paid',
        is_installment: true,
        monthly_amount: 4000,
      },
    ];

    const fin = calculatePropertyFinancials(property, sampleTransactions, [], payables);
    expect(fin.monthlyAmortization).toBe(6000);
    expect(fin.computedFromLoans).toBe(true);
    expect(fin.linkedLoanCount).toBe(1);
  });

  it('calculatePropertyLoanAmortization helper returns exact totals and first due day', () => {
    const liabilities = [
      {
        property_id: 'prop-1',
        status: 'active',
        monthly_payment: 32000,
        due_day: 18,
      },
      {
        property_id: 'prop-1',
        status: 'active',
        monthly_payment: 8000,
        due_day: 22,
      },
    ];

    const result = calculatePropertyLoanAmortization(liabilities, 'prop-1');
    expect(result.monthlyAmortization).toBe(40000);
    expect(result.dueDay).toBe(18);
    expect(result.activeLoanCount).toBe(2);
  });
});

describe('groupTransactionsByStatementDate: Statement Month Cycles & Dropdown Grouping', () => {
  const refDate = new Date(2026, 10, 3); // 2026-11-03 (November 3, 2026)

  it('pre-populates current month and 12 past statement months by default', () => {
    const groups = groupTransactionsByStatementDate([], 15, 5, refDate);
    // At least 13 cycles (current month 2026-11 + 12 previous months back to 2025-11)
    expect(groups.length).toBeGreaterThanOrEqual(13);

    // Sorted descending (newest first)
    expect(groups[0].statementKey).toBe('2026-11');
    expect(groups[0].isCurrentMonth).toBe(true);
    expect(groups[0].isCurrentCycle).toBe(true);

    // Check that previous months exist
    const octGroup = groups.find((g) => g.statementKey === '2026-10');
    expect(octGroup).toBeDefined();
    expect(octGroup?.isCurrentMonth).toBe(false);

    const yearAgoGroup = groups.find((g) => g.statementKey === '2025-11');
    expect(yearAgoGroup).toBeDefined();
  });

  it('handles post-cutoff date by generating active unbilled cycle in next month', () => {
    const afterCutoffDate = new Date(2026, 10, 20); // 2026-11-20 (after cutoff on 15th)
    const groups = groupTransactionsByStatementDate([], 15, 5, afterCutoffDate);

    // Newest cycle should be December 2026 (unbilled cycle)
    expect(groups[0].statementKey).toBe('2026-12');
    expect(groups[0].isCurrentCycle).toBe(true);
    expect(groups[0].isCurrentMonth).toBe(false);

    // November is current calendar month
    const novGroup = groups.find((g) => g.statementKey === '2026-11');
    expect(novGroup?.isCurrentMonth).toBe(true);
    expect(novGroup?.isCurrentCycle).toBe(false);
  });

  it('correctly maps transactions before and after cutoff day to distinct statement months', () => {
    const sampleTxs = [
      { id: 'tx-1', amount: 2500, kind: 'expense', occurred_on: '2026-11-02', note: 'Coffee' },
      { id: 'tx-2', amount: 5000, kind: 'expense', occurred_on: '2026-10-20', note: 'Groceries post Oct 15' },
      { id: 'tx-3', amount: 1500, kind: 'expense', occurred_on: '2026-10-10', note: 'Lunch pre Oct 15' },
      { id: 'tx-4', amount: 1000, kind: 'income', occurred_on: '2026-11-01', note: 'Cashback refund' },
    ];

    // Statement day is 15th.
    // - tx-1 (Nov 2) <= 15 -> Nov 2026 statement
    // - tx-2 (Oct 20) > 15 -> Rolls into Nov 2026 statement!
    // - tx-4 (Nov 1) <= 15 -> Nov 2026 statement (income refund)
    // - tx-3 (Oct 10) <= 15 -> Oct 2026 statement
    const groups = groupTransactionsByStatementDate(sampleTxs, 15, 5, refDate);

    const nov = groups.find((g) => g.statementKey === '2026-11')!;
    expect(nov).toBeDefined();
    expect(nov.transactions).toHaveLength(3);
    expect(nov.totalExpenses).toBe(7500); // 2500 + 5000
    expect(nov.totalIncome).toBe(1000); // 1000 cashback
    expect(nov.netSpend).toBe(6500); // 7500 - 1000

    const oct = groups.find((g) => g.statementKey === '2026-10')!;
    expect(oct).toBeDefined();
    expect(oct.transactions).toHaveLength(1);
    expect(oct.transactions[0].id).toBe('tx-3');
    expect(oct.netSpend).toBe(1500);
  });

  it('correctly maps linked card installment liabilities (e.g. iPhone 17 Pro with Nov 1 due date) to the October statement cycle', () => {
    const mockLiability = {
      id: 'lib-iphone',
      name: 'Iphone 17 Pro (Mine)',
      category: 'gadget',
      lender_name: 'BPI Special Installment',
      original_principal: 54000,
      current_principal_balance: 45000,
      monthly_payment: 4500,
      interest_rate: 0,
      term_months: 12,
      first_payment_date: '2026-11-01',
      due_day: 1,
      status: 'active',
      paid_installment_numbers: [],
    };

    // Card statement day = 15, payment due day = 1.
    // Since due day (1) <= statement day (15), the bill generated on Oct 15 is payable on Nov 1.
    // Therefore, the installment due on Nov 1 must belong to the October (2026-10) statement!
    const groups = groupTransactionsByStatementDate([], 15, 1, refDate, [], [mockLiability]);

    const oct = groups.find((g) => g.statementKey === '2026-10');
    expect(oct).toBeDefined();
    expect(oct?.installments).toHaveLength(1);
    expect(oct?.installments[0].name).toBe('Iphone 17 Pro (Mine)');
    expect(oct?.installments[0].amount).toBe(4500);
    expect(oct?.installments[0].dueDate).toBe('2026-11-01');
    expect(oct?.installments[0].installmentNumber).toBe(1);
    expect(oct?.totalInstallments).toBe(4500);

    // November statement cycle (cut off Nov 15, due Dec 1) should have installment #2
    const nov = groups.find((g) => g.statementKey === '2026-11');
    expect(nov).toBeDefined();
    expect(nov?.installments).toHaveLength(1);
    expect(nov?.installments[0].installmentNumber).toBe(2);
    expect(nov?.installments[0].dueDate).toBe('2026-12-01');
    expect(nov?.totalInstallments).toBe(4500);
  });

  it('correctly maps linked swiped loans to their statement cycles', () => {
    const mockLoan = {
      id: 'loan-1',
      amount: 30000,
      balance_remaining: 20000,
      is_installment: true,
      installment_months: 6,
      monthly_amount: 5000,
      monthly_due_day: 1,
      loaned_on: '2026-10-02',
      reason: 'MacBook for brother',
      contact: { name: 'Alex' },
    };

    const groups = groupTransactionsByStatementDate([], 15, 1, refDate, [mockLoan], []);
    const oct = groups.find((g) => g.statementKey === '2026-10');
    expect(oct).toBeDefined();
    expect(oct?.installments.some((i) => i.sourceType === 'loan' && i.sourceId === 'loan-1')).toBe(true);
    const loanInst = oct?.installments.find((i) => i.sourceId === 'loan-1');
    expect(loanInst?.amount).toBe(5000);
    expect(loanInst?.name).toContain('Alex');
  });

  it('deduplicates when loan installment and transaction share the same loan_id: hides duplicate transaction and excludes it from netSpend', () => {
    const mockLoan = {
      id: 'loan-iphone-shared',
      amount: 60000,
      balance_remaining: 50000,
      is_installment: true,
      installment_months: 12,
      monthly_amount: 5000,
      monthly_due_day: 1,
      loaned_on: '2026-10-05',
      reason: 'Iphone 17 Pro',
      contact: { name: 'Self' },
    };

    // Transaction logged with the same loan_id in the October statement cycle (cutoff Oct 15)
    const transactions = [
      {
        id: 'tx-loan-swipe',
        amount: 5000,
        kind: 'expense',
        occurred_on: '2026-10-05',
        note: 'Iphone 17 Pro - (01/12)',
        loan_id: 'loan-iphone-shared',
      },
      {
        id: 'tx-normal-grocery',
        amount: 2500,
        kind: 'expense',
        occurred_on: '2026-10-10',
        note: 'Groceries',
        loan_id: null,
      },
    ];

    const groups = groupTransactionsByStatementDate(transactions, 15, 1, refDate, [mockLoan], []);
    const oct = groups.find((g) => g.statementKey === '2026-10');
    expect(oct).toBeDefined();

    // 1. Installment must be present in group.installments
    expect(oct?.installments).toHaveLength(1);
    expect(oct?.installments[0].sourceId).toBe('loan-iphone-shared');
    expect(oct?.totalInstallments).toBe(5000);

    // 2. The duplicate transaction with loan_id 'loan-iphone-shared' must be HIDDEN from group.transactions!
    expect(oct?.transactions).toHaveLength(1);
    expect(oct?.transactions[0].id).toBe('tx-normal-grocery');

    // 3. Statement netSpend must only be 2500 (Groceries), NOT 7500!
    expect(oct?.netSpend).toBe(2500);

    // Total = netSpend (2500) + totalInstallments (5000) = 7500 (NOT 12500!)
    expect((oct?.netSpend || 0) + (oct?.totalInstallments || 0)).toBe(7500);
  });

  it('deduplicates multiple transactions with the same loan_id when no installment exists', () => {
    const transactions = [
      {
        id: 'tx-dup-1',
        amount: 3000,
        kind: 'expense',
        occurred_on: '2026-10-08',
        note: 'Lent cash to John',
        loan_id: 'loan-p2p-flex',
      },
      {
        id: 'tx-dup-2',
        amount: 3000,
        kind: 'expense',
        occurred_on: '2026-10-09',
        note: 'Lent cash to John (duplicate log)',
        loan_id: 'loan-p2p-flex',
      },
    ];

    const groups = groupTransactionsByStatementDate(transactions, 15, 5, refDate, [], []);
    const oct = groups.find((g) => g.statementKey === '2026-10');
    expect(oct).toBeDefined();

    // Only 1 transaction kept, duplicate hidden
    expect(oct?.transactions).toHaveLength(1);
    expect(oct?.transactions[0].id).toBe('tx-dup-1');
    expect(oct?.netSpend).toBe(3000); // NOT 6000!
  });
});

describe('calculateCardDueDetails & getDueSoonCardItems (Due Date & Deletion Sync)', () => {
  const refDateNov4 = new Date(Date.UTC(2026, 10, 4, 0, 0, 0)); // 2026-11-04 (Nov 4)

  const mayaCard = {
    id: 'card-maya-black',
    name: 'Black VISA',
    bank_name: 'MAYA',
    last_4: '1234',
    statement_day: 15,
    due_day: 4,
  };

  it('correctly reports amountDue: 0 when a mistake transaction was deleted, leaving only an unbilled future transaction', () => {
    // Sept 30 transaction was soft-deleted (deleted_at is set)
    // Only an expense on Oct 20 (cutoff Nov 15, due Dec 4) is active
    const transactions = [
      {
        id: 'tx-mistake',
        credit_card_id: 'card-maya-black',
        amount: 6039,
        kind: 'expense',
        occurred_on: '2026-09-30',
        deleted_at: '2026-11-04T10:00:00Z',
      },
      {
        id: 'tx-unbilled',
        credit_card_id: 'card-maya-black',
        amount: 6039,
        kind: 'expense',
        occurred_on: '2026-10-20',
        deleted_at: null,
      },
    ];

    const details = calculateCardDueDetails(mayaCard, null, transactions, [], [], refDateNov4);

    // Because the Sept 30 transaction is deleted, the cycle closing Oct 15 (due Nov 4) has 0 due!
    // The Oct 20 transaction belongs to the cycle closing Nov 15, due Dec 4.
    expect(details.amountDue).toBe(0);
    expect(details.isDueSoon).toBe(false);
    expect(details.urgency).toBe('none');
    expect(details.totalUnbilled).toBe(6039);
    expect(details.dueDateFormatted).toContain('Dec 4, 2026');

    // getDueSoonCardItems must NOT include this card for Nov 4
    const dueSoonList = getDueSoonCardItems([mayaCard], {}, transactions, [], [], refDateNov4);
    expect(dueSoonList.find((c) => c.cardId === 'card-maya-black')).toBeUndefined();
  });

  it('correctly includes a card with active billed transactions due today', () => {
    const transactions = [
      {
        id: 'tx-valid-billed',
        credit_card_id: 'card-maya-black',
        amount: 5000,
        kind: 'expense',
        occurred_on: '2026-10-05', // Billed on Oct 15, due Nov 4
        deleted_at: null,
      },
    ];

    const details = calculateCardDueDetails(mayaCard, null, transactions, [], [], refDateNov4);

    expect(details.amountDue).toBe(5000);
    expect(details.daysRemaining).toBe(0);
    expect(details.isDueSoon).toBe(true);
    expect(details.urgency).toBe('urgent');

    const dueSoonList = getDueSoonCardItems([mayaCard], {}, transactions, [], [], refDateNov4);
    expect(dueSoonList).toHaveLength(1);
    expect(dueSoonList[0].cardId).toBe('card-maya-black');
    expect(dueSoonList[0].amountDue).toBe(5000);
    expect(dueSoonList[0].daysRemaining).toBe(0);
    expect(dueSoonList[0].dueDate).toBe('2026-11-04');
    expect(dueSoonList[0].cycleEnd).toBe('2026-10-15');
  });

  it('correctly excludes future-dated liability installments from being due prematurely', () => {
    const rcbcCard = {
      id: 'card-rcbc',
      name: 'Platinum MC',
      bank_name: 'RCBC',
      last_4: '5678',
      statement_day: 16,
      due_day: 5,
    };

    const liability = {
      id: 'lib-credit2cash',
      credit_card_id: 'card-rcbc',
      original_principal: 500000,
      term_months: 12,
      interest_rate_type: 'monthly',
      interest_rate: 0.5,
      monthly_payment: 44166.67,
      first_payment_date: '2026-12-05', // Starts in Dec, not Nov!
      due_day: 5,
      deleted_at: null,
    };

    const details = calculateCardDueDetails(rcbcCard, null, [], [], [liability], refDateNov4);

    // On Nov 4, the first installment is not due until Dec 5!
    expect(details.amountDue).toBe(0);
    expect(details.isDueSoon).toBe(false);

    const dueSoonList = getDueSoonCardItems([rcbcCard], {}, [], [], [liability], refDateNov4);
    expect(dueSoonList.find((c) => c.cardId === 'card-rcbc')).toBeUndefined();
  });
});

describe('Dynamic Credit Card Due Dates (N days + weekend banking-day shift)', () => {
  const dynamicCard = {
    id: 'card-bpi-dynamic',
    name: 'Amore Cashback',
    bank_name: 'BPI',
    last_4: '8888',
    statement_day: 15,
    due_day: 5,
    due_date_mode: 'days_after_statement' as const,
    payment_due_days: 20,
    shift_weekend_due_date: true,
  };

  it('keeps the shifted Monday due date active when today is Sunday between raw weekend date and Monday', () => {
    // Nov 15, 2026 + 20 days = Dec 5, 2026 (Saturday) -> shifted to Mon Dec 7, 2026.
    // On Sunday Dec 6, 2026, next due date MUST be Dec 7 (1 day remaining), NOT January!
    const sundayDec6 = new Date(Date.UTC(2026, 11, 6));
    const info = calculateNextDueDate(dynamicCard, sundayDec6);

    expect(info.nextDueDate.toISOString().split('T')[0]).toBe('2026-12-07');
    expect(info.rawDueDate?.toISOString().split('T')[0]).toBe('2026-12-05');
    expect(info.wasShiftedFromWeekend).toBe(true);
    expect(info.daysRemaining).toBe(1);
    expect(info.label).toBe('Due tomorrow');
  });

  it('preserves legacy fixed-day number signature backward compatibility', () => {
    const nov20 = new Date(Date.UTC(2026, 10, 20));
    const info = calculateNextDueDate(5, nov20);
    expect(info.nextDueDate.toISOString().split('T')[0]).toBe('2026-12-05');
    expect(info.wasShiftedFromWeekend).toBe(false);
  });

  it('computes distinct monthly due dates across 28/30/31-day cycles and weekend shifts in statement groups', () => {
    const refDateDec1 = new Date(2026, 11, 1); // Dec 1, 2026
    const groups = groupTransactionsByStatementDate(
      [],
      15,
      5,
      refDateDec1,
      12,
      [],
      [],
      {
        dueDateMode: 'days_after_statement',
        paymentDueDays: 20,
        shiftWeekendDueDate: true,
      }
    );

    const novCycle = groups.find((g) => g.statementKey === '2026-11');
    const decCycle = groups.find((g) => g.statementKey === '2026-12');
    const octCycle = groups.find((g) => g.statementKey === '2026-10');

    // Nov 15 + 20d = Dec 5 (Sat) -> Mon Dec 7
    expect(novCycle?.rawDueDate).toBe('2026-12-05');
    expect(novCycle?.dueDate).toBe('2026-12-07');
    expect(novCycle?.wasShiftedFromWeekend).toBe(true);

    // Dec 15 + 20d = Jan 4 (Mon)
    expect(decCycle?.rawDueDate).toBe('2027-01-04');
    expect(decCycle?.dueDate).toBe('2027-01-04');
    expect(decCycle?.wasShiftedFromWeekend).toBe(false);

    // Oct 15 + 20d = Nov 4 (Wed)
    expect(octCycle?.dueDate).toBe('2026-11-04');
    expect(octCycle?.wasShiftedFromWeekend).toBe(false);
  });

  it('evaluates billed statement due urgency against the shifted Monday banking day in calculateCardDueDetails', () => {
    // Transaction on Nov 10 -> billed on Nov 15 cutoff -> due Dec 5 (Sat) -> shifted to Mon Dec 7
    // On Sunday Dec 6, daysRemaining is 1 (urgent) and amountDue is 3200
    const sundayDec6 = new Date(Date.UTC(2026, 11, 6));
    const transactions = [
      {
        id: 'tx-nov-10',
        credit_card_id: 'card-bpi-dynamic',
        amount: 3200,
        kind: 'expense',
        occurred_on: '2026-11-10',
        deleted_at: null,
      },
    ];

    const details = calculateCardDueDetails(dynamicCard, null, transactions, [], [], sundayDec6);
    expect(details.amountDue).toBe(3200);
    expect(details.dueDate).toBe('2026-12-07');
    expect(details.rawDueDate).toBe('2026-12-05');
    expect(details.wasShiftedFromWeekend).toBe(true);
    expect(details.daysRemaining).toBe(1);
    expect(details.urgency).toBe('urgent');
    expect(details.isDueSoon).toBe(true);
  });
});




