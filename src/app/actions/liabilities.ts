'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { WEBSITE_ID } from '@/lib/constants';
import { requireWebsiteUser } from '@/lib/auth/guards';
import {
  liabilitySchema,
  updateLiabilitySchema,
  liabilityPaymentSchema,
} from '@/lib/validations/schemas';
import { Liability, LiabilityInput, LiabilityPaymentInput } from '@/types';
import { logAuditEntry } from '@/lib/audit/logger';
import {
  applyInstallmentToggleToLiability,
  recomputeLiabilityValues,
  syncPropertyLoanAmortization,
} from '@/lib/finance/calculations';
import {
  buildLiabilityInstallmentNoteTag,
  buildPaidInstallmentTxPayloads,
  diffSyncedLiabilityInstallmentTransactions,
} from '@/lib/finance/propertyCalendar';

/**
 * Ensures all paid installments in an asset-linked liability's amortization schedule
 * have matching bili_transactions rows (and removes rows for unpaid/unlinked installments).
 * Applies uniformly to all liability types (mortgage, auto_loan, personal_loan, etc.).
 */
async function syncLiabilityPaidInstallmentsToTransactions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  liability: Pick<
    Liability,
    | 'id'
    | 'name'
    | 'property_id'
    | 'original_principal'
    | 'current_principal_balance'
    | 'annual_interest_rate'
    | 'interest_rate_type'
    | 'interest_rate'
    | 'term_months'
    | 'monthly_payment'
    | 'is_amortization_overridden'
    | 'due_day'
    | 'start_date'
    | 'first_payment_date'
    | 'paid_installment_numbers'
    | 'savings_id'
  >,
  options?: {
    onlyInstallmentNumber?: number;
    toggledIsPaid?: boolean;
    previousPropertyId?: string | null;
    previousName?: string | null;
  }
): Promise<string[]> {
  const createdIds: string[] = [];

  // If property link changed or name changed, clean up stale synced entries on the old property
  if (
    options?.previousPropertyId &&
    options.previousPropertyId !== liability.property_id
  ) {
    const oldPrefix = `${options.previousName || liability.name} — Installment #`;
    const { data: oldPropTxs } = await supabase
      .from('bili_transactions')
      .select('id, note')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .eq('property_id', options.previousPropertyId)
      .is('deleted_at', null);

    const oldIds = (oldPropTxs || [])
      .filter((t: { id: string; note?: string | null }) =>
        (t.note || '').startsWith(oldPrefix)
      )
      .map((t: { id: string }) => t.id);

    if (oldIds.length > 0) {
      await supabase
        .from('bili_transactions')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', oldIds)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', userId);
    }
  }

  if (!liability.property_id || Number(liability.term_months || 0) <= 0) {
    return createdIds;
  }

  const { data: existingPropTxs } = await supabase
    .from('bili_transactions')
    .select('id, amount, occurred_on, kind, payment_method, note')
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', userId)
    .eq('property_id', liability.property_id)
    .is('deleted_at', null);

  const existingList = existingPropTxs || [];

  // Single installment toggle path
  if (options?.onlyInstallmentNumber !== undefined) {
    const installmentTag = buildLiabilityInstallmentNoteTag(
      liability.name,
      options.onlyInstallmentNumber
    );
    const matchingTxIds = existingList
      .filter((t: { id: string; note?: string | null }) =>
        (t.note || '').startsWith(installmentTag)
      )
      .map((t: { id: string }) => t.id);

    if (options.toggledIsPaid && matchingTxIds.length === 0) {
      const payloads = buildPaidInstallmentTxPayloads(liability, [
        options.onlyInstallmentNumber,
      ]);
      if (payloads.length > 0) {
        const rows = payloads.map((p) => ({
          website_id: WEBSITE_ID,
          user_id: userId,
          property_id: p.property_id,
          amount: p.amount,
          kind: p.kind,
          payment_method: p.payment_method,
          credit_card_id: p.credit_card_id,
          savings_id: p.savings_id,
          occurred_on: p.occurred_on,
          note: p.note,
        }));
        const { data: inserted, error: insertErr } = await supabase
          .from('bili_transactions')
          .insert(rows)
          .select('id');
        if (insertErr) {
          console.error('Error syncing paid installment to asset ledger:', insertErr);
        } else if (inserted) {
          for (const row of inserted) {
            if (row?.id) createdIds.push(row.id);
          }
        }
      }
    } else if (options.toggledIsPaid === false && matchingTxIds.length > 0) {
      await supabase
        .from('bili_transactions')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', matchingTxIds)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', userId);
    }
    return createdIds;
  }

  // Full schedule sync (create / update): reconcile inserts, updates (amount/date/name), and deletions
  const payloads = buildPaidInstallmentTxPayloads(liability);
  const diff = diffSyncedLiabilityInstallmentTransactions({
    liabilityName: liability.name,
    previousLiabilityName: options?.previousName ?? null,
    expectedPayloads: payloads,
    existingTransactions: existingList,
  });

  if (diff.toSoftDeleteIds.length > 0) {
    await supabase
      .from('bili_transactions')
      .update({ deleted_at: new Date().toISOString() })
      .in('id', diff.toSoftDeleteIds)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId);
  }

  for (const upd of diff.toUpdate) {
    const { error: updErr } = await supabase
      .from('bili_transactions')
      .update({
        amount: upd.payload.amount,
        kind: upd.payload.kind,
        payment_method: upd.payload.payment_method,
        occurred_on: upd.payload.occurred_on,
        note: upd.payload.note,
      })
      .eq('id', upd.id)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId);
    if (updErr) {
      console.error('Error updating synced installment transaction:', updErr);
    }
  }

  if (diff.toInsert.length > 0) {
    const rows = diff.toInsert.map((p) => ({
      website_id: WEBSITE_ID,
      user_id: userId,
      property_id: p.property_id,
      amount: p.amount,
      kind: p.kind,
      payment_method: p.payment_method,
      credit_card_id: p.credit_card_id,
      savings_id: p.savings_id,
      occurred_on: p.occurred_on,
      note: p.note,
    }));
    const { data: inserted, error: insertErr } = await supabase
      .from('bili_transactions')
      .insert(rows)
      .select('id');
    if (insertErr) {
      console.error('Error syncing liability paid installments:', insertErr);
    } else if (inserted) {
      for (const row of inserted) {
        if (row?.id) createdIds.push(row.id);
      }
    }
  }

  return createdIds;
}

