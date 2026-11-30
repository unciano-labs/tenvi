/**
 * Date Resolver & Centralized Utilities (Phase 2)
 * Handles month-end date clamping, card statement cycle calculations,
 * dynamic N-day payment terms, banking-day weekend adjustments,
 * and relative installment status resolution.
 */

export type DueDateMode = 'fixed_day' | 'days_after_statement';

export interface CardDueScheduleConfig {
  statementDay: number;
  dueDay?: number | null;
  dueDateMode?: DueDateMode | null;
  paymentDueDays?: number | null;
  shiftWeekendDueDate?: boolean | null;
}

export interface ResolvedDueDateResult {
  /** Final due date as YYYY-MM-DD (shifted to Monday if weekend shift applies) */
  dueDate: string;
  /** Unadjusted due date before weekend shift as YYYY-MM-DD */
  rawDueDate: string;
  /** UTC midnight Date of final due date */
  dueDateObj: Date;
  /** UTC midnight Date of raw due date */
  rawDueDateObj: Date;
  /** True if Saturday (+2d) or Sunday (+1d) was moved to next banking day (Monday) */
  wasShiftedFromWeekend: boolean;
  /** Raw day of week (0 = Sunday, 6 = Saturday) */
  rawDayOfWeek: number;
}

/**
 * Clamps target day to the actual number of days in the given month and year.
 * Handles February 28/29 (leap years) and 30-day months safely.
 */
export function clampMonthEndDay(year: number, month: number, targetDay: number): number {
  const maxDays = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Math.min(Math.max(1, targetDay), maxDays);
}

/**
 * Format a Date object into a standard ISO YYYY-MM-DD date string using local calendar components.
 */
export function formatISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Format a UTC-normalized Date object into YYYY-MM-DD.
 */
export function formatISODateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Shift a UTC calendar date to the next banking day (Monday) if it lands on Saturday or Sunday.
 * Saturday (6) -> +2 days (Monday)
 * Sunday (0)   -> +1 day  (Monday)
 */
export function shiftToNextBankingDayUTC(
  year: number,
  month0: number,
  day: number,
  enabled = true
): {
  rawDateObj: Date;
  dateObj: Date;
  wasShifted: boolean;
  rawDayOfWeek: number;
} {
  const rawDateObj = new Date(Date.UTC(year, month0, day));
  const rawDayOfWeek = rawDateObj.getUTCDay();

  if (!enabled) {
    return {
      rawDateObj,
      dateObj: rawDateObj,
      wasShifted: false,
      rawDayOfWeek,
    };
  }

  let shiftDays = 0;
  if (rawDayOfWeek === 6) shiftDays = 2; // Saturday -> Monday
  else if (rawDayOfWeek === 0) shiftDays = 1; // Sunday -> Monday

  const dateObj =
    shiftDays > 0
      ? new Date(Date.UTC(year, month0, day + shiftDays))
      : rawDateObj;

  return {
    rawDateObj,
    dateObj,
    wasShifted: shiftDays > 0,
    rawDayOfWeek,
  };
}

/**
 * Compute a representative nominal day-of-month (1-31) for legacy fallback & SQL ordering
 * when a card is configured in dynamic `days_after_statement` mode.
 */
export function resolveRepresentativeDueDay(
  statementDay: number,
  paymentDueDays: number
): number {
  const safeStmt = Math.max(1, Math.min(31, Math.round(statementDay || 15)));
  const safeOffset = Math.max(1, Math.min(60, Math.round(paymentDueDays || 20)));
  return ((safeStmt + safeOffset - 1) % 30) + 1;
}

/**
 * Resolve the exact payment due date for a specific statement cutoff cycle (cutoffYear, cutoffMonth0).
 * Supports both:
 *  - `days_after_statement`: cutoffDate + N payment days
 *  - `fixed_day`: fixed calendar dueDay (in cutoff month if dueDay > cutoffDay, else next month)
 * Applies Saturday/Sunday -> Monday banking-day shifting when `shiftWeekendDueDate !== false`.
 */
