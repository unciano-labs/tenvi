/**
 * Pure Property Calendar Helpers
 * Handles Sunday-Saturday month calendar grid generation, monthly income/expense summaries,
 * date range expansion, and multi-date batch transaction payload building.
 */

import {
  Liability,
  PropertyCalendarEvent,
  RemittanceProvider,
  Transaction,
} from '@/types';
import { calculateSplitShares } from './calculations';
import { calculateAmortizationSchedule } from './amortizationEngine';

export interface CalendarLedgerItem {
  id: string;
  kind: 'income' | 'expense' | 'advance' | 'transfer';
  title: string;
  categoryName?: string;
  amount: number;
  occurredOn: string; // YYYY-MM-DD
  paymentMethod: string;
  isAdvance?: boolean;
  status?: string;
  loanId?: string;
  txId?: string;
  liabilityId?: string;
}

export interface CalendarGridCell {
  date: string; // YYYY-MM-DD
  day: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  dayOfWeek: number; // 0 = Sun .. 6 = Sat
}

export interface DayLedgerSummary {
  date: string;
  incomeTotal: number;
  expenseTotal: number;
  items: CalendarLedgerItem[];
  events: PropertyCalendarEvent[];
}

export interface MonthlyPropertySummary {
  yearMonth: string;
  totalIncome: number;
  incomeCount: number;
  totalSpent: number;
  expenseCount: number;
  netCashFlow: number;
  codingDaysCount: number;
  maintenanceDaysCount: number;
  monthItems: CalendarLedgerItem[];
  monthEvents: PropertyCalendarEvent[];
  byDate: Record<string, DayLedgerSummary>;
}

export type MultiDateAmountMode = 'same_per_day' | 'split_range' | 'single_lump_sum' | 'each_day';

export interface ParsedLinkedDates {
  linkedDates: string[];
  cleanTitle: string;
  isContiguous: boolean;
  rangeLabel: string;
}

export interface WeekSpanSegment {
  item: CalendarLedgerItem;
  cleanTitle: string;
  rangeLabel: string;
  linkedDates: string[];
  startCol: number; // 0..6
  endCol: number; // 0..6
  lane: number; // 0..N
  continuesLeft: boolean;
  continuesRight: boolean;
}

export interface LinkedDateChip {
  item: CalendarLedgerItem;
  cleanTitle: string;
  rangeLabel: string;
  linkedDates: string[];
}

export interface CalendarSpanLayout {
  weeks: CalendarGridCell[][];
  weekSegments: WeekSpanSegment[][];
  weekLaneCounts: number[];
  nonContiguousByDate: Record<string, LinkedDateChip[]>;
  connectedItemIdsByDate: Record<string, Set<string>>;
  linkedMetaByItemId: Record<string, ParsedLinkedDates>;
}

export interface BatchTransactionEntryInput {
  date: string;
  amount: number;
  note?: string | null;
}

export interface BuildBatchTransactionsParams {
  kind: 'income' | 'expense';
  mode: MultiDateAmountMode;
  dates: string[];
  singleAmount?: number;
  perDayEntries?: BatchTransactionEntryInput[];
  sharedNote?: string | null;
  categoryId?: string | null;
  paymentMethod: string;
  creditCardId?: string | null;
  propertyId: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatUTCDateISO(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function parseYearMonth(yearMonth: string): { year: number; month0: number } {
  const parts = (yearMonth || '').split('-').map(Number);
  if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1]) && parts[1] >= 1 && parts[1] <= 12) {
    return { year: parts[0], month0: parts[1] - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), month0: now.getMonth() };
}

/**
 * Shift a YYYY-MM string forward or backward by deltaMonths.
 */
