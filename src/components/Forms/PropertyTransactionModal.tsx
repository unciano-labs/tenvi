'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  createTransactionAction,
  createBatchTransactionsAction,
  updateTransactionAction,
} from '@/app/actions/transactions';
import { toast } from 'sonner';
import {
  PlusCircle,
  MinusCircle,
  Loader2,
  CreditCard as CreditCardIcon,
  Calendar as CalendarIcon,
  X,
  Plus,
} from 'lucide-react';
import { Property, Category, CreditCard, Transaction } from '@/types';
import { PAYMENT_METHODS } from '@/lib/constants';
import { formatMoney } from '@/lib/finance/calculations';
import {
  expandDateRange,
  buildBatchPropertyTransactions,
  parseSingleAmountDates,
  type MultiDateAmountMode,
} from '@/lib/finance/propertyCalendar';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogBody,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Badge } from '@/components/ui/badge';

export interface OptimisticTxDraft {
  tempId: string;
  payload: {
    kind: 'income' | 'expense';
    amount: number;
    categoryId: string | null;
    paymentMethod: string;
    creditCardId: string | null;
    propertyId: string;
    occurredOn: string;
    note: string | null;
  };
}

export interface OptimisticTxCallbacks {
  onSuccess: (savedIds: string[]) => void;
  onError: () => void;
}

interface PropertyTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  properties: Property[];
  defaultPropertyId?: string;
  defaultKind?: 'income' | 'expense';
  initialDates?: string[];
  categories: Category[];
  creditCards?: CreditCard[];
  editingTransaction?: Transaction | null;
  onOptimisticSubmit?: (drafts: OptimisticTxDraft[]) => OptimisticTxCallbacks;
  onOptimisticUpdate?: (
    transactionId: string,
    payload: OptimisticTxDraft['payload']
  ) => {
    onSuccess: () => void;
    onError: () => void;
  };
}

