import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { WEBSITE_ID } from '@/lib/constants';
import { getTodayManilaString } from '@/lib/finance/calculations';
import { RemitUploadClient } from './RemitUploadClient';

export const dynamic = 'force-dynamic';

interface RemitPageProps {
  params: Promise<{ token: string }>;
}

export default async function DriverRemitPage({ params }: RemitPageProps) {
  const { token } = await params;
  const todayStr = getTodayManilaString();

  if (!token || token.length < 16) {
    return (
      <RemitUploadClient
        valid={false}
        reason="not_found"
        token=""
        todayStr={todayStr}
      />
    );
  }

  const tokenHash = crypto.createHash('sha256').update(token.trim()).digest('hex');
  const admin = createAdminClient();

  const { data: link, error } = await admin
    .from('bili_property_upload_links')
    .select(`
      id,
      is_active,
      label,
      property:bili_properties(
        name,
        identifier,
        property_type,
        deleted_at
      )
    `)
    .eq('website_id', WEBSITE_ID)
    .eq('token_hash', tokenHash)
    .is('deleted_at', null)
    .maybeSingle();

  const prop = Array.isArray(link?.property) ? link?.property[0] : link?.property;

  if (error || !link || !prop || prop.deleted_at) {
    return (
      <RemitUploadClient
        valid={false}
        reason="not_found"
        token={token}
        todayStr={todayStr}
      />
    );
  }

  if (!link.is_active) {
    return (
      <RemitUploadClient
        valid={false}
        reason="paused"
        token={token}
        vehicleName={prop.name}
        identifier={prop.identifier}
        propertyType={prop.property_type}
        todayStr={todayStr}
      />
    );
  }

  return (
    <RemitUploadClient
      valid={true}
      token={token}
      vehicleName={prop.name}
      identifier={prop.identifier}
      propertyType={prop.property_type}
      linkLabel={link.label}
      todayStr={todayStr}
    />
  );
}
