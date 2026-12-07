'use client';

import React, { useRef, useEffect, useState } from 'react';
import {
  Send,
  Loader2,
  ImagePlus,
  Mic,
  MicOff,
  X,
  Lock,
  FileText,
  ImageIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { isPdfMedia, isHeicMedia, shouldDisplayFileNameFallback } from './mediaUtils';

export interface AttachedFileItem {
  file: File;
  previewUrl: string;
  base64: string;
  mimeType: string;
  isPdf?: boolean;
  isHeic?: boolean;
}

interface ChatComposerProps {
  inputText: string;
  isProcessing: boolean;
  isListening: boolean;
  isSendingPulse?: boolean;
  attachedImage: AttachedFileItem | null;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onInputChange: (value: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSendMessage: () => void;
  onImageSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveImage: () => void;
  onToggleVoiceInput: () => void;
  onStopVoiceInput: () => void;
}

export function ChatComposer({
  inputText,
  isProcessing,
  isListening,
  isSendingPulse = false,
  attachedImage,
  inputRef,
  fileInputRef,
  onInputChange,
  onKeyDown,
  onSendMessage,
  onImageSelect,
  onRemoveImage,
  onToggleVoiceInput,
  onStopVoiceInput,
}: ChatComposerProps) {
  const hasContent = Boolean(inputText.trim() || attachedImage);
  const [previewError, setPreviewError] = useState(false);

  // Reset preview error state whenever a new attachment is chosen
  useEffect(() => {
    setPreviewError(false);
  }, [attachedImage]);

  // Compute file formats using shared mediaUtils
  const isPdf = isPdfMedia(
    attachedImage?.isPdf ? 'pdf' : undefined,
    attachedImage?.file.name,
    attachedImage?.mimeType
  );

  const isHeic = isHeicMedia(
    attachedImage?.file.name,
    attachedImage?.mimeType
  );

  const showFileNameFallback = shouldDisplayFileNameFallback(isHeic, previewError);

  // Auto-resize textarea height
  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onInputChange(e.target.value);
    const target = e.target;
    target.style.height = 'auto';
    // Grow from 1 to 5 lines (~24px to ~120px), then scroll
    target.style.height = `${Math.min(target.scrollHeight, 120)}px`;
  };

  return (
    <div className="p-3.5 bg-card/95 backdrop-blur-md shrink-0">
      {/* Voice Listening Active Indicator Banner */}
      {isListening && (
        <div className="mb-2.5 px-3.5 py-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[13px] flex items-center justify-between animate-in fade-in duration-150 select-none">
          <div className="flex items-center gap-2">
            <span className="relative flex size-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex rounded-full size-2.5 bg-rose-500" />
            </span>
            <span className="font-semibold">
              Listening... speak naturally (e.g. &ldquo;log 2k boundary for limo green today&rdquo;)
            </span>
          </div>
          <button
            type="button"
            onClick={onStopVoiceInput}
            className="text-xs font-bold underline hover:opacity-80 cursor-pointer shrink-0 ml-2"
          >
            Done
          </button>
        </div>
      )}

      {/* Selected Image, PDF, or HEIC Preview Pill */}
      {attachedImage && (
        <div className="mb-2.5 p-2 pr-3 rounded-2xl bg-muted/70 shadow-2xs flex items-center justify-between gap-2.5 max-w-fit animate-in fade-in duration-150">
          <div className="flex items-center gap-2.5 min-w-0">
            {isPdf ? (
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
            ) : showFileNameFallback ? (
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <ImageIcon className="w-4 h-4" />
              </div>
            ) : (
              <img
                src={attachedImage.previewUrl}
                alt={attachedImage.file.name}
                className="w-9 h-9 rounded-xl object-cover shrink-0"
                onError={() => setPreviewError(true)}
              />
            )}
            <div className="flex flex-col min-w-0 text-left">
              <span className="text-[13px] font-semibold text-foreground truncate max-w-[180px]">
                {attachedImage.file.name}
              </span>
              <span className="text-xs text-muted-foreground uppercase font-medium">
                {isPdf
                  ? 'PDF Document'
                  : isHeic
                  ? 'HEIC Photo'
                  : `${Math.max(1, Math.round(attachedImage.file.size / 1024))} KB`}
              </span>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onRemoveImage}
            className="rounded-lg text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
            title="Remove file"
            aria-label="Remove file"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      )}

      {/* Floating Rounded Pill Container */}
      <div
        className={`relative rounded-2xl bg-muted/60 p-2 pl-4 flex items-end gap-2 focus-within:bg-muted/80 focus-within:ring-2 focus-within:ring-primary/25 shadow-card transition-[background-color,box-shadow,transform] duration-(--motion-base) ease-(--ease-out) ${
          isSendingPulse ? 'motion-chat-composer-send' : ''
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,.pdf,.heic,.heif,image/heic,image/heif"
          onChange={onImageSelect}
          className="hidden"
          aria-label="Upload receipt or financial statement (Image or PDF)"
        />

        {/* Auto-growing Textarea */}
        <textarea
          ref={inputRef}
          value={inputText}
          onChange={handleTextareaInput}
          onKeyDown={onKeyDown}
          placeholder={
            isListening
              ? 'Listening to your voice... Speak now...'
              : attachedImage
              ? 'Add note (e.g. "Maya wallet" or "Food expense")...'
              : 'Ask or log income & expenses…'
          }
          rows={1}
          disabled={isProcessing}
          className="flex-1 bg-transparent text-[15px] text-foreground placeholder:text-muted-foreground resize-none outline-none py-2 font-medium max-h-36 leading-relaxed"
          aria-label="Ask Tenvi AI or log an expense"
        />

        {/* Action Buttons inside the pill */}
        <div className="flex items-center gap-1.5 shrink-0 pb-0.5">
          {/* Photo / Receipt Attachment Button */}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => fileInputRef.current?.click()}
            title="Upload receipt / photo"
            aria-label="Upload receipt or photo"
            disabled={isProcessing}
            className="rounded-xl text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-card/80 cursor-pointer transition-colors"
          >
            <ImagePlus className="w-4.5 h-4.5" />
          </Button>

          {/* Voice Input (Microphone) Button */}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onToggleVoiceInput}
            title={isListening ? 'Stop listening' : 'Voice input (Speak to Tenvi)'}
            aria-label={isListening ? 'Stop listening' : 'Voice input (Speak to Tenvi)'}
            disabled={isProcessing}
            className={`rounded-xl transition-colors cursor-pointer ${
              isListening
                ? 'text-rose-600 dark:text-rose-400 bg-rose-500/15 animate-pulse hover:bg-rose-500/25'
                : 'text-muted-foreground hover:text-rose-500 hover:bg-card/80'
            }`}
          >
            {isListening ? <MicOff className="w-4.5 h-4.5" /> : <Mic className="w-4.5 h-4.5" />}
          </Button>

          {/* Send Action Button */}
          <Button
            type="button"
            size="icon-sm"
            onClick={onSendMessage}
            disabled={!hasContent || isProcessing}
            aria-label="Send message"
            className={`motion-surface rounded-xl transition-[background-color,box-shadow,opacity,transform] duration-(--motion-base) ease-(--ease-spring-soft) cursor-pointer ${
              hasContent
                ? 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-card hover:shadow-lift'
                : 'bg-muted text-muted-foreground/50 cursor-not-allowed opacity-60'
            }`}
          >
            {isProcessing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send
                className={`w-4 h-4 transition-transform duration-(--motion-base) ease-(--ease-out) ${
                  isSendingPulse ? 'translate-x-1 -translate-y-1 scale-90 opacity-40' : ''
                }`}
              />
            )}
          </Button>
        </div>
      </div>

      {/* Footer Meta Row */}
      <div className="mt-2 px-1.5 flex items-center justify-between text-xs text-muted-foreground select-none">
        <span className="hidden md:inline font-medium text-muted-foreground/80">
          Enter to send, Shift+Enter for newline
        </span>
        <div className="flex items-center gap-1 ml-auto">
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex items-center gap-1 cursor-default text-muted-foreground/80 hover:text-foreground transition-colors" tabIndex={0}>
                  <Lock className="w-3 h-3" />
                  <span>Private & Encrypted</span>
                </span>
              }
            />
            <TooltipContent side="top" className="text-xs max-w-xs">
              Conversations are processed securely for financial queries and never shared.
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}

