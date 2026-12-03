'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import {
  Download,
  Share2,
  Copy,
  Check,
  QrCode,
  PauseCircle,
  AlertCircle,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TenviIcon } from '@/components/ui/TenviIcon';
import { parseCardStyle } from '@/components/Cards/CardThemeTokens';
import { sanitizeQrDownloadFilename } from '@/lib/savings/qrShare';

export interface PublicQrShareClientProps {
  valid: boolean;
  reason?: 'not_found' | 'paused';
  token: string;
  institutionName?: string;
  accountName?: string;
  accountType?: string;
  accountNumberLast4?: string | null;
  colorTheme?: string;
  qrImageUrl?: string;
  qrCodeMime?: string | null;
}

function getAccountTypeLabel(type?: string): string {
  switch (type) {
    case 'digital_bank':
      return 'Digital Bank';
    case 'traditional_bank':
      return 'Bank Account';
    case 'ewallet':
      return 'E-Wallet';
    case 'cash':
      return 'Vault';
    default:
      return 'Account';
  }
}

export function PublicQrShareClient({
  valid,
  reason,
  institutionName = 'Bank Account',
  accountName = 'Savings',
  accountType,
  accountNumberLast4,
  colorTheme = 'emerald',
  qrImageUrl,
  qrCodeMime,
}: PublicQrShareClientProps) {
  const [copied, setCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const { theme } = parseCardStyle(colorTheme, accountName);

  const handleCopyLink = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success('QR link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy link automatically.');
    }
  };

  const handleDownload = async () => {
    if (!qrImageUrl) return;
    setIsDownloading(true);
    try {
      const response = await fetch(qrImageUrl);
      if (!response.ok) throw new Error('Unable to download');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const filename = sanitizeQrDownloadFilename(
        institutionName,
        accountName,
        qrCodeMime || blob.type
      );

      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success('QR image saved to your device.');
    } catch {
      toast.error('Failed to download QR image.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleShare = async () => {
    if (!qrImageUrl) return;
    setIsSharing(true);
    try {
      const shareTitle = `${institutionName} — ${accountName} QR`;
      const shareText = `Scan or save this QR code to transfer to ${institutionName} (${accountName}).`;
      const shareUrl = typeof window !== 'undefined' ? window.location.href : undefined;

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const response = await fetch(qrImageUrl);
          if (response.ok) {
            const blob = await response.blob();
            const filename = sanitizeQrDownloadFilename(
              institutionName,
              accountName,
              qrCodeMime || blob.type
            );
            const file = new File([blob], filename, { type: blob.type || 'image/png' });
            const withFiles: ShareData = {
              title: shareTitle,
              text: shareText,
              ...(shareUrl ? { url: shareUrl } : {}),
              files: [file],
            };
            if (typeof navigator.canShare === 'function' && navigator.canShare(withFiles)) {
              await navigator.share(withFiles);
              setIsSharing(false);
              return;
            }
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') {
            setIsSharing(false);
            return;
          }
        }

        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        setIsSharing(false);
        return;
      }

      await handleCopyLink();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        toast.error('Unable to open share sheet.');
      }
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <main className="min-h-dvh bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-2.5">
          <TenviIcon variant="solid" className="size-8 rounded-xl shadow-xs" />
          <span className="text-sm font-semibold tracking-tight text-foreground">
            Tenvi Pay QR
          </span>
        </div>

        {!valid ? (
          <div className="rounded-3xl bg-card shadow-card p-6 sm:p-8 text-center space-y-3">
            <div className="mx-auto size-12 rounded-2xl bg-muted flex items-center justify-center text-muted-foreground">
              {reason === 'paused' ? (
                <PauseCircle className="size-6 text-warning" />
              ) : (
                <AlertCircle className="size-6 text-danger" />
              )}
            </div>
            <h1 className="text-title text-foreground">
              {reason === 'paused' ? 'QR sharing is paused' : 'QR code unavailable'}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {reason === 'paused'
                ? `The owner of ${institutionName} (${accountName}) temporarily paused this public QR link.`
                : 'This QR share link may have been removed, expired, or regenerated.'}
            </p>
          </div>
        ) : (
          <div className="rounded-3xl bg-card shadow-overlay overflow-hidden">
            {/* Solid Colored Card Header */}
            <div
              className="p-5 sm:p-6 text-white flex items-start justify-between gap-3"
              style={{ backgroundColor: theme.bgHex || theme.accentHex }}
            >
              <div className="min-w-0">
                <span className="text-xs font-medium uppercase tracking-wider text-white/80 block">
                  {institutionName}
                </span>
                <h1 className="text-lg sm:text-xl font-bold leading-snug text-white break-words mt-0.5">
                  {accountName}
                </h1>
                {accountNumberLast4 && (
                  <p className="font-mono text-xs text-white/85 mt-1 tracking-wider">
                    •••• {accountNumberLast4}
                  </p>
                )}
              </div>

              <span className="shrink-0 whitespace-nowrap text-xs font-semibold px-3 py-1 rounded-full bg-white/15 text-white">
                {getAccountTypeLabel(accountType)}
              </span>
            </div>

            {/* Crisp White Scannable QR Frame */}
            <div className="p-5 sm:p-6 space-y-5">
              <div className="rounded-2xl bg-muted/40 p-4 flex flex-col items-center gap-3">
                <div className="bg-white rounded-2xl p-4 shadow-card w-full max-w-[290px] aspect-square flex items-center justify-center">
                  {qrImageUrl ? (
                    <img
                      src={qrImageUrl}
                      alt={`${institutionName} ${accountName} QR code`}
                      className="size-full object-contain select-none"
                    />
                  ) : (
                    <QrCode className="size-16 text-muted-foreground" />
                  )}
                </div>

                <p className="text-xs text-muted-foreground text-center leading-relaxed max-w-xs">
                  Scan with GCash, Maya, SeaBank, GoTyme, BPI, BDO, or any QRPh / InstaPay banking app.
                </p>
              </div>

              {/* Action Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="min-h-12 h-12 font-semibold gap-2"
                >
                  {isDownloading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  <span>Save QR image</span>
                </Button>

                <Button
                  type="button"
                  variant="soft"
                  onClick={handleShare}
                  disabled={isSharing}
                  className="min-h-12 h-12 font-semibold gap-2"
                >
                  {isSharing ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Share2 className="size-4" />
                  )}
                  <span>Share</span>
                </Button>
              </div>

              <Button
                type="button"
                variant="ghost"
                onClick={handleCopyLink}
                className="w-full min-h-11 h-11 text-sm font-medium text-muted-foreground hover:text-foreground gap-2"
              >
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                <span>{copied ? 'Link copied to clipboard' : 'Copy share link'}</span>
              </Button>
            </div>
          </div>
        )}

        <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground text-center">
          <ShieldCheck className="size-3.5 text-success shrink-0" />
          <span>Shared safely via Tenvi · Account balances stay private</span>
        </p>
      </div>
    </main>
  );
}
