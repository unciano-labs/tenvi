'use client';

import React, { useRef, useEffect, useState } from 'react';
import { FileText, ImageIcon, ArrowRight } from 'lucide-react';
import { TenviIcon } from '@/components/ui/TenviIcon';
import { isPdfMedia, isHeicMedia, shouldDisplayFileNameFallback } from './mediaUtils';
import { MarkdownMessage } from './MarkdownMessage';
import {
  SingleTransactionCard,
  MultiTransactionCard,
  PhotoReviewCard,
  InlineSpendingChart,
  SpendingCategoryData,
  CardOption,
  RecentTransactionOption,
} from './RichCards';
import { AIChatMessage } from '@/app/actions/ai';
import { ParsedPhotoItem } from '@/types';

interface ChatMessageListProps {
  messages: AIChatMessage[];
  undoingTxId: string | null;
  undoingBatchMsgId: string | null;
  savingSingleItemId: string | null;
  savingPhotoMsgId: string | null;
  allAvailableBorrowers: Array<{
    id: string;
    name: string;
    isCustom: boolean;
    isProperty?: boolean;
    icon?: string;
  }>;
  availableCards?: CardOption[];
  recentTransactions?: RecentTransactionOption[];
  onUndoTransaction: (txId: string, msgId: string) => void;
  onUndoMultipleTransactions: (txIds: string[], msgId: string) => void;
  onUpdatePhotoItem: (msgId: string, itemId: string, updates: Partial<ParsedPhotoItem>) => void;
  onUpdateAllPhotoItems?: (msgId: string, updates: Partial<ParsedPhotoItem>) => void;
  onSaveSinglePhotoItem: (msgId: string, item: ParsedPhotoItem) => void;
  onDiscardPhotoItem: (msgId: string, itemId: string) => void;
  onConfirmSavePhotoItems: (msgId: string, items: ParsedPhotoItem[]) => void;
  onCancelPhotoItems: (msgId: string) => void;
  onSelectQuickReply: (reply: string) => void;
  onEditTransaction?: (prompt: string) => void;
}

/**
 * Extracts sample spending breakdown if assistant message discusses categories
 */
function tryExtractSpendingBreakdown(text: string): { categories: SpendingCategoryData[]; total: number } | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  if (
    !lower.includes('breakdown') &&
    !lower.includes('spend this month') &&
    !lower.includes('portfolio cash flow')
  ) {
    return null;
  }

  // Check for common Philippine budgeting categories mentioned in text
  const categories: SpendingCategoryData[] = [];
  const patterns = [
    { name: 'Food & Dining', color: '#10B981', keywords: ['food', 'dining', 'restaurant', 'groceries'] },
    { name: 'Utilities & Bills', color: '#3B82F6', keywords: ['electric', 'water', 'internet', 'meralco', 'bills'] },
    { name: 'Transport & Gas', color: '#F59E0B', keywords: ['gas', 'fuel', 'grab', 'toll', 'parking'] },
    { name: 'Shopping & Others', color: '#8B5CF6', keywords: ['shopping', 'clothes', 'general', 'misc'] },
  ];

  let total = 0;
  for (const p of patterns) {
    if (p.keywords.some((k) => lower.includes(k))) {
      // Assign synthetic proportional slice for visual telemetry display
      const amt = p.name === 'Food & Dining' ? 4500 : p.name === 'Utilities & Bills' ? 3200 : 1800;
      categories.push({ name: p.name, amount: amt, color: p.color });
      total += amt;
    }
  }

  if (categories.length >= 2 && total > 0) {
    return { categories, total };
  }
  return null;
}

interface UserMessageMediaProps {
  imageUrl?: string;
  fileName?: string;
  fileType?: 'image' | 'pdf';
  messageText?: string;
  onLoad?: () => void;
}

/**
 * Renders user media attachment.
 * If .heic or if the image preview is broken (failed to load), displays the file name instead of a broken image box.
 */
