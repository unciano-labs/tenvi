import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/server';
import { WEBSITE_ID } from '@/lib/constants';
import { hashQrShareToken } from '@/lib/savings/qrShareServer';
import { buildPublicQrImageUrl } from '@/lib/savings/qrShare';
import { PublicQrShareClient } from './PublicQrShareClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Payment QR | Tenvi',
  description: 'Scan or download this payment QR code.',
  robots: {
    index: false,
    follow: false,
  },
};

interface PublicQrPageProps {
  params: Promise<{ token: string }>;
}

export default async function PublicQrPage({ params }: PublicQrPageProps) {
  const { token } = await params;

  if (!token || token.trim().length < 16) {
    return <PublicQrShareClient valid={false} reason="not_found" token="" />;
  }

  const tokenHash = hashQrShareToken(token);
  const admin = createAdminClient();

  // Strictly select only public-safe display columns (never balance, email, or user_id)
  const { data: account, error } = await admin
    .from('bili_savings')
    .select(`
      name,
      institution_name,
      account_type,
      account_number_last4,
      color_theme,
      qr_code_path,
      qr_code_mime,
      qr_share_enabled,
      qr_updated_at,
      is_active,
      deleted_at
    `)
    .eq('website_id', WEBSITE_ID)
    .eq('qr_share_token_hash', tokenHash)
    .is('deleted_at', null)
    .maybeSingle();

  if (error || !account || !account.is_active || !account.qr_code_path) {
    return <PublicQrShareClient valid={false} reason="not_found" token={token} />;
  }

  if (account.qr_share_enabled === false) {
    return (
      <PublicQrShareClient
        valid={false}
        reason="paused"
        token={token}
        institutionName={account.institution_name}
        accountName={account.name}
      />
    );
  }

  return (
    <PublicQrShareClient
      valid={true}
      token={token}
      institutionName={account.institution_name}
      accountName={account.name}
      accountType={account.account_type}
      accountNumberLast4={account.account_number_last4}
      colorTheme={account.color_theme}
      qrImageUrl={buildPublicQrImageUrl(token, account.qr_updated_at)}
      qrCodeMime={account.qr_code_mime}
    />
  );
}
