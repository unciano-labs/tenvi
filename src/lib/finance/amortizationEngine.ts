/**
 * The Core Computation Engine (Phase 1)
 * Financial mathematics, reducing-balance convergence, add-on rate formulas,
 * installment schedule generation, and status summarization.
 */

import {
  clampMonthEndDay,
  resolveCycleDueDate,
  shiftToNextBankingDayUTC,
  formatISODateUTC,
  type DueDateMode,
} from './dateResolver';
import { calculateSplitShares } from './calculations';

export interface AmortizationScheduleRow {
  installmentNumber: number;
  dueDate: string;
  paymentAmount: number;
  principalAmount: number;
  interestAmount: number;
  remainingBalance: number;
  cumulativeInterest: number;
  cumulativePrincipal: number;
  isPaid?: boolean;
}

export interface AmortizationSummary {
  monthlyPayment: number;
  totalPayment: number;
  totalInterest: number;
  totalPrincipal: number;
  schedule: AmortizationScheduleRow[];
  paidCount: number;
  unpaidCount: number;
  paidPrincipal: number;
  unpaidPrincipal: number;
  remainingUnpaidBalance: number;
}

export interface InstallmentScheduleItem {
  installmentNumber: number;
  dueDate: string; // YYYY-MM-DD
  amount: number;
  principalAmount?: number;
  interestAmount?: number;
  statementDate?: string; // YYYY-MM-DD (when card statement day is provided)
  isPaid?: boolean;
}

export interface InstallmentScheduleOptions {
  monthlyInterestRate?: number | null;
  cardStatementDay?: number | null;
  cardDueDay?: number | null;
  cardDueDateMode?: DueDateMode | null;
  cardPaymentDueDays?: number | null;
  cardShiftWeekendDueDate?: boolean | null;
  asOfDate?: string;
  paidInstallmentNumbers?: number[];
  paidCount?: number;
}

/**
 * Calculate fixed monthly amortization payment (standard PMT formula)
 * PMT = P * [r(1+r)^n] / [(1+r)^n - 1]
 */
export function calculateMonthlyAmortizationPayment(
  principal: number,
  annualInterestRate: number,
  termMonths: number
): number {
  const p = Math.max(0, principal);
  const n = Math.max(0, Math.round(termMonths));
  if (p === 0 || n === 0) return 0;

  const annualRate = Math.max(0, annualInterestRate);
  if (annualRate === 0) {
    return Number((p / n).toFixed(2));
  }

  const r = annualRate / 100 / 12;
  const factor = Math.pow(1 + r, n);
  const pmt = p * ((r * factor) / (factor - 1));
  return Number(pmt.toFixed(2));
}

/**
 * Calculate monthly amortization payment based on interest rate input mode:
 * - Monthly Add-on Rate: (Principal / Term in Months) + (Principal * (Monthly Rate / 100))
 * - Annual Rate: Standard monthly amortization using Monthly Rate = Annual Rate / 12
 * - Supports manual override pass-through
 */
export function calculateMonthlyAmortization(params: {
  principal: number;
  interestRate: number;
  termMonths: number;
  rateType?: 'annual' | 'monthly' | 'monthly_addon';
  isAmortizationOverridden?: boolean;
  monthlyPayment?: number;
}): number {
  if (params.isAmortizationOverridden && params.monthlyPayment && params.monthlyPayment > 0) {
    return Number(Number(params.monthlyPayment).toFixed(2));
  }

  const p = Math.max(0, Number(params.principal || 0));
  const n = Math.max(0, Math.round(Number(params.termMonths || 0)));
  const rate = Math.max(0, Number(params.interestRate || 0));
  const rateType = params.rateType || 'annual';

  if (p === 0 || n === 0) return 0;

  if (rateType === 'monthly_addon') {
    const monthlyRateDecimal = rate / 100;
    const monthlyPayment = p / n + p * monthlyRateDecimal;
    return Number(monthlyPayment.toFixed(2));
  }

  if (rateType === 'monthly') {
    if (rate === 0) return Number((p / n).toFixed(2));
    const r = rate / 100;
    const factor = Math.pow(1 + r, n);
    const pmt = p * ((r * factor) / (factor - 1));
    return Number(pmt.toFixed(2));
  }

  return calculateMonthlyAmortizationPayment(p, rate, n);
}

