import { describe, it, expect } from 'vitest';
import {
  analyzeRagIntent,
  aggregateRetrievedTransactions,
  type RetrievedTransaction,
} from './ragRetriever';
import { hasFinancialOrTenviRelevance } from './guardrails';
import { UserFinancialContext } from './financialContext';

describe('analyzeRagIntent', () => {
  const baseContext: UserFinancialContext = {
    creditCards: [
      {
        id: 'card-1',
        name: 'Security Bank (Wave Mastercard)',
        bank_name: '(Bank of Commerce)',
        statement_day: 15,
        payment_due_day: 5,
      } as any,
      {
        id: 'card-2',
        name: 'BDO (ShopMore Credit Card)',
        bank_name: 'BDO (Unibank)',
        statement_day: 20,
        payment_due_day: 10,
      } as any,
    ],
    properties: [],
    categories: [],
    todayISO: '2026-12-06',
    currentYear: 2026,
  } as any;

  it('handles bank names and card names with parentheses without regex syntax errors', () => {
    expect(() => {
      const intent = analyzeRagIntent('How much did I spend on my Wave card?', baseContext);
      expect(intent.creditCardId).toBe('card-1');
    }).not.toThrow();

    expect(() => {
      const intent = analyzeRagIntent('How much did I spend on BDO?', baseContext);
      expect(intent.creditCardId).toBe('card-2');
    }).not.toThrow();
  });

  it('supports combined total spending and income queries for this month, specific months, dates, and ranges', () => {
    expect(hasFinancialOrTenviRelevance('general total spending / income this month')).toBe(true);
    expect(hasFinancialOrTenviRelevance('analyze nov cashflow')).toBe(true);

    const thisMonthCombined = analyzeRagIntent(
      'general total spending / income this month',
      baseContext
    );
    expect(thisMonthCombined.needsRetrieval).toBe(true);
    expect(thisMonthCombined.kind).toBe('all');
    expect(thisMonthCombined.startDate).toBe('2026-12-01');
    expect(thisMonthCombined.endDate).toBe('2026-12-06');

    const todayExpenses = analyzeRagIntent('total spending today', baseContext);
    expect(todayExpenses.needsRetrieval).toBe(true);
    expect(todayExpenses.kind).toBe('expense');
    expect(todayExpenses.startDate).toBe('2026-12-06');
    expect(todayExpenses.endDate).toBe('2026-12-06');

    const specificDayIncome = analyzeRagIntent('total income on Dec 5', baseContext);
    expect(specificDayIncome.needsRetrieval).toBe(true);
    expect(specificDayIncome.kind).toBe('income');
    expect(specificDayIncome.startDate).toBe('2026-12-05');
    expect(specificDayIncome.endDate).toBe('2026-12-05');

    const novIncome = analyzeRagIntent('how much was my income in nov?', baseContext);
    expect(novIncome.needsRetrieval).toBe(true);
    expect(novIncome.kind).toBe('income');
    expect(novIncome.startDate).toBe('2026-11-01');
    expect(novIncome.endDate).toBe('2026-11-30');

    const dateRange = analyzeRagIntent(
      'analyze spending and income from Dec 1 to Dec 5',
      baseContext
    );
    expect(dateRange.needsRetrieval).toBe(true);
    expect(dateRange.kind).toBe('all');
    expect(dateRange.startDate).toBe('2026-12-01');
    expect(dateRange.endDate).toBe('2026-12-05');

    const tagalogYesterday = analyzeRagIntent('may binili ba ko yesterday?', baseContext);
    expect(tagalogYesterday.needsRetrieval).toBe(true);
    expect(tagalogYesterday.startDate).toBe('2026-12-05');
    expect(tagalogYesterday.endDate).toBe('2026-12-05');
  });
});

describe('aggregateRetrievedTransactions', () => {
  it('separates expenses and income accurately while excluding inter-vault transfers', () => {
    const sample: RetrievedTransaction[] = [
      {
        id: '1',
        kind: 'expense',
        amount: 500,
        occurredOn: '2026-12-05',
        paymentMethod: 'cash',
        note: 'Lunch',
        categoryName: 'Dining Out',
      },
      {
        id: '2',
        kind: 'income',
        amount: 2000,
        occurredOn: '2026-12-06',
        paymentMethod: 'cash',
        note: 'Limo Green Daily Boundary',
        propertyName: 'Limo Green',
      },
      {
        id: '3',
        kind: 'income',
        amount: 25000,
        occurredOn: '2026-12-01',
        paymentMethod: 'bank_transfer',
        note: 'Salary',
        categoryName: 'Salary & Wages',
      },
      {
        id: '4',
        kind: 'transfer',
        amount: 10000,
        occurredOn: '2026-12-02',
        paymentMethod: 'bank_transfer',
        note: 'Move to SeaBank',
      },
    ];

    const agg = aggregateRetrievedTransactions(sample);
    expect(agg.totalExpenses).toBe(500);
    expect(agg.totalIncome).toBe(27000);
    expect(agg.totalAssetIncome).toBe(2000);
    expect(agg.netCashflow).toBe(26500);
    expect(agg.expenseCount).toBe(1);
    expect(agg.incomeCount).toBe(2);
    expect(agg.transferCount).toBe(1);
    expect(agg.count).toBe(3);
    expect(agg.highestExpense?.amount).toBe(500);
    expect(agg.highestIncome?.amount).toBe(25000);
  });
});
