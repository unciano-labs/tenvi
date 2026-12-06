import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  fetchUserFinancialContext,
  buildGeminiChatPrompt,
  processResolvedGeminiTransaction,
  executeFallbackLocalChat,
} from '@/lib/ai/financialContext';
import { retrieveRagFinancialContext } from '@/lib/ai/ragRetriever';
import { getGeminiApiKey, recordGeminiUsage, GEMINI_CANDIDATE_MODELS, withTimeout } from '@/lib/ai/gemini';
import {
  createJsonReplyStreamExtractor,
  simulateStreamText,
} from '@/lib/ai/streamExtractor';
import { isClearlyOffTopic, hasFinancialOrTenviRelevance } from '@/lib/ai/guardrails';
import {
  parsePhotoFinancialItems,
  commitPhotoParsedItems,
  updatePendingPhotoItemsWithUserInput,
} from '@/lib/ai/photoParser';
import { revalidatePath } from 'next/cache';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const supabase = await createClient();

  // 1. Authenticate user
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const { message = '', pendingState = null, history = [], image = null } = body;
  const trimmedMessage = String(message || '').trim();

  if (!trimmedMessage && !image) {
    return NextResponse.json({ error: 'Message or photo is required' }, { status: 400 });
  }

  // 2. Set up SSE stream
  const responseStream = new TransformStream();
  const writer = responseStream.writable.getWriter();
  const encoder = new TextEncoder();

  const sendEvent = async (event: string, data: any) => {
    try {
      const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      await writer.write(encoder.encode(payload));
    } catch (err) {
      console.warn('[Tenvi AI Stream] Write error:', err);
    }
  };

  // 3. Process chat message asynchronously and write to SSE stream
  (async () => {
    try {
      // Fetch live financial context
      const ctx = await fetchUserFinancialContext(supabase, user.id);

      // Handle photo upload via Multimodal Vision
      if (image && image.base64) {
        const photoResult = await parsePhotoFinancialItems({
          image,
          userMessage: trimmedMessage,
          ctx,
          history,
        });

        await simulateStreamText(photoResult.reply, (delta) => {
          sendEvent('delta', { text: delta, chunk: delta });
        }, 12);

        await sendEvent('done', {
          reply: photoResult.reply,
          quickReplies: photoResult.quickReplies,
          pendingPhotoItems: photoResult.items,
          pendingState: {
            ...(pendingState || { missingFields: [], confidence: 0.95 }),
            pendingPhotoItems: photoResult.items,
          },
        });

        await writer.close();
        return;
      }

      // Handle pending photo review confirmation/clarification
      if (pendingState?.pendingPhotoItems && pendingState.pendingPhotoItems.length > 0) {
        const updateRes = updatePendingPhotoItemsWithUserInput({
          items: pendingState.pendingPhotoItems,
          userMessage: trimmedMessage,
          ctx,
        });

        if (updateRes.action === 'commit') {
          const commitRes = await commitPhotoParsedItems({
            supabase,
            userId: user.id,
            items: updateRes.updatedItems,
          });

          revalidatePath('/dashboard');
          revalidatePath('/dashboard/transactions');
          revalidatePath('/dashboard/loans');
          revalidatePath('/dashboard/receivables');

          const parts: string[] = [];
          if (commitRes.summary.expenseCount > 0) {
            parts.push(`• **${commitRes.summary.expenseCount} Expenses** recorded (₱${commitRes.summary.expenseTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })})`);
          }
          if (commitRes.summary.receivableCount > 0) {
            parts.push(`• **${commitRes.summary.receivableCount} Receivables** recorded (₱${commitRes.summary.receivableTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })})`);
          }

          const successReply = `✅ Confirmed and saved **${updateRes.updatedItems.length} items** to your digital ledgers!\n\n${parts.join('\n')}`;

          await simulateStreamText(successReply, (delta) => {
            sendEvent('delta', { text: delta, chunk: delta });
          }, 12);

          await sendEvent('done', {
            reply: successReply,
            quickReplies: ['View Transactions', 'View Receivables'],
            savedSummary: commitRes.summary,
            pendingState: null,
            pendingPhotoItems: null,
          });

          await writer.close();
          return;
        }

        if (updateRes.action === 'cancel') {
          await simulateStreamText(updateRes.reply, (delta) => {
            sendEvent('delta', { text: delta, chunk: delta });
          }, 12);

          await sendEvent('done', {
            reply: updateRes.reply,
            quickReplies: updateRes.quickReplies,
            pendingState: null,
            pendingPhotoItems: null,
          });

          await writer.close();
          return;
        }

        // Action is 'update' (e.g. changed type or set borrower)
        await simulateStreamText(updateRes.reply, (delta) => {
          sendEvent('delta', { text: delta, chunk: delta });
        }, 12);

        await sendEvent('done', {
          reply: updateRes.reply,
          quickReplies: updateRes.quickReplies,
          pendingPhotoItems: updateRes.updatedItems,
          pendingState: {
            ...pendingState,
            pendingPhotoItems: updateRes.updatedItems,
          },
        });

        await writer.close();
        return;
      }

      // Check off-topic guardrails first
      const isOffTopic =
        isClearlyOffTopic(trimmedMessage) ||
        (!pendingState && !hasFinancialOrTenviRelevance(trimmedMessage));

      if (isOffTopic) {
        const deflectionReply =
          'I am **Tenvi AI**, your dedicated personal finance copilot. I am only able to assist with questions about **Tenvi**, your transactions, credit cards, billing cut-offs, loans, receivables, and personal financial management.\n\nHow can I help you manage your finances today?';

        await simulateStreamText(deflectionReply, (delta) => {
          sendEvent('delta', { text: delta, chunk: delta });
        }, 15);

        await sendEvent('done', {
          reply: deflectionReply,
          quickReplies: [
            'Which card is best to swipe today?',
            'How much did I spend this month?',
            'What is my emergency living runway?',
            'Bought food worth 1120, yesterday using cash',
          ],
          pendingState: null,
          transaction: null,
        });

        await writer.close();
        return;
      }

      // Retrieve RAG Historical Context if appropriate
      const ragResult = await retrieveRagFinancialContext({
        supabase,
        userId: user.id,
        message: trimmedMessage,
        ctx,
        history,
      });

      // Try Google Gemini Streaming First
      const apiKey = getGeminiApiKey();
      let geminiSuccess = false;

      if (apiKey) {
        const startTime = Date.now();
        const fullPrompt = buildGeminiChatPrompt(
          ctx,
          trimmedMessage,
          pendingState,
          history,
          ragResult.ragContextText
        );

        try {
          const { GoogleGenAI } = await import('@google/genai');
          const ai = new GoogleGenAI({ apiKey });

          for (const candidate of GEMINI_CANDIDATE_MODELS) {
            try {
              const stream = await withTimeout(
                ai.models.generateContentStream({
                  model: candidate,
                  contents: [{ role: 'user', parts: [{ text: fullPrompt }] }],
                  config: {
                    responseMimeType: 'application/json',
                  },
                }),
                8000,
                `Candidate ${candidate} stream setup timed out after 8s`
              );

              let fullRawText = '';
              const extractor = createJsonReplyStreamExtractor((delta) => {
                sendEvent('delta', { text: delta, chunk: delta });
              });

              for await (const chunk of stream) {
                const chunkText = chunk.text || '';
                fullRawText += chunkText;
                extractor.push(chunkText);
              }

              if (fullRawText) {
                const latencyMs = Date.now() - startTime;
                let parsedResult: any = null;

                try {
                  const cleanedJson = fullRawText
                    .replace(/^```json\s*/i, '')
                    .replace(/\s*```$/i, '')
                    .trim();
                  parsedResult = JSON.parse(cleanedJson);
                } catch (jsonErr) {
                  console.error('[Tenvi AI Stream] Failed to parse JSON:', jsonErr, fullRawText);
                }

                if (parsedResult && parsedResult.intent) {
                  await recordGeminiUsage({
                    userId: user.id,
                    feature: 'ai_chat',
                    model: candidate,
                    inputTokens: Math.round(fullPrompt.length / 4),
                    outputTokens: Math.round(fullRawText.length / 4),
                    status: 'success',
                    latencyMs,
                  });

                  // Handle Transaction Insertion / Asset Clarification via shared deterministic resolver
                  let finalReply = parsedResult.reply || extractor.getReply();
                  let finalQuickReplies: string[] = parsedResult.quickReplies || [];
                  let savedTransaction: any = null;
                  let savedTransactions: any[] | null = null;
                  let updatedPending: any = null;

                  if (
                    parsedResult.intent === 'log_multiple_transactions' ||
                    parsedResult.intent === 'log_transaction' ||
                    (Array.isArray(parsedResult.transactions) && parsedResult.transactions.length > 0)
                  ) {
                    const resolved = await processResolvedGeminiTransaction({
                      parsedResult,
                      message: trimmedMessage,
                      ctx,
                      pendingState,
                      supabase,
                      userId: user.id,
                    });
                    finalReply = resolved.reply;
                    finalQuickReplies = resolved.quickReplies;
                    updatedPending = resolved.pendingState;
                    savedTransaction = resolved.transaction;
                    savedTransactions = resolved.transactions;
                  } else if (!extractor.isDone() && finalReply && extractor.getReply().length < finalReply.length) {
                    const remaining = finalReply.slice(extractor.getReply().length);
                    await simulateStreamText(remaining, (delta) => {
                      sendEvent('delta', { text: delta, chunk: delta });
                    }, 10);
                  }

                  await sendEvent('done', {
                    reply: finalReply,
                    quickReplies: finalQuickReplies,
                    pendingState: updatedPending,
                    transaction: savedTransaction,
                    transactions: savedTransactions,
                  });

                  geminiSuccess = true;
                  break;
                }
              }
            } catch (candErr: any) {
              console.warn(`[Tenvi AI Stream] Candidate ${candidate} failed:`, candErr?.message || candErr);
            }
          }
        } catch (gemErr: any) {
          console.warn('[Tenvi AI Stream] Gemini init error:', gemErr?.message || gemErr);
          await recordGeminiUsage({
            userId: user.id,
            feature: 'ai_chat',
            status: 'error',
            errorMessage: gemErr?.message || 'Gemini stream error',
          });
        }
      }

      // Fallback: Local rule-based parser with simulated word streaming
      if (!geminiSuccess) {
        const localResult = await executeFallbackLocalChat({
          message: trimmedMessage,
          ctx,
          pendingState,
          supabase,
          userId: user.id,
          ragResult,
        });

        await simulateStreamText(localResult.reply, (delta) => {
          sendEvent('delta', { text: delta, chunk: delta });
        }, 15);

        await sendEvent('done', {
          reply: localResult.reply,
          quickReplies: localResult.quickReplies || [],
          pendingState: localResult.pendingState,
          transaction: (localResult as any).transaction || null,
          transactions: (localResult as any).transactions || null,
        });
      }
    } catch (unhandledErr: any) {
      console.error('[Tenvi AI Stream] Unhandled stream error:', unhandledErr);
      await sendEvent('error', {
        message: 'Sorry, I encountered an issue processing your request. Please try again.',
      });
    } finally {
      try {
        await writer.close();
      } catch {}
    }
  })();

  return new Response(responseStream.readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