export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const { year, month0 } = parseYearMonth(yearMonth);
  const shifted = new Date(Date.UTC(year, month0 + deltaMonths, 1));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}`;
}

/**
 * Generate Sunday-Saturday 7-column calendar cells for a given YYYY-MM month.
 */
export function getMonthCalendarGrid(yearMonth: string, todayStr?: string): CalendarGridCell[] {
  const { year, month0 } = parseYearMonth(yearMonth);
  const firstDay = new Date(Date.UTC(year, month0, 1));
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0));

  const startDow = firstDay.getUTCDay(); // 0 = Sunday
  const daysInMonth = lastDay.getUTCDate();
  const totalCells = Math.ceil((startDow + daysInMonth) / 7) * 7;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dayOffset = i - startDow + 1;
    const cellDate = new Date(Date.UTC(year, month0, dayOffset));
    const dateISO = formatUTCDateISO(cellDate);
    cells.push({
      date: dateISO,
      day: cellDate.getUTCDate(),
      isCurrentMonth: cellDate.getUTCMonth() === month0 && cellDate.getUTCFullYear() === year,
      isToday: Boolean(todayStr && dateISO === todayStr),
      dayOfWeek: cellDate.getUTCDay(),
    });
  }
  return cells;
}

/**
 * Expand an inclusive date range (startDate..endDate) into sorted YYYY-MM-DD strings.
 * Safely capped at 90 days to prevent runaway batch creations.
 */
export function expandDateRange(startDate: string, endDate: string, maxDays = 90): string[] {
  if (!startDate || !endDate) return [];
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  if ([sy, sm, sd, ey, em, ed].some(isNaN)) return [];

  let startMs = Date.UTC(sy, sm - 1, sd);
  let endMs = Date.UTC(ey, em - 1, ed);
  if (endMs < startMs) {
    const tmp = startMs;
    startMs = endMs;
    endMs = tmp;
  }

  const dates: string[] = [];
  const oneDay = 24 * 60 * 60 * 1000;
  for (let ms = startMs; ms <= endMs && dates.length < maxDays; ms += oneDay) {
    dates.push(formatUTCDateISO(new Date(ms)));
  }
  return dates;
}

/**
 * Filter ledger items by month ('YYYY-MM') or return all when monthFilter === 'all'.
 */
export function filterLedgerItemsByMonth<T extends { occurredOn: string }>(
  items: T[],
  monthFilter: string
): T[] {
  if (!monthFilter || monthFilter === 'all') return items;
  return items.filter((item) => (item.occurredOn || '').startsWith(monthFilter));
}

/**
 * Aggregate income, expenses, and coding/maintenance schedule events for a given YYYY-MM month.
 */
export function aggregatePropertyMonthLedger(
  items: CalendarLedgerItem[],
  events: PropertyCalendarEvent[],
  yearMonth: string
): MonthlyPropertySummary {
  const monthItems = (items || []).filter((item) =>
    (item.occurredOn || '').startsWith(yearMonth)
  );
  const monthEvents = (events || []).filter(
    (ev) => !ev.deleted_at && (ev.event_date || '').startsWith(yearMonth)
  );

  let totalIncomeCents = 0;
  let incomeCount = 0;
  let totalSpentCents = 0;
  let expenseCount = 0;

  const byDate: Record<string, DayLedgerSummary> = {};

  const ensureDay = (date: string): DayLedgerSummary => {
    if (!byDate[date]) {
      byDate[date] = {
        date,
        incomeTotal: 0,
        expenseTotal: 0,
        items: [],
        events: [],
      };
    }
    return byDate[date];
  };

  for (const item of monthItems) {
    const dayKey = item.occurredOn.slice(0, 10);
    const dayEntry = ensureDay(dayKey);
    dayEntry.items.push(item);

    const amtCents = Math.round(Number(item.amount || 0) * 100);
    if (item.kind === 'income') {
      totalIncomeCents += amtCents;
      incomeCount += 1;
      dayEntry.incomeTotal = Number(((Math.round(dayEntry.incomeTotal * 100) + amtCents) / 100).toFixed(2));
    } else if (item.kind === 'expense' || item.kind === 'advance' || item.kind === 'transfer') {
      totalSpentCents += amtCents;
      expenseCount += 1;
      dayEntry.expenseTotal = Number(((Math.round(dayEntry.expenseTotal * 100) + amtCents) / 100).toFixed(2));
    }
  }

  const codingDates = new Set<string>();
  const maintenanceDates = new Set<string>();

  for (const ev of monthEvents) {
    const dayKey = ev.event_date.slice(0, 10);
    const dayEntry = ensureDay(dayKey);
    dayEntry.events.push(ev);
    if (ev.event_type === 'coding') codingDates.add(dayKey);
    if (ev.event_type === 'maintenance') maintenanceDates.add(dayKey);
  }

  const totalIncome = Number((totalIncomeCents / 100).toFixed(2));
  const totalSpent = Number((totalSpentCents / 100).toFixed(2));
  const netCashFlow = Number(((totalIncomeCents - totalSpentCents) / 100).toFixed(2));

  return {
    yearMonth,
    totalIncome,
    incomeCount,
    totalSpent,
    expenseCount,
    netCashFlow,
    codingDaysCount: codingDates.size,
    maintenanceDaysCount: maintenanceDates.size,
    monthItems,
    monthEvents,
    byDate,
  };
}

/**
 * Build batch transaction payloads for multi-date or date-range property logging.
 */
export function buildBatchPropertyTransactions(params: BuildBatchTransactionsParams) {
  const sortedDates = Array.from(new Set(params.dates)).sort();
  const baseFields = {
    kind: params.kind,
    categoryId: params.categoryId || null,
    paymentMethod: params.paymentMethod,
    creditCardId: params.paymentMethod === 'credit_card' ? params.creditCardId || null : null,
    propertyId: params.propertyId,
  };

  if (sortedDates.length === 0) return [];

  if (params.mode === 'each_day') {
    const entryMap = new Map(
      (params.perDayEntries || []).map((e) => [e.date, e])
    );
    return sortedDates
      .map((date) => {
        const entry = entryMap.get(date);
        const amt = Number(entry?.amount || 0);
        if (!amt || amt <= 0) return null;
        return {
          ...baseFields,
          amount: Number(amt.toFixed(2)),
          occurredOn: date,
          note: (entry?.note ?? params.sharedNote)?.trim() || null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }

  const singleAmt = Number(params.singleAmount || 0);
  if (!singleAmt || singleAmt <= 0) return [];

  if (params.mode === 'single_lump_sum') {
    const start = sortedDates[0];
    const end = sortedDates[sortedDates.length - 1];
    const trimmedNote = params.sharedNote?.trim() || '';

    let rangeTag: string;
    if (sortedDates.length === 1) {
      rangeTag = start;
    } else if (areDatesContiguous(sortedDates)) {
      rangeTag = `${start} to ${end}`;
    } else {
      const joinedDates = sortedDates.join(', ');
      // Respect transactionSchema 300-char limit for notes
      rangeTag = joinedDates.length <= 240 ? joinedDates : `${start} to ${end}`;
    }

    let note: string;
    if (sortedDates.length === 1) {
      note = trimmedNote || `Date: ${start}`;
    } else if (areDatesContiguous(sortedDates) || rangeTag.includes(' to ')) {
      note = trimmedNote ? `${trimmedNote} (${rangeTag})` : `Date range: ${rangeTag}`;
    } else {
      note = trimmedNote ? `${trimmedNote} (${rangeTag})` : `Dates: ${rangeTag}`;
    }

    if (note.length > 300) {
      const tagSuffix = ` (${rangeTag})`;
      const maxNoteLen = Math.max(0, 300 - tagSuffix.length);
      note = maxNoteLen > 0 && trimmedNote
        ? `${trimmedNote.slice(0, maxNoteLen).trim()}${tagSuffix}`
        : `Dates: ${rangeTag}`.slice(0, 300);
    }

    return [
      {
        ...baseFields,
        amount: Number(singleAmt.toFixed(2)),
        occurredOn: start,
        note,
      },
    ];
  }

  if (params.mode === 'split_range') {
    const shares = calculateSplitShares(singleAmt, sortedDates.length);
    return sortedDates.map((date, idx) => ({
      ...baseFields,
      amount: shares[idx],
      occurredOn: date,
      note: params.sharedNote?.trim() || null,
    }));
  }

  // Default: 'same_per_day'
  return sortedDates.map((date) => ({
    ...baseFields,
    amount: Number(singleAmt.toFixed(2)),
    occurredOn: date,
    note: params.sharedNote?.trim() || null,
  }));
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function isoToUtcMs(iso: string): number | null {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const [y, m, d] = parts;
  return Date.UTC(y, m - 1, d);
}

/**
 * Check whether sorted YYYY-MM-DD dates form an unbroken consecutive daily sequence.
 */
export function areDatesContiguous(dates: string[]): boolean {
  const uniqueSorted = Array.from(new Set(dates)).sort();
  if (uniqueSorted.length <= 1) return true;
  for (let i = 1; i < uniqueSorted.length; i++) {
    const prevMs = isoToUtcMs(uniqueSorted[i - 1]);
    const currMs = isoToUtcMs(uniqueSorted[i]);
    if (prevMs === null || currMs === null) return false;
    if (currMs - prevMs !== ONE_DAY_MS) return false;
  }
  return true;
}

function formatShortMonthDay(iso: string): string {
  const ms = isoToUtcMs(iso);
  if (ms === null) return iso;
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatCompactRangeLabel(dates: string[], isContiguous: boolean): string {
  if (dates.length === 0) return '';
  if (dates.length === 1) return formatShortMonthDay(dates[0]);
  if (isContiguous) {
    return `${formatShortMonthDay(dates[0])} – ${formatShortMonthDay(dates[dates.length - 1])}`;
  }
  if (dates.length <= 3) {
    return dates.map(formatShortMonthDay).join(', ');
  }
  return `${formatShortMonthDay(dates[0])} + ${dates.length - 1} more`;
}

/**
 * Parse a consolidated single-amount entry's covered dates from its title/note.
 * Supports contiguous "(YYYY-MM-DD to YYYY-MM-DD)" / "Date range: YYYY-MM-DD to YYYY-MM-DD"
 * as well as comma-separated "(YYYY-MM-DD, YYYY-MM-DD)" / "Dates: ...".
 */
export function parseSingleAmountDates(
  title: string,
  occurredOn?: string
): ParsedLinkedDates | null {
  if (!title) return null;

  // 1. Contiguous range pattern: "Rent (2026-12-01 to 2026-12-05)" or "Date range: 2026-12-01 to 2026-12-05"
  const rangeParenMatch = title.match(/^(.*?)\s*\((\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\)\s*$/);
  const rangePrefixMatch = title.match(/^Date range:\s*(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})\s*$/);

  if (rangeParenMatch || rangePrefixMatch) {
    const start = rangeParenMatch ? rangeParenMatch[2] : rangePrefixMatch![1];
    const end = rangeParenMatch ? rangeParenMatch[3] : rangePrefixMatch![2];
    const linkedDates = expandDateRange(start, end);
    if (linkedDates.length >= 2) {
      const rawPrefix = rangeParenMatch ? rangeParenMatch[1].trim() : '';
      return {
        linkedDates,
        cleanTitle: rawPrefix || 'Range Entry',
        isContiguous: true,
        rangeLabel: formatCompactRangeLabel(linkedDates, true),
      };
    }
  }

  // 2. Comma-separated multi-date pattern: "Note (2026-12-01, 2026-12-04)" or "Dates: 2026-12-01, 2026-12-04"
  const listParenMatch = title.match(/^(.*?)\s*\((\d{4}-\d{2}-\d{2}(?:\s*,\s*\d{4}-\d{2}-\d{2})+)\)\s*$/);
  const listPrefixMatch = title.match(/^Dates:\s*(\d{4}-\d{2}-\d{2}(?:\s*,\s*\d{4}-\d{2}-\d{2})+)\s*$/);

  if (listParenMatch || listPrefixMatch) {
    const rawList = listParenMatch ? listParenMatch[2] : listPrefixMatch![1];
    const extracted = Array.from(
      new Set(
        rawList
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
      )
    ).sort();

    if (occurredOn && /^\d{4}-\d{2}-\d{2}$/.test(occurredOn) && !extracted.includes(occurredOn)) {
      extracted.unshift(occurredOn);
      extracted.sort();
    }

    if (extracted.length >= 2) {
      const contiguous = areDatesContiguous(extracted);
      const rawPrefix = listParenMatch ? listParenMatch[1].trim() : '';
      return {
        linkedDates: extracted,
        cleanTitle: rawPrefix || 'Linked Dates Entry',
        isContiguous: contiguous,
        rangeLabel: formatCompactRangeLabel(extracted, contiguous),
      };
    }
  }

  return null;
}

/**
 * Group calendar grid cells into 7-day Sunday-Saturday week rows and compute
 * connected multi-date horizontal span bars (for contiguous ranges) and linked date chips
 * (for non-contiguous multi-date single-amount entries).
 */
export function buildCalendarSpanLayout(
  items: CalendarLedgerItem[],
  cells: CalendarGridCell[]
): CalendarSpanLayout {
  const weeks: CalendarGridCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }

  const weekSegments: WeekSpanSegment[][] = weeks.map(() => []);
  const nonContiguousByDate: Record<string, LinkedDateChip[]> = {};
  const connectedItemIdsByDate: Record<string, Set<string>> = {};
  const linkedMetaByItemId: Record<string, ParsedLinkedDates> = {};

  if (cells.length === 0) {
    return {
      weeks,
      weekSegments,
      weekLaneCounts: [],
      nonContiguousByDate,
      connectedItemIdsByDate,
      linkedMetaByItemId,
    };
  }

  const gridStart = cells[0].date;
  const gridEnd = cells[cells.length - 1].date;
  const visibleDateSet = new Set(cells.map((c) => c.date));

  const markConnectedDate = (date: string, itemId: string) => {
    if (!connectedItemIdsByDate[date]) {
      connectedItemIdsByDate[date] = new Set();
    }
    connectedItemIdsByDate[date].add(itemId);
  };

  interface SpanEntry {
    item: CalendarLedgerItem;
    parsed: ParsedLinkedDates;
    start: string;
    end: string;
  }

  const contiguousSpans: SpanEntry[] = [];

  for (const item of items || []) {
    const parsed = parseSingleAmountDates(item.title, item.occurredOn);
    if (!parsed || parsed.linkedDates.length < 2) continue;

    linkedMetaByItemId[item.id] = parsed;

    for (const d of parsed.linkedDates) {
      if (visibleDateSet.has(d)) {
        markConnectedDate(d, item.id);
      }
    }

    if (parsed.isContiguous) {
      const start = parsed.linkedDates[0];
      const end = parsed.linkedDates[parsed.linkedDates.length - 1];
      if (end >= gridStart && start <= gridEnd) {
        contiguousSpans.push({ item, parsed, start, end });
      }
    } else {
      for (const d of parsed.linkedDates) {
        if (!visibleDateSet.has(d)) continue;
        if (!nonContiguousByDate[d]) {
          nonContiguousByDate[d] = [];
        }
        nonContiguousByDate[d].push({
          item,
          cleanTitle: parsed.cleanTitle,
          rangeLabel: parsed.rangeLabel,
          linkedDates: parsed.linkedDates,
        });
      }
    }
  }

  // Sort spans deterministically: earlier start first, longer duration first
  contiguousSpans.sort((a, b) => {
    if (a.start !== b.start) return a.start.localeCompare(b.start);
    return b.end.localeCompare(a.end);
  });

  // Track occupied columns per lane inside each week
  const weekLaneUsage: Array<Array<Array<[number, number]>>> = weeks.map(() => []);

  for (const span of contiguousSpans) {
    weeks.forEach((week, weekIdx) => {
      if (week.length < 7) return;
      const weekStart = week[0].date;
      const weekEnd = week[6].date;
      if (span.end < weekStart || span.start > weekEnd) return;

      const clampedStart = span.start > weekStart ? span.start : weekStart;
      const clampedEnd = span.end < weekEnd ? span.end : weekEnd;

      const startCol = week.findIndex((c) => c.date === clampedStart);
      const endCol = week.findIndex((c) => c.date === clampedEnd);
      if (startCol === -1 || endCol === -1) return;

      // Greedy lane assignment
      const lanes = weekLaneUsage[weekIdx];
      let assignedLane = 0;
      while (true) {
        if (!lanes[assignedLane]) {
          lanes[assignedLane] = [];
        }
        const overlaps = lanes[assignedLane].some(
          ([s, e]) => !(endCol < s || startCol > e)
        );
        if (!overlaps) {
          lanes[assignedLane].push([startCol, endCol]);
          break;
        }
        assignedLane++;
      }

      weekSegments[weekIdx].push({
        item: span.item,
        cleanTitle: span.parsed.cleanTitle,
        rangeLabel: span.parsed.rangeLabel,
        linkedDates: span.parsed.linkedDates,
        startCol,
        endCol,
        lane: assignedLane,
        continuesLeft: span.start < weekStart,
        continuesRight: span.end > weekEnd,
      });
    });
  }

  const weekLaneCounts = weekLaneUsage.map((lanes) => lanes.length);

  return {
    weeks,
    weekSegments,
    weekLaneCounts,
    nonContiguousByDate,
    connectedItemIdsByDate,
    linkedMetaByItemId,
  };
}

/**
 * Normalizes GrabPay / GCash Reference Numbers by stripping whitespace and punctuation.
 */
export function normalizeReferenceNumber(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (cleaned.length < 4) return null;
  return cleaned;
}

/**
 * Formats transaction note cleanly so single-date and multi-date boundary logs
 * render natively inside PropertyLedgerCalendar (including connected span bars).
 */
export function buildRemittanceTransactionNote(params: {
  provider: RemittanceProvider;
  referenceNumber?: string | null;
  coveredDates: string[];
  driverNote?: string | null;
}): string {
  const sortedDates = Array.from(new Set(params.coveredDates)).sort();
  const providerLabel =
    params.provider === 'grabpay'
      ? 'GrabPay'
      : params.provider === 'gcash'
      ? 'GCash'
      : params.provider === 'maya'
      ? 'Maya'
      : 'Payment';

  const normRef = normalizeReferenceNumber(params.referenceNumber);
  const refSuffix = normRef ? ` • Ref ••${normRef.slice(-6)}` : '';
  const extra = params.driverNote?.trim() ? ` — ${params.driverNote.trim()}` : '';
  const baseTitle = `${providerLabel} Boundary${refSuffix}${extra}`;

  if (sortedDates.length <= 1) {
    return baseTitle.slice(0, 300);
  }

  const tag = areDatesContiguous(sortedDates)
    ? `${sortedDates[0]} to ${sortedDates[sortedDates.length - 1]}`
    : sortedDates.join(', ');

  const rangeSuffix = ` (${tag.length <= 220 ? tag : `${sortedDates[0]} to ${sortedDates[sortedDates.length - 1]}`})`;
  const maxPrefixLen = Math.max(20, 300 - rangeSuffix.length);
  return `${baseTitle.slice(0, maxPrefixLen).trim()}${rangeSuffix}`.slice(0, 300);
}

/**
 * Deterministic note prefix linking a bili_transactions row to a specific
 * amortization schedule installment (used across all liability types).
 */
export function buildLiabilityInstallmentNoteTag(
  liabilityName: string,
  installmentNumber: number
): string {
  return `${liabilityName} — Installment #${installmentNumber}`;
}

