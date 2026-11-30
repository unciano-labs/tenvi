/**
 * GrabPay & GCash Driver Remittance Screenshot Parser & Fraud/Stale Evaluator
 * Extracts receipt fields via Gemini Vision and evaluates duplicate, stale, and verification flags.
 */

import { GoogleGenAI } from '@google/genai';
import {
  getGeminiApiKey,
  GEMINI_CANDIDATE_MODELS,
  withTimeout,
} from '@/lib/ai/gemini';
import {
  normalizeReferenceNumber,
  buildRemittanceTransactionNote,
} from '@/lib/finance/propertyCalendar';
import type { RemittanceProvider } from '@/types';

export { normalizeReferenceNumber, buildRemittanceTransactionNote };

export interface ParsedRemittanceReceipt {
  isPaymentScreenshot: boolean;
  provider: RemittanceProvider;
  amount: number;
  referenceNumber: string | null;
  receiptDateTimeISO: string | null;
  transferStatus: 'completed' | 'pending' | 'failed' | 'unknown';
  senderName: string | null;
  recipientHint: string | null;
  confidence: number;
  visualWarnings: string[];
}

export interface EvaluatedRemittanceResult {
  isStale: boolean;
  receiptAgeHours: number | null;
  flagReasons: string[];
}

/**
 * Formats YYYY-MM-DD in Asia/Manila from an ISO timestamp.
 */
export function getManilaDateISOFromTimestamp(iso: string): string | null {
  const ms = Date.parse(iso);
  if (isNaN(ms)) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const formatted = formatter.format(new Date(ms));
  return /^\d{4}-\d{2}-\d{2}$/.test(formatted) ? formatted : null;
}

/**
 * Evaluates stale screenshot age, same-day multiple submissions, and AI anomalies.
 * Note: Old screenshots & multiple distinct submissions per date are ALLOWED cleanly
 * and flagged for operator verification (with driver warning).
 */
export function evaluateRemittanceFlags(params: {
  parsed: ParsedRemittanceReceipt;
  coveredDates: string[];
  staleThresholdHours: number;
  existingDatesCovered?: string[];
  expectedDailyAmount?: number | null;
  nowMs?: number;
}): EvaluatedRemittanceResult {
  const {
    parsed,
    coveredDates,
    staleThresholdHours,
    existingDatesCovered = [],
    expectedDailyAmount,
    nowMs = Date.now(),
  } = params;

  const flags: string[] = [];
  let isStale = false;
  let receiptAgeHours: number | null = null;

  // 1. Receipt age / stale screenshot check
  if (parsed.receiptDateTimeISO) {
    const receiptMs = Date.parse(parsed.receiptDateTimeISO);
    if (!isNaN(receiptMs)) {
      receiptAgeHours = Number(((nowMs - receiptMs) / (1000 * 60 * 60)).toFixed(1));
      if (receiptAgeHours > staleThresholdHours) {
        isStale = true;
      }

      // Also compare receipt date vs earliest covered boundary date (> 2 days older)
      const receiptManilaDate = getManilaDateISOFromTimestamp(parsed.receiptDateTimeISO);
      const sortedDates = Array.from(new Set(coveredDates)).sort();
      const earliestCovered = sortedDates[0];
      if (receiptManilaDate && earliestCovered) {
        const recDayMs = Date.parse(`${receiptManilaDate}T00:00:00Z`);
        const covDayMs = Date.parse(`${earliestCovered}T00:00:00Z`);
        const daysBeforeCovered = (covDayMs - recDayMs) / (1000 * 60 * 60 * 24);
        if (daysBeforeCovered > 2) {
          isStale = true;
        }
      }
    } else {
      flags.push('missing_receipt_timestamp');
    }
  } else {
    flags.push('missing_receipt_timestamp');
  }

  if (isStale) {
    flags.push('stale_screenshot');
  }

  // 2. Multiple submissions covering the same boundary date
  const existingSet = new Set(existingDatesCovered);
  if (coveredDates.some((d) => existingSet.has(d))) {
    flags.push('multiple_submissions_same_date');
  }

  // 3. Missing or short reference number (cropped receipt edge case)
  const normRef = normalizeReferenceNumber(parsed.referenceNumber);
  if (!normRef || normRef.length < 6) {
    flags.push('missing_reference_number');
  }

  // 4. Pending transfer status
  if (parsed.transferStatus === 'pending') {
    flags.push('pending_transfer_status');
  }

  // 5. Low Gemini confidence or visual warnings
  if (parsed.confidence < 0.7 || (parsed.visualWarnings && parsed.visualWarnings.length > 0)) {
    flags.push('low_ai_confidence');
  }

  // 6. Below expected daily boundary target
  if (
    expectedDailyAmount &&
    expectedDailyAmount > 0 &&
    coveredDates.length > 0 &&
    parsed.amount < expectedDailyAmount * coveredDates.length - 1
  ) {
    flags.push('amount_below_expected');
  }

  return {
    isStale,
    receiptAgeHours,
    flagReasons: Array.from(new Set(flags)),
  };
}