export function PropertyTransactionModal({
  isOpen,
  onClose,
  properties,
  defaultPropertyId,
  defaultKind = 'income',
  initialDates,
  categories,
  creditCards = [],
  editingTransaction = null,
  onOptimisticSubmit,
  onOptimisticUpdate,
}: PropertyTransactionModalProps) {
  const isEditing = Boolean(editingTransaction);
  const [kind, setKind] = useState<'income' | 'expense'>(defaultKind);
  const [propertyId, setPropertyId] = useState<string>(
    defaultPropertyId || (properties[0]?.id ?? '')
  );

  // Date selection modes
  const [isMultiDateMode, setIsMultiDateMode] = useState(false);
  const [occurredOn, setOccurredOn] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [addSingleDateInput, setAddSingleDateInput] = useState('');

  // Multi-date amount mode
  const [amountMode, setAmountMode] = useState<MultiDateAmountMode>('same_per_day');
  const [amount, setAmount] = useState('');
  const [perDayInputs, setPerDayInputs] = useState<
    Record<string, { amount: string; note: string }>
  >({});

  const [categoryId, setCategoryId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>('cash');
  const [creditCardId, setCreditCardId] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Track open state transition to prevent resetting on typing
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      if (editingTransaction) {
        const editKind =
          editingTransaction.kind === 'income' ? 'income' : 'expense';
        setKind(editKind);
        setPropertyId(
          editingTransaction.property_id ||
            defaultPropertyId ||
            (properties[0]?.id ?? '')
        );
        setAmount(String(editingTransaction.amount ?? ''));
        setCategoryId(editingTransaction.category_id || '');
        setPaymentMethod(editingTransaction.payment_method || 'cash');
        setCreditCardId(editingTransaction.credit_card_id || '');
        setPerDayInputs({});

        const linked = parseSingleAmountDates(
          editingTransaction.note || '',
          editingTransaction.occurred_on
        );
        if (linked && linked.linkedDates.length > 1) {
          setIsMultiDateMode(true);
          setAmountMode('single_lump_sum');
          setSelectedDates(linked.linkedDates);
          setOccurredOn(linked.linkedDates[0]);
          setRangeStart(linked.linkedDates[0]);
          setRangeEnd(linked.linkedDates[linked.linkedDates.length - 1]);
          setNote(
            linked.cleanTitle === 'Range Entry' ||
              linked.cleanTitle === 'Linked Dates Entry'
              ? ''
              : linked.cleanTitle
          );
        } else {
          const txDate = editingTransaction.occurred_on.slice(0, 10);
          setIsMultiDateMode(false);
          setAmountMode('same_per_day');
          setOccurredOn(txDate);
          setSelectedDates([txDate]);
          setRangeStart(txDate);
          setRangeEnd(txDate);
          setNote(editingTransaction.note || '');
        }
        setAddSingleDateInput('');
      } else {
        const today = new Date().toISOString().split('T')[0];
        const seedDates =
          initialDates && initialDates.length > 0
            ? Array.from(new Set(initialDates)).sort()
            : [today];

        setKind(defaultKind);
        if (defaultPropertyId) {
          setPropertyId(defaultPropertyId);
        } else if (properties.length > 0 && !propertyId) {
          setPropertyId(properties[0].id);
        }
        setAmount('');
        setNote('');
        setCategoryId('');
        setPaymentMethod('cash');
        setCreditCardId('');
        setPerDayInputs({});
        setAmountMode('same_per_day');

        if (seedDates.length > 1) {
          setIsMultiDateMode(true);
          setSelectedDates(seedDates);
          setOccurredOn(seedDates[0]);
          setRangeStart(seedDates[0]);
          setRangeEnd(seedDates[seedDates.length - 1]);
        } else {
          setIsMultiDateMode(false);
          setOccurredOn(seedDates[0]);
          setSelectedDates([seedDates[0]]);
          setRangeStart(seedDates[0]);
          setRangeEnd(seedDates[0]);
        }
        setAddSingleDateInput('');
      }
    }
    prevOpenRef.current = isOpen;
  }, [
    isOpen,
    editingTransaction,
    defaultKind,
    defaultPropertyId,
    initialDates,
    properties,
    propertyId,
  ]);

  const filteredCategories = categories.filter((c) => c.kind === kind);
  const selectedProperty = properties.find((p) => p.id === propertyId);

  // Quick preset shortcuts for fast 1-click entries
  const handleQuickPreset = (presetNote: string, presetAmount?: number) => {
    setNote(presetNote);
    if (presetAmount) {
      setAmount(String(presetAmount));
      if (isMultiDateMode && amountMode === 'each_day') {
        setPerDayInputs((prev) => {
          const next = { ...prev };
          selectedDates.forEach((d) => {
            next[d] = {
              amount: next[d]?.amount || String(presetAmount),
              note: next[d]?.note || presetNote,
            };
          });
          return next;
        });
      }
    }
  };

  const handleToggleMultiDate = (multi: boolean) => {
    setIsMultiDateMode(multi);
    if (multi && isEditing) {
      setAmountMode('single_lump_sum');
    }
    if (multi && selectedDates.length === 0) {
      const base = occurredOn || new Date().toISOString().split('T')[0];
      setSelectedDates([base]);
      setRangeStart(base);
      setRangeEnd(base);
    } else if (!multi && selectedDates.length > 0) {
      setOccurredOn(selectedDates[0]);
    }
  };

  const handleApplyRange = () => {
    if (!rangeStart || !rangeEnd) {
      toast.error('Please pick both From and To dates.');
      return;
    }
    const expanded = expandDateRange(rangeStart, rangeEnd);
    if (expanded.length === 0) {
      toast.error('Invalid date range.');
      return;
    }
    setSelectedDates(expanded);
  };

  const handleAddSingleDate = () => {
    if (!addSingleDateInput) return;
    setSelectedDates((prev) =>
      Array.from(new Set([...prev, addSingleDateInput])).sort()
    );
    setAddSingleDateInput('');
  };

  const handleRemoveDate = (target: string) => {
    setSelectedDates((prev) => prev.filter((d) => d !== target));
  };

  // Preview batch payloads & total
  const previewPayload = useMemo(() => {
    if (!isMultiDateMode) {
      const val = parseFloat(amount.replace(/,/g, '')) || 0;
      return val > 0
        ? [
            {
              kind,
              amount: val,
              categoryId: categoryId || null,
              paymentMethod,
              creditCardId: paymentMethod === 'credit_card' ? creditCardId || null : null,
              propertyId,
              occurredOn,
              note: note.trim() || null,
            },
          ]
        : [];
    }

    const perDayEntries = selectedDates.map((d) => ({
      date: d,
      amount: parseFloat((perDayInputs[d]?.amount || '').replace(/,/g, '')) || 0,
      note: perDayInputs[d]?.note ?? note,
    }));

    return buildBatchPropertyTransactions({
      kind,
      mode: amountMode,
      dates: selectedDates,
      singleAmount: parseFloat(amount.replace(/,/g, '')) || 0,
      perDayEntries,
      sharedNote: note,
      categoryId,
      paymentMethod,
      creditCardId,
      propertyId,
    });
  }, [
    isMultiDateMode,
    amount,
    kind,
    categoryId,
    paymentMethod,
    creditCardId,
    propertyId,
    occurredOn,
    note,
    selectedDates,
    perDayInputs,
    amountMode,
  ]);

  const previewTotalAmount = useMemo(
    () => previewPayload.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [previewPayload]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!propertyId) {
      toast.error('Please select a property or asset.');
      return;
    }

    if (isMultiDateMode && selectedDates.length === 0) {
      toast.error('Please select at least one date.');
      return;
    }

    if (previewPayload.length === 0) {
      toast.error('Please enter a valid amount greater than zero.');
      return;
    }

    if (isEditing && editingTransaction) {
      const updatedPayload = previewPayload[0];
      if (!updatedPayload) {
        toast.error('Please enter a valid amount greater than zero.');
        return;
      }

      if (onOptimisticUpdate) {
        const callbacks = onOptimisticUpdate(editingTransaction.id, updatedPayload);
        toast.success('Entry updated!');
        onClose();

        if (!editingTransaction.id.startsWith('optimistic-tx-')) {
          void (async () => {
            try {
              const res = await updateTransactionAction(
                editingTransaction.id,
                updatedPayload
              );
              if (res?.error) {
                callbacks.onError();
                toast.error(res.error);
              } else {
                callbacks.onSuccess();
              }
            } catch (err: any) {
              callbacks.onError();
              toast.error(err?.message || 'Failed to update entry. Reverted.');
            }
          })();
        } else {
          callbacks.onSuccess();
        }
        return;
      }

      setIsSubmitting(true);
      const res = await updateTransactionAction(editingTransaction.id, updatedPayload);
      setIsSubmitting(false);

      if (res?.error) {
        toast.error(res.error);
      } else {
        toast.success('Entry updated successfully.');
        onClose();
      }
      return;
    }

    if (onOptimisticSubmit) {
      const drafts: OptimisticTxDraft[] = previewPayload.map((payload, idx) => ({
        tempId: `optimistic-tx-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        payload,
      }));
      const callbacks = onOptimisticSubmit(drafts);

      toast.success(
        drafts.length === 1
          ? kind === 'income'
            ? 'Property revenue logged!'
            : 'Property expense logged!'
          : `Logged ${drafts.length} ${kind} entries (${formatMoney(previewTotalAmount)} total)!`
      );
      onClose();

      // Persist in the background without blocking UI
      void (async () => {
        try {
          if (drafts.length === 1) {
            const res = await createTransactionAction(drafts[0].payload);
            if (res?.error || !res?.id) {
              callbacks.onError();
              toast.error(res?.error || 'Failed to save transaction. Reverted.');
            } else {
              callbacks.onSuccess([res.id]);
            }
          } else {
            const batchRes = await createBatchTransactionsAction(drafts.map((d) => d.payload));
            if (!batchRes.success) {
              callbacks.onError();
              toast.error(
                batchRes.error || batchRes.errors?.[0] || 'Failed to record batch transactions. Reverted.'
              );
            } else {
              callbacks.onSuccess(batchRes.savedIds || []);
            }
          }
        } catch (err: any) {
          callbacks.onError();
          toast.error(err?.message || 'Failed to save transaction. Reverted.');
        }
      })();
      return;
    }

    setIsSubmitting(true);

    if (previewPayload.length === 1) {
      const res = await createTransactionAction(previewPayload[0]);
      setIsSubmitting(false);

      if (res?.error) {
        toast.error(res.error);
      } else {
        toast.success(
          kind === 'income'
            ? 'Property revenue logged successfully!'
            : 'Property expense logged successfully!'
        );
        onClose();
      }
      return;
    }

    const batchRes = await createBatchTransactionsAction(previewPayload);
    setIsSubmitting(false);

    if (!batchRes.success) {
      toast.error(
        batchRes.error || batchRes.errors?.[0] || 'Failed to record batch transactions.'
      );
    } else {
      toast.success(
        `Logged ${batchRes.savedCount} ${kind} entries (${formatMoney(previewTotalAmount)} total)!`
      );
      onClose();
    }
  };

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogContent className="max-w-lg">
        <ResponsiveDialogHeader className="pr-10 sm:pr-12">
          <ResponsiveDialogTitle className="break-words">
            {isEditing
              ? kind === 'income'
                ? 'Edit Asset Income'
                : 'Edit Asset Expense'
              : kind === 'income'
              ? 'Record Asset Income'
              : 'Record Asset Expense'}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {kind === 'income'
              ? 'Log boundary, fares, booking revenue, or tenant rent'
              : 'Log amortization, insurance, repairs, fuel, or PMS'}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody>
          <div className="space-y-4">
            {/* Kind Toggle (Income vs Expense) */}
            <div className="flex p-1.5 rounded-2xl bg-muted">
              <Button
                type="button"
                variant={kind === 'income' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setKind('income')}
                className={`flex-1 rounded-xl gap-1.5 font-bold ${
                  kind === 'income'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-card'
                    : 'text-muted-foreground'
                }`}
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Money In (Income)
              </Button>

              <Button
                type="button"
                variant={kind === 'expense' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setKind('expense')}
                className={`flex-1 rounded-xl gap-1.5 font-bold ${
                  kind === 'expense' ? 'shadow-card' : 'text-muted-foreground'
                }`}
              >
                <MinusCircle className="w-3.5 h-3.5" />
                Money Out (Expense)
              </Button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Target Property Selector */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground">
                  Target property / asset
                </label>
                <select
                  value={propertyId}
                  onChange={(e) => setPropertyId(e.target.value)}
                  required
                  className="w-full min-h-12 h-12 rounded-xl bg-muted px-4 py-2.5 text-sm font-semibold text-foreground outline-none transition-colors duration-(--motion-fast) focus:ring-2 focus:ring-ring"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.identifier ? `(${p.identifier})` : ''} • {p.property_type}
                    </option>
                  ))}
                </select>
              </div>

              {/* Single Date vs Multi-Date / Range Toggle */}
              <div className="space-y-2.5">
                <div className="bg-muted/60 p-1 rounded-xl grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => handleToggleMultiDate(false)}
                    className={`no-spring min-h-10 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      !isMultiDateMode
                        ? 'bg-card text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Single date
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleMultiDate(true)}
                    className={`no-spring min-h-10 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      isMultiDateMode
                        ? 'bg-card text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Multiple dates / range
                  </button>
                </div>

                {!isMultiDateMode ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-foreground">
                        Amount (₱)
                      </label>
                      <MoneyInput
                        required
                        placeholder="0.00"
                        value={amount}
                        onChange={(val) => setAmount(val)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-foreground">
                        Date
                      </label>
                      <Input
                        type="date"
                        required
                        value={occurredOn}
                        onChange={(e) => setOccurredOn(e.target.value)}
                        className="text-base sm:text-sm"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 p-3.5 rounded-2xl bg-muted/40">
                    {/* Date Range & Single Date Adders */}
                    <div className="space-y-2">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <CalendarIcon className="size-3.5 text-muted-foreground" />
                        Selected Dates ({selectedDates.length})
                      </span>

                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                        <div className="space-y-1">
                          <label className="text-2xs font-semibold text-muted-foreground">
                            Range From
                          </label>
                          <Input
                            type="date"
                            value={rangeStart}
                            onChange={(e) => setRangeStart(e.target.value)}
                            className="text-base sm:text-xs h-10"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-2xs font-semibold text-muted-foreground">
                            Range To
                          </label>
                          <Input
                            type="date"
                            value={rangeEnd}
                            onChange={(e) => setRangeEnd(e.target.value)}
                            className="text-base sm:text-xs h-10"
                          />
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="soft"
                          onClick={handleApplyRange}
                          className="h-10 rounded-xl font-semibold"
                        >
                          Apply range
                        </Button>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <Input
                          type="date"
                          value={addSingleDateInput}
                          onChange={(e) => setAddSingleDateInput(e.target.value)}
                          className="text-base sm:text-xs h-9 flex-1"
                          aria-label="Add individual date"
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="soft"
                          onClick={handleAddSingleDate}
                          disabled={!addSingleDateInput}
                          className="h-9 px-3 rounded-xl gap-1"
                        >
                          <Plus className="size-3.5" />
                          Add date
                        </Button>
                      </div>

                      {selectedDates.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
                          {selectedDates.map((d) => (
                            <Badge
                              key={d}
                              variant="secondary"
                              className="gap-1 px-2 py-0.5 text-xs font-semibold"
                            >
                              <span>{d}</span>
                              {selectedDates.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDate(d)}
                                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                                  aria-label={`Remove ${d}`}
                                >
                                  <X className="size-3" />
                                </button>
                              )}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Multi-Date Amount Mode Selector (hidden when editing 1 existing entry -> always single connected entry) */}
                    {isEditing ? (
                      <div className="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground font-medium">
                        Updating as a single connected entry across {selectedDates.length} date
                        {selectedDates.length === 1 ? '' : 's'}.
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <span className="text-xs font-bold text-foreground block">
                          How should amounts apply?
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: 'same_per_day', label: 'Same each day' },
                              { id: 'split_range', label: 'Split on range' },
                              { id: 'single_lump_sum', label: '1 range entry' },
                              { id: 'each_day', label: 'Each day entry' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setAmountMode(opt.id)}
                              className={`no-spring min-h-10 px-2 py-1.5 rounded-xl text-2xs font-bold transition-colors cursor-pointer ${
                                amountMode === opt.id
                                  ? 'bg-primary text-primary-foreground shadow-2xs'
                                  : 'bg-card text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Amount Inputs based on Mode */}
                    {amountMode !== 'each_day' ? (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-foreground block">
                          {amountMode === 'same_per_day'
                            ? `Amount per day (₱) — repeated on ${selectedDates.length} day${selectedDates.length === 1 ? '' : 's'}`
                            : amountMode === 'split_range'
                            ? `Total range amount (₱) — split evenly across ${selectedDates.length} days`
                            : `Single connected amount (₱) — spans ${selectedDates.length} date${selectedDates.length === 1 ? '' : 's'} on calendar`}
                        </label>
                        <MoneyInput
                          required
                          placeholder="0.00"
                          value={amount}
                          onChange={(val) => setAmount(val)}
                        />
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {selectedDates.map((d) => (
                          <div
                            key={d}
                            className="grid grid-cols-[auto_1fr_1fr] gap-2 items-center bg-card p-2 rounded-xl"
                          >
                            <span className="text-xs font-semibold text-foreground num whitespace-nowrap px-1">
                              {d.slice(5)}
                            </span>
                            <MoneyInput
                              placeholder="Amount"
                              value={perDayInputs[d]?.amount ?? amount}
                              onChange={(val) =>
                                setPerDayInputs((prev) => ({
                                  ...prev,
                                  [d]: {
                                    amount: val,
                                    note: prev[d]?.note ?? '',
                                  },
                                }))
                              }
                            />
                            <Input
                              type="text"
                              placeholder="Day note (opt)"
                              value={perDayInputs[d]?.note ?? ''}
                              onChange={(e) =>
                                setPerDayInputs((prev) => ({
                                  ...prev,
                                  [d]: {
                                    amount: prev[d]?.amount ?? amount,
                                    note: e.target.value,
                                  },
                                }))
                              }
                              className="text-base sm:text-xs h-10"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Live Multi-Date Batch Preview */}
                    {previewPayload.length > 0 && (
                      <div className="rounded-xl bg-primary/10 px-3 py-2 flex items-center justify-between text-xs font-semibold text-primary">
                        <span>
                          {previewPayload.length} entr{previewPayload.length === 1 ? 'y' : 'ies'} to save
                        </span>
                        <span className="num font-bold">
                          Total: {formatMoney(previewTotalAmount)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Quick Preset Buttons */}
              {selectedProperty && (
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground block">
                    Quick 1-Click Suggestions:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {kind === 'income' ? (
                      <>
                        {Number(selectedProperty.expected_income_daily || 0) > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="soft"
                            onClick={() =>
                              handleQuickPreset(
                                `Daily Boundary (${selectedProperty.identifier || selectedProperty.name})`,
                                Number(selectedProperty.expected_income_daily)
                              )
                            }
                            className="text-xs text-success"
                          >
                            + Daily Boundary (₱{selectedProperty.expected_income_daily})
                          </Button>
                        )}
                        {Number(selectedProperty.expected_income_monthly || 0) > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="soft"
                            onClick={() =>
                              handleQuickPreset(
                                `Monthly Rent (${selectedProperty.name})`,
                                Number(selectedProperty.expected_income_monthly)
                              )
                            }
                            className="text-xs text-success"
                          >
                            + Monthly Rent (₱{selectedProperty.expected_income_monthly})
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant="soft"
                          onClick={() => handleQuickPreset('Booking / Trip Fare')}
                          className="text-xs"
                        >
                          Trip Fare
                        </Button>
                      </>
                    ) : (
                      <>
                        {Number(selectedProperty.monthly_amortization || 0) > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="soft"
                            onClick={() =>
                              handleQuickPreset(
                                `Monthly Amortization (${selectedProperty.name})`,
                                Number(selectedProperty.monthly_amortization)
                              )
                            }
                            className="text-xs text-danger"
                          >
                            - Monthly Amort (₱{selectedProperty.monthly_amortization})
                          </Button>
                        )}
                        {Number(selectedProperty.annual_insurance_amount || 0) > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="soft"
                            onClick={() =>
                              handleQuickPreset(
                                `Annual Insurance Renewal (${selectedProperty.name})`,
                                Number(selectedProperty.annual_insurance_amount)
                              )
                            }
                            className="text-xs text-danger"
                          >
                            - Yearly Insurance (₱{selectedProperty.annual_insurance_amount})
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="xs"
                          variant="soft"
                          onClick={() => handleQuickPreset('Oil Change / PMS Maintenance')}
                          className="text-xs"
                        >
                          PMS / Maintenance
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="soft"
                          onClick={() => handleQuickPreset('Gas / Fuel')}
                          className="text-xs"
                        >
                          Gasoline / Fuel
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Category & Payment Channel */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-foreground">Category</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full min-h-12 h-12 rounded-xl bg-muted px-4 py-2.5 text-sm font-medium text-foreground outline-none transition-colors duration-(--motion-fast) focus:ring-2 focus:ring-ring"
                  >
                    <option value="">Select a category (optional)</option>
                    {filteredCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-foreground">
                    Payment channel
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full min-h-12 h-12 rounded-xl bg-muted px-4 py-2.5 text-sm font-medium text-foreground outline-none transition-colors duration-(--motion-fast) focus:ring-2 focus:ring-ring capitalize"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* If Credit Card, choose card */}
              {paymentMethod === 'credit_card' && creditCards.length > 0 && (
                <div className="space-y-1.5 p-3 rounded-2xl bg-primary/10">
                  <label className="text-sm font-medium text-foreground flex items-center gap-1.5">
                    <CreditCardIcon className="w-3.5 h-3.5 text-primary" />
                    Charge to Credit Card
                  </label>
                  <select
                    value={creditCardId}
                    onChange={(e) => setCreditCardId(e.target.value)}
                    className="w-full min-h-10 h-10 rounded-xl bg-background px-3 py-2 text-xs font-semibold text-foreground outline-none"
                  >
                    <option value="">Select a card</option>
                    {creditCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.bank_name} {c.name} (•••• {c.last_4})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Description / Note */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground">
                  {isMultiDateMode ? 'Default note / description' : 'Note / description'}
                </label>
                <Input
                  type="text"
                  placeholder={
                    kind === 'income'
                      ? 'e.g. Daily Boundary via GCash, Tenant Rent'
                      : 'e.g. Annual Insurance, Monthly Amortization'
                  }
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="text-base sm:text-sm"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3">
                <Button
                  type="button"
                  variant="soft"
                  onClick={onClose}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || previewPayload.length === 0}
                  className={`gap-2 ${
                    kind === 'income' ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''
                  }`}
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isEditing
                    ? 'Save Changes'
                    : previewPayload.length > 1
                    ? `Record ${previewPayload.length} Entries`
                    : kind === 'income'
                    ? 'Record Income'
                    : 'Record Expense'}
                </Button>
              </div>
            </form>
          </div>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
