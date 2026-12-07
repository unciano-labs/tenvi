'use client';

import React from 'react';
import {
  Calendar,
  CreditCard,
  Banknote,
  ArrowRight,
} from 'lucide-react';
import { TenviIcon } from '@/components/ui/TenviIcon';
import { getSuggestions } from './getSuggestions';

interface WelcomeStateProps {
  userName?: string;
  onSelectSuggestion: (prompt: string) => void;
  disabled?: boolean;
}

export function WelcomeState({
  userName,
  onSelectSuggestion,
  disabled = false,
}: WelcomeStateProps) {
  const firstName = userName ? userName.trim().split(' ')[0] : undefined;
  const suggestions = getSuggestions({ userName });

  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'due':
        return <Calendar className="w-5 h-5" />;
      case 'cards':
        return <CreditCard className="w-5 h-5" />;
      case 'cash':
      default:
        return <Banknote className="w-5 h-5" />;
    }
  };

  const getCategoryTheme = (category: string) => {
    switch (category) {
      case 'due':
        return 'text-amber-600 dark:text-amber-400 bg-amber-500/12 dark:bg-amber-500/18 group-hover:bg-amber-500/20';
      case 'cards':
        return 'text-blue-600 dark:text-blue-400 bg-blue-500/12 dark:bg-blue-500/18 group-hover:bg-blue-500/20';
      case 'cash':
      default:
        return 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/12 dark:bg-emerald-500/18 group-hover:bg-emerald-500/20';
    }
  };

  return (
    <div className="py-5 px-4 flex flex-col items-center text-center space-y-6 max-w-md mx-auto animate-in fade-in duration-200">
      {/* Centered Logo with Ambient Soft Glow */}
      <div className="relative pt-2">
        <div
          className="absolute inset-0 -m-3 rounded-full bg-primary/15 dark:bg-primary/25 blur-xl pointer-events-none"
          aria-hidden="true"
        />
        <div className="relative w-18 h-18 rounded-3xl bg-card shadow-card flex items-center justify-center">
          <TenviIcon variant="solid" className="w-11 h-11 rounded-2xl shadow-xs" />
        </div>
      </div>

      {/* Personalized Greeting */}
      <div className="space-y-2 px-2">
        <h3 className="text-2xl font-bold text-foreground tracking-tight">
          {firstName ? `Hi, ${firstName}` : 'Welcome to Tenvi AI'}
        </h3>
        <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
          How can I help with your finances today?
        </p>
      </div>

      {/* Contextual Suggestions Grid */}
      <div className="w-full space-y-2.5 text-left pt-1">
        <div className="text-[13px] font-semibold text-muted-foreground px-1">
          Suggested prompts
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {suggestions.map((item, idx) => {
            const themeClass = getCategoryTheme(item.category);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSuggestion(item.query)}
                disabled={disabled}
                style={{
                  '--stagger': idx,
                } as React.CSSProperties}
                className="motion-pop-in motion-surface group relative w-full p-4 rounded-2xl bg-card shadow-card hover:shadow-lift hover:bg-muted/40 transition-[box-shadow,background-color,transform] duration-(--motion-fast) ease-(--ease-in-out) cursor-pointer text-left flex items-center justify-between gap-3.5 focus-visible:ring-2 focus-visible:ring-ring outline-none"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`size-11 rounded-2xl flex items-center justify-center shrink-0 transition-colors duration-(--motion-fast) ${themeClass}`}
                  >
                    {getCategoryIcon(item.category)}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[15px] font-semibold text-foreground leading-snug">
                        {item.title}
                      </span>
                      {item.badge && (
                        <span className="text-[11px] font-semibold text-muted-foreground px-2 py-0.5 rounded-full bg-muted shrink-0">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-muted-foreground leading-snug line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                </div>

                {/* Interactive Action Arrow */}
                <div
                  className="size-8 rounded-full bg-muted/70 text-muted-foreground group-hover:bg-primary group-hover:text-primary-foreground flex items-center justify-center shrink-0 transition-[background-color,color,transform] duration-(--motion-fast) ease-(--ease-in-out) group-hover:translate-x-0.5"
                  aria-hidden="true"
                >
                  <ArrowRight className="w-4 h-4" />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

