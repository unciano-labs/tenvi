import { describe, it, expect } from 'vitest';
import {
  calculateMonthlyAmortizationPayment,
  calculateMonthlyAmortization,
  calculateLiabilityAmortization,
  calculateImpliedInterestRate,
  calculateInstallmentSummary,
  calculateAmortizationSchedule,
  generateInstallmentSchedule,
  calculateNextAmortizationSplit,
  recomputeLiabilityValues,
} from './amortizationEngine';

describe('amortizationEngine', () => {
  describe('calculateMonthlyAmortizationPayment', () => {
    it('calculates accurate PMT payment for standard loans', () => {
      // 1,000,000 at 6% p.a. for 120 months (10 years)
      const pmt = calculateMonthlyAmortizationPayment(1000000, 6, 120);
      expect(pmt).toBe(11102.05);
    });

    it('handles 0% annual interest rate by dividing principal by term', () => {
      const pmt = calculateMonthlyAmortizationPayment(120000, 0, 12);
      expect(pmt).toBe(10000.0);
    });

    it('returns 0 if principal or term is 0', () => {
      expect(calculateMonthlyAmortizationPayment(0, 5, 12)).toBe(0);
      expect(calculateMonthlyAmortizationPayment(100000, 5, 0)).toBe(0);
    });
  });

  describe('calculateMonthlyAmortization', () => {
    it('calculates monthly add-on rate payment accurately', () => {
      // 60,000 at 1% add-on per month for 12 months
      // (60,000 / 12) + (60,000 * 0.01) = 5,000 + 600 = 5,600
      const payment = calculateMonthlyAmortization({
        principal: 60000,
        interestRate: 1,
        termMonths: 12,
        rateType: 'monthly_addon',
      });
      expect(payment).toBe(5600.0);
    });

    it('handles 0% monthly add-on promo rate', () => {
      const payment = calculateMonthlyAmortization({
        principal: 60000,
        interestRate: 0,
        termMonths: 12,
        rateType: 'monthly_addon',
      });
      expect(payment).toBe(5000.0);
    });

    it('preserves user manual override when isAmortizationOverridden is true', () => {
      const payment = calculateMonthlyAmortization({
        principal: 60000,
        interestRate: 1,
        termMonths: 12,
        rateType: 'monthly_addon',
        isAmortizationOverridden: true,
        monthlyPayment: 5605.5,
      });
      expect(payment).toBe(5605.5);
    });
  });

  describe('calculateAmortizationSchedule', () => {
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
      expect(firstRow.interestAmount).toBe(3541.67);
      expect(firstRow.principalAmount).toBe(12242.1);
      expect(firstRow.remainingBalance).toBe(487757.9);

      // Verify final installment convergence
      const finalRow = summary.schedule[35];
      expect(finalRow.installmentNumber).toBe(36);
      expect(finalRow.remainingBalance).toBe(0); // Perfect zero convergence

      expect(summary.totalPayment).toBe(
        Number((summary.totalPrincipal + summary.totalInterest).toFixed(2))
      );
    });

    it('auto-marks past due dates as Paid on backdated schedule', () => {
      // 12-month loan starting 2026-05-10, asOfDate 2026-10-16, dueDay 25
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

      expect(summary.paidCount).toBe(5);
      expect(summary.unpaidCount).toBe(7);
      expect(summary.paidPrincipal).toBe(50000);
      expect(summary.remainingUnpaidBalance).toBe(70000);
      expect(summary.schedule[0].isPaid).toBe(true);
      expect(summary.schedule[4].isPaid).toBe(true);
      expect(summary.schedule[5].isPaid).toBe(false);
    });

    it('respects manual paidInstallmentNumbers overrides', () => {
      const summary = calculateAmortizationSchedule({
        principal: 120000,
        annualInterestRate: 0,
        rateType: 'monthly_addon',
        interestRate: 0,
        termMonths: 12,
        startDate: '2026-05-10',
        monthlyDueDay: 25,
        asOfDate: '2026-10-16',
        paidInstallmentNumbers: [1, 2, 3, 4, 6], // Month 5 left unpaid
      });

      expect(summary.schedule[4].isPaid).toBe(false);
      expect(summary.schedule[5].isPaid).toBe(true);
      expect(summary.remainingUnpaidBalance).toBe(70000);
    });
  });

  describe('generateInstallmentSchedule', () => {
    it('generates schedule for card purchase with statement cutoff day and due day', () => {
      const schedule = generateInstallmentSchedule(
        30000,
        3,
        15,
        '2026-10-05',
        {
          cardStatementDay: 15,
          cardDueDay: 5,
        }
      );

      expect(schedule.length).toBe(3);
      expect(schedule[0].dueDate).toBe('2026-11-05');
      expect(schedule[1].dueDate).toBe('2026-12-05');
      expect(schedule[2].dueDate).toBe('2027-01-05');
    });
  });

  describe('calculateNextAmortizationSplit', () => {
    it('calculates interest vs principal split for current balance', () => {
      const split = calculateNextAmortizationSplit({
        currentBalance: 1000000,
        annualInterestRate: 6,
        monthlyPayment: 11102.05,
      });

      expect(split.interestPortion).toBe(5000.0);
      expect(split.principalPortion).toBe(6102.05);
      expect(split.newBalance).toBe(993897.95);
    });
  });

  describe('recomputeLiabilityValues on update/edit', () => {
    it('recomputes monthly payment and remaining balance when rate or principal is edited', () => {
      const updated = recomputeLiabilityValues({
        originalPrincipal: 600000,
        currentPrincipalBalance: 550000, // stale prefilled balance before recompute
        interestRateType: 'monthly_addon',
        interestRate: 1,
        termMonths: 12,
        monthlyPayment: 50000, // stale previous payment
        isAmortizationOverridden: false,
        paidInstallmentNumbers: [1, 2],
        status: 'active',
        previous: {
          originalPrincipal: 600000,
          currentPrincipalBalance: 550000,
          interestRateType: 'monthly_addon',
          interestRate: 0,
          annualInterestRate: 0,
          termMonths: 12,
          monthlyPayment: 50000,
          isAmortizationOverridden: false,
          paidInstallmentNumbers: [1, 2],
          status: 'active',
        },
      });

      // (600,000 / 12) + (600,000 * 0.01) = 50,000 + 6,000 = 56,000
      expect(updated.resolvedMonthlyPayment).toBe(56000);
      // 2 of 12 paid -> remaining principal = 500,000
      expect(updated.resolvedCurrentBalance).toBe(500000);
      expect(updated.resolvedStatus).toBe('active');
    });

    it('recomputes monthly payment when current balance is edited on a loan with no distinct original principal', () => {
      const updated = recomputeLiabilityValues({
        originalPrincipal: 500000, // unchanged prefill
        currentPrincipalBalance: 720000, // user edited current balance
        interestRateType: 'annual',
        interestRate: 6,
        termMonths: 60,
        monthlyPayment: 9666.4, // old payment for 500k
        isAmortizationOverridden: false,
        paidInstallmentNumbers: [],
        status: 'active',
        previous: {
          originalPrincipal: 500000,
          currentPrincipalBalance: 500000,
          interestRateType: 'annual',
          interestRate: 6,
          annualInterestRate: 6,
          termMonths: 60,
          monthlyPayment: 9666.4,
          isAmortizationOverridden: false,
          paidInstallmentNumbers: [],
          status: 'active',
        },
      });

      expect(updated.resolvedOriginalPrincipal).toBe(720000);
      expect(updated.resolvedCurrentBalance).toBe(720000);
      expect(updated.resolvedMonthlyPayment).toBe(13919.62);
    });

    it('clamps paid terms and reopens paid_off status when term is extended', () => {
      const updated = recomputeLiabilityValues({
        originalPrincipal: 120000,
        currentPrincipalBalance: 0,
        interestRateType: 'monthly_addon',
        interestRate: 0,
        termMonths: 12,
        monthlyPayment: 20000, // old 6-month payment
        isAmortizationOverridden: false,
        paidInstallmentNumbers: [1, 2, 3, 4, 5, 6],
        status: 'paid_off',
        previous: {
          originalPrincipal: 120000,
          currentPrincipalBalance: 0,
          interestRateType: 'monthly_addon',
          interestRate: 0,
          termMonths: 6,
          monthlyPayment: 20000,
          isAmortizationOverridden: false,
          paidInstallmentNumbers: [1, 2, 3, 4, 5, 6],
          status: 'paid_off',
        },
      });

      expect(updated.resolvedMonthlyPayment).toBe(10000);
      expect(updated.resolvedCurrentBalance).toBe(60000);
      expect(updated.resolvedStatus).toBe('active');
    });

    it('computes reducing-balance monthly interest rate identically to 12x annual rate', () => {
      // 1% per month reducing balance == 12% per annum reducing balance
      const monthlyPayment = calculateMonthlyAmortization({
        principal: 1000000,
        interestRate: 0.5,
        termMonths: 120,
        rateType: 'monthly',
      });
      const annualEquivalent = calculateMonthlyAmortization({
        principal: 1000000,
        interestRate: 6,
        termMonths: 120,
        rateType: 'annual',
      });
      expect(monthlyPayment).toBe(11102.05);
      expect(monthlyPayment).toBe(annualEquivalent);

      const summary = calculateAmortizationSchedule({
        principal: 1000000,
        annualInterestRate: 6,
        interestRate: 0.5,
        rateType: 'monthly',
        termMonths: 120,
        startDate: '2026-01-01',
        monthlyDueDay: 15,
      });
      expect(summary.schedule[0].interestAmount).toBe(5000);
      expect(summary.schedule[119].remainingBalance).toBe(0);

      const recomputed = recomputeLiabilityValues({
        originalPrincipal: 1000000,
        currentPrincipalBalance: 1000000,
        interestRateType: 'monthly',
        interestRate: 0.5,
        termMonths: 120,
        monthlyPayment: 0,
      });
      expect(recomputed.resolvedMonthlyPayment).toBe(11102.05);
      expect(recomputed.effectiveAnnualRate).toBe(6);
    });
  });

  describe('calculateImpliedInterestRate (back-solve from monthly amortization)', () => {
    it('solves Monthly Add-on rate from monthly payment accurately', () => {
      // 60,000 over 12 months at 5,600/mo -> 1.0% monthly add-on
      expect(
        calculateImpliedInterestRate({
          principal: 60000,
          termMonths: 12,
          monthlyPayment: 5600,
          rateType: 'monthly_addon',
        })
      ).toBe(1);
    });

    it('solves reducing-balance Monthly Interest rate and Annual rate from monthly payment', () => {
      // 1,000,000 over 120 months at 11,102.05/mo -> 0.5% monthly / 6% annual
      expect(
        calculateImpliedInterestRate({
          principal: 1000000,
          termMonths: 120,
          monthlyPayment: 11102.05,
          rateType: 'monthly',
        })
      ).toBe(0.5);

      expect(
        calculateImpliedInterestRate({
          principal: 1000000,
          termMonths: 120,
          monthlyPayment: 11102.05,
          rateType: 'annual',
        })
      ).toBe(6);
    });

    it('returns 0 when payment does not exceed zero-interest principal/term', () => {
      expect(
        calculateImpliedInterestRate({
          principal: 120000,
          termMonths: 12,
          monthlyPayment: 10000,
          rateType: 'annual',
        })
      ).toBe(0);

      expect(
        calculateImpliedInterestRate({
          principal: 120000,
          termMonths: 12,
          monthlyPayment: 8000,
          rateType: 'monthly_addon',
        })
      ).toBe(0);
    });
  });
});
