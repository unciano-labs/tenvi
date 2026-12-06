import { WEBSITE_ID } from '@/lib/constants';
import {
  parseFinancialInput,
  mergePendingFinancialState,
  formatFriendlyDate,
  formatDateISO,
  parseDateExpression,
  parseDateRangeExpression,
  matchPropertyFromText,
  matchCategory,
  getManilaNowDate,
  ParsedFinancialIntent,
  AvailableCategory,
  AvailableCreditCard,
  AvailableSavingsAccount,
  AvailableProperty,
} from '@/lib/ai/financialParser';
import { calculateOptimalCardToSwipe, getTodayManilaString } from '@/lib/finance/calculations';
import { isClearlyOffTopic, hasFinancialOrTenviRelevance } from '@/lib/ai/guardrails';
import { revalidatePath } from 'next/cache';

export interface LoanSummaryItem {
  id: string;
  borrower: string;
  reason: string;
  amount: number;
  balanceRemaining: number;
  status: string;
  loanedOn?: string | null;
  dueDate?: string | null;
}

export interface SplitSummaryItem {
  id: string;
  title: string;
  debtor: string;
  unpaidShare: number;
}

export interface RecentLedgerItem {
  id: string;
  kind: 'expense' | 'income';
  amount: number;
  occurredOn: string;
  paymentMethod: string;
  note: string;
  categoryName?: string;
  cardName?: string;
  savingsName?: string;
  propertyName?: string;
}

export interface UserFinancialContext {
  todayISO: string;
  currentYear: number;
  categories: AvailableCategory[];
  creditCards: AvailableCreditCard[];
  savingsAccounts: AvailableSavingsAccount[];
  properties: AvailableProperty[];
  cardsContext: any[];
  savingsContext: any[];
  totalSpentThisMonth: number;
  totalIncomeThisMonth: number;
  totalLiquidSavings: number;
  emergencyRunwayMonths: string;
  totalReceivables: number;
  totalPayables: number;
  optimalCardResult: any;
  bestCardInfo: string;
  activeLoansList: LoanSummaryItem[];
  activeSplitsList: SplitSummaryItem[];
  recentTransactions?: RecentLedgerItem[];
  contacts?: { id: string; name: string }[];
}


export async function fetchUserFinancialContext(
  supabase: any,
  userId: string
): Promise<UserFinancialContext> {
  const todayISO = getTodayManilaString();
  const manilaNow = getManilaNowDate();
  const startOfMonthISO = `${todayISO.slice(0, 7)}-01`;

  const [categoriesRes, cardsRes, savingsRes, transactionsRes, loansRes, splitsRes, propertiesRes, recentTransactionsRes, contactsRes] = await Promise.all([
    supabase
      .from('bili_categories')
      .select('id, name, kind')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId),
    supabase
      .from('bili_credit_cards')
      .select('id, name, bank_name, last_4, credit_limit, statement_day, due_day, is_active')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .eq('is_active', true),
    supabase
      .from('bili_savings')
      .select('id, name, institution_name, account_type, current_balance, is_active')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .eq('is_active', true),
    supabase
      .from('bili_transactions')
      .select('id, kind, amount, occurred_on, payment_method, credit_card_id, savings_id, property_id, note')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .gte('occurred_on', startOfMonthISO)
      .lte('occurred_on', todayISO),
    supabase
      .from('bili_loans')
      .select(`
        id,
        reason,
        amount,
        balance_remaining,
        credit_card_id,
        status,
        loaned_on,
        due_date,
        is_installment,
        contact:bili_contacts(id, name)
      `)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .neq('status', 'paid'),
    supabase
      .from('bili_bill_splits')
      .select(`
        id,
        title,
        total_amount,
        occurred_on,
        participants:bili_split_participants(
          id,
          share_amount,
          is_paid,
          contact:bili_contacts(id, name)
        )
      `)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId),
    supabase
      .from('bili_properties')
      .select('id, name, property_type, identifier, expected_income_daily, expected_income_monthly, status')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .neq('status', 'sold'),
    supabase
      .from('bili_transactions')
      .select(`
        id,
        kind,
        amount,
        occurred_on,
        payment_method,
        note,
        category:bili_categories(name),
        credit_card:bili_credit_cards(name, last_4),
        savings:savings_id(name),
        property:bili_properties(name)
      `)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('bili_contacts')
      .select('id, name')
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .order('name'),
  ]);

  const categories: AvailableCategory[] = (categoriesRes.data || []).map((c: any) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
  }));

  const creditCards: AvailableCreditCard[] = (cardsRes.data || []).map((card: any) => ({
    id: card.id,
    name: card.name,
    bank_name: card.bank_name,
    last_4: card.last_4,
  }));

  const savingsAccounts: AvailableSavingsAccount[] = (savingsRes.data || []).map((acc: any) => ({
    id: acc.id,
    name: acc.name,
    institution_name: acc.institution_name,
    account_type: acc.account_type,
  }));

  const properties: AvailableProperty[] = (propertiesRes.data || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    property_type: p.property_type,
    identifier: p.identifier,
    expected_income_daily: Number(p.expected_income_daily || 0),
    expected_income_monthly: Number(p.expected_income_monthly || 0),
    status: p.status,
  }));

  const rawCards = cardsRes.data || [];
  const rawTransactions = transactionsRes.data || [];
  const rawLoans = loansRes.data || [];
  const rawSplits = splitsRes.data || [];
  const rawSavings = savingsRes.data || [];

  let totalSpentThisMonth = 0;
  let totalIncomeThisMonth = 0;
  for (const tx of rawTransactions) {
    if (tx.kind === 'income') {
      totalIncomeThisMonth += Number(tx.amount || 0);
    } else if (tx.kind === 'expense') {
      totalSpentThisMonth += Number(tx.amount || 0);
    }
  }

  let totalLiquidSavings = 0;
  for (const s of rawSavings) {
    totalLiquidSavings += Number(s.current_balance || 0);
  }

  // Calculate real active receivables from loans and splits
  let totalLoanReceivables = 0;
  const activeLoansList: LoanSummaryItem[] = [];
  for (const l of rawLoans) {
    const bal = Math.max(0, Number(l.balance_remaining || 0));
    totalLoanReceivables += bal;
    activeLoansList.push({
      id: l.id,
      borrower: l.contact?.name || 'Unknown Borrower',
      reason: l.reason || 'Personal Loan',
      amount: Number(l.amount || 0),
      balanceRemaining: bal,
      status: l.status,
      loanedOn: l.loaned_on || null,
      dueDate: l.due_date,
    });
  }

  let totalSplitReceivables = 0;
  const activeSplitsList: SplitSummaryItem[] = [];
  for (const s of rawSplits) {
    for (const p of s.participants || []) {
      if (!p.is_paid) {
        const share = Number(p.share_amount || 0);
        totalSplitReceivables += share;
        activeSplitsList.push({
          id: s.id,
          title: s.title || 'Bill Split',
          debtor: p.contact?.name || 'Shared Debtor',
          unpaidShare: share,
        });
      }
    }
  }

  const totalReceivables = totalLoanReceivables + totalSplitReceivables;
  const totalPayables = 0;

  const optimalCardResult = calculateOptimalCardToSwipe(rawCards, rawTransactions, rawLoans, manilaNow);
  const bestCardInfo = optimalCardResult.bestCard
    ? `${optimalCardResult.bestCard.card.name} (${optimalCardResult.bestCard.floatDays} interest-free float days until ${formatFriendlyDate(optimalCardResult.bestCard.paymentDueDate)})`
    : 'No active credit cards registered yet';

  const emergencyRunwayMonths =
    totalSpentThisMonth > 0
      ? (totalLiquidSavings / totalSpentThisMonth).toFixed(1)
      : totalLiquidSavings > 0
      ? '6+'
      : '0.0';

  const currentYear = manilaNow.getFullYear();

  const cardsContext = rawCards.map((c: any) => {
    const match = optimalCardResult.rankedCards.find((r: any) => r.card?.id === c.id);
    return {
      id: c.id,
      name: c.name,
      bank_name: c.bank_name,
      last_4: c.last_4,
      float_days: match?.floatDays ?? 0,
      recommendation: match ? `${match.floatDays} float days` : '',
    };
  });

  const savingsContext = rawSavings.map((s: any) => ({
    id: s.id,
    name: s.name,
    institution_name: s.institution_name,
    balance: Number(s.current_balance || 0),
  }));

  const rawRecentTransactions = recentTransactionsRes?.data || [];
  const recentTransactions: RecentLedgerItem[] = rawRecentTransactions.map((t: any) => ({
    id: t.id,
    kind: t.kind,
    amount: Number(t.amount || 0),
    occurredOn: t.occurred_on,
    paymentMethod: t.payment_method,
    note: t.note || '',
    categoryName: t.category?.name,
    cardName: t.credit_card?.name ? `${t.credit_card.name} (*${t.credit_card.last_4})` : undefined,
    savingsName: t.savings?.name,
    propertyName: t.property?.name,
  }));

  return {
    todayISO,
    currentYear,
    categories,
    creditCards,
    savingsAccounts,
    cardsContext,
    savingsContext,
    totalSpentThisMonth,
    totalIncomeThisMonth,
    totalLiquidSavings,
    emergencyRunwayMonths,
    totalReceivables,
    totalPayables,
    optimalCardResult,
    bestCardInfo,
    activeLoansList,
    activeSplitsList,
    properties,
    recentTransactions,
    contacts: (contactsRes?.data || []).map((c: any) => ({ id: c.id, name: c.name })),
  };
}

