"use client"

import React, { useState, useEffect, useTransition, useRef } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { toast } from 'sonner';
import { createCreditCardAction, updateCreditCardAction } from '@/app/actions/cards';
import { PH_CREDIT_CARD_BANKS } from '@/lib/constants';
import { CreditCard } from '@/types';

import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogClose,
} from '@/components/ui/responsive-dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import { DayOfMonthSelect } from '@/components/ui/day-of-month-select';
import { Switch } from '@/components/ui/switch';
import { calculateNextDueDate, formatDate } from '@/lib/finance/calculations';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  CreditCard as CardIcon,
  CalendarClock,
  HelpCircle,
  Palette,
  Check,
  Loader2,
} from 'lucide-react';
import {
  parseCardStyle,
  formatCardStyle,
  CARD_ACCENTS,
  CARD_THEMES,
  CARD_PATTERNS,
  CardThemeId,
  CardAccentId,
  CardNetwork,
  CardPatternId,
  CardPatternOverlay,
  EmvChip,
  ContactlessWave,
  VisaLogo,
  MastercardLogo,
  JcbLogo,
  UnionPayLogo,
  AmexLogo,
  CardNetworkLogo,
} from '@/components/Cards/CardThemeTokens';
import { CardColorPicker } from '@/components/Cards/CardColorPicker';

const creditCardFormSchema = z
  .object({
    bankName: z.string().min(1, 'Please select or enter the bank name.'),
    customBank: z.string().optional(),
    name: z.string().min(1, 'Please enter a card nickname (e.g. Platinum Visa).').max(50),
    last4: z
      .string()
      .length(4, 'Please enter exactly the last 4 digits.')
      .regex(/^\d{4}$/, 'Last 4 digits must contain numbers only.'),
    creditLimit: z
      .string()
      .min(1, 'Please enter your credit limit.')
      .refine((val) => {
        const num = parseFloat(val.replace(/,/g, ''));
        return !isNaN(num) && num >= 0;
      }, 'Credit limit cannot be negative.'),
    statementDay: z
      .number({ invalid_type_error: 'Please pick your statement day.' })
      .min(1)
      .max(31),
    dueDateMode: z.enum(['fixed_day', 'days_after_statement']).default('days_after_statement'),
    dueDay: z
      .number({ invalid_type_error: 'Please pick your payment due day.' })
      .min(1)
      .max(31)
      .optional(),
    paymentDueDays: z
      .number({ invalid_type_error: 'Please enter number of days (1-60).' })
      .min(1, 'Must be at least 1 day.')
      .max(60, 'Cannot exceed 60 days.')
      .optional()
      .nullable(),
    shiftWeekendDueDate: z.boolean().default(true),
    colorTheme: z.string().default('#0f172a'),
  })
  .superRefine((data, ctx) => {
    if (data.dueDateMode === 'days_after_statement') {
      if (!data.paymentDueDays || data.paymentDueDays < 1 || data.paymentDueDays > 60) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter 1 to 60 days after statement.',
          path: ['paymentDueDays'],
        });
      }
    } else if (!data.dueDay || data.dueDay < 1 || data.dueDay > 31) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please pick your payment due day.',
        path: ['dueDay'],
      });
    }
  });

type CreditCardFormValues = z.infer<typeof creditCardFormSchema>;

interface CreditCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  card?: CreditCard | null;
}

