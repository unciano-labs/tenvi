/**
 * Pure calculation facades for Tenvi
 * Adopted from docs/MVP_ARCHITECTURE_REF.md - Single source of truth for business math
 */

import { CURRENCY_SYMBOL } from '@/lib/constants';
import { convertCurrency } from './fx';
import { calculateAmortizationSchedule } from './amortizationEngine';
import {
  resolveFirstInstallmentDueDate,
  resolveCycleDueDate,
  type CardDueScheduleConfig,
  type DueDateMode,
} from './dateResolver';
import type { DueSoonCardItem, CardDueDetails, CreditCardDueDateMode } from '@/types';
export type { DueSoonCardItem, CardDueDetails };

/**
 * Format numbers into Philippine Peso currency strings
 * e.g., 1250.5 -> "₱1,250.50"
 */
export function formatMoney(amount: number | string | null | undefined): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  if (isNaN(num)) return `${CURRENCY_SYMBOL}0.00`;

  return (
    CURRENCY_SYMBOL +
    num.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/**
 * Format date into clean, human-readable text
 * e.g. "2026-10-04" -> "Oct 4, 2026"
 */
export function formatDate(dateStr: string | Date | null | undefined): string {
  if (!dateStr) return '';
  const date = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
  if (isNaN(date.getTime())) return '';

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface DueDateInfo {
  nextDueDate: Date;
  rawDueDate?: Date;
  wasShiftedFromWeekend?: boolean;
  daysRemaining: number;
  label: string;
  urgency: 'critical' | 'warning' | 'normal';
}

export interface CardScheduleInput {
  statement_day?: number | null;
  due_day?: number | null;
  due_date_mode?: CreditCardDueDateMode | DueDateMode | null;
  payment_due_days?: number | null;
  shift_weekend_due_date?: boolean | null;
  statementDay?: number | null;
  dueDay?: number | null;
  dueDateMode?: CreditCardDueDateMode | DueDateMode | null;
  paymentDueDays?: number | null;
  shiftWeekendDueDate?: boolean | null;
}

function buildDueDateInfoResult(
  nextDueDate: Date,
  todayMidnight: Date,
  rawDueDate?: Date,
  wasShiftedFromWeekend = false
): DueDateInfo {
  const diffTime = nextDueDate.getTime() - todayMidnight.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  let urgency: 'critical' | 'warning' | 'normal' = 'normal';
  let label = '';

  if (daysRemaining === 0) {
    label = 'Due today!';
    urgency = 'critical';
  } else if (daysRemaining === 1) {
    label = 'Due tomorrow';
    urgency = 'critical';
  } else if (daysRemaining <= 5) {
    label = `Due in ${daysRemaining} days`;
    urgency = 'warning';
  } else {
    label = `Due in ${daysRemaining} days`;
    urgency = 'normal';
  }

  return {
    nextDueDate,
    rawDueDate,
    wasShiftedFromWeekend,
    daysRemaining,
    label,
    urgency,
  };
}

/**
 * Calculate the next due date given either a fixed day-of-month (number)
 * or a full credit card schedule config (dynamic N days + weekend banking-day shift).
 */
export function calculateNextDueDate(
  dueDayOrCard: number | CardScheduleInput,
  fromDate: Date = getTodayManila()
): DueDateInfo {
  const year = fromDate.getUTCFullYear();
  const month = fromDate.getUTCMonth();
  const todayDate = fromDate.getUTCDate();
  const todayMidnight = new Date(Date.UTC(year, month, todayDate));

  if (typeof dueDayOrCard === 'object' && dueDayOrCard !== null) {
    const config: CardDueScheduleConfig = {
      statementDay: Number(dueDayOrCard.statement_day ?? dueDayOrCard.statementDay ?? 15),
      dueDay: Number(dueDayOrCard.due_day ?? dueDayOrCard.dueDay ?? 5),
      dueDateMode: dueDayOrCard.due_date_mode ?? dueDayOrCard.dueDateMode ?? 'fixed_day',
      paymentDueDays: dueDayOrCard.payment_due_days ?? dueDayOrCard.paymentDueDays ?? null,
      shiftWeekendDueDate:
        dueDayOrCard.shift_weekend_due_date ?? dueDayOrCard.shiftWeekendDueDate ?? true,
    };

    for (const offset of [-1, 0, 1, 2]) {
      let cMonth = month + offset;
      let cYear = year;
      while (cMonth < 0) {
        cMonth += 12;
        cYear -= 1;
      }
      while (cMonth > 11) {
        cMonth -= 12;
        cYear += 1;
      }
      const resolved = resolveCycleDueDate(cYear, cMonth, config);
      if (resolved.dueDateObj.getTime() >= todayMidnight.getTime()) {
        return buildDueDateInfoResult(
          resolved.dueDateObj,
          todayMidnight,
          resolved.rawDueDateObj,
          resolved.wasShiftedFromWeekend
        );
      }
    }
  }

  const dueDay = typeof dueDayOrCard === 'number' ? dueDayOrCard : 5;

  // Determine target month/year
  let targetMonth = month;
  let targetYear = year;

  if (dueDay < todayDate) {
    // Due day already passed this month, moves to next month
    targetMonth = month + 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear = year + 1;
    }
  }

  // Handle month length (e.g. Feb 30 -> Feb 28/29)
  const maxDaysInMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(dueDay, maxDaysInMonth);

  const nextDueDate = new Date(Date.UTC(targetYear, targetMonth, clampedDay));
  return buildDueDateInfoResult(nextDueDate, todayMidnight);
}

/**
 * Determine loan status and repayment percentage
 */
export function calculateLoanStatus(
  originalAmount: number,
  balanceRemaining: number
): {
  status: 'unpaid' | 'partial' | 'paid';
  percentPaid: number;
  paidAmount: number;
} {
  const orig = Math.max(0, originalAmount);
  const bal = Math.max(0, balanceRemaining);
  const paid = Math.max(0, orig - bal);

  let status: 'unpaid' | 'partial' | 'paid' = 'unpaid';
  if (bal <= 0) {
    status = 'paid';
  } else if (paid > 0 && bal < orig) {
    status = 'partial';
  }

  const percentPaid = orig > 0 ? Math.min(100, Math.round((paid / orig) * 100)) : 100;

  return {
    status,
    percentPaid,
    paidAmount: paid,
  };
}

/**
 * Cent-safe split calculation across multiple participants
 * Ensures the sum of individual shares exactly matches totalAmount
 */
export function calculateSplitShares(
  totalAmount: number,
  participantCount: number
): number[] {
  if (participantCount <= 0) return [];
  if (participantCount === 1) return [Number(totalAmount.toFixed(2))];

  const totalCents = Math.round(totalAmount * 100);
  const baseShareCents = Math.floor(totalCents / participantCount);
  let remainderCents = totalCents - baseShareCents * participantCount;

  const shares: number[] = [];
  for (let i = 0; i < participantCount; i++) {
    const extraCent = remainderCents > 0 ? 1 : 0;
    if (remainderCents > 0) remainderCents--;
    shares.push((baseShareCents + extraCent) / 100);
  }

  return shares;
}

export type { InstallmentScheduleItem, InstallmentScheduleOptions } from './amortizationEngine';
export { generateInstallmentSchedule } from './amortizationEngine';

export interface StatementInstallmentItem {
  id: string;
  sourceType: 'liability' | 'loan';
  sourceId: string;
  name: string;
  lenderOrContact: string;
  installmentNumber: number;
  totalTerms: number;
  amount: number;
  principalAmount?: number;
  interestAmount?: number;
  dueDate: string;
  dueDateFormatted: string;
  isPaid: boolean;
  remainingBalance: number;
  notes?: string | null;
  rawLiability?: any;
  rawLoan?: any;
}

export interface StatementGroup {
  statementKey: string;
  statementDate: string; // YYYY-MM-DD
  statementDateFormatted: string; // e.g. "Oct 15, 2026"
  cycleStartDate: string; // YYYY-MM-DD
  cycleStartDateFormatted: string; // e.g. "Sep 16, 2026"
  cycleEndDate: string; // YYYY-MM-DD
  cycleEndDateFormatted: string; // e.g. "Oct 15, 2026"
  dueDate: string; // YYYY-MM-DD
  dueDateFormatted: string; // e.g. "Nov 5, 2026"
  rawDueDate?: string; // YYYY-MM-DD before weekend shift
  wasShiftedFromWeekend?: boolean;
  daysUntilDue: number;
  status: 'current_unbilled' | 'billed_due_soon' | 'closed' | 'scheduled_future';
  statusLabel: string;
  isCurrentCycle: boolean;
  isNextCycle: boolean;
  isCurrentMonth: boolean;
  totalExpenses: number;
  totalIncome: number;
  netSpend: number;
  transactions: any[];
  installments: StatementInstallmentItem[];
  totalInstallments: number;
}

/**
 * Group transactions for a credit card into billing statement cycles
 * based on statement cutoff day and payment due day (or dynamic N-day + weekend shift).
 */
export function groupTransactionsByStatementDate(
  transactions: any[],
  statementDay: number,
  dueDay: number,
  referenceDate: Date = new Date(),
  pastMonthsCount: number | any[] = 12,
  linkedLoans: any[] = [],
  linkedLiabilities: any[] = [],
  scheduleConfig?: {
    dueDateMode?: CreditCardDueDateMode | DueDateMode | null;
    paymentDueDays?: number | null;
    shiftWeekendDueDate?: boolean | null;
  }
): StatementGroup[] {
  let effectivePastMonths = 12;
  let effectiveLoans = linkedLoans;
  let effectiveLiabilities = linkedLiabilities;

  if (Array.isArray(pastMonthsCount)) {
    effectivePastMonths = 12;
    effectiveLoans = pastMonthsCount;
    effectiveLiabilities = Array.isArray(linkedLoans) ? linkedLoans : [];
  } else if (typeof pastMonthsCount === 'number') {
    effectivePastMonths = pastMonthsCount;
  }

  const safeStatementDay = Math.max(1, Math.min(31, Number(statementDay) || 15));
  const safeDueDay = Math.max(1, Math.min(31, Number(dueDay) || 5));

  const formatISO = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;

  const todayYear = referenceDate.getFullYear();
  const todayMonth = referenceDate.getMonth();
  const todayDate = referenceDate.getDate();
  const todayMidnight = new Date(todayYear, todayMonth, todayDate);

  // Current calendar month's statement cutoff key (e.g. 2026-09 for September 15 cutoff)
  const currentMonthKey = `${todayYear}-${String(todayMonth + 1).padStart(2, '0')}`;

  // Compute current active cycle key
  let curCycleMonth = todayMonth;
  let curCycleYear = todayYear;
  if (todayDate > safeStatementDay) {
    curCycleMonth += 1;
    if (curCycleMonth > 11) {
      curCycleMonth = 0;
      curCycleYear += 1;
    }
  }
  const currentCycleKey = `${curCycleYear}-${String(curCycleMonth + 1).padStart(2, '0')}`;

  // Compute next future cycle key (+1 month after current cycle)
  let nextCycleMonth = curCycleMonth + 1;
  let nextCycleYear = curCycleYear;
  if (nextCycleMonth > 11) {
    nextCycleMonth = 0;
    nextCycleYear += 1;
  }
  const nextCycleKey = `${nextCycleYear}-${String(nextCycleMonth + 1).padStart(2, '0')}`;

  const helperBuildCycle = (cycleYear: number, cycleMonth: number) => {
    // Statement Cutoff
    const maxDaysInCycleMonth = new Date(cycleYear, cycleMonth + 1, 0).getDate();
    const clampedCutoff = Math.min(safeStatementDay, maxDaysInCycleMonth);
    const cutoffDate = new Date(cycleYear, cycleMonth, clampedCutoff);

    // Previous Cutoff + 1 day = Cycle Start
    let prevMonth = cycleMonth - 1;
    let prevYear = cycleYear;
    if (prevMonth < 0) {
      prevMonth = 11;
      prevYear -= 1;
    }
    const maxDaysPrev = new Date(prevYear, prevMonth + 1, 0).getDate();
    const clampedPrevCutoff = Math.min(safeStatementDay, maxDaysPrev);
    const prevCutoffDate = new Date(prevYear, prevMonth, clampedPrevCutoff);
    const cycleStartDate = new Date(prevCutoffDate);
    cycleStartDate.setDate(cycleStartDate.getDate() + 1);

    // Payment Due Date (supports dynamic N days + weekend banking-day shift)
    const resolvedDue = resolveCycleDueDate(cycleYear, cycleMonth, {
      statementDay: safeStatementDay,
      dueDay: safeDueDay,
      dueDateMode: scheduleConfig?.dueDateMode ?? 'fixed_day',
      paymentDueDays: scheduleConfig?.paymentDueDays ?? null,
      shiftWeekendDueDate: scheduleConfig ? (scheduleConfig.shiftWeekendDueDate ?? true) : false,
    });
    const dueDate = new Date(
      resolvedDue.dueDateObj.getUTCFullYear(),
      resolvedDue.dueDateObj.getUTCMonth(),
      resolvedDue.dueDateObj.getUTCDate()
    );

    const statementKey = `${cycleYear}-${String(cycleMonth + 1).padStart(2, '0')}`;
    const isCurrentCycle = statementKey === currentCycleKey;
    const isNextCycle = statementKey === nextCycleKey;
    const isCurrentMonth = statementKey === currentMonthKey;

    const diffDays = Math.ceil(
      (dueDate.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24)
    );

    let status: 'current_unbilled' | 'billed_due_soon' | 'closed' | 'scheduled_future' = 'closed';
    let statusLabel = 'Past Statement';

    if (isCurrentCycle) {
      status = 'current_unbilled';
      statusLabel = 'Current Unbilled Cycle';
    } else if (cutoffDate.getTime() > todayMidnight.getTime()) {
      status = 'scheduled_future';
      statusLabel = isNextCycle ? 'Next Statement Cycle' : 'Scheduled Future Cycle';
    } else if (diffDays >= 0) {
      status = 'billed_due_soon';
      if (diffDays === 0) statusLabel = 'Due Today';
      else if (diffDays === 1) statusLabel = 'Due Tomorrow';
      else statusLabel = `Due in ${diffDays} days`;
    } else {
      status = 'closed';
      statusLabel = 'Closed Cycle';
    }

    return {
      statementKey,
      statementDate: formatISO(cutoffDate),
      statementDateFormatted: formatDate(cutoffDate),
      cycleStartDate: formatISO(cycleStartDate),
      cycleStartDateFormatted: formatDate(cycleStartDate),
      cycleEndDate: formatISO(cutoffDate),
      cycleEndDateFormatted: formatDate(cutoffDate),
      dueDate: formatISO(dueDate),
      dueDateFormatted: formatDate(dueDate),
      rawDueDate: resolvedDue.rawDueDate,
      wasShiftedFromWeekend: resolvedDue.wasShiftedFromWeekend,
      daysUntilDue: diffDays,
      status,
      statusLabel,
      isCurrentCycle,
      isNextCycle,
      isCurrentMonth,
      totalExpenses: 0,
      totalIncome: 0,
      netSpend: 0,
      transactions: [] as any[],
      installments: [] as StatementInstallmentItem[],
      totalInstallments: 0,
    };
  };

  const groupsMap = new Map<string, StatementGroup>();

  // Always ensure current month's statement cutoff is created
  const currentMonthGroup = helperBuildCycle(todayYear, todayMonth);
  groupsMap.set(currentMonthKey, currentMonthGroup);

  // Also ensure active unbilled cycle is created if different
  if (!groupsMap.has(currentCycleKey)) {
    groupsMap.set(currentCycleKey, helperBuildCycle(curCycleYear, curCycleMonth));
  }

  // Pre-populate past statement cycles (default past 12 months)
  for (let i = 1; i <= effectivePastMonths; i++) {
    let pastMonth = todayMonth - i;
    let pastYear = todayYear;
    while (pastMonth < 0) {
      pastMonth += 12;
      pastYear -= 1;
    }
    const pastKey = `${pastYear}-${String(pastMonth + 1).padStart(2, '0')}`;
    if (!groupsMap.has(pastKey)) {
      groupsMap.set(pastKey, helperBuildCycle(pastYear, pastMonth));
    }
  }

  // Group each transaction
  for (const tx of transactions) {
    const dateStr = tx.occurred_on || tx.created_at?.split('T')[0] || '';
    if (!dateStr) continue;

    const parts = dateStr.split('-');
    if (parts.length < 3) continue;

    const txY = parseInt(parts[0], 10);
    const txM = parseInt(parts[1], 10) - 1;
    const txD = parseInt(parts[2], 10);

    let cycleM = txM;
    let cycleY = txY;
    if (txD > safeStatementDay) {
      cycleM += 1;
      if (cycleM > 11) {
        cycleM = 0;
        cycleY += 1;
      }
    }

    const key = `${cycleY}-${String(cycleM + 1).padStart(2, '0')}`;
    let group = groupsMap.get(key);
    if (!group) {
      group = helperBuildCycle(cycleY, cycleM);
      groupsMap.set(key, group);
    }

    group.transactions.push(tx);
    const amt = Number(tx.amount || 0);
    if (tx.kind === 'expense') {
      group.totalExpenses += amt;
      group.netSpend += amt;
    } else if (tx.kind === 'income') {
      group.totalIncome += amt;
      group.netSpend -= amt;
    }
  }

  // Helper to map an installment payment due date to its billing statement cutoff cycle
  const getStatementKeyForDueDate = (dueDateStr: string): string => {
    const parts = dueDateStr.split('-').map(Number);
    if (parts.length < 3) return '';
    const dueY = parts[0];
    const dueM = parts[1] - 1; // 0-indexed month

    let stmtM = dueM;
    let stmtY = dueY;

    if (safeDueDay <= safeStatementDay) {
      // Due day is on or before statement cutoff (e.g. statement on 15th, due on 1st/5th):
      // The statement cutoff date occurred in the previous month!
      stmtM -= 1;
      if (stmtM < 0) {
        stmtM = 11;
        stmtY -= 1;
      }
    } else {
      // Due day is after statement cutoff in the same month (e.g. statement on 5th, due on 25th)
      stmtM = dueM;
      stmtY = dueY;
    }

    return `${stmtY}-${String(stmtM + 1).padStart(2, '0')}`;
  };

  const getStatementKeyForStatementDate = (stmtDateStr: string): string => {
    const parts = stmtDateStr.split('-').map(Number);
    if (parts.length < 3) return '';
    const txY = parts[0];
    const txM = parts[1] - 1;
    const txD = parts[2];

    let cycleM = txM;
    let cycleY = txY;
    if (txD > safeStatementDay) {
      cycleM += 1;
      if (cycleM > 11) {
        cycleM = 0;
        cycleY += 1;
      }
    }
    return `${cycleY}-${String(cycleM + 1).padStart(2, '0')}`;
  };

  // Group card installments and liabilities into their respective statement cycles
  for (const lib of effectiveLiabilities) {
    if (!lib) continue;
    const principal = Number(lib.original_principal || lib.current_principal_balance || 0);
    const termMonths = Number(lib.term_months || 0);
    const annualRate = Number(lib.annual_interest_rate || 0);
    const rateType = lib.interest_rate_type || 'annual';
    const interestRate =
      lib.interest_rate !== undefined && lib.interest_rate !== null
        ? Number(lib.interest_rate)
        : annualRate;
    const monthlyPayment = Number(lib.monthly_payment || 0);
    const isAmortizationOverridden = Boolean(lib.is_amortization_overridden);
    const firstPaymentDate = lib.first_payment_date || undefined;
    const dueDay = lib.due_day || safeDueDay;
    const startDate = lib.start_date || undefined;

    if (termMonths > 0 && (principal > 0 || monthlyPayment > 0)) {
      const scheduleResult = calculateAmortizationSchedule({
        principal,
        annualInterestRate: annualRate,
        termMonths,
        startDate,
        monthlyDueDay: dueDay,
        rateType,
        interestRate,
        monthlyPayment,
        isAmortizationOverridden,
        firstPaymentDate,
        paidInstallmentNumbers: lib.paid_installment_numbers,
        asOfDate: formatISO(referenceDate),
      });

      for (const row of scheduleResult.schedule) {
        const stmtKey = getStatementKeyForDueDate(row.dueDate);
        if (!stmtKey) continue;

        let group = groupsMap.get(stmtKey);
        if (!group) {
          const [sY, sM] = stmtKey.split('-').map(Number);
          group = helperBuildCycle(sY, sM - 1);
          groupsMap.set(stmtKey, group);
        }

        const instItem: StatementInstallmentItem = {
          id: `lib-${lib.id}-${row.installmentNumber}`,
          sourceType: 'liability',
          sourceId: lib.id,
          name: lib.name,
          lenderOrContact: lib.lender_name || 'Credit Card Installment',
          installmentNumber: row.installmentNumber,
          totalTerms: termMonths,
          amount: row.paymentAmount,
          principalAmount: row.principalAmount,
          interestAmount: row.interestAmount,
          dueDate: row.dueDate,
          dueDateFormatted: formatDate(row.dueDate),
          isPaid: Boolean(row.isPaid),
          remainingBalance: row.remainingBalance,
          notes: lib.notes,
          rawLiability: lib,
        };

        group.installments.push(instItem);
        group.totalInstallments = Number((group.totalInstallments + instItem.amount).toFixed(2));
      }
    } else if (monthlyPayment > 0 && lib.status !== 'paid_off') {
      // Ongoing recurring liability commitment
      for (const group of groupsMap.values()) {
        const instItem: StatementInstallmentItem = {
          id: `lib-${lib.id}-${group.statementKey}`,
          sourceType: 'liability',
          sourceId: lib.id,
          name: lib.name,
          lenderOrContact: lib.lender_name || 'Credit Card Installment',
          installmentNumber: 1,
          totalTerms: 1,
          amount: monthlyPayment,
          dueDate: group.dueDate,
          dueDateFormatted: group.dueDateFormatted,
          isPaid: false,
          remainingBalance: Number(lib.current_principal_balance || 0),
          notes: lib.notes,
          rawLiability: lib,
        };
        group.installments.push(instItem);
        group.totalInstallments = Number((group.totalInstallments + instItem.amount).toFixed(2));
      }
    }
  }

  // Group swiped loans into their respective statement cycles
  for (const loan of effectiveLoans) {
    if (!loan) continue;
    const termMonths = Number(loan.installment_months || 0);
    const totalAmount = Number(loan.amount || 0);
    const monthlyAmount = Number(
      loan.monthly_amount || (termMonths > 0 ? totalAmount / termMonths : totalAmount)
    );
    const dueDay = Number(loan.monthly_due_day || safeDueDay);
    const loanedOn = loan.loaned_on || loan.created_at?.split('T')[0] || '';

    if (loan.is_installment && termMonths > 0 && (totalAmount > 0 || monthlyAmount > 0)) {
      if (Array.isArray(loan.installments) && loan.installments.length > 0) {
        for (const inst of loan.installments) {
          const instDueDate = inst.due_date || '';
          const stmtKey = inst.statement_date
            ? getStatementKeyForStatementDate(inst.statement_date)
            : getStatementKeyForDueDate(instDueDate);
          if (!stmtKey) continue;

          let group = groupsMap.get(stmtKey);
          if (!group) {
            const [sY, sM] = stmtKey.split('-').map(Number);
            group = helperBuildCycle(sY, sM - 1);
            groupsMap.set(stmtKey, group);
          }

          const instItem: StatementInstallmentItem = {
            id: `loan-${loan.id}-${inst.installment_number || 1}`,
            sourceType: 'loan',
            sourceId: loan.id,
            name: loan.contact?.name
              ? `${loan.contact.name} - ${loan.reason || 'Loan'}`
              : (loan.reason || 'Personal Loan'),
            lenderOrContact: loan.contact?.name || 'Swiped Loan',
            installmentNumber: inst.installment_number || 1,
            totalTerms: termMonths,
            amount: Number(inst.amount || monthlyAmount),
            principalAmount: Number(inst.principal_amount || 0),
            interestAmount: Number(inst.interest_amount || 0),
            dueDate: instDueDate,
            dueDateFormatted: formatDate(instDueDate),
            isPaid: Boolean(inst.is_paid),
            remainingBalance: Number(loan.balance_remaining || 0),
            rawLoan: loan,
          };

          group.installments.push(instItem);
          group.totalInstallments = Number((group.totalInstallments + instItem.amount).toFixed(2));
        }
      } else {
        const firstPaymentDate = resolveFirstInstallmentDueDate({
          transactionDate: loanedOn,
          dueDay,
          statementDay: safeStatementDay,
        });

        const sched = calculateAmortizationSchedule({
          principal: totalAmount,
          annualInterestRate:
            Number(loan.total_interest || 0) > 0 && totalAmount > 0
              ? (Number(loan.total_interest) / totalAmount / (termMonths / 12)) * 100
              : 0,
          termMonths,
          startDate: loanedOn,
          monthlyDueDay: dueDay,
          rateType: 'annual',
          monthlyPayment: monthlyAmount,
          firstPaymentDate,
          asOfDate: formatISO(referenceDate),
        });

        for (const row of sched.schedule) {
          const stmtKey = getStatementKeyForDueDate(row.dueDate);
          if (!stmtKey) continue;

          let group = groupsMap.get(stmtKey);
          if (!group) {
            const [sY, sM] = stmtKey.split('-').map(Number);
            group = helperBuildCycle(sY, sM - 1);
            groupsMap.set(stmtKey, group);
          }

          const isPaid = Boolean(loan.status === 'paid' || row.isPaid);
          const instItem: StatementInstallmentItem = {
            id: `loan-${loan.id}-${row.installmentNumber}`,
            sourceType: 'loan',
            sourceId: loan.id,
            name: loan.contact?.name
              ? `${loan.contact.name} - ${loan.reason || 'Loan'}`
              : (loan.reason || 'Personal Loan'),
            lenderOrContact: loan.contact?.name || 'Swiped Loan',
            installmentNumber: row.installmentNumber,
            totalTerms: termMonths,
            amount: row.paymentAmount,
            principalAmount: row.principalAmount,
            interestAmount: row.interestAmount,
            dueDate: row.dueDate,
            dueDateFormatted: formatDate(row.dueDate),
            isPaid,
            remainingBalance: row.remainingBalance,
            rawLoan: loan,
          };

          group.installments.push(instItem);
          group.totalInstallments = Number((group.totalInstallments + instItem.amount).toFixed(2));
        }
      }
    }
  }

  // Deduplicate loans and transactions inside each statement cycle group:
  // If loan ID is the same, hide duplicate loan or transaction, and do not add to total
  for (const group of groupsMap.values()) {
    // 1. Deduplicate installments in this cycle by loan/liability sourceId
    const seenInstallmentSourceIds = new Set<string>();
    const uniqueInstallments: StatementInstallmentItem[] = [];
    let deduplicatedTotalInstallments = 0;

    for (const inst of group.installments) {
      const sourceId = inst.sourceId?.trim() || '';
      if (sourceId) {
        if (seenInstallmentSourceIds.has(sourceId)) {
          // Duplicate loan or liability installment in this cycle - omit and don't add to total
          continue;
        }
        seenInstallmentSourceIds.add(sourceId);
      }
      uniqueInstallments.push(inst);
      deduplicatedTotalInstallments = Number((deduplicatedTotalInstallments + inst.amount).toFixed(2));
    }
    group.installments = uniqueInstallments;
    group.totalInstallments = deduplicatedTotalInstallments;

    // 2. Deduplicate transactions in this cycle against loans and other transactions with same loan_id:
    // If tx.loan_id matches an installment already in this cycle, or duplicates another transaction with same loan_id:
    // hide the duplicate transaction and do not add it to totalExpenses or netSpend.
    const seenTxLoanIds = new Set<string>();
    const uniqueTransactions: any[] = [];
    let deduplicatedExpenses = 0;
    let deduplicatedIncome = 0;
    let deduplicatedNetSpend = 0;

    for (const tx of group.transactions) {
      const loanId = (tx.loan_id || '').trim();
      if (loanId) {
        // If loanId matches an installment already in this statement cycle, transaction is duplicate of the loan
        if (seenInstallmentSourceIds.has(loanId)) {
          continue; // Hide duplicate transaction, don't add to total
        }
        // If another transaction in this cycle already has this loanId, it's a duplicate transaction
        if (seenTxLoanIds.has(loanId)) {
          continue; // Hide duplicate transaction, don't add to total
        }
        seenTxLoanIds.add(loanId);
      }

      uniqueTransactions.push(tx);
      const amt = Number(tx.amount || 0);
      if (tx.kind === 'expense') {
        deduplicatedExpenses += amt;
        deduplicatedNetSpend += amt;
      } else if (tx.kind === 'income') {
        deduplicatedIncome += amt;
        deduplicatedNetSpend -= amt;
      }
    }

    group.transactions = uniqueTransactions;
    group.totalExpenses = deduplicatedExpenses;
    group.totalIncome = deduplicatedIncome;
    group.netSpend = Number(deduplicatedNetSpend.toFixed(2));

    // Sort transactions inside each group newest first
    group.transactions.sort((a, b) => {
      const dateA = a.occurred_on || a.created_at || '';
      const dateB = b.occurred_on || b.created_at || '';
      return dateB.localeCompare(dateA);
    });

    // Sort installments in each group by dueDate ascending
    group.installments.sort((a, b) =>
      a.dueDate.localeCompare(b.dueDate) || a.installmentNumber - b.installmentNumber
    );
  }

  // Convert map to array and sort statement cycles descending (newest statement cutoff first)
  const result = Array.from(groupsMap.values()).sort((a, b) =>
    b.statementDate.localeCompare(a.statementDate)
  );

  return result;
}

export interface CardSpendRecommendation {
  card: any;
  floatDays: number;
  daysSinceCutoff: number;
  daysUntilNextCutoff: number;
  nextCutoffDate: string; // YYYY-MM-DD
  nextCutoffDateFormatted: string; // e.g. "Oct 20, 2026"
  paymentDueDate: string; // YYYY-MM-DD
  paymentDueDateFormatted: string; // e.g. "Nov 12, 2026"
  rawPaymentDueDate?: string;
  wasShiftedFromWeekend?: boolean;
  totalDirectSpend: number;
  totalSwipedLoans: number;
  totalUtilized: number;
  availablePower: number;
  utilizationPercent: number;
  isBestCard: boolean;
  recommendationTier: 'optimal' | 'good' | 'caution';
  advice: string;
}

export interface OptimalCardResult {
  bestCard: CardSpendRecommendation | null;
  rankedCards: CardSpendRecommendation[];
  cautionCards: CardSpendRecommendation[];
  todayFormatted: string;
}

export type {
  CardSpendingSummary,
  UpcomingPaymentScheduleItem,
  SavingsImpactSummary,
  LiabilityToggleResult,
  LoanToggleResult,
} from './accountSync';
import {
  calculateCardSpending,
  calculateCardLimitImpact,
  calculateSavingsImpact,
  calculatePropertyLoanAmortization,
  syncPropertyLoanAmortization,
  formulateSavingsDeduction,
  applyInstallmentToggleToLiability,
  applyInstallmentToggleToLoan,
} from './accountSync';
export {
  calculateCardSpending,
  calculateCardLimitImpact,
  calculateSavingsImpact,
  calculatePropertyLoanAmortization,
  syncPropertyLoanAmortization,
  formulateSavingsDeduction,
  applyInstallmentToggleToLiability,
  applyInstallmentToggleToLoan,
};



/**
 * Identify the optimal credit card to use for spending on a specific date
 * to maximize the interest-free grace period (cash float duration).
 */
export function calculateOptimalCardToSwipe(
  cards: any[],
  transactions: any[] = [],
  linkedLoans: any[] = [],
  referenceDateOrLiabilities?: Date | any[],
  optionalLiabilities?: any[]
): OptimalCardResult {
  let referenceDate: Date;
  let linkedLiabilities: any[] = [];

  if (referenceDateOrLiabilities instanceof Date) {
    referenceDate = referenceDateOrLiabilities;
    linkedLiabilities = optionalLiabilities || [];
  } else if (Array.isArray(referenceDateOrLiabilities)) {
    referenceDate = getTodayManila();
    linkedLiabilities = referenceDateOrLiabilities;
  } else {
    referenceDate = getTodayManila();
    linkedLiabilities = optionalLiabilities || [];
  }

  const activeCards = (cards || []).filter((c) => c && c.is_active !== false);

  const formatISO = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;

  const todayYear = referenceDate.getFullYear();
  const todayMonth = referenceDate.getMonth();
  const todayDate = referenceDate.getDate();
  const todayMidnight = new Date(todayYear, todayMonth, todayDate);
  const todayFormatted = formatDate(todayMidnight);

  if (activeCards.length === 0) {
    return {
      bestCard: null,
      rankedCards: [],
      cautionCards: [],
      todayFormatted,
    };
  }

  const recommendations: CardSpendRecommendation[] = activeCards.map((card) => {
    const safeStatementDay = Math.max(1, Math.min(31, Number(card.statement_day) || 15));
    const safeDueDay = Math.max(1, Math.min(31, Number(card.due_day) || 5));

    // Calculate which statement cutoff will capture today's purchase
    let billCutoffMonth = todayMonth;
    let billCutoffYear = todayYear;
    let daysSinceCutoff = 0;

    if (todayDate > safeStatementDay) {
      // Cutoff already occurred earlier this month
      daysSinceCutoff = todayDate - safeStatementDay;
      billCutoffMonth += 1;
      if (billCutoffMonth > 11) {
        billCutoffMonth = 0;
        billCutoffYear += 1;
      }
    } else {
      // Cutoff has not yet occurred this month (previous cutoff was last month)
      let prevMonth = todayMonth - 1;
      let prevYear = todayYear;
      if (prevMonth < 0) {
        prevMonth = 11;
        prevYear -= 1;
      }
      const prevMaxDays = new Date(prevYear, prevMonth + 1, 0).getDate();
      const prevClamped = Math.min(safeStatementDay, prevMaxDays);
      daysSinceCutoff = prevMaxDays - prevClamped + todayDate;
    }

    // Cutoff date for today's purchase
    const maxDaysInBillMonth = new Date(billCutoffYear, billCutoffMonth + 1, 0).getDate();
    const clampedBillCutoff = Math.min(safeStatementDay, maxDaysInBillMonth);
    const nextCutoffDate = new Date(billCutoffYear, billCutoffMonth, clampedBillCutoff);

    const daysUntilNextCutoff = Math.max(
      0,
      Math.round((nextCutoffDate.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24))
    );

    // Payment due date for that statement (supports dynamic N days + weekend banking shift)
    const resolvedDue = resolveCycleDueDate(billCutoffYear, billCutoffMonth, {
      statementDay: safeStatementDay,
      dueDay: safeDueDay,
      dueDateMode: card.due_date_mode ?? 'fixed_day',
      paymentDueDays: card.payment_due_days ?? null,
      shiftWeekendDueDate: card.shift_weekend_due_date ?? true,
    });
    const paymentDueDate = new Date(
      resolvedDue.dueDateObj.getUTCFullYear(),
      resolvedDue.dueDateObj.getUTCMonth(),
      resolvedDue.dueDateObj.getUTCDate()
    );

    const floatDays = Math.max(
      1,
      Math.round((paymentDueDate.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24))
    );

    // Available spending power calculation
    const {
      directSpend: cardDirectSpend,
      loansSpend: cardSwipedLoans,
      totalUsed: totalUtilized,
      availableToSpend: availablePower,
      utilizationPercent,
    } = calculateCardSpending(card, transactions, linkedLoans, linkedLiabilities);

    // Determine recommendation tier and advice
    let recommendationTier: 'optimal' | 'good' | 'caution' = 'good';
    let advice = '';

    if (daysUntilNextCutoff <= 2) {
      recommendationTier = 'caution';
      const daysText =
        daysUntilNextCutoff === 0
          ? 'today'
          : daysUntilNextCutoff === 1
          ? 'tomorrow'
          : `in ${daysUntilNextCutoff} days`;
      advice = `Statement cutoff is ${daysText} (${formatDate(
        nextCutoffDate
      )}). If you can wait a few days, purchases will roll over to the next cycle for 45+ days of float.`;
    } else if (daysSinceCutoff <= 10) {
      recommendationTier = 'optimal';
      advice = `Statement cutoff passed ${daysSinceCutoff} ${
        daysSinceCutoff === 1 ? 'day' : 'days'
      } ago! Today's swipe won't be billed until ${formatDate(
        nextCutoffDate
      )} and isn't due until ${formatDate(paymentDueDate)}.`;
    } else {
      recommendationTier = 'good';
      advice = `Gives you ${floatDays} days until payment is due on ${formatDate(
        paymentDueDate
      )}. Next statement cutoff is ${formatDate(nextCutoffDate)}.`;
    }

    return {
      card,
      floatDays,
      daysSinceCutoff,
      daysUntilNextCutoff,
      nextCutoffDate: formatISO(nextCutoffDate),
      nextCutoffDateFormatted: formatDate(nextCutoffDate),
      paymentDueDate: formatISO(paymentDueDate),
      paymentDueDateFormatted: formatDate(paymentDueDate),
      rawPaymentDueDate: resolvedDue.rawDueDate,
      wasShiftedFromWeekend: resolvedDue.wasShiftedFromWeekend,
      totalDirectSpend: cardDirectSpend,
      totalSwipedLoans: cardSwipedLoans,
      totalUtilized,
      availablePower,
      utilizationPercent,
      isBestCard: false,
      recommendationTier,
      advice,
    };
  });

  // Rank cards:
  recommendations.sort((a, b) => {
    // Deprioritize caution cards (closing in 0-2 days)
    if (a.recommendationTier === 'caution' && b.recommendationTier !== 'caution') return 1;
    if (b.recommendationTier === 'caution' && a.recommendationTier !== 'caution') return -1;

    // Deprioritize cards with zero available limit if other cards have available limit
    const aHasLimit = a.card.credit_limit <= 0 || a.availablePower > 0;
    const bHasLimit = b.card.credit_limit <= 0 || b.availablePower > 0;
    if (aHasLimit && !bHasLimit) return -1;
    if (!aHasLimit && bHasLimit) return 1;

    // Primary: highest float days
    if (b.floatDays !== a.floatDays) {
      return b.floatDays - a.floatDays;
    }

    // Tie-break: highest available power
    return b.availablePower - a.availablePower;
  });

  // Mark the best card
  if (recommendations.length > 0) {
    recommendations[0].isBestCard = true;
    if (recommendations[0].recommendationTier !== 'caution') {
      recommendations[0].recommendationTier = 'optimal';
    }
  }

  const cautionCards = recommendations.filter((r) => r.recommendationTier === 'caution');

  return {
    bestCard: recommendations[0] || null,
    rankedCards: recommendations,
    cautionCards,
    todayFormatted,
  };
}

export interface InsuranceRenewalInfo {
  nextRenewalDate: Date | null;
  daysRemaining: number | null;
  label: string;
  urgency: 'critical' | 'warning' | 'normal';
  formattedDate: string;
}

/**
 * Calculate renewal status and days remaining for annual insurance
 */
export function calculateInsuranceRenewal(
  renewalDateStr: string | null | undefined,
  fromDate: Date = new Date()
): InsuranceRenewalInfo {
  if (!renewalDateStr) {
    return {
      nextRenewalDate: null,
      daysRemaining: null,
      label: 'Not set',
      urgency: 'normal',
      formattedDate: 'Not scheduled',
    };
  }

  const parts = renewalDateStr.split('-');
  if (parts.length < 3) {
    return {
      nextRenewalDate: null,
      daysRemaining: null,
      label: 'Invalid date',
      urgency: 'normal',
      formattedDate: renewalDateStr,
    };
  }

  const origMonth = parseInt(parts[1], 10) - 1;
  const origDay = parseInt(parts[2], 10);

  const currentYear = fromDate.getFullYear();
  const todayMidnight = new Date(currentYear, fromDate.getMonth(), fromDate.getDate());

  // Attempt current year anniversary
  let candidate = new Date(currentYear, origMonth, origDay);
  if (candidate.getTime() < todayMidnight.getTime()) {
    // If passed this year, the next annual renewal is next year
    candidate = new Date(currentYear + 1, origMonth, origDay);
  }

  const diffTime = candidate.getTime() - todayMidnight.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  let urgency: 'critical' | 'warning' | 'normal' = 'normal';
  let label = '';

  if (daysRemaining === 0) {
    label = 'Renews today!';
    urgency = 'critical';
  } else if (daysRemaining === 1) {
    label = 'Renews tomorrow';
    urgency = 'critical';
  } else if (daysRemaining <= 7) {
    label = `Renews in ${daysRemaining} days`;
    urgency = 'critical';
  } else if (daysRemaining <= 30) {
    label = `Renews in ${daysRemaining} days`;
    urgency = 'warning';
  } else {
    label = `Renews in ${daysRemaining} days`;
    urgency = 'normal';
  }

  return {
    nextRenewalDate: candidate,
    daysRemaining,
    label,
    urgency,
    formattedDate: formatDate(candidate),
  };
}

export interface PropertyFinancials {
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  incomeCount: number;
  expenseCount: number;
  monthlyAmortization: number;
  annualInsurance: number;
  monthlyCommitment: number;
  expectedDailyIncome: number;
  expectedMonthlyIncome: number;
  amortizationDue: DueDateInfo | null;
  insuranceRenewal: InsuranceRenewalInfo;
  computedFromLoans?: boolean;
  linkedLoanCount?: number;
  activeLoansSummary?: Array<{
    id: string;
    name: string;
    lenderName: string;
    monthlyPayment: number;
    dueDay?: number | null;
  }>;
}

export function calculatePropertyFinancials(
  property: {
    id: string;
    monthly_amortization?: number | null;
    amortization_due_day?: number | null;
    annual_insurance_amount?: number | null;
    insurance_renewal_date?: string | null;
    expected_income_daily?: number | null;
    expected_income_monthly?: number | null;
  },
  transactions: Array<{
    property_id?: string | null;
    kind: 'income' | 'expense' | 'transfer';
    amount: number | string;
  }>,
  liabilities?: Array<{
    id?: string;
    property_id?: string | null;
    name?: string;
    lender_name?: string;
    status?: string | null;
    monthly_payment?: number | string | null;
    due_day?: number | null;
  }>,
  loans?: Array<{
    id?: string;
    reason?: string | null;
    status?: string | null;
    is_installment?: boolean;
    monthly_amount?: number | string | null;
    monthly_due_day?: number | null;
    due_date?: string | null;
  }>
): PropertyFinancials {
  const propTx = transactions.filter((t) => t.property_id === property.id);

  let totalIncome = 0;
  let totalExpense = 0;
  let incomeCount = 0;
  let expenseCount = 0;

  for (const t of propTx) {
    const amt = Number(t.amount || 0);
    if (t.kind === 'income') {
      totalIncome += amt;
      incomeCount++;
    } else if (t.kind === 'expense' || t.kind === 'transfer') {
      totalExpense += amt;
      expenseCount++;
    }
  }

  // 1. Check for active loan records (mortgages/debt liabilities and installment payables)
  const activeLiabilities = (liabilities || []).filter(
    (l) => l.property_id === property.id && l.status === 'active'
  );

  const activeLoans = (loans || []).filter(
    (l) =>
      l.status !== 'paid' &&
      Boolean(l.is_installment) &&
      Number(l.monthly_amount || 0) > 0
  );

  const hasLinkedLoans = activeLiabilities.length > 0 || activeLoans.length > 0;

  let monthlyAmortization = 0;
  let computedFromLoans = false;
  let linkedLoanCount = 0;
  let activeLoansSummary: PropertyFinancials['activeLoansSummary'] = [];
  let amortizationDue: DueDateInfo | null = null;

  if (hasLinkedLoans) {
    const liabilityAmort = activeLiabilities.reduce(
      (sum, l) => sum + Number(l.monthly_payment || 0),
      0
    );
    const loanAmort = activeLoans.reduce(
      (sum, l) => sum + Number(l.monthly_amount || 0),
      0
    );

    monthlyAmortization = liabilityAmort + loanAmort;
    computedFromLoans = true;
    linkedLoanCount = activeLiabilities.length + activeLoans.length;

    activeLoansSummary = [
      ...activeLiabilities.map((l) => ({
        id: l.id || '',
        name: l.name || 'Mortgage / Loan',
        lenderName: l.lender_name || '',
        monthlyPayment: Number(l.monthly_payment || 0),
        dueDay: l.due_day ?? null,
      })),
      ...activeLoans.map((l) => ({
        id: l.id || '',
        name: l.reason || 'Asset Loan / Advance',
        lenderName: 'Asset Payable',
        monthlyPayment: Number(l.monthly_amount || 0),
        dueDay: l.monthly_due_day ?? null,
      })),
    ];

    // Resolve earliest upcoming due date among active loans
    let candidateDueDays: number[] = [];
    activeLiabilities.forEach((l) => {
      if (l.due_day && l.due_day >= 1 && l.due_day <= 31) {
        candidateDueDays.push(l.due_day);
      }
    });
    activeLoans.forEach((l) => {
      if (l.monthly_due_day && l.monthly_due_day >= 1 && l.monthly_due_day <= 31) {
        candidateDueDays.push(l.monthly_due_day);
      }
    });

    if (candidateDueDays.length > 0) {
      let earliestDue: DueDateInfo | null = null;
      for (const day of candidateDueDays) {
        const info = calculateNextDueDate(day);
        if (!earliestDue || info.daysRemaining < earliestDue.daysRemaining) {
          earliestDue = info;
        }
      }
      amortizationDue = earliestDue;
    } else if (property.amortization_due_day) {
      amortizationDue = calculateNextDueDate(property.amortization_due_day);
    }
  } else {
    // Fallback to manual property inputs
    monthlyAmortization = Number(property.monthly_amortization || 0);
    computedFromLoans = false;
    linkedLoanCount = 0;
    activeLoansSummary = [];
    amortizationDue = property.amortization_due_day
      ? calculateNextDueDate(property.amortization_due_day)
      : null;
  }

  const annualInsurance = Number(property.annual_insurance_amount || 0);
  const monthlyCommitment = monthlyAmortization + annualInsurance / 12;
  const insuranceRenewal = calculateInsuranceRenewal(property.insurance_renewal_date);

  return {
    totalIncome,
    totalExpense,
    netCashFlow: totalIncome - totalExpense,
    incomeCount,
    expenseCount,
    monthlyAmortization,
    annualInsurance,
    monthlyCommitment,
    expectedDailyIncome: Number(property.expected_income_daily || 0),
    expectedMonthlyIncome: Number(property.expected_income_monthly || 0),
    amortizationDue,
    insuranceRenewal,
    computedFromLoans,
    linkedLoanCount,
    activeLoansSummary,
  };
}

export interface DocumentExpiryStatus {
  hasExpiry: boolean;
  expiryDate: Date | null;
  formattedDate: string;
  daysRemaining: number | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  urgency: 'expired' | 'critical' | 'warning' | 'valid' | 'none';
  label: string;
  badgeClass: string;
}

/**
 * Calculate the expiration status and urgency of property and asset documents
 * e.g. LTO OR/CR, LTFRB Franchise, Insurance Policies
 */
export function calculateDocumentExpiryStatus(
  expiryDateStr?: string | null,
  notifyBeforeDays: number = 30,
  referenceDate: Date = new Date()
): DocumentExpiryStatus {
  if (!expiryDateStr) {
    return {
      hasExpiry: false,
      expiryDate: null,
      formattedDate: 'Permanent / No Expiry',
      daysRemaining: null,
      isExpired: false,
      isExpiringSoon: false,
      urgency: 'none',
      label: 'No Expiration',
      badgeClass: 'bg-muted text-muted-foreground',
    };
  }

  const expiry = new Date(expiryDateStr);
  if (isNaN(expiry.getTime())) {
    return {
      hasExpiry: false,
      expiryDate: null,
      formattedDate: 'Invalid Date',
      daysRemaining: null,
      isExpired: false,
      isExpiringSoon: false,
      urgency: 'none',
      label: 'Invalid Date',
      badgeClass: 'bg-muted text-muted-foreground',
    };
  }

  const todayMidnight = new Date(referenceDate);
  todayMidnight.setHours(0, 0, 0, 0);

  const expiryMidnight = new Date(expiry);
  expiryMidnight.setHours(0, 0, 0, 0);

  const diffTime = expiryMidnight.getTime() - todayMidnight.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  const formattedDate = formatDate(expiry);

  if (daysRemaining < 0) {
    const overdueDays = Math.abs(daysRemaining);
    return {
      hasExpiry: true,
      expiryDate: expiryMidnight,
      formattedDate,
      daysRemaining,
      isExpired: true,
      isExpiringSoon: true,
      urgency: 'expired',
      label: overdueDays === 1 ? 'Expired yesterday' : `Expired ${overdueDays} days ago`,
      badgeClass: 'bg-rose-500/10 text-rose-500',
    };
  }

  if (daysRemaining === 0) {
    return {
      hasExpiry: true,
      expiryDate: expiryMidnight,
      formattedDate,
      daysRemaining: 0,
      isExpired: false,
      isExpiringSoon: true,
      urgency: 'critical',
      label: 'Expires today!',
      badgeClass: 'bg-rose-500/10 text-rose-500 animate-pulse',
    };
  }

  if (daysRemaining <= 7) {
    return {
      hasExpiry: true,
      expiryDate: expiryMidnight,
      formattedDate,
      daysRemaining,
      isExpired: false,
      isExpiringSoon: true,
      urgency: 'critical',
      label: daysRemaining === 1 ? 'Expires tomorrow' : `Expires in ${daysRemaining} days`,
      badgeClass: 'bg-rose-500/10 text-rose-500',
    };
  }

  const threshold = Math.max(30, Number(notifyBeforeDays) || 30);
  if (daysRemaining <= threshold) {
    return {
      hasExpiry: true,
      expiryDate: expiryMidnight,
      formattedDate,
      daysRemaining,
      isExpired: false,
      isExpiringSoon: true,
      urgency: 'warning',
      label: `Expires in ${daysRemaining} days`,
      badgeClass: 'bg-amber-500/10 text-amber-500',
    };
  }

  return {
    hasExpiry: true,
    expiryDate: expiryMidnight,
    formattedDate,
    daysRemaining,
    isExpired: false,
    isExpiringSoon: false,
    urgency: 'valid',
    label: `Valid (${daysRemaining} days left)`,
    badgeClass: 'bg-emerald-500/10 text-emerald-500',
  };
}

/**
 * TNV-015: Single source of truth for "today" in Tenvi, strictly calculated in Asia/Manila timezone (UTC+8).
 * Normalizes time to midnight (00:00:00.000 UTC).
 */
export function getTodayManila(refDate: Date = new Date()): Date {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  const parts = formatter.formatToParts(refDate);
  const year = parseInt(parts.find((p) => p.type === 'year')!.value, 10);
  const month = parseInt(parts.find((p) => p.type === 'month')!.value, 10) - 1;
  const day = parseInt(parts.find((p) => p.type === 'day')!.value, 10);

  return new Date(Date.UTC(year, month, day));
}

/**
 * Returns today's ISO date string 'YYYY-MM-DD' in Asia/Manila timezone.
 */
export function getTodayManilaString(refDate: Date = new Date()): string {
  const d = getTodayManila(refDate);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface CardUrgencyInfo {
  urgency: 'none' | 'ok' | 'soon' | 'urgent' | 'overdue';
  label: string;
  daysRemaining: number;
  variant: 'neutral' | 'success' | 'warning' | 'danger';
}

/**
 * TNV-013: Calculate urgency based on billed balance and due date.
 * - Owed nothing: 'none'
 * - Overdue (past due with balance): 'overdue'
 * - 3 days or fewer: 'urgent'
 * - 7 days or fewer: 'soon'
 * - More than 7 days: 'ok'
 */
export function getCardUrgency(
  dueDateInput: Date | string,
  billedAmount: number,
  asOfDate: Date = getTodayManila()
): CardUrgencyInfo {
  if (billedAmount <= 0) {
    return {
      urgency: 'none',
      label: 'Nothing to pay right now',
      daysRemaining: 0,
      variant: 'neutral',
    };
  }

  const due = typeof dueDateInput === 'string' ? new Date(dueDateInput) : dueDateInput;
  const dueMidnight = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()));
  const asOfMidnight = new Date(Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate()));

  const diffMs = dueMidnight.getTime() - asOfMidnight.getTime();
  const daysRemaining = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    const overdueDays = Math.abs(daysRemaining);
    return {
      urgency: 'overdue',
      label: `Overdue by ${overdueDays} day${overdueDays === 1 ? '' : 's'}`,
      daysRemaining,
      variant: 'danger',
    };
  }

  if (daysRemaining <= 3) {
    const label =
      daysRemaining === 0
        ? 'Due today'
        : daysRemaining === 1
          ? 'Due tomorrow'
          : `Due in ${daysRemaining} days`;
    return {
      urgency: 'urgent',
      label,
      daysRemaining,
      variant: 'danger',
    };
  }

  if (daysRemaining <= 7) {
    return {
      urgency: 'soon',
      label: `Due in ${daysRemaining} days`,
      daysRemaining,
      variant: 'warning',
    };
  }

  return {
    urgency: 'ok',
    label: `Due in ${daysRemaining} days`,
    daysRemaining,
    variant: 'success',
  };
}

