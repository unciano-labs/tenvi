'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  Layers,
  CreditCard as CardIcon,
  Calendar,
  Clock,
  Sparkles,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
  Receipt,
  Store,
} from 'lucide-react';
import { CreditCard } from '@/types';
import {
  formatMoney,
  formatDate,
} from '@/lib/finance/calculations';
import { useInstallmentForm } from '@/hooks/useInstallmentForm';
import { createCardInstallmentAction } from '@/app/actions/cards';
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

interface CardInstallmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  creditCards: CreditCard[];
  defaultCreditCardId?: string;
  onSuccess?: () => void;
}

const TERM_PRESETS = [3, 6, 12, 18, 24, 36];

export function CardInstallmentModal({
  isOpen,
  onClose,
  creditCards,
  defaultCreditCardId,
  onSuccess,
}: CardInstallmentModalProps) {
  const router = useRouter();

  // Form Fields
  const [merchantName, setMerchantName] = useState('');
  const [notes, setNotes] = useState('');

  // UI state
  const [showSchedulePreview, setShowSchedulePreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Memoized initial values so it doesn't create a new object on every render
  const initialFormValues = useMemo(() => ({
    creditCardId: defaultCreditCardId || (creditCards.length > 0 ? creditCards[0].id : ''),
    linkedAccountType: 'credit_card' as const,
    interestRateType: 'monthly_addon' as const,
    interestRate: '0',
    termMonths: '12',
    startDate: new Date().toISOString().split('T')[0],
  }), [defaultCreditCardId, creditCards]);

  const {
    principal,
    setPrincipal,
    termMonths,
    setTermMonths,
    interestRate: monthlyAddonRate,
    setInterestRate: setMonthlyAddonRate,
    monthlyAmortization,
    setMonthlyAmortization,
    isAmortizationOverridden,
    setIsAmortizationOverridden,
    resetAmortizationOverride,
    transactionDate,
    setTransactionDate,
    firstBillingMonth,
    setFirstBillingMonth,
    creditCardId: selectedCardId,
    setCreditCardId: setSelectedCardId,
    targetCard,
    effectiveDueDay: dueDay,
    scheduleSummary,
    togglePreviewTermPaid,
    manualPaidNumbers,
    setManualPaidNumbers,
    resetForm,
  } = useInstallmentForm({
    creditCards,
    initialValues: initialFormValues,
  });

  const scheduleData = scheduleSummary.schedule.length > 0 ? scheduleSummary : null;

  // Track modal open transition so we only reset form when modal transitions from closed to open
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setMerchantName('');
      setNotes('');
      setShowSchedulePreview(false);
      resetForm();
      if (defaultCreditCardId) {
        setSelectedCardId(defaultCreditCardId);
      } else if (creditCards.length > 0) {
        setSelectedCardId(creditCards[0].id);
      }
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, defaultCreditCardId, creditCards, resetForm, setSelectedCardId]);

  const handlePrincipalChange = (val: string) => {
    setPrincipal(val);
  };

  const handleTermChange = (term: number | string) => {
    setTermMonths(String(term));
    setManualPaidNumbers(null);
  };

  const handleRateChange = (rateVal: string) => {
    setMonthlyAddonRate(rateVal);
  };

  const handleResetAmortization = () => {
    resetAmortizationOverride();
  };

  const handleTogglePreviewPaid = (instNum: number) => {
    togglePreviewTermPaid(instNum);
  };


  const pNum = Number(principal) || 0;
  const nNum = Number(termMonths) || 0;
  const rNum = Number(monthlyAddonRate) || 0;
  const fixedMonthlyInterest = pNum > 0 ? pNum * (rNum / 100) : 0;
  const fixedMonthlyPrincipal = pNum > 0 && nNum > 0 ? pNum / nNum : 0;
  const isZeroPercentPromo = rNum === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedCardId) {
      toast.error('Please select a credit card.');
      return;
    }
    if (!merchantName.trim()) {
      toast.error('Please enter the merchant / transaction name.');
      return;
    }
    if (pNum <= 0) {
      toast.error('Please enter a valid purchase principal amount.');
      return;
    }
    if (nNum < 1) {
      toast.error('Installment term must be at least 1 month.');
      return;
    }

    const finalAmortization = Number(monthlyAmortization) || (pNum / nNum + fixedMonthlyInterest);

    const resolvedPaidNumbers =
      manualPaidNumbers !== null
        ? manualPaidNumbers
        : scheduleData?.schedule.filter((r) => r.isPaid).map((r) => r.installmentNumber) || [];

    setIsSubmitting(true);
    try {
      const res = await createCardInstallmentAction({
        creditCardId: selectedCardId,
        merchantName: merchantName.trim(),
        principal: pNum,
        termMonths: nNum,
        monthlyAddonRate: rNum,
        transactionDate,
        firstBillingMonth: firstBillingMonth.trim() || null,
        monthlyAmortization: Number(finalAmortization.toFixed(2)),
        isAmortizationOverridden,
        notes: notes.trim() || null,
        paidInstallmentNumbers: resolvedPaidNumbers,
      });

      if (res?.error) {
        toast.error(res.error);
        return;
      }

      toast.success('Installment transaction recorded successfully!');
      onClose();
      if (onSuccess) onSuccess();
      router.refresh();
    } catch (err) {
      console.error('Error creating installment:', err);
      toast.error('Failed to create installment. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="max-w-2xl">
        <ResponsiveDialogHeader>
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
              <Layers className="size-4" />
            </div>
            <div>
              <ResponsiveDialogTitle className="text-title">
                Record card installment
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="text-sm text-muted-foreground">
                Set up an installment plan linked directly to your credit card limit and billing cycle.
              </ResponsiveDialogDescription>
            </div>
          </div>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody className="space-y-4 sm:space-y-5 pt-1">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Card Selector / Card Info */}
            <div className="p-3.5 rounded-2xl bg-muted/50 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0 flex-[1_1_14rem]">
                <div className="p-2 rounded-xl bg-card shadow-xs text-primary shrink-0">
                  <CardIcon className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-foreground truncate">
                    {targetCard ? `${targetCard.bank_name} ${targetCard.name}` : 'Select Card'}
                  </p>
                  <p className="text-muted-foreground text-2xs truncate">
                    {targetCard?.last_4 ? `Card ending in •••• ${targetCard.last_4}` : ''} • Bill Day {targetCard?.statement_day || 1} •{' '}
                    {targetCard?.due_date_mode === 'days_after_statement' && targetCard?.payment_due_days
                      ? `Due ${targetCard.payment_due_days}d after bill`
                      : `Due Day ${targetCard?.due_day || 15}`}
                  </p>
                </div>
              </div>

              {creditCards.length > 1 && (
                <div className="min-w-0 max-w-full">
                  <select
                    value={selectedCardId}
                    onChange={(e) => setSelectedCardId(e.target.value)}
                    aria-label="Credit card"
                    className="h-11 max-w-full px-3 rounded-xl bg-card shadow-xs text-foreground text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {creditCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.bank_name} - {c.name} (
                        {c.due_date_mode === 'days_after_statement' && c.payment_due_days
                          ? `${c.payment_due_days}d after bill`
                          : `Due ${c.due_day || 15}th`}
                        )
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Merchant / Name & Principal */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Store className="size-3.5 text-muted-foreground" />
                  Transaction Name / Merchant
                </label>
                <Input
                  type="text"
                  placeholder="e.g. Apple Store (iPhone 16 Pro), Abenson"
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  className="h-10 text-xs rounded-xl"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center justify-between">
                  <span>Total Purchase Amount</span>
                  <span className="text-2xs text-muted-foreground font-normal">Principal</span>
                </label>
                <MoneyInput
                  placeholder="0.00"
                  value={principal}
                  onChange={handlePrincipalChange}
                  className="h-10 text-xs rounded-xl"
                  required
                />
              </div>
            </div>

            {/* Term & Monthly Add-on Rate */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
              {/* Term */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center justify-between">
                  <span>Installment Term (Months)</span>
                  <span className="text-2xs font-bold text-primary">{termMonths} mos</span>
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {TERM_PRESETS.map((t) => (
                    <Button
                      key={t}
                      type="button"
                      variant={termMonths === String(t) ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => handleTermChange(t)}
                      className={`h-7 px-2.5 text-2xs font-bold rounded-lg cursor-pointer ${
                        termMonths === String(t) ? 'shadow-none' : ''
                      }`}
                    >
                      {t}m
                    </Button>
                  ))}
                  <div className="w-16">
                    <Input
                      type="number"
                      min="1"
                      max="120"
                      value={termMonths}
                      onChange={(e) => handleTermChange(e.target.value)}
                      className="h-7 text-2xs rounded-lg px-2 text-center font-bold"
                      placeholder="Custom"
                    />
                  </div>
                </div>
              </div>

              {/* Monthly Add-on Rate */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground">
                    Monthly Add-on Rate (%)
                  </label>
                  <Button
                    type="button"
                    variant={isZeroPercentPromo ? 'soft' : 'ghost'}
                    size="sm"
                    onClick={() => handleRateChange('0')}
                    className="h-5 px-1.5 text-2xs font-extrabold uppercase rounded cursor-pointer"
                  >
                    <Sparkles className="size-2.5 mr-0.5 text-amber-500" />
                    0% Promo
                  </Button>
                </div>
                <div className="relative">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={monthlyAddonRate}
                    onChange={(e) => handleRateChange(e.target.value)}
                    className="h-10 text-xs rounded-xl pr-12 font-semibold"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-2xs text-muted-foreground font-bold pointer-events-none">
                    % / mo
                  </span>
                </div>
                <p className="text-2xs text-muted-foreground">
                  {isZeroPercentPromo
                    ? '0% installment promo: No interest or financing charges added.'
                    : `Annual Equivalent: ${(rNum * 12).toFixed(2)}% p.a.`}
                </p>
              </div>
            </div>

            {/* Dates: Transaction Date & BNPL First Billing Month */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Calendar className="size-3.5 text-muted-foreground" />
                  Transaction Date
                </label>
                <Input
                  type="date"
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  className="h-10 text-xs rounded-xl"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Clock className="size-3.5 text-muted-foreground" />
                    First Billing Month
                  </label>
                  <Badge variant="outline" className="text-2xs py-0 px-1.5 font-normal text-muted-foreground">
                    Optional (BNPL)
                  </Badge>
                </div>
                <Input
                  type="month"
                  value={firstBillingMonth}
                  onChange={(e) => setFirstBillingMonth(e.target.value)}
                  className="h-10 text-xs rounded-xl font-medium"
                />
                <p className="text-2xs text-muted-foreground">
                  {firstBillingMonth ? (
                    <span className="text-primary font-medium">
                      First payment scheduled for Day {dueDay} of this month.
                    </span>
                  ) : (
                    `Defaults to upcoming due date (Day ${dueDay}) after purchase.`
                  )}
                </p>
              </div>
            </div>

            {/* Monthly Amortization (Auto-Computed & Editable) */}
            <div className="p-4 rounded-2xl bg-primary/5 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-foreground">
                      Monthly Amortization
                    </span>
                    {isAmortizationOverridden ? (
                      <Badge variant="warning" className="text-2xs py-0 px-1 font-bold">
                        Adjusted
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-2xs py-0 px-1 font-medium bg-primary/10 text-primary">
                        Auto-computed
                      </Badge>
                    )}
                  </div>
                  <p className="text-2xs text-muted-foreground">
                    Editable to align with exact centavos on your bank statement.
                  </p>
                </div>

                {isAmortizationOverridden && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleResetAmortization}
                    className="h-6 px-2 text-2xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <RotateCcw className="size-3 mr-1" />
                    Reset to computed
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="relative flex-1">
                  <MoneyInput
                    placeholder="0.00"
                    value={monthlyPaymentFormatted(monthlyAmortization)}
                    onChange={(val) => {
                      setMonthlyAmortization(val);
                      setIsAmortizationOverridden(true);
                    }}
                    className="h-11 text-sm font-extrabold rounded-xl text-primary"
                  />
                </div>
                <div className="text-right text-xs shrink-0 pr-1">
                  <span className="text-muted-foreground block text-2xs">Breakdown</span>
                  <span className="font-semibold text-foreground">
                    {formatMoney(fixedMonthlyPrincipal)} <span className="text-2xs text-muted-foreground font-normal">prin</span> + {formatMoney(fixedMonthlyInterest)} <span className="text-2xs text-muted-foreground font-normal">int</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Commitment Summary Banner */}
            {scheduleData && (
              <div className="p-4 rounded-2xl bg-muted/50 grid-fluid gap-3 [--grid-min:7.5rem] text-xs">
                <div>
                  <span className="text-2xs text-muted-foreground block font-medium">Monthly Due</span>
                  <span className="font-extrabold text-foreground block">
                    {formatMoney(scheduleData.monthlyPayment)}
                  </span>
                </div>
                <div>
                  <span className="text-2xs text-muted-foreground block font-medium">Remaining Balance</span>
                  <span className="font-extrabold text-foreground block">
                    {formatMoney(scheduleData.remainingUnpaidBalance)}
                  </span>
                  <span className="text-2xs text-muted-foreground block font-medium">
                    {scheduleData.unpaidCount} terms remaining
                  </span>
                </div>
                <div>
                  <span className="text-2xs text-muted-foreground block font-medium">Paid Terms</span>
                  <span className="font-extrabold text-foreground block">
                    {scheduleData.paidCount} of {scheduleData.schedule.length} paid
                  </span>
                  {scheduleData.paidCount > 0 && (
                    <span className="text-2xs text-emerald-600 dark:text-emerald-400 block font-semibold">
                      {formatMoney(scheduleData.paidPrincipal)} paid prin
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-2xs text-muted-foreground block font-medium">Total Repayment</span>
                  <span className="font-extrabold text-foreground block">
                    {formatMoney(scheduleData.totalPayment)}
                  </span>
                  <span className="text-2xs text-amber-600 dark:text-amber-400 block font-medium">
                    {scheduleData.totalInterest === 0 ? '0% Promo' : `${formatMoney(scheduleData.totalInterest)} int`}
                  </span>
                </div>
              </div>
            )}

            {/* Collapsible Full Schedule Preview */}
            {scheduleData && scheduleData.schedule.length > 0 && (
              <div className="bg-muted/40 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSchedulePreview((prev) => !prev)}
                  aria-expanded={showSchedulePreview}
                  className="no-spring w-full min-h-12 p-3 hover:bg-muted/70 transition-colors duration-(--motion-fast) ease-(--ease-in-out) flex items-center justify-between gap-3 text-left text-xs font-semibold text-foreground cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="flex min-w-0 items-start gap-1.5">
                    <Calendar className="mt-px size-3.5 shrink-0 text-primary" />
                    <span>Preview payment schedule ({scheduleData.schedule.length} installments) · tap a status to toggle</span>
                  </span>
                  {showSchedulePreview ? (
                    <ChevronUp className="size-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="size-4 text-muted-foreground" />
                  )}
                </button>

                {showSchedulePreview && (
                  <div className="p-3 bg-card max-h-56 overflow-auto space-y-1">
                    <div className="grid grid-cols-5 min-w-[28rem] text-2xs font-medium text-muted-foreground pb-1.5 px-2">
                      <span>Term</span>
                      <span>Due date</span>
                      <span className="text-center">Status</span>
                      <span className="text-right">Payment</span>
                      <span className="text-right">Remaining</span>
                    </div>
                    {scheduleData.schedule.map((row) => {
                      const todayStr = new Date().toISOString().split('T')[0];
                      const isPast = row.dueDate < todayStr;

                      return (
                        <div
                          key={row.installmentNumber}
                          className={`grid grid-cols-5 min-w-[28rem] items-center text-xs py-1.5 px-2 hover:bg-muted/40 rounded-lg transition-colors ${
                            row.isPaid ? 'opacity-80 bg-muted/20' : ''
                          }`}
                        >
                          <span className="font-semibold text-foreground">
                            {row.installmentNumber} of {scheduleData.schedule.length}
                          </span>
                          <span className="text-muted-foreground">{formatDate(row.dueDate)}</span>
                          <div className="text-center">
                            <button
                              type="button"
                              onClick={() => handleTogglePreviewPaid(row.installmentNumber)}
                              className="inline-flex items-center cursor-pointer transition-transform active:scale-95"
                              title="Click to toggle Paid / Unpaid"
                            >
                              {row.isPaid ? (
                                <Badge
                                  variant="outline"
                                  className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 text-2xs font-bold py-0.5 px-1.5"
                                >
                                  <CheckCircle2 className="size-3 mr-1" />
                                  Paid
                                </Badge>
                              ) : isPast ? (
                                <Badge
                                  variant="outline"
                                  className="bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 text-2xs font-bold py-0.5 px-1.5"
                                >
                                  <AlertCircle className="size-3 mr-1" />
                                  Unpaid
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="bg-muted text-muted-foreground hover:bg-muted/80 text-2xs font-medium py-0.5 px-1.5"
                                >
                                  <Clock className="size-3 mr-1" />
                                  Upcoming
                                </Badge>
                              )}
                            </button>
                          </div>
                          <span className="text-right font-bold text-foreground">
                            {formatMoney(row.paymentAmount)}
                          </span>
                          <span className="text-right text-muted-foreground font-mono">
                            {formatMoney(row.remainingBalance)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Notes */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">
                Optional Notes
              </label>
              <Input
                type="text"
                placeholder="e.g. 0% 12-month promo with free case, Citi paylite"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="h-9 text-xs rounded-xl"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                size="default"
                onClick={onClose}
                disabled={isSubmitting}
                className="text-xs font-bold rounded-xl cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="default"
                disabled={isSubmitting || pNum <= 0 || !merchantName.trim()}
                className="text-xs font-bold rounded-xl cursor-pointer shadow-none"
              >
                {isSubmitting ? 'Recording...' : 'Record Installment'}
              </Button>
            </div>
          </form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function monthlyPaymentFormatted(val: string): string {
  return val;
}
