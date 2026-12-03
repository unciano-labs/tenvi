'use client';

import React, { useMemo, useState, useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Liability } from '@/types';
import {
  calculateAmortizationSchedule,
  formatMoney,
  formatDate,
} from '@/lib/finance/calculations';
import { toggleLiabilityInstallmentPaidAction } from '@/app/actions/liabilities';
import { toast } from 'sonner';
import {
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
} from 'lucide-react';

interface AmortizationScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  liability: Liability | null;
  onInstallmentToggled?: (params: {
    liabilityId: string;
    installmentNumber: number;
    isPaid: boolean;
    paidInstallmentNumbers: number[];
    currentPrincipalBalance: number;
    status: Liability['status'];
    dueDate?: string;
    principalAmount?: number;
    interestAmount?: number;
    createdTransactionIds?: string[];
  }) => void;
}

export function AmortizationScheduleModal({
  isOpen,
  onClose,
  liability,
  onInstallmentToggled,
}: AmortizationScheduleModalProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [localPaidNumbers, setLocalPaidNumbers] = useState<number[] | null>(null);
  const [togglingNum, setTogglingNum] = useState<number | null>(null);

  // Sync local paid status when liability changes or dialog opens
  useEffect(() => {
    if (liability) {
      setLocalPaidNumbers(
        Array.isArray(liability.paid_installment_numbers)
          ? liability.paid_installment_numbers
          : null
      );
    } else {
      setLocalPaidNumbers(null);
    }
  }, [liability, isOpen]);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  const scheduleData = useMemo(() => {
    if (!liability) return null;

    const principal = Number(liability.original_principal || liability.current_principal_balance || 0);
    const annualRate = Number(liability.annual_interest_rate || 0);
    const rateType = liability.interest_rate_type || 'annual';
    const interestRate =
      liability.interest_rate !== undefined && liability.interest_rate !== null
        ? Number(liability.interest_rate)
        : annualRate;
    const termMonths = Number(liability.term_months || 0);
    const startDate = liability.start_date || undefined;
    const dueDay = liability.due_day || 15;
    const monthlyPayment = Number(liability.monthly_payment || 0);
    const isAmortizationOverridden = Boolean(liability.is_amortization_overridden);
    const firstPaymentDate = liability.first_payment_date || undefined;

    if (principal <= 0 || termMonths <= 0) return null;

    return calculateAmortizationSchedule({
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
      paidInstallmentNumbers: localPaidNumbers,
      asOfDate: todayStr,
    });
  }, [liability, localPaidNumbers, todayStr]);

  const handleTogglePaid = async (installmentNumber: number, nextIsPaid: boolean) => {
    if (!liability) return;
    setTogglingNum(installmentNumber);

    const currentPaidSet = new Set(
      scheduleData?.schedule.filter((r) => r.isPaid).map((r) => r.installmentNumber) || []
    );
    if (nextIsPaid) {
      currentPaidSet.add(installmentNumber);
    } else {
      currentPaidSet.delete(installmentNumber);
    }
    const nextPaidList = Array.from(currentPaidSet).sort((a, b) => a - b);
    setLocalPaidNumbers(nextPaidList);

    try {
      const res = await toggleLiabilityInstallmentPaidAction(
        liability.id,
        installmentNumber,
        nextIsPaid
      );
      if (res?.error) {
        toast.error(res.error);
        setLocalPaidNumbers(
          Array.isArray(liability.paid_installment_numbers)
            ? liability.paid_installment_numbers
            : null
        );
      } else {
        toast.success(
          nextIsPaid
            ? `Month #${installmentNumber} marked as paid!`
            : `Month #${installmentNumber} marked as unpaid.`
        );
        const toggledRow = scheduleData?.schedule.find(
          (r) => r.installmentNumber === installmentNumber
        );
        onInstallmentToggled?.({
          liabilityId: liability.id,
          installmentNumber,
          isPaid: nextIsPaid,
          paidInstallmentNumbers: res.paidInstallmentNumbers ?? nextPaidList,
          currentPrincipalBalance:
            res.currentPrincipalBalance ?? Number(liability.current_principal_balance || 0),
          status: (res.status as Liability['status']) ?? liability.status,
          dueDate: toggledRow?.dueDate,
          principalAmount: toggledRow?.principalAmount,
          interestAmount: toggledRow?.interestAmount,
          createdTransactionIds: res.createdTransactionIds,
        });
        startTransition(() => {
          router.refresh();
        });
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to update installment status.');
    } finally {
      setTogglingNum(null);
    }
  };

  if (!liability) return null;

  const totalTerms = liability.term_months || scheduleData?.schedule.length || 0;

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="md:max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        <ResponsiveDialogHeader className="pb-2">
          <ResponsiveDialogTitle className="truncate">
            {liability.name}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {liability.interest_rate_type === 'monthly_addon'
              ? 'Flat add-on schedule · Tap any status to mark paid or unpaid.'
              : 'Reducing-balance schedule · Tap any status to mark paid or unpaid.'}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody className="space-y-4 overflow-x-hidden px-0 sm:px-0.5">
          {/* Minimal 2x2 / 4-up Summary Strip */}
          {scheduleData && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-2xl bg-muted/50 p-3 min-w-0">
                <span className="text-2xs font-medium text-muted-foreground block">
                  Remaining
                </span>
                <span className="num text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                  {formatMoney(scheduleData.remainingUnpaidBalance)}
                </span>
                <span className="num text-2xs text-muted-foreground block">
                  {scheduleData.unpaidCount} left
                </span>
              </div>

              <div className="rounded-2xl bg-muted/50 p-3 min-w-0">
                <span className="text-2xs font-medium text-muted-foreground block">
                  Paid
                </span>
                <span className="num text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                  {scheduleData.paidCount} / {totalTerms}
                </span>
                <span className="num text-2xs text-success font-medium block truncate">
                  {formatMoney(scheduleData.paidPrincipal)} prin
                </span>
              </div>

              <div className="rounded-2xl bg-muted/50 p-3 min-w-0">
                <span className="text-2xs font-medium text-muted-foreground block">
                  Monthly
                </span>
                <span className="num text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                  {formatMoney(scheduleData.monthlyPayment)}
                </span>
                <span className="num text-2xs text-muted-foreground block">
                  Day {liability.due_day || 15}
                </span>
              </div>

              <div className="rounded-2xl bg-muted/50 p-3 min-w-0">
                <span className="text-2xs font-medium text-muted-foreground block">
                  Total
                </span>
                <span className="num text-sm sm:text-base font-bold text-foreground block truncate mt-0.5">
                  {formatMoney(scheduleData.totalPayment)}
                </span>
                <span className="num text-2xs text-warning-soft-foreground font-medium block truncate">
                  {formatMoney(scheduleData.totalInterest)} int
                </span>
              </div>
            </div>
          )}

          {/* Installment Cards (Zero Horizontal Scroll) */}
          {!scheduleData || scheduleData.schedule.length === 0 ? (
            <div className="rounded-2xl bg-muted/40 py-10 px-4 text-center text-xs text-muted-foreground space-y-1.5">
              <p className="font-semibold text-foreground">Term or principal information is incomplete</p>
              <p className="max-w-xs mx-auto">
                Add both a principal amount and term length (months) to view the amortization schedule.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {scheduleData.schedule.map((row) => {
                const isPast = row.dueDate < todayStr;
                const isBusy = togglingNum === row.installmentNumber;

                return (
                  <div
                    key={row.installmentNumber}
                    className={`rounded-2xl p-3.5 transition-colors duration-(--motion-fast) min-w-0 ${
                      row.isPaid
                        ? 'bg-muted/35 opacity-85'
                        : isPast
                        ? 'bg-warning-soft/45'
                        : 'bg-muted/55'
                    }`}
                  >
                    {/* Card Top: Term # + Due Date + Status Toggle Pill */}
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="num inline-flex h-6 min-w-7 items-center justify-center rounded-lg bg-card px-1.5 text-2xs font-bold text-muted-foreground shrink-0">
                          #{row.installmentNumber}
                        </span>
                        <span className="text-sm font-semibold text-foreground truncate">
                          {formatDate(row.dueDate)}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleTogglePaid(row.installmentNumber, !row.isPaid)}
                        className={`no-spring inline-flex min-h-9 sm:min-h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors duration-(--motion-fast) cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
                          isBusy
                            ? 'bg-card text-muted-foreground'
                            : row.isPaid
                            ? 'bg-success-soft text-success hover:bg-success-soft/80'
                            : isPast
                            ? 'bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft/80'
                            : 'bg-card text-muted-foreground hover:text-foreground'
                        }`}
                        aria-label={`Mark installment #${row.installmentNumber} as ${row.isPaid ? 'unpaid' : 'paid'}`}
                      >
                        {isBusy ? (
                          <>
                            <Loader2 className="size-3.5 animate-spin" />
                            <span>Saving</span>
                          </>
                        ) : row.isPaid ? (
                          <>
                            <CheckCircle2 className="size-3.5" />
                            <span>Paid</span>
                          </>
                        ) : isPast ? (
                          <>
                            <AlertCircle className="size-3.5" />
                            <span>Unpaid</span>
                          </>
                        ) : (
                          <>
                            <Clock className="size-3.5" />
                            <span>Upcoming</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Card Bottom: 2x2 mobile / 4-column sm+ numeric breakdown */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
                      <div className="min-w-0">
                        <span className="text-2xs text-muted-foreground block">Payment</span>
                        <span className="num text-xs sm:text-sm font-bold text-foreground block truncate">
                          {formatMoney(row.paymentAmount)}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-2xs text-muted-foreground block">Principal</span>
                        <span className="num text-xs sm:text-sm font-semibold text-success block truncate">
                          {formatMoney(row.principalAmount)}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-2xs text-muted-foreground block">Interest</span>
                        <span className="num text-xs sm:text-sm font-semibold text-warning-soft-foreground block truncate">
                          {formatMoney(row.interestAmount)}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-2xs text-muted-foreground block">Remaining</span>
                        <span className="num text-xs sm:text-sm font-semibold text-foreground block truncate">
                          {formatMoney(row.remainingBalance)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ResponsiveDialogBody>

        <ResponsiveDialogFooter className="pt-3 mt-1">
          <Button
            type="button"
            variant="default"
            onClick={onClose}
            className="w-full sm:w-auto min-h-12 sm:min-h-10 px-6"
          >
            Close
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