/**
 * High-precision credit card due date and balance calculator.
 * Synchronizes Dashboard and Cards pages with true statement cycles.
 * 
 * Rules:
 * 1. If formal statement exists in bili_card_statements, use its due_date and unpaid balance (billed - paid).
 * 2. If no formal statement, dynamically groups transactions, loans, and liabilities into billing statement cycles
 *    via groupTransactionsByStatementDate.
 * 3. Only considers transactions and installments that belong to the billed cycle currently due/overdue.
 * 4. Transactions in unbilled future cycles are NOT counted as due for the current cycle.
 * 5. Soft-deleted transactions are completely ignored.
 */
export function calculateCardDueDetails(
  card: {
    id: string;
    name?: string | null;
    bank_name?: string | null;
    last_4?: string | null;
    statement_day?: number | null;
    due_day?: number | null;
    due_date_mode?: CreditCardDueDateMode | DueDateMode | null;
    payment_due_days?: number | null;
    shift_weekend_due_date?: boolean | null;
    latest_statement?: {
      id?: string;
      billed_amount?: number | string | null;
      paid_amount?: number | string | null;
      due_date?: string | null;
      status?: string | null;
    } | null;
  },
  statement?: {
    id?: string;
    billed_amount?: number | string | null;
    paid_amount?: number | string | null;
    due_date?: string | null;
    status?: string | null;
  } | null,
  transactions: any[] = [],
  loans: any[] = [],
  liabilities: any[] = [],
  referenceDate: Date = getTodayManila()
): CardDueDetails {
  const cardId = card.id;
  const cardStatement = statement !== undefined ? statement : card.latest_statement;
  const cardTxs = (transactions || []).filter((t: any) => t && t.credit_card_id === cardId && !t.deleted_at);
  const cardLoans = (loans || []).filter((l: any) => l && l.credit_card_id === cardId && !l.deleted_at);
  const cardLibs = (liabilities || []).filter((l: any) => l && l.credit_card_id === cardId && !l.deleted_at);

  const cardName = card.name || 'Credit Card';
  const bankName = card.bank_name || '';
  const last4 = card.last_4 || '••••';

  // 1. Formal statement in bili_card_statements
  if (cardStatement && cardStatement.due_date) {
    const billed = Number(cardStatement.billed_amount || 0);
    const paid = Number(cardStatement.paid_amount || 0);
    const unpaid = Math.max(0, billed - paid);

    const parts = String(cardStatement.due_date).split('-').map(Number);
    let dueDate = new Date();
    if (parts.length === 3) {
      dueDate = new Date(parts[0], parts[1] - 1, parts[2]);
    }
    const todayMid = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    const daysRemaining = Math.ceil((dueDate.getTime() - todayMid.getTime()) / (1000 * 60 * 60 * 24));

    const isDueSoon = unpaid > 0 && daysRemaining <= 3 && daysRemaining >= -30;
    const urgency: 'overdue' | 'urgent' | 'soon' | 'normal' | 'none' =
      unpaid <= 0
        ? 'none'
        : daysRemaining < 0
          ? 'overdue'
          : daysRemaining <= 3
            ? 'urgent'
            : daysRemaining <= 7
              ? 'soon'
              : 'normal';

    return {
      cardId,
      cardName,
      bankName,
      last4,
      statementId: cardStatement.id,
      dueDate: String(cardStatement.due_date),
      dueDateFormatted: formatDate(dueDate),
      cycleEnd: (cardStatement as any).cycle_end ? String((cardStatement as any).cycle_end) : undefined,
      daysRemaining,
      amountDue: unpaid,
      isDueSoon,
      urgency,
      statusLabel:
        urgency === 'overdue'
          ? `Overdue by ${Math.abs(daysRemaining)}d`
          : daysRemaining === 0
            ? 'Due today'
            : daysRemaining === 1
              ? 'Due tomorrow'
              : `Due in ${daysRemaining} days`,
    };
  }

  // 2. Dynamic statement cycles
  const groups = groupTransactionsByStatementDate(
    cardTxs,
    card.statement_day || 15,
    card.due_day || 5,
    referenceDate,
    6,
    cardLoans,
    cardLibs,
    {
      dueDateMode: card.due_date_mode ?? 'fixed_day',
      paymentDueDays: card.payment_due_days ?? null,
      shiftWeekendDueDate: card.shift_weekend_due_date ?? true,
    }
  );

  // Check billed cycles (past or due soon)
  const billedGroups = groups
    .filter((g) => g.status === 'billed_due_soon' || (g.status === 'closed' && g.daysUntilDue >= -30))
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  let totalBilledDue = 0;
  let earliestDueGroup: StatementGroup | null = null;

  for (const g of billedGroups) {
    const netSpend = g.transactions.reduce(
      (sum, t) => (t.kind === 'expense' ? sum + Number(t.amount || 0) : sum - Number(t.amount || 0)),
      0
    );
    const unpaidInst = (g.installments || [])
      .filter((i: any) => !i.isPaid)
      .reduce((sum, i) => sum + Number(i.amount || 0), 0);
    const cycleDue = Math.max(0, netSpend + unpaidInst);

    if (cycleDue > 0) {
      totalBilledDue += cycleDue;
      if (!earliestDueGroup || g.daysUntilDue < earliestDueGroup.daysUntilDue) {
        earliestDueGroup = g;
      }
    }
  }

  if (totalBilledDue > 0 && earliestDueGroup) {
    const daysRemaining = earliestDueGroup.daysUntilDue;
    const isDueSoon = daysRemaining <= 3;
    const urgency: 'overdue' | 'urgent' | 'soon' | 'normal' | 'none' =
      daysRemaining < 0 ? 'overdue' : daysRemaining <= 3 ? 'urgent' : daysRemaining <= 7 ? 'soon' : 'normal';

    return {
      cardId,
      cardName,
      bankName,
      last4,
      statementId: undefined,
      dueDate: earliestDueGroup.dueDate,
      dueDateFormatted: earliestDueGroup.dueDateFormatted,
      rawDueDate: earliestDueGroup.rawDueDate,
      wasShiftedFromWeekend: earliestDueGroup.wasShiftedFromWeekend,
      cycleEnd: earliestDueGroup.statementDate,
      daysRemaining,
      amountDue: totalBilledDue,
      isDueSoon,
      urgency,
      statusLabel: earliestDueGroup.statusLabel,
    };
  }

  // If no billed cycle has dues, check unbilled cycle
  const currentUnbilledGroup = groups.find((g) => g.isCurrentCycle || g.status === 'current_unbilled');
  if (currentUnbilledGroup) {
    const netSpend = currentUnbilledGroup.transactions.reduce(
      (sum, t) => (t.kind === 'expense' ? sum + Number(t.amount || 0) : sum - Number(t.amount || 0)),
      0
    );
    const unpaidInst = (currentUnbilledGroup.installments || [])
      .filter((i: any) => !i.isPaid)
      .reduce((sum, i) => sum + Number(i.amount || 0), 0);
    const unbilledTotal = Math.max(0, netSpend + unpaidInst);

    return {
      cardId,
      cardName,
      bankName,
      last4,
      statementId: undefined,
      dueDate: currentUnbilledGroup.dueDate,
      dueDateFormatted: currentUnbilledGroup.dueDateFormatted,
      rawDueDate: currentUnbilledGroup.rawDueDate,
      wasShiftedFromWeekend: currentUnbilledGroup.wasShiftedFromWeekend,
      daysRemaining: currentUnbilledGroup.daysUntilDue,
      amountDue: 0, // Unbilled - not due yet for current cycle!
      totalUnbilled: unbilledTotal,
      isDueSoon: false,
      urgency: 'none',
      statusLabel: currentUnbilledGroup.statusLabel,
    };
  }

  // Fallback if card has no activity
  const nextDue = calculateNextDueDate(card, referenceDate);
  return {
    cardId,
    cardName,
    bankName,
    last4,
    statementId: undefined,
    dueDate: nextDue.nextDueDate.toISOString().split('T')[0],
    dueDateFormatted: formatDate(nextDue.nextDueDate),
    rawDueDate: nextDue.rawDueDate ? nextDue.rawDueDate.toISOString().split('T')[0] : undefined,
    wasShiftedFromWeekend: nextDue.wasShiftedFromWeekend,
    daysRemaining: nextDue.daysRemaining,
    amountDue: 0,
    isDueSoon: false,
    urgency: 'none',
    statusLabel: nextDue.label,
  };
}