export async function createLiabilityAction(data: LiabilityInput) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'You must be logged in to add liabilities.' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = liabilitySchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid liability details' };
  }

  const {
    name,
    lenderName,
    liabilityType,
    originalPrincipal,
    currentPrincipalBalance,
    interestRateType,
    interestRate,
    annualInterestRate,
    termMonths,
    monthlyPayment,
    isAmortizationOverridden,
    dueDay,
    startDate,
    firstPaymentDate,
    propertyId,
    linkedAccountType,
    creditCardId,
    savingsId,
    status,
    notes,
    paidInstallmentNumbers,
  } = parsed.data;

  const validLinkedType = linkedAccountType && (linkedAccountType === 'credit_card' || linkedAccountType === 'savings')
    ? linkedAccountType
    : null;
  const validCreditCardId = validLinkedType === 'credit_card' && creditCardId ? creditCardId : null;
  const validSavingsId = validLinkedType === 'savings' && savingsId ? savingsId : null;

  const recomputed = recomputeLiabilityValues({
    originalPrincipal,
    currentPrincipalBalance,
    interestRateType,
    interestRate,
    annualInterestRate,
    termMonths,
    monthlyPayment,
    isAmortizationOverridden: Boolean(isAmortizationOverridden),
    dueDay,
    startDate,
    firstPaymentDate,
    paidInstallmentNumbers,
    status,
  });

  const { data: newLiability, error } = await supabase
    .from('bili_liabilities')
    .insert({
      website_id: WEBSITE_ID,
      user_id: user.id,
      name,
      lender_name: lenderName,
      liability_type: liabilityType,
      original_principal: recomputed.resolvedOriginalPrincipal,
      current_principal_balance: recomputed.resolvedCurrentBalance,
      annual_interest_rate: recomputed.effectiveAnnualRate,
      interest_rate_type: recomputed.rateType,
      interest_rate: recomputed.rateValue,
      term_months: termMonths || null,
      monthly_payment: recomputed.resolvedMonthlyPayment,
      is_amortization_overridden: Boolean(isAmortizationOverridden),
      due_day: dueDay || null,
      start_date: startDate || null,
      first_payment_date: firstPaymentDate || null,
      property_id: propertyId || null,
      linked_account_type: validLinkedType,
      credit_card_id: validCreditCardId,
      savings_id: validSavingsId,
      status: recomputed.resolvedStatus,
      paid_installment_numbers: recomputed.resolvedPaidNumbers,
      notes: notes || null,
    })
    .select('*')
    .single();

  if (error || !newLiability) {
    console.error('Error creating liability:', error);
    return { error: 'Failed to create liability record. Please try again.' };
  }

  if (propertyId && recomputed.resolvedPaidNumbers.length > 0) {
    await syncLiabilityPaidInstallmentsToTransactions(
      supabase,
      user.id,
      newLiability as Liability
    );
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/properties');
  revalidatePath('/dashboard/transactions');
  if (propertyId) {
    await syncPropertyLoanAmortization(supabase, propertyId);
    revalidatePath(`/dashboard/properties/${propertyId}`);
  }
  if (validCreditCardId) {
    revalidatePath('/dashboard/cards');
    revalidatePath(`/dashboard/cards/${validCreditCardId}`);
  }
  if (validSavingsId) {
    revalidatePath('/dashboard/savings');
  }
  return { success: true, id: newLiability.id };
}