export function resolveCycleDueDate(
  cutoffYear: number,
  cutoffMonth0: number,
  config: CardDueScheduleConfig
): ResolvedDueDateResult {
  const safeStmtDay = Math.max(1, Math.min(31, Number(config.statementDay) || 15));
  const clampedCutoffDay = clampMonthEndDay(cutoffYear, cutoffMonth0, safeStmtDay);

  const isDynamicMode =
    config.dueDateMode === 'days_after_statement' &&
    config.paymentDueDays !== null &&
    config.paymentDueDays !== undefined &&
    Number(config.paymentDueDays) > 0;

  let rawDateObj: Date;

  if (isDynamicMode) {
    const offsetDays = Math.max(1, Math.min(60, Math.round(Number(config.paymentDueDays))));
    rawDateObj = new Date(Date.UTC(cutoffYear, cutoffMonth0, clampedCutoffDay + offsetDays));
  } else {
    const safeDueDay = Math.max(1, Math.min(31, Number(config.dueDay) || 5));
    let dueYear = cutoffYear;
    let dueMonth0 = cutoffMonth0;
    if (safeDueDay <= clampedCutoffDay) {
      dueMonth0 += 1;
      if (dueMonth0 > 11) {
        dueMonth0 = 0;
        dueYear += 1;
      }
    }
    const clampedDueDay = clampMonthEndDay(dueYear, dueMonth0, safeDueDay);
    rawDateObj = new Date(Date.UTC(dueYear, dueMonth0, clampedDueDay));
  }

  const shouldShift = config.shiftWeekendDueDate !== false;
  const shifted = shiftToNextBankingDayUTC(
    rawDateObj.getUTCFullYear(),
    rawDateObj.getUTCMonth(),
    rawDateObj.getUTCDate(),
    shouldShift
  );

  return {
    dueDate: formatISODateUTC(shifted.dateObj),
    rawDueDate: formatISODateUTC(shifted.rawDateObj),
    dueDateObj: shifted.dateObj,
    rawDueDateObj: shifted.rawDateObj,
    wasShiftedFromWeekend: shifted.wasShifted,
    rawDayOfWeek: shifted.rawDayOfWeek,
  };
}

export interface FirstInstallmentDateParams {
  transactionDate: string;
  dueDay: number;
  statementDay?: number | null;
  dueDateMode?: DueDateMode | null;
  paymentDueDays?: number | null;
  shiftWeekendDueDate?: boolean | null;
  startMonthOffset?: number | null;
  explicitFirstPaymentDate?: string | null;
}

/**
 * Resolve the exact first installment due date taking into account:
 * - Credit card statement cutoff cycles (including dynamic N days + weekend shift)
 * - Due date inheritance
 * - Buy Now Pay Later (BNPL) start month overrides
 * - Clamping for month ends
 */
export function resolveFirstInstallmentDueDate(params: FirstInstallmentDateParams): string {
  const {
    transactionDate,
    dueDay,
    statementDay,
    dueDateMode,
    paymentDueDays,
    shiftWeekendDueDate,
    explicitFirstPaymentDate,
  } = params;

  if (explicitFirstPaymentDate && explicitFirstPaymentDate.trim()) {
    const clean = explicitFirstPaymentDate.trim();
    const parts = clean.split('-').map(Number);
    const y = parts[0];
    const m = parts[1] - 1; // 0-indexed
    if (statementDay && dueDateMode === 'days_after_statement' && paymentDueDays) {
      const resolved = resolveCycleDueDate(y, m, {
        statementDay,
        dueDay,
        dueDateMode,
        paymentDueDays,
        shiftWeekendDueDate: shiftWeekendDueDate ?? true,
      });
      return resolved.dueDate;
    }
    const clamped = clampMonthEndDay(y, m, dueDay);
    if (shiftWeekendDueDate) {
      const shifted = shiftToNextBankingDayUTC(y, m, clamped, true);
      return formatISODateUTC(shifted.dateObj);
    }
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
  }

  const txStr = transactionDate || new Date().toISOString().split('T')[0];
  const txParts = txStr.split('-').map(Number);
  const txYear = txParts[0];
  const txMonth = txParts[1] - 1; // 0-indexed
  const txDay = txParts[2];

  // If card statement day is provided (Credit Card):
  if (statementDay) {
    let stmtMonth = txMonth;
    let stmtYear = txYear;
    const currentClampedStmt = clampMonthEndDay(stmtYear, stmtMonth, statementDay);
    if (txDay > currentClampedStmt) {
      stmtMonth += 1;
      if (stmtMonth > 11) {
        stmtMonth = 0;
        stmtYear += 1;
      }
    }

    const resolved = resolveCycleDueDate(stmtYear, stmtMonth, {
      statementDay,
      dueDay,
      dueDateMode,
      paymentDueDays,
      shiftWeekendDueDate: shiftWeekendDueDate ?? false,
    });
    return resolved.dueDate;
  }

  // Standard loan
  let targetMonth = txMonth;
  let targetYear = txYear;
  if (txDay > dueDay) {
    targetMonth += 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear += 1;
    }
  }
  const clampedDay = clampMonthEndDay(targetYear, targetMonth, dueDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export type InstallmentItemStatus = 'paid' | 'overdue' | 'upcoming';

/**
 * Returns the relative status of an installment item based on whether
 * it has been marked as paid and its due date relative to today / asOfDate.
 */
export function resolveInstallmentItemStatus(
  dueDate: string,
  isPaid?: boolean,
  asOfDate?: string
): InstallmentItemStatus {
  if (isPaid) return 'paid';
  const todayStr = asOfDate || new Date().toISOString().split('T')[0];
  if (dueDate < todayStr) return 'overdue';
  return 'upcoming';
}
