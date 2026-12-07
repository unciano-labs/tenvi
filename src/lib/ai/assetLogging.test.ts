import { describe, it, expect } from 'vitest';
import { hasFinancialOrTenviRelevance } from './guardrails';
import { analyzeRagIntent } from './ragRetriever';
import { parseFinancialInput, mergePendingFinancialState } from './financialParser';
import { resolveGeminiLogIntent, type UserFinancialContext } from './financialContext';

const baseDate = new Date(2026, 11, 6); // 2026-12-06

const mockCtx: UserFinancialContext = {
  todayISO: '2026-12-06',
  currentYear: 2026,
  categories: [
    { id: 'cat-food', name: 'Dining Out', kind: 'expense' },
    { id: 'cat-other-income', name: 'Other Income', kind: 'income' },
  ],
  creditCards: [],
  savingsAccounts: [],
  properties: [
    {
      id: 'prop-limo',
      name: 'Limo Green',
      property_type: 'vehicle',
      identifier: 'NBC 4521',
      expected_income_daily: 1500,
      expected_income_monthly: 45000,
      status: 'active',
    },
    {
      id: 'prop-unit2',
      name: 'Unit 2',
      property_type: 'vehicle',
      identifier: 'XYZ 202',
      expected_income_daily: 1200,
      expected_income_monthly: 36000,
      status: 'active',
    },
  ],
  cardsContext: [],
  savingsContext: [],
  totalSpentThisMonth: 0,
  totalIncomeThisMonth: 0,
  totalLiquidSavings: 0,
  emergencyRunwayMonths: '0.0',
  totalReceivables: 0,
  totalPayables: 0,
  optimalCardResult: { bestCard: null, rankedCards: [], cautionCards: [] },
  bestCardInfo: 'None',
  activeLoansList: [],
  activeSplitsList: [],
};