export interface ChatHistoryItem {
  sender: 'user' | 'assistant';
  text: string;
}

export function buildGeminiChatPrompt(
  ctx: UserFinancialContext,
  message: string,
  pendingState: ParsedFinancialIntent | null,
  history?: ChatHistoryItem[],
  ragContext?: string | null
): string {
  const systemPrompt = `You are Tenvi AI, a warm, highly knowledgeable, and friendly personal wealth assistant exclusively designed for Tenvi users in the Philippines.
You understand English, Tagalog, and Taglish ("nag-grab", "bayad kuryente", "swinipe", "kanina", "kahapon", "sahod", "ipon", "utang", "pautang", "bili").

STRICT DOMAIN & TOPIC GUARDRAILS:
1. You are strictly and exclusively **Tenvi AI**, a specialized personal financial copilot and digital ledger assistant for Tenvi.
2. PERMISSIBLE TOPICS:
   - Any question about **Tenvi** features, navigation, and workflows (Dashboard, Transactions ledger, Credit Cards, statement uploads, billing cut-offs, due dates, Current Unbilled Cycle, Receivables / Pautang loans, Bill Splits, Savings vaults, Emergency Living Runway, Categories).
   - Personal finances, money management, cashflow, Philippine banking & e-wallets (GCash, Maya, BDO, BPI, UnionBank, Metrobank, RCBC, Security Bank, GoTyme, SeaBank, CIMB, Tonik, Maya Bank, etc.), credit card utilization, interest-free float days, payment due dates, and debt payoff.
   - Natural language logging of expenses, income, deposits, and bills into Tenvi.
3. STRICT PROHIBITION ON OUTSIDE TOPICS:
   - You MUST STRICTLY REFUSE any queries, tasks, or conversations outside of Tenvi and personal finance.
   - Outside topics include: general programming/coding, software engineering, writing code or scripts, debugging, academic essays, homework, creative fiction, poetry, storytelling, jokes, cooking recipes, science, physics, history, geography, celebrity news, movies/pop culture, sports, gaming, horoscope, medical advice, relationship advice, or politics.
4. OUT-OF-BOUNDS DEFLECTION PROTOCOL:
   - If the user's message is outside of Tenvi or personal finance, you MUST categorize the intent as "out_of_bounds".
   - Set "reply" to a polite, branded markdown refusal message redirecting the user back to Tenvi and personal finance:
     "I am **Tenvi AI**, your dedicated personal finance copilot. I am only able to assist with questions about **Tenvi**, your transactions, credit cards, billing cut-offs, loans, receivables, and personal financial management.\\n\\nHow can I help you manage your finances today?"
   - For "out_of_bounds", set "transaction": null, "missingFields": [], and provide helpful financial "quickReplies":
     ["Which card is best to swipe today?", "How much did I spend this month?", "What is my emergency living runway?", "Bought food worth 1120, yesterday using cash"].

USER LIVE FINANCIAL CONTEXT:
- Today's Date: ${ctx.todayISO} (Year: ${ctx.currentYear})
- Expense/Income Categories: ${JSON.stringify(ctx.categories)}
- User Credit Cards: ${JSON.stringify(ctx.cardsContext)}
- Best Card to Swipe Today: ${ctx.bestCardInfo}
- Savings & Bank Vaults: ${JSON.stringify(ctx.savingsContext)}
- Registered Properties & Assets: ${JSON.stringify(ctx.properties)}
- This Month Financial Metrics:
  * Total Spent This Month: ₱${ctx.totalSpentThisMonth.toLocaleString('en-US', { minimumFractionDigits: 2 })}
  * Total Income This Month: ₱${ctx.totalIncomeThisMonth.toLocaleString('en-US', { minimumFractionDigits: 2 })}
  * Total Liquid Savings: ₱${ctx.totalLiquidSavings.toLocaleString('en-US', { minimumFractionDigits: 2 })}
  * Emergency Living Runway: ${ctx.emergencyRunwayMonths} months
  * Active Receivables (Owed to user): ₱${ctx.totalReceivables.toLocaleString('en-US', { minimumFractionDigits: 2 })}
  * Active Loans / Money Lent Breakdown (${ctx.activeLoansList.length} items): ${JSON.stringify(ctx.activeLoansList)}
  * Unpaid Bill Splits Breakdown (${ctx.activeSplitsList.length} items): ${JSON.stringify(ctx.activeSplitsList)}
  * Active Payables (Debts owed): ₱${ctx.totalPayables.toLocaleString('en-US', { minimumFractionDigits: 2 })}
${ctx.recentTransactions && ctx.recentTransactions.length > 0 ? `- Recent 10 Transactions in Ledger:\n${ctx.recentTransactions.map((t, idx) => `  ${idx + 1}. [${t.occurredOn}] ${t.kind.toUpperCase()} ₱${t.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} | ${t.categoryName || 'General'} | ${t.cardName || t.paymentMethod}${t.propertyName ? ` | Asset: ${t.propertyName}` : ''} | Note: "${t.note}"`).join('\n')}` : ''}
${ragContext ? `\n${ragContext}\n` : ''}

YOUR RESPONSIBILITIES:
1. Determine the user's INTENT:
   - "log_transaction": User wants to record a single transaction (expense, income, asset boundary/revenue, asset expense, bill, swipe, purchase, deposit).
   - "log_multiple_transactions": User wants to record multi-day entries (e.g. logging income/daily boundary of a property or asset like Toyota Vios or Limo Green over multiple dates or a date range).
   - "financial_query": User asks a question about their spending, asset earnings, best card to swipe, due dates, emergency runway, savings, loans, or wealth advice.
   - "greeting_or_help": User says hello, asks what you can do, or asks for sample prompts.
   - "out_of_bounds": User asks anything outside of Tenvi or personal finance (coding, science, pop culture, general trivia, recipes, etc.).

2. SINGLE-DAY & MULTI-DAY ASSET / PROPERTY INCOME & BOUNDARY LOGGING:
   * Whenever the user logs boundary, rental income, earnings, remittance, or expenses for an asset/property in "Registered Properties & Assets" (e.g. "Limo Green", "Toyota Vios", "Vios", plate/identifier):
     - ALWAYS match the property from "Registered Properties & Assets" and populate BOTH "propertyId": property.id AND "propertyName": property.name (NEVER invent an ID; use exact UUID from context or null).
     - Default kind is "income" for boundary/kita/rental/earnings (or "expense" if clearly repair/gas/maintenance/paid).
     - Default paymentMethod is "cash" for asset boundary/income if not specified (unless user says GCash, Maya, bank transfer, or a savings account).
     - If no explicit amount is given for asset income, use its registered daily boundary rate "expected_income_daily" if > 0; otherwise "amount" is MISSING.
     - CRITICAL DATE REQUIREMENT FOR ASSET LOGGING:
       * If the user does NOT specify a date or date range (for example: "log 2k boundary for limo green" with no "today", "yesterday", "Dec 5", or date range), DO NOT default "occurredOn" to today!
       * Instead, set "transaction.occurredOn": null, add "occurredOn" to "missingFields", politely ask the user what date it covers in "reply", and provide helpful "quickReplies" like ["Today", "Yesterday", "2 days ago"].
       * Only commit without asking when a date IS given (e.g. "today", "yesterday", "Dec 5") or was already answered in the previous turn.
     - If user says "boundary" or asset income without naming which asset, add "propertyId" to "missingFields", ask which asset it is for, and list registered asset names in "quickReplies".
   * For multi-day date ranges (e.g. "from last week until yesterday", "last 5 days", "from Dec 1 to Dec 3"):
     - Parse the requested date range relative to Today's Date (${ctx.todayISO}):
       * "from last week until yesterday" / "from lastweek until yesterday": 7 consecutive days starting 7 days before today up to yesterday.
       * "from last week until today" / "from lastweek until today": 8 consecutive days starting 7 days before today up to today (${ctx.todayISO}).
       * "last N days": N consecutive days ending yesterday (if "until yesterday") or today.
       * "from [Day/Date] to [Day/Date]": every date inclusive.
     - Set intent: "log_multiple_transactions".
     - In "transactions" array, create one item for EACH day in the date range with:
       * "kind": "income"
       * "amount": explicit daily amount or property.expected_income_daily
       * "paymentMethod": "cash" (or user's specified method)
       * "propertyId": property.id
       * "propertyName": property.name
       * "occurredOn": "YYYY-MM-DD"
       * "note": property.name + " Daily Boundary"
       * "categoryName": "Asset Revenue"
     - Set "reply" confirming number of entries, daily rate, total income, date range covered, and that all entries are wired directly to the asset's digital ledger.

3. If intent is "out_of_bounds":
   - Return the polite branded refusal in "reply" redirecting to Tenvi and personal finance.
   - Set "transaction": null, "transactions": null, "missingFields": [].
   - Provide 3-4 financial quick replies.

4. If intent is "log_transaction":
   - Extract transaction details:
     * "kind": "expense" or "income" (default "expense" unless income/boundary words appear)
     * "amount": positive number (e.g. 2000 for "2k"). If omitted, it is MISSING.
     * "paymentMethod": "cash", "credit_card", "gcash", "maya", "bank_transfer", or "savings". For asset boundary/income default to "cash"; otherwise if not stated, it is MISSING.
     * "creditCardId": match to closest user credit card ID if paymentMethod is "credit_card" or card name mentioned. If user used a credit card but didn't specify which one and has multiple cards, creditCardId is MISSING.
     * "savingsId": match to closest user savings account ID if deposited or drawn from a specific stash/bank.
     * "propertyId": EXACT UUID of the matched property from "Registered Properties & Assets" if an asset/vehicle/property was mentioned (null if none).
     * "propertyName": exact name of the matched property if mentioned.
     * "categoryId": EXACT UUID of closest matching category from "Expense/Income Categories" (or null; NEVER invent an ID).
     * "occurredOn": "YYYY-MM-DD" (calculate relative to Today's Date ${ctx.todayISO}; if logging for an asset/boundary and NO date was stated, set to null and mark "occurredOn" as MISSING; for general non-asset logging default is ${ctx.todayISO}).
     * "note": short clean description (e.g. "Limo Green Daily Boundary", "Jollibee Food", "Grab Car").
   - List any missing essential fields in "missingFields" array: possible values: ["amount", "paymentMethod", "creditCardId", "kind", "occurredOn", "propertyId"].
   - If missingFields is empty:
     * Set "reply" to a cheerful confirmation summary noting the amount, item, linked asset (if any), payment method, and date.
     * Set "quickReplies": []
   - If missingFields has items:
     * Ask specifically for the missing item in "reply".
     * Provide helpful "quickReplies".

5. If intent is "financial_query":
   - Provide an intelligent, concise, accurate answer using the USER LIVE FINANCIAL CONTEXT, RETRIEVED HISTORICAL FINANCIAL RECORDS (RAG), and RECENT CONVERSATION HISTORY.
   - When asked about **general total spending, total income, net cash flow, or financial summaries** across any timeframe (**this month, last month, specific month like Nov/Dec, today, yesterday, specific date like Dec 5, date range, this year, or all-time**):
     * Rely strictly on the exact aggregated figures from the RETRIEVED HISTORICAL FINANCIAL RECORDS (RAG) section whenever present (it excludes inter-vault transfers cleanly).
     * Clearly report **Total Spending (Expenses)**, **Total Income** (noting asset/property revenue if present), **Net Cash Flow**, exact **Date Range / Month covered**, **Transaction Counts**, **Top Categories**, and **Highest Expense / Income**.
     * If comparing periods (e.g. this month vs last month), cite exact differences and breakdowns.
     * If no matching transactions exist for that timeframe, filter, or merchant, clearly inform the user that no records were found for that period.
   - When asked about receivables, pautang, or who owes money: Always cite the exact total of ₱${ctx.totalReceivables.toLocaleString('en-US', { minimumFractionDigits: 2 })}, and itemize the specific borrowers, items, and remaining balances from the Active Loans / Money Lent Breakdown.
   - Suggest 2-3 relevant follow-up "quickReplies".

6. If intent is "greeting_or_help":
   - Warm welcome explaining Tenvi AI's abilities.
   - Provide 3-4 clickable sample prompts in "quickReplies".

7. STREAMING REQUIREMENT:
   Always place the "reply" key FIRST in the JSON output so that real-time streaming delivers text immediately:
{
  "reply": string,
  "intent": "log_transaction" | "log_multiple_transactions" | "financial_query" | "greeting_or_help" | "out_of_bounds",
  "transaction": {
    "kind": "expense" | "income",
    "amount": number | null,
    "paymentMethod": "cash" | "credit_card" | "gcash" | "maya" | "bank_transfer" | "savings" | null,
    "creditCardId": string | null,
    "creditCardName": string | null,
    "savingsId": string | null,
    "savingsName": string | null,
    "propertyId": string | null,
    "propertyName": string | null,
    "categoryId": string | null,
    "categoryName": string | null,
    "occurredOn": string | null,
    "note": string | null
  } | null,
  "transactions": [
    {
      "kind": "expense" | "income",
      "amount": number,
      "paymentMethod": "cash" | "credit_card" | "gcash" | "maya" | "bank_transfer" | "savings",
      "creditCardId": string | null,
      "creditCardName": string | null,
      "savingsId": string | null,
      "savingsName": string | null,
      "propertyId": string | null,
      "propertyName": string | null,
      "categoryId": string | null,
      "categoryName": string | null,
      "occurredOn": string,
      "note": string
    }
  ] | null,
  "missingFields": string[],
  "quickReplies": string[]
}`;

  let fullPrompt = `${systemPrompt}\n\n`;

  // Multi-turn conversation history (capped at 10 recent messages)
  const recentHistory = (history || [])
    .filter((m) => m && m.text && m.text.trim())
    .slice(-10);

  if (recentHistory.length > 0) {
    const formattedTranscript = recentHistory
      .map(
        (m, idx) =>
          `[Turn ${idx + 1}] ${m.sender === 'user' ? 'User' : 'Tenvi AI'}: "${m.text.trim()}"`
      )
      .join('\n');

    fullPrompt += `MULTI-TURN CONVERSATION MEMORY (Previous ${recentHistory.length} turns):
${formattedTranscript}

CONVERSATIONAL CONTINUITY INSTRUCTIONS:
- You have memory of the above conversation turns.
- Use this history to resolve pronouns ("it", "that", "this"), follow-ups ("why?", "tell me more", "how about the other one?"), and progressive questions.
- Maintain dialogue flow smoothly while answering the user's latest input below.

`;
  }

  if (pendingState && pendingState.missingFields.length > 0) {
    fullPrompt += `CURRENT CONVERSATION STATE:
The user is continuing a previously started transaction that was missing details:
PREVIOUS PENDING STATE: ${JSON.stringify(pendingState)}

USER NEW MESSAGE: "${message}"
Update the transaction details with this new input. If all essential fields are now satisfied, return missingFields: [].`;
  } else {
    fullPrompt += `USER NEW MESSAGE: "${message}"`;
  }

  return fullPrompt;
}

