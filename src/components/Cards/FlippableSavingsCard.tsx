'use client';

import React, { useState, useEffect } from 'react';
import { SavingsAccount } from '@/types';
import { formatMoney } from '@/lib/finance/calculations';
import {
  parseCardStyle,
  formatCardStyle,
  CARD_ACCENTS,
  CARD_PATTERNS,
  CardAccentId,
  CardPatternId,
  CardPatternOverlay,
  EmvChip,
  ContactlessWave,
} from './CardThemeTokens';
import { CardColorPicker } from './CardColorPicker';
import { updateSavingsThemeAction } from '@/app/actions/savings';
import { toast } from 'sonner';
import {
  RotateCcw,
  Trash2,
  Palette,
  MoreVertical,
  Sparkles,
  ArrowUpDown,
  QrCode,
  Share2,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';

interface FlippableSavingsCardProps {
  account: SavingsAccount;
  transactions?: any[];
  onOpenBalanceModal: (account: SavingsAccount) => void;
  onOpenQrModal: (account: SavingsAccount) => void;
  onDelete: (id: string) => void;
}

export function FlippableSavingsCard({
  account,
  transactions = [],
  onOpenBalanceModal,
  onOpenQrModal,
  onDelete,
}: FlippableSavingsCardProps) {
  const [isFlipped, setIsFlipped] = useState(false);
  const [isThemePopoverOpen, setIsThemePopoverOpen] = useState(false);

  // Per-card color state initialized from account.color or account.color_theme
  const initialStyle = (account as any).color || account.color_theme || 'emerald';
  const [localStyle, setLocalStyle] = useState<string>(initialStyle);

  useEffect(() => {
    const current = (account as any).color || account.color_theme || 'emerald';
    setLocalStyle(current);
  }, [(account as any).color, account.color_theme]);

  // Parse solid accent and pattern from localStyle
  const { theme, themeId, pattern } = parseCardStyle(localStyle, account.name);

  const balance = Number(account.current_balance || 0);
  const target = Number(account.target_amount || 0);
  const progress = target > 0 ? Math.min(100, Math.round((balance / target) * 100)) : null;

  const connectedTxs = (transactions || []).filter(
    (t) => t.savings_id === account.id || t.transfer_to_savings_id === account.id
  );

  const handleCardClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const interactive = target.closest(
      'button, a, input, select, [role="menuitem"], [data-no-flip="true"]'
    );
    if (interactive && interactive !== e.currentTarget) {
      return;
    }
    setIsFlipped((prev) => !prev);
  };

  const handleChangeAccent = async (newAccent: string) => {
    const packed = formatCardStyle(newAccent, 'visa', pattern);
    const prev = localStyle;
    setLocalStyle(packed);
    const res = await updateSavingsThemeAction(account.id, packed);
    if (res?.error) {
      setLocalStyle(prev);
      toast.error(res.error);
    } else {
      toast.success('Account accent updated!');
    }
  };

  const handleChangePattern = async (newPatternId: CardPatternId) => {
    const packed = formatCardStyle(themeId, 'visa', newPatternId);
    const prev = localStyle;
    setLocalStyle(packed);
    const res = await updateSavingsThemeAction(account.id, packed);
    if (res?.error) {
      setLocalStyle(prev);
      toast.error(res.error);
    } else {
      toast.success('Account pattern updated!');
    }
  };

  const getAccountTypeLabel = (type: string) => {
    switch (type) {
      case 'digital_bank':
        return 'Digital Bank';
      case 'traditional_bank':
        return 'Traditional Bank';
      case 'ewallet':
        return 'E-Wallet';
      case 'cash':
        return 'Cash Envelope';
      default:
        return 'Savings Vault';
    }
  };

  return (
    <div className="flex flex-col items-center group/card w-full max-w-sm mx-auto">
      {/* 3D Perspective Card Container with Hover Effects */}
      <div
        className="@container w-full relative perspective-1200 [perspective:1200px] select-none cursor-pointer rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        style={{
          aspectRatio: '1.58 / 1',
          minHeight: '215px',
          WebkitPerspective: '1200px',
          perspective: '1200px',
        }}
        onClick={handleCardClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsFlipped((prev) => !prev);
          }
        }}
        aria-label={`${account.institution_name} ${account.name}. Click to flip card.`}
      >
        <div
          className={`size-full relative transition-transform duration-500 ease-(--ease-in-out) preserve-3d [transform-style:preserve-3d] ${
            isFlipped ? '[transform:rotateY(180deg)]' : ''
          }`}
          style={{
            WebkitTransformStyle: 'preserve-3d',
            transformStyle: 'preserve-3d',
            WebkitTransform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
            transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
          }}
        >
          {/* ================= CARD FRONT (Minimal Solid) ================= */}
          <div
            className={`absolute inset-0 size-full rounded-[22px] p-4 sm:p-5 text-white flex flex-col justify-between ${theme.bgColor} ${theme.glowShadow} backface-hidden [backface-visibility:hidden] ${
              isFlipped ? 'opacity-0 pointer-events-none invisible' : 'opacity-100 pointer-events-auto visible'
            }`}
            style={{
              backgroundColor: theme.bgHex || theme.accentHex,
              WebkitBackfaceVisibility: 'hidden',
              backfaceVisibility: 'hidden',
              WebkitTransform: 'rotateY(0deg) translateZ(1px)',
              transform: 'rotateY(0deg) translateZ(1px)',
              zIndex: isFlipped ? 1 : 2,
              opacity: isFlipped ? 0 : 1,
              visibility: isFlipped ? 'hidden' : 'visible',
              transition: 'transform 500ms var(--ease-in-out), opacity 350ms var(--ease-in-out), visibility 350ms',
            }}
          >
            {/* Background Pattern Overlay */}
            <CardPatternOverlay pattern={pattern} accentHex={theme.accentHex} />

            {/* Front Top: Institution & Nickname */}
            <div className="relative z-10 flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-xs font-medium uppercase tracking-wider text-white/80 block">
                  {account.institution_name}
                </span>
                <h3 className="text-base font-semibold leading-snug text-white whitespace-normal break-words">
                  {account.name}
                </h3>
              </div>

              {/* Quick QR + Accent & Pattern Picker Triggers */}
              <div className="flex items-center gap-1.5 shrink-0" data-no-flip="true">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenQrModal(account);
                  }}
                  className="no-spring size-9 -mt-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white/90 hover:text-white flex items-center justify-center transition-colors duration-(--motion-fast) cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  title={account.qr_image_url ? 'Scan & share QR code' : 'Upload QR code'}
                  aria-label={account.qr_image_url ? 'Scan & share QR code' : 'Upload QR code'}
                >
                  <QrCode className="size-3.5" />
                </button>

                <Popover open={isThemePopoverOpen} onOpenChange={setIsThemePopoverOpen}>
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        className="no-spring size-9 -mr-1.5 -mt-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 hover:text-white flex items-center justify-center transition-colors duration-(--motion-fast) cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                        title="Change card accent and pattern"
                        aria-label="Change card accent and pattern"
                      />
                    }
                  >
                    <Palette className="size-3.5" />
                  </PopoverTrigger>
                  <PopoverContent
                    side="bottom"
                    align="end"
                    className="w-72 sm:w-80 p-4 rounded-2xl bg-popover text-popover-foreground shadow-lift gap-4 z-50"
                  >
                    <CardColorPicker
                      compact
                      currentColor={themeId || localStyle.split(':')[0]}
                      onChange={(c) => handleChangeAccent(c)}
                      label="Vault Color"
                    />

                    {/* Pattern Selector (20 patterns) */}
                    <div>
                      <span className="text-label text-muted-foreground block mb-2">
                        Background pattern ({CARD_PATTERNS.length} options)
                      </span>
                      <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                        {CARD_PATTERNS.map((p) => {
                          const isSelected = pattern === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleChangePattern(p.id)}
                              aria-pressed={isSelected}
                              className={`no-spring h-8 min-w-0 px-1 rounded-lg text-2xs font-medium block truncate cursor-pointer transition-colors duration-(--motion-fast) outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                isSelected
                                  ? 'bg-primary/10 text-primary font-semibold ring-1 ring-primary'
                                  : 'bg-muted/60 hover:bg-muted text-muted-foreground'
                              }`}
                              title={p.name}
                            >
                              {p.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {/* Front Middle: Uploaded QR Preview (or EMV Chip) + Balance */}
            <div className="relative z-10 flex items-center justify-between gap-3 my-auto py-1">
              {account.qr_image_url ? (
                <button
                  type="button"
                  data-no-flip="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenQrModal(account);
                  }}
                  className="no-spring group/qr relative size-14 sm:size-16 shrink-0 rounded-xl bg-white p-1 shadow-card overflow-hidden cursor-pointer outline-none transition-transform duration-(--motion-fast) hover:scale-105 focus-visible:ring-2 focus-visible:ring-white"
                  title="Tap to scan or share QR code"
                  aria-label={`Scan or share ${account.institution_name} ${account.name} QR code`}
                >
                  <img
                    src={account.qr_image_url}
                    alt={`${account.institution_name} QR code`}
                    className="size-full object-contain select-none"
                  />
                </button>
              ) : (
                <div className="flex shrink-0 items-center gap-2">
                  <EmvChip />
                  <ContactlessWave />
                </div>
              )}

              <div className="min-w-0 text-right">
                <span className="text-xs font-medium uppercase tracking-wider text-white/75 block">
                  Current Stash
                </span>
                <span className="num block text-[clamp(1.125rem,8cqi,1.5rem)] font-bold tracking-tight text-white leading-tight whitespace-nowrap">
                  {formatMoney(balance)}
                </span>
              </div>
            </div>

            {/* Front Bottom: Identifier / Dots + Type Badge */}
            <div className="relative z-10 flex items-end justify-between gap-2 pt-1">
              <div className="min-w-0 truncate font-mono text-xs sm:text-sm font-semibold tracking-[0.18em] text-white/80">
                {account.account_number_last4
                  ? `•••• •••• •••• ${account.account_number_last4}`
                  : 'VAULT SAVINGS'}
              </div>

              <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/15 text-white">
                {getAccountTypeLabel(account.account_type)}
              </span>
            </div>
          </div>

          {/* ================= CARD BACK (Details Solid) ================= */}
          <div
            className={`absolute inset-0 size-full rounded-[22px] p-4 sm:p-5 text-white flex flex-col justify-between ${theme.bgColor} ${theme.glowShadow} backface-hidden [backface-visibility:hidden] [transform:rotateY(180deg)] ${
              isFlipped ? 'opacity-100 pointer-events-auto visible' : 'opacity-0 pointer-events-none invisible'
            }`}
            style={{
              backgroundColor: theme.bgHex || theme.accentHex,
              WebkitBackfaceVisibility: 'hidden',
              backfaceVisibility: 'hidden',
              WebkitTransform: 'rotateY(180deg) translateZ(1px)',
              transform: 'rotateY(180deg) translateZ(1px)',
              zIndex: isFlipped ? 2 : 1,
              opacity: isFlipped ? 1 : 0,
              visibility: isFlipped ? 'visible' : 'hidden',
              transition: 'transform 500ms var(--ease-in-out), opacity 350ms var(--ease-in-out), visibility 350ms',
            }}
          >
            {/* Background Pattern Overlay */}
            <CardPatternOverlay pattern={pattern} accentHex={theme.accentHex} />

            {/* Back Top: Institution & Nickname + Action Menu */}
            <div className="relative z-10 flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-xs font-medium uppercase tracking-wider text-white/80 block">
                  {account.institution_name}
                </span>
                <h3 className="text-base font-semibold leading-snug text-white whitespace-normal break-words">
                  {account.name}
                </h3>
              </div>

              <div className="flex items-center gap-1 shrink-0" data-no-flip="true">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <button
                        type="button"
                        className="no-spring size-9 -mr-1.5 -mt-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/85 hover:text-white flex items-center justify-center transition-colors duration-(--motion-fast) cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                        aria-label="Account actions menu"
                        onClick={(e) => e.stopPropagation()}
                      />
                    }
                  >
                    <MoreVertical className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-48 p-1 rounded-xl shadow-lift bg-popover text-popover-foreground z-50 text-sm"
                  >
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenQrModal(account);
                      }}
                      className="min-h-10 px-2.5 py-2 text-sm font-medium cursor-pointer flex items-center gap-2 hover:bg-muted rounded-lg"
                    >
                      <QrCode className="size-4 text-muted-foreground" />
                      <span>{account.qr_image_url ? 'Scan & share QR' : 'Upload QR code'}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenBalanceModal(account);
                      }}
                      className="min-h-10 px-2.5 py-2 text-sm font-medium cursor-pointer flex items-center gap-2 hover:bg-muted rounded-lg"
                    >
                      <ArrowUpDown className="size-4 text-muted-foreground" />
                      <span>Adjust balance</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="my-1" />
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(account.id);
                      }}
                      className="min-h-10 px-2.5 py-2 text-sm font-medium text-danger hover:bg-lighterror cursor-pointer flex items-center gap-2 rounded-lg"
                    >
                      <Trash2 className="size-4" />
                      <span>Remove account</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Back Middle: Balance + Goal Progress or Interest */}
            <div className="relative z-10 space-y-1.5 my-auto py-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs font-medium uppercase tracking-wider text-white/70 block">
                    Stash Balance
                  </span>
                  <div className="num text-[clamp(1.125rem,8cqi,1.5rem)] font-bold tracking-tight text-white leading-tight whitespace-nowrap">
                    {formatMoney(balance)}
                  </div>
                </div>

                {account.interest_rate && account.interest_rate > 0 ? (
                  <span className="num text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-400/25 text-amber-100 flex items-center gap-1 shrink-0">
                    <Sparkles className="size-2.5" />
                    {account.interest_rate}% p.a.
                  </span>
                ) : (
                  <span className="whitespace-nowrap text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/15 text-white shrink-0">
                    {getAccountTypeLabel(account.account_type)}
                  </span>
                )}
              </div>

              {/* Goal Progress Bar */}
              {target > 0 && progress !== null ? (
                <div className="space-y-1">
                  <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className={`h-full w-full origin-left rounded-full ${theme.barColor} transition-transform duration-500 ease-(--ease-out)`}
                      style={{ transform: `scaleX(${progress / 100})` }}
                    />
                  </div>
                  <div className="num flex items-center justify-between gap-2 text-[11px] text-white/80 font-medium">
                    <span>Goal: {formatMoney(target)}</span>
                    <span>{progress}% reached</span>
                  </div>
                </div>
              ) : (
                <div className="num text-[11px] text-white/75">
                  <span>
                    {connectedTxs.length} transaction {connectedTxs.length === 1 ? 'record' : 'records'} connected
                  </span>
                </div>
              )}
            </div>

            {/* Back Bottom: Quick Update Balance + QR Actions */}
            <div
              className="relative z-10 pt-2 flex items-center gap-2"
              data-no-flip="true"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenBalanceModal(account);
                }}
                className="flex-1 min-w-0 h-9 min-h-9 text-xs sm:text-sm font-semibold rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer flex items-center justify-center gap-1.5 focus-visible:ring-white/80 focus-visible:ring-offset-0"
              >
                <ArrowUpDown className="size-3.5 shrink-0" />
                <span className="truncate">Adjust balance</span>
              </Button>

              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenQrModal(account);
                }}
                className="shrink-0 h-9 min-h-9 px-3 text-xs sm:text-sm font-semibold rounded-xl bg-white/20 hover:bg-white/30 text-white cursor-pointer flex items-center justify-center gap-1.5 focus-visible:ring-white/80 focus-visible:ring-offset-0"
                title={account.qr_image_url ? 'Scan & share QR' : 'Upload QR code'}
              >
                {account.qr_image_url ? (
                  <Share2 className="size-3.5 shrink-0" />
                ) : (
                  <QrCode className="size-3.5 shrink-0" />
                )}
                <span>{account.qr_image_url ? 'QR' : 'Add QR'}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Card Footer Actions: Flip + Scan/Share/Upload QR */}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          onClick={() => setIsFlipped((prev) => !prev)}
          className="no-spring inline-flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground font-medium transition-colors duration-(--motion-fast) ease-(--ease-in-out) cursor-pointer px-3 rounded-full hover:bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RotateCcw className={`size-3.5 transition-transform duration-(--motion-base) ease-(--ease-spring-pop) ${isFlipped ? 'rotate-180' : ''}`} />
          <span>{isFlipped ? 'Tap to view front' : 'Tap to flip'}</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenQrModal(account)}
          className={`no-spring inline-flex min-h-10 items-center gap-1.5 text-sm font-medium transition-colors duration-(--motion-fast) ease-(--ease-in-out) cursor-pointer px-3 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            account.qr_image_url
              ? 'text-primary bg-primary/10 hover:bg-primary/15'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
          }`}
        >
          <QrCode className="size-3.5" />
          <span>{account.qr_image_url ? 'Scan & share QR' : 'Upload QR'}</span>
        </button>
      </div>
    </div>
  );
}
