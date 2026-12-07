'use client';

import React from 'react';
import { CreditCard, Calendar, Banknote, TrendingUp, Sparkles } from 'lucide-react';

interface SuggestionChip {
  id: string;
  label: string;
  prompt: string;
  icon?: React.ReactNode;
}

const DEFAULT_SUGGESTION_CHIPS: SuggestionChip[] = [
  {
    id: 'chip-best-card',
    label: 'Best card today',
    prompt: 'Which card is best to swipe today?',
    icon: <CreditCard className="w-4 h-4 text-blue-500 shrink-0" />,
  },
  {
    id: 'chip-due-dates',
    label: 'Due dates',
    prompt: 'When is my next credit card due date and balance?',
    icon: <Calendar className="w-4 h-4 text-amber-500 shrink-0" />,
  },
  {
    id: 'chip-food',
    label: 'Food ₱250 cash',
    prompt: 'Paid 250 for lunch in cash',
    icon: <Banknote className="w-4 h-4 text-emerald-500 shrink-0" />,
  },
  {
    id: 'chip-coffee',
    label: 'Coffee ₱195 BDO',
    prompt: 'Bought coffee 195 with BDO card',
    icon: <CreditCard className="w-4 h-4 text-blue-500 shrink-0" />,
  },
  {
    id: 'chip-monthly-spend',
    label: 'Spend this month',
    prompt: 'How much did I spend this month?',
    icon: <TrendingUp className="w-4 h-4 text-indigo-500 shrink-0" />,
  },
  {
    id: 'chip-electric-bill',
    label: 'Electric bill Maya',
    prompt: 'Paid 3,400 electric bill via Maya',
    icon: <Sparkles className="w-4 h-4 text-purple-500 shrink-0" />,
  },
];

interface SuggestionChipsProps {
  chips?: SuggestionChip[];
  onSelectChip: (prompt: string) => void;
  disabled?: boolean;
}

export function SuggestionChips({
  chips = DEFAULT_SUGGESTION_CHIPS,
  onSelectChip,
  disabled = false,
}: SuggestionChipsProps) {
  return (
    <div className="relative px-3 py-2 bg-card/80 backdrop-blur-md shrink-0">
      {/* Faded edge fade container */}
      <div className="overflow-x-auto no-scrollbar flex items-center gap-2 py-0.5 [mask-image:linear-gradient(to_right,transparent,black_16px,black_calc(100%-16px),transparent)]">
        <div className="w-2 shrink-0" aria-hidden="true" />
        {chips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => onSelectChip(chip.prompt)}
            disabled={disabled}
            className="motion-surface flex items-center gap-2 min-h-9 text-[13px] font-semibold bg-background/95 hover:bg-card shadow-card hover:shadow-lift text-foreground px-3.5 py-2 rounded-full whitespace-nowrap transition-[box-shadow,background-color,transform] duration-(--motion-fast) ease-(--ease-in-out) cursor-pointer shrink-0 disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring outline-none"
          >
            {chip.icon}
            <span>{chip.label}</span>
          </button>
        ))}
        <div className="w-2 shrink-0" aria-hidden="true" />
      </div>
    </div>
  );
}