export interface LiabilityInstallmentTxPayload {
  installmentNumber: number;
  property_id: string;
  amount: number;
  kind: 'transfer' | 'expense';
  payment_method: 'cash' | 'bank_transfer';
  credit_card_id: null;
  savings_id: null;
  occurred_on: string;
  note: string;
  part: 'principal' | 'interest';
}

/**
 * Builds transaction payloads for paid installments of ANY liability amortization schedule
 * (mortgage, auto_loan, personal_loan, business_loan, student_loan, credit_card_installment, other)
 * when linked to a property/asset.
 */
export function buildPaidInstallmentTxPayloads(
  liability: Pick<
    Liability,
    | 'id'
    | 'name'
    | 'property_id'
    | 'original_principal'
    | 'current_principal_balance'
    | 'annual_interest_rate'
    | 'interest_rate_type'
    | 'interest_rate'
    | 'term_months'
    | 'monthly_payment'
    | 'is_amortization_overridden'
    | 'due_day'
    | 'start_date'
    | 'first_payment_date'
    | 'paid_installment_numbers'
    | 'savings_id'
  >,
  onlyInstallmentNumbers?: number[]
): LiabilityInstallmentTxPayload[] {
  if (!liability.property_id || Number(liability.term_months || 0) <= 0) {
    return [];
  }

  const paidSet = new Set(
    onlyInstallmentNumbers ??
      (Array.isArray(liability.paid_installment_numbers)
        ? liability.paid_installment_numbers
        : [])
  );
  if (paidSet.size === 0) return [];

  const rateType = liability.interest_rate_type || 'annual';
  const rateValue =
    liability.interest_rate !== undefined && liability.interest_rate !== null
      ? Number(liability.interest_rate)
      : Number(liability.annual_interest_rate || 0);

  const schedule = calculateAmortizationSchedule({
    principal: Number(
      liability.original_principal || liability.current_principal_balance || 0
    ),
    annualInterestRate: Number(liability.annual_interest_rate || 0),
    termMonths: Number(liability.term_months),
    startDate: liability.start_date || undefined,
    monthlyDueDay: liability.due_day || 15,
    rateType,
    interestRate: rateValue,
    monthlyPayment: Number(liability.monthly_payment || 0),
    isAmortizationOverridden: Boolean(liability.is_amortization_overridden),
    firstPaymentDate: liability.first_payment_date || null,
    paidInstallmentNumbers: Array.from(paidSet),
  });

  const paymentMethod: 'cash' | 'bank_transfer' = liability.savings_id
    ? 'bank_transfer'
    : 'cash';
  const payloads: LiabilityInstallmentTxPayload[] = [];

  for (const row of schedule.schedule) {
    if (!paidSet.has(row.installmentNumber)) continue;
    const tag = buildLiabilityInstallmentNoteTag(
      liability.name,
      row.installmentNumber
    );

    if (row.principalAmount > 0) {
      payloads.push({
        installmentNumber: row.installmentNumber,
        property_id: liability.property_id,
        amount: row.principalAmount,
        kind: 'transfer',
        payment_method: paymentMethod,
        credit_card_id: null,
        savings_id: null,
        occurred_on: row.dueDate,
        note: row.interestAmount > 0 ? `${tag} (Principal)` : tag,
        part: 'principal',
      });
    }

    if (row.interestAmount > 0) {
      payloads.push({
        installmentNumber: row.installmentNumber,
        property_id: liability.property_id,
        amount: row.interestAmount,
        kind: 'expense',
        payment_method: paymentMethod,
        credit_card_id: null,
        savings_id: null,
        occurred_on: row.dueDate,
        note: `${tag} (Interest)`,
        part: 'interest',
      });
    }
  }

  return payloads;
}