function UserMessageMedia({
  imageUrl,
  fileName,
  fileType,
  messageText,
  onLoad,
}: UserMessageMediaProps) {
  const [hasError, setHasError] = useState(false);

  const isPdf = isPdfMedia(fileType, fileName, imageUrl, messageText);
  const isHeic = isHeicMedia(fileName, imageUrl);
  const showFileNameFallback = shouldDisplayFileNameFallback(isHeic, hasError);

  if (isPdf) {
    return (
      <div className="mb-2 p-2.5 px-3 rounded-2xl bg-card text-foreground flex items-center gap-2.5 shadow-2xs max-w-xs text-left">
        <div className="size-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-bold text-foreground truncate max-w-[180px]">
            {fileName || 'Receipt_Document.pdf'}
          </span>
          <span className="text-3xs text-muted-foreground uppercase font-semibold">
            PDF Document
          </span>
        </div>
      </div>
    );
  }

  // If HEIC is detected (browsers cannot preview it natively) or if preview is broken, display file name
  if (showFileNameFallback) {
    return (
      <div className="mb-2 p-2.5 px-3 rounded-2xl bg-card text-foreground flex items-center gap-2.5 shadow-2xs max-w-xs text-left">
        <div className="size-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
          <ImageIcon className="w-4 h-4" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-bold text-foreground truncate max-w-[180px]">
            {fileName || 'Photo_Receipt.heic'}
          </span>
          <span className="text-3xs text-muted-foreground uppercase font-semibold">
            {isHeic ? 'HEIC Photo' : 'Image File'}
          </span>
        </div>
      </div>
    );
  }

  if (imageUrl) {
    return (
      <div className="mb-2 overflow-hidden rounded-2xl bg-muted/40 max-w-xs shadow-xs">
        <img
          src={imageUrl}
          alt={fileName || 'Uploaded receipt'}
          className="max-h-56 w-auto max-w-full rounded-2xl object-contain block"
          loading="lazy"
          onLoad={onLoad}
          onError={() => setHasError(true)}
        />
      </div>
    );
  }

  if (fileName) {
    return (
      <div className="mb-2 p-2.5 px-3 rounded-2xl bg-card text-foreground flex items-center gap-2.5 shadow-2xs max-w-xs text-left">
        <div className="size-8 rounded-xl bg-muted text-muted-foreground flex items-center justify-center shrink-0">
          <ImageIcon className="w-4 h-4" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-xs font-bold text-foreground truncate max-w-[180px]">
            {fileName}
          </span>
          <span className="text-3xs text-muted-foreground uppercase font-semibold">
            Attachment
          </span>
        </div>
      </div>
    );
  }

  return null;
}

