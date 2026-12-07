import { WEBSITE_ID } from '@/lib/constants';
import { UserFinancialContext } from '@/lib/ai/financialContext';
import { matchPropertyFromText, parseDateExpression } from '@/lib/ai/financialParser';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseISOCalendarDate(iso: string): Date {
  const parts = (iso || '').split('-').map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date();
}

const MONTH_SPECS: Array<{ index: number; fullName: string; aliases: string[] }> = [
  { index: 0, fullName: 'January', aliases: ['january', 'jan'] },
  { index: 1, fullName: 'February', aliases: ['february', 'feb'] },
  { index: 2, fullName: 'March', aliases: ['march', 'mar'] },
  { index: 3, fullName: 'April', aliases: ['april', 'apr'] },
  { index: 4, fullName: 'May', aliases: ['may'] },
  { index: 5, fullName: 'June', aliases: ['june', 'jun'] },
  { index: 6, fullName: 'July', aliases: ['july', 'jul'] },
  { index: 7, fullName: 'August', aliases: ['august', 'aug'] },
  { index: 8, fullName: 'September', aliases: ['september', 'sept', 'sep'] },
  { index: 9, fullName: 'October', aliases: ['october', 'oct'] },
  { index: 10, fullName: 'November', aliases: ['november', 'nov'] },
  { index: 11, fullName: 'December', aliases: ['december', 'dec'] },
];

const MONTH_TOKEN_PATTERN =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

export interface RagQueryFilters {
  needsRetrieval: boolean;
  timeframeLabel: string;
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  kind?: 'expense' | 'income' | 'all';
  categoryId?: string;
  categoryName?: string;
  creditCardId?: string;
  creditCardName?: string;
  propertyId?: string;
  propertyName?: string;
  searchTerm?: string;
  isComparison?: boolean;
}

export interface RetrievedTransaction {
  id: string;
  kind: 'expense' | 'income' | 'transfer';
  amount: number;
  occurredOn: string;
  paymentMethod: string;
  note: string;
  categoryName?: string;
  cardName?: string;
  savingsName?: string;
  propertyName?: string;
}

export interface RagAggregations {
  totalExpenses: number;
  totalIncome: number;
  netCashflow: number;
  count: number;
  expenseCount: number;
  incomeCount: number;
  transferCount: number;
  totalAssetIncome: number;
  averageExpense: number;
  highestExpense: { note: string; amount: number; occurredOn: string; method?: string } | null;
  highestIncome: { note: string; amount: number; occurredOn: string; method?: string } | null;
  categoryBreakdown: Array<{ name: string; amount: number; count: number; percentage: number; kind?: 'expense' | 'income' }>;
  paymentMethodBreakdown: Array<{ method: string; amount: number; count: number }>;
}

export interface RagRetrievalResult {
  needsRetrieval: boolean;
  filters: RagQueryFilters;
  transactions: RetrievedTransaction[];
  aggregations: RagAggregations;
  ragContextText: string;
  comparisonText?: string;
}

/**
 * Common merchant/service keywords to detect in user prompts
 */
const KNOWN_MERCHANT_KEYWORDS = [
  'jollibee', 'mcdo', "mcdonald's", 'mcdonalds', 'starbucks', 'chowking', 'mang inasal', 'kfc',
  'grab', 'angkas', 'joyride', 'foodpanda',
  'meralco', 'maynilad', 'manila water', 'pldt', 'globe', 'smart', 'converge',
  'shopee', 'lazada', 'zalora', 'tiktok shop', 'amazon', 'shein', 'uniqlo',
  'sm', 'sm supermarket', 'robinsons', 'puregold', 'waltermart', 'landers', 'snr', "s&r",
  'shell', 'petron', 'caltex', 'seaoil', 'cleanfuel',
  'netflix', 'spotify', 'youtube', 'apple', 'icloud', 'google',
  'mercury drug', 'watsons', 'southstar',
  'cebu pacific', 'philippine airlines', 'airasia', 'agoda', 'booking',
];

function findExplicitMonthMatch(lower: string, original: string): { index: number; fullName: string } | null {
  for (const spec of MONTH_SPECS) {
    if (spec.index === 4) {
      // Avoid matching common English/Tagalog word "may" unless explicitly used as a month context
      const isMonthMay =
        /\b(?:in|for|of|during|last|this|month\s+of)\s+may\b/i.test(lower) ||
        /\bmay\s+20\d\d\b/i.test(lower) ||
        /\bMay\b/.test(original.slice(1));
      if (isMonthMay) return { index: spec.index, fullName: spec.fullName };
      continue;
    }

    for (const alias of spec.aliases) {
      if (new RegExp(`\\b${alias}\\b`, 'i').test(lower)) {
        return { index: spec.index, fullName: spec.fullName };
      }
    }
  }
  return null;
}

