'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { deletePropertyAction } from '@/app/actions/properties';
import { toast } from 'sonner';
import {
  Building2,
  Car,
  Plus,
  Trash2,
  Edit2,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  Clock,
  ChevronRight,
  FileText,
  Search,
  AlertCircle,
  Sparkles,
  ArrowUpRight,
  ArrowDownRight,
  ArrowDown,
  Store,
  Trees,
  Wrench,
  Layers,
  ShieldAlert,
  Calendar,
  Gauge,
  Home,
} from 'lucide-react';
import { PropertyModal } from '@/components/Forms/PropertyModal';
import { PropertyTransactionModal } from '@/components/Forms/PropertyTransactionModal';
import { LiabilityModal } from '@/components/Forms/LiabilityModal';
import { StatCard } from '@/components/ui/StatCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { confirmModal } from '@/components/ui/GlobalDialog';
import { cn } from '@/lib/utils';
import {
  formatMoney,
  calculatePropertyFinancials,
  calculateDocumentExpiryStatus,
} from '@/lib/finance/calculations';
import { deriveMissingPaidInstallmentTransactions } from '@/lib/finance/propertyCalendar';
import {
  Property,
  PropertyType,
  Transaction,
  Category,
  CreditCard,
  SavingsAccount,
  PropertyDocument,
  Liability,
} from '@/types';

interface PropertiesClientProps {
  initialProperties?: Property[];
  properties?: Property[];
  transactions: Transaction[];
  categories: Category[];
  creditCards?: CreditCard[];
  savingsAccounts?: SavingsAccount[];
  documents?: PropertyDocument[];
  liabilities?: Liability[];
}