/**
 * Returns consolidated list of cards with urgent balances due within window (default 3 days or overdue).
 * Guaranteed to match between Dashboard and Cards pages.
 */
export function getDueSoonCardItems(
  cards: any[],
  statementsByCard: Map<string, any> | Record<string, any> = {},
  transactions: any[] = [],
  loans: any[] = [],
  liabilities: any[] = [],
  referenceDate: Date = getTodayManila(),
  windowDays = 3
): DueSoonCardItem[] {
  const items: DueSoonCardItem[] = [];

  for (const card of cards || []) {
    if (!card || card.is_active === false || card.deleted_at) continue;

    const stmt =
      statementsByCard instanceof Map
        ? statementsByCard.get(card.id)
        : (statementsByCard as any)?.[card.id] || card.latest_statement;

    const details = calculateCardDueDetails(
      card,
      stmt,
      transactions,
      loans,
      liabilities,
      referenceDate
    );

    if (details.amountDue > 0 && details.daysRemaining <= windowDays && details.daysRemaining >= -30) {
      items.push({
        statementId: details.statementId,
        cardId: details.cardId,
        cardName: details.cardName,
        bankName: details.bankName,
        last4: details.last4,
        dueDate: details.dueDate,
        dueDateFormatted: details.dueDateFormatted,
        cycleEnd: details.cycleEnd,
        daysRemaining: details.daysRemaining,
        amountDue: details.amountDue,
        urgency: details.urgency === 'overdue' ? 'overdue' : 'urgent',
      });
    }
  }

  return items.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export interface UsageLevelInfo {
  level: 'healthy' | 'high' | 'maxed';
  label: string;
  variant: 'success' | 'warning' | 'danger';
}

/**
 * TNV-014: Determine card credit usage level and color variant.
 * - under 50%: 'healthy'
 * - 50% to 79%: 'high'
 * - 80% and above: 'maxed'
 */
export function getUsageLevel(pct: number): UsageLevelInfo {
  const safePct = Math.max(0, pct);
  if (safePct < 50) {
    return {
      level: 'healthy',
      label: 'Healthy usage',
      variant: 'success',
    };
  }
  if (safePct < 80) {
    return {
      level: 'high',
      label: 'High usage',
      variant: 'warning',
    };
  }
  return {
    level: 'maxed',
    label: 'Near limit',
    variant: 'danger',
  };
}

/**
 * Helper to clamp day of month given year and month (0-indexed).
 */
export function clampDayOfMonth(year: number, month: number, day: number): number {
  const maxDays = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Math.min(day, maxDays);
}

export interface CardCycleDates {
  cycleStart: Date;
  cycleEnd: Date;
  dueDate: Date;
  daysToPay: number;
  isCutoffToday: boolean;
}

/**
 * TNV-016: Cycle and due date calculation with calendar month and leap year clamping.
 */
export function calculateCardCycleDates(
  statementDay: number,
  dueDay: number,
  asOf: Date = getTodayManila()
): CardCycleDates {
  const currentYear = asOf.getUTCFullYear();
  const currentMonth = asOf.getUTCMonth();
  const todayDate = asOf.getUTCDate();

  // Clamp statement day for current month
  const clampedStatementDayCurrent = clampDayOfMonth(currentYear, currentMonth, statementDay);
  const isCutoffToday = clampedStatementDayCurrent === todayDate;

  // Determine which cycle we are in
  let cycleEndYear = currentYear;
  let cycleEndMonth = currentMonth;

  if (todayDate > clampedStatementDayCurrent) {
    // Statement has closed for current month, next cycle end is next month
    cycleEndMonth += 1;
    if (cycleEndMonth > 11) {
      cycleEndMonth = 0;
      cycleEndYear += 1;
    }
  }

  const clampedCycleEndDay = clampDayOfMonth(cycleEndYear, cycleEndMonth, statementDay);
  const cycleEnd = new Date(Date.UTC(cycleEndYear, cycleEndMonth, clampedCycleEndDay));

  // Cycle start is previous month's statement day + 1
  let cycleStartMonth = cycleEndMonth - 1;
  let cycleStartYear = cycleEndYear;
  if (cycleStartMonth < 0) {
    cycleStartMonth = 11;
    cycleStartYear -= 1;
  }
  const clampedCycleStartDay = clampDayOfMonth(cycleStartYear, cycleStartMonth, statementDay) + 1;
  const cycleStart = new Date(Date.UTC(cycleStartYear, cycleStartMonth, clampedCycleStartDay));

  // Determine due date
  let dueYear = cycleEndYear;
  let dueMonth = cycleEndMonth;

  if (dueDay <= statementDay) {
    // Due date falls in the following month after statement cutoff
    dueMonth += 1;
    if (dueMonth > 11) {
      dueMonth = 0;
      dueYear += 1;
    }
  }

  const clampedDueDay = clampDayOfMonth(dueYear, dueMonth, dueDay);
  const dueDate = new Date(Date.UTC(dueYear, dueMonth, clampedDueDay));

  const diffMs = dueDate.getTime() - asOf.getTime();
  const daysToPay = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));

  return {
    cycleStart,
    cycleEnd,
    dueDate,
    daysToPay,
    isCutoffToday,
  };
}