/**
 * Fast intent analyzer to detect if a message is asking about historical data,
 * spending metrics, income analytics, transaction records, or comparisons.
 */
export function analyzeRagIntent(
  message: string,
  ctx: UserFinancialContext,
  history?: any[]
): RagQueryFilters {
  const lower = message.toLowerCase().trim();
  const todayISO = ctx.todayISO || formatDateToISO(new Date());
  const today = parseISOCalendarDate(todayISO);
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1; // 1-12

  // 1. Check for pure transaction logging commands (these don't need historical retrieval)
  const hasQuestionOrLookupWord =
    lower.includes('how much') ||
    lower.includes('how many') ||
    lower.includes('magkano') ||
    lower.includes('did i') ||
    lower.includes('did my') ||
    lower.includes('show') ||
    lower.includes('list') ||
    lower.includes('summary') ||
    lower.includes('breakdown') ||
    lower.includes('compare') ||
    lower.includes('total') ||
    lower.includes('analyze') ||
    lower.includes('analyse') ||
    lower.includes('analysis') ||
    lower.includes('calculate') ||
    lower.includes('report') ||
    lower.includes('overview') ||
    lower.includes('cashflow') ||
    lower.includes('cash flow') ||
    lower.includes('what') ||
    lower.includes('when') ||
    lower.includes('kailan') ||
    lower.includes('?');

  const isLoggingCommand =
    !hasQuestionOrLookupWord &&
    (/^(bought|spent|paid|swiped|purchased|received|earned|collected|logged|log|record|add|enter|save|lagay|nag-grab|naggrab|kumain|bumili|nagbayad|hulog|sahod|kita)\b/i.test(lower) ||
      /\b(log|record)\b/i.test(lower)) &&
    (/\d+/.test(lower) || /\b(boundary|kita|daily)\b/i.test(lower));

  if (isLoggingCommand) {
    return { needsRetrieval: false, timeframeLabel: 'None' };
  }

  // 2. Indicators of analytics / historical question / transaction lookup
  const hasQuestionPattern =
    lower.includes('how much') ||
    lower.includes('how many') ||
    lower.includes('magkano') ||
    lower.includes('ano ang') ||
    lower.includes('anong') ||
    lower.includes('what did i') ||
    lower.includes('what is my') ||
    lower.includes("what's my") ||
    lower.includes('when did i') ||
    lower.includes('kailan') ||
    lower.includes('did i pay') ||
    lower.includes('did i buy') ||
    lower.includes('may binili') ||
    lower.includes('may binayaran') ||
    lower.includes('show me') ||
    lower.includes('pakita') ||
    lower.includes('list') ||
    lower.includes('breakdown') ||
    lower.includes('summary') ||
    lower.includes('overview') ||
    lower.includes('report') ||
    lower.includes('analyze') ||
    lower.includes('analyse') ||
    lower.includes('analysis') ||
    lower.includes('calculate') ||
    lower.includes('compare') ||
    lower.includes('kumpara') ||
    lower.includes('highest') ||
    lower.includes('pinakamalaki') ||
    lower.includes('pinakamahal') ||
    lower.includes('biggest') ||
    lower.includes('largest') ||
    lower.includes('cheapest') ||
    lower.includes('transactions') ||
    lower.includes('expenses') ||
    lower.includes('spending') ||
    lower.includes('total spent') ||
    lower.includes('total spending') ||
    lower.includes('total income') ||
    lower.includes('total earnings') ||
    lower.includes('net cash') ||
    lower.includes('cashflow') ||
    lower.includes('cash flow') ||
    lower.includes('gastos') ||
    lower.includes('swipes') ||
    lower.includes('history') ||
    lower.includes('records') ||
    lower.includes('ledger') ||
    lower.includes('average');

  const explicitMonthTokenMatch = findExplicitMonthMatch(lower, message);

  // Check for time triggers (today, yesterday, this/last month, specific month/date, ranges, years)
  const hasTimeTrigger = Boolean(
    lower.includes('last month') ||
      lower.includes('nakaraang buwan') ||
      lower.includes('previous month') ||
      lower.includes('this month') ||
      lower.includes('current month') ||
      lower.includes('ngayong buwan') ||
      lower.includes('monthly') ||
      lower.includes('this week') ||
      lower.includes('ngayong linggo') ||
      lower.includes('last week') ||
      lower.includes('past week') ||
      lower.includes('nakaraang linggo') ||
      lower.includes('past 7 days') ||
      lower.includes('last 7 days') ||
      /\btoday\b|\bngayon\b|\bkanina\b/i.test(lower) ||
      /\byesterday\b|\bkahapon\b/i.test(lower) ||
      lower.includes('past 30 days') ||
      lower.includes('last 30 days') ||
      lower.includes('past 3 months') ||
      lower.includes('last 3 months') ||
      lower.includes('past 6 months') ||
      lower.includes('last 6 months') ||
      lower.includes('this year') ||
      lower.includes('last year') ||
      lower.includes('nakaraang taon') ||
      /\b20\d\d-[01]\d-[0-3]\d\b/.test(lower) ||
      /\b(202[0-9])\b/.test(lower) ||
      explicitMonthTokenMatch
  );

  // Check for merchant search
  let matchedMerchant: string | undefined = undefined;
  for (const m of KNOWN_MERCHANT_KEYWORDS) {
    if (lower.includes(m)) {
      matchedMerchant = m;
      break;
    }
  }

  // Check for card search
  let matchedCardId: string | undefined = undefined;
  let matchedCardName: string | undefined = undefined;
  for (const c of ctx.creditCards || []) {
    const cName = c.name.toLowerCase();
    const bName = (c.bank_name || '').toLowerCase();
    if (lower.includes(cName) || (bName && lower.includes(bName))) {
      matchedCardId = c.id;
      matchedCardName = c.name;
      break;
    }

    const sanitizeWord = (w: string) => w.replace(/[^\w]/g, '').toLowerCase().trim();
    const bankTokens = bName
      .split(/\s+/)
      .map(sanitizeWord)
      .filter((w) => w.length >= 3 && !['bank', 'the', 'and', 'card', 'unibank'].includes(w));
    const cardTokens = cName
      .split(/\s+/)
      .map(sanitizeWord)
      .filter((w) => w.length >= 3 && !['bank', 'card', 'gold', 'visa', 'mastercard', 'classic', 'platinum'].includes(w));
    const allTokens = [...bankTokens, ...cardTokens];
    if (
      allTokens.some((t) => {
        if (!t) return false;
        try {
          return new RegExp(`\\b${escapeRegex(t)}\\b`, 'i').test(lower);
        } catch {
          return false;
        }
      })
    ) {
      matchedCardId = c.id;
      matchedCardName = c.name;
      break;
    }
  }

  // Check for property search
  const matchedProp = matchPropertyFromText(message, ctx.properties || []);
  const matchedPropertyId = matchedProp?.id;
  const matchedPropertyName = matchedProp?.name;

  // Check for category matching
  let matchedCategoryId: string | undefined = undefined;
  let matchedCategoryName: string | undefined = undefined;
  for (const cat of ctx.categories || []) {
    const catLower = cat.name.toLowerCase();
    if (lower.includes(catLower)) {
      matchedCategoryId = cat.id;
      matchedCategoryName = cat.name;
      break;
    }
  }

  if (!matchedCategoryId) {
    const categorySynonyms: Record<string, string[]> = {
      'Food & Dining': ['food', 'dining', 'restaurant', 'eat', 'dinner', 'lunch', 'breakfast', 'pagkain'],
      'Groceries': ['groceries', 'supermarket', 'market', 'grocery', 'palengke'],
      'Utilities': ['utilities', 'utility', 'bills', 'electric', 'electricity', 'kuryente', 'water', 'tubig', 'internet', 'meralco', 'maynilad', 'pldt'],
      'Transportation': ['transportation', 'transpo', 'gas', 'gasolina', 'fuel', 'toll', 'parking', 'grab', 'angkas', 'fare', 'pamasahe'],
      'Shopping': ['shopping', 'clothes', 'shoes', 'gamit', 'shopee', 'lazada', 'mall'],
      'Entertainment': ['entertainment', 'movies', 'cinema', 'games', 'leisure'],
      'Health & Medical': ['health', 'medical', 'medicine', 'gamot', 'hospital', 'clinic', 'doctor'],
    };

    for (const [targetName, synonyms] of Object.entries(categorySynonyms)) {
      if (synonyms.some((syn) => lower.includes(syn))) {
        const found = (ctx.categories || []).find(
          (c) => c.name.toLowerCase() === targetName.toLowerCase()
        );
        if (found) {
          matchedCategoryId = found.id;
          matchedCategoryName = found.name;
          break;
        }
      }
    }
  }

  // Exclude card optimization / cutoff guidance questions that mention "today" without spending/income context
  const isCardAdviceOnly =
    (lower.includes('which card') || lower.includes('best card') || lower.includes('swipe today') || lower.includes('due date')) &&
    !lower.includes('total') &&
    !lower.includes('how much did i spend') &&
    !lower.includes('spending');

  const needsRetrieval = Boolean(
    !isCardAdviceOnly &&
      (hasQuestionPattern ||
        hasTimeTrigger ||
        matchedMerchant ||
        (matchedCardId && (lower.includes('spend') || lower.includes('swipe') || lower.includes('transaction'))) ||
        (matchedPropertyId && (hasQuestionOrLookupWord || lower.includes('earned') || lower.includes('earn') || lower.includes('earning') || lower.includes('revenue'))) ||
        (matchedCategoryId && (lower.includes('how much') || lower.includes('total') || lower.includes('spend'))))
  );

  if (!needsRetrieval) {
    return { needsRetrieval: false, timeframeLabel: 'None' };
  }

  // Determine kind filter:
  // Keep 'all' when BOTH spending and income are queried ("total spending / income", "cashflow", "summary")
  const hasExpenseCue = /\b(spent|spend|spending|expense|expenses|gastos|outflow|purchased|bought|swipe|swipes)\b/i.test(lower);
  const hasIncomeCue = /\b(income|earned|earn|earnings|salary|sahod|sweldo|kita|revenue|inflow|deposits?)\b/i.test(lower);
  let kind: 'expense' | 'income' | 'all' = 'all';
  if (hasExpenseCue && !hasIncomeCue) {
    kind = 'expense';
  } else if (hasIncomeCue && !hasExpenseCue) {
    kind = 'income';
  }

  // Determine date ranges (with explicit range, single dates, months, and relative periods)
  let startDate: string | undefined = undefined;
  let endDate: string | undefined = undefined;
  let timeframeLabel = 'All-Time Records';
  let isComparison = false;

  const betweenMatch = lower.match(/\bbetween\s+(.+?)\s+and\s+(.+?)(?:$|[?.!]|\s+(?:in|on|for|under|expenses?|spending|income|summary)\b)/i);
  const fromToMatch = lower.match(/\bfrom\s+(.+?)\s+(?:to|until|thru|through|-)\s+(.+?)(?:$|[?.!]|\s+(?:in|on|for|under|expenses?|spending|income|summary)\b)/i);
  const dashRangeMatch = lower.match(
    new RegExp(
      `((?:${MONTH_TOKEN_PATTERN})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*20\\d\\d)?|20\\d\\d-[01]\\d-[0-3]\\d)\\s*(?:-|to|until|thru|through)\\s*((?:${MONTH_TOKEN_PATTERN})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s*20\\d\\d)?|20\\d\\d-[01]\\d-[0-3]\\d)`,
      'i'
    )
  );
  const rangeCandidate = betweenMatch || fromToMatch || dashRangeMatch;

  let resolvedExplicitRange = false;
  if (rangeCandidate && !lower.includes('compare') && !lower.includes('vs')) {
    const startParsed = parseDateExpression(rangeCandidate[1].trim(), today);
    const endParsed = parseDateExpression(rangeCandidate[2].trim(), today);
    if (startParsed.hasExplicitDate && endParsed.hasExplicitDate) {
      if (startParsed.dateStr <= endParsed.dateStr) {
        startDate = startParsed.dateStr;
        endDate = endParsed.dateStr;
      } else {
        startDate = endParsed.dateStr;
        endDate = startParsed.dateStr;
      }
      timeframeLabel = `${startDate} to ${endDate}`;
      resolvedExplicitRange = true;
    }
  }

  const monthDayRegex = new RegExp(`\\b(${MONTH_TOKEN_PATTERN})\\s+([0-3]?[0-9])(?:st|nd|rd|th)?(?:,?\\s*(20\\d\\d))?\\b`, 'i');
  const isoDateMatch = lower.match(/\b(20\d\d-[01]\d-[0-3]\d)\b/);
  const monthDayMatch = lower.match(monthDayRegex);

  if (resolvedExplicitRange) {
    // Already resolved above
  } else if (
    lower.includes('compare') ||
    lower.includes('vs') ||
    lower.includes('kumpara') ||
    (lower.includes('this month') && lower.includes('last month'))
  ) {
    isComparison = true;
    timeframeLabel = 'Comparison (This Month vs Last Month)';
    const prevMonthDate = new Date(currentYear, currentMonth - 2, 1);
    startDate = formatDateToISO(prevMonthDate);
    endDate = todayISO;
  } else if (lower.includes('last month') || lower.includes('nakaraang buwan') || lower.includes('previous month')) {
    const prevMonthYear = currentMonth === 1 ? currentYear - 1 : currentYear;
    const prevMonthNum = currentMonth === 1 ? 12 : currentMonth - 1;
    const firstDay = new Date(prevMonthYear, prevMonthNum - 1, 1);
    const lastDay = new Date(prevMonthYear, prevMonthNum, 0);
    startDate = formatDateToISO(firstDay);
    endDate = formatDateToISO(lastDay);
    timeframeLabel = `Last Month (${firstDay.toLocaleString('en-US', { month: 'long', year: 'numeric' })})`;
  } else if (
    lower.includes('this month') ||
    lower.includes('current month') ||
    lower.includes('ngayong buwan') ||
    (/\bmonthly\b/i.test(lower) && !explicitMonthTokenMatch)
  ) {
    const firstDay = new Date(currentYear, currentMonth - 1, 1);
    startDate = formatDateToISO(firstDay);
    endDate = todayISO;
    timeframeLabel = `This Month (${firstDay.toLocaleString('en-US', { month: 'long', year: 'numeric' })})`;
  } else if (/\bthe day before yesterday\b|\bday before yesterday\b/i.test(lower)) {
    const d = new Date(today);
    d.setDate(d.getDate() - 2);
    startDate = formatDateToISO(d);
    endDate = startDate;
    timeframeLabel = `2 Days Ago (${startDate})`;
  } else if (/\byesterday\b|\bkahapon\b/i.test(lower)) {
    const yDate = new Date(today);
    yDate.setDate(yDate.getDate() - 1);
    startDate = formatDateToISO(yDate);
    endDate = startDate;
    timeframeLabel = `Yesterday (${startDate})`;
  } else if (/\btoday\b|\bngayon\b|\bkanina\b/i.test(lower)) {
    startDate = todayISO;
    endDate = todayISO;
    timeframeLabel = `Today (${todayISO})`;
  } else if (isoDateMatch) {
    startDate = isoDateMatch[1];
    endDate = isoDateMatch[1];
    timeframeLabel = isoDateMatch[1];
  } else if (monthDayMatch) {
    const singleParsed = parseDateExpression(monthDayMatch[0], today);
    if (singleParsed.hasExplicitDate) {
      startDate = singleParsed.dateStr;
      endDate = singleParsed.dateStr;
      const dObj = parseISOCalendarDate(singleParsed.dateStr);
      timeframeLabel = dObj.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
  } else if (lower.includes('this week') || lower.includes('ngayong linggo')) {
    const startOfWeek = new Date(today);
    const diffToMonday = (today.getDay() + 6) % 7;
    startOfWeek.setDate(today.getDate() - diffToMonday);
    startDate = formatDateToISO(startOfWeek);
    endDate = todayISO;
    timeframeLabel = `This Week (${startDate} to ${endDate})`;
  } else if (
    lower.includes('last week') ||
    lower.includes('past week') ||
    lower.includes('past 7 days') ||
    lower.includes('last 7 days') ||
    lower.includes('nakaraang linggo')
  ) {
    const d = new Date(today);
    d.setDate(d.getDate() - 7);
    startDate = formatDateToISO(d);
    endDate = todayISO;
    timeframeLabel = `Past 7 Days (${startDate} to ${endDate})`;
  } else if (lower.includes('past 30 days') || lower.includes('last 30 days')) {
    const d = new Date(today);
    d.setDate(d.getDate() - 30);
    startDate = formatDateToISO(d);
    endDate = todayISO;
    timeframeLabel = `Past 30 Days (${startDate} to ${endDate})`;
  } else if (lower.includes('past 3 months') || lower.includes('last 3 months')) {
    const d = new Date(today);
    d.setMonth(d.getMonth() - 3);
    startDate = formatDateToISO(d);
    endDate = todayISO;
    timeframeLabel = `Past 3 Months (${startDate} to ${endDate})`;
  } else if (lower.includes('past 6 months') || lower.includes('last 6 months')) {
    const d = new Date(today);
    d.setMonth(d.getMonth() - 6);
    startDate = formatDateToISO(d);
    endDate = todayISO;
    timeframeLabel = `Past 6 Months (${startDate} to ${endDate})`;
  } else if (lower.includes('last year') || lower.includes('nakaraang taon')) {
    const targetY = currentYear - 1;
    startDate = `${targetY}-01-01`;
    endDate = `${targetY}-12-31`;
    timeframeLabel = `Last Year (${targetY})`;
  } else if (lower.includes('this year') || lower.includes('ngayong taon')) {
    startDate = `${currentYear}-01-01`;
    endDate = todayISO;
    timeframeLabel = `This Year (${currentYear})`;
  } else if (explicitMonthTokenMatch) {
    const yearMatch = lower.match(/\b(202[0-9])\b/);
    let targetYear = currentYear;
    if (yearMatch) {
      targetYear = parseInt(yearMatch[1], 10);
    } else if (explicitMonthTokenMatch.index + 1 > currentMonth) {
      targetYear = currentYear - 1;
    }

    const firstDay = new Date(targetYear, explicitMonthTokenMatch.index, 1);
    const lastDay = new Date(targetYear, explicitMonthTokenMatch.index + 1, 0);
    startDate = formatDateToISO(firstDay);
    endDate =
      targetYear === currentYear && explicitMonthTokenMatch.index + 1 === currentMonth
        ? todayISO
        : formatDateToISO(lastDay);
    timeframeLabel = `${firstDay.toLocaleString('en-US', { month: 'long', year: 'numeric' })}`;
  } else {
    const dayOfWeekExpr = parseDateExpression(message, today);
    if (dayOfWeekExpr.hasExplicitDate) {
      startDate = dayOfWeekExpr.dateStr;
      endDate = dayOfWeekExpr.dateStr;
      timeframeLabel = `${dayOfWeekExpr.matchedText || startDate} (${startDate})`;
    } else {
      const yearMatch = lower.match(/\b(202[0-9])\b/);
      if (yearMatch) {
        const targetYear = parseInt(yearMatch[1], 10);
        startDate = `${targetYear}-01-01`;
        endDate = targetYear === currentYear ? todayISO : `${targetYear}-12-31`;
        timeframeLabel = `Year ${targetYear}`;
      }
    }
  }

  // Contextual continuity: If no timeframe was explicitly mentioned in this turn,
  // check recent conversation history to inherit previously queried timeframe (e.g. "How about food?")
  if (!startDate && !endDate && history && history.length > 0) {
    const recentTurns = [...history].reverse().slice(0, 4);
    for (const turn of recentTurns) {
      const prevText = String(turn.text || '');
      if (prevText) {
        const prevFilters = analyzeRagIntent(prevText, ctx);
        if (prevFilters.startDate || prevFilters.endDate) {
          startDate = prevFilters.startDate;
          endDate = prevFilters.endDate;
          timeframeLabel = `${prevFilters.timeframeLabel} (Follow-up)`;
          break;
        }
      }
    }
  }

  return {
    needsRetrieval: true,
    timeframeLabel,
    startDate,
    endDate,
    kind,
    categoryId: matchedCategoryId,
    categoryName: matchedCategoryName,
    creditCardId: matchedCardId,
    creditCardName: matchedCardName,
    propertyId: matchedPropertyId,
    propertyName: matchedPropertyName,
    searchTerm: matchedMerchant,
    isComparison,
  };
}

/**
 * Pure aggregator for retrieved ledger transactions.
 * Accurately separates expenses, income, and inter-vault transfers without truncating totals.
 */
export function aggregateRetrievedTransactions(
  transactions: RetrievedTransaction[]
): RagAggregations {
  let totalExpenses = 0;
  let totalIncome = 0;
  let totalAssetIncome = 0;
  let expenseCount = 0;
  let incomeCount = 0;
  let transferCount = 0;
  const categoryTotals: Record<string, { amount: number; count: number; kind: 'expense' | 'income' }> = {};
  const methodTotals: Record<string, { amount: number; count: number }> = {};
  let highestExpense: { note: string; amount: number; occurredOn: string; method?: string } | null = null;
  let highestIncome: { note: string; amount: number; occurredOn: string; method?: string } | null = null;

  for (const t of transactions) {
    if (t.kind === 'transfer') {
      transferCount += 1;
      continue;
    }

    if (t.kind === 'expense') {
      totalExpenses += t.amount;
      expenseCount += 1;
      if (!highestExpense || t.amount > highestExpense.amount) {
        highestExpense = {
          note: t.note || 'Expense',
          amount: t.amount,
          occurredOn: t.occurredOn,
          method: t.cardName || t.paymentMethod,
        };
      }
    } else if (t.kind === 'income') {
      totalIncome += t.amount;
      incomeCount += 1;
      if (t.propertyName) {
        totalAssetIncome += t.amount;
      }
      if (!highestIncome || t.amount > highestIncome.amount) {
        highestIncome = {
          note: t.note || (t.propertyName ? `${t.propertyName} Income` : 'Income'),
          amount: t.amount,
          occurredOn: t.occurredOn,
          method: t.cardName || t.paymentMethod,
        };
      }
    }

    const catKey = `${t.kind}:${t.categoryName || (t.kind === 'income' && t.propertyName ? 'Asset Revenue' : 'Uncategorized')}`;
    if (!categoryTotals[catKey]) {
      categoryTotals[catKey] = {
        amount: 0,
        count: 0,
        kind: t.kind,
      };
    }
    categoryTotals[catKey].amount += t.amount;
    categoryTotals[catKey].count += 1;

    const methodName = t.cardName || t.paymentMethod || 'cash';
    if (!methodTotals[methodName]) methodTotals[methodName] = { amount: 0, count: 0 };
    methodTotals[methodName].amount += t.amount;
    methodTotals[methodName].count += 1;
  }

  const netCashflow = totalIncome - totalExpenses;
  const count = expenseCount + incomeCount;
  const averageExpense = expenseCount > 0 ? totalExpenses / expenseCount : 0;

  const categoryBreakdown = Object.entries(categoryTotals)
    .map(([compositeKey, data]) => {
      const name = compositeKey.replace(/^(?:expense|income):/, '');
      const baseTotal = data.kind === 'income' ? totalIncome : totalExpenses;
      return {
        name,
        kind: data.kind,
        amount: data.amount,
        count: data.count,
        percentage: baseTotal > 0 ? Math.round((data.amount / baseTotal) * 100) : 0,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const paymentMethodBreakdown = Object.entries(methodTotals)
    .map(([method, data]) => ({
      method,
      amount: data.amount,
      count: data.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    totalExpenses,
    totalIncome,
    netCashflow,
    count,
    expenseCount,
    incomeCount,
    transferCount,
    totalAssetIncome,
    averageExpense,
    highestExpense,
    highestIncome,
    categoryBreakdown,
    paymentMethodBreakdown,
  };
}

/**
 * Executes structured SQL query on Supabase and aggregates results.
 */
export async function retrieveRagFinancialContext({
  supabase,
  userId,
  message,
  ctx,
  history,
}: {
  supabase: any;
  userId: string;
  message: string;
  ctx: UserFinancialContext;
  history?: any[];
}): Promise<RagRetrievalResult> {
  const filters = analyzeRagIntent(message, ctx, history);

  if (!filters.needsRetrieval) {
    return {
      needsRetrieval: false,
      filters,
      transactions: [],
      aggregations: createEmptyAggregations(),
      ragContextText: '',
    };
  }

  try {
    let query = supabase
      .from('bili_transactions')
      .select(`
        id,
        kind,
        amount,
        occurred_on,
        payment_method,
        note,
        created_at,
        category:bili_categories(id, name, kind),
        credit_card:bili_credit_cards(id, name, bank_name, last_4),
        savings:savings_id(id, name, institution_name),
        property:bili_properties(id, name, identifier)
      `)
      .eq('website_id', WEBSITE_ID)
      .eq('user_id', userId)
      .is('deleted_at', null);

    if (filters.startDate) {
      query = query.gte('occurred_on', filters.startDate);
    }
    if (filters.endDate) {
      query = query.lte('occurred_on', filters.endDate);
    }
    if (filters.kind && filters.kind !== 'all') {
      query = query.eq('kind', filters.kind);
    }
    if (filters.categoryId) {
      query = query.eq('category_id', filters.categoryId);
    }
    if (filters.creditCardId) {
      query = query.eq('credit_card_id', filters.creditCardId);
    }
    if (filters.propertyId) {
      query = query.eq('property_id', filters.propertyId);
    }
    if (filters.searchTerm) {
      query = query.ilike('note', `%${filters.searchTerm}%`);
    }

    // Fetch up to 2000 matching rows so period sums & breakdowns are exact;
    // prompt formatter limits itemized rows to top 25 to keep tokens lean.
    query = query
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(2000);

    const { data: rows, error } = await query;

    if (error) {
      console.warn('[Tenvi AI RAG] Query failed:', error);
      return {
        needsRetrieval: false,
        filters,
        transactions: [],
        aggregations: createEmptyAggregations(),
        ragContextText: '',
      };
    }

    const transactions: RetrievedTransaction[] = (rows || []).map((r: any) => ({
      id: r.id,
      kind: r.kind,
      amount: Number(r.amount || 0),
      occurredOn: r.occurred_on,
      paymentMethod: r.payment_method,
      note: r.note || '',
      categoryName: r.category?.name,
      cardName: r.credit_card?.name ? `${r.credit_card.name} (*${r.credit_card.last_4})` : undefined,
      savingsName: r.savings?.name,
      propertyName: r.property?.name,
    }));

    const aggregations = aggregateRetrievedTransactions(transactions);

    // Format prompt text for Gemini
    const ragContextText = formatRagPromptContext({
      filters,
      transactions,
      aggregations,
    });

    return {
      needsRetrieval: true,
      filters,
      transactions,
      aggregations,
      ragContextText,
    };
  } catch (err) {
    console.error('[Tenvi AI RAG] Unexpected retrieval error:', err);
    return {
      needsRetrieval: false,
      filters,
      transactions: [],
      aggregations: createEmptyAggregations(),
      ragContextText: '',
    };
  }
}

/**
 * Helper to format the retrieved RAG records into a high-density, prompt-ready markdown block.
 */
function formatRagPromptContext({
  filters,
  transactions,
  aggregations,
}: {
  filters: RagQueryFilters;
  transactions: RetrievedTransaction[];
  aggregations: RagAggregations;
}): string {
  const parts: string[] = [];

  parts.push('======================================================================');
  parts.push('RETRIEVED HISTORICAL FINANCIAL RECORDS (RAG - SUPABASE DIRECT QUERY):');
  parts.push(`Query Target: ${filters.timeframeLabel}`);
  if (filters.startDate || filters.endDate) {
    parts.push(`Date Range: ${filters.startDate || 'Beginning'} to ${filters.endDate || 'Present'}`);
  }
  if (filters.categoryName) parts.push(`Category Filter: ${filters.categoryName}`);
  if (filters.creditCardName) parts.push(`Credit Card Filter: ${filters.creditCardName}`);
  if (filters.propertyName) parts.push(`Property/Asset Filter: ${filters.propertyName}`);
  if (filters.searchTerm) parts.push(`Search Term: "${filters.searchTerm}"`);
  parts.push(`Total Matching Transactions Found: ${aggregations.count} (${aggregations.expenseCount} expenses, ${aggregations.incomeCount} income)`);

  if (aggregations.count === 0) {
    parts.push('RESULT: No matching income or expense transactions found in the user\'s Tenvi ledger for this timeframe/query.');
    parts.push('Instruction: Politely inform the user that no matching transactions were found for that timeframe or filter in their Tenvi records.');
    parts.push('======================================================================');
    return parts.join('\n');
  }

  // Summary Metrics
  parts.push('\nAGGREGATED SUMMARY METRICS (excluding inter-vault transfers):');
  parts.push(`• Total Expenses (Spending): ₱${aggregations.totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${aggregations.expenseCount} transactions)`);
  parts.push(`• Total Income: ₱${aggregations.totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${aggregations.incomeCount} transactions)`);
  if (aggregations.totalAssetIncome > 0) {
    parts.push(`• Income from Registered Assets/Properties: ₱${aggregations.totalAssetIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
  }
  parts.push(`• Net Cashflow (Income - Expenses): ${aggregations.netCashflow >= 0 ? '+' : '-'}₱${Math.abs(aggregations.netCashflow).toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
  if (aggregations.averageExpense > 0) {
    parts.push(`• Average Expense: ₱${aggregations.averageExpense.toLocaleString('en-US', { minimumFractionDigits: 2 })}`);
  }
  if (aggregations.highestExpense) {
    parts.push(
      `• Highest Expense: ₱${aggregations.highestExpense.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} ("${aggregations.highestExpense.note}" on ${aggregations.highestExpense.occurredOn} via ${aggregations.highestExpense.method})`
    );
  }
  if (aggregations.highestIncome) {
    parts.push(
      `• Highest Income: ₱${aggregations.highestIncome.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} ("${aggregations.highestIncome.note}" on ${aggregations.highestIncome.occurredOn} via ${aggregations.highestIncome.method})`
    );
  }

  if (aggregations.categoryBreakdown.length > 0) {
    parts.push('\nBREAKDOWN BY CATEGORY:');
    for (const cat of aggregations.categoryBreakdown.slice(0, 10)) {
      parts.push(`• [${cat.kind === 'income' ? 'INCOME' : 'EXPENSE'}] ${cat.name}: ₱${cat.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${cat.count} transactions, ${cat.percentage}%)`);
    }
  }

  if (aggregations.paymentMethodBreakdown.length > 0) {
    parts.push('\nBREAKDOWN BY PAYMENT METHOD:');
    for (const m of aggregations.paymentMethodBreakdown.slice(0, 6)) {
      parts.push(`• ${m.method}: ₱${m.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${m.count} transactions)`);
    }
  }

  // Itemized transactions list (top 25 non-transfer records)
  const itemsToShow = transactions.filter((t) => t.kind !== 'transfer').slice(0, 25);
  parts.push(`\nMATCHING LEDGER TRANSACTIONS (Showing top ${itemsToShow.length} records, sorted by date):`);
  itemsToShow.forEach((t, i) => {
    const paymentLabel = t.cardName ? `Card: ${t.cardName}` : `Method: ${t.paymentMethod}`;
    const propLabel = t.propertyName ? ` | Asset: ${t.propertyName}` : '';
    parts.push(
      `${i + 1}. [${t.occurredOn}] ${t.kind.toUpperCase()} ₱${t.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} | Cat: ${t.categoryName || 'General'} | ${paymentLabel}${propLabel} | Note: "${t.note}"`
    );
  });

  parts.push('======================================================================');
  return parts.join('\n');
}

function createEmptyAggregations(): RagAggregations {
  return {
    totalExpenses: 0,
    totalIncome: 0,
    netCashflow: 0,
    count: 0,
    expenseCount: 0,
    incomeCount: 0,
    transferCount: 0,
    totalAssetIncome: 0,
    averageExpense: 0,
    highestExpense: null,
    highestIncome: null,
    categoryBreakdown: [],
    paymentMethodBreakdown: [],
  };
}

function formatDateToISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