export function PropertiesClient({
  initialProperties,
  properties: propProperties,
  transactions,
  categories,
  creditCards = [],
  savingsAccounts = [],
  documents = [],
  liabilities = [],
}: PropertiesClientProps) {
  const router = useRouter();
  const [properties] = useState<Property[]>(initialProperties || propProperties || []);
  const [isAddPropertyModalOpen, setIsAddPropertyModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [isLiabilityModalOpen, setIsLiabilityModalOpen] = useState(false);
  const [editingLiability, setEditingLiability] = useState<Liability | null>(null);

  // Quick Action Modal state (Property Transactions)
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [txModalPropertyId, setTxModalPropertyId] = useState<string | undefined>();
  const [txModalKind, setTxModalKind] = useState<'income' | 'expense'>('income');

  // Search and filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<PropertyType | 'all'>('all');

  // Open property-specific transaction modal
  const handleOpenTxModal = (propertyId: string, kind: 'income' | 'expense') => {
    setTxModalPropertyId(propertyId);
    setTxModalKind(kind);
    setIsTxModalOpen(true);
  };

  // Open general transaction modal
  const handleOpenGeneralTx = (kind: 'income' | 'expense') => {
    setTxModalPropertyId(properties[0]?.id);
    setTxModalKind(kind);
    setIsTxModalOpen(true);
  };

  const handleDeleteProperty = async (property: Property, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const confirmed = await confirmModal({
      title: 'Remove Property?',
      description: `Are you sure you want to remove "${property.name}"? Transactions linked to this property will remain in your general history.`,
      confirmText: 'Remove Property',
      variant: 'danger',
    });
    if (!confirmed) {
      return;
    }

    const res = await deletePropertyAction(property.id);
    if (res?.error) {
      toast.error(res.error);
    } else {
      toast.success('Property removed successfully.');
    }
  };

  // Include any pre-existing paid installments from linked liability amortization schedules
  const effectiveTransactions = useMemo(
    () => [
      ...transactions,
      ...deriveMissingPaidInstallmentTransactions(liabilities, transactions),
    ],
    [transactions, liabilities]
  );

  // Property financials lookup
  const propertyFinancialsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculatePropertyFinancials>>();
    properties.forEach((p) => {
      map.set(p.id, calculatePropertyFinancials(p, effectiveTransactions, liabilities));
    });
    return map;
  }, [properties, effectiveTransactions, liabilities]);

  // Global Portfolio Overview Calculations
  const portfolioSummary = useMemo(() => {
    let totalValuation = 0;
    let totalIncome = 0;
    let totalExpense = 0;
    let totalMonthlyAmortization = 0;
    let totalAnnualInsurance = 0;
    let activeCount = 0;

    const urgentObligations: Array<{
      property: Property;
      type: 'amortization' | 'insurance';
      amount: number;
      label: string;
      urgency: 'critical' | 'warning' | 'normal';
      daysRemaining: number;
    }> = [];

    properties.forEach((p) => {
      totalValuation += Number(p.estimated_value || 0);
      if (p.status === 'active') activeCount++;

      const fin = propertyFinancialsMap.get(p.id);
      if (fin) {
        totalIncome += fin.totalIncome;
        totalExpense += fin.totalExpense;
        totalMonthlyAmortization += fin.monthlyAmortization;
        totalAnnualInsurance += fin.annualInsurance;

        if (fin.amortizationDue && (fin.amortizationDue.urgency === 'critical' || fin.amortizationDue.urgency === 'warning')) {
          urgentObligations.push({
            property: p,
            type: 'amortization',
            amount: fin.monthlyAmortization,
            label: fin.amortizationDue.label,
            urgency: fin.amortizationDue.urgency,
            daysRemaining: fin.amortizationDue.daysRemaining,
          });
        }

        if (fin.insuranceRenewal.urgency !== 'normal') {
          urgentObligations.push({
            property: p,
            type: 'insurance',
            amount: p.annual_insurance_amount || 0,
            label: fin.insuranceRenewal.label,
            urgency: fin.insuranceRenewal.urgency,
            daysRemaining: fin.insuranceRenewal.daysRemaining ?? 30,
          });
        }
      }
    });

    urgentObligations.sort((a, b) => a.daysRemaining - b.daysRemaining);

    const monthlyCommitments = totalMonthlyAmortization + totalAnnualInsurance / 12;
    const netCashFlow = totalIncome - totalExpense;

    return {
      totalValuation,
      totalIncome,
      totalExpense,
      netCashFlow,
      totalMonthlyAmortization,
      totalAnnualInsurance,
      monthlyCommitments,
      activeCount,
      urgentObligations,
    };
  }, [properties, propertyFinancialsMap]);

  // Liabilities map per property
  const propertyLiabilitiesMap = useMemo(() => {
    const map = new Map<string, number>();
    (liabilities || []).forEach((l) => {
      if (l.property_id && l.status === 'active') {
        const cur = map.get(l.property_id) || 0;
        map.set(l.property_id, cur + Number(l.current_principal_balance || 0));
      }
    });
    return map;
  }, [liabilities]);

  const totalLiabilitiesBalance = useMemo(() => {
    return (liabilities || [])
      .filter((l) => l.status === 'active')
      .reduce((acc, l) => acc + Number(l.current_principal_balance || 0), 0);
  }, [liabilities]);

  const netPortfolioEquity = Math.max(0, portfolioSummary.totalValuation - totalLiabilitiesBalance);

  // Document insights
  const documentInsights = useMemo(() => {
    const docsByProp = new Map<string, PropertyDocument[]>();
    const attentionDocs: Array<{
      document: PropertyDocument;
      propertyName: string;
      status: ReturnType<typeof calculateDocumentExpiryStatus>;
    }> = [];

    for (const doc of documents) {
      if (!docsByProp.has(doc.property_id)) {
        docsByProp.set(doc.property_id, []);
      }
      docsByProp.get(doc.property_id)!.push(doc);

      if (doc.expiry_date) {
        const status = calculateDocumentExpiryStatus(doc.expiry_date, doc.notify_before_days);
        if (status.isExpiringSoon || status.isExpired) {
          const propName =
            doc.property?.name || properties.find((p) => p.id === doc.property_id)?.name || 'Asset';
          attentionDocs.push({
            document: doc,
            propertyName: propName,
            status,
          });
        }
      }
    }

    return {
      docsByProp,
      attentionDocs,
    };
  }, [documents, properties]);

  // Filter properties by search and type
  const filteredProperties = useMemo(() => {
    return properties.filter((p) => {
      const matchesSearch =
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.identifier && p.identifier.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (p.notes && p.notes.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchesType =
        selectedType === 'all'
          ? true
          : selectedType === 'vehicle'
          ? p.property_type === 'vehicle'
          : selectedType === 'real_estate'
          ? p.property_type === 'real_estate' || p.property_type === 'commercial' || p.property_type === 'land'
          : p.property_type === selectedType;

      return matchesSearch && matchesType;
    });
  }, [properties, searchQuery, selectedType]);

  const assetTypeTabs = useMemo(() => {
    const vehicleCount = properties.filter((p) => p.property_type === 'vehicle').length;
    const realEstateCount = properties.filter(
      (p) =>
        p.property_type === 'real_estate' ||
        p.property_type === 'commercial' ||
        p.property_type === 'land'
    ).length;

    return [
      {
        value: 'all' as const,
        label: 'All assets',
        count: properties.length,
        icon: Layers,
      },
      {
        value: 'vehicle' as const,
        label: 'Vehicles',
        count: vehicleCount,
        icon: Car,
      },
      {
        value: 'real_estate' as const,
        label: 'Real estate',
        count: realEstateCount,
        icon: Building2,
      },
    ];
  }, [properties]);

  const activeTabOption =
    assetTypeTabs.find((tab) => tab.value === selectedType) ?? assetTypeTabs[0];
  const ActiveTabIcon = activeTabOption.icon;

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

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      {/* Header */}
      <div className="flex flex-col @2xl/main:flex-row @2xl/main:items-start @2xl/main:justify-between gap-4">
        <div className="min-w-0">
          <nav
            aria-label="Breadcrumb"
            className="hidden @2xl/main:flex items-center gap-1.5 text-xs text-muted-foreground mb-1.5"
          >
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            >
              <Home className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dashboard</span>
            </Link>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-foreground font-medium">Portfolio dashboard</span>
          </nav>
          <h1 className="text-display text-foreground">
            Portfolio dashboard
          </h1>
          <p className="mt-1.5 max-w-prose text-xs sm:text-sm text-muted-foreground">
            Manage vehicles, real estate, income-generating units, daily boundaries, and loan/insurance renewals.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 @2xl/main:flex @2xl/main:flex-col @2xl/main:items-end @2xl/main:gap-2 shrink-0">
          <Button
            type="button"
            onClick={() => {
              setEditingProperty(null);
              setIsAddPropertyModalOpen(true);
            }}
            className="min-h-12 @2xl/main:min-h-10 @2xl/main:h-10 px-3 @2xl/main:px-4 text-xs sm:text-sm gap-1.5 rounded-xl"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="truncate">
              <span className="@2xl/main:hidden">Add property/vehicle</span>
              <span className="hidden @2xl/main:inline">Add property or vehicle</span>
            </span>
          </Button>

          <div className="contents @2xl/main:flex @2xl/main:flex-wrap @2xl/main:items-center @2xl/main:justify-end @2xl/main:gap-2">
            <Button
              type="button"
              variant="soft"
              onClick={() => handleOpenGeneralTx('income')}
              className="min-h-12 @2xl/main:min-h-9 @2xl/main:h-9 px-3 @2xl/main:px-3.5 text-xs sm:text-sm gap-1.5 rounded-xl"
            >
              <ArrowDownRight className="w-4 h-4 text-success shrink-0" />
              <span className="truncate">Log income</span>
            </Button>

            <Button
              type="button"
              variant="soft"
              onClick={() => handleOpenGeneralTx('expense')}
              className="min-h-12 @2xl/main:min-h-9 @2xl/main:h-9 px-3 @2xl/main:px-3.5 text-xs sm:text-sm gap-1.5 rounded-xl"
            >
              <ArrowUpRight className="w-4 h-4 text-danger shrink-0" />
              <span className="truncate">Log expense</span>
            </Button>

            <Button
              type="button"
              variant="soft"
              onClick={() => {
                setEditingLiability(null);
                setIsLiabilityModalOpen(true);
              }}
              className="min-h-12 @2xl/main:min-h-9 @2xl/main:h-9 px-3 @2xl/main:px-3.5 text-xs sm:text-sm gap-1.5 rounded-xl"
            >
              <ShieldAlert className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">
                <span className="@2xl/main:hidden">Add debt/mortgage</span>
                <span className="hidden @2xl/main:inline">Add mortgage or debt</span>
              </span>
            </Button>
          </div>
        </div>
      </div>

      {/* Primary Portfolio Cards (2 columns on both mobile and desktop) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard
          label="Total portfolio value"
          value={formatMoney(portfolioSummary.totalValuation)}
          subtext={`${properties.length} total assets (${portfolioSummary.activeCount} active)`}
          icon={Building2}
          variant="neutral"
          className="p-3.5 @xl/main:p-5 [&>div:first-child]:mb-2.5 [&>div:first-child]:@xl/main:mb-4 [&_.text-figure]:text-[length:min(var(--text-figure),10.5cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />

        <StatCard
          label="Net portfolio equity"
          value={formatMoney(netPortfolioEquity)}
          subtext={`${formatMoney(totalLiabilitiesBalance)} debt liabilities`}
          icon={ShieldCheck}
          variant={netPortfolioEquity > 0 ? 'positive' : 'warning'}
          className="p-3.5 @xl/main:p-5 [&>div:first-child]:mb-2.5 [&>div:first-child]:@xl/main:mb-4 [&_.text-figure]:text-[length:min(var(--text-figure),10.5cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
        />
      </div>

      {/* Flow & Activity (Unified list card on mobile, 3-col StatCards on desktop) */}
      <section aria-label="Flow and activity" className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Flow &amp; activity
        </h2>

        {/* Mobile View */}
        <Card className="@xl/main:hidden p-4 gap-3.5">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <span className="text-sm font-medium text-foreground pt-0.5">
              Total asset income
            </span>
            <div className="text-right min-w-0">
              <div className="num inline-flex items-center justify-end gap-1 text-sm font-bold text-foreground whitespace-nowrap">
                <span>{formatMoney(portfolioSummary.totalIncome)}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Boundary, fares, rentals logged
              </p>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 min-w-0">
            <span className="text-sm font-medium text-foreground pt-0.5">
              Operating expenses
            </span>
            <div className="text-right min-w-0">
              <div className="num inline-flex items-center justify-end gap-1 text-sm font-bold text-foreground whitespace-nowrap">
                <span>{formatMoney(portfolioSummary.totalExpense)}</span>
                <ArrowDownRight className="w-3.5 h-3.5 text-danger shrink-0" aria-hidden="true" />
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Amortizations, PMS, repairs, insurance
              </p>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 min-w-0">
            <span className="text-sm font-medium text-foreground pt-0.5">
              Net cash flow
            </span>
            <div className="text-right min-w-0">
              <div
                className={cn(
                  'num text-sm font-bold whitespace-nowrap',
                  portfolioSummary.netCashFlow >= 0 ? 'text-success' : 'text-warning-soft-foreground'
                )}
              >
                {formatMoney(portfolioSummary.netCashFlow)}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {portfolioSummary.netCashFlow >= 0
                  ? 'Positive operating return'
                  : 'Negative cash flow (investing phase)'}
              </p>
            </div>
          </div>
        </Card>

        {/* Desktop View */}
        <div className="hidden @xl/main:grid @xl/main:grid-cols-3 gap-4">
          <StatCard
            label="Total asset income"
            value={formatMoney(portfolioSummary.totalIncome)}
            subtext="Boundary, fares, rentals logged"
            icon={TrendingUp}
            variant="positive"
            className="[&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
          />

          <StatCard
            label="Operating expenses"
            value={formatMoney(portfolioSummary.totalExpense)}
            subtext="Amortizations, PMS, repairs, insurance"
            icon={TrendingDown}
            variant="negative"
            className="[&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
          />

          <StatCard
            label="Net cash flow"
            value={formatMoney(portfolioSummary.netCashFlow)}
            subtext={
              portfolioSummary.netCashFlow >= 0
                ? 'Positive operating return'
                : 'Negative cash flow (investing phase)'
            }
            icon={Sparkles}
            variant={portfolioSummary.netCashFlow >= 0 ? 'positive' : 'warning'}
            className="[&_.text-figure]:text-[length:min(var(--text-figure),11cqi)] [&_.text-figure]:whitespace-nowrap [&_.text-figure]:break-normal"
          />
        </div>
      </section>

      {/* Monthly Commitments Quick Bar */}
      <Card className="p-4 sm:p-6 min-w-0 grid grid-cols-1 @[20rem]:grid-cols-12 @xl/main:flex @xl/main:flex-row @xl/main:items-center @xl/main:justify-between gap-4 @xl/main:gap-6">
        <div className="@container @[20rem]:col-span-7 @xl/main:flex-1 flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2 text-label text-muted-foreground">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
            Monthly commitments
          </div>
          <div className="num text-[length:min(var(--text-figure),11cqi)] font-bold leading-tight tracking-tight text-foreground whitespace-nowrap">
            {formatMoney(portfolioSummary.monthlyCommitments)}
            <span className="text-xs sm:text-sm font-normal tracking-normal text-muted-foreground ml-1">
              / month
            </span>
          </div>
          <p className="num text-xs sm:text-sm text-muted-foreground max-w-prose">
            Includes {formatMoney(portfolioSummary.totalMonthlyAmortization)} in monthly loan amortizations +{' '}
            {formatMoney(portfolioSummary.totalAnnualInsurance / 12)} /mo annual insurance reserve.
          </p>
        </div>

        <div className="@[20rem]:col-span-5 @xl/main:flex-1 rounded-xl bg-muted/50 p-3 flex flex-col justify-center gap-3 @xl/main:bg-transparent @xl/main:p-0 @xl/main:grid @xl/main:grid-cols-2 @xl/main:gap-3 min-w-0">
          <div className="@container @xl/main:p-4 @xl/main:rounded-xl @xl/main:bg-muted/50 min-w-0 flex flex-col gap-0.5 @xl/main:gap-1">
            <span className="text-xs sm:text-label text-muted-foreground block">
              <span className="@xl/main:hidden">Monthly loan</span>
              <span className="hidden @xl/main:inline">Monthly loan payments</span>
            </span>
            <span className="num text-[length:min(1.125rem,12cqi)] font-bold text-foreground block whitespace-nowrap">
              {formatMoney(portfolioSummary.totalMonthlyAmortization)}
            </span>
          </div>

          <div className="@container @xl/main:p-4 @xl/main:rounded-xl @xl/main:bg-muted/50 min-w-0 flex flex-col gap-0.5 @xl/main:gap-1">
            <span className="text-xs sm:text-label text-muted-foreground block">
              Annual insurance
            </span>
            <span className="num text-[length:min(1.125rem,12cqi)] font-bold text-foreground block whitespace-nowrap">
              {formatMoney(portfolioSummary.totalAnnualInsurance)}
            </span>
          </div>
        </div>
      </Card>

      {/* Alerts Grid: Stacked on Mobile, Side-by-Side on Desktop */}
      {(portfolioSummary.urgentObligations.length > 0 ||
        documentInsights.attentionDocs.length > 0) && (
        <div className="grid grid-cols-1 @2xl/main:grid-cols-2 gap-4">
          {/* Urgent Asset Obligations Alert Banner */}
          {portfolioSummary.urgentObligations.length > 0 && (
            <Card
              className={cn(
                'p-4 sm:p-5 bg-warning-soft shadow-none gap-3 min-w-0',
                documentInsights.attentionDocs.length === 0 && '@2xl/main:col-span-2'
              )}
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-warning-soft-foreground shrink-0" />
                <h3 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                  Upcoming fixed obligations ({portfolioSummary.urgentObligations.length} due)
                </h3>
              </div>

              <div className="flex flex-col gap-2.5 min-w-0">
                {portfolioSummary.urgentObligations.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-card rounded-xl p-3.5 shadow-card flex items-center justify-between gap-3 min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-semibold text-foreground block truncate">
                        {item.property.name}
                      </span>
                      <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning-soft-foreground max-w-full">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {item.type === 'amortization' ? 'Amortization' : 'Insurance'}:{' '}
                          {item.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="num text-sm font-bold text-foreground whitespace-nowrap">
                        {formatMoney(item.amount)}
                      </span>
                      <Button
                        type="button"
                        variant="soft"
                        size="xs"
                        onClick={() => handleOpenTxModal(item.property.id, 'expense')}
                        className="rounded-full bg-primary/15 text-primary hover:bg-primary/25 font-semibold px-3 min-h-8"
                      >
                        Pay / Log
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Document Renewal & Compliance Alerts Banner */}
          {documentInsights.attentionDocs.length > 0 && (
            <Card
              className={cn(
                'p-4 sm:p-5 bg-danger-soft shadow-none gap-3 min-w-0',
                portfolioSummary.urgentObligations.length === 0 && '@2xl/main:col-span-2'
              )}
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-5 h-5 text-danger-soft-foreground shrink-0 mt-0.5" />
                <h3 className="text-sm font-semibold text-danger-soft-foreground">
                  Document expirations &amp; renewals ({documentInsights.attentionDocs.length} requiring attention)
                </h3>
              </div>

              <div className="flex flex-col gap-2.5 min-w-0">
                {documentInsights.attentionDocs.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-card rounded-xl p-3.5 shadow-card flex items-center justify-between gap-3 min-w-0"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-semibold text-foreground block truncate">
                        {item.propertyName}
                      </span>
                      <p className="text-xs text-muted-foreground font-medium truncate mt-0.5">
                        {item.document.title}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs font-semibold mt-1.5 flex-wrap">
                        <Badge
                          variant={
                            item.status.isExpired
                              ? 'destructive'
                              : item.status.isExpiringSoon
                              ? 'warning'
                              : 'soft'
                          }
                        >
                          {item.status.label}
                        </Badge>
                        {item.document.document_number && (
                          <span className="text-xs text-muted-foreground font-mono">
                            #{item.document.document_number}
                          </span>
                        )}
                      </div>
                    </div>

                    <Button
                      variant="soft"
                      size="xs"
                      nativeButton={false}
                      render={<Link href={`/dashboard/properties/${item.document.property_id}`} />}
                      className="rounded-full bg-primary/15 text-primary hover:bg-primary/25 font-semibold px-3.5 min-h-9 shrink-0"
                    >
                      Manage
                    </Button>
                  </div>
                ))}
              </div>

              <p className="text-xs font-medium text-danger-soft-foreground/80">
                LTO OR/CR, insurance policies, LTFRB franchises
              </p>
            </Card>
          )}
        </div>
      )}

      {/* Filter and Search Bar */}
      <Card
        size="sm"
        className="flex flex-col @xl/main:flex-row @xl/main:items-center @xl/main:justify-between gap-2.5 @xl/main:gap-3 p-3 min-w-0"
      >
        {/* Mobile Type Dropdown (< @xl/main) */}
        <div className="@xl/main:hidden w-full">
          <Select
            value={selectedType}
            onValueChange={(value) =>
              setSelectedType((value || 'all') as PropertyType | 'all')
            }
          >
            <SelectTrigger
              aria-label="Filter asset type"
              className="w-full min-h-12 h-12 rounded-xl bg-muted px-3.5 text-base font-semibold"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <ActiveTabIcon className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <SelectValue className="truncate">
                  {() => `${activeTabOption.label} (${activeTabOption.count})`}
                </SelectValue>
              </div>
            </SelectTrigger>
            <SelectContent>
              {assetTypeTabs.map((tab) => {
                const TabIcon = tab.icon;
                return (
                  <SelectItem key={tab.value} value={tab.value}>
                    <span className="inline-flex items-center gap-2">
                      <TabIcon className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                      <span>
                        {tab.label} ({tab.count})
                      </span>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        {/* Desktop Type Tabs (@xl/main+) */}
        <div className="hidden @xl/main:flex items-center gap-1 p-1 bg-muted rounded-xl min-w-0">
          {assetTypeTabs.map((tab) => {
            const TabIcon = tab.icon;
            const isSelected = selectedType === tab.value;
            return (
              <Button
                key={tab.value}
                type="button"
                variant={isSelected ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setSelectedType(tab.value)}
                className={cn(
                  'shrink-0 rounded-lg text-sm font-semibold whitespace-nowrap gap-1.5',
                  isSelected ? 'shadow-card' : 'text-muted-foreground'
                )}
              >
                <TabIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {tab.label} ({tab.count})
              </Button>
            );
          })}
        </div>

        {/* Search */}
        <div className="relative w-full @xl/main:w-72 min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            placeholder="Search assets, plate or title no."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-12 @xl/main:h-10 text-base @xl/main:text-sm rounded-xl"
          />
        </div>
      </Card>

      {/* Property Cards Grid */}
      {filteredProperties.length === 0 ? (
        <Card className="items-center px-6 py-12 text-center gap-4">
          <div className="size-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <Building2 className="w-7 h-7" />
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <h3 className="text-title text-foreground">
              {searchQuery ? 'No matching properties' : 'No properties or assets yet'}
            </h3>
            <p className="text-sm text-muted-foreground max-w-prose">
              {searchQuery
                ? 'Try adjusting your search keyword or filters.'
                : 'Add your cars, Grab/taxi vehicles, or rental condos to track daily boundaries, amortizations, and annual insurance.'}
            </p>
          </div>
          {!searchQuery && (
            <Button
              onClick={() => {
                setEditingProperty(null);
                setIsAddPropertyModalOpen(true);
              }}
              className="gap-2"
            >
              <Plus className="w-4 h-4" />
              Add your first property or vehicle
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid-fluid-fill gap-4 sm:gap-6 [--grid-min:20.5rem]">
          {filteredProperties.map((property) => {
            const financials =
              propertyFinancialsMap.get(property.id) ??
              calculatePropertyFinancials(property, effectiveTransactions, liabilities);
            const propDebt = propertyLiabilitiesMap.get(property.id) || 0;
            const propEquity = Math.max(0, Number(property.estimated_value || 0) - propDebt);
            const Icon = getAssetIcon(property.property_type);
            const propDocs = documentInsights.docsByProp.get(property.id) || [];
            const expiringCount = propDocs.filter((d) => {
              if (!d.expiry_date) return false;
              const st = calculateDocumentExpiryStatus(d.expiry_date, d.notify_before_days);
              return st.isExpiringSoon || st.isExpired;
            }).length;

            const netCashFlow = financials?.netCashFlow ?? 0;
            const monthlyAmort = Number(
              financials?.monthlyAmortization ?? property.monthly_amortization ?? 0
            );
            const annualInsurance = Number(property.annual_insurance_amount || 0);
            const expectedDaily = Number(property.expected_income_daily || 0);
            const expectedMonthly = Number(property.expected_income_monthly || 0);

            return (
              <Card
                key={property.id}
                className="@container p-4 sm:p-5 min-w-0 justify-between gap-4"
              >
                <div className="flex flex-col gap-4 min-w-0">
                  {/* Header: Asset Icon, Title, Badges, Edit/Delete */}
                  <div className="flex items-start justify-between gap-2.5 min-w-0">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="size-11 sm:size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base sm:text-lg font-semibold leading-snug text-foreground whitespace-normal break-words">
                          {property.name}
                        </h3>
                        <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                          <Badge variant="soft" className="text-xs font-medium capitalize shrink-0">
                            {property.property_type.replace('_', ' ')}
                          </Badge>
                          {property.identifier && (
                            <Badge variant="outline" className="text-xs font-medium uppercase shrink-0">
                              {property.identifier}
                            </Badge>
                          )}
                          {property.status && (
                            <Badge
                              variant={
                                property.status === 'active'
                                  ? 'success'
                                  : property.status === 'maintenance'
                                  ? 'warning'
                                  : 'danger'
                              }
                              className="text-xs font-medium capitalize shrink-0"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'size-1.5 rounded-full shrink-0',
                                  property.status === 'active'
                                    ? 'bg-success'
                                    : property.status === 'maintenance'
                                    ? 'bg-warning'
                                    : 'bg-danger'
                                )}
                              />
                              {property.status}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => {
                          setEditingProperty(property);
                          setIsAddPropertyModalOpen(true);
                        }}
                        className="text-muted-foreground hover:text-foreground"
                        title="Edit Property"
                        aria-label={`Edit ${property.name}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={(e) => handleDeleteProperty(property, e)}
                        className="text-muted-foreground hover:text-destructive"
                        title="Delete Property"
                        aria-label={`Delete ${property.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Estimated Valuation Hero Well (Solid Tonal, No Gradient) */}
                  <div className="rounded-2xl bg-muted/65 p-4 min-w-0">
                    <span className="text-label text-muted-foreground block">
                      Estimated valuation
                    </span>
                    <div
                      className="num mt-1 font-bold leading-tight tracking-tight text-foreground whitespace-nowrap"
                      style={{ fontSize: 'min(var(--text-figure), 10.5cqi)' }}
                      title={formatMoney(property.estimated_value)}
                    >
                      {formatMoney(property.estimated_value)}
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <span className="num text-xs font-medium text-muted-foreground">
                        Net Equity:{' '}
                        <span className="font-semibold text-foreground">
                          {formatMoney(propEquity)}
                        </span>
                      </span>
                      {propDebt > 0 && (
                        <span className="num inline-flex items-center rounded-full bg-card px-2.5 py-0.5 text-xs font-medium text-muted-foreground shadow-xs">
                          Loan: {formatMoney(propDebt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Transaction Summary */}
                  {financials && (
                    <div className="min-w-0">
                      <span className="text-label text-muted-foreground block mb-2">
                        Transaction summary
                      </span>
                      <div className="grid grid-cols-1 @[21rem]:grid-cols-3 gap-2.5 min-w-0">
                        <div className="@[21rem]:col-span-2 rounded-xl bg-muted/50 p-3 grid grid-cols-2 gap-3 min-w-0">
                          <div className="min-w-0">
                            <span className="text-xs text-muted-foreground block">
                              Income
                            </span>
                            <span className="num mt-0.5 inline-flex items-center gap-1 text-[clamp(0.75rem,3.6cqi,0.875rem)] font-bold text-success whitespace-nowrap">
                              +{formatMoney(financials.totalIncome)}
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs text-muted-foreground block">
                              Expense
                            </span>
                            <span className="num mt-0.5 inline-flex items-center gap-1 text-[clamp(0.75rem,3.6cqi,0.875rem)] font-bold text-foreground whitespace-nowrap">
                              -{formatMoney(financials.totalExpense)}
                              <ArrowDown className="w-3.5 h-3.5 text-danger shrink-0" aria-hidden="true" />
                            </span>
                          </div>
                        </div>

                        <div
                          className={cn(
                            'rounded-xl p-3 flex items-center justify-between @[21rem]:flex-col @[21rem]:items-start @[21rem]:justify-center min-w-0',
                            netCashFlow >= 0 ? 'bg-success-soft' : 'bg-danger-soft'
                          )}
                        >
                          <span className="text-xs text-muted-foreground block">
                            Net cash
                          </span>
                          <span
                            className={cn(
                              'num @[21rem]:mt-0.5 text-[clamp(0.75rem,3.8cqi,0.875rem)] font-bold whitespace-nowrap',
                              netCashFlow >= 0
                                ? 'text-success-soft-foreground'
                                : 'text-danger-soft-foreground'
                            )}
                          >
                            {netCashFlow > 0 ? `+${formatMoney(netCashFlow)}` : formatMoney(netCashFlow)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Schedule & Details */}
                  <div className="min-w-0">
                    <span className="text-label text-muted-foreground block mb-2">
                      Schedule &amp; details
                    </span>
                    <div className="flex flex-col gap-2 text-xs sm:text-[13px] min-w-0">
                      {monthlyAmort > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <Calendar className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                            <span className="text-muted-foreground">Monthly amortization:</span>
                            <span className="num font-semibold text-foreground whitespace-nowrap">
                              {formatMoney(monthlyAmort)}
                            </span>
                            {financials?.computedFromLoans && (
                              <Badge
                                variant="soft"
                                className="text-2xs px-1.5 py-0 font-semibold bg-primary/10 text-primary shrink-0"
                              >
                                Auto ({financials.linkedLoanCount})
                              </Badge>
                            )}
                          </div>
                          {financials?.amortizationDue && (
                            <Badge
                              variant={
                                financials.amortizationDue.urgency === 'critical'
                                  ? 'destructive'
                                  : financials.amortizationDue.urgency === 'warning'
                                  ? 'warning'
                                  : 'soft'
                              }
                              className="shrink-0"
                            >
                              {financials.amortizationDue.label}
                            </Badge>
                          )}
                        </div>
                      )}

                      {annualInsurance > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <ShieldCheck className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                            <span className="text-muted-foreground">Yearly insurance:</span>
                            <span className="num font-semibold text-foreground whitespace-nowrap">
                              {formatMoney(annualInsurance)}
                            </span>
                          </div>
                          {financials?.insuranceRenewal.daysRemaining !== null && (
                            <Badge
                              variant={
                                financials.insuranceRenewal.urgency === 'critical'
                                  ? 'destructive'
                                  : financials.insuranceRenewal.urgency === 'warning'
                                  ? 'warning'
                                  : 'soft'
                              }
                              className={cn(
                                'shrink-0',
                                financials.insuranceRenewal.urgency === 'normal' &&
                                  'bg-primary/15 text-primary'
                              )}
                            >
                              {financials.insuranceRenewal.label}
                            </Badge>
                          )}
                        </div>
                      )}

                      {expectedDaily > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <Gauge className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                            <span className="text-muted-foreground">Expected daily boundary:</span>
                          </div>
                          <Badge variant="success" className="num font-semibold shrink-0">
                            {formatMoney(expectedDaily)} / day
                          </Badge>
                        </div>
                      )}

                      {expectedMonthly > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-0.5 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <Gauge className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                            <span className="text-muted-foreground">Expected monthly rent:</span>
                          </div>
                          <Badge variant="success" className="num font-semibold shrink-0">
                            {formatMoney(expectedMonthly)} / mo
                          </Badge>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-0.5 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                          <span className="text-muted-foreground">Documents:</span>
                          <span className="num font-semibold text-foreground">
                            {propDocs.length} {propDocs.length === 1 ? 'doc' : 'docs'}
                          </span>
                        </div>
                        {expiringCount > 0 ? (
                          <Badge variant="warning" className="gap-1 shrink-0">
                            <AlertCircle className="w-3 h-3" />
                            {expiringCount} alert
                          </Badge>
                        ) : propDocs.length > 0 ? (
                          <Badge variant="success" className="shrink-0">
                            Compliant
                          </Badge>
                        ) : (
                          <Badge variant="soft" className="text-muted-foreground shrink-0">
                            None
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mobile-First Footer Actions */}
                <div className="pt-1 grid grid-cols-2 @[23rem]:flex @[23rem]:items-center gap-2 min-w-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleOpenTxModal(property.id, 'income')}
                    className="min-h-12 @[23rem]:min-h-10 @[23rem]:flex-1 rounded-xl bg-success-soft text-success-soft-foreground hover:bg-success-soft/80 font-semibold text-xs sm:text-sm"
                  >
                    + Income
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleOpenTxModal(property.id, 'expense')}
                    className="min-h-12 @[23rem]:min-h-10 @[23rem]:flex-1 rounded-xl bg-danger-soft text-danger-soft-foreground hover:bg-danger-soft/80 font-semibold text-xs sm:text-sm"
                  >
                    + Expense
                  </Button>
                  <Button
                    variant="default"
                    size="sm"
                    nativeButton={false}
                    render={<Link href={`/dashboard/properties/${property.id}`} />}
                    className="col-span-2 @[23rem]:col-span-1 min-h-12 @[23rem]:min-h-10 @[23rem]:flex-[1.35] rounded-xl font-semibold text-xs sm:text-sm group"
                  >
                    Details &amp; Ledger
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Property Create/Edit Modal */}
      <PropertyModal
        isOpen={isAddPropertyModalOpen}
        onClose={() => {
          setIsAddPropertyModalOpen(false);
          setEditingProperty(null);
        }}
        property={editingProperty}
        liabilities={liabilities}
      />

      {/* Property Transaction Modal (Income & Expense) */}
      <PropertyTransactionModal
        isOpen={isTxModalOpen}
        onClose={() => setIsTxModalOpen(false)}
        properties={properties}
        defaultPropertyId={txModalPropertyId}
        defaultKind={txModalKind}
        categories={categories}
        creditCards={creditCards}
      />

      {/* Liability Modal */}
      <LiabilityModal
        isOpen={isLiabilityModalOpen}
        onClose={() => {
          setIsLiabilityModalOpen(false);
          setEditingLiability(null);
          router.refresh();
        }}
        liability={editingLiability}
        properties={properties}
        creditCards={creditCards}
        savingsAccounts={savingsAccounts}
      />
    </div>
  );
}