export interface NetWorthBreakdown {
  liquidSavings: number;
  receivables: number;
  fixedAssets: number;
  totalAssets: number;
  creditCardBalances: number;
  longTermLiabilities: number;
  totalLiabilities: number;
  netWorth: number;
  debtToAssetRatio: number;
}

/**
 * Commercial FinTech Net Worth Engine with Multi-Currency FX Support
 * Net Worth = (Liquid Cash + Receivables + Fixed Assets) - (Credit Card Balances + Term Liabilities)
 * All values normalized to baseCurrency (default: PHP)
 */
export function calculateTrueNetWorth(params: {
  savings: Array<{ current_balance?: number | string | null; is_active?: boolean; currency?: string | null }>;
  loans: Array<{ balance_remaining?: number | string | null; status?: string; currency?: string | null }>;
  properties: Array<{ estimated_value?: number | string | null; status?: string; currency?: string | null }>;
  creditCards?: Array<{ latest_statement?: { billed_amount?: number | string | null; paid_amount?: number | string | null } | null; currency?: string | null }>;
  liabilities?: Array<{ current_principal_balance?: number | string | null; status?: string; currency?: string | null }>;
  baseCurrency?: string;
  exchangeRates?: Record<string, number>;
}): NetWorthBreakdown {
  const baseCurrency = (params.baseCurrency || 'PHP').toUpperCase();
  const rates = params.exchangeRates;

  const toBase = (val: number | string | null | undefined, curr?: string | null) => {
    const num = Number(val || 0);
    if (!curr || curr.toUpperCase() === baseCurrency) return num;
    return convertCurrency(num, curr, baseCurrency, rates);
  };

  const liquidSavings = (params.savings || [])
    .filter((s) => s.is_active !== false)
    .reduce((sum, s) => sum + toBase(s.current_balance, s.currency), 0);

  const receivables = (params.loans || [])
    .filter((l) => l.status !== 'paid')
    .reduce((sum, l) => sum + toBase(l.balance_remaining, l.currency), 0);

  const fixedAssets = (params.properties || [])
    .filter((p) => p.status !== 'sold' && p.status !== 'inactive')
    .reduce((sum, p) => sum + toBase(p.estimated_value, p.currency), 0);

  const totalAssets = Number((liquidSavings + receivables + fixedAssets).toFixed(2));

  let creditCardBalances = 0;
  if (params.creditCards) {
    creditCardBalances = params.creditCards.reduce((sum, card) => {
      const stmt = card.latest_statement;
      if (!stmt) return sum;
      const unpaid = Math.max(0, Number(stmt.billed_amount || 0) - Number(stmt.paid_amount || 0));
      return sum + toBase(unpaid, card.currency);
    }, 0);
  }

  const longTermLiabilities = (params.liabilities || [])
    .filter((l) => l.status === 'active')
    .reduce((sum, l) => sum + toBase(l.current_principal_balance, l.currency), 0);

  const totalLiabilities = Number((creditCardBalances + longTermLiabilities).toFixed(2));
  const netWorth = Number((totalAssets - totalLiabilities).toFixed(2));
  const debtToAssetRatio =
    totalAssets > 0 ? Math.min(100, Math.round((totalLiabilities / totalAssets) * 100)) : 0;

  return {
    liquidSavings: Number(liquidSavings.toFixed(2)),
    receivables: Number(receivables.toFixed(2)),
    fixedAssets: Number(fixedAssets.toFixed(2)),
    totalAssets,
    creditCardBalances: Number(creditCardBalances.toFixed(2)),
    longTermLiabilities: Number(longTermLiabilities.toFixed(2)),
    totalLiabilities,
    netWorth,
    debtToAssetRatio,
  };
}

