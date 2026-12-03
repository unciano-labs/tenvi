'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  HandCoins,
  Building2,
  Car,
  Plus,
  Edit2,
  Trash2,
  Calendar,
  Receipt,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Sparkles,
  Search,
  Filter,
  CreditCard as CreditCardIcon,
  Wallet,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  AlertCircle,
  FileText,
  ExternalLink,
  Tag,
  Store,
  Trees,
  Wrench,
  Layers,
  Landmark,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  List as ListIcon,
  CalendarDays,
  Link2,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Property,
  Transaction,
  Category,
  CreditCard,
  PropertyType,
  PropertyDocument,
  PropertyCalendarEvent,
  PropertyCalendarEventType,
  PropertyUploadLink,
  PropertyRemittance,
  RemittanceProvider,
  Loan,
  Liability,
  SavingsAccount,
} from '@/types';
import {
  formatMoney,
  formatDate,
  getTodayManilaString,
  calculatePropertyFinancials,
  calculateNextAmortizationSplit,
  calculateStraightLineDepreciation,
} from '@/lib/finance/calculations';
import {
  shiftYearMonth,
  filterLedgerItemsByMonth,
  parseSingleAmountDates,
  buildRemittanceTransactionNote,
  buildLiabilityInstallmentNoteTag,
  deriveMissingPaidInstallmentTransactions,
} from '@/lib/finance/propertyCalendar';
import { PropertyModal } from '@/components/Forms/PropertyModal';
import {
  PropertyTransactionModal,
  type OptimisticTxDraft,
} from '@/components/Forms/PropertyTransactionModal';
import { LiabilityModal } from '@/components/Forms/LiabilityModal';
import { AmortizationScheduleModal } from '@/components/Forms/AmortizationScheduleModal';
import { PropertyDocumentsSection } from '@/components/Properties/PropertyDocumentsSection';
import { PropertyLedgerCalendar } from '@/components/Properties/PropertyLedgerCalendar';
import { PropertyCalendarEventModal } from '@/components/Properties/PropertyCalendarEventModal';
import { DriverLinkModal } from '@/components/Properties/DriverLinkModal';
import { RemittanceReviewModal } from '@/components/Properties/RemittanceReviewModal';
import { StatCard } from '@/components/ui/StatCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { deletePropertyAction } from '@/app/actions/properties';
import { deleteTransactionAction, updateTransactionAction } from '@/app/actions/transactions';
import { deletePropertyCalendarEventAction } from '@/app/actions/propertyCalendar';
import { verifyOrRejectRemittanceAction } from '@/app/actions/propertyRemittances';
import { deleteLiabilityAction, recordLiabilityPaymentAction } from '@/app/actions/liabilities';
import { confirmModal } from '@/components/ui/GlobalDialog';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogBody,
} from '@/components/ui/responsive-dialog';

interface PropertyDetailsClientProps {
  property: Property;
  transactions: Transaction[];
  categories: Category[];
  allProperties: Property[];
  creditCards: CreditCard[];
  documents?: PropertyDocument[];
  propertyContact?: { id: string; name: string } | null;
  payables?: Loan[];
  liabilities?: Liability[];
  savingsAccounts?: SavingsAccount[];
  calendarEvents?: PropertyCalendarEvent[];
  uploadLink?: PropertyUploadLink | null;
  remittances?: PropertyRemittance[];
}

export interface UnifiedPropertyLedgerItem {
  id: string;
  kind: 'income' | 'expense' | 'advance' | 'transfer';
  title: string;
  categoryName?: string;
  amount: number;
  occurredOn: string;
  paymentMethod: string;
  creditCard?: CreditCard | null;
  isAdvance?: boolean;
  balanceRemaining?: number;
  status?: string;
  loanId?: string;
  txId?: string;
  liabilityId?: string;
}

interface OptimisticTxItem {
  tx: Transaction;
  resolvedServerId?: string;
}

interface OptimisticCalendarEventItem {
  event: PropertyCalendarEvent;
  resolvedServerId?: string;
  committed?: boolean;
}

interface OptimisticLiabilityAddedItem {
  liability: Liability;
  resolvedServerId?: string;
}

