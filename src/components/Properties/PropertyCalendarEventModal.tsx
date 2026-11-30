'use client';

import React, { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { Ban, Wrench, Loader2, Calendar as CalendarIcon, X } from 'lucide-react';
import { upsertPropertyCalendarEventsAction } from '@/app/actions/propertyCalendar';
import { expandDateRange } from '@/lib/finance/propertyCalendar';
import { Property, PropertyCalendarEvent, PropertyCalendarEventType } from '@/types';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogBody,
} from '@/components/ui/responsive-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface PropertyCalendarEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  property: Property;
  initialDates?: string[];
  defaultEventType?: PropertyCalendarEventType;
  initialNote?: string | null;
  onSaved?: () => void;
  onOptimisticUpsert?: (draft: {
    dates: string[];
    eventType: PropertyCalendarEventType;
    note: string | null;
  }) => {
    onSuccess: (savedEvents: PropertyCalendarEvent[]) => void;
    onError: () => void;
  };
}

const CODING_PRESETS = [
  'Number Coding Day',
  'UVVRP Window Coding',
  'No Operation (Coding)',
];

const MAINTENANCE_PRESETS = [
  'PMS / Change Oil',
  'Tire & Brake Check',
  'Aircon Cleaning',
  'LTO / Emission Inspection',
  'General Repair',
];

