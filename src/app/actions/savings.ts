'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { WEBSITE_ID } from '@/lib/constants';
import { requireWebsiteUser } from '@/lib/auth/guards';
import { logAuditEntry } from '@/lib/audit/logger';
import {
  savingsAccountSchema,
  savingsBalanceUpdateSchema,
  savingsQrShareSettingsSchema,
} from '@/lib/validations/schemas';
import {
  generateQrShareTokenPair,
  buildQrSharePathFromEncryptedToken,
  validateUploadedQrImage,
} from '@/lib/savings/qrShareServer';
import { buildSavingsQrImageUrl } from '@/lib/savings/qrShare';

const uuidSchema = z.string().uuid('Invalid savings account ID');

export async function createSavingsAccountAction(data: any) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'You must be logged in to manage savings.' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = savingsAccountSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid account details' };
  }

  const {
    name,
    accountType,
    institutionName,
    accountNumberLast4,
    currentBalance,
    targetAmount,
    interestRate,
    colorTheme,
  } = parsed.data;

  const { data: inserted, error } = await supabase
    .from('bili_savings')
    .insert({
      website_id: WEBSITE_ID,
      user_id: user.id,
      name,
      account_type: accountType,
      institution_name: institutionName,
      account_number_last4: accountNumberLast4 || null,
      current_balance: currentBalance,
      target_amount: targetAmount || null,
      interest_rate: interestRate || null,
      color_theme: colorTheme || 'emerald',
      is_active: true,
    })
    .select('id')
    .single();

  if (error || !inserted) {
    console.error('Error inserting savings account:', error);
    return { error: 'Failed to add savings account. Please try again.' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/savings');
  return { success: true, id: inserted.id };
}

export async function updateSavingsBalanceAction(data: any) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const parsed = savingsBalanceUpdateSchema.safeParse(data);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid amount' };
  }

  const { id, amount, type } = parsed.data;

  // 1. Fetch current account
  const { data: account, error: fetchErr } = await supabase
    .from('bili_savings')
    .select('id, current_balance')
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .single();

  if (fetchErr || !account) {
    return { error: 'Account not found' };
  }

  let newBalance = Number(account.current_balance);
  if (type === 'deposit') {
    newBalance += amount;
  } else if (type === 'withdraw') {
    if (amount > newBalance) {
      return { error: 'Withdrawal amount exceeds current balance.' };
    }
    newBalance -= amount;
  } else if (type === 'set') {
    newBalance = amount;
  }

  const { error: updateErr } = await supabase
    .from('bili_savings')
    .update({
      current_balance: newBalance,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (updateErr) {
    console.error('Error updating savings balance:', updateErr);
    return { error: 'Failed to update balance' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/savings');
  return { success: true, newBalance };
}

export async function deleteSavingsAccountAction(id: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  // 1. Fetch account for audit logging
  const { data: account } = await supabase
    .from('bili_savings')
    .select('*')
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .maybeSingle();

  // 2. Soft delete
  const { error } = await supabase
    .from('bili_savings')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error soft-deleting savings account:', error);
    return { error: 'Failed to delete account' };
  }

  // 3. Audit Log
  await logAuditEntry({
    userId: user.id,
    action: 'SOFT_DELETE',
    entityType: 'savings',
    entityId: id,
    oldData: account,
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/savings');
  return { success: true };
}

export async function updateSavingsThemeAction(id: string, colorTheme: string) {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;
  const supabase = await createClient();

  const { error } = await supabase
    .from('bili_savings')
    .update({
      color_theme: colorTheme,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error updating savings theme:', error);
    return { error: 'Failed to update account theme' };
  }

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/savings');
  return { success: true };
}

export async function uploadSavingsQrAction(
  accountId: string,
  formData: FormData
): Promise<{
  success?: boolean;
  error?: string;
  qrImageUrl?: string;
  qrSharePath?: string | null;
  qrShareEnabled?: boolean;
  qrUpdatedAt?: string;
  qrCodeMime?: string;
}> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }

  const parsedId = uuidSchema.safeParse(accountId);
  if (!parsedId.success) {
    return { error: 'Invalid savings account ID.' };
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return { error: 'Please select a QR code image to upload.' };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const validation = validateUploadedQrImage(bytes, file.type);
  if (!validation.valid) {
    return { error: validation.error };
  }

  const user = auth.user;
  const supabase = await createClient();

  const { data: existing, error: fetchErr } = await supabase
    .from('bili_savings')
    .select('id, qr_code_path, qr_share_token_hash, qr_encrypted_token, qr_share_enabled')
    .eq('id', parsedId.data)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { error: 'Savings account not found.' };
  }

  const storagePath = `${user.id}/savings-qr/${parsedId.data}/${Date.now()}_${validation.sha256.slice(0, 12)}.${validation.ext}`;
  const { error: uploadErr } = await supabase.storage
    .from('bili-documents')
    .upload(storagePath, bytes, {
      contentType: validation.mime,
      upsert: false,
    });

  if (uploadErr) {
    console.error('Error uploading savings QR code:', uploadErr);
    return { error: 'Failed to upload QR code image. Please try again.' };
  }

  let tokenHash = existing.qr_share_token_hash as string | null;
  let encryptedToken = existing.qr_encrypted_token as string | null;
  if (!tokenHash || !encryptedToken) {
    const pair = generateQrShareTokenPair();
    tokenHash = pair.tokenHash;
    encryptedToken = pair.encryptedToken;
  }

  const nowIso = new Date().toISOString();
  const shareEnabled = existing.qr_share_enabled ?? true;

  const { error: updateErr } = await supabase
    .from('bili_savings')
    .update({
      qr_code_path: storagePath,
      qr_code_mime: validation.mime,
      qr_share_token_hash: tokenHash,
      qr_encrypted_token: encryptedToken,
      qr_share_enabled: shareEnabled,
      qr_updated_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', parsedId.data)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (updateErr) {
    console.error('Error saving QR metadata:', updateErr);
    await supabase.storage.from('bili-documents').remove([storagePath]);
    return { error: 'Failed to save QR code. Make sure database migrations are up to date.' };
  }

  // Best-effort cleanup of previous QR image
  if (existing.qr_code_path && existing.qr_code_path !== storagePath) {
    await supabase.storage.from('bili-documents').remove([existing.qr_code_path]);
  }

  await logAuditEntry({
    userId: user.id,
    action: 'UPDATE',
    entityType: 'savings',
    entityId: parsedId.data,
    newData: { qr_code_mime: validation.mime, qr_updated_at: nowIso },
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/savings');

  return {
    success: true,
    qrImageUrl: buildSavingsQrImageUrl(parsedId.data, nowIso),
    qrSharePath: buildQrSharePathFromEncryptedToken(encryptedToken),
    qrShareEnabled: shareEnabled,
    qrUpdatedAt: nowIso,
    qrCodeMime: validation.mime,
  };
}

export async function updateSavingsQrShareSettingsAction(input: {
  accountId: string;
  shareEnabled?: boolean;
  regenerateToken?: boolean;
}): Promise<{
  success?: boolean;
  error?: string;
  qrSharePath?: string | null;
  qrShareEnabled?: boolean;
}> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }

  const parsed = savingsQrShareSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.errors[0]?.message || 'Invalid QR share settings' };
  }

  const { accountId, shareEnabled, regenerateToken } = parsed.data;
  const user = auth.user;
  const supabase = await createClient();

  const { data: existing, error: fetchErr } = await supabase
    .from('bili_savings')
    .select('id, qr_code_path, qr_share_token_hash, qr_encrypted_token, qr_share_enabled')
    .eq('id', accountId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { error: 'Savings account not found.' };
  }

  if (!existing.qr_code_path) {
    return { error: 'Upload a QR code image first before configuring sharing.' };
  }

  const nextEnabled =
    typeof shareEnabled === 'boolean'
      ? shareEnabled
      : (existing.qr_share_enabled ?? true);

  let tokenHash = existing.qr_share_token_hash as string | null;
  let encryptedToken = existing.qr_encrypted_token as string | null;

  if (regenerateToken || !tokenHash || !encryptedToken) {
    const pair = generateQrShareTokenPair();
    tokenHash = pair.tokenHash;
    encryptedToken = pair.encryptedToken;
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from('bili_savings')
    .update({
      qr_share_enabled: nextEnabled,
      qr_share_token_hash: tokenHash,
      qr_encrypted_token: encryptedToken,
      updated_at: nowIso,
    })
    .eq('id', accountId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (updateErr) {
    console.error('Error updating QR share settings:', updateErr);
    return { error: 'Failed to update QR sharing settings.' };
  }

  revalidatePath('/dashboard/savings');
  return {
    success: true,
    qrSharePath: buildQrSharePathFromEncryptedToken(encryptedToken),
    qrShareEnabled: nextEnabled,
  };
}

export async function deleteSavingsQrAction(accountId: string): Promise<{
  success?: boolean;
  error?: string;
}> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { error: auth.error || 'Unauthorized' };
  }

  const parsedId = uuidSchema.safeParse(accountId);
  if (!parsedId.success) {
    return { error: 'Invalid savings account ID.' };
  }

  const user = auth.user;
  const supabase = await createClient();

  const { data: existing, error: fetchErr } = await supabase
    .from('bili_savings')
    .select('id, qr_code_path')
    .eq('id', parsedId.data)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { error: 'Savings account not found.' };
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from('bili_savings')
    .update({
      qr_code_path: null,
      qr_code_mime: null,
      qr_share_token_hash: null,
      qr_encrypted_token: null,
      qr_updated_at: null,
      updated_at: nowIso,
    })
    .eq('id', parsedId.data)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (updateErr) {
    console.error('Error clearing savings QR code:', updateErr);
    return { error: 'Failed to remove QR code.' };
  }

  if (existing.qr_code_path) {
    await supabase.storage.from('bili-documents').remove([existing.qr_code_path]);
  }

  await logAuditEntry({
    userId: user.id,
    action: 'UPDATE',
    entityType: 'savings',
    entityId: parsedId.data,
    oldData: { qr_code_path: existing.qr_code_path },
    newData: { qr_code_path: null },
  });

  revalidatePath('/dashboard');
  revalidatePath('/dashboard/savings');
  return { success: true };
}