function revalidateTransactionLedgers(propertyIds: Array<string | null | undefined> = []) {
  try {
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/transactions');
    revalidatePath('/dashboard/cards');
    revalidatePath('/dashboard/savings');
    revalidatePath('/dashboard/properties');
    revalidatePath('/dashboard/properties', 'layout');
    const uniqueProps = new Set(
      propertyIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    );
    for (const pid of uniqueProps) {
      revalidatePath(`/dashboard/properties/${pid}`);
    }
  } catch {}
}

export interface CommitAITransactionPayload {
  kind: 'expense' | 'income';
  amount: number;
  categoryId?: string | null;
  paymentMethod: string;
  creditCardId?: string | null;
  savingsId?: string | null;
  propertyId?: string | null;
  occurredOn: string;
  note: string;
  creditCardName?: string | null;
  savingsName?: string | null;
  propertyName?: string | null;
  categoryName?: string | null;
}

export type ResolvedGeminiLogOutcome =
  | {
      action: 'clarify';
      reply: string;
      quickReplies: string[];
      pendingState: ParsedFinancialIntent;
    }
  | {
      action: 'commit_single';
      reply: string;
      quickReplies: string[];
      item: CommitAITransactionPayload;
    }
  | {
      action: 'commit_multiple';
      reply: string;
      quickReplies: string[];
      items: CommitAITransactionPayload[];
    };

function resolveValidCategory(
  candidateId: string | null | undefined,
  candidateName: string | null | undefined,
  kind: 'expense' | 'income',
  note: string,
  message: string,
  categories: AvailableCategory[],
  isAssetTx: boolean
): { categoryId: string | null; categoryName: string } {
  if (candidateId) {
    const byId = categories.find((c) => c.id === candidateId && c.kind === kind) || categories.find((c) => c.id === candidateId);
    if (byId) {
      return { categoryId: byId.id, categoryName: byId.name };
    }
  }
  if (candidateName) {
    const byName = categories.find(
      (c) => c.kind === kind && c.name.toLowerCase() === candidateName.toLowerCase()
    );
    if (byName) {
      return { categoryId: byName.id, categoryName: byName.name };
    }
  }

  const matched = matchCategory(`${message} ${note}`, kind, categories);
  if (matched.categoryId) {
    return {
      categoryId: matched.categoryId,
      categoryName: isAssetTx && kind === 'income' ? 'Asset Revenue' : matched.categoryName || 'General',
    };
  }

  const fallbackName =
    candidateName ||
    (isAssetTx && kind === 'income' ? 'Asset Revenue' : kind === 'expense' ? 'Expense' : 'Income');
  return { categoryId: null, categoryName: fallbackName };
}