export function PropertyCalendarEventModal({
  isOpen,
  onClose,
  property,
  initialDates = [],
  defaultEventType = 'coding',
  initialNote = null,
  onSaved,
  onOptimisticUpsert,
}: PropertyCalendarEventModalProps) {
  const [eventType, setEventType] = useState<PropertyCalendarEventType>(defaultEventType);
  const [dates, setDates] = useState<string[]>([]);
  const [rangeStart, setRangeStart] = useState('');
  const [rangeEnd, setRangeEnd] = useState('');
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      const today = new Date().toISOString().split('T')[0];
      const seed = initialDates.length > 0 ? Array.from(new Set(initialDates)).sort() : [today];
      setEventType(defaultEventType);
      setDates(seed);
      setRangeStart(seed[0]);
      setRangeEnd(seed[seed.length - 1]);
      setNote(initialNote || '');
    }
    prevOpenRef.current = isOpen;
  }, [isOpen, initialDates, defaultEventType, initialNote]);

  const handleApplyRange = () => {
    if (!rangeStart || !rangeEnd) {
      toast.error('Select both start and end dates.');
      return;
    }
    const expanded = expandDateRange(rangeStart, rangeEnd);
    if (expanded.length === 0) {
      toast.error('Invalid date range.');
      return;
    }
    setDates(expanded);
  };

  const handleRemoveDate = (target: string) => {
    setDates((prev) => prev.filter((d) => d !== target));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dates.length === 0) {
      toast.error('Please select at least one date.');
      return;
    }

    const cleanNote = note.trim() || null;

    if (onOptimisticUpsert) {
      const callbacks = onOptimisticUpsert({
        dates,
        eventType,
        note: cleanNote,
      });

      toast.success(
        `${eventType === 'coding' ? 'Coding' : 'Maintenance'} date${
          dates.length > 1 ? 's' : ''
        } saved for ${property.name}.`
      );
      onClose();

      void (async () => {
        try {
          const res = await upsertPropertyCalendarEventsAction({
            propertyId: property.id,
            dates,
            eventType,
            note: cleanNote,
          });
          if (!res.success) {
            callbacks.onError();
            toast.error(res.error || 'Failed to save schedule date. Reverted.');
          } else {
            callbacks.onSuccess(res.events || []);
          }
        } catch (err: any) {
          callbacks.onError();
          toast.error(err?.message || 'Failed to save schedule date. Reverted.');
        }
      })();
      return;
    }

    setIsSubmitting(true);
    const res = await upsertPropertyCalendarEventsAction({
      propertyId: property.id,
      dates,
      eventType,
      note: cleanNote,
    });
    setIsSubmitting(false);

    if (!res.success) {
      toast.error(res.error || 'Failed to save schedule date.');
      return;
    }

    toast.success(
      `${eventType === 'coding' ? 'Coding' : 'Maintenance'} date${
        dates.length > 1 ? 's' : ''
      } saved for ${property.name}.`
    );
    onSaved?.();
    onClose();
  };

  const presets = eventType === 'coding' ? CODING_PRESETS : MAINTENANCE_PRESETS;

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <ResponsiveDialogContent className="max-w-lg">
        <ResponsiveDialogHeader className="pr-10 sm:pr-12">
          <ResponsiveDialogTitle>
            Set Coding or Maintenance Date
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Mark non-working coding days or scheduled maintenance on {property.name}.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Event Type Switch */}
            <div className="bg-muted p-1.5 rounded-2xl grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={eventType === 'coding' ? 'default' : 'ghost'}
                onClick={() => setEventType('coding')}
                className={`rounded-xl gap-1.5 font-bold min-h-10 ${
                  eventType === 'coding'
                    ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-card'
                    : 'text-muted-foreground'
                }`}
              >
                <Ban className="size-3.5" />
                Coding Date
              </Button>
              <Button
                type="button"
                size="sm"
                variant={eventType === 'maintenance' ? 'default' : 'ghost'}
                onClick={() => setEventType('maintenance')}
                className={`rounded-xl gap-1.5 font-bold min-h-10 ${
                  eventType === 'maintenance'
                    ? 'bg-primary text-primary-foreground shadow-card'
                    : 'text-muted-foreground'
                }`}
              >
                <Wrench className="size-3.5" />
                Maintenance Date
              </Button>
            </div>

            {/* Selected Dates & Optional Date Range Expander */}
            <div className="space-y-2.5 p-3.5 rounded-2xl bg-muted/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <CalendarIcon className="size-3.5 text-muted-foreground" />
                  Selected Dates ({dates.length})
                </span>
              </div>

              {/* Date Range Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                <div className="space-y-1">
                  <label className="text-2xs font-semibold text-muted-foreground">From</label>
                  <Input
                    type="date"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className="text-base sm:text-xs h-10"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-2xs font-semibold text-muted-foreground">To</label>
                  <Input
                    type="date"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="text-base sm:text-xs h-10"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="soft"
                  onClick={handleApplyRange}
                  className="h-10 rounded-xl font-semibold"
                >
                  Apply range
                </Button>
              </div>

              {/* Selected Date Chips */}
              {dates.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 max-h-28 overflow-y-auto">
                  {dates.map((d) => (
                    <Badge
                      key={d}
                      variant="secondary"
                      className="gap-1 px-2.5 py-1 text-xs font-semibold"
                    >
                      <span>{d}</span>
                      {dates.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveDate(d)}
                          className="ml-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                          aria-label={`Remove ${d}`}
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Presets */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-muted-foreground block">
                Quick Note Presets:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {presets.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="xs"
                    variant="soft"
                    onClick={() => setNote(preset)}
                    className="text-xs rounded-xl"
                  >
                    {preset}
                  </Button>
                ))}
              </div>
            </div>

            {/* Note Input */}
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-foreground">
                Note (optional)
              </label>
              <Input
                type="text"
                maxLength={300}
                placeholder={
                  eventType === 'coding'
                    ? 'e.g. Thursday Number Coding (Plate ends in 7)'
                    : 'e.g. 50k km PMS Change Oil & Brake Check'
                }
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="text-base sm:text-sm"
              />
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="soft"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || dates.length === 0}
                className={`gap-2 ${
                  eventType === 'coding' ? 'bg-amber-600 hover:bg-amber-700 text-white' : ''
                }`}
              >
                {isSubmitting && <Loader2 className="size-4 animate-spin" />}
                Save {dates.length > 1 ? `(${dates.length} dates)` : ''}
              </Button>
            </div>
          </form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