export async function updateLiabilityAction(data: any) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = updateLiabilitySchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid liability details' };
  }

  const {
    liabilityId,
    name,
    lenderName,
    liabilityType,
    originalPrincipal,
    currentPrincipalBalance,
    interestRateType,
    interestRate,
    annualInterestRate,
    termMonths,
    monthlyPayment,
    isAmortizationOverridden,
    dueDay,
    startDate,
    firstPaymentDate,
    propertyId,
    linkedAccountType,
    creditCardId,
    savingsId,
    status,
    notes,
    paidInstallmentNumbers,
  } = parsed.data;

  const validLinkedType = linkedAccountType && (linkedAccountType === 'credit_card' || linkedAccountType === 'savings')
    ? linkedAccountType
    : null;
  const validCreditCardId = validLinkedType === 'credit_card' && creditCardId ? creditCardId : null;
  const validSavingsId = validLinkedType === 'savings' && savingsId ? savingsId : null;

  // Fetch previous liability to know prior terms, paid installments, and linked accounts
  const { data: previousLiability } = await supabase
    .from('bili_liabilities')
    .select('*')
    .eq('id', liabilityId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .maybeSingle();

  const recomputed = recomputeLiabilityValues({
    originalPrincipal,
    currentPrincipalBalance,
    interestRateType,
    interestRate,
    annualInterestRate,
    termMonths,
    monthlyPayment,
    isAmortizationOverridden: Boolean(isAmortizationOverridden),
    dueDay,
    startDate,
    firstPaymentDate,
    paidInstallmentNumbers,
    status,
    previous: previousLiability
      ? {
          originalPrincipal: previousLiability.original_principal,
          currentPrincipalBalance: previousLiability.current_principal_balance,
          interestRateType: previousLiability.interest_rate_type,
          interestRate: previousLiability.interest_rate,
          annualInterestRate: previousLiability.annual_interest_rate,
          termMonths: previousLiability.term_months,
          monthlyPayment: previousLiability.monthly_payment,
          isAmortizationOverridden: previousLiability.is_amortization_overridden,
          dueDay: previousLiability.due_day,
          startDate: previousLiability.start_date,
          firstPaymentDate: previousLiability.first_payment_date,
          paidInstallmentNumbers: previousLiability.paid_installment_numbers,
          status: previousLiability.status,
        }
      : null,
  });

  const { data: updatedLiability, error } = await supabase
    .from('bili_liabilities')
    .update({
      name,
      lender_name: lenderName,
      liability_type: liabilityType,
      original_principal: recomputed.resolvedOriginalPrincipal,
      current_principal_balance: recomputed.resolvedCurrentBalance,
      annual_interest_rate: recomputed.effectiveAnnualRate,
      interest_rate_type: recomputed.rateType,
      interest_rate: recomputed.rateValue,
      term_months: termMonths || null,
      monthly_payment: recomputed.resolvedMonthlyPayment,
      is_amortization_overridden: Boolean(isAmortizationOverridden),
      due_day: dueDay || null,
      start_date: startDate || null,
      first_payment_date: firstPaymentDate || null,
      property_id: propertyId || null,
      linked_account_type: validLinkedType,
      credit_card_id: validCreditCardId,
      savings_id: validSavingsId,
      status: recomputed.resolvedStatus,
      paid_installment_numbers: recomputed.resolvedPaidNumbers,
      notes: notes || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', liabilityId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .select('*')
    .single();

  if (error) {
    console.error('Error updating liability:', error);
    return { error: 'Failed to update liability details.' };
  }

  if (updatedLiability) {
    await syncLiabilityPaidInstallmentsToTransactions(
      supabase,
      user.id,
      updatedLiability as Liability,
      {
        previousPropertyId: previousLiability?.property_id ?? null,
        previousName: previousLiability?.name ?? null,
      }
    );
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/properties');
  revalidatePath('/dashboard/transactions');
  if (propertyId) {
    await syncPropertyLoanAmortization(supabase, propertyId);
    revalidatePath(`/dashboard/properties/${propertyId}`);
  }
  if (previousLiability?.property_id && previousLiability.property_id !== propertyId) {
    await syncPropertyLoanAmortization(supabase, previousLiability.property_id);
    revalidatePath(`/dashboard/properties/${previousLiability.property_id}`);
  }
  if (previousLiability?.credit_card_id) {
    revalidatePath('/dashboard/cards');
    revalidatePath(`/dashboard/cards/${previousLiability.credit_card_id}`);
  }
  if (validCreditCardId) {
    revalidatePath('/dashboard/cards');
    revalidatePath(`/dashboard/cards/${validCreditCardId}`);
  }
  if (validSavingsId) {
    revalidatePath('/dashboard/savings');
  }
  return {
    success: true,
    monthlyPayment: recomputed.resolvedMonthlyPayment,
    currentPrincipalBalance: recomputed.resolvedCurrentBalance,
    status: recomputed.resolvedStatus,
  };
}

export async function deleteLiabilityAction(id: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  // 1. Fetch liability for audit log
  const { data: liability } = await supabase
    .from('bili_liabilities')
    .select('*')
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .maybeSingle();

  // 2. Soft delete
  const { error } = await supabase
    .from('bili_liabilities')
    .update({
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error soft-deleting liability:', error);
    return { error: 'Failed to delete liability.' };
  }

  // 3. Log Audit
  await logAuditEntry({
    userId: user.id,
    action: 'SOFT_DELETE',
    entityType: 'liability',
    entityId: id,
    oldData: liability,
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/properties');
  if (liability?.property_id) {
    await syncPropertyLoanAmortization(supabase, liability.property_id);
    revalidatePath(`/dashboard/properties/${liability.property_id}`);
  }
  if (liability?.credit_card_id) {
    revalidatePath('/dashboard/cards');
    revalidatePath(`/dashboard/cards/${liability.credit_card_id}`);
  }
  if (liability?.savings_id) {
    revalidatePath('/dashboard/savings');
  }
  return { success: true };
}

export async function recordLiabilityPaymentAction(data: LiabilityPaymentInput) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = liabilityPaymentSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid payment details' };
  }

  const { liabilityId, amount, principalAmount, interestAmount, paidOn, savingsAccountId, note } =
    parsed.data;

  // 1. Fetch liability
  const { data: liability, error: libErr } = await supabase
    .from('bili_liabilities')
    .select('*, property:bili_properties(name)')
    .eq('id', liabilityId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .single();

  if (libErr || !liability) {
    return { error: 'Liability not found or unauthorized' };
  }

  // Determine commercial amortization split (principal vs interest)
  const specifiedInterest = interestAmount != null ? Math.max(0, interestAmount) : 0;
  const specifiedPrincipal =
    principalAmount != null ? Math.max(0, principalAmount) : Math.max(0, amount - specifiedInterest);
  const effectivePrincipal = specifiedPrincipal > 0 ? specifiedPrincipal : amount;
  const effectiveInterest =
    specifiedInterest > 0 ? specifiedInterest : Math.max(0, amount - effectivePrincipal);

  // 2. If savingsAccountId provided, check balance and deduct
  if (savingsAccountId) {
    const { data: account, error: accErr } = await supabase
      .from('bili_savings')
      .select('id, current_balance, name')
      .eq('id', savingsAccountId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id)
      .single();

    if (accErr || !account) {
      return { error: 'Selected savings account not found' };
    }

    if (Number(account.current_balance) < amount) {
      return {
        error: `Insufficient balance in ${account.name}. Required: ₱${amount.toLocaleString()}, Available: ₱${Number(account.current_balance).toLocaleString()}`,
      };
    }

    // Deduct total payment from savings
    const { error: deductErr } = await supabase
      .from('bili_savings')
      .update({
        current_balance: Number(account.current_balance) - amount,
        updated_at: new Date().toISOString(),
      })
      .eq('id', savingsAccountId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id);

    if (deductErr) {
      return { error: 'Failed to deduct from savings account.' };
    }
  }

  // 2b. Always record payment transaction(s) in bili_transactions for ledger traceability
  // (covers both savings-funded payments and external/cash payments)
  const txPaymentMethod = savingsAccountId ? 'bank_transfer' : 'cash';
  const txBase = {
    website_id: WEBSITE_ID,
    user_id: user.id,
    savings_id: savingsAccountId || null,
    property_id: liability.property_id || null,
    payment_method: txPaymentMethod,
    occurred_on: paidOn,
  };

  const createdTransactionIds: string[] = [];

  if (effectivePrincipal > 0) {
    const { data: prinTx, error: prinTxErr } = await supabase
      .from('bili_transactions')
      .insert({
        ...txBase,
        amount: effectivePrincipal,
        kind: 'transfer',
        note:
          effectiveInterest > 0
            ? note
              ? `${note} (Principal)`
              : `Principal payment for ${liability.name}`
            : note || `Payment for ${liability.name}`,
      })
      .select('id')
      .single();
    if (prinTxErr) {
      console.error('Error recording liability principal transaction:', prinTxErr);
    } else if (prinTx?.id) {
      createdTransactionIds.push(prinTx.id);
    }
  }

  if (effectiveInterest > 0) {
    const { data: intTx, error: intTxErr } = await supabase
      .from('bili_transactions')
      .insert({
        ...txBase,
        amount: effectiveInterest,
        kind: 'expense',
        note: note ? `${note} (Interest)` : `Loan interest for ${liability.name}`,
      })
      .select('id')
      .single();
    if (intTxErr) {
      console.error('Error recording liability interest transaction:', intTxErr);
    } else if (intTx?.id) {
      createdTransactionIds.push(intTx.id);
    }
  }

  // 3. Update liability principal balance (reduces by principal only)
  const newBalance = Math.max(0, Number(liability.current_principal_balance) - effectivePrincipal);
  const newStatus = newBalance === 0 ? 'paid_off' : liability.status;

  const { error: updateErr } = await supabase
    .from('bili_liabilities')
    .update({
      current_principal_balance: newBalance,
      status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', liabilityId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (updateErr) {
    return { error: 'Failed to update liability balance.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/properties');
  if (liability.property_id) {
    await syncPropertyLoanAmortization(supabase, liability.property_id);
    revalidatePath(`/dashboard/properties/${liability.property_id}`);
  }
  if (liability.credit_card_id) {
    revalidatePath('/dashboard/cards');
    revalidatePath(`/dashboard/cards/${liability.credit_card_id}`);
  }
  if (savingsAccountId || liability.savings_id) {
    revalidatePath('/dashboard/savings');
  }
  revalidatePath('/dashboard/transactions');

  return { success: true, newBalance, status: newStatus, createdTransactionIds };
}

export async function toggleLiabilityInstallmentPaidAction(
  liabilityId: string,
  installmentNumber: number,
  isPaid: boolean
) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { data: liability, error: fetchErr } = await supabase
    .from('bili_liabilities')
    .select('*')
    .eq('id', liabilityId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .single();

  if (fetchErr || !liability) {
    return { error: 'Liability record not found.' };
  }

  const syncResult = applyInstallmentToggleToLiability(liability, installmentNumber, isPaid);
  const updatedPaid = syncResult.updatedPaidNumbers;
  const newStatus = syncResult.newStatus;
  const newRemainingBalance = syncResult.remainingUnpaidBalance;

  const { error: updateErr } = await supabase
    .from('bili_liabilities')
    .update({
      paid_installment_numbers: updatedPaid,
      current_principal_balance: newRemainingBalance,
      status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', liabilityId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);


  if (updateErr) {
    console.error('Error toggling liability installment status:', updateErr);
    return { error: 'Failed to update installment status.' };
  }

  // Sync installment payment to asset ledger transactions when linked to a property (all liability types)
  const createdTransactionIds = await syncLiabilityPaidInstallmentsToTransactions(
    supabase,
    user.id,
    {
      ...(liability as Liability),
      paid_installment_numbers: updatedPaid,
    },
    {
      onlyInstallmentNumber: installmentNumber,
      toggledIsPaid: isPaid,
    }
  );

  await logAuditEntry({
    userId: user.id,
    action: 'UPDATE',
    entityType: 'liability',
    entityId: liabilityId,
    newData: {
      toggledInstallment: installmentNumber,
      isPaid,
      newRemainingBalance,
      paidCount: updatedPaid.length,
    },
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  if (liability.credit_card_id) {
    revalidatePath(`/dashboard/cards/${liability.credit_card_id}`);
  }
  revalidatePath('/dashboard/properties');
  if (liability.property_id) {
    await syncPropertyLoanAmortization(supabase, liability.property_id);
    revalidatePath(`/dashboard/properties/${liability.property_id}`);
  }
  revalidatePath('/dashboard/transactions');

  return {
    success: true,
    paidInstallmentNumbers: updatedPaid,
    currentPrincipalBalance: newRemainingBalance,
    status: newStatus,
    createdTransactionIds,
  };
}