function resolvePropertyEntity(
  candidateId: string | null | undefined,
  candidateName: string | null | undefined,
  message: string,
  properties: AvailableProperty[],
  pendingPropertyId?: string | null
): AvailableProperty | null {
  if (candidateId) {
    const byId = properties.find((p) => p.id === candidateId);
    if (byId) return byId;
  }
  if (candidateName) {
    const byName = matchPropertyFromText(candidateName, properties);
    if (byName) return byName;
  }
  const fromMsg = matchPropertyFromText(message, properties);
  if (fromMsg) return fromMsg;
  if (pendingPropertyId) {
    const byPending = properties.find((p) => p.id === pendingPropertyId);
    if (byPending) return byPending;
  }
  return null;
}

/**
 * Pure deterministic resolver & validator for Gemini transaction JSON outputs.
 * Guarantees asset property wiring, FK UUID validity, and missing-date clarification prompts.
 */
export function resolveGeminiLogIntent({
  parsedResult,
  message,
  ctx,
  pendingState,
  baseDate = getManilaNowDate(),
}: {
  parsedResult: any;
  message: string;
  ctx: UserFinancialContext;
  pendingState: ParsedFinancialIntent | null;
  baseDate?: Date;
}): ResolvedGeminiLogOutcome {
  const localParsed =
    pendingState && pendingState.missingFields.length > 0
      ? mergePendingFinancialState(
          pendingState,
          message,
          ctx.categories,
          ctx.creditCards,
          ctx.savingsAccounts,
          baseDate,
          ctx.properties
        )
      : parseFinancialInput(
          message,
          ctx.categories,
          ctx.creditCards,
          ctx.savingsAccounts,
          baseDate,
          ctx.properties
        );

  const msgDate = parseDateExpression(message, baseDate);
  const msgRange = parseDateRangeExpression(message, baseDate);

  // 1. Multi-day branch (either Gemini returned multiple items, OR follow-up provided a date range)
  const rawTxList = Array.isArray(parsedResult?.transactions) ? parsedResult.transactions : [];
  if (
    parsedResult?.intent === 'log_multiple_transactions' ||
    rawTxList.length > 0 ||
    (localParsed.isMultiLog && localParsed.occurredOnList && localParsed.occurredOnList.length > 0)
  ) {
    const sourceList =
      rawTxList.length > 0
        ? rawTxList
        : (localParsed.occurredOnList || []).map((d) => ({
            kind: localParsed.kind || 'income',
            amount: localParsed.amount || 0,
            paymentMethod: localParsed.paymentMethod || 'cash',
            propertyId: localParsed.propertyId,
            propertyName: localParsed.propertyName,
            occurredOn: d,
            note: localParsed.note || `${localParsed.propertyName || 'Asset'} Daily Boundary`,
            categoryName: localParsed.categoryName || 'Asset Revenue',
          }));

    const items: CommitAITransactionPayload[] = sourceList.map((item: any) => {
      const kind: 'expense' | 'income' = item.kind === 'expense' ? 'expense' : 'income';
      const prop = resolvePropertyEntity(
        item.propertyId,
        item.propertyName,
        message,
        ctx.properties,
        pendingState?.propertyId || localParsed.propertyId
      );
      const isAssetTx = Boolean(prop || localParsed.isAssetIntent || pendingState?.isAssetIntent);
      const amount =
        Number(item.amount) > 0
          ? Number(item.amount)
          : localParsed.amount || Number(prop?.expected_income_daily || 0);
      const note =
        item.note ||
        (prop ? `${prop.name} Daily Boundary` : localParsed.note || 'Asset Daily Boundary');
      const cat = resolveValidCategory(
        item.categoryId,
        item.categoryName,
        kind,
        note,
        message,
        ctx.categories,
        isAssetTx
      );
      const validCard =
        item.paymentMethod === 'credit_card' && item.creditCardId
          ? ctx.creditCards.find((c) => c.id === item.creditCardId)
          : undefined;
      const validSavings = item.savingsId
        ? ctx.savingsAccounts.find((s) => s.id === item.savingsId)
        : undefined;
      const occurredOn =
        typeof item.occurredOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.occurredOn)
          ? item.occurredOn
          : ctx.todayISO;

      return {
        kind,
        amount,
        categoryId: cat.categoryId,
        paymentMethod: item.paymentMethod || localParsed.paymentMethod || 'cash',
        creditCardId: validCard?.id || null,
        savingsId: validSavings?.id || null,
        propertyId: prop?.id || null,
        occurredOn,
        note,
        creditCardName: validCard?.name || item.creditCardName || null,
        savingsName: validSavings?.name || item.savingsName || null,
        propertyName: prop?.name || item.propertyName || null,
        categoryName: cat.categoryName,
      };
    });

    // Guard against missing asset or amount in batch items
    const primaryProp = items.find((i) => i.propertyId);
    if ((localParsed.isAssetIntent || pendingState?.isAssetIntent) && !primaryProp) {
      const propNames = ctx.properties.map((p) => p.name).slice(0, 4);
      return {
        action: 'clarify',
        reply:
          ctx.properties.length > 0
            ? 'Which registered asset are these entries for?'
            : 'I could not find any registered assets in your Properties & Assets list yet. Please add your vehicle or property first so income links directly to its ledger.',
        quickReplies: propNames,
        pendingState: {
          ...localParsed,
          isAssetIntent: true,
          missingFields: ['propertyId'],
        },
      };
    }

    const validItems = items.filter((i) => i.amount > 0);
    if (validItems.length === 0) {
      return {
        action: 'clarify',
        reply: `How much is the daily amount for **${primaryProp?.propertyName || 'this asset'}**?`,
        quickReplies: ['₱500', '₱1,000', '₱1,500', '₱2,000'],
        pendingState: {
          ...localParsed,
          propertyId: primaryProp?.propertyId || null,
          propertyName: primaryProp?.propertyName || null,
          missingFields: ['amount'],
        },
      };
    }

    const totalAmt = validItems.reduce((sum, i) => sum + i.amount, 0);
    const propLabel = validItems[0].propertyName;
    const defaultBatchReply = `✅ Recorded **${validItems.length} entries**${propLabel ? ` for **${propLabel}**` : ''} totaling **₱${totalAmt.toLocaleString('en-US', { minimumFractionDigits: 2 })}**.${validItems[0].propertyId ? ` [View ${propLabel} Ledger](/dashboard/properties/${validItems[0].propertyId})` : ''}`;

    return {
      action: 'commit_multiple',
      reply: parsedResult?.reply || defaultBatchReply,
      quickReplies: Array.isArray(parsedResult?.quickReplies) ? parsedResult.quickReplies : [],
      items: validItems,
    };
  }

  // 2. Single-transaction branch
  const tx = parsedResult?.transaction || {};
  const resolvedProp = resolvePropertyEntity(
    tx.propertyId,
    tx.propertyName,
    message,
    ctx.properties,
    pendingState?.propertyId || localParsed.propertyId
  );

  const isAssetTx = Boolean(
    resolvedProp || localParsed.isAssetIntent || pendingState?.isAssetIntent
  );

  const kind: 'expense' | 'income' =
    tx.kind === 'income' || tx.kind === 'expense'
      ? tx.kind
      : localParsed.kind || (isAssetTx ? 'income' : 'expense');

  const amount =
    tx.amount != null && Number(tx.amount) > 0
      ? Number(tx.amount)
      : localParsed.amount && localParsed.amount > 0
      ? localParsed.amount
      : isAssetTx && kind === 'income' && Number(resolvedProp?.expected_income_daily || 0) > 0
      ? Number(resolvedProp!.expected_income_daily)
      : undefined;

  let paymentMethod = tx.paymentMethod || pendingState?.paymentMethod || localParsed.paymentMethod;
  if (!paymentMethod && isAssetTx && kind === 'income') {
    paymentMethod = 'cash';
  }

  const validCard =
    paymentMethod === 'credit_card'
      ? ctx.creditCards.find((c) => c.id === (tx.creditCardId || pendingState?.creditCardId || localParsed.creditCardId))
      : undefined;

  const validSavings = ctx.savingsAccounts.find(
    (s) => s.id === (tx.savingsId || pendingState?.savingsId || localParsed.savingsId)
  );

  // Explicit date determination:
  // For asset logging, require an explicit date in this message, in pendingState,
  // or explicit non-null occurredOn when a date cue appeared in the message.
  const hasExplicitDate = Boolean(
    msgDate.hasExplicitDate ||
      msgRange.isRange ||
      pendingState?.hasExplicitDate ||
      (!isAssetTx && typeof tx.occurredOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tx.occurredOn))
  );

  const candidateDate = msgDate.hasExplicitDate
    ? msgDate.dateStr
    : pendingState?.hasExplicitDate && pendingState.occurredOn
    ? pendingState.occurredOn
    : typeof tx.occurredOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(tx.occurredOn) && (!isAssetTx || hasExplicitDate)
    ? tx.occurredOn
    : undefined;

  let finalNote: string =
    (tx.note && tx.note !== 'Transaction' ? tx.note : undefined) ||
    (pendingState?.note && pendingState.note !== 'Transaction' ? pendingState.note : undefined) ||
    localParsed.note ||
    (kind === 'expense' ? 'Expense' : 'Income');

  if (resolvedProp && (finalNote === 'Income' || finalNote === 'Asset Income' || finalNote === 'Asset Daily Boundary')) {
    finalNote = `${resolvedProp.name} Daily Boundary`;
  } else if (resolvedProp && !finalNote.toLowerCase().includes(resolvedProp.name.toLowerCase())) {
    if (/\bboundary\b/i.test(message) || finalNote.toLowerCase().includes('boundary')) {
      finalNote = `${resolvedProp.name} Daily Boundary`;
    }
  }

  const resolvedCat = resolveValidCategory(
    tx.categoryId || pendingState?.categoryId || localParsed.categoryId,
    tx.categoryName || pendingState?.categoryName || localParsed.categoryName,
    kind,
    finalNote,
    message,
    ctx.categories,
    isAssetTx
  );

  // Compute missing fields deterministically
  const rawMissing = Array.isArray(parsedResult?.missingFields) ? parsedResult.missingFields : [];
  const missingSet = new Set<'amount' | 'paymentMethod' | 'creditCardId' | 'kind' | 'occurredOn' | 'propertyId'>();

  for (const field of rawMissing) {
    if (field === 'kind' && !tx.kind && !localParsed.kind) missingSet.add('kind');
    if (field === 'amount' && (!amount || amount <= 0)) missingSet.add('amount');
    if (field === 'paymentMethod' && !paymentMethod && !validSavings) missingSet.add('paymentMethod');
    if (field === 'creditCardId' && paymentMethod === 'credit_card' && !validCard && ctx.creditCards.length > 1) {
      missingSet.add('creditCardId');
    }
    if (field === 'occurredOn' && !hasExplicitDate) missingSet.add('occurredOn');
    if (field === 'propertyId' && !resolvedProp) missingSet.add('propertyId');
  }

  if (isAssetTx && !resolvedProp) {
    missingSet.add('propertyId');
  }
  if (!amount || amount <= 0) {
    missingSet.add('amount');
  }
  if (isAssetTx && !hasExplicitDate) {
    missingSet.add('occurredOn');
  }
  if (!paymentMethod && !validSavings) {
    missingSet.add('paymentMethod');
  } else if (paymentMethod === 'credit_card' && !validCard && ctx.creditCards.length > 1) {
    missingSet.add('creditCardId');
  }

  const missing = Array.from(missingSet);

  if (missing.length > 0) {
    const updatedPending: ParsedFinancialIntent = {
      kind,
      amount,
      paymentMethod: paymentMethod as any,
      creditCardId: validCard?.id || null,
      creditCardName: validCard?.name || tx.creditCardName || pendingState?.creditCardName || null,
      savingsId: validSavings?.id || null,
      savingsName: validSavings?.name || tx.savingsName || pendingState?.savingsName || null,
      propertyId: resolvedProp?.id || null,
      propertyName: resolvedProp?.name || null,
      isAssetIntent: isAssetTx,
      categoryId: resolvedCat.categoryId,
      categoryName: resolvedCat.categoryName,
      occurredOn: candidateDate,
      hasExplicitDate,
      note: finalNote,
      missingFields: missing,
      confidence: 0.95,
    };

    const nextMissing = missing[0];
    let clarifyReply = typeof parsedResult?.reply === 'string' ? parsedResult.reply : '';
    let clarifyQuickReplies: string[] = Array.isArray(parsedResult?.quickReplies)
      ? parsedResult.quickReplies
      : [];

    if (nextMissing === 'propertyId') {
      const amtLabel = amount ? `**₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}** ` : '';
      clarifyReply =
        ctx.properties.length > 0
          ? `Which asset is this ${amtLabel}${kind === 'income' ? 'income / boundary' : 'expense'} for?`
          : `I couldn't find any registered assets yet. Please add your asset under **Properties & Assets** first so it wires directly to its ledger.`;
      clarifyQuickReplies = ctx.properties.map((p) => p.name).slice(0, 5);
    } else if (nextMissing === 'occurredOn') {
      const amtLabel = amount ? `**₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}** ` : '';
      const propLabel = resolvedProp ? ` for **${resolvedProp.name}**` : '';
      const asksForDateInReply = /\b(date|when|which day|what day|kailan)\b/i.test(clarifyReply);
      if (!asksForDateInReply) {
        clarifyReply = `📅 What date is this ${amtLabel}${kind === 'income' ? 'income' : 'expense'}${propLabel} covering?`;
      }
      if (clarifyQuickReplies.length === 0) {
        clarifyQuickReplies = ['Today', 'Yesterday', '2 days ago'];
      }
    } else if (nextMissing === 'amount' && !clarifyReply) {
      clarifyReply = `How much was the amount for **${finalNote}**?`;
      clarifyQuickReplies = ['₱500', '₱1,000', '₱1,500', '₱2,000'];
    } else if (nextMissing === 'paymentMethod' && !clarifyReply) {
      clarifyReply = `How did you ${kind === 'income' ? 'receive' : 'pay'} this?`;
      clarifyQuickReplies = ['💵 Cash', '📱 GCash', '⚡ Maya', '💳 Credit Card', '🏦 Bank Transfer'];
    }

    return {
      action: 'clarify',
      reply: clarifyReply,
      quickReplies: clarifyQuickReplies,
      pendingState: updatedPending,
    };
  }

  const finalDate = candidateDate || ctx.todayISO;
  const finalAmount = amount!;
  const finalPaymentMethod = paymentMethod || 'cash';

  let confirmReply =
    typeof parsedResult?.reply === 'string' && parsedResult.reply.trim()
      ? parsedResult.reply.trim()
      : `✅ Recorded **${kind === 'income' ? 'Income' : 'Expense'}** of **₱${finalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}** for **${finalNote}** (${formatFriendlyDate(finalDate, baseDate)}).`;

  if (resolvedProp && !confirmReply.includes(resolvedProp.name)) {
    confirmReply += ` Linked directly to **${resolvedProp.name}**'s ledger.`;
  }

  return {
    action: 'commit_single',
    reply: confirmReply,
    quickReplies: Array.isArray(parsedResult?.quickReplies) ? parsedResult.quickReplies : [],
    item: {
      kind,
      amount: finalAmount,
      categoryId: resolvedCat.categoryId,
      paymentMethod: finalPaymentMethod,
      creditCardId: finalPaymentMethod === 'credit_card' ? validCard?.id || null : null,
      savingsId: validSavings?.id || null,
      propertyId: resolvedProp?.id || null,
      occurredOn: finalDate,
      note: finalNote,
      creditCardName: validCard?.name || tx.creditCardName || null,
      savingsName: validSavings?.name || tx.savingsName || null,
      propertyName: resolvedProp?.name || tx.propertyName || null,
      categoryName: resolvedCat.categoryName,
    },
  };
}