// ============================================================================
// REDUCING-BALANCE LOAN & MORTGAGE AMORTIZATION ENGINE & DATE RESOLVER
// Re-exported from modular architecture for 100% backward compatibility
// ============================================================================

export {
  clampMonthEndDay,
  formatISODate,
  resolveFirstInstallmentDueDate,
  resolveInstallmentItemStatus,
} from './dateResolver';
export type {
  FirstInstallmentDateParams,
  InstallmentItemStatus,
} from './dateResolver';

export {
  calculateMonthlyAmortizationPayment,
  calculateMonthlyAmortization,
  calculateLiabilityAmortization,
  calculateImpliedInterestRate,
  calculateInstallmentSummary,
  calculateAmortizationSchedule,
  calculateNextAmortizationSplit,
  recomputeLiabilityValues,
} from './amortizationEngine';
export type {
  AmortizationScheduleRow,
  AmortizationSummary,
  RecomputeLiabilityInput,
  RecomputedLiabilityValues,
} from './amortizationEngine';


// ============================================================================
// ASSET VALUATION & STRAIGHT-LINE DEPRECIATION ENGINE (Task 3.2)
// ============================================================================

export interface AssetDepreciationDetails {
  costBasis: number;
  salvageValue: number;
  usefulLifeYears: number;
  elapsedMonths: number;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  currentBookValue: number;
  percentDepreciated: number;
  isFullyDepreciated: boolean;
}