/**
 * Derives synthetic Transaction entries for any pre-existing paid installments
 * in liability amortization schedules that don't yet have a persisted row in bili_transactions.
 * Ensures all asset-linked schedules (mortgage, auto loan, personal loan, etc.) show in ledger data.
 */
export function deriveMissingPaidInstallmentTransactions(
  liabilities: Liability[],
  existingTransactions: Transaction[]
): Transaction[] {
  if (!liabilities || liabilities.length === 0) return [];

  const derived: Transaction[] = [];

  for (const lib of liabilities) {
    if (
      !lib.property_id ||
      Number(lib.term_months || 0) <= 0 ||
      !Array.isArray(lib.paid_installment_numbers) ||
      lib.paid_installment_numbers.length === 0
    ) {
      continue;
    }

    const payloads = buildPaidInstallmentTxPayloads(lib);
    if (payloads.length === 0) continue;

    const propTxs = existingTransactions.filter(
      (t) => t.property_id === lib.property_id
    );

    // Group payloads by installmentNumber so a matched installment skips both principal & interest
    const matchedInstallments = new Set<number>();
    for (const p of payloads) {
      if (matchedInstallments.has(p.installmentNumber)) continue;
      const tag = buildLiabilityInstallmentNoteTag(lib.name, p.installmentNumber);
      const alreadySynced = propTxs.some((t) => {
        const note = (t.note || '').trim();
        if (note.startsWith(tag)) return true;
        if (
          t.occurred_on?.slice(0, 10) === p.occurred_on &&
          note === `Payment for ${lib.name}`
        ) {
          return true;
        }
        return false;
      });
      if (alreadySynced) {
        matchedInstallments.add(p.installmentNumber);
      }
    }

    for (const p of payloads) {
      if (matchedInstallments.has(p.installmentNumber)) continue;
      derived.push({
        id: `amort-${lib.id}-${p.installmentNumber}-${p.part}`,
        website_id: lib.website_id,
        user_id: lib.user_id,
        kind: p.kind,
        amount: p.amount,
        category_id: null,
        category: null,
        payment_method: p.payment_method,
        credit_card_id: null,
        credit_card: null,
        savings_id: null,
        transfer_to_savings_id: null,
        property_id: p.property_id,
        occurred_on: p.occurred_on,
        note: p.note,
        created_at: lib.created_at || new Date().toISOString(),
      });
    }
  }

  return derived;
}