// Backward-compatible alias for calculateMonthlyAmortization
export const calculateLiabilityAmortization = calculateMonthlyAmortization;

/**
 * Solves for the implied interest rate (%) given Principal, Term (months),
 * Monthly Amortization payment, and Computation Mode:
 * - 'monthly_addon': flat add-on rate ((M - P/n) / P) * 100
 * - 'monthly': reducing-balance monthly interest rate
 * - 'annual': reducing-balance annual interest rate (monthly rate * 12)
 */
export function calculateImpliedInterestRate(params: {
  principal: number;
  termMonths: number;
  monthlyPayment: number;
  rateType?: 'annual' | 'monthly' | 'monthly_addon';
}): number {
  const p = Math.max(0, Number(params.principal || 0));
  const n = Math.max(0, Math.round(Number(params.termMonths || 0)));
  const m = Math.max(0, Number(params.monthlyPayment || 0));
  const rateType = params.rateType || 'annual';

  if (p <= 0 || n <= 0 || m <= 0) return 0;

  const zeroInterestPayment = p / n;
  if (m <= zeroInterestPayment + 1e-9) {
    return 0;
  }

  if (rateType === 'monthly_addon') {
    const monthlyRatePct = ((m - zeroInterestPayment) / p) * 100;
    return Number(Math.max(0, monthlyRatePct).toFixed(4));
  }

  if (n === 1) {
    const monthlyRate = (m - p) / p;
    const pct = rateType === 'annual' ? monthlyRate * 12 * 100 : monthlyRate * 100;
    return Number(Math.max(0, pct).toFixed(4));
  }

  const targetRatio = m / p;
  let low = 0;
  let high = Math.max(targetRatio, 0.0001);
  while (high < 10) {
    const factor = Math.pow(1 + high, n);
    const ratio = !Number.isFinite(factor)
      ? high
      : (high * factor) / (factor - 1);
    if (ratio >= targetRatio) break;
    high *= 2;
  }

  for (let iter = 0; iter < 80; iter++) {
    const mid = (low + high) / 2;
    const factor = Math.pow(1 + mid, n);
    const ratio = !Number.isFinite(factor)
      ? mid
      : (mid * factor) / (factor - 1);
    if (ratio < targetRatio) {
      low = mid;
    } else {
      high = mid;
    }
  }

  const monthlyRate = (low + high) / 2;
  const ratePct = rateType === 'annual' ? monthlyRate * 12 * 100 : monthlyRate * 100;
  return Number(Math.max(0, ratePct).toFixed(4));
}

/**
 * Derives aggregate summary, paid/unpaid term counts, and unpaid balance
 * strictly from schedule rows.
 */
export function calculateInstallmentSummary(
  schedule: AmortizationScheduleRow[],
  totalPrincipal: number,
  totalInterest: number,
  monthlyPayment: number
): AmortizationSummary {
  let paidCount = 0;
  let unpaidCount = 0;
  let paidPrincipal = 0;
  let unpaidPrincipal = 0;

  for (const row of schedule) {
    if (row.isPaid) {
      paidCount += 1;
      paidPrincipal = Number((paidPrincipal + row.principalAmount).toFixed(2));
    } else {
      unpaidCount += 1;
      unpaidPrincipal = Number((unpaidPrincipal + row.principalAmount).toFixed(2));
    }
  }

  const remainingUnpaidBalance = Number(Math.max(0, unpaidPrincipal).toFixed(2));
  const totalPayment = Number((totalPrincipal + totalInterest).toFixed(2));

  return {
    monthlyPayment,
    totalPayment,
    totalInterest,
    totalPrincipal,
    schedule,
    paidCount,
    unpaidCount,
    paidPrincipal,
    unpaidPrincipal,
    remainingUnpaidBalance,
  };
}

/**
 * Generate full reducing-balance or add-on amortization schedule.
 * Guarantees final period convergence to exactly 0.00 without penny drift.
 * Automatically marks past due dates as Paid on creation while preserving manual overrides.
 */