export function PropertyDetailsClient({
  property: propProperty,
  transactions: propTransactions,
  categories,
  allProperties,
  creditCards,
  documents = [],
  propertyContact = null,
  payables = [],
  liabilities: propLiabilities = [],
  savingsAccounts = [],
  calendarEvents: propCalendarEvents = [],
  uploadLink: propUploadLink = null,
  remittances: propRemittances = [],
}: PropertyDetailsClientProps) {

  const router = useRouter();
  const todayManilaStr = useMemo(() => getTodayManilaString(), []);
  const currentYearMonth = todayManilaStr.slice(0, 7);

  // Optimistic UI overlays (immediate entry, update, and delete; background DB persistence)
  const [optimisticPropertyPatch, setOptimisticPropertyPatch] = useState<{
    patch: Partial<Property>;
    committed: boolean;
  } | null>(null);

  const [pendingDeletedTxIds, setPendingDeletedTxIds] = useState<string[]>([]);
  const [optimisticTxPatches, setOptimisticTxPatches] = useState<
    Record<string, { patch: Partial<Transaction>; committed: boolean }>
  >({});
  const [optimisticAddedTxs, setOptimisticAddedTxs] = useState<OptimisticTxItem[]>([]);
  const inFlightTxDeletesRef = useRef<Set<string>>(new Set());
  const pendingDeletedTempTxIdsRef = useRef<Set<string>>(new Set());
  const pendingUpdatedTempTxPayloadsRef = useRef<
    Map<string, OptimisticTxDraft['payload']>
  >(new Map());

  const [pendingDeletedEventIds, setPendingDeletedEventIds] = useState<string[]>([]);
  const [optimisticEvents, setOptimisticEvents] = useState<OptimisticCalendarEventItem[]>([]);
  const inFlightEventDeletesRef = useRef<Set<string>>(new Set());
  const pendingDeletedTempEventIdsRef = useRef<Set<string>>(new Set());

  const [pendingDeletedLiabilityIds, setPendingDeletedLiabilityIds] = useState<string[]>([]);
  const [optimisticLiabilityPatches, setOptimisticLiabilityPatches] = useState<
    Record<string, { patch: Partial<Liability>; committed: boolean }>
  >({});
  const [optimisticAddedLiabilities, setOptimisticAddedLiabilities] = useState<
    OptimisticLiabilityAddedItem[]
  >([]);
  const inFlightLiabilityDeletesRef = useRef<Set<string>>(new Set());
  const pendingDeletedTempLibIdsRef = useRef<Set<string>>(new Set());

  const [localUploadLink, setLocalUploadLink] = useState<PropertyUploadLink | null>(propUploadLink);
  const [remittancePatches, setRemittancePatches] = useState<
    Record<string, { patch: Partial<PropertyRemittance>; committed: boolean }>
  >({});

  useEffect(() => {
    setLocalUploadLink(propUploadLink);
  }, [propUploadLink]);

  useEffect(() => {
    setRemittancePatches((prev) => {
      let changed = false;
      const next: typeof prev = {};
      for (const [id, entry] of Object.entries(prev)) {
        if (!entry.committed) {
          next[id] = entry;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [propRemittances]);

  const remittances = useMemo<PropertyRemittance[]>(
    () =>
      propRemittances.map((r) =>
        remittancePatches[r.id] ? { ...r, ...remittancePatches[r.id].patch } : r
      ),
    [propRemittances, remittancePatches]
  );

  const remittanceByTxId = useMemo<Record<string, PropertyRemittance>>(() => {
    const map: Record<string, PropertyRemittance> = {};
    for (const r of remittances) {
      if (r.transaction_id && r.verification_status !== 'rejected') {
        map[r.transaction_id] = r;
      }
    }
    return map;
  }, [remittances]);

  const pendingRemittances = useMemo(
    () =>
      remittances
        .filter((r) => r.verification_status === 'pending_verification')
        .sort((a, b) => (b.flag_reasons.length > 0 ? 1 : 0) - (a.flag_reasons.length > 0 ? 1 : 0)),
    [remittances]
  );

  // Effective live collections combining RSC props + optimistic overlays
  const property = useMemo<Property>(
    () => (optimisticPropertyPatch ? { ...propProperty, ...optimisticPropertyPatch.patch } : propProperty),
    [propProperty, optimisticPropertyPatch]
  );

  const transactions = useMemo<Transaction[]>(() => {
    const deletedSet = new Set(pendingDeletedTxIds);
    const serverIds = new Set(propTransactions.map((t) => t.id));
    const applyPatch = (tx: Transaction) =>
      optimisticTxPatches[tx.id] ? { ...tx, ...optimisticTxPatches[tx.id].patch } : tx;
    const base = propTransactions.filter((t) => !deletedSet.has(t.id)).map(applyPatch);
    const extras = optimisticAddedTxs
      .filter(
        (opt) =>
          !deletedSet.has(opt.tx.id) &&
          !(opt.resolvedServerId && serverIds.has(opt.resolvedServerId))
      )
      .map((opt) => applyPatch(opt.tx));
    return [...extras, ...base];
  }, [propTransactions, pendingDeletedTxIds, optimisticTxPatches, optimisticAddedTxs]);

  const calendarEvents = useMemo<PropertyCalendarEvent[]>(() => {
    const deletedSet = new Set(pendingDeletedEventIds);
    const serverIds = new Set(propCalendarEvents.map((e) => e.id));
    const activeOptimistic = optimisticEvents.filter(
      (opt) =>
        !deletedSet.has(opt.event.id) &&
        !(
          opt.committed &&
          opt.resolvedServerId &&
          serverIds.has(opt.resolvedServerId)
        )
    );

    const overrideByDateAndType = new Map<string, PropertyCalendarEvent>();
    const standaloneAdditions: PropertyCalendarEvent[] = [];
    for (const opt of activeOptimistic) {
      overrideByDateAndType.set(`${opt.event.event_date}|${opt.event.event_type}`, opt.event);
    }

    const base = propCalendarEvents
      .filter((ev) => !deletedSet.has(ev.id))
      .map((ev) => {
        const key = `${ev.event_date}|${ev.event_type}`;
        const overridden = overrideByDateAndType.get(key);
        if (overridden) {
          overrideByDateAndType.delete(key);
          return { ...ev, note: overridden.note, updated_at: overridden.updated_at };
        }
        return ev;
      });

    for (const remaining of overrideByDateAndType.values()) {
      standaloneAdditions.push(remaining);
    }

    return [...base, ...standaloneAdditions];
  }, [propCalendarEvents, pendingDeletedEventIds, optimisticEvents]);

  const liabilities = useMemo<Liability[]>(() => {
    const deletedSet = new Set(pendingDeletedLiabilityIds);
    const serverIds = new Set(propLiabilities.map((l) => l.id));
    const base = propLiabilities
      .filter((l) => !deletedSet.has(l.id))
      .map((l) =>
        optimisticLiabilityPatches[l.id]
          ? { ...l, ...optimisticLiabilityPatches[l.id].patch }
          : l
      );
    const extras = optimisticAddedLiabilities
      .filter(
        (opt) =>
          !deletedSet.has(opt.liability.id) &&
          !(opt.resolvedServerId && serverIds.has(opt.resolvedServerId))
      )
      .map((opt) => opt.liability);
    return [...extras, ...base];
  }, [
    propLiabilities,
    pendingDeletedLiabilityIds,
    optimisticLiabilityPatches,
    optimisticAddedLiabilities,
  ]);

  // Prune settled optimistic overlays when RSC props refresh
  useEffect(() => {
    if (optimisticPropertyPatch?.committed) {
      setOptimisticPropertyPatch(null);
    }
  }, [propProperty, optimisticPropertyPatch?.committed]);

  useEffect(() => {
    const serverIds = new Set(propTransactions.map((t) => t.id));
    setPendingDeletedTxIds((prev) => {
      const next = prev.filter(
        (id) => inFlightTxDeletesRef.current.has(id) || serverIds.has(id)
      );
      return next.length === prev.length ? prev : next;
    });
    setOptimisticAddedTxs((prev) => {
      const next = prev.filter(
        (opt) => !(opt.resolvedServerId && serverIds.has(opt.resolvedServerId))
      );
      return next.length === prev.length ? prev : next;
    });
    setOptimisticTxPatches((prev) => {
      let changed = false;
      const next: typeof prev = {};
      for (const [id, entry] of Object.entries(prev)) {
        if (!entry.committed) {
          next[id] = entry;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [propTransactions]);

  useEffect(() => {
    const serverIds = new Set(propCalendarEvents.map((e) => e.id));
    setPendingDeletedEventIds((prev) => {
      const next = prev.filter(
        (id) => inFlightEventDeletesRef.current.has(id) || serverIds.has(id)
      );
      return next.length === prev.length ? prev : next;
    });
    setOptimisticEvents((prev) => {
      const next = prev.filter(
        (opt) =>
          !(
            opt.committed &&
            (!opt.resolvedServerId || serverIds.has(opt.resolvedServerId))
          )
      );
      return next.length === prev.length ? prev : next;
    });
  }, [propCalendarEvents]);

  useEffect(() => {
    const serverIds = new Set(propLiabilities.map((l) => l.id));
    setPendingDeletedLiabilityIds((prev) => {
      const next = prev.filter(
        (id) => inFlightLiabilityDeletesRef.current.has(id) || serverIds.has(id)
      );
      return next.length === prev.length ? prev : next;
    });
    setOptimisticAddedLiabilities((prev) => {
      const next = prev.filter(
        (opt) => !(opt.resolvedServerId && serverIds.has(opt.resolvedServerId))
      );
      return next.length === prev.length ? prev : next;
    });
    setOptimisticLiabilityPatches((prev) => {
      let changed = false;
      const next: typeof prev = {};
      for (const [id, entry] of Object.entries(prev)) {
        if (!entry.committed) {
          next[id] = entry;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [propLiabilities]);

  // Page section tab (default: summary)
  const [activeTab, setActiveTab] = useState<
    'summary' | 'ledger' | 'liabilities' | 'payables' | 'documents'
  >('summary');

  // Modals state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [txKind, setTxKind] = useState<'income' | 'expense'>('income');
  const [txInitialDates, setTxInitialDates] = useState<string[] | undefined>(undefined);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  // Calendar event modal state (Coding / Maintenance dates)
  const [isEventModalOpen, setIsEventModalOpen] = useState(false);
  const [eventModalDates, setEventModalDates] = useState<string[]>([]);
  const [eventModalDefaultType, setEventModalDefaultType] =
    useState<PropertyCalendarEventType>('coding');
  const [eventModalInitialNote, setEventModalInitialNote] = useState<string | null>(null);

  // Driver Upload Link & Receipt Verification modals
  const [isDriverLinkModalOpen, setIsDriverLinkModalOpen] = useState(false);
  const [reviewingRemittance, setReviewingRemittance] = useState<PropertyRemittance | null>(null);

  // Liabilities state
  const [isLiabilityModalOpen, setIsLiabilityModalOpen] = useState(false);
  const [editingLiability, setEditingLiability] = useState<Liability | null>(null);
  const [payingLiability, setPayingLiability] = useState<Liability | null>(null);
  const [selectedAmortizationLiability, setSelectedAmortizationLiability] = useState<Liability | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentSavingsId, setPaymentSavingsId] = useState(savingsAccounts[0]?.id || '');

  // Live amortization breakdown for liability payment dialog
  const paymentSplit = useMemo(() => {
    if (!payingLiability) return null;
    const amount = Number(paymentAmount) || 0;
    if (amount <= 0) return null;

    return calculateNextAmortizationSplit({
      currentBalance: Number(payingLiability.current_principal_balance || 0),
      annualInterestRate: Number(payingLiability.annual_interest_rate || 0),
      monthlyPayment: amount,
    });
  }, [payingLiability, paymentAmount]);

  // Ledger filter & view state
  const [ledgerViewMode, setLedgerViewMode] = useState<'calendar' | 'list'>('calendar');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentYearMonth);
  const [listShowAllMonths, setListShowAllMonths] = useState<boolean>(false);
  const [kindFilter, setKindFilter] = useState<'all' | 'advance' | 'expense' | 'income'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Include any pre-existing paid installments from linked liability amortization schedules
  // that don't yet have persisted bili_transactions rows.
  const effectiveTransactions = useMemo(() => {
    const derived = deriveMissingPaidInstallmentTransactions(
      liabilities,
      transactions
    );
    return derived.length > 0 ? [...transactions, ...derived] : transactions;
  }, [transactions, liabilities]);

  // Financial calculations (automatically factoring in linked mortgages/liabilities & payables)
  const financials = useMemo(() => {
    return calculatePropertyFinancials(
      property,
      effectiveTransactions,
      liabilities,
      payables
    );
  }, [property, effectiveTransactions, liabilities, payables]);

  // Debt & Equity calculations
  const totalLinkedLiabilities = useMemo(() => {
    return (liabilities || [])
      .filter((l) => l.status === 'active')
      .reduce((acc, l) => acc + Number(l.current_principal_balance || 0), 0);
  }, [liabilities]);

  const netOwnerEquity = useMemo(() => {
    return Math.max(0, Number(property.estimated_value || 0) - totalLinkedLiabilities);
  }, [property.estimated_value, totalLinkedLiabilities]);

  const equityPercentage = useMemo(() => {
    const val = Number(property.estimated_value || 0);
    if (val <= 0) return 100;
    return Math.min(100, Math.round((netOwnerEquity / val) * 100));
  }, [property.estimated_value, netOwnerEquity]);

  // Straight-line asset depreciation (Vehicles & Equipment)
  const depreciation = useMemo(() => {
    if (
      (property.property_type === 'vehicle' || property.property_type === 'equipment') &&
      property.purchase_price &&
      property.purchase_date
    ) {
      return calculateStraightLineDepreciation({
        purchasePrice: Number(property.purchase_price),
        purchaseDate: property.purchase_date,
        usefulLifeYears: property.property_type === 'vehicle' ? 5 : 10,
      });
    }
    return null;
  }, [property.property_type, property.purchase_price, property.purchase_date]);

  // Payables & cash advances calculations (from Receivables assigned to this asset)
  const totalPayablesOwed = useMemo(() => {
    return payables.reduce((acc, p) => acc + Number(p.balance_remaining || 0), 0);
  }, [payables]);

  const totalAdvancesOriginated = useMemo(() => {
    return payables.reduce(
      (acc, p) => acc + Number(p.amount || 0) + Number(p.total_interest || 0),
      0
    );
  }, [payables]);

  // Unified ledger items combining direct transactions and payables/advances
  const unifiedLedgerItems: UnifiedPropertyLedgerItem[] = useMemo(() => {
    const list: UnifiedPropertyLedgerItem[] = [];

    // 1. Transactions from bili_transactions + derived pre-existing paid schedule installments
    effectiveTransactions.forEach((t) => {
      const isDerivedAmort = t.id.startsWith('amort-');
      const derivedLibId = isDerivedAmort
        ? liabilities.find((l) => t.id.startsWith(`amort-${l.id}-`))?.id
        : undefined;
      list.push({
        id: isDerivedAmort ? t.id : `tx-${t.id}`,
        kind: t.kind,
        title:
          t.note ||
          (t.kind === 'income'
            ? 'Asset Revenue'
            : t.kind === 'transfer'
            ? 'Asset Debt Payment'
            : 'Operating Expense'),
        categoryName: isDerivedAmort ? 'Amortization Schedule' : t.category?.name,
        amount: Number(t.amount || 0),
        occurredOn: t.occurred_on,
        paymentMethod: t.payment_method,
        creditCard: t.credit_card,
        isAdvance: false,
        txId: isDerivedAmort ? undefined : t.id,
        liabilityId: derivedLibId,
      });
    });

    // 2. Payables & cash advances from bili_loans (Receivables assigned to this asset)
    payables.forEach((p) => {
      list.push({
        id: `loan-${p.id}`,
        kind: 'advance',
        title: p.reason || 'Operational Cash Advance',
        categoryName: 'Payable / Advance',
        amount: Number(p.amount || 0),
        occurredOn: p.loaned_on,
        paymentMethod: p.credit_card
          ? `${p.credit_card.bank_name || p.credit_card.name} •• ${p.credit_card.last_4}`
          : 'Personal Advance',
        creditCard: p.credit_card,
        isAdvance: true,
        balanceRemaining: Number(p.balance_remaining || 0),
        status: p.status,
        loanId: p.id,
      });
    });

    return list.sort(
      (a, b) => new Date(b.occurredOn).getTime() - new Date(a.occurredOn).getTime()
    );
  }, [effectiveTransactions, liabilities, payables]);

  // Month-scoped unified ledger items (shared by both Calendar and List views)
  const monthScopedLedgerItems = useMemo(() => {
    const scope = listShowAllMonths && ledgerViewMode === 'list' ? 'all' : selectedMonth;
    return filterLedgerItemsByMonth(unifiedLedgerItems, scope);
  }, [unifiedLedgerItems, selectedMonth, listShowAllMonths, ledgerViewMode]);

  // Filtered unified ledger items
  const filteredLedgerItems = useMemo(() => {
    return monthScopedLedgerItems.filter((item) => {
      const matchesKind =
        kindFilter === 'all'
          ? true
          : kindFilter === 'advance'
          ? item.isAdvance
          : kindFilter === 'expense'
          ? item.kind === 'expense' || item.kind === 'transfer'
          : item.kind === kindFilter;

      const matchesSearch =
        !searchQuery ||
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.categoryName && item.categoryName.toLowerCase().includes(searchQuery.toLowerCase())) ||
        item.paymentMethod.toLowerCase().includes(searchQuery.toLowerCase());

      return matchesKind && matchesSearch;
    });
  }, [monthScopedLedgerItems, kindFilter, searchQuery]);

  const monthFilterCounts = useMemo(() => {
    let expenses = 0;
    let income = 0;
    let advances = 0;
    for (const item of monthScopedLedgerItems) {
      if (item.isAdvance) advances++;
      else if (item.kind === 'expense' || item.kind === 'transfer') expenses++;
      else if (item.kind === 'income') income++;
    }
    return {
      all: monthScopedLedgerItems.length,
      expenses,
      income,
      advances,
    };
  }, [monthScopedLedgerItems]);

  const selectedMonthLabel = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    if (!y || !m) return selectedMonth;
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }, [selectedMonth]);

  const handleDeleteProperty = async () => {
    const confirmed = await confirmModal({
      title: 'Delete Property?',
      description: `Are you sure you want to delete "${property.name}"? Transactions assigned to this property will remain in your global history.`,
      confirmText: 'Delete Property',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }

    const res = await deletePropertyAction(property.id);
    if (res?.error) {
      toast.error(res.error);
    } else {
      toast.success('Property removed.');
      router.push('/dashboard/properties');
    }
  };

  const handleDeleteTransaction = async (txId: string) => {
    const confirmed = await confirmModal({
      title: 'Delete Transaction?',
      description: 'Are you sure you want to delete this property transaction? This action cannot be undone.',
      confirmText: 'Delete Transaction',
      variant: 'danger',
    });
    if (!confirmed) return;

    // Immediately remove from display, then persist delete in the background
    setPendingDeletedTxIds((prev) => (prev.includes(txId) ? prev : [...prev, txId]));
    toast.success('Transaction removed.');

    if (txId.startsWith('optimistic-tx-')) {
      pendingDeletedTempTxIdsRef.current.add(txId);
      return;
    }

    inFlightTxDeletesRef.current.add(txId);
    void (async () => {
      try {
        const res = await deleteTransactionAction(txId);
        if (res?.error) {
          setPendingDeletedTxIds((prev) => prev.filter((id) => id !== txId));
          toast.error(res.error);
        } else {
          router.refresh();
        }
      } catch (err: any) {
        setPendingDeletedTxIds((prev) => prev.filter((id) => id !== txId));
        toast.error(err?.message || 'Failed to delete transaction. Restored.');
      } finally {
        inFlightTxDeletesRef.current.delete(txId);
      }
    })();
  };

  const handleDeleteCalendarEvent = (eventId: string) => {
    // Immediately remove marker from calendar & month summary, then delete in background
    setPendingDeletedEventIds((prev) => (prev.includes(eventId) ? prev : [...prev, eventId]));
    toast.success('Schedule marker removed.');

    if (eventId.startsWith('optimistic-ev-')) {
      pendingDeletedTempEventIdsRef.current.add(eventId);
      return;
    }

    inFlightEventDeletesRef.current.add(eventId);
    void (async () => {
      try {
        const res = await deletePropertyCalendarEventAction(eventId, property.id);
        if (!res.success) {
          setPendingDeletedEventIds((prev) => prev.filter((id) => id !== eventId));
          toast.error(res.error || 'Failed to delete schedule marker. Restored.');
        } else {
          router.refresh();
        }
      } catch (err: any) {
        setPendingDeletedEventIds((prev) => prev.filter((id) => id !== eventId));
        toast.error(err?.message || 'Failed to delete schedule marker. Restored.');
      } finally {
        inFlightEventDeletesRef.current.delete(eventId);
      }
    })();
  };

  const handleOptimisticTxSubmit = (drafts: OptimisticTxDraft[]) => {
    const nowIso = new Date().toISOString();
    const newItems: OptimisticTxItem[] = drafts.map(({ tempId, payload }) => {
      const cat = payload.categoryId
        ? categories.find((c) => c.id === payload.categoryId) || null
        : null;
      const card = payload.creditCardId
        ? creditCards.find((c) => c.id === payload.creditCardId) || null
        : null;
      return {
        tx: {
          id: tempId,
          website_id: property.website_id,
          user_id: property.user_id,
          kind: payload.kind,
          amount: payload.amount,
          category_id: payload.categoryId,
          category: cat,
          payment_method: payload.paymentMethod as Transaction['payment_method'],
          credit_card_id: payload.creditCardId,
          credit_card: card,
          savings_id: null,
          transfer_to_savings_id: null,
          property_id: payload.propertyId,
          occurred_on: payload.occurredOn,
          note: payload.note,
          created_at: nowIso,
          updated_at: nowIso,
          deleted_at: null,
        },
      };
    });

    const tempIds = drafts.map((d) => d.tempId);
    setOptimisticAddedTxs((prev) => [...newItems, ...prev]);

    return {
      onSuccess: (savedIds: string[]) => {
        setOptimisticAddedTxs((prev) =>
          prev.map((entry) => {
            const draftIdx = tempIds.indexOf(entry.tx.id);
            if (draftIdx !== -1 && savedIds[draftIdx]) {
              return { ...entry, resolvedServerId: savedIds[draftIdx] };
            }
            return entry;
          })
        );

        // If user already deleted or edited an optimistic item while it was still saving, sync to real DB row
        tempIds.forEach((tempId, idx) => {
          const savedId = savedIds[idx];
          if (!savedId) return;
          if (pendingDeletedTempTxIdsRef.current.has(tempId)) {
            pendingDeletedTempTxIdsRef.current.delete(tempId);
            pendingUpdatedTempTxPayloadsRef.current.delete(tempId);
            void deleteTransactionAction(savedId).then(() => router.refresh());
          } else if (pendingUpdatedTempTxPayloadsRef.current.has(tempId)) {
            const updatedPayload = pendingUpdatedTempTxPayloadsRef.current.get(tempId)!;
            pendingUpdatedTempTxPayloadsRef.current.delete(tempId);
            void updateTransactionAction(savedId, updatedPayload).then(() => router.refresh());
          }
        });

        router.refresh();
      },
      onError: () => {
        const tempSet = new Set(tempIds);
        setOptimisticAddedTxs((prev) => prev.filter((e) => !tempSet.has(e.tx.id)));
      },
    };
  };

  const handleOptimisticTxUpdate = (
    txId: string,
    payload: OptimisticTxDraft['payload']
  ) => {
    const cat = payload.categoryId
      ? categories.find((c) => c.id === payload.categoryId) || null
      : null;
    const card = payload.creditCardId
      ? creditCards.find((c) => c.id === payload.creditCardId) || null
      : null;

    const patch: Partial<Transaction> = {
      kind: payload.kind,
      amount: payload.amount,
      category_id: payload.categoryId,
      category: cat,
      payment_method: payload.paymentMethod as Transaction['payment_method'],
      credit_card_id: payload.creditCardId,
      credit_card: card,
      property_id: payload.propertyId,
      occurred_on: payload.occurredOn,
      note: payload.note,
    };

    if (txId.startsWith('optimistic-tx-')) {
      pendingUpdatedTempTxPayloadsRef.current.set(txId, payload);
    }

    setOptimisticTxPatches((prev) => ({
      ...prev,
      [txId]: { patch, committed: false },
    }));

    return {
      onSuccess: () => {
        setOptimisticTxPatches((prev) =>
          prev[txId] ? { ...prev, [txId]: { ...prev[txId], committed: true } } : prev
        );
        router.refresh();
      },
      onError: () => {
        setOptimisticTxPatches((prev) => {
          const next = { ...prev };
          delete next[txId];
          return next;
        });
      },
    };
  };

  const handleEditTransaction = (txId: string) => {
    const target = transactions.find((t) => t.id === txId);
    if (!target) return;
    setEditingTransaction(target);
    setIsTxModalOpen(true);
  };

  const handleEditCalendarEvent = (ev: PropertyCalendarEvent) => {
    handleOpenCalendarEventsModal([ev.event_date], ev.event_type, ev.note ?? null);
  };

  const handleRemittanceDecision = (
    remittance: PropertyRemittance,
    decision: 'verify' | 'reject',
    overrides: {
      amount: number;
      coveredDates: string[];
      operatorNote: string | null;
    }
  ) => {
    setReviewingRemittance(null);

    if (decision === 'reject') {
      // Immediately mark rejected & remove linked calendar transaction
      setRemittancePatches((prev) => ({
        ...prev,
        [remittance.id]: {
          patch: {
            verification_status: 'rejected',
            operator_note: overrides.operatorNote,
          },
          committed: false,
        },
      }));
      if (remittance.transaction_id) {
        const txId = remittance.transaction_id;
        setPendingDeletedTxIds((prev) => (prev.includes(txId) ? prev : [...prev, txId]));
      }
      toast.success('Receipt rejected and removed from calendar.');

      void (async () => {
        try {
          const res = await verifyOrRejectRemittanceAction({
            remittanceId: remittance.id,
            decision: 'reject',
            operatorNote: overrides.operatorNote,
          });
          if (!res.success) {
            setRemittancePatches((prev) => {
              const next = { ...prev };
              delete next[remittance.id];
              return next;
            });
            if (remittance.transaction_id) {
              setPendingDeletedTxIds((prev) =>
                prev.filter((id) => id !== remittance.transaction_id)
              );
            }
            toast.error(res.error || 'Failed to reject receipt. Reverted.');
          } else {
            setRemittancePatches((prev) =>
              prev[remittance.id]
                ? { ...prev, [remittance.id]: { ...prev[remittance.id], committed: true } }
                : prev
            );
            router.refresh();
          }
        } catch (err: any) {
          setRemittancePatches((prev) => {
            const next = { ...prev };
            delete next[remittance.id];
            return next;
          });
          if (remittance.transaction_id) {
            setPendingDeletedTxIds((prev) =>
              prev.filter((id) => id !== remittance.transaction_id)
            );
          }
          toast.error(err?.message || 'Failed to reject receipt. Reverted.');
        }
      })();
      return;
    }

    // Verify & optionally adjust amount/dates immediately
    const finalDates =
      overrides.coveredDates.length > 0 ? overrides.coveredDates : remittance.covered_dates;
    const finalAmount =
      overrides.amount > 0 ? overrides.amount : Number(remittance.parsed_amount || 0);

    setRemittancePatches((prev) => ({
      ...prev,
      [remittance.id]: {
        patch: {
          verification_status: 'verified',
          parsed_amount: finalAmount,
          covered_dates: finalDates,
          operator_note: overrides.operatorNote,
        },
        committed: false,
      },
    }));

    if (remittance.transaction_id && finalDates.length > 0 && finalAmount > 0) {
      const updatedNote = buildRemittanceTransactionNote({
        provider: (remittance.provider as RemittanceProvider) || 'unknown',
        referenceNumber: remittance.reference_number,
        coveredDates: finalDates,
        driverNote: remittance.driver_note,
      });
      setOptimisticTxPatches((prev) => ({
        ...prev,
        [remittance.transaction_id!]: {
          patch: {
            amount: finalAmount,
            occurred_on: finalDates[0],
            note: updatedNote,
          },
          committed: false,
        },
      }));
    }

    toast.success(`Receipt verified (${formatMoney(finalAmount)})!`);

    void (async () => {
      try {
        const res = await verifyOrRejectRemittanceAction({
          remittanceId: remittance.id,
          decision: 'verify',
          amount: finalAmount,
          coveredDates: finalDates,
          operatorNote: overrides.operatorNote,
        });
        if (!res.success) {
          setRemittancePatches((prev) => {
            const next = { ...prev };
            delete next[remittance.id];
            return next;
          });
          if (remittance.transaction_id) {
            setOptimisticTxPatches((prev) => {
              const next = { ...prev };
              delete next[remittance.transaction_id!];
              return next;
            });
          }
          toast.error(res.error || 'Failed to verify receipt. Reverted.');
        } else {
          setRemittancePatches((prev) =>
            prev[remittance.id]
              ? { ...prev, [remittance.id]: { ...prev[remittance.id], committed: true } }
              : prev
          );
          if (remittance.transaction_id) {
            setOptimisticTxPatches((prev) =>
              prev[remittance.transaction_id!]
                ? {
                    ...prev,
                    [remittance.transaction_id!]: {
                      ...prev[remittance.transaction_id!],
                      committed: true,
                    },
                  }
                : prev
            );
          }
          router.refresh();
        }
      } catch (err: any) {
        setRemittancePatches((prev) => {
          const next = { ...prev };
          delete next[remittance.id];
          return next;
        });
        if (remittance.transaction_id) {
          setOptimisticTxPatches((prev) => {
            const next = { ...prev };
            delete next[remittance.transaction_id!];
            return next;
          });
        }
        toast.error(err?.message || 'Failed to verify receipt. Reverted.');
      }
    })();
  };

  const handleOptimisticCalendarEventUpsert = ({
    dates,
    eventType,
    note,
  }: {
    dates: string[];
    eventType: PropertyCalendarEventType;
    note: string | null;
  }) => {
    const nowIso = new Date().toISOString();
    const batchKey = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const dateTempMap = new Map<string, string>();

    const entries: OptimisticCalendarEventItem[] = dates.map((d) => {
      const tempId = `optimistic-ev-${batchKey}-${d}`;
      dateTempMap.set(d, tempId);
      return {
        event: {
          id: tempId,
          website_id: property.website_id,
          user_id: property.user_id,
          property_id: property.id,
          event_date: d,
          event_type: eventType,
          note,
          created_at: nowIso,
          updated_at: nowIso,
          deleted_at: null,
        },
      };
    });

    const createdTempIds = Array.from(dateTempMap.values());
    const tempSet = new Set(createdTempIds);

    setOptimisticEvents((prev) => {
      // Override any un-committed older optimistic event on the same date+type cleanly
      const filtered = prev.filter(
        (opt) =>
          !(
            opt.event.event_type === eventType &&
            dates.includes(opt.event.event_date)
          )
      );
      return [...filtered, ...entries];
    });

    return {
      onSuccess: (savedEvents: PropertyCalendarEvent[]) => {
        const byDate = new Map(savedEvents.map((ev) => [ev.event_date, ev]));
        setOptimisticEvents((prev) =>
          prev.map((opt) => {
            if (!tempSet.has(opt.event.id)) return opt;
            const saved = byDate.get(opt.event.event_date);
            return {
              ...opt,
              resolvedServerId: saved?.id,
              committed: true,
            };
          })
        );

        // If user deleted a newly added optimistic event while it was saving, clean up its real DB row
        for (const [dateStr, tempId] of dateTempMap.entries()) {
          if (pendingDeletedTempEventIdsRef.current.has(tempId)) {
            pendingDeletedTempEventIdsRef.current.delete(tempId);
            const saved = byDate.get(dateStr);
            if (saved?.id) {
              void deletePropertyCalendarEventAction(saved.id, property.id).then(() =>
                router.refresh()
              );
            }
          }
        }

        router.refresh();
      },
      onError: () => {
        setOptimisticEvents((prev) => prev.filter((opt) => !tempSet.has(opt.event.id)));
      },
    };
  };

  const handleOpenTx = (kind: 'income' | 'expense', dates?: string[]) => {
    setEditingTransaction(null);
    setTxKind(kind);
    setTxInitialDates(dates && dates.length > 0 ? dates : [todayManilaStr]);
    setIsTxModalOpen(true);
  };

  const handleOpenCalendarEventsModal = (
    dates: string[],
    defaultType: PropertyCalendarEventType = 'coding',
    initialNote: string | null = null
  ) => {
    setEventModalDates(dates.length > 0 ? dates : [todayManilaStr]);
    setEventModalDefaultType(defaultType);
    setEventModalInitialNote(initialNote);
    setIsEventModalOpen(true);
  };

  const getAssetIcon = (type: PropertyType) => {
    switch (type) {
      case 'vehicle':
        return Car;
      case 'real_estate':
        return Building2;
      case 'commercial':
        return Store;
      case 'land':
        return Trees;
      case 'equipment':
        return Wrench;
      default:
        return Layers;
    }
  };

  const Icon = getAssetIcon(property.property_type);

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/properties"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors duration-(--motion-fast) w-fit outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to all properties
        </Link>

        <div className="page-header-actions">
          <Button
            size="sm"
            variant="soft"
            onClick={() => handleOpenTx('income')}
            className="gap-1.5"
          >
            <ArrowDownRight className="w-4 h-4 text-success" />
            Log income
          </Button>

          <Button
            size="sm"
            variant="soft"
            onClick={() => handleOpenTx('expense')}
            className="gap-1.5"
          >
            <ArrowUpRight className="w-4 h-4 text-danger" />
            Log expense
          </Button>

          <Button
            size="sm"
            variant="soft"
            onClick={() => setIsDriverLinkModalOpen(true)}
            className="gap-1.5"
          >
            <Link2 className="w-3.5 h-3.5 text-primary" />
            Driver link
            {localUploadLink?.is_active && (
              <span className="size-2 rounded-full bg-emerald-500 shrink-0" />
            )}
          </Button>

          <Button
            size="sm"
            variant="soft"
            onClick={() => setIsEditModalOpen(true)}
            className="gap-1.5"
          >
            <Edit2 className="w-3.5 h-3.5" />
            Edit
          </Button>

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={handleDeleteProperty}
            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            title="Delete property"
            aria-label="Delete property"
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Property Header Banner */}
      <Card className="rounded-3xl p-5 sm:p-8 min-w-0 flex-row flex-wrap items-center justify-between gap-6">
        <div className="flex items-start gap-4 min-w-0 flex-1 basis-72">
          <div className="size-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Icon className="w-7 h-7" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-display text-foreground min-w-0">
                {property.name}
              </h1>
              <Badge
                variant={
                  property.status === 'active'
                    ? 'success'
                    : property.status === 'maintenance'
                    ? 'warning'
                    : 'neutral'
                }
                className="capitalize font-semibold"
              >
                {property.status}
              </Badge>
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground font-medium flex-wrap">
              <span className="capitalize">{property.property_type.replace('_', ' ')}</span>
              {property.identifier && (
                <>
                  <span>•</span>
                  <Badge variant="soft" className="font-semibold uppercase text-2xs">
                    {property.identifier}
                  </Badge>
                </>
              )}
              {property.purchase_date && (
                <>
                  <span>•</span>
                  <span>Acquired {formatDate(property.purchase_date)}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Valuation & Net Equity display */}
        <div className="@container p-4 rounded-2xl bg-muted/60 flex-1 basis-56 max-w-sm min-w-0 flex flex-col gap-2">
          <div>
            <span className="text-label text-muted-foreground block">
              Market valuation
            </span>
            <span className="num text-[length:min(var(--text-figure),11cqi)] font-bold leading-tight tracking-tight text-foreground block whitespace-nowrap">
              {formatMoney(property.estimated_value)}
            </span>
          </div>
          {totalLinkedLiabilities > 0 && (
            <div>
              <span className="text-xs font-medium text-success block">
                Net owner equity ({equityPercentage}%)
              </span>
              <span className="num text-base font-bold text-success block">
                {formatMoney(netOwnerEquity)}
              </span>
            </div>
          )}
        </div>
      </Card>

      {/* Responsive Native Mobile-Friendly Tabbed Workspace */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as typeof activeTab)}
        className="w-full min-w-0 gap-5"
      >
        <div className="w-full min-w-0 overflow-x-auto no-scrollbar pb-0.5">
          <TabsList className="w-max min-w-full lg:w-full grid-flow-col auto-cols-max lg:grid lg:grid-cols-5 gap-1 p-1.5 rounded-2xl bg-muted/70">
            <TabsTrigger value="summary" className="min-h-11 px-3.5 sm:px-4 rounded-xl shrink-0 gap-2">
              <Sparkles className="size-4 shrink-0" />
              <span>Summary</span>
            </TabsTrigger>
            <TabsTrigger value="ledger" className="min-h-11 px-3.5 sm:px-4 rounded-xl shrink-0 gap-2">
              <CalendarDays className="size-4 shrink-0" />
              <span>Transaction Ledger</span>
              <Badge variant="soft" className="text-2xs px-1.5 py-0">
                {unifiedLedgerItems.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="liabilities" className="min-h-11 px-3.5 sm:px-4 rounded-xl shrink-0 gap-2">
              <Landmark className="size-4 shrink-0" />
              <span>Mortgages & Debt</span>
              {liabilities.length > 0 && (
                <Badge variant="warning" className="text-2xs px-1.5 py-0">
                  {liabilities.filter((l) => l.status === 'active').length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="payables" className="min-h-11 px-3.5 sm:px-4 rounded-xl shrink-0 gap-2">
              <HandCoins className="size-4 shrink-0" />
              <span>Payables & Advances</span>
              {payables.length > 0 && (
                <Badge variant="secondary" className="text-2xs px-1.5 py-0">
                  {payables.filter((p) => p.status !== 'paid').length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="documents" className="min-h-11 px-3.5 sm:px-4 rounded-xl shrink-0 gap-2">
              <FileText className="size-4 shrink-0" />
              <span>Documents Vault</span>
              {documents.length > 0 && (
                <Badge variant="soft" className="text-2xs px-1.5 py-0">
                  {documents.length}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* TAB 1: SUMMARY (Default) */}
        <TabsContent value="summary" className="flex flex-col gap-6 min-w-0">

      {/* Financial KPIs */}
      <div
        className="grid-fluid gap-4 [--grid-min:13rem]"
      >
        <StatCard
          label="Market valuation"
          value={formatMoney(property.estimated_value)}
          subtext={`Acquisition: ${formatMoney(property.purchase_price || 0)}`}
          icon={Building2}
          variant="neutral"
          className="@container [&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />

        <StatCard
          label="Net owner equity"
          value={formatMoney(netOwnerEquity)}
          subtext={`${equityPercentage}% owned • ${formatMoney(totalLinkedLiabilities)} debt`}
          icon={ShieldCheck}
          variant={netOwnerEquity > 0 ? 'positive' : 'warning'}
          className="@container [&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />

        <StatCard
          label="Total income"
          value={formatMoney(financials.totalIncome)}
          subtext={`${financials.incomeCount} revenue entries logged`}
          icon={TrendingUp}
          variant="positive"
          className="@container [&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />

        <StatCard
          label="Total expenses"
          value={formatMoney(financials.totalExpense)}
          subtext={`${financials.expenseCount} operating expenses`}
          icon={TrendingDown}
          variant="negative"
          className="@container [&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />

        {payables.length > 0 && (
          <StatCard
            label="Advances and payables"
            value={formatMoney(totalPayablesOwed)}
            subtext={`${payables.length} advances owed to owner`}
            icon={HandCoins}
            variant="warning"
          className="@container [&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />
        )}

        <StatCard
          label="Net operating return"
          value={formatMoney(financials.netCashFlow)}
          subtext={
            financials.netCashFlow >= 0
              ? 'Positive operating margin'
              : 'Negative cash flow to date'
          }
          icon={Sparkles}
          variant={financials.netCashFlow >= 0 ? 'positive' : 'warning'}
          className="@container [&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />
      </div>

      {/* Obligations & Schedule Profile Card */}
      <div className="grid grid-cols-1 @4xl/main:grid-cols-2 gap-6">
        {/* Left: Fixed Obligations (Amortization & Insurance) */}
        <div className="bg-card text-card-foreground rounded-2xl p-5 sm:p-6 shadow-card flex flex-col gap-4 min-w-0">
          <div className="flex items-center gap-2 text-title text-foreground">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
            Fixed obligations and schedule
          </div>

          <div className="space-y-3">
            {/* Monthly Amortization */}
            <div className="p-4 rounded-2xl bg-primary/10 text-foreground flex items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-blue-900 dark:text-blue-300 block">
                    Monthly Loan Amortization
                  </span>
                  {financials.computedFromLoans && (
                    <Badge variant="outline" className="text-2xs px-1.5 py-0 font-semibold bg-primary/10 text-primary">
                      Auto-computed ({financials.linkedLoanCount} loan{financials.linkedLoanCount === 1 ? '' : 's'})
                    </Badge>
                  )}
                </div>
                <span className="text-xl font-extrabold text-blue-950 dark:text-blue-200 block">
                  {formatMoney(financials.monthlyAmortization)}
                  <span className="text-xs font-normal text-blue-700 dark:text-blue-400 ml-1">/ month</span>
                </span>
                <div className="text-xs text-blue-800 dark:text-blue-300">
                  {property.amortization_due_day ? (
                    <span>Due every {property.amortization_due_day}th of the month</span>
                  ) : financials.amortizationDue ? (
                    <span>Next Due: {formatDate(financials.amortizationDue.nextDueDate)} ({financials.amortizationDue.label})</span>
                  ) : (
                    <span>No fixed due day set</span>
                  )}
                </div>
                {/* Active Loans summary pills */}
                {financials.activeLoansSummary && financials.activeLoansSummary.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1 text-[11px]">
                    {financials.activeLoansSummary.map((loan) => (
                      <span
                        key={loan.id}
                        className="inline-flex items-center gap-1 bg-primary/10 text-primary px-2 py-0.5 rounded-lg font-medium"
                      >
                        {loan.lenderName || loan.name}: {formatMoney(loan.monthlyPayment)}/mo
                        {loan.dueDay ? ` (Due ${loan.dueDay}th)` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="text-right shrink-0">
                {financials.amortizationDue ? (
                  <span
                    className={`text-xs font-bold px-3 py-1 rounded-xl inline-block ${
                      financials.amortizationDue.urgency === 'critical'
                        ? 'bg-rose-100 dark:bg-rose-950/60 text-danger dark:text-rose-300'
                        : financials.amortizationDue.urgency === 'warning'
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-warning-soft-foreground dark:text-amber-300'
                        : 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                    }`}
                  >
                    {financials.amortizationDue.label}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">N/A</span>
                )}
                {Number(financials.monthlyAmortization || 0) > 0 && (
                  <button
                    onClick={() => handleOpenTx('expense')}
                    className="block text-xs font-bold text-primary hover:underline mt-1.5 cursor-pointer"
                  >
                    + Log Payment
                  </button>
                )}
              </div>
            </div>

            {/* Annual Insurance Renewal */}
            <div className="p-4 rounded-2xl bg-muted/60 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-bold text-foreground block">
                  Annual Comprehensive Insurance
                </span>
                <span className="text-xl font-extrabold text-foreground block">
                  {formatMoney(property.annual_insurance_amount)}
                  <span className="text-xs font-normal text-muted-foreground ml-1">/ year</span>
                </span>
                <div className="text-xs text-muted-foreground">
                  {property.insurance_renewal_date ? (
                    <span>Next Renewal: {financials.insuranceRenewal.formattedDate}</span>
                  ) : (
                    <span>No renewal date set</span>
                  )}
                </div>
              </div>

              <div className="text-right shrink-0">
                {financials.insuranceRenewal.daysRemaining !== null ? (
                  <span
                    className={`text-xs font-bold px-3 py-1 rounded-xl inline-block ${
                      financials.insuranceRenewal.urgency === 'critical'
                        ? 'bg-rose-100 dark:bg-rose-950/60 text-danger dark:text-rose-300'
                        : financials.insuranceRenewal.urgency === 'warning'
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-warning-soft-foreground dark:text-amber-300'
                        : 'bg-muted text-foreground'
                    }`}
                  >
                    {financials.insuranceRenewal.label}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">N/A</span>
                )}
                {Number(property.annual_insurance_amount || 0) > 0 && (
                  <button
                    onClick={() => handleOpenTx('expense')}
                    className="block text-xs font-bold text-primary hover:underline mt-1.5 cursor-pointer"
                  >
                    + Log Renewal
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Revenue Profile & Reminders */}
        <div className="bg-card text-card-foreground rounded-2xl p-5 sm:p-6 shadow-card flex flex-col gap-4 min-w-0">
          <div className="flex items-center gap-2 text-title text-foreground">
            <Receipt className="w-4 h-4 text-success" />
            Revenue Targets & Notes
          </div>

          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-success-soft space-y-2">
              <span className="text-xs font-bold text-emerald-950 block">Target Revenue Run-Rates</span>
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="text-xs font-semibold text-success uppercase block">
                    Expected daily boundary
                  </span>
                  <span className="text-base font-extrabold text-emerald-950">
                    {formatMoney(property.expected_income_daily || 0)}
                  </span>
                  <span className="text-xs text-success block">/ day</span>
                </div>
                <div>
                  <span className="text-xs font-semibold text-success uppercase block">
                    Expected monthly rental
                  </span>
                  <span className="text-base font-extrabold text-foreground">
                    {formatMoney(property.expected_income_monthly || 0)}
                  </span>
                  <span className="text-xs text-success block">/ month</span>
                </div>
              </div>
            </div>

            {/* Notes & Reminders */}
            <div className="p-4 rounded-2xl bg-muted space-y-1">
              <span className="text-xs font-bold text-muted-foreground block">
                Operating Notes & Reminders
              </span>
              <p className="text-xs text-foreground leading-relaxed">
                {property.notes || 'No operational notes or maintenance instructions recorded.'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Straight-Line Asset Depreciation Profile (Vehicles & Equipment) */}
      {depreciation && (
        <div className="bg-card text-card-foreground rounded-2xl p-5 sm:p-6 shadow-card flex flex-col gap-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-warning-soft text-warning-soft-foreground flex items-center justify-center font-bold shrink-0">
                <Car className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-foreground">
                    Straight-Line Depreciation & Current Book Value
                  </h3>
                  <Badge variant={depreciation.isFullyDepreciated ? 'warning' : 'neutral'} className="text-xs">
                    {depreciation.isFullyDepreciated
                      ? 'Fully Depreciated'
                      : `${depreciation.percentDepreciated}% Depreciated`}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Automated straight-line asset amortization across a {depreciation.usefulLifeYears}-year lifespan with 10% salvage value floor.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 @xl/main:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-muted/60 space-y-1">
              <span className="text-[11px] font-bold text-muted-foreground block">
                Acquisition Cost
              </span>
              <span className="text-base font-extrabold text-foreground">
                {formatMoney(depreciation.costBasis)}
              </span>
              <span className="text-2xs text-muted-foreground block">
                {property.purchase_date ? formatDate(property.purchase_date) : 'Original purchase'}
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-muted/60 space-y-1">
              <span className="text-[11px] font-bold text-muted-foreground block">
                Current Book Value
              </span>
              <span className="text-base font-extrabold text-foreground">
                {formatMoney(depreciation.currentBookValue)}
              </span>
              <span className="text-2xs text-success font-semibold block">
                Floor: {formatMoney(depreciation.salvageValue)} (Salvage)
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-muted/60 space-y-1">
              <span className="text-[11px] font-bold text-muted-foreground block">
                Accumulated Depr.
              </span>
              <span className="text-base font-extrabold text-danger">
                -{formatMoney(depreciation.accumulatedDepreciation)}
              </span>
              <span className="text-2xs text-muted-foreground block">
                -{depreciation.percentDepreciated}% of depreciable cost
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-muted/60 space-y-1">
              <span className="text-[11px] font-bold text-muted-foreground block">
                Monthly Depreciation
              </span>
              <span className="text-base font-extrabold text-foreground">
                {formatMoney(depreciation.monthlyDepreciation)}
              </span>
              <span className="text-2xs text-muted-foreground block">
                Age: {depreciation.elapsedMonths} of {depreciation.usefulLifeYears * 12} mos
              </span>
            </div>
          </div>

          {/* Depreciation Progress Meter */}
          <div className="space-y-1.5 pt-1">
            <div className="flex justify-between text-xs font-semibold text-muted-foreground">
              <span>Depreciation Progress</span>
              <span>{depreciation.percentDepreciated}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-muted overflow-hidden">
              <div
                className={`h-full transition-colors duration-(--motion-fast) duration-500 rounded-full ${
                  depreciation.percentDepreciated >= 80 ? 'bg-amber-500' : 'bg-primary'
                }`}
                style={{ width: `${depreciation.percentDepreciated}%` }}
              />
            </div>
          </div>
        </div>
      )}
        </TabsContent>

        {/* TAB 3: MORTGAGES & DEBT LIABILITIES */}
        <TabsContent value="liabilities" className="min-w-0">

      {/* Mortgages & Asset Debt Liabilities */}
      <div className="bg-card text-card-foreground rounded-2xl p-5 sm:p-6 shadow-card flex flex-col gap-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-foreground">
                  Mortgages & Debt Liabilities
                </h3>
                <Badge variant={liabilities.length > 0 ? 'warning' : 'neutral'} className="text-xs">
                  {liabilities.filter((l) => l.status === 'active').length} Active • {formatMoney(totalLinkedLiabilities)} Total Debt
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Long-term mortgages, auto loans, or financing secured against {property.name}.
              </p>
            </div>
          </div>

          <Button
            size="sm"
            variant="soft"
            onClick={() => {
              setEditingLiability(null);
              setIsLiabilityModalOpen(true);
            }}
            className="rounded-2xl font-bold bg-primary/10 text-primary hover:bg-primary/15 w-fit cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add Loan / Mortgage
          </Button>
        </div>

        {liabilities.length === 0 ? (
          <div className="p-6 rounded-2xl bg-muted/40 text-center space-y-2">
            <p className="text-sm font-semibold text-foreground">No Mortgages or Debt Linked to this Asset</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              If this property has bank financing, adding the mortgage calculates your true Net Owner Equity and tracks amortizations.
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingLiability(null);
                setIsLiabilityModalOpen(true);
              }}
              className="rounded-2xl font-bold mt-2"
            >
              + Link Mortgage or Auto Loan
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 @2xl/main:grid-cols-2 gap-4">
            {liabilities.map((lib) => {
              const isPaidOff = lib.status === 'paid_off' || Number(lib.current_principal_balance) === 0;
              return (
                <div
                  key={lib.id}
                  className="p-5 rounded-2xl bg-card/60 hover:bg-muted/30 transition-colors space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-foreground truncate block">
                          {lib.name}
                        </span>
                        <Badge
                          variant={isPaidOff ? 'success' : 'warning'}
                          className="text-2xs font-semibold capitalize"
                        >
                          {lib.status.replace('_', ' ')}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="text-xs text-muted-foreground">
                          Lender: <strong className="text-foreground">{lib.lender_name}</strong> •{' '}
                          <span className="capitalize">{lib.liability_type.replace('_', ' ')}</span>
                        </span>
                        {lib.credit_card && (
                          <Badge variant="outline" className="text-2xs px-1.5 py-0 font-medium text-primary flex items-center gap-1">
                            <CreditCardIcon className="w-2.5 h-2.5" />
                            {lib.credit_card.bank_name} {lib.credit_card.name} (•••• {lib.credit_card.last_4})
                          </Badge>
                        )}
                        {lib.savings && (
                          <Badge variant="outline" className="text-2xs px-1.5 py-0 font-medium text-success flex items-center gap-1">
                            <Landmark className="w-2.5 h-2.5" />
                            {lib.savings.institution_name} - {lib.savings.name}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => {
                          setEditingLiability(lib);
                          setIsLiabilityModalOpen(true);
                        }}
                        className="rounded-xl text-muted-foreground hover:text-foreground"
                        title="Edit Liability"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={async () => {
                          const confirmed = await confirmModal({
                            title: 'Delete Liability?',
                            description: `Are you sure you want to remove "${lib.name}"?`,
                            confirmText: 'Delete',
                            variant: 'danger',
                          });
                          if (!confirmed) return;

                          // Immediately remove liability from UI, then delete in background
                          setPendingDeletedLiabilityIds((prev) =>
                            prev.includes(lib.id) ? prev : [...prev, lib.id]
                          );
                          toast.success('Liability removed.');

                          if (lib.id.startsWith('optimistic-lib-')) {
                            pendingDeletedTempLibIdsRef.current.add(lib.id);
                            return;
                          }

                          inFlightLiabilityDeletesRef.current.add(lib.id);
                          void (async () => {
                            try {
                              const res = await deleteLiabilityAction(lib.id);
                              if (res?.error) {
                                setPendingDeletedLiabilityIds((prev) =>
                                  prev.filter((id) => id !== lib.id)
                                );
                                toast.error(res.error);
                              } else {
                                router.refresh();
                              }
                            } catch (err: any) {
                              setPendingDeletedLiabilityIds((prev) =>
                                prev.filter((id) => id !== lib.id)
                              );
                              toast.error(err?.message || 'Failed to delete liability. Restored.');
                            } finally {
                              inFlightLiabilityDeletesRef.current.delete(lib.id);
                            }
                          })();
                        }}
                        className="rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        title="Delete Liability"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
                    <div>
                      <span className="text-muted-foreground block text-[11px]">Outstanding Principal</span>
                      <span className="text-base font-extrabold text-foreground">
                        {formatMoney(lib.current_principal_balance)}
                      </span>
                      {Number(lib.term_months || 0) > 0 ? (
                        <span className="text-2xs text-muted-foreground block">
                          {(lib.paid_installment_numbers?.length ?? (isPaidOff ? lib.term_months : 0))} of {lib.term_months} terms paid
                        </span>
                      ) : Number(lib.original_principal || 0) > 0 ? (
                        <span className="text-2xs text-muted-foreground block">
                          of {formatMoney(lib.original_principal)}
                        </span>
                      ) : null}
                    </div>

                    <div>
                      <span className="text-muted-foreground block text-[11px]">Monthly Amortization</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-base font-extrabold text-foreground">
                          {formatMoney(lib.monthly_payment)}
                        </span>
                        {lib.is_amortization_overridden && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-warning-soft text-warning-soft-foreground font-semibold">
                            Override
                          </span>
                        )}
                      </div>
                      <span className="text-2xs text-muted-foreground block">
                        {lib.due_day ? `Due ${lib.due_day}th of month` : 'No set due date'}
                      </span>
                    </div>
                  </div>

                  {!isPaidOff && (
                    <div className="pt-2 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] text-muted-foreground">
                        Rate:{' '}
                        <strong>
                          {lib.interest_rate_type === 'monthly_addon'
                            ? `${lib.interest_rate ?? (Number(lib.annual_interest_rate) / 12).toFixed(2)}% / mo (Add-on)`
                            : lib.interest_rate_type === 'monthly'
                            ? `${lib.interest_rate ?? (Number(lib.annual_interest_rate) / 12).toFixed(2)}% / mo`
                            : `${lib.interest_rate ?? lib.annual_interest_rate}% p.a.`}
                        </strong>
                      </span>
                      <div className="flex items-center gap-1.5">
                        {Number(lib.term_months || 0) > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedAmortizationLiability(lib)}
                            className="rounded-xl text-xs font-semibold h-8 px-2.5"
                            title="View Amortization Schedule"
                          >
                            <TrendingDown className="w-3.5 h-3.5 mr-1 text-primary" />
                            Schedule
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => {
                            setPayingLiability(lib);
                            setPaymentAmount(
                              lib.monthly_payment > 0 ? String(lib.monthly_payment) : String(lib.current_principal_balance)
                            );
                          }}
                          className="rounded-xl text-xs font-bold shadow-card h-8"
                        >
                          Record Payment
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
        </TabsContent>

        {/* TAB 4: ASSET PAYABLES & ADVANCES */}
        <TabsContent value="payables" className="min-w-0">

      {/* Payables & Operational Advances Owed (From Receivables) */}
      <div className="bg-card text-card-foreground rounded-2xl p-5 sm:p-6 shadow-card flex flex-col gap-4 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold shrink-0">
              <HandCoins className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-foreground">
                  Asset Payables & Advances (Due to Owner)
                </h3>
                <Badge variant="secondary" className="text-xs">
                  {payables.filter((p) => p.status !== 'paid').length} Outstanding
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Operational funds, maintenance, or bill shares advanced for {property.name} from your personal accounts.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {propertyContact && (
              <Link
                href={`/dashboard/receivables/${propertyContact.id}`}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primary bg-primary/10 hover:bg-primary/15 px-3.5 py-2 rounded-xl transition-colors duration-(--motion-fast) cursor-pointer group"
              >
                <span>Manage in Receivables</span>
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            )}
          </div>
        </div>

        {/* Total Payables Summary Card */}
        <div className="grid grid-cols-1 @xl/main:grid-cols-3 gap-3">
          <div className="p-4 rounded-2xl bg-muted/60 space-y-1">
            <span className="text-label text-muted-foreground block">
              Total payables outstanding
            </span>
            <span className="num text-xl font-bold text-foreground">
              {formatMoney(totalPayablesOwed)}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-muted/60 space-y-1">
            <span className="text-label text-muted-foreground block">
              Total advances recorded
            </span>
            <span className="num text-xl font-bold text-foreground">
              {formatMoney(totalAdvancesOriginated)}
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-muted/60 space-y-1">
            <span className="text-label text-muted-foreground block">
              Repaid / cleared to date
            </span>
            <span className="num text-xl font-bold text-success">
              {formatMoney(Math.max(0, totalAdvancesOriginated - totalPayablesOwed))}
            </span>
          </div>
        </div>

        {/* Payables List */}
        {payables.length === 0 ? (
          <div className="p-6 text-center rounded-2xl bg-muted/30 space-y-2">
            <HandCoins className="w-6 h-6 text-muted-foreground mx-auto opacity-70" />
            <p className="text-xs font-semibold text-muted-foreground">
              No outstanding payables currently recorded for this asset.
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              When an advance or loan is recorded in Receivables with &quot;{property.name}&quot; as the borrower, it automatically tracks here as an asset payable.
            </p>
          </div>
        ) : (
          <div className="space-y-2 pt-1">
            {payables.map((loan) => (
              <div
                key={loan.id}
                className="flex items-center justify-between p-3.5 rounded-2xl bg-muted/50 hover:bg-muted/70 transition-colors text-xs gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-foreground truncate">
                      {loan.reason || 'Asset Cash Advance'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md font-bold text-2xs ${
                        loan.status === 'paid'
                          ? 'bg-success-soft text-success'
                          : 'bg-primary/10 text-primary'
                      }`}
                    >
                      {loan.status === 'paid' ? 'Settled' : 'Payable'}
                    </span>
                  </div>
                  <div className="text-muted-foreground text-[11px] mt-0.5 flex items-center gap-2 flex-wrap">
                    <span>Advanced {formatDate(loan.loaned_on)}</span>
                    {loan.due_date && <span>• Due {formatDate(loan.due_date)}</span>}
                    {Number(loan.monthly_interest_rate || 0) > 0 && (
                      <span className="text-primary font-semibold">• {loan.monthly_interest_rate}%/mo</span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span
                    className={`font-bold text-sm block ${
                      loan.status === 'paid' ? 'text-success' : 'text-foreground'
                    }`}
                  >
                    {loan.status === 'paid'
                      ? formatMoney(loan.amount)
                      : formatMoney(loan.balance_remaining)}
                  </span>
                  {loan.status !== 'paid' && Number(loan.amount) > Number(loan.balance_remaining) && (
                    <span className="text-2xs text-muted-foreground block">
                      of {formatMoney(loan.amount)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
        </TabsContent>

        {/* TAB 5: DOCUMENTS & COMPLIANCE VAULT */}
        <TabsContent value="documents" className="min-w-0">

      {/* Documents & Compliance Vault */}
      <PropertyDocumentsSection
        property={property}
        documents={documents}
      />
        </TabsContent>

        {/* TAB 2: ASSET TRANSACTION LEDGER (CALENDAR + LIST) */}
        <TabsContent value="ledger" className="min-w-0">

      {/* Transaction Ledger Section */}
      <Card className="rounded-3xl p-5 sm:p-8 shadow-card overflow-hidden min-w-0 space-y-6">
        <div className="flex flex-col gap-4">
          {/* Pending Driver Receipt Verification Queue */}
          {pendingRemittances.length > 0 && (
            <div className="rounded-2xl bg-warning-soft p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-warning-soft-foreground shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-warning-soft-foreground">
                    {pendingRemittances.length} Driver Receipt
                    {pendingRemittances.length === 1 ? '' : 's'} Pending Verification
                  </span>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="soft"
                  onClick={() => setIsDriverLinkModalOpen(true)}
                  className="rounded-xl text-xs font-semibold gap-1"
                >
                  <Link2 className="size-3" />
                  Manage Driver Link
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {pendingRemittances.slice(0, 6).map((remit) => {
                  const isFlagged = remit.flag_reasons.length > 0;
                  return (
                    <div
                      key={remit.id}
                      className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-card shadow-2xs min-w-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="num text-sm font-extrabold text-foreground">
                            +{formatMoney(Number(remit.parsed_amount || 0))}
                          </span>
                          <Badge variant="secondary" className="text-[10px] font-bold capitalize">
                            {remit.provider}
                          </Badge>
                          {isFlagged && (
                            <Badge variant="warning" className="text-[10px] font-bold">
                              Flagged
                            </Badge>
                          )}
                        </div>
                        <p className="text-2xs text-muted-foreground truncate">
                          {remit.covered_dates.join(', ')}
                          {remit.reference_number ? ` • Ref ${remit.reference_number}` : ''}
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="xs"
                        onClick={() => setReviewingRemittance(remit)}
                        className="rounded-xl shrink-0 font-bold gap-1"
                      >
                        <Receipt className="size-3.5" />
                        Verify
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-foreground truncate">Asset Transaction Ledger</h3>
              <p className="text-xs text-muted-foreground truncate">
                Calendar &amp; history of income, expenses, coding days, and maintenance for {property.name}.
              </p>
            </div>

            {/* View Toggle (Calendar vs List) */}
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <div className="bg-muted p-1 rounded-2xl inline-flex items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant={ledgerViewMode === 'calendar' ? 'default' : 'ghost'}
                  onClick={() => setLedgerViewMode('calendar')}
                  className="rounded-xl gap-1.5 font-bold cursor-pointer min-h-9 px-3"
                >
                  <CalendarDays className="size-3.5" />
                  Calendar
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={ledgerViewMode === 'list' ? 'default' : 'ghost'}
                  onClick={() => setLedgerViewMode('list')}
                  className="rounded-xl gap-1.5 font-bold cursor-pointer min-h-9 px-3"
                >
                  <ListIcon className="size-3.5" />
                  List
                </Button>
              </div>
            </div>
          </div>

          {/* Synchronized Month Filter Bar (Applies to both Calendar & List) */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-muted/50">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                type="button"
                size="icon-xs"
                variant="soft"
                onClick={() => {
                  setListShowAllMonths(false);
                  setSelectedMonth((m) => shiftYearMonth(m, -1));
                }}
                aria-label="Previous month"
                className="rounded-xl size-9 cursor-pointer"
              >
                <ChevronLeft className="size-4" />
              </Button>

              <Input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) {
                    setListShowAllMonths(false);
                    setSelectedMonth(e.target.value);
                  }
                }}
                aria-label="Filter by month"
                className="h-9 w-40 sm:w-44 text-xs font-bold rounded-xl bg-card px-3"
              />

              <Button
                type="button"
                size="icon-xs"
                variant="soft"
                onClick={() => {
                  setListShowAllMonths(false);
                  setSelectedMonth((m) => shiftYearMonth(m, 1));
                }}
                aria-label="Next month"
                className="rounded-xl size-9 cursor-pointer"
              >
                <ChevronRight className="size-4" />
              </Button>

              {(selectedMonth !== currentYearMonth || listShowAllMonths) && (
                <Button
                  type="button"
                  size="xs"
                  variant="soft"
                  onClick={() => {
                    setListShowAllMonths(false);
                    setSelectedMonth(currentYearMonth);
                  }}
                  className="rounded-xl text-xs font-semibold h-9 px-3 cursor-pointer"
                >
                  Current month
                </Button>
              )}

              {ledgerViewMode === 'list' && (
                <Button
                  type="button"
                  size="xs"
                  variant={listShowAllMonths ? 'default' : 'soft'}
                  onClick={() => setListShowAllMonths((prev) => !prev)}
                  className="rounded-xl text-xs font-semibold h-9 px-3 cursor-pointer"
                >
                  {listShowAllMonths ? `Showing All Months` : `All months`}
                </Button>
              )}
            </div>

            <span className="text-xs font-bold text-foreground">
              {listShowAllMonths && ledgerViewMode === 'list'
                ? 'All recorded months'
                : selectedMonthLabel}
            </span>
          </div>

          {/* List-Mode Kind & Search Controls */}
          {ledgerViewMode === 'list' && (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex p-1 rounded-2xl bg-muted/80 overflow-x-auto no-scrollbar">
                <Button
                  size="xs"
                  variant={kindFilter === 'all' ? 'default' : 'ghost'}
                  onClick={() => setKindFilter('all')}
                  className="rounded-xl text-xs font-bold cursor-pointer"
                >
                  All ({monthFilterCounts.all})
                </Button>
                {monthFilterCounts.advances > 0 && (
                  <Button
                    size="xs"
                    variant={kindFilter === 'advance' ? 'default' : 'ghost'}
                    onClick={() => setKindFilter('advance')}
                    className={`rounded-xl text-xs font-bold cursor-pointer ${
                      kindFilter === 'advance' ? 'bg-indigo-600 hover:bg-indigo-700 text-white' : ''
                    }`}
                  >
                    Advances & Payables ({monthFilterCounts.advances})
                  </Button>
                )}
                <Button
                  size="xs"
                  variant={kindFilter === 'expense' ? 'default' : 'ghost'}
                  onClick={() => setKindFilter('expense')}
                  className="rounded-xl text-xs font-bold cursor-pointer"
                >
                  Expenses ({monthFilterCounts.expenses})
                </Button>
                <Button
                  size="xs"
                  variant={kindFilter === 'income' ? 'default' : 'ghost'}
                  onClick={() => setKindFilter('income')}
                  className={`rounded-xl text-xs font-bold cursor-pointer ${
                    kindFilter === 'income' ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''
                  }`}
                >
                  Income ({monthFilterCounts.income})
                </Button>
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground z-10 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Search note, category..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 pr-3 h-9 text-xs rounded-xl bg-muted w-48 min-w-0"
                />
              </div>
            </div>
          )}
        </div>

        {ledgerViewMode === 'calendar' ? (
          <PropertyLedgerCalendar
            property={property}
            yearMonth={selectedMonth}
            todayStr={todayManilaStr}
            items={unifiedLedgerItems}
            calendarEvents={calendarEvents}
            onLogTransactions={(kind, dates) => handleOpenTx(kind, dates)}
            onSetCalendarEvents={(dates, type) =>
              handleOpenCalendarEventsModal(dates, type)
            }
            onDeleteTransaction={handleDeleteTransaction}
            onEditTransaction={handleEditTransaction}
            onDeleteCalendarEvent={handleDeleteCalendarEvent}
            onEditCalendarEvent={handleEditCalendarEvent}
            remittanceByTxId={remittanceByTxId}
            onInspectRemittance={(r) => setReviewingRemittance(r)}
            onOpenLiabilitySchedule={(libId) => {
              const targetLib = liabilities.find((l) => l.id === libId);
              if (targetLib) setSelectedAmortizationLiability(targetLib);
            }}
          />
        ) : filteredLedgerItems.length === 0 ? (
          <div className="text-center py-12 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-muted text-muted-foreground flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <p className="text-xs text-muted-foreground font-medium">
              {searchQuery
                ? 'No transactions found matching your search.'
                : listShowAllMonths
                ? 'No transactions recorded for this asset yet.'
                : `No transactions recorded in ${selectedMonthLabel}.`}
            </p>
            {!searchQuery && (
              <div className="flex items-center justify-center gap-2 pt-2">
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => handleOpenTx('income')}
                  className="rounded-xl bg-success-soft text-success font-bold hover:bg-emerald-500/20"
                >
                  + Log Income
                </Button>
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => handleOpenTx('expense')}
                  className="rounded-xl bg-danger-soft text-danger font-bold hover:bg-rose-500/20"
                >
                  + Log Expense
                </Button>
              </div>
            )}
          </div>
        ) : (
          <TooltipProvider delay={150}>
            <div className="space-y-2">
              {filteredLedgerItems.map((item) => {
                const linkedMeta = parseSingleAmountDates(item.title, item.occurredOn);
                const linkedRemit = item.txId ? remittanceByTxId[item.txId] : undefined;

                return (
                  <div
                    key={item.id}
                    className="py-3.5 sm:py-4 flex items-start justify-between gap-3 hover:bg-muted/50 px-2 rounded-2xl transition-colors min-w-0"
                  >
                    {/* Left: Icon, Date, Title, Category / Method (with hover description tooltip) */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <div className="flex items-start gap-3 sm:gap-3.5 min-w-0 flex-1 cursor-default" />
                        }
                      >
                        <div
                          className={`size-9 sm:size-10 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                            item.kind === 'income'
                              ? 'bg-success-soft text-success'
                              : item.kind === 'advance'
                              ? 'bg-primary/10 text-primary'
                              : 'bg-danger-soft text-danger'
                          }`}
                        >
                          {item.kind === 'income' ? (
                            <ArrowDownRight className="w-5 h-5" />
                          ) : item.kind === 'advance' ? (
                            <HandCoins className="w-5 h-5" />
                          ) : (
                            <ArrowUpRight className="w-5 h-5" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap min-w-0">
                            <span className="text-xs sm:text-sm font-bold text-foreground truncate">
                              {linkedMeta ? linkedMeta.cleanTitle : item.title}
                            </span>
                            {linkedMeta && (
                              <span className="inline-flex items-center gap-1 text-2xs font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
                                <Link2 className="size-2.5" />
                                {linkedMeta.rangeLabel} ({linkedMeta.linkedDates.length}d)
                              </span>
                            )}
                            {item.categoryName && (
                              <span
                                className={`text-2xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                  item.isAdvance
                                    ? 'bg-primary/10 text-primary'
                                    : 'text-foreground bg-muted'
                                }`}
                              >
                                {item.categoryName}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            <span>{formatDate(item.occurredOn)}</span>
                            <span className="ml-1.5">• {item.paymentMethod.replace('_', ' ')}</span>
                          </div>
                        </div>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="max-w-xs flex-col items-start gap-1 py-2 px-3 rounded-xl shadow-overlay text-left"
                      >
                        <span className="text-xs font-bold leading-snug">
                          {linkedMeta ? linkedMeta.cleanTitle : item.title}
                        </span>
                        <span className="text-[11px] opacity-90">
                          {item.kind === 'income' ? '+' : '-'}
                          {formatMoney(item.amount)} • {formatDate(item.occurredOn)}
                          {linkedMeta ? ` (${linkedMeta.rangeLabel})` : ''}
                        </span>
                        <span className="text-[10px] opacity-75">
                          {item.categoryName ? `${item.categoryName} • ` : ''}
                          {item.paymentMethod.replace('_', ' ')}
                        </span>
                      </TooltipContent>
                    </Tooltip>

                    {/* Right: Amount & Actions */}
                    <div className="shrink-0 flex items-center gap-1.5 sm:gap-2 text-right pt-0.5">
                      {linkedRemit && (
                        <button
                          type="button"
                          onClick={() => setReviewingRemittance(linkedRemit)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition-colors ${
                            linkedRemit.verification_status === 'verified'
                              ? 'bg-success-soft text-success hover:bg-emerald-500/20'
                              : linkedRemit.flag_reasons.length > 0
                              ? 'bg-warning-soft text-warning-soft-foreground hover:bg-amber-500/25'
                              : 'bg-primary/12 text-primary hover:bg-primary/20'
                          }`}
                          title="Inspect uploaded payment screenshot"
                        >
                          {linkedRemit.verification_status === 'verified' ? (
                            <>
                              <CheckCircle2 className="size-3" />
                              <span className="hidden sm:inline">Verified</span>
                            </>
                          ) : linkedRemit.flag_reasons.length > 0 ? (
                            <>
                              <AlertTriangle className="size-3" />
                              <span className="hidden sm:inline">Flagged</span>
                            </>
                          ) : (
                            <>
                              <Receipt className="size-3" />
                              <span className="hidden sm:inline">Verify</span>
                            </>
                          )}
                        </button>
                      )}

                      <div className="mr-1">
                        <span
                          className={`text-sm sm:text-base font-extrabold block whitespace-nowrap ${
                            item.kind === 'income'
                              ? 'text-success'
                              : item.kind === 'advance'
                              ? item.status === 'paid'
                                ? 'text-success'
                                : 'text-primary'
                              : 'text-foreground'
                          }`}
                        >
                          {item.kind === 'income' ? '+' : '-'}
                          {formatMoney(item.amount)}
                        </span>
                        <span
                          className={`text-2xs capitalize block font-bold ${
                            item.kind === 'advance'
                              ? item.status === 'paid'
                                ? 'text-success'
                                : 'text-primary'
                              : 'text-muted-foreground font-normal'
                          }`}
                        >
                          {item.kind === 'advance'
                            ? item.status === 'paid'
                              ? 'Settled'
                              : 'Payable Owed'
                            : item.kind === 'transfer'
                            ? 'Debt payment'
                            : item.kind}
                        </span>
                      </div>

                      {item.isAdvance && item.loanId ? (
                        <Link
                          href={`/dashboard/loans/${item.loanId}`}
                          className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                          title="View Loan Details"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                      ) : item.txId ? (
                        <>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => handleEditTransaction(item.txId!)}
                            className="rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                            title="Edit Entry"
                          >
                            <Edit2 className="w-4 h-4" />
                          </Button>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => handleDeleteTransaction(item.txId!)}
                            className="rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                            title="Delete Transaction"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </>
                      ) : item.liabilityId ? (
                        <Button
                          size="xs"
                          variant="soft"
                          onClick={() => {
                            const targetLib = liabilities.find((l) => l.id === item.liabilityId);
                            if (targetLib) setSelectedAmortizationLiability(targetLib);
                          }}
                          className="rounded-xl text-xs font-semibold"
                          title="Open Amortization Schedule"
                        >
                          Schedule
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </TooltipProvider>
        )}
      </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Property Modal */}
      <PropertyModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        property={property}
        liabilities={liabilities}
        onOptimisticUpdate={(patch) => {
          setOptimisticPropertyPatch({ patch, committed: false });
          return {
            onSuccess: () => {
              setOptimisticPropertyPatch((prev) =>
                prev ? { ...prev, committed: true } : null
              );
              router.refresh();
            },
            onError: () => {
              setOptimisticPropertyPatch(null);
            },
          };
        }}
      />

      {/* Property Transaction Modal */}
      <PropertyTransactionModal
        isOpen={isTxModalOpen}
        onClose={() => {
          setIsTxModalOpen(false);
          setEditingTransaction(null);
        }}
        properties={allProperties}
        defaultPropertyId={property.id}
        defaultKind={txKind}
        initialDates={txInitialDates}
        categories={categories}
        creditCards={creditCards}
        editingTransaction={editingTransaction}
        onOptimisticSubmit={handleOptimisticTxSubmit}
        onOptimisticUpdate={handleOptimisticTxUpdate}
      />

      {/* Coding / Maintenance Calendar Event Modal */}
      <PropertyCalendarEventModal
        isOpen={isEventModalOpen}
        onClose={() => {
          setIsEventModalOpen(false);
          setEventModalInitialNote(null);
        }}
        property={property}
        initialDates={eventModalDates}
        defaultEventType={eventModalDefaultType}
        initialNote={eventModalInitialNote}
        onOptimisticUpsert={handleOptimisticCalendarEventUpsert}
      />

      {/* Liability Modal */}
      <LiabilityModal
        isOpen={isLiabilityModalOpen}
        onClose={() => {
          setIsLiabilityModalOpen(false);
          setEditingLiability(null);
        }}
        liability={editingLiability}
        defaultPropertyId={property.id}
        properties={allProperties}
        creditCards={creditCards}
        savingsAccounts={savingsAccounts}
        onOptimisticSubmit={({ mode, tempId, patch }) => {
          if (mode === 'update') {
            setOptimisticLiabilityPatches((prev) => ({
              ...prev,
              [tempId]: { patch, committed: false },
            }));
            return {
              onSuccess: () => {
                setOptimisticLiabilityPatches((prev) =>
                  prev[tempId]
                    ? { ...prev, [tempId]: { ...prev[tempId], committed: true } }
                    : prev
                );
                router.refresh();
              },
              onError: () => {
                setOptimisticLiabilityPatches((prev) => {
                  const next = { ...prev };
                  delete next[tempId];
                  return next;
                });
              },
            };
          }

          const nowIso = new Date().toISOString();
          const newLib: Liability = {
            id: tempId,
            website_id: property.website_id,
            user_id: property.user_id,
            name: patch.name || 'New Liability',
            lender_name: patch.lender_name || '',
            liability_type: patch.liability_type || 'mortgage',
            original_principal: Number(patch.original_principal || 0),
            current_principal_balance: Number(patch.current_principal_balance || 0),
            interest_rate_type: patch.interest_rate_type || 'annual',
            interest_rate: Number(patch.interest_rate || 0),
            annual_interest_rate: Number(patch.annual_interest_rate || 0),
            term_months: patch.term_months ?? null,
            monthly_payment: Number(patch.monthly_payment || 0),
            is_amortization_overridden: patch.is_amortization_overridden ?? false,
            due_day: patch.due_day ?? null,
            start_date: patch.start_date ?? null,
            first_payment_date: patch.first_payment_date ?? null,
            property_id: patch.property_id ?? property.id,
            linked_account_type: patch.linked_account_type ?? null,
            credit_card_id: patch.credit_card_id ?? null,
            savings_id: patch.savings_id ?? null,
            credit_card: patch.credit_card ?? null,
            savings: patch.savings ?? null,
            status: patch.status || 'active',
            notes: patch.notes ?? null,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          setOptimisticAddedLiabilities((prev) => [{ liability: newLib }, ...prev]);

          return {
            onSuccess: (savedId?: string) => {
              if (savedId) {
                setOptimisticAddedLiabilities((prev) =>
                  prev.map((item) =>
                    item.liability.id === tempId
                      ? { ...item, resolvedServerId: savedId }
                      : item
                  )
                );
                if (pendingDeletedTempLibIdsRef.current.has(tempId)) {
                  pendingDeletedTempLibIdsRef.current.delete(tempId);
                  void deleteLiabilityAction(savedId).then(() => router.refresh());
                }
              }
              router.refresh();
            },
            onError: () => {
              setOptimisticAddedLiabilities((prev) =>
                prev.filter((item) => item.liability.id !== tempId)
              );
            },
          };
        }}
      />

      {/* Record Liability Payment Dialog */}
      {payingLiability && (
        <ResponsiveDialog open={!!payingLiability} onOpenChange={(open) => !open && setPayingLiability(null)}>
          <ResponsiveDialogContent className="sm:max-w-md p-6 space-y-4">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>Record Payment for {payingLiability.name}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Deduct from savings and reduce principal debt balance. This is logged as a transfer without inflating expenses.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className="space-y-4 pt-2">
              <div>
                <label className="text-xs font-bold text-muted-foreground block mb-1">
                  Payment Amount *
                </label>
                <MoneyInput
                  value={paymentAmount}
                  onChange={setPaymentAmount}
                  placeholder="0.00"
                  className="rounded-2xl"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-muted-foreground block mb-1">
                  Fund From Savings Account (Optional)
                </label>
                <select
                  value={paymentSavingsId}
                  onChange={(e) => setPaymentSavingsId(e.target.value)}
                  className="w-full h-11 px-3 text-sm bg-background rounded-2xl focus:outline-none focus:ring-2 focus:ring-primary font-medium"
                >
                  <option value="">Do not deduct from savings (External payment)</option>
                  {savingsAccounts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (Balance: {formatMoney(s.current_balance)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Live Commercial Amortization Breakdown */}
              {payingLiability.annual_interest_rate > 0 && paymentSplit && paymentSplit.interestPortion > 0 && (
                <div className="p-3.5 rounded-2xl bg-muted/60 text-xs space-y-2">
                  <div className="flex items-center justify-between font-bold text-foreground">
                    <span className="flex items-center gap-1.5 text-muted-foreground text-2xs">
                      <TrendingDown className="w-3.5 h-3.5 text-primary" />
                      Amortization Breakdown
                    </span>
                    <span className="text-2xs font-semibold text-muted-foreground">
                      {payingLiability.annual_interest_rate}% p.a.
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <span className="text-muted-foreground block text-2xs">Principal (Debt Reduction)</span>
                      <span className="font-extrabold text-success text-sm">
                        {formatMoney(paymentSplit.principalPortion)}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-2xs">Interest (Financing Expense)</span>
                      <span className="font-extrabold text-warning-soft-foreground text-sm">
                        {formatMoney(paymentSplit.interestPortion)}
                      </span>
                    </div>
                  </div>
                  <div className="pt-1 text-[11px] text-muted-foreground">
                    New Principal Balance:{' '}
                    <strong className="text-foreground">{formatMoney(paymentSplit.newBalance)}</strong>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  variant="ghost"
                  onClick={() => setPayingLiability(null)}
                  className="rounded-2xl font-bold"
                >
                  Cancel
                </Button>
                <Button
                  disabled={!paymentAmount || Number(paymentAmount) <= 0}
                  onClick={() => {
                    const targetLib = payingLiability;
                    const amt = Number(paymentAmount);
                    const principalReduction = paymentSplit?.principalPortion ?? amt;
                    const interestPortion = paymentSplit?.interestPortion ?? 0;
                    const nextBalance = Math.max(
                      0,
                      Number((Number(targetLib.current_principal_balance || 0) - principalReduction).toFixed(2))
                    );
                    const nextStatus = nextBalance <= 0 ? 'paid_off' : targetLib.status;
                    const paidDate = todayManilaStr;
                    const nowIso = new Date().toISOString();
                    const paymentMethod = paymentSavingsId ? 'bank_transfer' : 'cash';
                    const optimisticPaymentTxs: OptimisticTxItem[] = [];
                    const batchStamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

                    if (principalReduction > 0) {
                      optimisticPaymentTxs.push({
                        tx: {
                          id: `optimistic-tx-lib-prin-${batchStamp}`,
                          website_id: property.website_id,
                          user_id: property.user_id,
                          kind: 'transfer',
                          amount: principalReduction,
                          category_id: null,
                          category: null,
                          payment_method: paymentMethod,
                          credit_card_id: null,
                          credit_card: null,
                          savings_id: paymentSavingsId || null,
                          transfer_to_savings_id: null,
                          property_id: property.id,
                          occurred_on: paidDate,
                          note:
                            interestPortion > 0
                              ? `Payment for ${targetLib.name} (Principal)`
                              : `Payment for ${targetLib.name}`,
                          created_at: nowIso,
                        },
                      });
                    }
                    if (interestPortion > 0) {
                      optimisticPaymentTxs.push({
                        tx: {
                          id: `optimistic-tx-lib-int-${batchStamp}`,
                          website_id: property.website_id,
                          user_id: property.user_id,
                          kind: 'expense',
                          amount: interestPortion,
                          category_id: null,
                          category: null,
                          payment_method: paymentMethod,
                          credit_card_id: null,
                          credit_card: null,
                          savings_id: paymentSavingsId || null,
                          transfer_to_savings_id: null,
                          property_id: property.id,
                          occurred_on: paidDate,
                          note: `Payment for ${targetLib.name} (Interest)`,
                          created_at: nowIso,
                        },
                      });
                    }
                    const optimisticPaymentTxIds = new Set(
                      optimisticPaymentTxs.map((item) => item.tx.id)
                    );

                    // Immediately update liability balance & asset ledger in UI & close dialog
                    setOptimisticLiabilityPatches((prev) => ({
                      ...prev,
                      [targetLib.id]: {
                        patch: {
                          current_principal_balance: nextBalance,
                          status: nextStatus,
                        },
                        committed: false,
                      },
                    }));
                    if (optimisticPaymentTxs.length > 0) {
                      setOptimisticAddedTxs((prev) => [...optimisticPaymentTxs, ...prev]);
                    }
                    toast.success(`Payment of ${formatMoney(amt)} recorded!`);
                    setPayingLiability(null);

                    void (async () => {
                      try {
                        const res = await recordLiabilityPaymentAction({
                          liabilityId: targetLib.id,
                          amount: amt,
                          principalAmount: principalReduction,
                          interestAmount: interestPortion > 0 ? interestPortion : undefined,
                          paidOn: paidDate,
                          savingsAccountId: paymentSavingsId || null,
                          note: `Payment for ${targetLib.name}`,
                        });
                        if (res?.error) {
                          setOptimisticLiabilityPatches((prev) => {
                            const next = { ...prev };
                            delete next[targetLib.id];
                            return next;
                          });
                          if (optimisticPaymentTxIds.size > 0) {
                            setOptimisticAddedTxs((prev) =>
                              prev.filter((item) => !optimisticPaymentTxIds.has(item.tx.id))
                            );
                          }
                          toast.error(res.error);
                        } else {
                          setOptimisticLiabilityPatches((prev) =>
                            prev[targetLib.id]
                              ? { ...prev, [targetLib.id]: { ...prev[targetLib.id], committed: true } }
                              : prev
                          );
                          const tempIdOrder = optimisticPaymentTxs.map((item) => item.tx.id);
                          const savedIds = res.createdTransactionIds || [];
                          if (tempIdOrder.length > 0 && savedIds.length > 0) {
                            setOptimisticAddedTxs((prev) =>
                              prev.map((entry) => {
                                const idx = tempIdOrder.indexOf(entry.tx.id);
                                if (idx !== -1 && savedIds[idx]) {
                                  return { ...entry, resolvedServerId: savedIds[idx] };
                                }
                                return entry;
                              })
                            );
                          } else if (optimisticPaymentTxIds.size > 0) {
                            setOptimisticAddedTxs((prev) =>
                              prev.filter((item) => !optimisticPaymentTxIds.has(item.tx.id))
                            );
                          }
                          router.refresh();
                        }
                      } catch (err: any) {
                        setOptimisticLiabilityPatches((prev) => {
                          const next = { ...prev };
                          delete next[targetLib.id];
                          return next;
                        });
                        if (optimisticPaymentTxIds.size > 0) {
                          setOptimisticAddedTxs((prev) =>
                            prev.filter((item) => !optimisticPaymentTxIds.has(item.tx.id))
                          );
                        }
                        toast.error(err?.message || 'Payment recording failed. Reverted.');
                      }
                    })();
                  }}
                  className="rounded-2xl font-bold shadow-card"
                >
                  Confirm Payment
                </Button>
              </div>
            </div>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      )}

      {/* Amortization Schedule Modal */}
      <AmortizationScheduleModal
        isOpen={!!selectedAmortizationLiability}
        onClose={() => setSelectedAmortizationLiability(null)}
        liability={selectedAmortizationLiability}
        onInstallmentToggled={({
          liabilityId,
          installmentNumber,
          isPaid,
          paidInstallmentNumbers,
          currentPrincipalBalance,
          status,
          dueDate,
          principalAmount = 0,
          interestAmount = 0,
          createdTransactionIds = [],
        }) => {
          const targetLib = liabilities.find((l) => l.id === liabilityId);
          setOptimisticLiabilityPatches((prev) => ({
            ...prev,
            [liabilityId]: {
              patch: {
                paid_installment_numbers: paidInstallmentNumbers,
                current_principal_balance: currentPrincipalBalance,
                status,
              },
              committed: true,
            },
          }));
          if (!targetLib) return;

          const tag = buildLiabilityInstallmentNoteTag(targetLib.name, installmentNumber);
          if (isPaid && dueDate) {
            const nowIso = new Date().toISOString();
            const paymentMethod = targetLib.savings_id ? 'bank_transfer' : 'cash';
            const added: OptimisticTxItem[] = [];
            if (principalAmount > 0) {
              added.push({
                tx: {
                  id: `optimistic-amort-prin-${liabilityId}-${installmentNumber}-${Date.now()}`,
                  website_id: property.website_id,
                  user_id: property.user_id,
                  kind: 'transfer',
                  amount: principalAmount,
                  category_id: null,
                  category: null,
                  payment_method: paymentMethod,
                  credit_card_id: null,
                  credit_card: null,
                  savings_id: null,
                  transfer_to_savings_id: null,
                  property_id: property.id,
                  occurred_on: dueDate,
                  note: interestAmount > 0 ? `${tag} (Principal)` : tag,
                  created_at: nowIso,
                },
                resolvedServerId: createdTransactionIds[0],
              });
            }
            if (interestAmount > 0) {
              added.push({
                tx: {
                  id: `optimistic-amort-int-${liabilityId}-${installmentNumber}-${Date.now()}`,
                  website_id: property.website_id,
                  user_id: property.user_id,
                  kind: 'expense',
                  amount: interestAmount,
                  category_id: null,
                  category: null,
                  payment_method: paymentMethod,
                  credit_card_id: null,
                  credit_card: null,
                  savings_id: null,
                  transfer_to_savings_id: null,
                  property_id: property.id,
                  occurred_on: dueDate,
                  note: `${tag} (Interest)`,
                  created_at: nowIso,
                },
                resolvedServerId:
                  principalAmount > 0
                    ? createdTransactionIds[1]
                    : createdTransactionIds[0],
              });
            }
            if (added.length > 0) {
              setOptimisticAddedTxs((prev) => [...added, ...prev]);
            }
          } else if (!isPaid) {
            const matchingRealIds = transactions
              .filter((t) => (t.note || '').startsWith(tag))
              .map((t) => t.id);
            if (matchingRealIds.length > 0) {
              setPendingDeletedTxIds((prev) =>
                Array.from(new Set([...prev, ...matchingRealIds]))
              );
            }
            setOptimisticAddedTxs((prev) =>
              prev.filter((entry) => !(entry.tx.note || '').startsWith(tag))
            );
          }
        }}
      />

      {/* Driver Upload Link Modal */}
      <DriverLinkModal
        isOpen={isDriverLinkModalOpen}
        onClose={() => setIsDriverLinkModalOpen(false)}
        property={property}
        uploadLink={localUploadLink}
        onLinkUpdated={(updatedLink) => setLocalUploadLink(updatedLink)}
      />

      {/* Side-by-Side Receipt Verification Modal */}
      <RemittanceReviewModal
        remittance={reviewingRemittance}
        onClose={() => setReviewingRemittance(null)}
        onDecision={handleRemittanceDecision}
      />
    </div>
  );
}