/**
 * Maps GrabPay / GCash / Maya into valid bili_transactions.payment_method enum values.
 */
export function mapProviderToPaymentMethod(
  provider: RemittanceProvider
): 'gcash' | 'maya' | 'bank_transfer' {
  if (provider === 'gcash') return 'gcash';
  if (provider === 'maya') return 'maya';
  return 'bank_transfer';
}

/**
 * Parse a GrabPay or GCash screenshot via Gemini Vision.
 */
export async function parsePaymentScreenshotWithGemini(params: {
  buffer: Buffer;
  mimeType: string;
  propertyName: string;
  expectedDailyAmount?: number | null;
}): Promise<{
  parsed: ParsedRemittanceReceipt;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured on this server.');
  }

  const ai = new GoogleGenAI({ apiKey });
  const base64Data = params.buffer.toString('base64');

  const prompt = `You are a Philippine financial verification parser analyzing a driver's daily car boundary payment screenshot.
The asset is "${params.propertyName}"${
    params.expectedDailyAmount ? ` (typical daily boundary ~ PHP ${params.expectedDailyAmount})` : ''
  }.

Extract accurate details from the screenshot (commonly GrabPay, GCash, Maya, or PH bank transfer receipts).
Rules:
1. Determine if this is genuinely an electronic payment receipt/confirmation screenshot ("isPaymentScreenshot"). Selfies, chats without receipt card, photos of cash, or random images must return isPaymentScreenshot: false.
2. Identify provider: "grabpay", "gcash", "maya", "bank_transfer", or "other".
3. Extract exact numeric "amount" in PHP.
4. Extract exact "referenceNumber" (e.g. GCash "Ref No." 13 digits, GrabPay "Transaction ID" / "Booking ID" / "Reference"). Preserve alphanumeric characters clearly. Return null if obscured or cropped out.
5. Extract "receiptDateTimeISO": the transaction date and time printed INSIDE the receipt itself in ISO 8601 format with Asia/Manila offset (+08:00), e.g. "2026-12-01T18:45:00+08:00". If only date is visible, use noon "T12:00:00+08:00". If no date is visible inside the receipt, return null.
6. Set "transferStatus" to "completed", "pending", "failed", or "unknown".
7. Set "confidence" (0.0 to 1.0) and list any "visualWarnings" if text looks cropped, blurry, altered, or edited.

Respond STRICTLY with raw JSON matching this shape:
{
  "isPaymentScreenshot": boolean,
  "provider": "grabpay" | "gcash" | "maya" | "bank_transfer" | "other",
  "amount": number,
  "referenceNumber": string | null,
  "receiptDateTimeISO": string | null,
  "transferStatus": "completed" | "pending" | "failed" | "unknown",
  "senderName": string | null,
  "recipientHint": string | null,
  "confidence": number,
  "visualWarnings": string[]
}`;

  const startedAt = Date.now();
  let lastError: Error | null = null;

  for (const model of GEMINI_CANDIDATE_MODELS) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType: params.mimeType,
                    data: base64Data,
                  },
                },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
        18000,
        'Receipt parsing timed out'
      );

      const text = response.text?.trim();
      if (!text) continue;

      const cleanedJson = text
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const raw = JSON.parse(cleanedJson);
      const latencyMs = Date.now() - startedAt;

      const parsedProvider: RemittanceProvider =
        raw.provider === 'grabpay' ||
        raw.provider === 'gcash' ||
        raw.provider === 'maya' ||
        raw.provider === 'bank_transfer' ||
        raw.provider === 'other'
          ? raw.provider
          : 'unknown';

      const parsed: ParsedRemittanceReceipt = {
        isPaymentScreenshot: Boolean(raw.isPaymentScreenshot),
        provider: parsedProvider,
        amount: Number(raw.amount || 0),
        referenceNumber:
          typeof raw.referenceNumber === 'string' && raw.referenceNumber.trim()
            ? raw.referenceNumber.trim()
            : null,
        receiptDateTimeISO:
          typeof raw.receiptDateTimeISO === 'string' && raw.receiptDateTimeISO.trim()
            ? raw.receiptDateTimeISO.trim()
            : null,
        transferStatus:
          raw.transferStatus === 'completed' ||
          raw.transferStatus === 'pending' ||
          raw.transferStatus === 'failed'
            ? raw.transferStatus
            : 'unknown',
        senderName: typeof raw.senderName === 'string' ? raw.senderName.trim() || null : null,
        recipientHint:
          typeof raw.recipientHint === 'string' ? raw.recipientHint.trim() || null : null,
        confidence: Math.min(1, Math.max(0, Number(raw.confidence ?? 0.5))),
        visualWarnings: Array.isArray(raw.visualWarnings)
          ? raw.visualWarnings.map(String).slice(0, 5)
          : [],
      };

      return {
        parsed,
        model,
        inputTokens: response.usageMetadata?.promptTokenCount || 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
        latencyMs,
      };
    } catch (err: any) {
      lastError = err;
    }
  }

  throw lastError || new Error('Failed to parse payment screenshot with Gemini Vision.');
}