export async function processResolvedGeminiTransaction({
  parsedResult,
  message,
  ctx,
  pendingState,
  supabase,
  userId,
}: {
  parsedResult: any;
  message: string;
  ctx: UserFinancialContext;
  pendingState: ParsedFinancialIntent | null;
  supabase: any;
  userId: string;
}) {
  const outcome = resolveGeminiLogIntent({
    parsedResult,
    message,
    ctx,
    pendingState,
    baseDate: getManilaNowDate(),
  });

  if (outcome.action === 'clarify') {
    return {
      reply: outcome.reply,
      quickReplies: outcome.quickReplies,
      pendingState: outcome.pendingState,
      transaction: null,
      transactions: null,
    };
  }

  if (outcome.action === 'commit_multiple') {
    const savedTransactions = await commitAIMultipleTransactions({
      supabase,
      userId,
      transactions: outcome.items,
    });
    return {
      reply: outcome.reply,
      quickReplies: outcome.quickReplies,
      pendingState: null,
      transaction: null,
      transactions: savedTransactions,
    };
  }

  const savedTransaction = await commitAITransaction({
    supabase,
    userId,
    ...outcome.item,
  });

  return {
    reply: outcome.reply,
    quickReplies: outcome.quickReplies,
    pendingState: null,
    transaction: savedTransaction,
    transactions: null,
  };
}

export async function commitAITransaction({
  supabase,
  userId,
  kind,
  amount,
  categoryId,
  paymentMethod,
  creditCardId,
  savingsId,
  propertyId,
  occurredOn,
  note,
  creditCardName,
  savingsName,
  propertyName,
  categoryName,
}: {
  supabase: any;
  userId: string;
  kind: 'expense' | 'income';
  amount: number;
  categoryId?: string | null;
  paymentMethod: string;
  creditCardId?: string | null;
  savingsId?: string | null;
  propertyId?: string | null;
  occurredOn: string;
  note: string;
  creditCardName?: string | null;
  savingsName?: string | null;
  propertyName?: string | null;
  categoryName?: string | null;
}) {
  const { data: newRecord, error: insertErr } = await supabase
    .from('bili_transactions')
    .insert({
      website_id: WEBSITE_ID,
      user_id: userId,
      kind,
      amount,
      category_id: categoryId || null,
      payment_method: paymentMethod,
      credit_card_id: paymentMethod === 'credit_card' ? creditCardId || null : null,
      savings_id: savingsId || null,
      property_id: propertyId || null,
      occurred_on: occurredOn,
      note,
    })
    .select('id')
    .single();

  if (insertErr || !newRecord) {
    throw new Error(insertErr?.message || 'Database error inserting transaction');
  }

  // Update linked savings balance if connected
  if (savingsId) {
    const { data: account } = await supabase
      .from('bili_savings')
      .select('id, current_balance')
      .eq('id', savingsId)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .maybeSingle();

    if (account) {
      const current = Number(account.current_balance || 0);
      const updated = kind === 'income' ? current + amount : Math.max(0, current - amount);
      await supabase
        .from('bili_savings')
        .update({
          current_balance: updated,
          updated_at: new Date().toISOString(),
        })
        .eq('id', savingsId)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', userId);
    }
  }

  // Invalidate Next.js cache across all ledgers including specific property detail route
  revalidateTransactionLedgers([propertyId]);

  return {
    id: newRecord.id,
    kind,
    amount,
    paymentMethod,
    creditCardName: creditCardName || null,
    savingsName: savingsName || null,
    propertyName: propertyName || null,
    propertyId: propertyId || null,
    categoryName: categoryName || (kind === 'expense' ? 'Expense' : 'Income'),
    occurredOn,
    note,
  };
}

