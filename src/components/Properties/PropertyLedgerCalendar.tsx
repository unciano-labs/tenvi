'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  Wrench,
  Plus,
  Trash2,
  Calendar as CalendarIcon,
  CheckSquare,
  ArrowDownRight,
  ArrowUpRight,
  HandCoins,
  ExternalLink,
  X,
  Link2,
  Edit2,
  Receipt,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Property,
  PropertyCalendarEvent,
  PropertyCalendarEventType,
  PropertyRemittance,
} from '@/types';
import { formatMoney, formatDate } from '@/lib/finance/calculations';
import {
  getMonthCalendarGrid,
  aggregatePropertyMonthLedger,
  buildCalendarSpanLayout,
  type CalendarLedgerItem,
} from '@/lib/finance/propertyCalendar';
import { deletePropertyCalendarEventAction } from '@/app/actions/propertyCalendar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

interface PropertyLedgerCalendarProps {
  property: Property;
  yearMonth: string; // YYYY-MM
  todayStr: string; // YYYY-MM-DD
  items: CalendarLedgerItem[];
  calendarEvents: PropertyCalendarEvent[];
  onLogTransactions: (kind: 'income' | 'expense', dates: string[]) => void;
  onSetCalendarEvents: (dates: string[], defaultType?: PropertyCalendarEventType) => void;
  onDeleteTransaction: (txId: string) => void;
  onEditTransaction?: (txId: string) => void;
  onDeleteCalendarEvent?: (eventId: string) => void;
  onEditCalendarEvent?: (event: PropertyCalendarEvent) => void;
  remittanceByTxId?: Record<string, PropertyRemittance>;
  onInspectRemittance?: (remittance: PropertyRemittance) => void;
  onOpenLiabilitySchedule?: (liabilityId: string) => void;
  deletingTxId?: string | null;
  onEventDeleted?: () => void;
}

function formatCompactPeso(val: number): string {
  if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
  if (val >= 1000) return `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k`;
  return String(Math.round(val));
}