export function ChatMessageList({
  messages,
  undoingTxId,
  undoingBatchMsgId,
  savingSingleItemId,
  savingPhotoMsgId,
  allAvailableBorrowers,
  availableCards = [],
  recentTransactions = [],
  onUndoTransaction,
  onUndoMultipleTransactions,
  onUpdatePhotoItem,
  onUpdateAllPhotoItems,
  onSaveSinglePhotoItem,
  onDiscardPhotoItem,
  onConfirmSavePhotoItems,
  onCancelPhotoItems,
  onSelectQuickReply,
  onEditTransaction,
}: ChatMessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const programmaticScrollUntilRef = useRef(0);
  const prevLastUserMsgIdRef = useRef<string | null>(null);
  const hasMountedScrollRef = useRef(false);
  // Locks each message's entrance animation class on first render within this mount
  // so SSE delta updates never restart the slow send animation or replay stale history on reopen.
  const entryAnimationClassByIdRef = useRef<Map<string, string>>(new Map());

  const getEntryAnimationClass = (msg: AIChatMessage): string => {
    const cached = entryAnimationClassByIdRef.current.get(msg.id);
    if (cached !== undefined) return cached;

    const ageMs = typeof msg.createdAtMs === 'number' ? Date.now() - msg.createdAtMs : Infinity;
    const isFreshSend = msg.id !== 'welcome-msg' && ageMs >= -50 && ageMs < 1500;
    const cls = isFreshSend
      ? msg.sender === 'user'
        ? 'motion-chat-send-user'
        : 'motion-chat-enter-assistant'
      : '';
    entryAnimationClassByIdRef.current.set(msg.id, cls);
    return cls;
  };

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (behavior === 'smooth') {
      programmaticScrollUntilRef.current = Date.now() + 800;
    }
    el.scrollTo({
      top: el.scrollHeight,
      behavior,
    });
  };

  // Monitor user scroll so we never hijack when user manually scrolls up to browse history,
  // while never cancelling an in-flight programmatic smooth scroll when a new message was sent.
  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const currentTop = el.scrollTop;
    const scrolledUp = currentTop < lastScrollTopRef.current - 4;
    lastScrollTopRef.current = currentTop;

    const distanceToBottom = el.scrollHeight - currentTop - el.clientHeight;
    if (distanceToBottom < 75) {
      isNearBottomRef.current = true;
      return;
    }

    if (scrolledUp || Date.now() >= programmaticScrollUntilRef.current) {
      isNearBottomRef.current = false;
    }
  };

  useEffect(() => {
    let latestUserMsgId: string | null = null;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].sender === 'user') {
        latestUserMsgId = messages[i].id;
        break;
      }
    }

    const isNewUserMessage =
      Boolean(latestUserMsgId) && latestUserMsgId !== prevLastUserMsgIdRef.current;
    if (latestUserMsgId !== prevLastUserMsgIdRef.current) {
      prevLastUserMsgIdRef.current = latestUserMsgId;
    }

    // Always force-anchor to the bottom whenever the user sends a new message
    // (even if they had previously scrolled up to read earlier messages).
    if (isNewUserMessage) {
      isNearBottomRef.current = true;
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          scrollToBottom('smooth');
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
      };
    }

    if (!hasMountedScrollRef.current) {
      hasMountedScrollRef.current = true;
      scrollToBottom('auto');
      return;
    }

    if (isNearBottomRef.current) {
      const hasActiveStream = messages.some((m) => m.isStreaming);
      const behavior: ScrollBehavior = hasActiveStream ? 'auto' : 'smooth';
      const raf = window.requestAnimationFrame(() => {
        scrollToBottom(behavior);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [messages]);

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      role="log"
      aria-live="polite"
      className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4 overscroll-contain scrollbar-thin scrollbar-thumb-muted-foreground/20 hover:scrollbar-thumb-muted-foreground/30"
    >
      {messages.map((msg) => {
        const isUser = msg.sender === 'user';
        const spendingChart = !isUser && !msg.transaction && !msg.transactions ? tryExtractSpendingBreakdown(msg.text) : null;
        const entryAnimClass = getEntryAnimationClass(msg);

        return (
          <div
            key={msg.id}
            className={`flex flex-col ${entryAnimClass} ${
              isUser ? 'items-end' : 'items-start'
            }`}
          >
            {isUser ? (
              /* User Bubble: Accent-colored, right-aligned */
              <div className="flex flex-col items-end max-w-[85%] ml-auto">
                {/* User Attached Media / PDF / HEIC Preview (Displays file name if HEIC or broken) */}
                {(msg.imageUrl || msg.fileName) && (
                  <UserMessageMedia
                    imageUrl={msg.imageUrl}
                    fileName={msg.fileName}
                    fileType={msg.fileType}
                    messageText={msg.text}
                    onLoad={() => {
                      if (isNearBottomRef.current) {
                        scrollToBottom('smooth');
                      }
                    }}
                  />
                )}
                <div className="rounded-2xl rounded-tr-xs bg-primary text-primary-foreground px-4.5 py-3 text-[15px] font-medium leading-relaxed shadow-card">
                  {msg.text}
                </div>
                <span className="text-xs text-muted-foreground mt-1.5 pr-1 font-medium select-none">
                  {msg.timestamp}
                </span>
              </div>
            ) : (
              /* Assistant Message: Bubble-less text on the panel surface with avatar */
              <div className="flex flex-col items-start w-full">
                <div className="flex items-start gap-3 max-w-full w-full">
                  <div className="size-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-card">
                    <TenviIcon variant="monochrome" className="size-4.5 text-white" />
                  </div>

                  <div className="flex-1 min-w-0">
                    {msg.isStreaming && !msg.text ? (
                      /* Typing indicator (three softly pulsing dots) */
                      <div
                        className="flex items-center gap-2 py-2.5 px-1 text-muted-foreground"
                        aria-label="Tenvi AI is thinking"
                      >
                        <span className="size-2 rounded-full bg-primary/70 animate-bounce [animation-delay:-0.3s]" />
                        <span className="size-2 rounded-full bg-primary/70 animate-bounce [animation-delay:-0.15s]" />
                        <span className="size-2 rounded-full bg-primary/70 animate-bounce" />
                      </div>
                    ) : (
                      <div className="text-[15px] leading-relaxed text-foreground">
                        <MarkdownMessage content={msg.text} isUser={false} />
                        {msg.isStreaming && (
                          <span
                            className="inline-block w-2 h-4 ml-1 bg-emerald-500 animate-pulse rounded-full align-middle"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    )}

                    {/* Inline Spending Summary Chart (Native SVG) */}
                    {spendingChart && (
                      <InlineSpendingChart
                        categories={spendingChart.categories}
                        totalAmount={spendingChart.total}
                      />
                    )}

                    {/* Rich Logged Expense Card */}
                    {msg.transaction && (
                      <SingleTransactionCard
                        transaction={msg.transaction}
                        isUndone={msg.isUndone}
                        isUndoing={undoingTxId === msg.transaction.id}
                        onUndo={() => onUndoTransaction(msg.transaction!.id, msg.id)}
                        onEdit={
                          onEditTransaction
                            ? () =>
                                onEditTransaction(
                                  `${msg.transaction!.kind === 'expense' ? 'Paid' : 'Received'} ${
                                    msg.transaction!.amount
                                  } for ${msg.transaction!.note || 'expense'}`
                                )
                            : undefined
                        }
                      />
                    )}

                    {/* Rich Multi-Day Property Batch Card */}
                    {msg.transactions && msg.transactions.length > 0 && (
                      <MultiTransactionCard
                        transactions={msg.transactions}
                        isUndone={msg.isUndone}
                        isUndoing={undoingBatchMsgId === msg.id}
                        onUndoAll={() =>
                          onUndoMultipleTransactions(
                            msg.transactions!.map((t) => t.id),
                            msg.id
                          )
                        }
                      />
                    )}

                    {/* Rich Photo Review & Parsing Card */}
                    {msg.pendingPhotoItems && (msg.pendingPhotoItems.length > 0 || msg.isSaved) && (
                      <PhotoReviewCard
                        items={msg.pendingPhotoItems}
                        isSaved={msg.isSaved}
                        isSavingAll={savingPhotoMsgId === msg.id}
                        savingSingleId={savingSingleItemId}
                        allAvailableBorrowers={allAvailableBorrowers}
                        availableCards={availableCards}
                        recentTransactions={recentTransactions}
                        onUpdateItem={(itemId, updates) => onUpdatePhotoItem(msg.id, itemId, updates)}
                        onUpdateAllItems={
                          onUpdateAllPhotoItems
                            ? (updates) => onUpdateAllPhotoItems(msg.id, updates)
                            : undefined
                        }
                        onSaveSingle={(item) => onSaveSinglePhotoItem(msg.id, item)}
                        onDiscardSingle={(itemId) => onDiscardPhotoItem(msg.id, itemId)}
                        onSaveAll={() => onConfirmSavePhotoItems(msg.id, msg.pendingPhotoItems!)}
                        onDiscardAll={() => onCancelPhotoItems(msg.id)}
                      />
                    )}

                    {/* Follow-up Interactive Chips */}
                    {msg.quickReplies && msg.quickReplies.length > 0 && !msg.transaction && (
                      <div className="flex flex-wrap gap-2 mt-3.5 pt-1">
                        {msg.quickReplies.slice(0, 4).map((reply, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onSelectQuickReply(reply)}
                            style={{ '--stagger': idx } as React.CSSProperties}
                            className="motion-pop-in motion-surface group min-h-9 inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-semibold bg-card hover:bg-muted/80 shadow-card hover:shadow-lift text-foreground px-3.5 py-2 rounded-full transition-[box-shadow,background-color,transform] duration-(--motion-fast) ease-(--ease-in-out) cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring outline-none"
                          >
                            <span>{reply}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-primary transition-transform duration-(--motion-fast) group-hover:translate-x-0.5 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}

                    <span className="text-xs text-muted-foreground mt-2 block font-medium select-none">
                      {msg.timestamp}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div ref={messagesEndRef} aria-hidden="true" />
    </div>
  );
}