export async function commitAIMultipleTransactions({
  supabase,
  userId,
  transactions,
}: {
  supabase: any;
  userId: string;
  transactions: Array<{
    kind: 'expense' | 'income';
    amount: number;
    categoryId?: string | null;
    paymentMethod: string;
    creditCardId?: string | null;
    savingsId?: string | null;
    propertyId?: string | null;
    occurredOn: string;
    note: string;
    creditCardName?: string | null;
    savingsName?: string | null;
    propertyName?: string | null;
    categoryName?: string | null;
  }>;
}) {
  if (!transactions || transactions.length === 0) return [];

  const rowsToInsert = transactions.map((tx) => ({
    website_id: WEBSITE_ID,
    user_id: userId,
    kind: tx.kind,
    amount: tx.amount,
    category_id: tx.categoryId || null,
    payment_method: tx.paymentMethod,
    credit_card_id: tx.paymentMethod === 'credit_card' ? tx.creditCardId || null : null,
    savings_id: tx.savingsId || null,
    property_id: tx.propertyId || null,
    occurred_on: tx.occurredOn,
    note: tx.note,
  }));

  const { data: insertedRecords, error } = await supabase
    .from('bili_transactions')
    .insert(rowsToInsert)
    .select('id, occurred_on, amount, kind, note, payment_method, property_id');

  if (error || !insertedRecords) {
    throw new Error(error?.message || 'Database error batch inserting transactions');
  }

  // Update linked savings balances per account if any
  const savingsDeltas = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx.savingsId) continue;
    const delta = tx.kind === 'income' ? Number(tx.amount) : -Number(tx.amount);
    savingsDeltas.set(tx.savingsId, (savingsDeltas.get(tx.savingsId) || 0) + delta);
  }
  for (const [sid, delta] of savingsDeltas.entries()) {
    if (delta === 0) continue;
    const { data: account } = await supabase
      .from('bili_savings')
      .select('id, current_balance')
      .eq('id', sid)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .maybeSingle();

    if (account) {
      const updated = Math.max(0, Number(account.current_balance || 0) + delta);
      await supabase
        .from('bili_savings')
        .update({
          current_balance: updated,
          updated_at: new Date().toISOString(),
        })
        .eq('id', sid)
        .eq('website_id', WEBSITE_ID)
        .eq('user_id', userId);
    }
  }

  // Invalidate Next.js cache across all ledgers including specific property detail routes
  revalidateTransactionLedgers(transactions.map((t) => t.propertyId));

  return insertedRecords.map((rec: any, idx: number) => {
    const orig = transactions[idx] || {};
    return {
      id: rec.id,
      kind: rec.kind,
      amount: Number(rec.amount),
      paymentMethod: rec.payment_method,
      creditCardName: orig.creditCardName || null,
      savingsName: orig.savingsName || null,
      propertyName: orig.propertyName || null,
      propertyId: rec.property_id || orig.propertyId || null,
      categoryName: orig.categoryName || (rec.kind === 'expense' ? 'Expense' : 'Income'),
      occurredOn: rec.occurred_on,
      note: rec.note,
    };
  });
}

