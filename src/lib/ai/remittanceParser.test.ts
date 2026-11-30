import { describe, it, expect } from 'vitest';
import {
  normalizeReferenceNumber,
  evaluateRemittanceFlags,
  buildRemittanceTransactionNote,
  type ParsedRemittanceReceipt,
} from './remittanceParser';

describe('remittanceParser helpers', () => {
  const baseReceipt: ParsedRemittanceReceipt = {
    isPaymentScreenshot: true,
    provider: 'gcash',
    amount: 1200,
    referenceNumber: '0021 345 678901',
    receiptDateTimeISO: '2026-12-01T14:30:00+08:00',
    transferStatus: 'completed',
    senderName: 'JUAN D.',
    recipientHint: 'JE***O',
    confidence: 0.96,
    visualWarnings: [],
  };

  it('normalizes GCash and GrabPay reference numbers consistently', () => {
    expect(normalizeReferenceNumber('0021 345 678901')).toBe('0021345678901');
    expect(normalizeReferenceNumber('GP-98AB-1234-55')).toBe('GP98AB123455');
    expect(normalizeReferenceNumber('12')).toBeNull();
  });

  it('flags stale screenshots by age OR boundary mismatch while allowing upload', () => {
    const nowMs = Date.parse('2026-12-04T15:00:00+08:00');
    const res = evaluateRemittanceFlags({
      parsed: baseReceipt,
      coveredDates: ['2026-12-04'],
      staleThresholdHours: 48,
      nowMs,
    });

    expect(res.isStale).toBe(true);
    expect(res.flagReasons).toContain('stale_screenshot');
  });

  it('flags multiple submissions on the same covered date and missing ref numbers', () => {
    const nowMs = Date.parse('2026-12-01T18:00:00+08:00');
    const res = evaluateRemittanceFlags({
      parsed: { ...baseReceipt, referenceNumber: null, amount: 600 },
      coveredDates: ['2026-12-01'],
      staleThresholdHours: 48,
      existingDatesCovered: ['2026-12-01'],
      expectedDailyAmount: 1200,
      nowMs,
    });

    expect(res.isStale).toBe(false);
    expect(res.flagReasons).toContain('multiple_submissions_same_date');
    expect(res.flagReasons).toContain('missing_reference_number');
    expect(res.flagReasons).toContain('amount_below_expected');
  });

  it('builds single-date and connected multi-date calendar notes cleanly', () => {
    const singleNote = buildRemittanceTransactionNote({
      provider: 'grabpay',
      referenceNumber: 'GP-9911-223344',
      coveredDates: ['2026-12-01'],
    });
    expect(singleNote).toBe('GrabPay Boundary • Ref ••223344');

    const multiNote = buildRemittanceTransactionNote({
      provider: 'gcash',
      referenceNumber: '0021 345 678901',
      coveredDates: ['2026-12-01', '2026-12-02'],
      driverNote: '2 days boundary',
    });
    expect(multiNote).toBe('GCash Boundary • Ref ••678901 — 2 days boundary (2026-12-01 to 2026-12-02)');
  });
});
