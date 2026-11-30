'use client';

import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ExternalLink,
  Calendar as CalendarIcon,
  ShieldCheck,
  Receipt,
} from 'lucide-react';
import { PropertyRemittance } from '@/types';
import { formatMoney, formatDate } from '@/lib/finance/calculations';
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

const FLAG_LABELS: Record<string, string> = {
  stale_screenshot: 'Old Screenshot Timestamp Flagged',
  multiple_submissions_same_date: 'Multiple Receipts on Same Date',
  missing_reference_number: 'Reference No. Unclear / Cropped',
  missing_receipt_timestamp: 'Timestamp Not Readable',
  pending_transfer_status: 'Receipt Showed Pending Transfer',
  low_ai_confidence: 'Low AI Read Confidence',
  amount_below_expected: 'Amount Below Expected Daily Boundary',
};

interface RemittanceReviewModalProps {
  remittance: PropertyRemittance | null;
  onClose: () => void;
  onDecision: (
    remittance: PropertyRemittance,
    decision: 'verify' | 'reject',
    overrides: {
      amount: number;
      coveredDates: string[];
      operatorNote: string | null;
    }
  ) => void;
}

export function RemittanceReviewModal({
  remittance,
  onClose,
  onDecision,
}: RemittanceReviewModalProps) {
  const [amountInput, setAmountInput] = useState('');
  const [datesInput, setDatesInput] = useState('');
  const [operatorNote, setOperatorNote] = useState('');

  useEffect(() => {
    if (remittance) {
      setAmountInput(
        remittance.parsed_amount ? String(remittance.parsed_amount) : ''
      );
      setDatesInput((remittance.covered_dates || []).join(', '));
      setOperatorNote(remittance.operator_note || '');
    }
  }, [remittance]);

  if (!remittance) return null;

  const parsedDates = Array.from(
    new Set(
      datesInput
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
    )
  ).sort();

  const numericAmount = parseFloat(amountInput.replace(/,/g, '')) || 0;
  const finalDates = parsedDates.length > 0 ? parsedDates : remittance.covered_dates;

  return (
    <ResponsiveDialog open={!!remittance} onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="max-w-3xl">
        <ResponsiveDialogHeader className="pr-10 sm:pr-12">
          <ResponsiveDialogTitle className="flex items-center gap-2">
            <Receipt className="size-5 text-primary" />
            Verify Driver Payment Screenshot
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Compare the saved GrabPay / GCash screenshot against AI-extracted details before approving or rejecting.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Left: Original Uploaded Screenshot */}
            <div className="rounded-2xl bg-muted/50 p-3 flex flex-col justify-between gap-2.5">
              <div className="rounded-xl overflow-hidden bg-background min-h-64 max-h-96 flex items-center justify-center">
                {remittance.signed_image_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={remittance.signed_image_url}
                    alt="Driver uploaded payment screenshot"
                    className="max-h-96 w-auto object-contain mx-auto"
                  />
                ) : (
                  <p className="text-xs text-muted-foreground p-6 text-center">
                    Screenshot preview unavailable. Refresh to generate a fresh signed link.
                  </p>
                )}
              </div>

              {remittance.signed_image_url && (
                <a
                  href={remittance.signed_image_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-primary hover:underline py-1"
                >
                  <ExternalLink className="size-3.5" />
                  Open full resolution image
                </a>
              )}
            </div>

            {/* Right: AI Metadata, Flags & Controls */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Badge
                  variant={
                    remittance.verification_status === 'verified'
                      ? 'success'
                      : remittance.verification_status === 'rejected'
                      ? 'danger'
                      : 'warning'
                  }
                  className="text-xs font-bold capitalize gap-1"
                >
                  <ShieldCheck className="size-3.5" />
                  {remittance.verification_status.replace('_', ' ')}
                </Badge>

                <Badge variant="secondary" className="text-xs font-bold capitalize">
                  {remittance.provider}
                </Badge>
              </div>

              {/* Flag Alert Reasons */}
              {remittance.flag_reasons.length > 0 && (
                <div className="rounded-2xl bg-warning-soft p-3 space-y-1.5">
                  <span className="text-xs font-bold text-warning-soft-foreground flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0" />
                    Flagged for Manual Review
                  </span>
                  <ul className="space-y-0.5 text-2xs text-warning-soft-foreground/90 list-disc pl-4">
                    {remittance.flag_reasons.map((flag) => (
                      <li key={flag}>{FLAG_LABELS[flag] || flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Read-only Receipt Metadata */}
              <div className="rounded-2xl bg-muted/50 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Reference No.</span>
                  <strong className="num text-foreground">
                    {remittance.reference_number || 'Not detected'}
                  </strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Receipt Printed Time</span>
                  <strong className="text-foreground text-right">
                    {remittance.receipt_timestamp
                      ? new Date(remittance.receipt_timestamp).toLocaleString('en-PH', {
                          timeZone: 'Asia/Manila',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      : 'Unknown'}
                  </strong>
                </div>
                {remittance.sender_name && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Sender</span>
                    <strong className="text-foreground">{remittance.sender_name}</strong>
                  </div>
                )}
                {remittance.driver_note && (
                  <div className="pt-1 text-2xs text-muted-foreground">
                    Driver note: <strong className="text-foreground">{remittance.driver_note}</strong>
                  </div>
                )}
              </div>

              {/* Editable Amount / Dates Override */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">
                    Verified Amount (₱)
                  </label>
                  <MoneyInput
                    value={amountInput}
                    onChange={setAmountInput}
                    placeholder="0.00"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1">
                    <CalendarIcon className="size-3.5 text-muted-foreground" />
                    Boundary Dates Covered (YYYY-MM-DD, comma separated)
                  </label>
                  <Input
                    type="text"
                    value={datesInput}
                    onChange={(e) => setDatesInput(e.target.value)}
                    placeholder="2026-12-01, 2026-12-02"
                    className="text-xs font-mono"
                  />
                  <span className="text-2xs text-muted-foreground block">
                    Currently covers:{' '}
                    {finalDates.map((d) => formatDate(d)).join(', ')}
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-foreground block">
                    Operator Note (optional)
                  </label>
                  <Input
                    type="text"
                    maxLength={300}
                    value={operatorNote}
                    onChange={(e) => setOperatorNote(e.target.value)}
                    placeholder="e.g. Confirmed in GrabPay wallet"
                    className="text-xs"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {remittance.verification_status !== 'rejected' && (
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() =>
                      onDecision(remittance, 'reject', {
                        amount: numericAmount,
                        coveredDates: finalDates,
                        operatorNote: operatorNote.trim() || null,
                      })
                    }
                    className="rounded-xl bg-danger-soft text-danger font-bold gap-1.5"
                  >
                    <XCircle className="size-4" />
                    Reject & Remove
                  </Button>
                )}

                <Button
                  type="button"
                  disabled={numericAmount <= 0 || finalDates.length === 0}
                  onClick={() =>
                    onDecision(remittance, 'verify', {
                      amount: numericAmount,
                      coveredDates: finalDates,
                      operatorNote: operatorNote.trim() || null,
                    })
                  }
                  className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5"
                >
                  <CheckCircle2 className="size-4" />
                  {remittance.verification_status === 'verified'
                    ? `Update (${formatMoney(numericAmount)})`
                    : `Approve (${formatMoney(numericAmount)})`}
                </Button>
              </div>
            </div>
          </div>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
