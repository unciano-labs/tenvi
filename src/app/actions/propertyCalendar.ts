'use server';

import { createClient } from '@/lib/supabase/server';
import { requireWebsiteUser } from '@/lib/auth/guards';
import { propertyCalendarEventSchema } from '@/lib/validations/schemas';
import { logAuditEntry } from '@/lib/audit/logger';
import { revalidatePath } from 'next/cache';
import { WEBSITE_ID } from '@/lib/constants';
import type { PropertyCalendarEvent } from '@/types';

/**
 * Create or update Coding / Maintenance calendar markers for 1 or multiple dates on an asset.
 */
export async function upsertPropertyCalendarEventsAction(input: {
  propertyId: string;
  dates: string[];
  eventType: 'coding' | 'maintenance';
  note?: string | null;
}): Promise<{
  success: boolean;
  events?: PropertyCalendarEvent[];
  error?: string;
}> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;

  const parsed = propertyCalendarEventSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message || 'Invalid calendar event details',
    };
  }

  const { propertyId, dates, eventType, note } = parsed.data;
  const uniqueDates = Array.from(new Set(dates)).sort();
  const cleanNote = note?.trim() || null;

  const supabase = await createClient();

  // Verify property ownership
  const { data: property, error: propErr } = await supabase
    .from('bili_properties')
    .select('id')
    .eq('id', propertyId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single();

  if (propErr || !property) {
    return { success: false, error: 'Property or asset not found.' };
  }

  // Find existing non-deleted events of the same type on those dates
  const { data: existingEvents } = await supabase
    .from('bili_property_calendar_events')
    .select('*')
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id)
    .eq('property_id', propertyId)
    .eq('event_type', eventType)
    .in('event_date', uniqueDates)
    .is('deleted_at', null);

  const existingByDate = new Map<string, PropertyCalendarEvent>();
  for (const ev of existingEvents || []) {
    existingByDate.set(ev.event_date, ev as PropertyCalendarEvent);
  }

  const savedEvents: PropertyCalendarEvent[] = [];
  const nowIso = new Date().toISOString();

  // Update existing entries on matching dates, insert new ones for remaining dates
  const datesToInsert: string[] = [];
  for (const dateStr of uniqueDates) {
    const existing = existingByDate.get(dateStr);
    if (existing) {
      const { data: updated, error: updErr } = await supabase
        .from('bili_property_calendar_events')
        .update({
          note: cleanNote,
          updated_at: nowIso,
        })
        .eq('id', existing.id)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', user.id)
        .select('*')
        .single();

      if (!updErr && updated) {
        savedEvents.push(updated as PropertyCalendarEvent);
      }
    } else {
      datesToInsert.push(dateStr);
    }
  }

  if (datesToInsert.length > 0) {
    const rows = datesToInsert.map((d) => ({
      website_id: WEBSITE_ID,
      user_id: user.id,
      property_id: propertyId,
      event_date: d,
      event_type: eventType,
      note: cleanNote,
    }));

    const { data: inserted, error: insErr } = await supabase
      .from('bili_property_calendar_events')
      .insert(rows)
      .select('*');

    if (insErr) {
      console.error('Error inserting property calendar events:', insErr);
      return { success: false, error: 'Failed to save calendar schedule dates.' };
    }
    if (inserted) {
      savedEvents.push(...(inserted as PropertyCalendarEvent[]));
    }
  }

  await logAuditEntry({
    userId: user.id,
    action: 'INSERT',
    entityType: 'property',
    entityId: propertyId,
    newData: {
      calendarEventAction: 'upsert',
      eventType,
      dates: uniqueDates,
      note: cleanNote,
    },
  });

  revalidatePath('/dashboard/properties');
  revalidatePath(`/dashboard/properties/${propertyId}`);

  return { success: true, events: savedEvents };
}

/**
 * Soft-delete a Coding or Maintenance calendar marker from an asset.
 */
export async function deletePropertyCalendarEventAction(
  eventId: string,
  propertyId: string
): Promise<{ success: boolean; error?: string }> {
  const auth = await requireWebsiteUser();
  if (!auth.isAuthorized || !auth.user) {
    return { success: false, error: auth.error || 'Unauthorized' };
  }
  const user = auth.user;

  if (!eventId) {
    return { success: false, error: 'Event ID is required.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('bili_property_calendar_events')
    .update({
      deleted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', eventId)
    .eq('website_id', WEBSITE_ID)
    .eq('user_id', user.id);

  if (error) {
    console.error('Error soft-deleting property calendar event:', error);
    return { success: false, error: 'Failed to remove schedule marker.' };
  }

  await logAuditEntry({
    userId: user.id,
    action: 'SOFT_DELETE',
    entityType: 'property',
    entityId: propertyId,
    oldData: {
      calendarEventId: eventId,
    },
  });

  revalidatePath('/dashboard/properties');
  revalidatePath(`/dashboard/properties/${propertyId}`);

  return { success: true };
}