export interface ExistingSyncedInstallmentTx {
  id: string;
  amount: number | string;
  occurred_on: string;
  kind: string;
  payment_method: string;
  note?: string | null;
}

export interface SyncedInstallmentDiff {
  toInsert: LiabilityInstallmentTxPayload[];
  toUpdate: Array<{ id: string; payload: LiabilityInstallmentTxPayload }>;
  toSoftDeleteIds: string[];
}

/**
 * Reconciles persisted asset-linked installment transactions against the latest
 * recomputed schedule payloads when a liability is created or edited.
 */
export function diffSyncedLiabilityInstallmentTransactions(params: {
  liabilityName: string;
  previousLiabilityName?: string | null;
  expectedPayloads: LiabilityInstallmentTxPayload[];
  existingTransactions: ExistingSyncedInstallmentTx[];
}): SyncedInstallmentDiff {
  const { liabilityName, previousLiabilityName, expectedPayloads, existingTransactions } = params;
  const currentPrefix = `${liabilityName} — Installment #`;
  const previousPrefix =
    previousLiabilityName && previousLiabilityName !== liabilityName
      ? `${previousLiabilityName} — Installment #`
      : null;

  const matchingExisting = (existingTransactions || []).filter((tx) => {
    const note = tx.note || '';
    return note.startsWith(currentPrefix) || (previousPrefix ? note.startsWith(previousPrefix) : false);
  });

  const usedTxIds = new Set<string>();
  const toInsert: LiabilityInstallmentTxPayload[] = [];
  const toUpdate: Array<{ id: string; payload: LiabilityInstallmentTxPayload }> = [];

  for (const payload of expectedPayloads) {
    const oldTag = previousLiabilityName
      ? buildLiabilityInstallmentNoteTag(previousLiabilityName, payload.installmentNumber)
      : null;
    const oldNote =
      oldTag && payload.note.startsWith(buildLiabilityInstallmentNoteTag(liabilityName, payload.installmentNumber))
        ? oldTag + payload.note.slice(buildLiabilityInstallmentNoteTag(liabilityName, payload.installmentNumber).length)
        : null;

    const match =
      matchingExisting.find((tx) => !usedTxIds.has(tx.id) && (tx.note || '') === payload.note) ||
      (oldNote
        ? matchingExisting.find((tx) => !usedTxIds.has(tx.id) && (tx.note || '') === oldNote)
        : undefined);

    if (!match) {
      toInsert.push(payload);
      continue;
    }

    usedTxIds.add(match.id);
    const sameAmount = Math.abs(Number(match.amount || 0) - payload.amount) < 0.005;
    const sameDate = (match.occurred_on || '').slice(0, 10) === payload.occurred_on;
    const sameKind = match.kind === payload.kind;
    const sameMethod = match.payment_method === payload.payment_method;
    const sameNote = (match.note || '') === payload.note;

    if (!sameAmount || !sameDate || !sameKind || !sameMethod || !sameNote) {
      toUpdate.push({ id: match.id, payload });
    }
  }

  const toSoftDeleteIds = matchingExisting
    .filter((tx) => !usedTxIds.has(tx.id))
    .map((tx) => tx.id);

  return { toInsert, toUpdate, toSoftDeleteIds };
}