export function calculateAmortizationSchedule(params: {
  principal: number;
  annualInterestRate: number;
  termMonths: number;
  startDate?: string;
  monthlyDueDay?: number;
  rateType?: 'annual' | 'monthly' | 'monthly_addon';
  interestRate?: number;
  monthlyPayment?: number;
  isAmortizationOverridden?: boolean;
  firstPaymentDate?: string | null;
  paidInstallmentNumbers?: number[] | null;
  asOfDate?: string;
  cardStatementDay?: number | null;
  cardDueDateMode?: DueDateMode | null;
  cardPaymentDueDays?: number | null;
  cardShiftWeekendDueDate?: boolean | null;
}): AmortizationSummary {
  const principal = Math.max(0, Number(params.principal || 0));
  const termMonths = Math.max(0, Math.round(Number(params.termMonths || 0)));
  const annualRate = Math.max(0, Number(params.annualInterestRate || 0));
  const rateType = params.rateType || 'annual';
  const interestRate =
    params.interestRate !== undefined && params.interestRate !== null
      ? Math.max(0, Number(params.interestRate))
      : annualRate;
  const startDateStr = params.startDate || new Date().toISOString().split('T')[0];
  const dueDay = params.monthlyDueDay ? Math.min(31, Math.max(1, params.monthlyDueDay)) : 15;

  if (principal === 0 || termMonths === 0) {
    return {
      monthlyPayment: 0,
      totalPayment: 0,
      totalInterest: 0,
      totalPrincipal: 0,
      schedule: [],
      paidCount: 0,
      unpaidCount: 0,
      paidPrincipal: 0,
      unpaidPrincipal: 0,
      remainingUnpaidBalance: 0,
    };
  }

  // 1. Determine standard or user-overridden monthly payment
  const regularPayment = calculateMonthlyAmortization({
    principal,
    interestRate,
    termMonths,
    rateType,
    isAmortizationOverridden: params.isAmortizationOverridden,
    monthlyPayment: params.monthlyPayment,
  });

  // 2. Determine initial payment cycle (supporting BNPL and credit card due day inheritance)
  let startCycleYear: number;
  let startCycleMonth: number; // 0-indexed

  if (params.firstPaymentDate && params.firstPaymentDate.trim()) {
    // Buy Now, Pay Later: explicit start month / date
    const cleanFpd = params.firstPaymentDate.trim();
    const parts = cleanFpd.split('-').map(Number);
    startCycleYear = parts[0];
    startCycleMonth = parts[1] - 1; // 0-indexed
  } else {
    // Default to upcoming due date following loan approval/start date
    const [startYear, startMonth1, startDay] = startDateStr.split('-').map(Number);
    startCycleYear = startYear;
    startCycleMonth = startMonth1 - 1; // 0-indexed

    // If the loan start day is strictly after this month's due day, the payment
    // falls into the following month. Otherwise, it is due on this month's due day!
    if (startDay > dueDay) {
      startCycleMonth += 1;
      if (startCycleMonth > 11) {
        startCycleMonth = 0;
        startCycleYear += 1;
      }
    }
  }

  let remainingPrincipal = principal;
  let cumulativeInterest = 0;
  let cumulativePrincipal = 0;
  const schedule: AmortizationScheduleRow[] = [];

  const todayStr = params.asOfDate || new Date().toISOString().split('T')[0];

  for (let i = 1; i <= termMonths; i++) {
    const monthOffset = i - 1;
    const cycleYear = startCycleYear + Math.floor((startCycleMonth + monthOffset) / 12);
    const cycleMonth = (startCycleMonth + monthOffset) % 12;

    let dueDate: string;
    if (
      params.cardStatementDay &&
      params.cardDueDateMode === 'days_after_statement' &&
      params.cardPaymentDueDays
    ) {
      let stmtYear = cycleYear;
      let stmtMonth = cycleMonth;
      if (dueDay <= params.cardStatementDay) {
        stmtMonth -= 1;
        if (stmtMonth < 0) {
          stmtMonth = 11;
          stmtYear -= 1;
        }
      }
      const resolved = resolveCycleDueDate(stmtYear, stmtMonth, {
        statementDay: params.cardStatementDay,
        dueDay,
        dueDateMode: params.cardDueDateMode,
        paymentDueDays: params.cardPaymentDueDays,
        shiftWeekendDueDate: params.cardShiftWeekendDueDate ?? true,
      });
      dueDate = resolved.dueDate;
    } else {
      const clampedDay = clampMonthEndDay(cycleYear, cycleMonth, dueDay);
      if (params.cardShiftWeekendDueDate) {
        const shifted = shiftToNextBankingDayUTC(cycleYear, cycleMonth, clampedDay, true);
        dueDate = formatISODateUTC(shifted.dateObj);
      } else {
        dueDate = `${cycleYear}-${String(cycleMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
      }
    }

    let interestAmount = 0;
    let principalAmount = 0;
    let paymentAmount = 0;

    if (rateType === 'monthly_addon') {
      // Monthly Add-on Rate: fixed monthly interest charge
      const monthlyRateDecimal = interestRate / 100;
      interestAmount = Number((principal * monthlyRateDecimal).toFixed(2));

      if (i === termMonths) {
        // Final period absorbs any fractional centavo variance
        principalAmount = remainingPrincipal;
        paymentAmount = Number((principalAmount + interestAmount).toFixed(2));
        remainingPrincipal = 0;
      } else {
        const standardPrincipal = Number((principal / termMonths).toFixed(2));
        principalAmount = Math.min(remainingPrincipal, standardPrincipal);
        paymentAmount = Number((principalAmount + interestAmount).toFixed(2));
        remainingPrincipal = Number((remainingPrincipal - principalAmount).toFixed(2));
      }
    } else {
      // Reducing-Balance Rate (Annual / 12 or direct Monthly Rate)
      const monthlyRate =
        rateType === 'monthly'
          ? Math.max(0, interestRate) / 100
          : annualRate > 0
          ? annualRate / 100 / 12
          : 0;
      interestAmount = monthlyRate > 0 ? Number((remainingPrincipal * monthlyRate).toFixed(2)) : 0;

      if (i === termMonths) {
        principalAmount = remainingPrincipal;
        paymentAmount = Number((principalAmount + interestAmount).toFixed(2));
        remainingPrincipal = 0;
      } else {
        principalAmount = Number((regularPayment - interestAmount).toFixed(2));
        if (principalAmount > remainingPrincipal) {
          principalAmount = remainingPrincipal;
        }
        paymentAmount = regularPayment;
        remainingPrincipal = Number((remainingPrincipal - principalAmount).toFixed(2));
      }
    }

    cumulativeInterest = Number((cumulativeInterest + interestAmount).toFixed(2));
    cumulativePrincipal = Number((cumulativePrincipal + principalAmount).toFixed(2));

    const isPaid =
      params.paidInstallmentNumbers !== undefined && params.paidInstallmentNumbers !== null
        ? params.paidInstallmentNumbers.includes(i)
        : dueDate < todayStr;

    schedule.push({
      installmentNumber: i,
      dueDate,
      paymentAmount,
      principalAmount,
      interestAmount,
      remainingBalance: Math.max(0, remainingPrincipal),
      cumulativeInterest,
      cumulativePrincipal,
      isPaid,
    });
  }

  return calculateInstallmentSummary(
    schedule,
    cumulativePrincipal,
    cumulativeInterest,
    regularPayment
  );
}

/**
 * Generate monthly installment schedule with cent-safe distribution,
 * monthly interest calculation, and calendar month due-day clamping.
 * If credit card cycle options are provided, installment dates strictly follow
 * the card's statement cutoff and payment due dates.
 */
export function generateInstallmentSchedule(
  principalAmount: number,
  months: number,
  monthlyDueDay: number,
  startDateStr: string = new Date().toISOString().split('T')[0],
  options?: InstallmentScheduleOptions
): InstallmentScheduleItem[] {
  if (months <= 0) return [];

  const interestRate = Math.max(0, Number(options?.monthlyInterestRate || 0));
  const totalInterest =
    interestRate > 0
      ? Number((principalAmount * (interestRate / 100) * months).toFixed(2))
      : 0;

  const principalShares = calculateSplitShares(principalAmount, months);
  const interestShares = interestRate > 0 ? calculateSplitShares(totalInterest, months) : [];

  const startDate = new Date(startDateStr);
  const startYear = startDate.getFullYear();
  const startMonth = startDate.getMonth();
  const startDay = startDate.getDate();

  const cardStatementDay = options?.cardStatementDay ? Number(options.cardStatementDay) : null;
  const cardDueDay = options?.cardDueDay ? Number(options.cardDueDay) : null;

  // If card due day is provided, it dictates the effective monthly due day
  const effectiveDueDay = cardDueDay ? Math.max(1, Math.min(31, cardDueDay)) : monthlyDueDay;

  // Determine first billing statement cycle if cardStatementDay is provided:
  let firstBillMonth = startMonth;
  let firstBillYear = startYear;

  if (cardStatementDay) {
    if (startDay > cardStatementDay) {
      firstBillMonth += 1;
      if (firstBillMonth > 11) {
        firstBillMonth = 0;
        firstBillYear += 1;
      }
    }
  }

  const schedule: InstallmentScheduleItem[] = [];

  for (let i = 1; i <= months; i++) {
    let dueDateStr = '';
    let statementDateStr: string | undefined = undefined;

    if (cardStatementDay) {
      const cycleIndex = i - 1;
      const stmtMonth = (firstBillMonth + cycleIndex) % 12;
      const stmtYear = firstBillYear + Math.floor((firstBillMonth + cycleIndex) / 12);

      const clampedStmtDay = clampMonthEndDay(stmtYear, stmtMonth, cardStatementDay);
      const stmtDateObj = new Date(stmtYear, stmtMonth, clampedStmtDay);
      statementDateStr = `${stmtDateObj.getFullYear()}-${String(stmtDateObj.getMonth() + 1).padStart(2, '0')}-${String(stmtDateObj.getDate()).padStart(2, '0')}`;

      // Card payment due date for that statement:
      const resolved = resolveCycleDueDate(stmtYear, stmtMonth, {
        statementDay: cardStatementDay,
        dueDay: effectiveDueDay,
        dueDateMode: options?.cardDueDateMode ?? 'fixed_day',
        paymentDueDays: options?.cardPaymentDueDays ?? null,
        shiftWeekendDueDate: options?.cardShiftWeekendDueDate ?? false,
      });
      dueDateStr = resolved.dueDate;
    } else {
      const targetMonth = startMonth + i;
      const targetYear = startYear + Math.floor(targetMonth / 12);
      const normalizedMonth = targetMonth % 12;

      const clampedDay = clampMonthEndDay(targetYear, normalizedMonth, effectiveDueDay);
      const dueDateObj = new Date(targetYear, normalizedMonth, clampedDay);
      dueDateStr = `${dueDateObj.getFullYear()}-${String(dueDateObj.getMonth() + 1).padStart(2, '0')}-${String(dueDateObj.getDate()).padStart(2, '0')}`;
    }

    const pAmt = principalShares[i - 1] ?? 0;
    const iAmt = interestShares[i - 1] ?? 0;
    const totalInstAmt = Number((pAmt + iAmt).toFixed(2));

    const todayStr = options?.asOfDate || new Date().toISOString().split('T')[0];
    const isPaid =
      options?.paidInstallmentNumbers !== undefined
        ? options.paidInstallmentNumbers.includes(i)
        : options?.paidCount !== undefined
        ? i <= options.paidCount
        : dueDateStr < todayStr;

    schedule.push({
      installmentNumber: i,
      dueDate: dueDateStr,
      amount: totalInstAmt,
      principalAmount: pAmt,
      interestAmount: iAmt,
      statementDate: statementDateStr,
      isPaid,
    });
  }

  return schedule;
}

/**
 * Calculate interest vs. principal split for the next upcoming payment
 */
export function calculateNextAmortizationSplit(params: {
  currentBalance: number;
  annualInterestRate: number;
  monthlyPayment: number;
}): {
  principalPortion: number;
  interestPortion: number;
  newBalance: number;
} {
  const balance = Math.max(0, Number(params.currentBalance || 0));
  const rate = Math.max(0, Number(params.annualInterestRate || 0));
  const pmt = Math.max(0, Number(params.monthlyPayment || 0));

  if (balance === 0) {
    return { principalPortion: 0, interestPortion: 0, newBalance: 0 };
  }

  const monthlyRate = rate > 0 ? rate / 100 / 12 : 0;
  const interestPortion = Number((balance * monthlyRate).toFixed(2));

  let principalPortion = Number((pmt - interestPortion).toFixed(2));
  if (principalPortion < 0) principalPortion = 0;
  if (principalPortion > balance) principalPortion = balance;

  const newBalance = Number(Math.max(0, balance - principalPortion).toFixed(2));

  return {
    principalPortion,
    interestPortion,
    newBalance,
  };
}

export interface RecomputeLiabilityInput {
  originalPrincipal: number;
  currentPrincipalBalance: number;
  interestRateType?: 'annual' | 'monthly' | 'monthly_addon' | null;
  interestRate?: number | null;
  annualInterestRate?: number | null;
  termMonths?: number | null;
  monthlyPayment?: number | null;
  isAmortizationOverridden?: boolean;
  dueDay?: number | null;
  startDate?: string | null;
  firstPaymentDate?: string | null;
  paidInstallmentNumbers?: number[] | null;
  status?: 'active' | 'paid_off' | 'refinanced' | 'defaulted';
  previous?: {
    originalPrincipal?: number | null;
    currentPrincipalBalance?: number | null;
    interestRateType?: 'annual' | 'monthly' | 'monthly_addon' | null;
    interestRate?: number | null;
    annualInterestRate?: number | null;
    termMonths?: number | null;
    monthlyPayment?: number | null;
    isAmortizationOverridden?: boolean | null;
    dueDay?: number | null;
    startDate?: string | null;
    firstPaymentDate?: string | null;
    paidInstallmentNumbers?: number[] | null;
    status?: 'active' | 'paid_off' | 'refinanced' | 'defaulted' | null;
  } | null;
}

export interface RecomputedLiabilityValues {
  resolvedOriginalPrincipal: number;
  resolvedCurrentBalance: number;
  resolvedMonthlyPayment: number;
  resolvedPaidNumbers: number[];
  resolvedStatus: 'active' | 'paid_off' | 'refinanced' | 'defaulted';
  rateType: 'annual' | 'monthly' | 'monthly_addon';
  rateValue: number;
  effectiveAnnualRate: number;
}

/**
 * Recomputes monthly payment, remaining principal balance, paid installment list,
 * and status whenever a liability / mortgage / asset debt is created or edited.
 */
export function recomputeLiabilityValues(
  input: RecomputeLiabilityInput
): RecomputedLiabilityValues {
  const rateType: 'annual' | 'monthly' | 'monthly_addon' = input.interestRateType || 'annual';
  const rateValue = Number(input.interestRate ?? input.annualInterestRate ?? 0);
  const effectiveAnnualRate =
    rateType === 'monthly_addon' || rateType === 'monthly' ? rateValue * 12 : rateValue;
  const termMonths =
    input.termMonths && Number(input.termMonths) > 0
      ? Math.round(Number(input.termMonths))
      : null;

  const rawOrig = Math.max(0, Number(input.originalPrincipal || 0));
  const rawBal = Math.max(0, Number(input.currentPrincipalBalance || 0));
  const prev = input.previous ?? null;

  let resolvedOriginalPrincipal = rawOrig > 0 ? rawOrig : rawBal;
  if (prev) {
    const prevOrig = Number(prev.originalPrincipal || 0);
    const prevBal = Number(prev.currentPrincipalBalance || 0);
    const prevPaidCount = Array.isArray(prev.paidInstallmentNumbers)
      ? prev.paidInstallmentNumbers.length
      : 0;
    const origChanged = Math.abs(rawOrig - prevOrig) >= 0.01;
    const balChanged = Math.abs(rawBal - prevBal) >= 0.01;

    if (!origChanged && balChanged && Math.abs(prevOrig - prevBal) < 0.01 && prevPaidCount === 0) {
      resolvedOriginalPrincipal = rawBal;
    }
  }

  const isOverridden = Boolean(input.isAmortizationOverridden);
  const rawMonthlyPayment = Math.max(0, Number(input.monthlyPayment || 0));

  let resolvedMonthlyPayment = rawMonthlyPayment;
  if (termMonths && termMonths > 0 && resolvedOriginalPrincipal > 0) {
    if (!isOverridden || rawMonthlyPayment <= 0) {
      resolvedMonthlyPayment = calculateMonthlyAmortization({
        principal: resolvedOriginalPrincipal,
        interestRate: rateValue,
        termMonths,
        rateType,
      });
    } else {
      resolvedMonthlyPayment = Number(rawMonthlyPayment.toFixed(2));
    }
  } else {
    resolvedMonthlyPayment = Number(rawMonthlyPayment.toFixed(2));
  }

  let resolvedPaidNumbers: number[] = [];
  let resolvedCurrentBalance = rawBal;
  let resolvedStatus: 'active' | 'paid_off' | 'refinanced' | 'defaulted' =
    input.status || 'active';

  if (termMonths && termMonths > 0 && resolvedOriginalPrincipal > 0) {
    const rawPaidSource =
      input.paidInstallmentNumbers !== undefined
        ? input.paidInstallmentNumbers
        : prev?.paidInstallmentNumbers ?? null;

    const clampedPaid = Array.isArray(rawPaidSource)
      ? Array.from(
          new Set(
            rawPaidSource.filter(
              (n) => Number.isInteger(n) && n >= 1 && n <= termMonths
            )
          )
        ).sort((a, b) => a - b)
      : null;

    const summary = calculateAmortizationSchedule({
      principal: resolvedOriginalPrincipal,
      annualInterestRate: effectiveAnnualRate,
      termMonths,
      startDate: input.startDate || undefined,
      monthlyDueDay: input.dueDay || 15,
      rateType,
      interestRate: rateValue,
      monthlyPayment: resolvedMonthlyPayment,
      isAmortizationOverridden: isOverridden,
      firstPaymentDate: input.firstPaymentDate || null,
      paidInstallmentNumbers: clampedPaid,
    });

    resolvedPaidNumbers =
      clampedPaid !== null
        ? clampedPaid
        : summary.schedule.filter((s) => s.isPaid).map((s) => s.installmentNumber);

    if (!prev) {
      if (
        resolvedPaidNumbers.length > 0 &&
        (Math.abs(rawBal - resolvedOriginalPrincipal) < 0.01 ||
          input.paidInstallmentNumbers !== undefined)
      ) {
        resolvedCurrentBalance = summary.remainingUnpaidBalance;
      }
    } else {
      const prevOrig = Number(prev.originalPrincipal || 0);
      const prevBal = Number(prev.currentPrincipalBalance || 0);
      const prevRateType = prev.interestRateType || 'annual';
      const prevRateVal = Number(prev.interestRate ?? prev.annualInterestRate ?? 0);
      const prevTerm = prev.termMonths ? Math.round(Number(prev.termMonths)) : null;
      const prevPayment = Number(prev.monthlyPayment || 0);
      const prevOverride = Boolean(prev.isAmortizationOverridden);

      const balChanged = Math.abs(rawBal - prevBal) >= 0.01;
      const termsChanged =
        Math.abs(resolvedOriginalPrincipal - prevOrig) >= 0.01 ||
        rateType !== prevRateType ||
        Math.abs(rateValue - prevRateVal) >= 0.0001 ||
        termMonths !== prevTerm ||
        Math.abs(resolvedMonthlyPayment - prevPayment) >= 0.01 ||
        isOverridden !== prevOverride ||
        (input.dueDay ?? null) !== (prev.dueDay ?? null) ||
        (input.startDate || null) !== (prev.startDate || null) ||
        (input.firstPaymentDate || null) !== (prev.firstPaymentDate || null);

      if (resolvedPaidNumbers.length > 0 && (!balChanged || termsChanged)) {
        resolvedCurrentBalance = summary.remainingUnpaidBalance;
      } else if (
        resolvedPaidNumbers.length === 0 &&
        !balChanged &&
        Math.abs(resolvedOriginalPrincipal - prevOrig) >= 0.01 &&
        Math.abs(prevBal - prevOrig) < 0.01
      ) {
        resolvedCurrentBalance = resolvedOriginalPrincipal;
      }
    }

    if (resolvedStatus !== 'refinanced' && resolvedStatus !== 'defaulted') {
      if (resolvedPaidNumbers.length >= termMonths || resolvedCurrentBalance === 0) {
        resolvedStatus = 'paid_off';
      } else if (resolvedStatus === 'paid_off' && resolvedCurrentBalance > 0) {
        resolvedStatus = 'active';
      }
    }
  } else if (prev) {
    const prevOrig = Number(prev.originalPrincipal || 0);
    const prevBal = Number(prev.currentPrincipalBalance || 0);
    if (
      Math.abs(rawBal - prevBal) < 0.01 &&
      Math.abs(resolvedOriginalPrincipal - prevOrig) >= 0.01 &&
      Math.abs(prevBal - prevOrig) < 0.01
    ) {
      resolvedCurrentBalance = resolvedOriginalPrincipal;
    }
  }

  return {
    resolvedOriginalPrincipal: Number(resolvedOriginalPrincipal.toFixed(2)),
    resolvedCurrentBalance: Number(Math.max(0, resolvedCurrentBalance).toFixed(2)),
    resolvedMonthlyPayment,
    resolvedPaidNumbers,
    resolvedStatus,
    rateType,
    rateValue,
    effectiveAnnualRate,
  };
}