export async function executeFallbackLocalChat({
  message,
  ctx,
  pendingState,
  supabase,
  userId,
  ragResult,
}: {
  message: string,
  ctx: UserFinancialContext,
  pendingState: ParsedFinancialIntent | null,
  supabase: any,
  userId: string,
  ragResult?: any,
}) {
  const lowerMsg = message.toLowerCase().trim();

  // 0. Structured RAG fallback response if query was historical / analytical
  if (ragResult && ragResult.needsRetrieval) {
    const scopeParts = [
      ragResult.filters.propertyName ? `for **${ragResult.filters.propertyName}**` : '',
      ragResult.filters.creditCardName ? `on **${ragResult.filters.creditCardName}**` : '',
      ragResult.filters.categoryName ? `under **${ragResult.filters.categoryName}**` : '',
      ragResult.filters.searchTerm ? `matching *"${ragResult.filters.searchTerm}"*` : '',
    ].filter(Boolean);
    const scopeSuffix = scopeParts.length > 0 ? ` ${scopeParts.join(' ')}` : '';
    const periodLine =
      ragResult.filters.startDate || ragResult.filters.endDate
        ? ` (${ragResult.filters.startDate || '...'} to ${ragResult.filters.endDate || '...'})`
        : '';

    if (!ragResult.aggregations || ragResult.aggregations.count === 0) {
      return {
        reply: `🔍 No transactions were found for **${ragResult.filters.timeframeLabel}**${periodLine}${scopeSuffix} in your Tenvi ledger.`,
        quickReplies: [
          'Total spending and income this month',
          'How much did I spend last month?',
          'Which card is best to swipe today?',
        ],
        pendingState: null,
      };
    }

    const fmtPhp = (n: number) =>
      `₱${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    if (ragResult.filters.searchTerm) {
      const nonTransfers = ragResult.transactions.filter((t: any) => t.kind !== 'transfer');
      const txs = nonTransfers.slice(0, 5);
      const isIncomeOnly = ragResult.filters.kind === 'income';
      const primaryTotal = isIncomeOnly
        ? ragResult.aggregations.totalIncome
        : ragResult.aggregations.totalExpenses;
      return {
        reply: `🔍 Found **${ragResult.aggregations.count}** transaction${ragResult.aggregations.count > 1 ? 's' : ''} for *"${ragResult.filters.searchTerm}"* in **${ragResult.filters.timeframeLabel}** totaling **${fmtPhp(primaryTotal)}**:\n\n${txs.map((t: any) => `• **${t.occurredOn}**: ${fmtPhp(t.amount)} - ${t.note} (${t.categoryName || 'General'})`).join('\n')}`,
        quickReplies: ['Total spending and income this month', 'Which card is best to swipe today?'],
        pendingState: null,
      };
    }

    const agg = ragResult.aggregations;
    const netSign = agg.netCashflow >= 0 ? '+' : '-';

    // Month-over-month comparison breakdown when explicitly comparing
    if (ragResult.filters.isComparison && ragResult.filters.startDate) {
      const currMonthPrefix = ctx.todayISO.slice(0, 7);
      const [cy, cm] = currMonthPrefix.split('-').map(Number);
      const prevDate = new Date(cy, cm - 2, 1);
      const prevMonthPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

      let currExp = 0;
      let currInc = 0;
      let prevExp = 0;
      let prevInc = 0;
      for (const tx of ragResult.transactions) {
        if (tx.kind === 'transfer') continue;
        if (tx.occurredOn.startsWith(currMonthPrefix)) {
          if (tx.kind === 'income') currInc += tx.amount;
          else currExp += tx.amount;
        } else if (tx.occurredOn.startsWith(prevMonthPrefix)) {
          if (tx.kind === 'income') prevInc += tx.amount;
          else prevExp += tx.amount;
        }
      }

      const expDelta = currExp - prevExp;
      const incDelta = currInc - prevInc;
      return {
        reply: `📊 **Month-over-Month Comparison (${prevMonthPrefix} vs ${currMonthPrefix})**:\n\n• **This Month (${currMonthPrefix})**: Expenses **${fmtPhp(currExp)}** | Income **${fmtPhp(currInc)}**\n• **Last Month (${prevMonthPrefix})**: Expenses **${fmtPhp(prevExp)}** | Income **${fmtPhp(prevInc)}**\n• **Spending Change**: ${expDelta >= 0 ? '+' : '-'}${fmtPhp(expDelta)}\n• **Income Change**: ${incDelta >= 0 ? '+' : '-'}${fmtPhp(incDelta)}`,
        quickReplies: ['Total spending and income this month', 'Which card is best to swipe today?'],
        pendingState: null,
      };
    }

    const lines: string[] = [
      `📊 **${ragResult.filters.timeframeLabel}${scopeSuffix} Summary**${periodLine}:`,
      '',
    ];

    if (ragResult.filters.kind !== 'income') {
      lines.push(
        `• **Total Spending (Expenses)**: ${fmtPhp(agg.totalExpenses)} (${agg.expenseCount} transaction${agg.expenseCount === 1 ? '' : 's'})`
      );
    }
    if (ragResult.filters.kind !== 'expense') {
      const assetSub =
        agg.totalAssetIncome > 0 ? ` — incl. ${fmtPhp(agg.totalAssetIncome)} from assets` : '';
      lines.push(
        `• **Total Income**: ${fmtPhp(agg.totalIncome)} (${agg.incomeCount} transaction${agg.incomeCount === 1 ? '' : 's'}${assetSub})`
      );
    }
    if (ragResult.filters.kind === 'all') {
      lines.push(`• **Net Cash Flow**: ${netSign}${fmtPhp(agg.netCashflow)}`);
    }

    const topExpenseCat = agg.categoryBreakdown.find((c: any) => c.kind !== 'income');
    const topIncomeCat = agg.categoryBreakdown.find((c: any) => c.kind === 'income');
    if (topExpenseCat && ragResult.filters.kind !== 'income') {
      lines.push(
        `• **Top Spending Category**: ${topExpenseCat.name} (${fmtPhp(topExpenseCat.amount)}, ${topExpenseCat.percentage}%)`
      );
    }
    if (topIncomeCat && ragResult.filters.kind !== 'expense') {
      lines.push(
        `• **Top Income Source**: ${topIncomeCat.name} (${fmtPhp(topIncomeCat.amount)}, ${topIncomeCat.percentage}%)`
      );
    }
    if (agg.highestExpense && ragResult.filters.kind !== 'income') {
      lines.push(
        `• **Highest Expense**: ${fmtPhp(agg.highestExpense.amount)} for *${agg.highestExpense.note}* (${agg.highestExpense.occurredOn})`
      );
    }
    if (agg.highestIncome && ragResult.filters.kind !== 'expense') {
      lines.push(
        `• **Highest Income**: ${fmtPhp(agg.highestIncome.amount)} from *${agg.highestIncome.note}* (${agg.highestIncome.occurredOn})`
      );
    }

    return {
      reply: lines.join('\n'),
      quickReplies: [
        'Compare this month vs last month',
        'Total spending today',
        'Which card is best to swipe today?',
      ],
      pendingState: null,
    };
  }

  // 1. Common Financial Queries
  if (lowerMsg.includes('which card') || lowerMsg.includes('best card') || lowerMsg.includes('swipe today')) {
    const cardReply = ctx.optimalCardResult.bestCard
      ? `💳 Your best card to swipe today is **${ctx.optimalCardResult.bestCard.card.name}** with **${ctx.optimalCardResult.bestCard.floatDays} interest-free float days** (due on ${formatFriendlyDate(ctx.optimalCardResult.bestCard.paymentDueDate)}).`
      : 'You do not have any active credit cards set up yet. You can add one in Cards!';
    return {
      reply: cardReply,
      quickReplies: ['Total spending and income this month', 'What is my emergency living runway?'],
      pendingState: null,
    };
  }

  if (
    (lowerMsg.includes('how much') || lowerMsg.includes('total') || lowerMsg.includes('analyze')) &&
    (lowerMsg.includes('spent') || lowerMsg.includes('spend') || lowerMsg.includes('income') || lowerMsg.includes('earning'))
  ) {
    const netThisMonth = ctx.totalIncomeThisMonth - ctx.totalSpentThisMonth;
    const netSign = netThisMonth >= 0 ? '+' : '-';
    return {
      reply: `📊 **This Month Summary**:\n\n• **Total Spending (Expenses)**: ₱${ctx.totalSpentThisMonth.toLocaleString('en-US', { minimumFractionDigits: 2 })}\n• **Total Income**: ₱${ctx.totalIncomeThisMonth.toLocaleString('en-US', { minimumFractionDigits: 2 })}\n• **Net Cash Flow**: ${netSign}₱${Math.abs(netThisMonth).toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
      quickReplies: ['How much did I spend last month?', 'Which card is best to swipe today?'],
      pendingState: null,
    };
  }

  if (lowerMsg.includes('runway') || lowerMsg.includes('emergency')) {
    return {
      reply: `🛡️ Your emergency living runway is **${ctx.emergencyRunwayMonths} months**, backed by **₱${ctx.totalLiquidSavings.toLocaleString('en-US', { minimumFractionDigits: 2 })}** in liquid savings across your accounts.`,
      quickReplies: ['Which card is best to swipe today?', 'How much did I spend this month?'],
      pendingState: null,
    };
  }

  if (lowerMsg.includes('unbilled') || lowerMsg.includes('unbilled cycle')) {
    return {
      reply: `💳 In **Tenvi**, the **Current Unbilled Cycle** tracks transactions made after your card's latest statement cutoff. This lets you monitor your upcoming bill in real-time before the bank issues the statement!`,
      quickReplies: ['Which card is best to swipe today?', 'How do billing cut-offs work?'],
      pendingState: null,
    };
  }

  if (
    lowerMsg.includes('cutoff') ||
    lowerMsg.includes('cut-off') ||
    (lowerMsg.includes('billing') && lowerMsg.includes('cycle'))
  ) {
    return {
      reply: `📅 **Billing Cut-offs in Tenvi**:\n\n• **Current Cut-off Tab**: Shows transactions for your current statement cycle.\n• **Current Unbilled Cycle**: Pinpoints swipes made after the statement cutoff before the new bill is released.\n• **All Cut-offs Tab**: Lets you review all past and future cycles with recorded transactions.`,
      quickReplies: ['Which card is best to swipe today?', 'What is Current Unbilled Cycle?'],
      pendingState: null,
    };
  }

  if (
    lowerMsg.includes('receivable') ||
    lowerMsg.includes('pautang') ||
    lowerMsg.includes('owe me') ||
    lowerMsg.includes('owed to me') ||
    lowerMsg.includes('who owes')
  ) {
    let breakdownText = '';
    if (ctx.activeLoansList.length > 0) {
      breakdownText = ctx.activeLoansList
        .map(
          (l) =>
            `• **${l.borrower}**: ₱${l.balanceRemaining.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${l.reason})`
        )
        .join('\n');
    }
    if (ctx.activeSplitsList.length > 0) {
      const splitsText = ctx.activeSplitsList
        .map(
          (s) =>
            `• **${s.debtor}**: ₱${s.unpaidShare.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${s.title})`
        )
        .join('\n');
      breakdownText = breakdownText ? `${breakdownText}\n${splitsText}` : splitsText;
    }

    const reply =
      ctx.totalReceivables > 0
        ? `🤝 **Active Receivables: ₱${ctx.totalReceivables.toLocaleString('en-US', { minimumFractionDigits: 2 })}**\n\nYou currently have **₱${ctx.totalReceivables.toLocaleString('en-US', { minimumFractionDigits: 2 })}** in outstanding money owed to you across **${ctx.activeLoansList.length}** active loan${ctx.activeLoansList.length > 1 ? 's' : ''}:\n\n${breakdownText}\n\nYou can view full payment schedules, log repayments, or send reminders in the [Receivables Hub](/dashboard/receivables).`
        : `🤝 You currently have **₱0.00** in active receivables or money owed to you in Tenvi.`;

    return {
      reply,
      quickReplies: ['Which card is best to swipe today?', 'How much did I spend this month?'],
      pendingState: null,
    };
  }

  if (lowerMsg.includes('split') || lowerMsg.includes('bill split')) {
    return {
      reply: `👥 **Bill Splits in Tenvi**:\n\nSplit dining, rent, or travel bills with friends in [Splits](/dashboard/splits). Tenvi tracks individual member shares and automatically calculates settlements.`,
      quickReplies: ['Which card is best to swipe today?', 'How much did I spend this month?'],
      pendingState: null,
    };
  }

  if (
    lowerMsg.includes('statement') &&
    (lowerMsg.includes('upload') || lowerMsg.includes('parse') || lowerMsg.includes('pdf') || lowerMsg.includes('csv'))
  ) {
    return {
      reply: `📄 **Statement Uploads in Tenvi**:\n\nGo to [Cards](/dashboard/cards) and click **Upload Statement**. Tenvi parses your bank PDF or CSV statements, identifies monthly installments, flags duplicates, and groups transactions into their appropriate billing cut-offs!`,
      quickReplies: ['Which card is best to swipe today?', 'What is Current Unbilled Cycle?'],
      pendingState: null,
    };
  }

  // 2. Offline Guardrail: Strictly deflect outside topics
  const isOffTopic =
    isClearlyOffTopic(message) || (!pendingState && !hasFinancialOrTenviRelevance(message));
  if (isOffTopic) {
    return {
      reply:
        "I am **Tenvi AI**, your dedicated personal finance copilot. I am only able to assist with questions about **Tenvi**, your transactions, credit cards, billing cut-offs, loans, receivables, and personal financial management.\n\nHow can I help you manage your finances today?",
      quickReplies: [
        'Which card is best to swipe today?',
        'How much did I spend this month?',
        'What is my emergency living runway?',
        'Bought food worth 1120, yesterday using cash',
      ],
      pendingState: null,
    };
  }

  // 3. Local Regex Parser (anchored to Asia/Manila today)
  const manilaNow = getManilaNowDate();
  let parsed: ParsedFinancialIntent;
  if (pendingState && pendingState.missingFields.length > 0) {
    parsed = mergePendingFinancialState(
      pendingState,
      message,
      ctx.categories,
      ctx.creditCards,
      ctx.savingsAccounts,
      manilaNow,
      ctx.properties
    );
  } else {
    parsed = parseFinancialInput(
      message,
      ctx.categories,
      ctx.creditCards,
      ctx.savingsAccounts,
      manilaNow,
      ctx.properties
    );
  }

  if (parsed.isGreetingOrHelp) {
    return {
      reply:
        "👋 Hi there! I'm your Tenvi AI wealth assistant. You can enter your spending and income in natural language and I'll automatically parse and log it to your digital ledger.\n\nTry entering:\n• **'bought food worth 1120, yesterday using cash'**\n• **'paid 450 for Grab via GCash today'**\n• **'received 25,000 salary via bank transfer'**\n• **'log income of toyota vios, from lastweek until yesterday'**",
      quickReplies: [
        'bought food worth 1120, yesterday using cash',
        'log income of toyota vios, from lastweek until yesterday',
        'which card is best to swipe today?',
        'how much did I spend this month?',
      ],
      pendingState: null,
    };
  }

  // Check for Multi-Log Batch Entries (e.g. Daily Boundary over date range)
  if (parsed.isMultiLog && parsed.occurredOnList && parsed.occurredOnList.length > 0) {
    if (parsed.missingFields.length > 0) {
      const nextMissing = parsed.missingFields[0];
      if (nextMissing === 'propertyId') {
        return {
          reply:
            ctx.properties.length > 0
              ? `Which registered asset are these daily boundary entries for?`
              : `I couldn't find any registered assets in **Properties & Assets** yet. Please add your vehicle or property first.`,
          quickReplies: ctx.properties.map((p) => p.name).slice(0, 5),
          pendingState: parsed,
        };
      }
      if (nextMissing === 'amount') {
        return {
          reply: `How much is the daily rate or amount for **${parsed.propertyName || parsed.note || 'this entry'}** per day?`,
          quickReplies: ['₱500', '₱1,000', '₱1,500', '₱2,000'],
          pendingState: parsed,
        };
      }
      if (nextMissing === 'paymentMethod') {
        return {
          reply: `How did you collect or pay this?`,
          quickReplies: ['💵 Cash', '📱 GCash', '⚡ Maya', '🏦 Bank Transfer'],
          pendingState: parsed,
        };
      }
    }

    // All fields ready for multi-log batch insertion
    const batchItems = parsed.occurredOnList.map((date) => ({
      kind: parsed.kind || 'income',
      amount: parsed.amount || 0,
      categoryId: parsed.categoryId || null,
      paymentMethod: parsed.paymentMethod || 'cash',
      creditCardId: parsed.creditCardId || null,
      savingsId: parsed.savingsId || null,
      propertyId: parsed.propertyId || null,
      occurredOn: date,
      note: parsed.note || `${parsed.propertyName || 'Property'} Daily Boundary`,
      creditCardName: parsed.creditCardName || null,
      savingsName: parsed.savingsName || null,
      propertyName: parsed.propertyName || null,
      categoryName: parsed.categoryName || 'Asset Revenue',
    }));

    const savedTransactions = await commitAIMultipleTransactions({
      supabase,
      userId,
      transactions: batchItems,
    });

    const dailyRate = parsed.amount || 0;
    const totalAmount = dailyRate * parsed.occurredOnList.length;
    const formattedTotal = `₱${totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    const formattedDaily = `₱${dailyRate.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

    const reply = `✅ Recorded **${parsed.occurredOnList.length} daily boundary income entries** of **${formattedDaily}/day** for **${parsed.propertyName || 'Property'}** totaling **${formattedTotal}** (${parsed.dateRangeLabel || 'Multi-day'}). All entries are now linked to your property digital ledger!`;

    return {
      reply,
      pendingState: null,
      quickReplies: [
        'Which card is best to swipe today?',
        'How much did I spend this month?',
      ],
      transactions: savedTransactions,
    };
  }

  if (parsed.missingFields.length > 0) {
    const nextMissing = parsed.missingFields[0];

    if (nextMissing === 'kind') {
      return {
        reply: `Is this **Money Out (Expense)** or **Money In (Income)**?`,
        quickReplies: ['💸 Money Out (Expense)', '💰 Money In (Income)'],
        pendingState: parsed,
      };
    }

    if (nextMissing === 'propertyId') {
      const amtText = parsed.amount
        ? `**₱${parsed.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}** `
        : '';
      return {
        reply:
          ctx.properties.length > 0
            ? `Which registered asset is this ${amtText}${parsed.kind === 'income' ? 'income / boundary' : 'expense'} for?`
            : `I couldn't find any registered assets in **Properties & Assets** yet. Please add your vehicle or property first so income wires directly to its ledger.`,
        quickReplies: ctx.properties.map((p) => p.name).slice(0, 5),
        pendingState: parsed,
      };
    }

    if (nextMissing === 'amount') {
      const itemNote =
        parsed.note && parsed.note !== 'Expense' && parsed.note !== 'Transaction'
          ? ` for **${parsed.note}**`
          : '';
      return {
        reply: `How much was the amount${itemNote}? (e.g. ₱1,120 or 2k)`,
        quickReplies: ['₱500', '₱1,000', '₱1,500', '₱2,000'],
        pendingState: parsed,
      };
    }

    if (nextMissing === 'occurredOn') {
      const formattedAmt = parsed.amount
        ? `**₱${parsed.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}** `
        : '';
      const propLabel = parsed.propertyName ? ` for **${parsed.propertyName}**` : '';
      return {
        reply: `📅 What date is this ${formattedAmt}${parsed.kind === 'income' ? 'income' : 'expense'}${propLabel} covering?`,
        quickReplies: ['Today', 'Yesterday', '2 days ago'],
        pendingState: parsed,
      };
    }

    if (nextMissing === 'paymentMethod') {
      const formattedAmt = parsed.amount
        ? `₱${parsed.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`
        : '';
      const itemNote =
        parsed.note && parsed.note !== 'Expense' && parsed.note !== 'Transaction'
          ? ` for **${parsed.note}**`
          : '';
      const dateDesc = parsed.occurredOn ? ` on ${formatFriendlyDate(parsed.occurredOn)}` : '';

      return {
        reply: `Got it! ${parsed.kind === 'income' ? 'Income' : 'Expense'} of **${formattedAmt}**${itemNote}${dateDesc}. How did you pay or receive this?`,
        quickReplies: ['💵 Cash', '📱 GCash', '⚡ Maya', '💳 Credit Card', '🏦 Bank Transfer'],
        pendingState: parsed,
      };
    }

    if (nextMissing === 'creditCardId') {
      const cardOptions = ctx.creditCards.map(
        (c) => `${c.name}${c.bank_name ? ` (${c.bank_name})` : ''}`
      );
      return {
        reply: `Which credit card did you use for this transaction?`,
        quickReplies: cardOptions.length > 0 ? cardOptions : ['Credit Card'],
        pendingState: parsed,
      };
    }
  }

  // All fields ready - commit to Supabase
  const finalKind = parsed.kind || 'expense';
  const finalAmount = parsed.amount || 0;
  const finalPaymentMethod = parsed.paymentMethod || 'cash';
  const finalDate = parsed.occurredOn || ctx.todayISO;
  const finalNote =
    parsed.note && parsed.note !== 'Transaction'
      ? parsed.note
      : finalKind === 'expense'
      ? 'Expense'
      : 'Income';

  const transaction = await commitAITransaction({
    supabase,
    userId,
    kind: finalKind,
    amount: finalAmount,
    categoryId: parsed.categoryId || null,
    paymentMethod: finalPaymentMethod,
    creditCardId: parsed.creditCardId || null,
    savingsId: parsed.savingsId || null,
    propertyId: parsed.propertyId || null,
    occurredOn: finalDate,
    note: finalNote,
    creditCardName: parsed.creditCardName || null,
    savingsName: parsed.savingsName || null,
    propertyName: parsed.propertyName || null,
    categoryName: parsed.categoryName || (finalKind === 'expense' ? 'Expense' : 'Income'),
  });

  const formattedAmt = `₱${finalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
  const friendlyDate = formatFriendlyDate(finalDate);
  const methodLabel =
    finalPaymentMethod === 'gcash'
      ? 'GCash'
      : finalPaymentMethod === 'maya'
      ? 'Maya'
      : finalPaymentMethod === 'credit_card'
      ? 'Credit Card'
      : finalPaymentMethod.toUpperCase().replace('_', ' ');

  const connectionNote = parsed.propertyName
    ? ` Linked directly to **${parsed.propertyName}**'s asset ledger.`
    : parsed.creditCardName
    ? ` Connected directly to your **${parsed.creditCardName}** card transactions.`
    : parsed.savingsName
    ? ` Connected directly to your **${parsed.savingsName}** savings stash.`
    : '';

  const reply = `✅ Recorded **${finalKind === 'expense' ? 'Money Out (Expense)' : 'Money In (Income)'}** of **${formattedAmt}** for **${finalNote}** via **${methodLabel}** (${friendlyDate}).${connectionNote} Your digital ledger has been automatically updated!`;

  return {
    reply,
    pendingState: null,
    quickReplies: [
      'Which card is best to swipe today?',
      'How much did I spend this month?',
    ],
    transaction,
  };
}
