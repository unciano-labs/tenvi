'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import {
  QrCode,
  Upload,
  Share2,
  Copy,
  Check,
  Download,
  RefreshCw,
  Trash2,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Maximize2,
  Minimize2,
  Crop,
} from 'lucide-react';
import { QrImageCropper } from '@/components/Forms/QrImageCropper';
import { SavingsAccount } from '@/types';
import {
  uploadSavingsQrAction,
  updateSavingsQrShareSettingsAction,
  deleteSavingsQrAction,
} from '@/app/actions/savings';
import {
  MAX_SAVINGS_QR_BYTES,
  sanitizeQrDownloadFilename,
} from '@/lib/savings/qrShare';
import { confirmModal } from '@/components/ui/GlobalDialog';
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
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';

interface SavingsQrModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: SavingsAccount | null;
  onAccountQrUpdated: (accountId: string, patch: Partial<SavingsAccount>) => void;
}

export function SavingsQrModal({
  isOpen,
  onClose,
  account,
  onAccountQrUpdated,
}: SavingsQrModalProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [isUpdatingShare, setIsUpdatingShare] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isExpandedView, setIsExpandedView] = useState(false);

  const [localQrUrl, setLocalQrUrl] = useState<string | null>(null);
  const [localSharePath, setLocalSharePath] = useState<string | null>(null);
  const [localShareEnabled, setLocalShareEnabled] = useState<boolean>(true);
  const [localMime, setLocalMime] = useState<string | null>(null);
  const [pendingCropUrl, setPendingCropUrl] = useState<string | null>(null);
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);

  useEffect(() => {
    return () => {
      if (pendingCropUrl && pendingCropUrl.startsWith('blob:')) {
        URL.revokeObjectURL(pendingCropUrl);
      }
    };
  }, [pendingCropUrl]);

  const clearPendingCrop = () => {
    if (pendingCropUrl && pendingCropUrl.startsWith('blob:')) {
      URL.revokeObjectURL(pendingCropUrl);
    }
    setPendingCropUrl(null);
    setPendingCropFile(null);
  };

  useEffect(() => {
    if (isOpen && account) {
      setLocalQrUrl(account.qr_image_url || null);
      setLocalSharePath(account.qr_share_path || null);
      setLocalShareEnabled(account.qr_share_enabled ?? true);
      setLocalMime(account.qr_code_mime || null);
      setCopied(false);
      setIsExpandedView(false);
      clearPendingCrop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, account]);

  const resolvedShareUrl = useMemo(() => {
    if (!localSharePath) return '';
    if (typeof window !== 'undefined') {
      return `${window.location.origin}${localSharePath}`;
    }
    return localSharePath;
  }, [localSharePath]);

  const uploadQrFile = async (file: File) => {
    if (!account) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    const res = await uploadSavingsQrAction(account.id, formData);
    setIsUploading(false);

    if (res?.error || !res?.qrImageUrl) {
      toast.error(res?.error || 'Failed to upload QR code.');
      return;
    }

    const patch: Partial<SavingsAccount> = {
      qr_image_url: res.qrImageUrl,
      qr_share_path: res.qrSharePath ?? null,
      qr_share_enabled: res.qrShareEnabled ?? true,
      qr_updated_at: res.qrUpdatedAt ?? new Date().toISOString(),
      qr_code_mime: res.qrCodeMime ?? null,
      qr_code_path: 'uploaded',
    };

    setLocalQrUrl(res.qrImageUrl);
    setLocalSharePath(res.qrSharePath ?? null);
    setLocalShareEnabled(res.qrShareEnabled ?? true);
    setLocalMime(res.qrCodeMime ?? null);
    clearPendingCrop();
    onAccountQrUpdated(account.id, patch);
    toast.success('QR code saved and ready to scan!');
  };

  const handleFileSelected = (file: File | null | undefined) => {
    if (!account || !file) return;

    if (file.size > MAX_SAVINGS_QR_BYTES) {
      toast.error('QR code image must be 8 MB or smaller.');
      return;
    }

    if (file.type && file.type.toLowerCase().includes('svg')) {
      toast.error('SVG files are not supported. Please upload a PNG, JPG, WebP, or HEIC image.');
      return;
    }

    if (pendingCropUrl && pendingCropUrl.startsWith('blob:')) {
      URL.revokeObjectURL(pendingCropUrl);
    }
    setPendingCropFile(file);
    setPendingCropUrl(URL.createObjectURL(file));
  };

  const handleCopyLink = async () => {
    if (!resolvedShareUrl) return;
    try {
      await navigator.clipboard.writeText(resolvedShareUrl);
      setCopied(true);
      toast.success('Shareable QR link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy automatically. Please copy the link manually.');
    }
  };

  const handleDownload = async () => {
    if (!account || !localQrUrl) return;
    setIsDownloading(true);
    try {
      const response = await fetch(localQrUrl);
      if (!response.ok) throw new Error('Failed to fetch QR image');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const filename = sanitizeQrDownloadFilename(
        account.institution_name,
        account.name,
        localMime || blob.type
      );

      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success('QR code downloaded.');
    } catch {
      toast.error('Unable to download QR image. Please try again.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleNativeShare = async () => {
    if (!account || !localQrUrl) return;
    setIsSharing(true);
    try {
      const shareTitle = `${account.institution_name} — ${account.name} QR`;
      const shareText = `Scan or save this QR code to send to ${account.institution_name} (${account.name}).`;
      const shareUrl = localShareEnabled && resolvedShareUrl ? resolvedShareUrl : undefined;

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const response = await fetch(localQrUrl);
          if (response.ok) {
            const blob = await response.blob();
            const filename = sanitizeQrDownloadFilename(
              account.institution_name,
              account.name,
              localMime || blob.type
            );
            const file = new File([blob], filename, { type: blob.type || 'image/png' });
            const shareDataWithFile: ShareData = {
              title: shareTitle,
              text: shareText,
              ...(shareUrl ? { url: shareUrl } : {}),
              files: [file],
            };
            if (typeof navigator.canShare === 'function' && navigator.canShare(shareDataWithFile)) {
              await navigator.share(shareDataWithFile);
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

        if (shareUrl) {
          await navigator.share({
            title: shareTitle,
            text: shareText,
            url: shareUrl,
          });
          setIsSharing(false);
          return;
        }
      }

      if (shareUrl) {
        await handleCopyLink();
      } else {
        await handleDownload();
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        toast.error('Unable to open share sheet.');
      }
    } finally {
      setIsSharing(false);
    }
  };

  const handleToggleShare = async (checked: boolean) => {
    if (!account) return;
    const prev = localShareEnabled;
    setLocalShareEnabled(checked);
    setIsUpdatingShare(true);

    const res = await updateSavingsQrShareSettingsAction({
      accountId: account.id,
      shareEnabled: checked,
    });
    setIsUpdatingShare(false);

    if (res?.error) {
      setLocalShareEnabled(prev);
      toast.error(res.error);
      return;
    }

    onAccountQrUpdated(account.id, {
      qr_share_enabled: res.qrShareEnabled ?? checked,
      qr_share_path: res.qrSharePath ?? localSharePath,
    });
    toast.success(checked ? 'Public QR link enabled.' : 'Public QR link paused.');
  };

  const handleRegenerateLink = async () => {
    if (!account) return;
    const ok = await confirmModal({
      title: 'Regenerate QR share link?',
      description:
        'The previous share URL will stop working immediately. Anyone with the old link will need the new URL.',
      confirmText: 'Regenerate link',
      variant: 'danger',
    });
    if (!ok) return;

    setIsUpdatingShare(true);
    const res = await updateSavingsQrShareSettingsAction({
      accountId: account.id,
      regenerateToken: true,
    });
    setIsUpdatingShare(false);

    if (res?.error) {
      toast.error(res.error);
      return;
    }

    setLocalSharePath(res.qrSharePath ?? null);
    setLocalShareEnabled(res.qrShareEnabled ?? true);
    onAccountQrUpdated(account.id, {
      qr_share_path: res.qrSharePath ?? null,
      qr_share_enabled: res.qrShareEnabled ?? true,
    });
    toast.success('New shareable QR link created.');
  };

  const handleRemoveQr = async () => {
    if (!account) return;
    const ok = await confirmModal({
      title: 'Remove QR code?',
      description:
        'This removes the uploaded QR code from this card and disables its public share link.',
      confirmText: 'Remove QR',
      variant: 'danger',
    });
    if (!ok) return;

    setIsRemoving(true);
    const res = await deleteSavingsQrAction(account.id);
    setIsRemoving(false);

    if (res?.error) {
      toast.error(res.error);
      return;
    }

    setLocalQrUrl(null);
    setLocalSharePath(null);
    setLocalMime(null);
    onAccountQrUpdated(account.id, {
      qr_code_path: null,
      qr_code_mime: null,
      qr_image_url: null,
      qr_share_path: null,
      qr_updated_at: null,
    });
    toast.success('QR code removed.');
  };

  return (
    <ResponsiveDialog
      open={isOpen && !!account}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogContent className="max-w-lg">
        <ResponsiveDialogHeader className="pr-10 sm:pr-12">
          <div className="flex items-center gap-3">
            <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <QrCode className="size-5" />
            </div>
            <div className="min-w-0">
              <ResponsiveDialogTitle>
                {localQrUrl ? 'Scan & share QR code' : 'Upload account QR code'}
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="truncate">
                {account
                  ? `${account.institution_name} · ${account.name}${
                      account.account_number_last4 ? ` (••${account.account_number_last4})` : ''
                    }`
                  : ''}
              </ResponsiveDialogDescription>
            </div>
          </div>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody className="space-y-5">
          {account && pendingCropUrl ? (
            <QrImageCropper
              imageUrl={pendingCropUrl}
              fileName={pendingCropFile?.name || `${account.institution_name}-${account.name}.png`}
              isBusy={isUploading}
              confirmLabel={pendingCropFile ? 'Crop & upload' : 'Save cropped QR'}
              onConfirmCropped={uploadQrFile}
              onUseOriginal={pendingCropFile ? () => uploadQrFile(pendingCropFile) : undefined}
              onCancel={clearPendingCrop}
            />
          ) : account && localQrUrl ? (
            <>
              {/* High-contrast Scannable QR Frame (always crisp white quiet zone) */}
              <div className="rounded-3xl bg-muted/50 p-4 sm:p-5 flex flex-col items-center gap-3">
                <div className="w-full flex items-center justify-between gap-2">
                  <span className="text-label text-muted-foreground">
                    Point any banking or wallet app camera here
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsExpandedView((prev) => !prev)}
                    className="no-spring inline-flex items-center gap-1 rounded-full bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-xs hover:bg-muted cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={isExpandedView ? 'Shrink QR preview' : 'Enlarge QR preview'}
                  >
                    {isExpandedView ? (
                      <>
                        <Minimize2 className="size-3.5" />
                        <span>Compact</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="size-3.5" />
                        <span>Enlarge</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Pure #FFFFFF quiet zone so dark mode never breaks QR contrast */}
                <div
                  className={`bg-white rounded-2xl p-3 sm:p-4 shadow-card flex items-center justify-center transition-all duration-(--motion-base) ease-(--ease-out) ${
                    isExpandedView ? 'w-full max-w-[340px] aspect-square' : 'w-56 h-56 sm:w-64 sm:h-64'
                  }`}
                >
                  <img
                    src={localQrUrl}
                    alt={`${account.institution_name} ${account.name} QR code`}
                    className="size-full object-contain select-none"
                  />
                </div>

                <div className="text-center space-y-0.5">
                  <p className="text-sm font-semibold text-foreground">
                    {account.institution_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {account.name}
                    {account.account_number_last4 ? ` · •••• ${account.account_number_last4}` : ''}
                  </p>
                </div>
              </div>

              {/* Primary Share & Save Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Button
                  type="button"
                  onClick={handleNativeShare}
                  disabled={isSharing}
                  className="min-h-12 h-12 sm:h-11 sm:min-h-11 font-semibold gap-2"
                >
                  {isSharing ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Share2 className="size-4" />
                  )}
                  <span>Share QR</span>
                </Button>

                <Button
                  type="button"
                  variant="soft"
                  onClick={handleCopyLink}
                  disabled={!resolvedShareUrl || !localShareEnabled}
                  className="min-h-12 h-12 sm:h-11 sm:min-h-11 font-semibold gap-2"
                >
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  <span>{copied ? 'Copied' : 'Copy link'}</span>
                </Button>

                <Button
                  type="button"
                  variant="soft"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  className="min-h-12 h-12 sm:h-11 sm:min-h-11 font-semibold gap-2"
                >
                  {isDownloading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  <span>Download</span>
                </Button>
              </div>

              {/* Shareable Public Link Settings */}
              <div className="rounded-2xl bg-muted/50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        Public share link
                      </span>
                      <Badge
                        variant={localShareEnabled ? 'success' : 'warning'}
                        className="text-2xs font-semibold gap-1"
                      >
                        <ShieldCheck className="size-3" />
                        {localShareEnabled ? 'Active' : 'Paused'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Shows only this QR code and bank label — balances stay private.
                    </p>
                  </div>
                  <Switch
                    checked={localShareEnabled}
                    disabled={isUpdatingShare}
                    onCheckedChange={handleToggleShare}
                    aria-label="Toggle public QR link"
                  />
                </div>

                {resolvedShareUrl && (
                  <div className="space-y-2">
                    <Input
                      readOnly
                      value={resolvedShareUrl}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      className="h-12 sm:h-10 text-base sm:text-xs font-mono bg-card"
                      aria-label="Shareable QR link"
                    />
                    <div className="flex items-center justify-between gap-2">
                      {localShareEnabled ? (
                        <a
                          href={resolvedShareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline min-h-9"
                        >
                          <ExternalLink className="size-3.5" />
                          Open public QR page
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Link is paused for visitors
                        </span>
                      )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={isUpdatingShare}
                        onClick={handleRegenerateLink}
                        className="text-xs text-muted-foreground hover:text-foreground gap-1"
                      >
                        <RefreshCw className="size-3" />
                        Regenerate link
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Crop / Replace / Remove QR Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    disabled={isUploading || isRemoving}
                    onClick={() => {
                      setPendingCropFile(null);
                      setPendingCropUrl(localQrUrl);
                    }}
                    className="min-h-11 sm:min-h-10 gap-1.5"
                  >
                    <Crop className="size-4" />
                    <span>Crop QR</span>
                  </Button>

                  <div className="relative inline-flex">
                    <Button
                      type="button"
                      variant="soft"
                      size="sm"
                      disabled={isUploading || isRemoving}
                      className="min-h-11 sm:min-h-10 gap-2 pointer-events-none"
                    >
                      {isUploading ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Upload className="size-4" />
                      )}
                      <span>{isUploading ? 'Uploading...' : 'Replace'}</span>
                    </Button>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/heic"
                      aria-label="Replace QR code image"
                      disabled={isUploading || isRemoving}
                      onClick={(e) => {
                        e.currentTarget.value = '';
                      }}
                      onChange={(e) => handleFileSelected(e.target.files?.[0])}
                      className="absolute inset-0 size-full opacity-0 cursor-pointer touch-manipulation"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRemoveQr}
                  disabled={isUploading || isRemoving}
                  className="min-h-11 sm:min-h-10 text-danger hover:bg-lighterror gap-1.5"
                >
                  {isRemoving ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Trash2 className="size-4" />
                  )}
                  <span>Remove QR</span>
                </Button>
              </div>
            </>
          ) : (
            /* Empty Upload State */
            <div className="space-y-4">
              <div className="relative rounded-3xl bg-muted/50 hover:bg-muted/75 transition-colors duration-(--motion-fast) p-6 sm:p-8 text-center flex flex-col items-center gap-3 cursor-pointer">
                <div className="size-14 rounded-2xl bg-card shadow-card flex items-center justify-center text-primary">
                  {isUploading ? (
                    <Loader2 className="size-6 animate-spin" />
                  ) : (
                    <Upload className="size-6" />
                  )}
                </div>

                <div className="space-y-1 max-w-xs">
                  <p className="text-sm font-semibold text-foreground">
                    {isUploading ? 'Uploading QR code...' : 'Tap to upload QR code image'}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Upload your InstaPay, QRPh, GCash, Maya, or bank QR screenshot (PNG, JPG, WebP, or HEIC up to 8 MB).
                  </p>
                </div>

                <span className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm">
                  {isUploading ? 'Saving...' : 'Choose QR image'}
                </span>

                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/heic"
                  aria-label="Upload QR code image"
                  disabled={isUploading}
                  onClick={(e) => {
                    e.currentTarget.value = '';
                  }}
                  onChange={(e) => handleFileSelected(e.target.files?.[0])}
                  className="absolute inset-0 size-full opacity-0 cursor-pointer touch-manipulation"
                />
              </div>

              <p className="text-xs text-muted-foreground text-center">
                Once uploaded, the QR appears right on this card and gets a private shareable link you can pause anytime.
              </p>
            </div>
          )}
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