export function CreditCardModal({ isOpen, onClose, card }: CreditCardModalProps) {
  const [isPending, startTransition] = useTransition();
  const isEditing = Boolean(card);

  const form = useForm<CreditCardFormValues>({
    resolver: zodResolver(creditCardFormSchema),
    mode: 'onBlur',
    defaultValues: {
      bankName: PH_CREDIT_CARD_BANKS[0],
      customBank: '',
      name: '',
      last4: '',
      creditLimit: '',
      statementDay: 15,
      dueDateMode: 'days_after_statement',
      dueDay: 5,
      paymentDueDays: 20,
      shiftWeekendDueDate: true,
      colorTheme: '#0f172a',
    },
  });

  // Track open state transition to prevent resetting on typing
  const prevOpenRef = useRef(false);
  const prevCardIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const isNewOpen = isOpen && !prevOpenRef.current;
    const cardChanged = card?.id !== prevCardIdRef.current;

    if (isOpen && (isNewOpen || cardChanged)) {
      if (card) {
        const isKnownBank = (PH_CREDIT_CARD_BANKS as readonly string[]).includes(card.bank_name);
        form.reset({
          bankName: isKnownBank ? card.bank_name : 'Other Bank',
          customBank: isKnownBank ? '' : card.bank_name,
          name: card.name || '',
          last4: card.last_4 || '',
          creditLimit: card.credit_limit ? String(card.credit_limit) : '',
          statementDay: Number(card.statement_day || 15),
          dueDateMode: card.due_date_mode || 'fixed_day',
          dueDay: Number(card.due_day || 5),
          paymentDueDays: card.payment_due_days ?? 20,
          shiftWeekendDueDate: card.shift_weekend_due_date ?? true,
          colorTheme: card.color_theme || '#0f172a',
        });
      } else {
        form.reset({
          bankName: PH_CREDIT_CARD_BANKS[0],
          customBank: '',
          name: '',
          last4: '',
          creditLimit: '',
          statementDay: 15,
          dueDateMode: 'days_after_statement',
          dueDay: 5,
          paymentDueDays: 20,
          shiftWeekendDueDate: true,
          colorTheme: '#0f172a',
        });
      }
      prevCardIdRef.current = card?.id;
    }
    prevOpenRef.current = isOpen;
  }, [card, isOpen, form]);

  const watchedBank = form.watch('bankName');
  const watchedCustomBank = form.watch('customBank');
  const watchedName = form.watch('name');
  const watchedLast4 = form.watch('last4');
  const watchedLimit = form.watch('creditLimit');
  const watchedColor = form.watch('colorTheme');
  const watchedStatementDay = form.watch('statementDay');
  const watchedDueDateMode = form.watch('dueDateMode');
  const watchedDueDay = form.watch('dueDay');
  const watchedPaymentDueDays = form.watch('paymentDueDays');
  const watchedShiftWeekend = form.watch('shiftWeekendDueDate');

  const resolvedDisplayBank = watchedBank === 'Other Bank' ? watchedCustomBank || 'Bank Name' : watchedBank;

  const previewDueInfo = calculateNextDueDate({
    statement_day: watchedStatementDay || 15,
    due_day: watchedDueDay || 5,
    due_date_mode: watchedDueDateMode || 'days_after_statement',
    payment_due_days: watchedPaymentDueDays ?? 20,
    shift_weekend_due_date: watchedShiftWeekend ?? true,
  });

  const onSubmit = (values: CreditCardFormValues) => {
    const finalBank = values.bankName === 'Other Bank' ? values.customBank?.trim() || 'Other Bank' : values.bankName;

    const payload = {
      name: values.name.trim(),
      bankName: finalBank,
      last4: values.last4.trim(),
      creditLimit: parseFloat(values.creditLimit.replace(/,/g, '')),
      statementDay: values.statementDay,
      dueDateMode: values.dueDateMode,
      dueDay: values.dueDay || 5,
      paymentDueDays: values.dueDateMode === 'days_after_statement' ? (values.paymentDueDays ?? 20) : null,
      shiftWeekendDueDate: values.shiftWeekendDueDate ?? true,
      colorTheme: values.colorTheme,
    };

    startTransition(async () => {
      try {
        if (isEditing && card) {
          const res = await updateCreditCardAction(card.id, payload);
          if (res?.error) {
            toast.error(res.error);
          } else {
            toast.success('Credit card updated successfully.');
            onClose();
          }
        } else {
          const res = await createCreditCardAction(payload);
          if (res?.error) {
            toast.error(res.error);
          } else {
            toast.success('Credit card added successfully.');
            onClose();
          }
        }
      } catch (err) {
        toast.error('An error occurred. Please try again.');
      }
    });
  };

  return (
    <ResponsiveDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="max-w-xl">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            {isEditing ? 'Edit credit card' : 'Add a credit card'}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Configure your card's billing cycle to automatically track payment due dates.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody className="space-y-6">
          {/* Live Card Preview matching the solid accent design */}
          {(() => {
            const { theme, network, pattern } = parseCardStyle(watchedColor || 'cyan', watchedName);
            const parsedLimit = watchedLimit ? parseFloat(watchedLimit.replace(/,/g, '') || '0') : 0;

            return (
              <div
                className={`w-full max-w-sm mx-auto rounded-[22px] p-4 sm:p-5 text-white ${theme.bgColor} ${theme.glowShadow} relative overflow-hidden transition-colors duration-(--motion-base) ease-(--ease-in-out) flex flex-col justify-between`}
                style={{ aspectRatio: '1.58 / 1', minHeight: '200px', backgroundColor: theme.bgHex || theme.accentHex }}
              >

                {/* Background Pattern Overlay */}
                <CardPatternOverlay pattern={pattern} accentHex={theme.accentHex} />

                {/* Top: Bank & Nickname */}
                <div className="relative z-10 flex items-start justify-between">
                  <div>
                    <h4 className="font-black text-xs sm:text-sm tracking-wider uppercase text-white/95">
                      {resolvedDisplayBank || 'ISSUING BANK'}
                    </h4>
                    <p className="text-[11px] text-white/70 font-medium">
                      {watchedName || 'Card Nickname'}
                    </p>
                  </div>
                  <div className="size-6 rounded-full bg-white/10 flex items-center justify-center">
                    <CardIcon className="size-3 text-white/70" />
                  </div>
                </div>

                {/* Middle: Chip + Available Spending */}
                <div className="relative z-10 flex items-center justify-between my-auto py-1">
                  <div className="flex items-center gap-2">
                    <EmvChip />
                    <ContactlessWave />
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] font-medium text-white/60 block tracking-wide uppercase">
                      Available Spending:
                    </span>
                    <span className="text-lg sm:text-xl font-black text-white tracking-tight">
                      ₱{parsedLimit.toLocaleString('en-PH')}
                    </span>
                  </div>
                </div>

                {/* Bottom: Dots + Network Logo */}
                <div className="relative z-10 flex items-end justify-between pt-1">
                  <div className="font-mono text-xs sm:text-sm font-semibold tracking-widest text-white/80">
                    •••• •••• •••• {watchedLast4 ? watchedLast4.padStart(4, '•') : '••••'}
                  </div>

                  <div className="flex items-center">
                    <CardNetworkLogo network={network} className="h-5" />
                  </div>
                </div>
              </div>
            );
          })()}

          <Form {...form}>
            <form id="credit-card-form" onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
              {/* Bank Selection */}
              <FormField
                control={form.control}
                name="bankName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Issuing Bank</FormLabel>
                    <FormControl>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger className="min-h-12 h-12 bg-muted">
                          <SelectValue placeholder="Select bank" />
                        </SelectTrigger>
                        <SelectContent className="max-h-60">
                          {PH_CREDIT_CARD_BANKS.map((b) => (
                            <SelectItem key={b} value={b}>
                              {b}
                            </SelectItem>
                          ))}
                          <SelectItem value="Other Bank">Other Bank</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {watchedBank === 'Other Bank' && (
                <FormField
                  control={form.control}
                  name="customBank"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Specify Bank Name</FormLabel>
                      <FormControl>
                        <Input placeholder="Enter issuing bank name" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              {/* Card Nickname & Last 4 */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Card Nickname</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. BDO Platinum or Personal Cashback" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div>
                  <FormField
                    control={form.control}
                    name="last4"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Last 4 Digits</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="4242"
                            maxLength={4}
                            inputMode="numeric"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {/* Credit Limit */}
              <FormField
                control={form.control}
                name="creditLimit"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Credit Limit</FormLabel>
                    <FormControl>
                      <MoneyInput
                        placeholder="50,000.00"
                        value={field.value}
                        onChange={field.onChange}
                        onBlur={field.onBlur}
                      />
                    </FormControl>
                    <FormDescription>
                      Total line of credit granted by your bank.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Cycle Dates with Helper Popover */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">Billing Schedule</span>
                  <Popover>
                    <PopoverTrigger
                      render={
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer select-none"
                        />
                      }
                    >
                      <HelpCircle className="size-3.5" />
                      <span>Where do I find this?</span>
                    </PopoverTrigger>
                    <PopoverContent className="w-72 p-4 space-y-2 text-xs">
                      <p className="font-semibold text-foreground">Understanding Billing Dates</p>
                      <p className="text-muted-foreground">
                        <strong>Bill is made:</strong> The monthly date your bank finalizes your transactions and issues the bill.
                      </p>
                      <p className="text-muted-foreground">
                        <strong>Payment terms (N days):</strong> Most PH banks set due dates 18–25 days after your statement date, automatically moving Saturday or Sunday due dates to Monday.
                      </p>
                      <p className="text-muted-foreground">
                        If your bank uses a fixed day every month instead, switch to <em>Fixed day</em>.
                      </p>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Due Date Mode Switcher (Dynamic N days vs Fixed Day) */}
                <FormField
                  control={form.control}
                  name="dueDateMode"
                  render={({ field }) => (
                    <FormItem>
                      <div className="bg-muted/50 p-1 rounded-xl grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => field.onChange('days_after_statement')}
                          className={`no-spring min-h-10 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                            field.value === 'days_after_statement'
                              ? 'bg-card text-foreground shadow-2xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          N days after bill
                        </button>
                        <button
                          type="button"
                          onClick={() => field.onChange('fixed_day')}
                          className={`no-spring min-h-10 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                            field.value === 'fixed_day'
                              ? 'bg-card text-foreground shadow-2xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Fixed day of month
                        </button>
                      </div>
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="statementDay"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Bill is made on</FormLabel>
                        <FormControl>
                          <DayOfMonthSelect
                            value={field.value}
                            onValueChange={field.onChange}
                            placeholder="Select day bill is made"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {watchedDueDateMode === 'days_after_statement' ? (
                    <FormField
                      control={form.control}
                      name="paymentDueDays"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Pay within (days after bill)</FormLabel>
                          <FormControl>
                            <div className="relative">
                              <Input
                                type="number"
                                min={1}
                                max={60}
                                inputMode="numeric"
                                className="pr-14 text-base sm:text-sm"
                                placeholder="20"
                                value={field.value ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  field.onChange(raw === '' ? null : parseInt(raw, 10));
                                }}
                                onBlur={field.onBlur}
                              />
                              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-muted-foreground pointer-events-none">
                                days
                              </span>
                            </div>
                          </FormControl>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {[18, 20, 21, 25].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => field.onChange(preset)}
                                className={`no-spring px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  field.value === preset
                                    ? 'bg-primary/15 text-primary'
                                    : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                                }`}
                              >
                                {preset}d
                              </button>
                            ))}
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ) : (
                    <FormField
                      control={form.control}
                      name="dueDay"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Pay by</FormLabel>
                          <FormControl>
                            <DayOfMonthSelect
                              value={field.value ?? 5}
                              onValueChange={field.onChange}
                              placeholder="Select pay by day"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>

                {/* Weekend Banking-Day Shift Toggle */}
                <FormField
                  control={form.control}
                  name="shiftWeekendDueDate"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-4 rounded-xl bg-muted/40 p-3.5">
                      <div className="space-y-0.5">
                        <FormLabel className="text-sm font-medium text-foreground cursor-pointer">
                          Move weekend due dates to Monday
                        </FormLabel>
                        <FormDescription className="text-xs">
                          If due date falls on Saturday or Sunday, automatically move it to the next banking day.
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          aria-label="Move weekend due dates to Monday"
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {/* Live Schedule Preview Well */}
                <div className="rounded-xl bg-primary/5 p-3.5 flex items-start gap-3 text-xs">
                  <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <CalendarClock className="size-4" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-semibold text-foreground">
                      Next payment due:{' '}
                      {previewDueInfo.nextDueDate.toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        timeZone: 'UTC',
                      })}
                    </p>
                    <p className="text-muted-foreground">
                      {previewDueInfo.wasShiftedFromWeekend && previewDueInfo.rawDueDate
                        ? `Automatically moved from ${previewDueInfo.rawDueDate.toLocaleDateString('en-US', {
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                            timeZone: 'UTC',
                          })} to next banking day.`
                        : watchedDueDateMode === 'days_after_statement'
                          ? `Calculated dynamically every month (${watchedPaymentDueDays || 20} days after Day ${watchedStatementDay || 15} cutoff).`
                          : `Fixed on Day ${watchedDueDay || 5} of month.`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Color & Appearance Customization - Directly visible */}
              <div className="pt-4 space-y-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Palette className="size-4 text-muted-foreground" />
                  <span>Card appearance</span>
                </div>
                  {/* Color Swatch & Color Picker Selector */}
                  <CardColorPicker
                    currentColor={watchedColor ? (watchedColor.includes(':') ? watchedColor.split(':')[0] : watchedColor) : 'cyan'}
                    onChange={(newColor) => {
                      const { network, pattern } = parseCardStyle(watchedColor || 'cyan', watchedName);
                      form.setValue('colorTheme', formatCardStyle(newColor as any, network, pattern));
                    }}
                    label="Card color"
                  />

                  {/* Background Pattern Selector - 20 patterns */}
                  <div>
                    <span className="text-label text-muted-foreground block mb-2">
                      Background pattern
                    </span>
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                      {CARD_PATTERNS.map((p) => {
                        const { themeId, network, pattern } = parseCardStyle(watchedColor || 'cyan', watchedName);
                        const isSelected = pattern === p.id;

                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              form.setValue('colorTheme', formatCardStyle(themeId, network, p.id));
                            }}
                            aria-pressed={isSelected}
                            className={`no-spring h-10 px-1 rounded-xl text-xs font-semibold flex items-center justify-center cursor-pointer transition-colors duration-(--motion-fast) ease-(--ease-in-out) truncate outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              isSelected
                                ? 'bg-primary/10 text-primary ring-2 ring-primary ring-inset'
                                : 'bg-muted/50 hover:bg-muted text-muted-foreground'
                            }`}
                            title={p.name}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Network Selector (Visa, Mastercard, JCB, UnionPay, AMEX) */}
                  <div>
                    <span className="text-label text-muted-foreground block mb-2">
                      Card network
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {(() => {
                        const { themeId, network, pattern } = parseCardStyle(watchedColor || 'cyan', watchedName);
                        const networks: { id: CardNetwork; label: string; logo: React.ReactNode }[] = [
                          { id: 'visa', label: 'VISA', logo: <VisaLogo className="h-4" /> },
                          { id: 'mastercard', label: 'Mastercard', logo: <MastercardLogo className="h-4.5" /> },
                          { id: 'jcb', label: 'JCB', logo: <JcbLogo className="h-4.5" /> },
                          { id: 'unionpay', label: 'UnionPay', logo: <UnionPayLogo className="h-4" /> },
                          { id: 'amex', label: 'AMEX', logo: <AmexLogo className="h-4.5" /> },
                        ];

                        return networks.map((net) => {
                          const isSelected = network === net.id;
                          return (
                            <button
                              key={net.id}
                              type="button"
                              onClick={() => {
                                form.setValue('colorTheme', formatCardStyle(themeId, net.id, pattern));
                              }}
                              aria-pressed={isSelected}
                              className={`no-spring h-12 rounded-xl flex items-center justify-center gap-1.5 p-1.5 cursor-pointer transition-colors duration-(--motion-fast) ease-(--ease-in-out) outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                isSelected
                                  ? 'bg-primary/10 text-primary font-bold ring-2 ring-primary ring-inset'
                                  : 'bg-muted/50 hover:bg-muted text-muted-foreground'
                              }`}
                              title={net.label}
                            >
                              {net.logo}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>
              </div>
            </form>
          </Form>
        </ResponsiveDialogBody>

        <ResponsiveDialogFooter>
          <ResponsiveDialogClose
            render={
              <Button variant="ghost" disabled={isPending}>
                Cancel
              </Button>
            }
          />
          <Button
            type="submit"
            form="credit-card-form"
            variant="primary"
            disabled={isPending}
            className="min-h-12 h-12 px-6"
          >
            {isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            {isPending ? 'Saving card…' : isEditing ? 'Update card' : 'Save card'}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