describe('Tenvi AI asset & boundary logging', () => {
  it('passes guardrails for asset boundary utterances with shorthand amounts or no digits', () => {
    expect(hasFinancialOrTenviRelevance('log 2k boundary for limo green today')).toBe(true);
    expect(hasFinancialOrTenviRelevance('log 2k boundary for limo green')).toBe(true);
    expect(hasFinancialOrTenviRelevance('log boundary for limo green')).toBe(true);
  });

  it('does not hijack asset logging commands as RAG history queries, while still retrieving on asset queries', () => {
    const logIntent = analyzeRagIntent('log 2k boundary for limo green today', mockCtx);
    expect(logIntent.needsRetrieval).toBe(false);

    const logMissingDate = analyzeRagIntent('log 2k boundary for limo green', mockCtx);
    expect(logMissingDate.needsRetrieval).toBe(false);

    const queryIntent = analyzeRagIntent('how much did limo green earn this month?', mockCtx);
    expect(queryIntent.needsRetrieval).toBe(true);
    expect(queryIntent.propertyId).toBe('prop-limo');
  });

  it('parses single-day asset boundary income when date is specified', () => {
    const parsed = parseFinancialInput(
      'log 2k boundary for limo green today',
      mockCtx.categories,
      mockCtx.creditCards,
      mockCtx.savingsAccounts,
      baseDate,
      mockCtx.properties
    );

    expect(parsed.kind).toBe('income');
    expect(parsed.amount).toBe(2000);
    expect(parsed.propertyId).toBe('prop-limo');
    expect(parsed.propertyName).toBe('Limo Green');
    expect(parsed.occurredOn).toBe('2026-12-06');
    expect(parsed.hasExplicitDate).toBe(true);
    expect(parsed.paymentMethod).toBe('cash');
    expect(parsed.missingFields).toEqual([]);
    expect(parsed.note).toBe('Limo Green Daily Boundary');
  });

  it('asks for occurredOn when asset boundary date is not specified, then completes on follow-up', () => {
    const firstTurn = parseFinancialInput(
      'log 2k boundary for limo green',
      mockCtx.categories,
      mockCtx.creditCards,
      mockCtx.savingsAccounts,
      baseDate,
      mockCtx.properties
    );

    expect(firstTurn.propertyId).toBe('prop-limo');
    expect(firstTurn.amount).toBe(2000);
    expect(firstTurn.hasExplicitDate).toBe(false);
    expect(firstTurn.occurredOn).toBeUndefined();
    expect(firstTurn.missingFields).toContain('occurredOn');

    const secondTurn = mergePendingFinancialState(
      firstTurn,
      'yesterday',
      mockCtx.categories,
      mockCtx.creditCards,
      mockCtx.savingsAccounts,
      baseDate,
      mockCtx.properties
    );

    expect(secondTurn.propertyId).toBe('prop-limo');
    expect(secondTurn.amount).toBe(2000);
    expect(secondTurn.hasExplicitDate).toBe(true);
    expect(secondTurn.occurredOn).toBe('2026-12-05');
    expect(secondTurn.missingFields).toEqual([]);
  });

  it('asks for propertyId when boundary is logged without naming an asset, then completes on follow-up', () => {
    const firstTurn = parseFinancialInput(
      'log 2k boundary today',
      mockCtx.categories,
      mockCtx.creditCards,
      mockCtx.savingsAccounts,
      baseDate,
      mockCtx.properties
    );

    expect(firstTurn.isAssetIntent).toBe(true);
    expect(firstTurn.amount).toBe(2000);
    expect(firstTurn.hasExplicitDate).toBe(true);
    expect(firstTurn.missingFields).toContain('propertyId');

    const secondTurn = mergePendingFinancialState(
      firstTurn,
      'Limo Green',
      mockCtx.categories,
      mockCtx.creditCards,
      mockCtx.savingsAccounts,
      baseDate,
      mockCtx.properties
    );

    expect(secondTurn.propertyId).toBe('prop-limo');
    expect(secondTurn.propertyName).toBe('Limo Green');
    expect(secondTurn.missingFields).toEqual([]);
  });

  it('does not mistake numbers inside a property name like Unit 2 as the transaction amount', () => {
    const parsed = parseFinancialInput(
      'log boundary for Unit 2 today',
      mockCtx.categories,
      mockCtx.creditCards,
      mockCtx.savingsAccounts,
      baseDate,
      mockCtx.properties
    );

    expect(parsed.propertyId).toBe('prop-unit2');
    expect(parsed.amount).toBe(1200);
    expect(parsed.missingFields).toEqual([]);
  });

  it('resolveGeminiLogIntent enforces property wiring, UUID validation, and missing-date prompting', () => {
    // Case A: Gemini omitted propertyId & invented a non-existent categoryId, but message says "limo green today"
    const resolvedWithDate = resolveGeminiLogIntent({
      parsedResult: {
        intent: 'log_transaction',
        reply: 'Logged boundary!',
        transaction: {
          kind: 'income',
          amount: 2000,
          paymentMethod: 'cash',
          propertyId: null,
          propertyName: null,
          categoryId: 'fake-nonexistent-id',
          occurredOn: '2026-12-06',
          note: 'Boundary',
        },
        missingFields: [],
      },
      message: 'log 2k boundary for limo green today',
      ctx: mockCtx,
      pendingState: null,
      baseDate,
    });

    expect(resolvedWithDate.action).toBe('commit_single');
    if (resolvedWithDate.action === 'commit_single') {
      expect(resolvedWithDate.item.propertyId).toBe('prop-limo');
      expect(resolvedWithDate.item.propertyName).toBe('Limo Green');
      expect(resolvedWithDate.item.categoryId).toBe('cat-other-income');
      expect(resolvedWithDate.item.amount).toBe(2000);
      expect(resolvedWithDate.item.occurredOn).toBe('2026-12-06');
    }

    // Case B: User did NOT provide date, even if Gemini silently filled occurredOn = today
    const missingDateOutcome = resolveGeminiLogIntent({
      parsedResult: {
        intent: 'log_transaction',
        reply: 'Logged for today!',
        transaction: {
          kind: 'income',
          amount: 2000,
          paymentMethod: 'cash',
          propertyId: 'prop-limo',
          propertyName: 'Limo Green',
          occurredOn: '2026-12-06',
          note: 'Limo Green Daily Boundary',
        },
        missingFields: [],
      },
      message: 'log 2k boundary for limo green',
      ctx: mockCtx,
      pendingState: null,
      baseDate,
    });

    expect(missingDateOutcome.action).toBe('clarify');
    if (missingDateOutcome.action === 'clarify') {
      expect(missingDateOutcome.pendingState.missingFields).toContain('occurredOn');
      expect(missingDateOutcome.pendingState.propertyId).toBe('prop-limo');
      expect(missingDateOutcome.quickReplies).toContain('Today');

      // Follow-up: user answers "yesterday"
      const followUpOutcome = resolveGeminiLogIntent({
        parsedResult: {
          intent: 'log_transaction',
          reply: 'Recorded yesterday!',
          transaction: {
            kind: 'income',
            amount: 2000,
            paymentMethod: 'cash',
            propertyId: 'prop-limo',
            propertyName: 'Limo Green',
            occurredOn: '2026-12-05',
            note: 'Limo Green Daily Boundary',
          },
          missingFields: [],
        },
        message: 'yesterday',
        ctx: mockCtx,
        pendingState: missingDateOutcome.pendingState,
        baseDate,
      });

      expect(followUpOutcome.action).toBe('commit_single');
      if (followUpOutcome.action === 'commit_single') {
        expect(followUpOutcome.item.propertyId).toBe('prop-limo');
        expect(followUpOutcome.item.occurredOn).toBe('2026-12-05');
      }

      // Follow-up alternative: user answers a date range "from Dec 1 to Dec 3"
      const rangeFollowUpOutcome = resolveGeminiLogIntent({
        parsedResult: {
          intent: 'log_transaction',
          reply: 'Recorded!',
          transaction: {
            kind: 'income',
            amount: 2000,
            paymentMethod: 'cash',
            propertyId: 'prop-limo',
            propertyName: 'Limo Green',
            occurredOn: '2026-12-03',
            note: 'Limo Green Daily Boundary',
          },
          missingFields: [],
        },
        message: 'from Dec 1 to Dec 3',
        ctx: mockCtx,
        pendingState: missingDateOutcome.pendingState,
        baseDate,
      });

      expect(rangeFollowUpOutcome.action).toBe('commit_multiple');
      if (rangeFollowUpOutcome.action === 'commit_multiple') {
        expect(rangeFollowUpOutcome.items).toHaveLength(3);
        expect(rangeFollowUpOutcome.items.map((i) => i.occurredOn)).toEqual([
          '2026-12-01',
          '2026-12-02',
          '2026-12-03',
        ]);
        expect(rangeFollowUpOutcome.items.every((i) => i.propertyId === 'prop-limo')).toBe(true);
      }
    }
  });
});
