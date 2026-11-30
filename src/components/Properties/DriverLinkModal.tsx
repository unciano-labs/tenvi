'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import {
  Link2,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Property, PropertyUploadLink } from '@/types';
import { upsertPropertyUploadLinkAction } from '@/app/actions/propertyRemittances';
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

interface DriverLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  property: Property;
  uploadLink: PropertyUploadLink | null;
  onLinkUpdated: (link: PropertyUploadLink) => void;
}

const STALE_OPTIONS = [
  { hours: 24, label: '24 hours' },
  { hours: 48, label: '48 hours (Default)' },
  { hours: 72, label: '72 hours' },
  { hours: 168, label: '7 days' },
] as const;

export function DriverLinkModal({
  isOpen,
  onClose,
  property,
  uploadLink,
  onLinkUpdated,
}: DriverLinkModalProps) {
  const [label, setLabel] = useState(uploadLink?.label || `${property.name} Driver`);
  const [isActive, setIsActive] = useState(uploadLink?.is_active ?? true);
  const [staleHours, setStaleHours] = useState(uploadLink?.stale_threshold_hours ?? 48);
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const resolvedShareUrl = useMemo(() => {
    if (!uploadLink) return '';
    if (uploadLink.share_path && typeof window !== 'undefined') {
      return `${window.location.origin}${uploadLink.share_path}`;
    }
    if (uploadLink.share_url && typeof window !== 'undefined') {
      try {
        const parsed = new URL(uploadLink.share_url);
        return `${window.location.origin}${parsed.pathname}`;
      } catch {
        return uploadLink.share_url;
      }
    }
    return uploadLink.share_url || '';
  }, [uploadLink]);

  useEffect(() => {
    if (isOpen) {
      setLabel(uploadLink?.label || `${property.name} Driver`);
      setIsActive(uploadLink?.is_active ?? true);
      setStaleHours(uploadLink?.stale_threshold_hours ?? 48);
      setCopied(false);
    }
  }, [isOpen, uploadLink, property.name]);

  const handleSaveOrGenerate = async (regenerate = false) => {
    if (regenerate) {
      const ok = await confirmModal({
        title: 'Regenerate Driver Link?',
        description:
          'The old upload URL will stop working immediately. Make sure to send the new link to your driver.',
        confirmText: 'Regenerate Link',
        variant: 'danger',
      });
      if (!ok) return;
    }

    setIsSaving(true);
    const res = await upsertPropertyUploadLinkAction({
      propertyId: property.id,
      regenerate,
      label: label.trim() || null,
      isActive,
      staleThresholdHours: staleHours,
    });
    setIsSaving(false);

    if (!res.success || !res.link) {
      toast.error(res.error || 'Failed to update driver upload link.');
      return;
    }

    onLinkUpdated(res.link);
    toast.success(
      regenerate
        ? 'New driver upload link generated!'
        : uploadLink
        ? 'Driver upload link settings saved.'
        : 'Driver upload link ready!'
    );
  };

  const handleCopy = async () => {
    if (!resolvedShareUrl) return;
    try {
      await navigator.clipboard.writeText(resolvedShareUrl);
      setCopied(true);
      toast.success('Driver link copied to clipboard!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Unable to copy automatically. Please copy the URL manually.');
    }
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="max-w-lg">
        <ResponsiveDialogHeader className="pr-10 sm:pr-12">
          <ResponsiveDialogTitle className="flex items-center gap-2">
            <Link2 className="size-5 text-primary" />
            Driver Boundary Upload Link
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Share a dedicated GrabPay / GCash screenshot upload page scoped strictly to{' '}
            <strong>{property.name}</strong>.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody>
          <div className="space-y-5">
            {resolvedShareUrl ? (
              <div className="rounded-2xl bg-muted/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge
                    variant={isActive ? 'success' : 'warning'}
                    className="text-2xs font-bold gap-1"
                  >
                    <ShieldCheck className="size-3" />
                    {isActive ? 'Active (Ready for Driver)' : 'Paused'}
                  </Badge>
                  {uploadLink?.last_used_at && (
                    <span className="text-2xs text-muted-foreground">
                      Last upload: {new Date(uploadLink.last_used_at).toLocaleDateString()}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={resolvedShareUrl}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="text-xs font-mono bg-background"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleCopy}
                    className="rounded-xl shrink-0 gap-1.5"
                  >
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <a
                    href={resolvedShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <ExternalLink className="size-3.5" />
                    Open driver upload page
                  </a>

                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => handleSaveOrGenerate(true)}
                    disabled={isSaving}
                    className="text-xs text-muted-foreground hover:text-destructive gap-1"
                  >
                    <RefreshCw className="size-3" />
                    Regenerate URL
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-muted/50 p-5 text-center space-y-3">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  No driver link generated yet. Create a secure, zero-login link so your driver can submit GrabPay & GCash screenshots directly to this vehicle&apos;s calendar.
                </p>
                <Button
                  type="button"
                  onClick={() => handleSaveOrGenerate(false)}
                  disabled={isSaving}
                  className="rounded-2xl font-bold gap-2"
                >
                  {isSaving && <Loader2 className="size-4 animate-spin" />}
                  Generate Driver Upload Link
                </Button>
              </div>
            )}

            {/* Configuration */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-muted/40">
                <div>
                  <span className="text-sm font-semibold text-foreground block">
                    Accept Driver Uploads
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Pause anytime without deleting the link
                  </span>
                </div>
                <Switch checked={isActive} onCheckedChange={setIsActive} />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground block">
                  Driver / Shift Label (shown on upload page)
                </label>
                <Input
                  type="text"
                  maxLength={120}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Regular Shift — GrabPay / GCash"
                  className="text-base sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground block">
                  Flag screenshots older than
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {STALE_OPTIONS.map((opt) => (
                    <button
                      key={opt.hours}
                      type="button"
                      onClick={() => setStaleHours(opt.hours)}
                      className={`no-spring min-h-9 px-2 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                        staleHours === opt.hours
                          ? 'bg-primary text-primary-foreground shadow-2xs'
                          : 'bg-muted text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-2xs text-muted-foreground">
                  Older receipts still log and notify the driver, but get flagged for manual review. Duplicate images and Reference Nos. are always blocked.
                </p>
              </div>
            </div>

            {uploadLink && (
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button type="button" variant="soft" onClick={onClose}>
                  Close
                </Button>
                <Button
                  type="button"
                  onClick={() => handleSaveOrGenerate(false)}
                  disabled={isSaving}
                  className="gap-1.5"
                >
                  {isSaving && <Loader2 className="size-4 animate-spin" />}
                  Save Link Settings
                </Button>
              </div>
            )}
          </div>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