/**
 * Standard commercial straight-line depreciation formula:
 * Annual Depr = (Cost - Salvage) / Useful Life
 * Monthly Depr = Annual Depr / 12
 * Accumulated Depr = Monthly Depr * Elapsed Months (capped at Cost - Salvage)
 * Current Book Value = Cost - Accumulated Depr (floored at Salvage)
 */
export function calculateStraightLineDepreciation(params: {
  purchasePrice: number;
  purchaseDate: string | Date;
  salvageValue?: number;
  usefulLifeYears?: number;
  asOfDate?: string | Date;
}): AssetDepreciationDetails {
  const cost = Math.max(0, Number(params.purchasePrice || 0));
  const salvage =
    params.salvageValue !== undefined
      ? Math.max(0, Number(params.salvageValue))
      : Number((cost * 0.1).toFixed(2)); // Default 10% salvage value
  const lifeYears = Math.max(1, Number(params.usefulLifeYears || 5)); // Default 5 years for vehicles

  if (cost <= 0) {
    return {
      costBasis: 0,
      salvageValue: 0,
      usefulLifeYears: lifeYears,
      elapsedMonths: 0,
      monthlyDepreciation: 0,
      accumulatedDepreciation: 0,
      currentBookValue: 0,
      percentDepreciated: 0,
      isFullyDepreciated: false,
    };
  }

  const pDate = new Date(params.purchaseDate);
  const asOf = params.asOfDate ? new Date(params.asOfDate) : new Date();

  let elapsedMonths = 0;
  if (!isNaN(pDate.getTime()) && asOf >= pDate) {
    const yearDiff = asOf.getFullYear() - pDate.getFullYear();
    const monthDiff = asOf.getMonth() - pDate.getMonth();
    elapsedMonths = Math.max(0, yearDiff * 12 + monthDiff);
  }

  const totalDepreciableAmount = Math.max(0, cost - salvage);
  const totalMonths = lifeYears * 12;
  const monthlyDepreciation = Number((totalDepreciableAmount / totalMonths).toFixed(2));

  const accumulatedDepreciation = Number(
    Math.min(totalDepreciableAmount, monthlyDepreciation * elapsedMonths).toFixed(2)
  );
  const currentBookValue = Number(Math.max(salvage, cost - accumulatedDepreciation).toFixed(2));
  const percentDepreciated =
    totalDepreciableAmount > 0
      ? Math.min(100, Math.round((accumulatedDepreciation / totalDepreciableAmount) * 100))
      : 100;
  const isFullyDepreciated = currentBookValue <= salvage || elapsedMonths >= totalMonths;

  return {
    costBasis: cost,
    salvageValue: salvage,
    usefulLifeYears: lifeYears,
    elapsedMonths,
    monthlyDepreciation,
    accumulatedDepreciation,
    currentBookValue,
    percentDepreciated,
    isFullyDepreciated,
  };
}


