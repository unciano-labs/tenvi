'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { expandDateRange } from '@/lib/finance/propertyCalendar';
import { formatMoney } from '@/lib/finance/calculations';

export interface RemitUploadClientProps {
  valid: boolean;
  reason?: 'not_found' | 'paused';
  token: string;
  vehicleName?: string;
  identifier?: string | null;
  propertyType?: string;
  linkLabel?: string | null;
  todayStr: string;
}

type DatePreset = 'today' | 'yesterday' | 'custom';

interface SubmittedResult {
  provider: string | null;
  amount: number | null;
  referenceNumber: string | null;
  coveredDates: string[];
  isStale: boolean;
  warningMessage: string | null;
}

const MAX_FILE_BYTES = 8 * 1024 * 1024;

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function formatCoveredSummary(dates: string[]): string {
  if (dates.length === 0) return 'No date selected';
  if (dates.length === 1) return formatShortDate(dates[0]);
  return `${formatShortDate(dates[0])} – ${formatShortDate(dates[dates.length - 1])} (${dates.length} days)`;
}

export function RemitUploadClient({
  valid,
  reason,
  token,
  vehicleName,
  identifier,
  linkLabel,
  todayStr,
}: RemitUploadClientProps) {
  const yesterdayStr = useMemo(() => shiftIsoDate(todayStr, -1), [todayStr]);

  const [datePreset, setDatePreset] = useState<DatePreset>('today');
  const [rangeStart, setRangeStart] = useState<string>(todayStr);
  const [rangeEnd, setRangeEnd] = useState<string>(todayStr);
  const [driverNote, setDriverNote] = useState<string>('Boundary');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<SubmittedResult | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const coveredDates = useMemo(() => {
    if (datePreset === 'today') return [todayStr];
    if (datePreset === 'yesterday') return [yesterdayStr];
    if (!rangeStart || !rangeEnd) return [];
    return rangeStart <= rangeEnd
      ? expandDateRange(rangeStart, rangeEnd, 32)
      : expandDateRange(rangeEnd, rangeStart, 32);
  }, [datePreset, todayStr, yesterdayStr, rangeStart, rangeEnd]);

  const rangeTooLong = coveredDates.length > 31;

  const clearSelectedFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setFile(null);
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const picked = e.target.files?.[0];
    if (!picked) return;

    if (picked.size === 0) {
      setErrorMsg('The selected image is empty. Please choose a valid screenshot.');
      return;
    }
    if (picked.size > MAX_FILE_BYTES) {
      setErrorMsg('Image is too large (max 8 MB). Please pick a smaller screenshot.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || submitting) return;

    if (coveredDates.length === 0 || rangeTooLong) {
      setErrorMsg('Please select between 1 and 31 days.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('coveredDates', JSON.stringify(coveredDates));
      const trimmedNote = driverNote.trim();
      if (trimmedNote) {
        formData.append('driverNote', trimmedNote);
      }

      const res = await fetch(`/api/remit/${encodeURIComponent(token)}`, {
        method: 'POST',
        body: formData,
      });
      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error || 'Upload failed. Please try again.');
        return;
      }

      setSubmittedResult({
        provider: json.provider ?? null,
        amount: typeof json.amount === 'number' ? json.amount : null,
        referenceNumber: json.referenceNumber ?? null,
        coveredDates: Array.isArray(json.coveredDates) ? json.coveredDates : coveredDates,
        isStale: Boolean(json.isStale),
        warningMessage: json.warningMessage ?? null,
      });
    } catch {
      setErrorMsg('Network error while uploading. Please check your connection and retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForAnother = () => {
    clearSelectedFile();
    setDriverNote('Boundary');
    setErrorMsg(null);
    setSubmittedResult(null);
    setDatePreset('today');
    setRangeStart(todayStr);
    setRangeEnd(todayStr);
  };

  if (!valid) {
    return (
      <main className="min-h-dvh bg-background flex items-center justify-center p-4">
        <section className="w-full max-w-md rounded-3xl bg-card p-6 text-center shadow-sm space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            {reason === 'paused' ? 'Upload link is paused' : 'Upload link not found'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {reason === 'paused'
              ? 'The owner temporarily paused this upload link. Please ask them to turn it back on or send a new link.'
              : 'This driver upload link is invalid or expired. Please ask the vehicle owner for a fresh link.'}
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-background px-4 py-6 sm:py-10 flex flex-col items-center">
      <div className="w-full max-w-md space-y-4">
        {/* Vehicle Header */}
        <header className="rounded-3xl bg-card px-5 py-4 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Car className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-foreground">
                {vehicleName || 'Vehicle Boundary'}
              </h1>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {identifier && <span className="font-medium text-foreground/80">{identifier}</span>}
                {identifier && linkLabel && <span aria-hidden="true">•</span>}
                {linkLabel && <span className="truncate">{linkLabel}</span>}
              </div>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            Boundary
          </span>
        </header>

        {submittedResult ? (
          <section className="rounded-3xl bg-card p-6 shadow-sm space-y-5">
            <div className="flex flex-col items-center text-center space-y-2">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h2 className="text-xl font-semibold text-foreground">Receipt Sent</h2>
              <p className="text-sm text-muted-foreground">
                Your payment screenshot has been saved for {vehicleName || 'this vehicle'}.
              </p>
            </div>

            <div className="rounded-2xl bg-muted/60 p-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-semibold text-foreground">
                  {submittedResult.amount !== null ? formatMoney(submittedResult.amount) : 'For owner review'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">For date(s)</span>
                <span className="font-medium text-foreground text-right">
                  {formatCoveredSummary(submittedResult.coveredDates)}
                </span>
              </div>
              {submittedResult.provider && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">App</span>
                  <span className="font-medium text-foreground">{submittedResult.provider}</span>
                </div>
              )}
              {submittedResult.referenceNumber && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Ref No.</span>
                  <span className="font-mono text-xs font-medium text-foreground">
                    {submittedResult.referenceNumber}
                  </span>
                </div>
              )}
            </div>

            {(submittedResult.isStale || submittedResult.warningMessage) && (
              <div className="rounded-2xl bg-amber-500/12 p-3.5 flex items-start gap-2.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  {submittedResult.warningMessage ||
                    'Saved! The owner was flagged to double-check this receipt date or details.'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleResetForAnother}
              className="w-full h-12 rounded-2xl bg-muted hover:bg-muted/80 text-foreground font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              Send Another Receipt
            </button>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="rounded-3xl bg-card p-5 shadow-sm space-y-5">
            {/* Step 1: Date */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-primary" />
                  1. Which day is this payment for?
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatCoveredSummary(coveredDates)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setDatePreset('today')}
                  className={`h-11 rounded-2xl text-sm font-medium touch-manipulation transition-colors ${datePreset === 'today'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                    }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDatePreset('yesterday')}
                  className={`h-11 rounded-2xl text-sm font-medium touch-manipulation transition-colors ${datePreset === 'yesterday'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                    }`}
                >
                  Yesterday
                </button>
                <button
                  type="button"
                  onClick={() => setDatePreset('custom')}
                  className={`h-11 rounded-2xl text-sm font-medium touch-manipulation transition-colors ${datePreset === 'custom'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                    }`}
                >
                  Pick Dates
                </button>
              </div>

              {datePreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-muted/50 p-3">
                  <label className="space-y-1 text-xs font-medium text-muted-foreground">
                    <span>From</span>
                    <input
                      type="date"
                      value={rangeStart}
                      max={todayStr}
                      onChange={(e) => setRangeStart(e.target.value)}
                      className="w-full h-10 rounded-xl bg-background px-2.5 text-sm text-foreground outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-muted-foreground">
                    <span>To</span>
                    <input
                      type="date"
                      value={rangeEnd}
                      max={todayStr}
                      onChange={(e) => setRangeEnd(e.target.value)}
                      className="w-full h-10 rounded-xl bg-background px-2.5 text-sm text-foreground outline-none"
                    />
                  </label>
                  {rangeTooLong && (
                    <p className="col-span-2 text-xs text-rose-600 dark:text-rose-400">
                      Please select up to 31 days at a time.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Step 2: Direct Full-Tap File Input (reliable on iOS Safari, Android Chrome & in-app WebViews) */}
            <div className="space-y-2.5">
              <span className="block text-sm font-semibold text-foreground">
                2. Upload payment screenshot
              </span>

              {!file || !previewUrl ? (
                <div className="relative flex flex-col items-center justify-center gap-2 rounded-2xl bg-muted/60 hover:bg-muted px-4 py-8 text-center transition-colors overflow-hidden">
                  <input
                    type="file"
                    accept="image/*"
                    aria-label="Choose GCash or GrabPay payment screenshot"
                    onClick={(e) => {
                      e.currentTarget.value = '';
                    }}
                    onChange={handleFilePick}
                    disabled={submitting}
                    className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 touch-manipulation"
                  />
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary pointer-events-none">
                    <ImagePlus className="h-6 w-6" />
                  </div>
                  <span className="text-sm font-semibold text-foreground pointer-events-none">
                    Tap to choose GCash or GrabPay photo
                  </span>
                  <span className="text-xs text-muted-foreground pointer-events-none">
                    JPG, PNG, or HEIC • Max 8 MB
                  </span>
                </div>
              ) : (
                <div className="rounded-2xl bg-muted/60 p-3 space-y-3">
                  <div className="relative overflow-hidden rounded-xl bg-background/80 flex items-center justify-center max-h-60">
                    <img
                      src={previewUrl}
                      alt="Selected payment screenshot preview"
                      className="max-h-60 w-auto object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-muted-foreground">
                      {file.name} ({(file.size / (1024 * 1024)).toFixed(1)} MB)
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="relative inline-flex items-center justify-center rounded-xl bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background/70 overflow-hidden touch-manipulation transition-colors">
                        Change
                        <input
                          type="file"
                          accept="image/*"
                          aria-label="Change payment screenshot"
                          onClick={(e) => {
                            e.currentTarget.value = '';
                          }}
                          onChange={handleFilePick}
                          disabled={submitting}
                          className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 touch-manipulation"
                        />
                      </span>
                      <button
                        type="button"
                        onClick={clearSelectedFile}
                        disabled={submitting}
                        aria-label="Remove screenshot"
                        className="rounded-xl bg-background p-1.5 text-muted-foreground hover:text-foreground touch-manipulation transition-colors"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Step 3: Optional Note */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="remit-note-input"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Note (optional)
                </label>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    setDriverNote((prev) =>
                      prev.trim().toLowerCase() === 'boundary' ? '' : 'Boundary'
                    )
                  }
                  className={`rounded-full px-3 py-1 text-xs font-semibold touch-manipulation transition-colors ${driverNote.trim().toLowerCase() === 'boundary'
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted text-foreground hover:bg-muted/80'
                    }`}
                >
                  Boundary
                </button>
              </div>
              <input
                id="remit-note-input"
                type="text"
                value={driverNote}
                maxLength={240}
                onChange={(e) => setDriverNote(e.target.value)}
                disabled={submitting}
                placeholder="e.g. Boundary, carwash deducted"
                className="w-full h-11 rounded-2xl bg-muted/60 px-3.5 text-sm text-foreground placeholder:text-muted-foreground/70 outline-none focus:bg-muted"
              />
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-2xl bg-rose-500/12 px-3.5 py-3 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!file || submitting || coveredDates.length === 0 || rangeTooLong}
              className="w-full h-14 rounded-2xl bg-primary text-primary-foreground font-semibold text-base shadow-sm flex items-center justify-center gap-2 transition-opacity disabled:opacity-45"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Sending Receipt...
                </>
              ) : (
                <>
                  <Upload className="h-5 w-5" />
                  Send Receipt
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
