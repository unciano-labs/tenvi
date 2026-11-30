'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { WEBSITE_ID } from '@/lib/constants';
import { creditCardSchema, cardInstallmentSchema } from '@/lib/validations/schemas';
import { requireWebsiteUser } from '@/lib/auth/guards';
import { logAuditEntry } from '@/lib/audit/logger';
import { calculateAmortizationSchedule, calculateNextDueDate } from '@/lib/finance/calculations';
import {
  resolveFirstInstallmentDueDate,
  resolveRepresentativeDueDay,
} from '@/lib/finance/dateResolver';

export async function createCreditCardAction(data: any) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'You must be logged in to add credit cards.' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = creditCardSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid card details' };
  }

  const {
    name,
    bankName,
    last4,
    creditLimit,
    statementDay,
    dueDateMode,
    dueDay,
    paymentDueDays,
    shiftWeekendDueDate,
    colorTheme,
  } = parsed.data;

  const effectiveDueDay =
    dueDateMode === 'days_after_statement' && paymentDueDays
      ? resolveRepresentativeDueDay(statementDay, paymentDueDays)
      : dueDay || 5;

  const { error } = await supabase.from('bili_credit_cards').insert({
    website_id: WEBSITE_ID,
    user_id: user.id,
    name,
    bank_name: bankName,
    last_4: last4,
    credit_limit: creditLimit,
    statement_day: statementDay,
    due_day: effectiveDueDay,
    due_date_mode: dueDateMode,
    payment_due_days: dueDateMode === 'days_after_statement' ? (paymentDueDays ?? 20) : null,
    shift_weekend_due_date: shiftWeekendDueDate ?? true,
    color_theme: colorTheme || 'slate',
  });

  if (error) {
    console.error('Error inserting card:', error);
    return { error: 'Failed to add credit card. Please try again.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  return { success: true };
}

export async function updateCreditCardAction(id: string, data: any) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = creditCardSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid card details' };
  }

  const {
    name,
    bankName,
    last4,
    creditLimit,
    statementDay,
    dueDateMode,
    dueDay,
    paymentDueDays,
    shiftWeekendDueDate,
    colorTheme,
  } = parsed.data;

  const effectiveDueDay =
    dueDateMode === 'days_after_statement' && paymentDueDays
      ? resolveRepresentativeDueDay(statementDay, paymentDueDays)
      : dueDay || 5;

  const { error } = await supabase
    .from('bili_credit_cards')
    .update({
      name,
      bank_name: bankName,
      last_4: last4,
      credit_limit: creditLimit,
      statement_day: statementDay,
      due_day: effectiveDueDay,
      due_date_mode: dueDateMode,
      payment_due_days: dueDateMode === 'days_after_statement' ? (paymentDueDays ?? 20) : null,
      shift_weekend_due_date: shiftWeekendDueDate ?? true,
      color_theme: colorTheme || 'slate',
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error updating card:', error);
    return { error: 'Failed to update credit card' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  revalidatePath(`/dashboard/cards/${id}`);
  return { success: true };
}

export async function updateCreditCardThemeAction(id: string, colorTheme: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { error } = await supabase
    .from('bili_credit_cards')
    .update({
      color_theme: colorTheme,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error updating card theme:', error);
    return { error: 'Failed to update credit card theme' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  return { success: true };
}

export async function deleteCreditCardAction(id: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { error } = await supabase
    .from('bili_credit_cards')
    .delete()
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error deleting card:', error);
    return { error: 'Failed to remove credit card' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  return { success: true };
}

export async function softDeleteCreditCardAction(id: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('bili_credit_cards')
    .update({ is_active: false, deleted_at: now, updated_at: now })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error removing card:', error);
    return { error: 'Failed to remove credit card' };
  }

  await logAuditEntry({
    userId: user.id,
    action: 'SOFT_DELETE',
    entityType: 'credit_card',
    entityId: id,
    newData: { deleted_at: now, is_active: false },
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  return { success: true };
}

export async function restoreCreditCardAction(id: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('bili_credit_cards')
    .update({ is_active: true, deleted_at: null, updated_at: now })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error restoring card:', error);
    return { error: 'Failed to restore credit card' };
  }

  await logAuditEntry({
    userId: user.id,
    action: 'RESTORE',
    entityType: 'credit_card',
    entityId: id,
    newData: { restored: true, deleted_at: null, is_active: true },
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  return { success: true };
}

export async function markStatementPaidAction(data: {
  statementId: string;
  amountPaid: number;
  paidOn?: string | null;
  isFullPayment?: boolean;
  savingsAccountId?: string | null;
}) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized. Please log in.' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { statementId, amountPaid, paidOn, isFullPayment, savingsAccountId } = data;

  const { data: statement, error: fetchError } = await supabase
    .from('bili_card_statements')
    .select('*, credit_card:bili_credit_cards(name, bank_name)')
    .eq('id', statementId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .single();

  if (fetchError || !statement) {
    return { error: 'Statement not found or unauthorized' };
  }

  if (statement.status === 'paid' && Number(statement.paid_amount) >= Number(statement.billed_amount)) {
    return { success: true, message: 'Statement is already marked as paid.' };
  }

  const effectivePayment = isFullPayment
    ? Math.max(0, Number(statement.billed_amount) - Number(statement.paid_amount || 0))
    : Number(amountPaid || 0);

  const newPaidAmount = isFullPayment
    ? Number(statement.billed_amount)
    : Math.min(Number(statement.billed_amount), Number(statement.paid_amount || 0) + Number(amountPaid || 0));

  const newStatus =
    newPaidAmount >= Number(statement.billed_amount) ? 'paid' : 'partially_paid';

  const paymentTimestamp = paidOn ? new Date(paidOn).toISOString() : new Date().toISOString();

  // If a funding savings account is selected, deduct balance and log transfer transaction
  if (savingsAccountId && effectivePayment > 0) {
    const { data: account, error: accErr } = await supabase
      .from('bili_savings')
      .select('id, current_balance, name')
      .eq('id', savingsAccountId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id)
      .single();

    if (accErr || !account) {
      return { error: 'Selected savings account not found or unauthorized' };
    }

    if (Number(account.current_balance) < effectivePayment) {
      return {
        error: `Insufficient balance in ${account.name}. Required: ₱${effectivePayment.toLocaleString()}, Available: ₱${Number(account.current_balance).toLocaleString()}`,
      };
    }

    // Deduct from savings account
    const { error: deductErr } = await supabase
      .from('bili_savings')
      .update({
        current_balance: Number(account.current_balance) - effectivePayment,
        updated_at: new Date().toISOString(),
      })
      .eq('id', savingsAccountId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id);

    if (deductErr) {
      console.error('Error deducting from savings account for statement payment:', deductErr);
      return { error: 'Failed to deduct payment from selected savings account.' };
    }

    // Create a first-class transfer transaction (does not double-count expense or gross income)
    const cardTitle = (statement.credit_card as any)?.name || 'Credit Card';
    const { error: txErr } = await supabase.from('bili_transactions').insert({
      website_id: WEBSITE_ID,
      user_id: user.id,
      savings_id: savingsAccountId,
      credit_card_id: statement.credit_card_id,
      amount: effectivePayment,
      kind: 'transfer',
      category: 'Credit Card Payment',
      description: `Statement payment for ${cardTitle}`,
      paid_at: paymentTimestamp,
      is_cleared: true,
    });

    if (txErr) {
      console.error('Error logging transfer transaction for statement payment:', txErr);
      // rollback savings deduction
      await supabase
        .from('bili_savings')
        .update({
          current_balance: Number(account.current_balance),
          updated_at: new Date().toISOString(),
        })
        .eq('id', savingsAccountId)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', user.id);
      return { error: 'Failed to record payment transaction.' };
    }
  }

  const { error: updateError } = await supabase
    .from('bili_card_statements')
    .update({
      paid_amount: newPaidAmount,
      paid_on: paymentTimestamp,
      status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', statementId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (updateError) {
    console.error('Error updating statement payment:', updateError);
    return { error: 'Failed to record statement payment. Please try again.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  revalidatePath('/dashboard/savings');
  revalidatePath('/dashboard/transactions');
  revalidatePath(`/dashboard/cards/${statement.credit_card_id}`);

  return { success: true, status: newStatus, paidAmount: newPaidAmount };
}

export async function markCardDuePaidAction(data: {
  cardId: string;
  statementId?: string | null;
  amountPaid: number;
  dueDate?: string | null;
  cycleEnd?: string | null;
  savingsAccountId?: string | null;
}) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized. Please log in.' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { cardId, statementId, amountPaid, dueDate, cycleEnd, savingsAccountId } = data;

  // 1. Verify card ownership
  const { data: card, error: cardError } = await supabase
    .from('bili_credit_cards')
    .select('id, name, bank_name, statement_day, due_day, due_date_mode, payment_due_days, shift_weekend_due_date')
    .eq('id', cardId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (cardError || !card) {
    return { error: 'Credit card not found or unauthorized.' };
  }

  const paymentTimestamp = new Date().toISOString();
  const paymentDate = paymentTimestamp.split('T')[0];

  let targetStatementId = statementId;

  // 2. If statementId already exists, update the existing statement
  if (targetStatementId) {
    const { data: existingStmt } = await supabase
      .from('bili_card_statements')
      .select('id, billed_amount, paid_amount')
      .eq('id', targetStatementId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id)
      .single();

    if (existingStmt) {
      const fullBilled = Number(existingStmt.billed_amount || amountPaid);
      await supabase
        .from('bili_card_statements')
        .update({
          paid_amount: fullBilled,
          paid_on: paymentTimestamp,
          status: 'paid',
          updated_at: paymentTimestamp,
        })
        .eq('id', targetStatementId)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', user.id);
    }
  } else {
    // 3. Statement does not exist yet in bili_card_statements:
    // Resolve cycleEnd and dueDate
    const resolvedDueDate =
      dueDate || calculateNextDueDate(card).nextDueDate.toISOString().split('T')[0];
    let resolvedCycleEnd = cycleEnd;

    if (!resolvedCycleEnd) {
      const parts = resolvedDueDate.split('-').map(Number);
      let cycleY = parts[0];
      let cycleM = parts[1] - 1; // 0-indexed month
      if (card.due_date_mode === 'days_after_statement' && card.payment_due_days) {
        const dueDt = new Date(Date.UTC(cycleY, cycleM, parts[2] - Number(card.payment_due_days)));
        cycleY = dueDt.getUTCFullYear();
        cycleM = dueDt.getUTCMonth();
      } else if (card.due_day <= card.statement_day) {
        cycleM -= 1;
        if (cycleM < 0) {
          cycleM = 11;
          cycleY -= 1;
        }
      }
      const lastDay = new Date(Date.UTC(cycleY, cycleM + 1, 0)).getUTCDate();
      const clampedStmtDay = Math.min(card.statement_day, lastDay);
      resolvedCycleEnd = `${cycleY}-${String(cycleM + 1).padStart(2, '0')}-${String(clampedStmtDay).padStart(2, '0')}`;
    }

    // Upsert the formal statement row in bili_card_statements
    const { data: upsertedStmt, error: stmtErr } = await supabase
      .from('bili_card_statements')
      .upsert(
        {
          website_id: WEBSITE_ID,
          user_id: user.id,
          credit_card_id: cardId,
          cycle_end: resolvedCycleEnd,
          due_date: resolvedDueDate,
          billed_amount: amountPaid,
          paid_amount: amountPaid,
          paid_on: paymentTimestamp,
          status: 'paid',
          updated_at: paymentTimestamp,
        },
        { onConflict: 'credit_card_id,cycle_end' }
      )
      .select('id')
      .single();

    if (!stmtErr && upsertedStmt) {
      targetStatementId = upsertedStmt.id;
    }
  }

  // 4. Mark any loan installments linked to this credit card in this cycle as paid
  const { data: linkedLoans } = await supabase
    .from('bili_loans')
    .select('id, balance_remaining')
    .eq('credit_card_id', cardId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null);

  if (linkedLoans && linkedLoans.length > 0) {
    const limitDate = dueDate || paymentDate;

    for (const loan of linkedLoans) {
      const { data: unpaidInsts } = await supabase
        .from('bili_loan_installments')
        .select('id, amount')
        .eq('loan_id', loan.id)
        .eq('is_paid', false)
        .lte('due_date', limitDate);

      if (unpaidInsts && unpaidInsts.length > 0) {
        await supabase
          .from('bili_loan_installments')
          .update({ is_paid: true, updated_at: paymentTimestamp })
          .in('id', unpaidInsts.map((i) => i.id));

        const paidInstTotal = unpaidInsts.reduce((sum, i) => sum + Number(i.amount || 0), 0);
        const newBalance = Math.max(0, Number(loan.balance_remaining || 0) - paidInstTotal);
        await supabase
          .from('bili_loans')
          .update({
            balance_remaining: newBalance,
            status: newBalance <= 0 ? 'paid' : 'partial',
            updated_at: paymentTimestamp,
          })
          .eq('id', loan.id);
      }
    }
  }

  // 5. If funding savings account was provided, deduct balance
  if (savingsAccountId && amountPaid > 0) {
    const { data: account } = await supabase
      .from('bili_savings')
      .select('id, current_balance, name')
      .eq('id', savingsAccountId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', user.id)
      .single();

    if (account && Number(account.current_balance) >= amountPaid) {
      await supabase
        .from('bili_savings')
        .update({
          current_balance: Number(account.current_balance) - amountPaid,
          updated_at: paymentTimestamp,
        })
        .eq('id', savingsAccountId);
    }
  }

  // 6. Record payment transaction in bili_transactions
  await supabase.from('bili_transactions').insert({
    website_id: WEBSITE_ID,
    user_id: user.id,
    kind: 'transfer',
    amount: amountPaid,
    payment_method: 'credit_card',
    credit_card_id: cardId,
    savings_id: savingsAccountId || null,
    occurred_on: paymentDate,
    note: `Bill payment for ${card.bank_name} ${card.name}`,
  });

  // 7. Revalidate relevant Next.js cache paths
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  revalidatePath(`/dashboard/cards/${cardId}`);
  revalidatePath('/dashboard/transactions');
  if (savingsAccountId) {
    revalidatePath('/dashboard/savings');
  }

  return {
    success: true,
    cardId,
    statementId: targetStatementId,
    amountPaid,
  };
}

export async function createOrUpdateStatementAction(data: {
  creditCardId: string;
  cycleStart?: string | null;
  cycleEnd: string;
  dueDate: string;
  billedAmount: number;
  minimumDue?: number;
}) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized. Please log in.' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { creditCardId, cycleStart, cycleEnd, dueDate, billedAmount, minimumDue = 0 } = data;

  const { data: upserted, error } = await supabase
    .from('bili_card_statements')
    .upsert(
      {
        website_id: WEBSITE_ID,
        user_id: user.id,
        credit_card_id: creditCardId,
        cycle_start: cycleStart || null,
        cycle_end: cycleEnd,
        due_date: dueDate,
        billed_amount: billedAmount,
        minimum_due: minimumDue,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'credit_card_id,cycle_end' }
    )
    .select()
    .single();

  if (error) {
    console.error('Error upserting statement:', error);
    return { error: 'Failed to save statement.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  revalidatePath(`/dashboard/cards/${creditCardId}`);

  return { success: true, data: upserted };
}

export async function toggleCardReminderAction(id: string, remindersEnabled: boolean) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { error } = await supabase
    .from('bili_credit_cards')
    .update({
      reminders_enabled: remindersEnabled,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error updating card reminder:', error);
    return { error: 'Failed to update reminder setting' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  return { success: true, remindersEnabled };
}

export async function createCardInstallmentAction(data: any) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = cardInstallmentSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid installment details' };
  }

  const {
    creditCardId,
    merchantName,
    principal,
    termMonths,
    monthlyAddonRate = 0,
    transactionDate,
    firstBillingMonth,
    monthlyAmortization,
    isAmortizationOverridden = false,
    notes,
    paidInstallmentNumbers,
  } = parsed.data;

  // 1. Fetch target card
  const { data: card, error: cardError } = await supabase
    .from('bili_credit_cards')
    .select(
      'id, name, bank_name, due_day, statement_day, due_date_mode, payment_due_days, shift_weekend_due_date, credit_limit'
    )
    .eq('id', creditCardId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (cardError || !card) {
    return { error: 'Credit card not found or inactive.' };
  }

  const dueDay = card.due_day || 15;

  // 2. Compute first payment date using centralized dateResolver (honoring dynamic N-day + weekend shift)
  const firstPaymentDate = resolveFirstInstallmentDueDate({
    transactionDate,
    dueDay,
    statementDay: card.statement_day,
    dueDateMode: card.due_date_mode,
    paymentDueDays: card.payment_due_days,
    shiftWeekendDueDate: card.shift_weekend_due_date ?? true,
    explicitFirstPaymentDate: firstBillingMonth ? `${firstBillingMonth}-01` : null,
  });

  // Auto-mark past due dates as paid and calculate initial unpaid balance
  const scheduleSummary = calculateAmortizationSchedule({
    principal,
    termMonths,
    rateType: 'monthly_addon',
    interestRate: monthlyAddonRate || 0,
    annualInterestRate: (monthlyAddonRate || 0) * 12,
    monthlyPayment: monthlyAmortization,
    isAmortizationOverridden: Boolean(isAmortizationOverridden),
    firstPaymentDate,
    monthlyDueDay: dueDay,
    cardStatementDay: card.statement_day,
    cardDueDateMode: card.due_date_mode,
    cardPaymentDueDays: card.payment_due_days,
    cardShiftWeekendDueDate: card.shift_weekend_due_date ?? true,
    paidInstallmentNumbers: paidInstallmentNumbers || null,
  });

  const resolvedPaidNumbers =
    paidInstallmentNumbers !== undefined && paidInstallmentNumbers !== null
      ? paidInstallmentNumbers
      : scheduleSummary.schedule.filter((s) => s.isPaid).map((s) => s.installmentNumber);

  const resolvedCurrentBalance = scheduleSummary.remainingUnpaidBalance;
  const resolvedStatus =
    resolvedPaidNumbers.length >= termMonths && termMonths > 0 ? 'paid_off' : 'active';

  // 3. Insert into bili_liabilities
  const { data: newLiability, error: insertError } = await supabase
    .from('bili_liabilities')
    .insert({
      website_id: WEBSITE_ID,
      user_id: user.id,
      name: merchantName,
      lender_name: `${card.bank_name} - ${card.name}`,
      liability_type: 'credit_card_installment',
      original_principal: principal,
      current_principal_balance: resolvedCurrentBalance,
      annual_interest_rate: (monthlyAddonRate || 0) * 12,
      interest_rate_type: 'monthly_addon',
      interest_rate: monthlyAddonRate || 0,
      term_months: termMonths,
      monthly_payment: monthlyAmortization,
      is_amortization_overridden: Boolean(isAmortizationOverridden),
      due_day: dueDay,
      start_date: transactionDate,
      first_payment_date: firstPaymentDate,
      linked_account_type: 'credit_card',
      credit_card_id: card.id,
      status: resolvedStatus,
      paid_installment_numbers: resolvedPaidNumbers,
      notes: notes || null,
    })
    .select('id')
    .single();

  if (insertError || !newLiability) {
    console.error('Error inserting card installment liability:', insertError);
    return { error: 'Failed to record installment transaction. Please try again.' };
  }

  // 4. Log audit entry
  await logAuditEntry({
    userId: user.id,
    action: 'INSERT',
    entityType: 'liability',
    entityId: newLiability.id,
    newData: {
      name: merchantName,
      creditCardId: card.id,
      principal,
      termMonths,
      monthlyPayment: monthlyAmortization,
      firstPaymentDate,
    },
  });

  // 5. Revalidate affected paths
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/cards');
  revalidatePath(`/dashboard/cards/${card.id}`);
  revalidatePath('/dashboard/transactions');

  return { success: true, id: newLiability.id };
}