export function PropertyLedgerCalendar({
  property,
  yearMonth,
  todayStr,
  items,
  calendarEvents,
  onLogTransactions,
  onSetCalendarEvents,
  onDeleteTransaction,
  onEditTransaction,
  onDeleteCalendarEvent,
  onEditCalendarEvent,
  remittanceByTxId,
  onInspectRemittance,
  onOpenLiabilitySchedule,
  deletingTxId,
  onEventDeleted,
}: PropertyLedgerCalendarProps) {
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    todayStr.startsWith(yearMonth) ? todayStr : `${yearMonth}-01`
  );
  const [isMultiSelect, setIsMultiSelect] = useState(false);
  const [multiDates, setMultiDates] = useState<string[]>([]);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);

  const cells = useMemo(
    () => getMonthCalendarGrid(yearMonth, todayStr),
    [yearMonth, todayStr]
  );

  const summary = useMemo(
    () => aggregatePropertyMonthLedger(items, calendarEvents, yearMonth),
    [items, calendarEvents, yearMonth]
  );

  const spanLayout = useMemo(
    () => buildCalendarSpanLayout(items, cells),
    [items, cells]
  );

  // Per-cell daily totals excluding connected multi-day entries (which render as span bars or linked chips)
  const standaloneTotalsByDate = useMemo(() => {
    const totals: Record<string, { incomeTotal: number; expenseTotal: number }> = {};
    for (const [dateKey, daySummary] of Object.entries(summary.byDate)) {
      let incCents = 0;
      let expCents = 0;
      for (const item of daySummary.items) {
        if (spanLayout.linkedMetaByItemId[item.id]) continue;
        const cents = Math.round(Number(item.amount || 0) * 100);
        if (item.kind === 'income') {
          incCents += cents;
        } else if (item.kind === 'expense' || item.kind === 'advance' || item.kind === 'transfer') {
          expCents += cents;
        }
      }
      totals[dateKey] = {
        incomeTotal: Number((incCents / 100).toFixed(2)),
        expenseTotal: Number((expCents / 100).toFixed(2)),
      };
    }
    return totals;
  }, [summary.byDate, spanLayout.linkedMetaByItemId]);

  // Keep selectedDate synchronized when month changes
  React.useEffect(() => {
    setSelectedDate((prev) => {
      if (prev.startsWith(yearMonth)) return prev;
      return todayStr.startsWith(yearMonth) ? todayStr : `${yearMonth}-01`;
    });
  }, [yearMonth, todayStr]);

  const activeDaySummary = summary.byDate[selectedDate] || {
    date: selectedDate,
    incomeTotal: 0,
    expenseTotal: 0,
    items: [],
    events: [],
  };

  // Multi-day connected items logged on an earlier date whose range/set covers selectedDate
  const connectedCoveringItems = useMemo(() => {
    const covered: CalendarLedgerItem[] = [];
    const seenIds = new Set(activeDaySummary.items.map((i) => i.id));
    for (const item of items) {
      if (seenIds.has(item.id)) continue;
      const meta = spanLayout.linkedMetaByItemId[item.id];
      if (meta && meta.linkedDates.includes(selectedDate)) {
        covered.push(item);
        seenIds.add(item.id);
      }
    }
    return covered;
  }, [items, activeDaySummary.items, spanLayout.linkedMetaByItemId, selectedDate]);

  const combinedDayItems = useMemo(
    () => [...activeDaySummary.items, ...connectedCoveringItems],
    [activeDaySummary.items, connectedCoveringItems]
  );

  // Fast lookup of every ledger item & calendar event covering each visible date (for hover tooltips)
  const cellHoverDetailsByDate = useMemo(() => {
    const visibleDates = new Set(cells.map((c) => c.date));
    const map: Record<
      string,
      { items: CalendarLedgerItem[]; events: PropertyCalendarEvent[] }
    > = {};

    const ensure = (d: string) => {
      if (!map[d]) map[d] = { items: [], events: [] };
      return map[d];
    };

    for (const item of items) {
      const baseDate = (item.occurredOn || '').slice(0, 10);
      if (visibleDates.has(baseDate)) {
        ensure(baseDate).items.push(item);
      }
      const meta = spanLayout.linkedMetaByItemId[item.id];
      if (meta) {
        for (const d of meta.linkedDates) {
          if (d !== baseDate && visibleDates.has(d)) {
            ensure(d).items.push(item);
          }
        }
      }
    }

    for (const ev of calendarEvents) {
      if (ev.deleted_at) continue;
      const d = (ev.event_date || '').slice(0, 10);
      if (visibleDates.has(d)) {
        ensure(d).events.push(ev);
      }
    }

    return map;
  }, [cells, items, calendarEvents, spanLayout.linkedMetaByItemId]);

  const handleCellClick = (dateISO: string) => {
    if (isMultiSelect) {
      setMultiDates((prev) =>
        prev.includes(dateISO)
          ? prev.filter((d) => d !== dateISO)
          : [...prev, dateISO].sort()
      );
    } else {
      setSelectedDate(dateISO);
    }
  };

  const handleToggleMultiMode = () => {
    if (isMultiSelect) {
      setIsMultiSelect(false);
      setMultiDates([]);
    } else {
      setIsMultiSelect(true);
      setMultiDates(selectedDate ? [selectedDate] : []);
    }
  };

  const handleSelectWeekdaysInMonth = () => {
    const weekdays = cells
      .filter((c) => c.isCurrentMonth && c.dayOfWeek >= 1 && c.dayOfWeek <= 5)
      .map((c) => c.date);
    setMultiDates(weekdays);
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (onDeleteCalendarEvent) {
      onDeleteCalendarEvent(eventId);
      return;
    }

    setDeletingEventId(eventId);
    const res = await deletePropertyCalendarEventAction(eventId, property.id);
    setDeletingEventId(null);

    if (!res.success) {
      toast.error(res.error || 'Failed to delete schedule marker.');
      return;
    }
    toast.success('Schedule marker removed.');
    onEventDeleted?.();
  };

  const activeDayDateObj = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(Date.UTC(y, m - 1, d));
  }, [selectedDate]);

  return (
    <TooltipProvider delay={150}>
      <div className="space-y-5 min-w-0">
      {/* 1. Selected Month Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-success-soft space-y-1 min-w-0">
          <span className="text-2xs font-bold uppercase tracking-wide text-success block truncate">
            Income Generated
          </span>
          <span className="num text-xl sm:text-2xl font-extrabold text-foreground block truncate">
            +{formatMoney(summary.totalIncome)}
          </span>
          <span className="text-xs text-muted-foreground block">
            <strong className="num text-foreground">{summary.incomeCount}</strong> income entr{summary.incomeCount === 1 ? 'y' : 'ies'}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-danger-soft space-y-1 min-w-0">
          <span className="text-2xs font-bold uppercase tracking-wide text-danger block truncate">
            Total Spent
          </span>
          <span className="num text-xl sm:text-2xl font-extrabold text-foreground block truncate">
            -{formatMoney(summary.totalSpent)}
          </span>
          <span className="text-xs text-muted-foreground block">
            <strong className="num text-foreground">{summary.expenseCount}</strong> expense entr{summary.expenseCount === 1 ? 'y' : 'ies'}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-muted/60 space-y-1 min-w-0">
          <span className="text-2xs font-bold uppercase tracking-wide text-muted-foreground block truncate">
            Month Net Cash Flow
          </span>
          <span
            className={`num text-xl sm:text-2xl font-extrabold block truncate ${
              summary.netCashFlow >= 0 ? 'text-success' : 'text-danger'
            }`}
          >
            {summary.netCashFlow >= 0 ? '+' : ''}
            {formatMoney(summary.netCashFlow)}
          </span>
          <span className="text-xs text-muted-foreground block">
            {summary.netCashFlow >= 0 ? 'Net surplus' : 'Net deficit'}
          </span>
        </div>

        <div className="p-4 rounded-2xl bg-muted/60 space-y-1.5 min-w-0">
          <span className="text-2xs font-bold uppercase tracking-wide text-muted-foreground block truncate">
            Schedule Markers
          </span>
          <div className="flex items-center gap-2 flex-wrap pt-0.5">
            <Badge variant="warning" className="text-xs font-extrabold gap-1 px-2.5 py-0.5">
              <Ban className="size-3.5" />
              <span className="num">{summary.codingDaysCount}</span> Coding
            </Badge>
            <Badge variant="secondary" className="text-xs font-extrabold gap-1 px-2.5 py-0.5 bg-primary/15 text-primary">
              <Wrench className="size-3.5" />
              <span className="num">{summary.maintenanceDaysCount}</span> Maint
            </Badge>
          </div>
          <span className="text-xs text-muted-foreground block">
            This month&apos;s notes
          </span>
        </div>
      </div>

      {/* 2. Multi-Select & Legend Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={isMultiSelect ? 'default' : 'soft'}
            onClick={handleToggleMultiMode}
            className="rounded-xl gap-1.5 font-semibold"
          >
            <CheckSquare className="size-3.5" />
            {isMultiSelect ? 'Done selecting' : 'Select multiple dates'}
          </Button>

          {isMultiSelect && (
            <Button
              type="button"
              size="sm"
              variant="soft"
              onClick={handleSelectWeekdaysInMonth}
              className="rounded-xl text-xs font-semibold"
            >
              All weekdays (Mon–Fri)
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-2xs font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-emerald-500" />
            Income
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-rose-500" />
            Expense
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-4 h-2 rounded-full bg-emerald-500/35 inline-block" />
            Connected range
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-amber-500" />
            Coding
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-primary" />
            Maintenance
          </span>
        </div>
      </div>

      {/* Multi-Select Floating Action Bar */}
      {isMultiSelect && multiDates.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-primary/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge variant="default" className="font-bold">
              {multiDates.length} date{multiDates.length === 1 ? '' : 's'} selected
            </Badge>
            <button
              type="button"
              onClick={() => setMultiDates([])}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="size-3" />
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xs"
              onClick={() => onLogTransactions('income', multiDates)}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1 min-h-9"
            >
              <Plus className="size-3.5" />
              Log Income
            </Button>
            <Button
              type="button"
              size="xs"
              variant="soft"
              onClick={() => onLogTransactions('expense', multiDates)}
              className="rounded-xl bg-danger-soft text-danger font-bold gap-1 min-h-9"
            >
              <Plus className="size-3.5" />
              Log Expense
            </Button>
            <Button
              type="button"
              size="xs"
              variant="soft"
              onClick={() => onSetCalendarEvents(multiDates, 'coding')}
              className="rounded-xl font-bold gap-1 min-h-9"
            >
              <Wrench className="size-3.5" />
              Coding / Maintenance
            </Button>
          </div>
        </div>
      )}

      {/* 3. Sunday-Saturday Calendar Grid (Week-Row Layout with Connected Multi-Date Bars) */}
      <div className="space-y-1.5 min-w-0">
        {/* Weekday Header Row */}
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
          {WEEKDAYS.map((dayName) => (
            <div
              key={dayName}
              className="py-1.5 text-2xs sm:text-xs font-bold uppercase tracking-wider text-muted-foreground"
            >
              {dayName}
            </div>
          ))}
        </div>

        {/* Week Rows */}
        <div className="space-y-1 sm:space-y-1.5">
          {spanLayout.weeks.map((week, weekIdx) => {
            const weekSegments = spanLayout.weekSegments[weekIdx] || [];
            const weekLaneCount = spanLayout.weekLaneCounts[weekIdx] || 0;

            return (
              <div key={week[0]?.date || weekIdx} className="relative">
                {/* 7-column Interactive Day Cells */}
                <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {week.map((cell) => {
                    const dayData = summary.byDate[cell.date];
                    const standalone = standaloneTotalsByDate[cell.date] || {
                      incomeTotal: 0,
                      expenseTotal: 0,
                    };
                    const hasStandaloneIncome = standalone.incomeTotal > 0;
                    const hasStandaloneExpense = standalone.expenseTotal > 0;
                    const hasTotalIncome = Boolean(dayData && dayData.incomeTotal > 0);
                    const hasTotalExpense = Boolean(dayData && dayData.expenseTotal > 0);
                    const codingEvent = dayData?.events.find((e) => e.event_type === 'coding');
                    const maintEvent = dayData?.events.find((e) => e.event_type === 'maintenance');
                    const linkedChips = spanLayout.nonContiguousByDate[cell.date] || [];
                    const hasConnectedEntry =
                      Boolean(spanLayout.connectedItemIdsByDate[cell.date]?.size) ||
                      linkedChips.length > 0;

                    const isSelected = isMultiSelect
                      ? multiDates.includes(cell.date)
                      : selectedDate === cell.date;

                    const hoverDetails = cellHoverDetailsByDate[cell.date];
                    const hasHoverContent = Boolean(
                      hoverDetails &&
                        (hoverDetails.items.length > 0 || hoverDetails.events.length > 0)
                    );

                    const cellButton = (
                      <button
                        key={cell.date}
                        type="button"
                        onClick={() => handleCellClick(cell.date)}
                        aria-label={`${cell.date}${
                          hasTotalIncome ? `, income ${formatMoney(dayData.incomeTotal)}` : ''
                        }${
                          hasTotalExpense ? `, spent ${formatMoney(dayData.expenseTotal)}` : ''
                        }${hasConnectedEntry ? ', connected multi-date entry' : ''}${
                          codingEvent ? ', coding date' : ''
                        }${maintEvent ? ', maintenance date' : ''}`}
                        className={`no-spring relative flex flex-col justify-between p-1.5 sm:p-2.5 rounded-xl sm:rounded-2xl min-h-16 sm:min-h-26 text-left transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring min-w-0 ${
                          isSelected
                            ? 'bg-primary/12 ring-2 ring-primary'
                            : cell.isCurrentMonth
                            ? 'bg-muted/35 hover:bg-muted/70'
                            : 'bg-muted/15 opacity-55 hover:opacity-80'
                        }`}
                      >
                        {/* Top row: Day number + Schedule markers */}
                        <div className="flex items-center justify-between gap-1 w-full h-5 sm:h-6 shrink-0">
                          <span
                            className={`num text-sm sm:text-base font-extrabold leading-none ${
                              cell.isToday
                                ? 'px-1.5 py-0.5 rounded-full bg-primary text-primary-foreground'
                                : isSelected
                                ? 'text-primary'
                                : 'text-foreground'
                            }`}
                          >
                            {cell.day}
                          </span>

                          {(codingEvent || maintEvent) && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              {codingEvent && (
                                <span
                                  className="inline-flex items-center justify-center rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 size-3.5 sm:size-auto sm:px-1.5 sm:py-0.5 text-[10px] font-bold"
                                >
                                  <Ban className="size-2.5 sm:hidden" />
                                  <span className="hidden sm:inline">Coding</span>
                                </span>
                              )}
                              {maintEvent && (
                                <span
                                  className="inline-flex items-center justify-center rounded-md bg-primary/15 text-primary size-3.5 sm:size-auto sm:px-1.5 sm:py-0.5 text-[10px] font-bold"
                                >
                                  <Wrench className="size-2.5 sm:hidden" />
                                  <span className="hidden sm:inline">Maint</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Reserved track height for connected contiguous span bars overlaid on this week */}
                        {weekLaneCount > 0 && (
                          <div
                            className="space-y-0.5 sm:space-y-1 mt-1 w-full shrink-0"
                            aria-hidden="true"
                          >
                            {Array.from({ length: weekLaneCount }).map((_, laneIdx) => (
                              <div key={laneIdx} className="h-5 sm:h-6.5 w-full" />
                            ))}
                          </div>
                        )}

                        {/* Bottom row: Non-contiguous linked pills + Standalone single-day figures */}
                        <div className="space-y-0.5 w-full mt-auto pt-1 min-w-0">
                          {linkedChips.slice(0, 2).map((chip) => {
                            const isInc = chip.item.kind === 'income';
                            const isAdv = chip.item.kind === 'advance';
                            const sign = isInc ? '+' : '-';
                            return (
                              <div
                                key={`${chip.item.id}-${cell.date}`}
                                className={`flex items-center gap-0.5 px-1 sm:px-1.5 py-0.5 rounded-full text-[10px] sm:text-xs font-extrabold truncate ${
                                  isInc
                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                    : isAdv
                                    ? 'bg-primary/20 text-primary'
                                    : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                                }`}
                              >
                                <Link2 className="size-2.5 sm:size-3 shrink-0" />
                                <span className="num truncate">
                                  {sign}₱{formatCompactPeso(chip.item.amount)}
                                </span>
                              </div>
                            );
                          })}

                          {(hasStandaloneIncome || hasStandaloneExpense) && (
                            <div className="flex sm:hidden items-center gap-1 pt-0.5">
                              {hasStandaloneIncome && (
                                <span className="size-2.5 rounded-full bg-emerald-500 shrink-0" />
                              )}
                              {hasStandaloneExpense && (
                                <span className="size-2.5 rounded-full bg-rose-500 shrink-0" />
                              )}
                            </div>
                          )}

                          <div className="hidden sm:flex flex-col gap-0.5 min-w-0">
                            {hasStandaloneIncome && (
                              <span className="num text-xs md:text-sm font-extrabold text-success truncate leading-tight">
                                +₱{formatCompactPeso(standalone.incomeTotal)}
                              </span>
                            )}
                            {hasStandaloneExpense && (
                              <span className="num text-xs md:text-sm font-extrabold text-danger truncate leading-tight">
                                -₱{formatCompactPeso(standalone.expenseTotal)}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );

                    if (!hasHoverContent) {
                      return cellButton;
                    }

                    return (
                      <Tooltip key={cell.date}>
                        <TooltipTrigger render={cellButton} />
                        <TooltipContent
                          side="top"
                          className="max-w-xs flex-col items-start gap-1.5 py-2 px-3 rounded-xl shadow-overlay text-left"
                        >
                          <span className="text-[11px] font-bold opacity-80">
                            {formatDate(cell.date)}
                          </span>
                          <div className="space-y-1 w-full">
                            {hoverDetails.items.slice(0, 5).map((item) => {
                              const meta = spanLayout.linkedMetaByItemId[item.id];
                              const label = meta ? meta.cleanTitle : item.title;
                              const sign = item.kind === 'income' ? '+' : '-';
                              return (
                                <div key={`${item.id}-tip`} className="text-xs leading-snug">
                                  <span className="font-bold">
                                    {sign}
                                    {formatMoney(item.amount)}
                                  </span>{' '}
                                  <span className="opacity-90">— {label}</span>
                                  {meta && (
                                    <span className="opacity-70 text-[10px] block">
                                      Connected: {meta.rangeLabel}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                            {hoverDetails.items.length > 5 && (
                              <span className="text-[10px] opacity-75 block">
                                +{hoverDetails.items.length - 5} more entries
                              </span>
                            )}
                            {hoverDetails.events.map((ev) => (
                              <div key={`${ev.id}-tip`} className="text-xs leading-snug">
                                <span className="font-bold capitalize">
                                  {ev.event_type === 'coding' ? 'Coding' : 'Maintenance'}:
                                </span>{' '}
                                <span className="opacity-90">
                                  {ev.note || 'No note added'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    );
                  })}
                </div>

                {/* Connected Multi-Date Span Bars Track (bridges seamlessly across week columns) */}
                {weekSegments.length > 0 && (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-7.5 sm:top-9.5 grid grid-cols-7 gap-x-1 sm:gap-x-1.5 gap-y-0.5 sm:gap-y-1 z-10"
                  >
                    {weekSegments.map((seg) => {
                      const spanCols = seg.endCol - seg.startCol + 1;
                      const isInc = seg.item.kind === 'income';
                      const isAdv = seg.item.kind === 'advance';
                      const sign = isInc ? '+' : '-';

                      const spanBar = (
                        <div
                          onClick={
                            !isMultiSelect
                              ? (e) => {
                                  e.stopPropagation();
                                  setSelectedDate(seg.item.occurredOn.slice(0, 10));
                                }
                              : undefined
                          }
                          style={{
                            gridColumn: `${seg.startCol + 1} / span ${spanCols}`,
                            gridRow: seg.lane + 1,
                          }}
                          className={`${
                            !isMultiSelect ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                          } h-5 sm:h-6.5 flex items-center gap-1 px-1.5 sm:px-2.5 min-w-0 text-[11px] sm:text-xs font-extrabold backdrop-blur-[2px] ${
                            !seg.continuesLeft
                              ? 'ml-1 sm:ml-1.5 rounded-l-full'
                              : 'rounded-l-none'
                          } ${
                            !seg.continuesRight
                              ? 'mr-1 sm:mr-1.5 rounded-r-full'
                              : 'rounded-r-none'
                          } ${
                            isInc
                              ? 'bg-emerald-500/22 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/30'
                              : isAdv
                              ? 'bg-primary/20 text-primary hover:bg-primary/28'
                              : 'bg-rose-500/22 text-rose-800 dark:text-rose-200 hover:bg-rose-500/30'
                          }`}
                        >
                          {seg.continuesLeft && (
                            <span className="text-xs opacity-75 shrink-0">‹</span>
                          )}
                          <Link2 className="size-3 sm:size-3.5 shrink-0 opacity-80" />
                          <span className="num font-extrabold whitespace-nowrap shrink-0">
                            {sign}₱{formatCompactPeso(seg.item.amount)}
                          </span>
                          {spanCols >= 2 && (
                            <span className="hidden sm:inline truncate text-[11px] font-semibold opacity-85">
                              · {seg.cleanTitle}
                            </span>
                          )}
                          {seg.continuesRight && (
                            <span className="text-xs opacity-75 ml-auto shrink-0">›</span>
                          )}
                        </div>
                      );

                      if (isMultiSelect) {
                        return (
                          <React.Fragment key={`${seg.item.id}-w${weekIdx}`}>
                            {spanBar}
                          </React.Fragment>
                        );
                      }

                      return (
                        <Tooltip key={`${seg.item.id}-w${weekIdx}`}>
                          <TooltipTrigger render={spanBar} />
                          <TooltipContent
                            side="top"
                            className="max-w-xs flex-col items-start gap-1 py-2 px-3 rounded-xl shadow-overlay text-left"
                          >
                            <span className="text-xs font-bold leading-snug">
                              {seg.cleanTitle}
                            </span>
                            <span className="text-[11px] opacity-90">
                              <strong className="num">
                                {sign}
                                {formatMoney(seg.item.amount)}
                              </strong>{' '}
                              • {seg.rangeLabel} ({seg.linkedDates.length} days)
                            </span>
                            <span className="text-[10px] opacity-75">
                              {seg.item.categoryName ? `${seg.item.categoryName} • ` : ''}
                              {seg.item.paymentMethod.replace('_', ' ')} • Click to view or edit
                            </span>
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Selected Day Detail Panel (when not multi-selecting) */}
      {!isMultiSelect && (
        <div className="rounded-2xl bg-muted/40 p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <CalendarIcon className="size-4 text-primary shrink-0" />
                <h4 className="text-sm sm:text-base font-bold text-foreground">
                  {activeDayDateObj
                    ? activeDayDateObj.toLocaleDateString('en-US', {
                        weekday: 'long',
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        timeZone: 'UTC',
                      })
                    : selectedDate}
                </h4>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Income:{' '}
                <strong className="num text-sm sm:text-base font-extrabold text-success">
                  +{formatMoney(activeDaySummary.incomeTotal)}
                </strong>{' '}
                • Spent:{' '}
                <strong className="num text-sm sm:text-base font-extrabold text-danger">
                  -{formatMoney(activeDaySummary.expenseTotal)}
                </strong>
                {connectedCoveringItems.length > 0 && (
                  <span className="text-primary font-semibold ml-1.5">
                    • {connectedCoveringItems.length} multi-day connected
                  </span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                onClick={() => onLogTransactions('income', [selectedDate])}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1 min-h-9"
              >
                <Plus className="size-3.5" />
                Log Income
              </Button>
              <Button
                type="button"
                size="xs"
                variant="soft"
                onClick={() => onLogTransactions('expense', [selectedDate])}
                className="rounded-xl bg-danger-soft text-danger font-bold gap-1 min-h-9"
              >
                <Plus className="size-3.5" />
                Log Expense
              </Button>
              <Button
                type="button"
                size="xs"
                variant="soft"
                onClick={() => onSetCalendarEvents([selectedDate], 'coding')}
                className="rounded-xl font-bold gap-1 min-h-9"
              >
                <Wrench className="size-3.5" />
                Coding / Maint
              </Button>
            </div>
          </div>

          {/* Day Schedule Markers (Coding / Maintenance) */}
          {activeDaySummary.events.length > 0 && (
            <div className="space-y-2">
              {activeDaySummary.events.map((ev) => (
                <div
                  key={ev.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl ${
                    ev.event_type === 'coding'
                      ? 'bg-amber-500/10'
                      : 'bg-primary/10'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`size-8 rounded-lg flex items-center justify-center shrink-0 ${
                        ev.event_type === 'coding'
                          ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          : 'bg-primary/20 text-primary'
                      }`}
                    >
                      {ev.event_type === 'coding' ? (
                        <Ban className="size-4" />
                      ) : (
                        <Wrench className="size-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-foreground block capitalize">
                        {ev.event_type === 'coding' ? 'Coding Date' : 'Maintenance Date'}
                      </span>
                      <span className="text-xs text-muted-foreground block truncate">
                        {ev.note || 'No note added'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onEditCalendarEvent && (
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => onEditCalendarEvent(ev)}
                        className="rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer shrink-0"
                        title="Edit schedule note"
                      >
                        <Edit2 className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => handleDeleteEvent(ev.id)}
                      disabled={deletingEventId === ev.id}
                      className="rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
                      title="Remove schedule marker"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Day Transactions List (includes direct items + connected multi-day entries covering selectedDate) */}
          {combinedDayItems.length === 0 && activeDaySummary.events.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              No transactions or schedule notes recorded for {formatDate(selectedDate)}. Tap an action above to log one.
            </p>
          ) : (
            <div className="space-y-2">
              {combinedDayItems.map((item) => {
                const linkedMeta = spanLayout.linkedMetaByItemId[item.id];
                const isCarriedFromStartDate =
                  Boolean(linkedMeta) && item.occurredOn.slice(0, 10) !== selectedDate;
                const linkedRemit = item.txId ? remittanceByTxId?.[item.txId] : undefined;

                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-card shadow-2xs min-w-0"
                  >
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <div className="flex items-center gap-3 min-w-0 flex-1 cursor-default" />
                        }
                      >
                        <div
                          className={`size-8 rounded-lg flex items-center justify-center shrink-0 ${
                            item.kind === 'income'
                              ? 'bg-success-soft text-success'
                              : item.kind === 'advance'
                              ? 'bg-primary/10 text-primary'
                              : 'bg-danger-soft text-danger'
                          }`}
                        >
                          {item.kind === 'income' ? (
                            <ArrowDownRight className="size-4" />
                          ) : item.kind === 'advance' ? (
                            <HandCoins className="size-4" />
                          ) : (
                            <ArrowUpRight className="size-4" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                              {linkedMeta ? linkedMeta.cleanTitle : item.title}
                            </p>
                            {linkedMeta && (
                              <Badge variant="secondary" className="text-[10px] font-semibold gap-1 px-1.5 py-0">
                                <Link2 className="size-2.5" />
                                {linkedMeta.rangeLabel} ({linkedMeta.linkedDates.length}d)
                              </Badge>
                            )}
                          </div>
                          <p className="text-2xs text-muted-foreground truncate">
                            {item.categoryName ? `${item.categoryName} • ` : ''}
                            {item.paymentMethod.replace('_', ' ')}
                            {isCarriedFromStartDate && ` • Single amount logged ${formatDate(item.occurredOn)}`}
                          </p>
                        </div>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="max-w-xs flex-col items-start gap-1 py-2 px-3 rounded-xl shadow-overlay text-left"
                      >
                        <span className="text-xs font-bold leading-snug">
                          {linkedMeta ? linkedMeta.cleanTitle : item.title}
                        </span>
                        <span className="text-[11px] opacity-90">
                          {item.kind === 'income' ? '+' : '-'}
                          {formatMoney(item.amount)} • {formatDate(item.occurredOn)}
                          {linkedMeta ? ` (${linkedMeta.rangeLabel})` : ''}
                        </span>
                        <span className="text-[10px] opacity-75">
                          {item.categoryName ? `${item.categoryName} • ` : ''}
                          {item.paymentMethod.replace('_', ' ')}
                        </span>
                      </TooltipContent>
                    </Tooltip>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {linkedRemit && onInspectRemittance && (
                        <button
                          type="button"
                          onClick={() => onInspectRemittance(linkedRemit)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                            linkedRemit.verification_status === 'verified'
                              ? 'bg-success-soft text-success hover:bg-emerald-500/20'
                              : linkedRemit.flag_reasons.length > 0
                              ? 'bg-warning-soft text-warning-soft-foreground hover:bg-amber-500/25'
                              : 'bg-primary/12 text-primary hover:bg-primary/20'
                          }`}
                          title="Inspect uploaded receipt screenshot"
                        >
                          {linkedRemit.verification_status === 'verified' ? (
                            <>
                              <CheckCircle2 className="size-3" />
                              <span className="hidden sm:inline">Verified</span>
                            </>
                          ) : linkedRemit.flag_reasons.length > 0 ? (
                            <>
                              <AlertTriangle className="size-3" />
                              <span className="hidden sm:inline">Flagged</span>
                            </>
                          ) : (
                            <>
                              <Receipt className="size-3" />
                              <span className="hidden sm:inline">Verify</span>
                            </>
                          )}
                        </button>
                      )}

                      <span
                        className={`num text-sm sm:text-base font-extrabold whitespace-nowrap mr-1 ${
                          item.kind === 'income' ? 'text-success' : 'text-foreground'
                        }`}
                      >
                        {item.kind === 'income' ? '+' : '-'}
                        {formatMoney(item.amount)}
                      </span>

                      {item.isAdvance && item.loanId ? (
                        <Link
                          href={`/dashboard/loans/${item.loanId}`}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                          title="View Loan Details"
                        >
                          <ExternalLink className="size-3.5" />
                        </Link>
                      ) : item.txId ? (
                        <>
                          {onEditTransaction && (
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              onClick={() => onEditTransaction(item.txId!)}
                              className="rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                              title="Edit Entry"
                            >
                              <Edit2 className="size-3.5" />
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => onDeleteTransaction(item.txId!)}
                            disabled={deletingTxId === item.txId}
                            className="rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                            title="Delete Transaction"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </>
                      ) : item.liabilityId && onOpenLiabilitySchedule ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="soft"
                          onClick={() => onOpenLiabilitySchedule(item.liabilityId!)}
                          className="rounded-lg text-2xs font-semibold h-7 px-2"
                          title="Open Amortization Schedule"
                        >
                          Schedule
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      </div>
    </TooltipProvider>
  );
}
