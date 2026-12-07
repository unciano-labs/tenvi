<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Tenvi — Single Source of Truth & AI Agent Operating System

---

## 1. MANDATORY AGENT WORKFLOW & SELF-UPDATE PROTOCOL

> [!IMPORTANT]
> **CRITICAL PROTOCOL FOR ALL AI AGENTS (Antigravity, Claude Code, and autonomous subagents):**
> You MUST read this entire file (`/AGENTS.md`) before planning, designing, or modifying any code in this repository. Every instruction, architectural pattern, security boundary, and styling constraint documented here is mandatory and non-negotiable.

### Core Workflow Requirements
1. **Pre-flight Knowledge Review:** Always read `/AGENTS.md` first. Understand the routing model, multi-tenant isolation, Supabase client separation, and strict borderless/gradient-free UI design rules before opening or modifying files.
2. **Follow Strict Conventions:** Never invent alternative conventions or use outdated patterns from earlier Next.js versions (e.g., do NOT create `middleware.ts`; this codebase strictly uses `src/proxy.ts` under Next.js 16).
3. **Strict Quality Gates:** Before submitting any task:
   - Run `npx tsc --noEmit` to ensure zero TypeScript errors.
   - Run `npm run test` (Vitest) to ensure all financial calculation and logic tests pass.
   - Run `npm run check:design` to prevent regression of ADR 0001 (no decorative borders or gradients).
4. **Definition of Done (Self-Update Rule):**
   - **A task is NEVER complete until `/AGENTS.md` is updated.**
   - Before finishing any turn that modifies code, routes, schemas, utilities, or components, the agent **MUST** update `/AGENTS.md`.
   - Update **Section 3 (Architecture & Directory Structure)** if files, routes, or database tables were added, moved, or deleted.
   - Update **Section 6 (Active Memory & State)** at the bottom with:
     - The updated **Current Focus**.
     - A new rolling entry in **Recent Changes (Max 5)** with the date `[YYYY-MM-DD]` and key files touched (deleting the 6th oldest entry so it never bloats).
     - Any resolved or newly discovered **Known Issues & Tech Debt**.
     - Clear **Next Steps**.
   - **Explicit Mandate:** Even if you use internal task artifacts, checklists, or implementation plans (such as in Antigravity or Claude Code task agents), you MUST still write the final state updates directly into `/AGENTS.md` before ending your response.

---

## 2. PROJECT OVERVIEW & COMMANDS

### Domain & Purpose
**Tenvi** (historically and internally prefixed as `bili_`) is a high-precision personal wealth and debt management web application tailored specifically for the Philippine financial ecosystem. It enables individuals and households to track cash flow, manage debt amortization schedules, oversee shared expenses, and manage physical assets with intelligent AI assistance:
- **Banking & Cash Accounts:** Tracking multi-tier accounts across Philippine traditional banks (BDO, BPI, Metrobank, UnionBank, Security Bank, etc.), digital banks (Maya, CIMB, GoTyme, SeaBank, Tonik), and physical cash envelopes.
- **Credit Cards & Billing Cycles:** Statement date and due date calculation, statement generation, payment tracking, limit utilization, and credit card installment amortization.
- **Receivables & Personal Loans:** Tracking money lent to family, friends, or borrowers with interest calculation, installment schedules, downpayment tracking, and SMS/Email reminders.
- **Liabilities & Debt Amortization:** Complete amortization engine handling mortgages, auto loans, personal loans, and BNPL. Supports both annual reducing balance and monthly add-on interest modes, custom payment due days, and automatic account linking (credit card limit locks and savings auto-deductions).
- **Properties & Fixed Assets:** Tracking vehicles, real estate, land, and equipment with valuations, depreciation, expense/income logs, and a secure document vault (OR/CR, insurance policies, deeds) with expiration alerts.
- **Bill Splits:** Splitting restaurant, utility, and travel bills among contacts with partial payment tracking.
- **AI Financial Intelligence:** Gemini 2.5/Flash-powered statement extraction, receipt scanning (OCR via Tesseract.js / PDF-parse), and conversational financial queries with strict daily token rate-limiting.
- **Multi-Tenant System:** Built with tenant isolation using a canonical `WEBSITE_ID` (`65d4f86e-1829-417a-981f-bc7aad7bc953`) and role-based permissions (`admin` vs. `member`).

### Exact Tech Stack (from `package.json`)
| Layer | Technology & Exact Version |
|---|---|
| **Framework** | **Next.js 16.3.5** (App Router, Server Actions, `proxy.ts`) |
| **Runtime & UI** | **React 19.2.8**, **React DOM 19.2.8** |
| **Language** | **TypeScript 5.x** (`strict: true`, target `ES2020`, path alias `@/*` -> `./src/*`) |
| **Styling** | **Tailwind CSS ^4** (via `@tailwindcss/postcss`), `@theme` in `src/app/globals.css`, `tw-animate-css ^1.4.0` |
| **Design System** | shadcn/ui (`base-nova` style), **Base UI (`@base-ui/react ^1.8.0`)**, `class-variance-authority ^0.7.1`, `cn ^0.4.0` |
| **Icons & Font** | `lucide-react ^1.46.0`, `@tabler/icons-react ^3.49.0`, `@iconify/react ^6.0.2`, Inter font |
| **Database & Auth** | **Supabase** (`@supabase/ssr ^0.12.7`, `@supabase/supabase-js ^2.116.0`), PostgreSQL RLS |
| **Form Handling** | `react-hook-form ^7.88.0`, `@hookform/resolvers ^3.10.0`, `zod ^3.24.2` |
| **Charts & Visuals** | `recharts ^3.8.0` |
| **AI & Document OCR** | `@google/genai ^2.24.0` (Gemini API), `tesseract.js ^7.0.0`, `pdf-parse ^1.1.1` |
| **Notifications** | `nodemailer ^10.0.11` (SMTP/Gmail), httpSMS API (SMS gateway), `sonner ^2.0.8` (in-app toasts) |
| **Dates & Numbers** | `date-fns ^4.4.0`, custom Philippine financial engine (`src/lib/finance/`) |
| **Testing & CI** | `vitest ^5.0.3`, `vite ^8.3.4`, custom design rules validator (`scripts/check-design-rules.mjs`) |

### Terminal Commands
```bash
# Development server (runs on http://localhost:3000)
npm run dev

# Full production build
npm run build

# Start production server
npm run start

# Type checking (Strict TypeScript verification)
npx tsc --noEmit

# Run all unit and integration test suites (Vitest)
npm run test

# Run UI/UX responsiveness and layout audit
npm run test:ui

# Verify compliance with Anti-Border & Anti-Gradient Policy (ADR 0001)
npm run check:design

# Linting (ESLint - Note: Flat config migration pending)
npm run lint
```

---

## 3. ARCHITECTURE & DIRECTORY STRUCTURE

### Annotated Directory Map
```
/
├── .agents/                      # Agent customizations and specialized skills
│   └── skills/                   # Domain agent skills (security-audit, ui-ux-tester, ponytail)
│       └── security-audit/       # OWASP/ASVS L2 defensive security auditor & checklists
├── docs/                         # Canonical technical documentation, ADRs, roadmaps
│   ├── adr/                      # Architecture Decision Records (e.g., 0001-borders-policy.md)
│   ├── ui/                       # UI/UX specifications and design constraints
│   ├── ADMIN_AND_MEMBER_DASHBOARD_PLAN.md
│   ├── AUTHENTICATION.md
│   ├── CARDS_REDESIGN_SHADCN_SPEC.md
│   ├── FINTECH_AUDIT_FINDINGS.md
│   ├── INSTALLMENT_AND_AMORTIZATION_ROADMAP.md
│   ├── MVP_ARCHITECTURE_REF.md
│   ├── ONBOARDING.md
│   └── PROJECT_PLAN.md
├── promo/                        # Standalone marketing assets (not part of the Next build)
│   ├── tenvi-properties-tour/    # 45s 16:9 Product Tour with Claims (#19): portfolio valuation → calendar → loans & wear → connected hub → remit → vault (index.html)
│   ├── tenvi-asset-explainer/    # 60s vertical 9:16 Visual Journalism explainer (EN): manual/AI asset ledger → SHA-256 driver link → receipt upload & OCR review (index.html)
│   ├── tenvi-asset-explainer-tl/ # 60s vertical 9:16 Visual Journalism explainer (Tagalog/Filipino): kalendaryo/AI asset ledger → driver link → OCR resibo (index.html)
│   ├── tenvi-ai-opener/          # 30s Tenvi AI opener: voice/chat → asset ledger → OCR → RAG analytics → card float → TenviIcon (index.html + .mp4)
│   ├── tenvi-opener/             # 30s opener: AI → reminders → assets → TenviIcon (index.html + .mp4)
│   └── tenvi-cards-promo/        # 30s promo: add card → colours/patterns → savings → due-date SMS/email (index.html + .mp4)
├── public/                       # Static public assets, PWA icons, manifest.json
├── scripts/                      # Validation, CI, and security scripts
│   ├── audit_ui.mjs              # Mobile, tablet, and responsive viewport auditor
│   ├── check-design-rules.mjs    # Automated scanner enforcing borderless/gradientless design
│   ├── check_headers.py          # Passive live deployment security header & exposure checker
│   └── run_scanners.sh           # Security scanner runner (npm audit, osv-scanner, gitleaks, semgrep)
├── src/
│   ├── proxy.ts                  # Next.js 16 Edge proxy & route protection (replaces middleware.ts)
│   ├── app/                      # Next.js App Router root
│   │   ├── (auth)/               # Unauthenticated auth route group
│   │   │   ├── login/            # Login page & email sign-in
│   │   │   └── register/         # Account registration page
│   │   ├── actions/              # Server Actions ('use server') for mutations
│   │   │   ├── admin/            # Superadmin actions (broadcasts, members, analytics)
│   │   │   ├── ai.ts             # Gemini Vision statement & receipt processing
│   │   │   ├── auth.ts           # Sign in, sign out, password reset mutations
│   │   │   ├── cards.ts          # Credit card CRUD, statement generation, card installments
│   │   │   ├── feedback.ts       # User feedback submission & status updates
│   │   │   ├── inAppNotifications.ts # In-app alert management
│   │   │   ├── liabilities.ts    # Loans & debts owed, amortization schedules, payment sync
│   │   │   ├── loans.ts          # Receivables lent to others, installment tracking
│   │   │   ├── notifications.ts  # Notification preferences & log dispatch
│   │   │   ├── onboarding.ts     # User onboarding checklist progression
│   │   │   ├── properties.ts     # Property & asset mutations, valuation records
│   │   │   ├── propertyCalendar.ts # Property coding & maintenance calendar event mutations
│   │   │   ├── propertyDocuments.ts # Document vault uploads and alert configs
│   │   │   ├── receipts.ts       # Receipt file processing & transaction creation
│   │   │   ├── receivables.ts    # Debtor receivables management
│   │   │   ├── savings.ts        # Bank & cash savings accounts mutations
│   │   │   ├── search.ts         # Global command bar search across all entities
│   │   │   ├── splits.ts         # Group bill split creation & participant logging
│   │   │   ├── statements.ts     # Credit card statement lifecycle
│   │   │   └── transactions.ts   # Income, expense, and transfer transaction mutations
│   │   ├── admin/                # Superadmin portal (analytics, broadcast, feedback, logs, members, settings)
│   │   │   ├── analytics/        # Privacy-safe traffic & retention telemetry
│   │   │   ├── broadcast/        # Member email announcement blasts
│   │   │   ├── feedback/         # Member bug reports & feature suggestions triage
│   │   │   ├── logs/             # Delivery audit trail for Email & SMS notifications
│   │   │   ├── members/          # Member directory, audit trails & account controls
│   │   │   ├── settings/         # System config, gateways (SMTP/httpSMS), logs & AI engine
│   │   │   └── layout.tsx        # Admin layout with AdminSidebar & AdminTopHeader
│   │   ├── api/                  # API Route Handlers (cron jobs, AI streaming, exports, driver remit)
│   │   │   ├── ai/               # AI streaming endpoints & token accounting
│   │   │   ├── cron/             # Scheduled tasks (due date reminders via Bearer auth)
│   │   │   ├── export/           # CSV / JSON financial data export endpoints
│   │   │   ├── qr/[token]/       # Public rate-limited bank/wallet QR image endpoint
│   │   │   ├── remit/[token]/    # Public rate-limited driver boundary screenshot upload API
│   │   │   ├── savings/[id]/qr/  # Authenticated owner savings QR image endpoint
│   │   │   └── telemetry/        # Performance and error reporting
│   │   ├── auth/                 # OAuth callback & email verification routes
│   │   ├── dashboard/            # Protected user dashboard root
│   │   │   ├── cards/            # Credit cards module & statement manager
│   │   │   ├── loans/            # Receivables / money lent tracker
│   │   │   ├── properties/       # Property and vehicle asset tracker + document vault
│   │   │   ├── receivables/      # Detailed receivables breakdown
│   │   │   ├── savings/          # Savings and bank account registry
│   │   │   ├── settings/         # User notification preferences, message templates, data export & theme
│   │   │   ├── splits/           # Bill splits manager
│   │   │   ├── support/          # Support ticketing portal
│   │   │   ├── transactions/     # Comprehensive transaction history & search
│   │   │   ├── DashboardOverviewClient.tsx # Interactive client dashboard leaf
│   │   │   ├── layout.tsx        # Dashboard layout with Sidebar and Top Navigation
│   │   │   ├── loading.tsx       # Tonal skeleton loading states
│   │   │   └── page.tsx          # Server Component fetching dashboard datasets in parallel
│   │   ├── dev/                  # Development sandbox & UI showcase
│   │   ├── qr/[token]/           # Zero-login public scannable & shareable savings QR page
│   │   ├── remit/[token]/        # Asset-scoped no-login driver boundary upload portal
│   │   ├── globals.css           # Tailwind v4 theme variables, design tokens, base CSS
│   │   ├── layout.tsx            # Global HTML layout, ThemeProvider, Sonner Toaster
│   │   ├── page.tsx              # Public landing page
│   │   ├── robots.ts             # SEO robots generator
│   │   └── sitemap.ts            # Dynamic XML sitemap generator
│   ├── components/               # React components directory
│   │   ├── AI/                   # Tenvi AI copilot (TenviAIChat, ChatHeader, WelcomeState, SuggestionChips, ChatMessageList, ChatComposer, RichCards, getSuggestions, mediaUtils)
│   │   ├── Admin/                # Member drawer, broadcast forms, GatewaysPanel, LogsPanel, AiIntelligencePanel, AdminCardTemplatesPanel
│   │   ├── Auth/                 # Login, signup, password reset modal/page forms, TurnstileWidget
│   │   ├── Cards/                # Visual credit card cards, statement cards, utilization dials
│   │   ├── Dashboard/            # Stat cards, recent activity, quick action buttons
│   │   ├── Forms/                # Entity modal forms (LoanModal, LiabilityModal, PropertyModal, SavingsModal, SavingsQrModal, QrImageCropper)
│   │   ├── Landing/              # Landing page marketing sections & interactive demos
│   │   ├── Navigation/           # Desktop sidebar, mobile bottom navigation, headers, NotificationBell
│   │   ├── Notifications/        # Notification dialog, full history browser
│   │   ├── Onboarding/           # Setup checklist & wizard components
│   │   ├── Properties/           # Asset cards, document vault items, ledger calendar, event & remittance modals
│   │   ├── PWA/                  # PWA installation banner & service worker listener
│   │   ├── Settings/             # Profile, security, notification, and SMTP settings forms
│   │   ├── shared/               # Reusable domain-agnostic widgets (currency display, badges)
│   │   ├── theme-provider.tsx    # Next-themes wrapper
│   │   ├── ui/                   # Base UI / shadcn borderless primitive design system
│   │   └── Widgets/              # Approved external widget components & security guards
│   ├── hooks/                    # Reusable React hooks
│   │   ├── use-mobile.ts         # Viewport breakpoint detection (< 768px)
│   │   ├── useInstallmentForm.ts # Shared calculation & schedule generation hook for modals
│   │   ├── usePwaInstall.ts      # PWA prompt listener hook
│   │   ├── useResizeLock.ts      # Debounced window resize jank suppressor for macOS motion
│   │   └── useSpeechRecognition.ts # Web Speech API voice dictation hook for Tenvi AI
│   ├── lib/                      # Core business logic, backend clients, and helpers
│   │   ├── ai/                   # Gemini GenAI client, system prompts, chatSound synthesizer, photo & remittance parsers, RAG (incl. assetLogging.test.ts, chatSound.test.ts)
│   │   ├── analytics/            # Admin aggregation queries
│   │   ├── audit/                # Mutation audit logger (bili_audit_logs)
│   │   ├── auth/                 # Auth guards (requireWebsiteUser, requireWebsiteAdmin, getAuthenticatedUser)
│   │   ├── config/               # System configuration & environment sanitation
│   │   ├── constants.ts          # Canonical IDs (WEBSITE_ID, DEFAULT_ROLE_ID), banks, currencies
│   │   ├── finance/              # Pure financial calculations & amortization engine
│   │   │   ├── accountSync.ts    # Credit card limit locking & savings balance ledger sync
│   │   │   ├── amortizationEngine.ts # Core amortization math (reducing balance vs. add-on)
│   │   │   ├── calculations.ts   # Public calculation facades & formatters
│   │   │   ├── dateResolver.ts   # Statement cycles, month-end clamping, due dates
│   │   │   ├── fx.ts             # Multi-currency conversions
│   │   │   ├── generalLedger.ts  # Double-entry ledger reconciliation
│   │   │   ├── money.ts          # Safe floating-point arithmetic (cents / integer math)
│   │   │   ├── propertyCalendar.ts # Monthly calendar grids, property summaries & batch entry helpers
│   │   │   └── tax.ts            # Philippine tax & withholding calculation
│   │   ├── notifications/        # Email (Nodemailer), SMS (httpSMS), templates, daily dispatcher (dispatcher.ts)
│   │   ├── pwa/                  # Service worker registration & metadata
│   │   ├── savings/              # Savings QR image validation, crop math, share token helpers & unit tests
│   │   ├── security/             # AES-256-GCM encryption, binary image validation, rate limiting, Turnstile
│   │   ├── supabase/             # Supabase clients (client.ts, server.ts)
│   │   ├── support/              # Support tickets database helpers
│   │   ├── utils.ts              # Global utility exports (`cn`)
│   │   └── validations/          # Zod validation schemas (schemas.ts, liabilitySchema, etc.)
│   └── types/                    # TypeScript interfaces & types (index.ts)
└── supabase/
    └── migrations/               # PostgreSQL schema migrations (prefixed bili_*)
```

### File Placement Rules
| If you are creating... | Place it in... | Notes |
|---|---|---|
| **Reusable Primitive UI Component** | `src/components/ui/` | Must be borderless/gradient-free per ADR 0001. Export clean props. |
| **Domain / Feature Component** | `src/components/<Feature>/` | E.g., `src/components/Cards/`, `src/components/Properties/`. |
| **Entity Creation / Edit Modal** | `src/components/Forms/` | Use `prevOpenRef` to prevent keystroke state loss; use `useInstallmentForm` for loans/debts. |
| **Server Action (Mutations)** | `src/app/actions/` | Must start with `'use server'`. Authorize via `requireWebsiteUser()`. |
| **API Route Handler** | `src/app/api/<feature>/route.ts` | Use `NextResponse.json()`. Verify `CRON_SECRET` for cron jobs. |
| **Pure Math / Financial Logic** | `src/lib/finance/` | Pure TypeScript. **Must include a co-located `.test.ts` file**. |
| **Shared Hook** | `src/hooks/` | Prefix with `use`. Client-only. |
| **Zod Schema** | `src/lib/validations/` | Centralize in `schemas.ts` or co-locate specific schema tests. |
| **Global TypeScript Interface** | `src/types/index.ts` | Central source of truth for database rows and action inputs. |

---

## 4. CORE PATTERNS: DATA, AUTH & STATE

### Authentication & Authorization
- **Session Gatekeeping (`src/proxy.ts`):** Next.js 16 uses `src/proxy.ts` (exporting `export async function proxy(request: NextRequest)`). It refreshes Supabase sessions via cookies and protects routes:
  - Any request to `/dashboard*` or `/admin*` without an active session is redirected to `/login?redirect=<path>`.
  - Logged-in users navigating to `/login` or `/register` are redirected to `/dashboard`.
- **Tenant & Website Isolation:** Tenvi is part of a multi-website platform. Every database query **MUST** be scoped to `website_id: WEBSITE_ID` (imported from `@/lib/constants`).
- **Server Auth Guards (`src/lib/auth/guards.ts`):**
  - `getAuthenticatedUser()`: Memoized per request using React `cache()`. Use this in RSC `page.tsx` and layouts.
  - `requireWebsiteUser()`: Enforces that the session exists and the user is enrolled in the website via the `has_website_access` RPC. Returns `{ user, role, isAuthorized, error }`.
  - `requireWebsiteAdmin()`: Enforces admin role via `is_admin` RPC, `getWebsiteUserRole`, or configured admin email (`isUserAdmin(user.email)`).

### Data Fetching & Mutations
- **Server Components Data Fetching:**
  - `page.tsx` files are async Server Components by default.
  - Data is fetched directly from Supabase via `createClient()` from `@/lib/supabase/server`.
  - **Avoid Waterfalls:** Parallelize all top-level queries using `Promise.all([ ... ])` (see `src/app/dashboard/page.tsx`).
  - Always filter by `.eq('website_id', WEBSITE_ID).eq('user_id', user.id).is('deleted_at', null)`.
  - Pass fetched records down to interactive `*Client.tsx` components as props.
- **Server Actions for Mutations:**
  - Defined in `src/app/actions/*.ts` with `'use server'` at the file head.
  - Standard Action Execution Pattern:
    ```typescript
    'use server';

    import { createClient } from '@/lib/supabase/server';
    import { requireWebsiteUser } from '@/lib/auth/guards';
    import { propertySchema } from '@/lib/validations/schemas';
    import { revalidatePath } from 'next/cache';
    import { WEBSITE_ID } from '@/lib/constants';

    export async function createPropertyAction(data: PropertyInput) {
      // 1. Authorize
      const auth = await requireWebsiteUser();
      if (!auth.isAuthorized || !auth.user) {
        return { error: auth.error || 'Unauthorized' };
      }

      // 2. Validate input with Zod
      const parsed = propertySchema.safeParse(data);
      if (!parsed.success) {
        return { error: parsed.error.errors[0]?.message || 'Invalid details' };
      }

      // 3. Perform mutation
      const supabase = await createClient();
      const { data: record, error } = await supabase
        .from('bili_properties')
        .insert({
          website_id: WEBSITE_ID,
          user_id: auth.user.id,
          ...parsed.data,
        })
        .select('id')
        .single();

      if (error) {
        return { error: 'Failed to create record' };
      }

      // 4. Revalidate relevant Next.js routes
      revalidatePath('/dashboard');
      revalidatePath('/dashboard/properties');

      return { success: true, id: record.id };
    }
    ```

### Database & Backend Access Clients
- **Server Component / Server Action Client:**
  ```typescript
  import { createClient } from '@/lib/supabase/server';
  const supabase = await createClient(); // reads/writes cookies via next/headers
  ```
- **Browser Client (Client Components only):**
  ```typescript
  import { createClient } from '@/lib/supabase/client';
  const supabase = createClient();
  ```
- **Admin Service Role Client (Bypasses RLS):**
  ```typescript
  import { createAdminClient } from '@/lib/supabase/server';
  const adminSupabase = createAdminClient();
  ```
  > [!WARNING]
  > `createAdminClient` uses `SUPABASE_SERVICE_ROLE_KEY`. It MUST only be used in server-side operations where RLS bypass is mandatory (e.g., initial user profile enrollment, background cron jobs in `src/app/api/cron/*`, or cross-tenant admin broadcasts). **NEVER import or call this in Client Components.**

### Soft Deletion & Audit Logging
- Tenvi tables implement soft deletion via `deleted_at timestamptz`.
- **Never perform hard `DELETE` queries** on transactions, credit cards, loans, liabilities, savings accounts, or properties. Always update:
  `.update({ deleted_at: new Date().toISOString() }).eq('id', id)`
- Log financial mutations using `logAuditEntry` from `@/lib/audit/logger`.

### Error Handling & Action Responses
- All Server Actions must return a standardized object:
  - On failure: `{ error: string }`
  - On success: `{ success: true, ...additionalData }`
- Client components inspect `res.error`:
  - If present: display toast via `toast.error(res.error)`.
  - If success: display toast via `toast.success('...')`, close modal, and reset form state.

---

## 5. STRICT CODING & NEXT.JS RULES

### Next.js 16 Breaking Conventions
- **No `middleware.ts`:** Next.js 16 deprecates `middleware.ts` in favor of `src/proxy.ts`. Do not re-create `middleware.ts`.
- **Asynchronous Route Contexts:** In Next.js 16, page props `params` and `searchParams` are Promises:
  ```typescript
  // CORRECT (Next.js 16)
  export default async function Page({
    params,
    searchParams,
  }: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ [key: string]: string | undefined }>;
  }) {
    const { id } = await params;
    const search = await searchParams;
    ...
  }
  ```

### Server vs. Client Components
- **Default to React Server Components (RSC):** Never add `'use client'` to a `page.tsx` or layout.
- **Leaf-Only Interactivity:** Add `'use client'` only to the smallest leaf components that require browser APIs, React state (`useState`, `useEffect`), or form interactivity.
- Follow the established architecture: `page.tsx` (RSC) -> passes data to `<Feature>Client.tsx` (`'use client'`).

### TypeScript Strictness
- `"strict": true` is enforced in `tsconfig.json`.
- **Strictly ban `any`:** Create explicit types or extend existing types from `src/types/index.ts`.
- All database records must map to an interface in `src/types/index.ts`.
- Form inputs must be inferred directly from Zod schemas: `type FormInput = z.infer<typeof mySchema>`.

### Styling & UI Conventions: ADR 0001 (Borders & Gradients Policy)
> [!CAUTION]
> **Tenvi enforces a strict ANTI-BORDER and ANTI-GRADIENT policy (ADR 0001).**
> Any agent violating these rules will break CI (`npm run check:design`).

1. **No Decorative Borders:**
   - **BANNED:** `border`, `border-t`, `border-b`, `border-border`, `border-slate-200`, `divide-y`, `divide-x`.
   - **ALLOWED ALTERNATIVE:** Use tonal wells (`bg-muted/40`, `bg-muted/60`, `bg-card`), elevation shadows (`shadow-card`, `shadow-lift`, `shadow-sm`), and organic spacing (`gap-4`, `space-y-4`).
   - **ACCESSIBILITY EXCEPTION (WCAG 1.4.11):** Minimal 1px neutral boundary on interactive state controls only (e.g. unchecked Checkboxes, Switch tracks, or `:focus-visible` rings).
2. **No Gradients:**
   - **BANNED:** `bg-gradient-to-*`, gradient text, gradient borders.
   - **ALLOWED ALTERNATIVE:** Pure solid hex/HSL tokens defined in `src/app/globals.css` (e.g., `bg-card`, `bg-surface`, `text-primary`).
3. **Touch Targets & Sizing:**
   - Inputs, buttons, and select triggers must have a minimum height of **48px** (`h-12` or `min-h-12`) on mobile/default to comply with WCAG 2.5.5 touch target size. Compact desktop controls may use **40px** (`h-10`).
   - Inputs must use **16px font size (`text-base` or `text-sm sm:text-base`)** to prevent iOS Safari auto-zoom.
4. **Class Merging:** Always use `cn(...)` imported from `@/lib/utils` (or `cn`).
5. **Layout System (globals.css utilities):**
   - Page headers: `<div className="page-header"><div>{h1.text-display + description}</div><div className="page-header-actions">…</div></div>` — wraps intrinsically, never crushes the title.
   - Stat rows: `grid-fluid gap-4 [--grid-min:14rem]`; item lists: `grid-fluid-fill gap-4 [--grid-min:18rem]`.
   - Page content is `@container/main` (dashboard + admin layouts). Use container variants (`@xl/main:`, `@3xl/main:`, `@5xl/main:`) for in-page layout, NOT viewport `lg:/xl:` — the 256px sidebar appears at `lg` (1024px), so content is only ~700px wide at 1024.
   - App shell breakpoint is `lg`: below 1024px (phones + tablets) = top header + sheet menu + bottom nav (`MobileNav`, `lg:hidden`, z-40); ≥1024px = shadcn sidebar (`useIsMobile(1024)` in `ui/sidebar.tsx`).
6. **Type Scale:** `text-display` (page h1, fluid), `text-title` (section/card titles), `text-label` (13px meta & stat labels, sentence case), `text-figure` (key money figures, fluid). Add `num` (tabular numerals) to every money/count figure. No tracked-out ALL-CAPS eyebrow labels.
7. **Color & Elevation:** Brand blue `--primary` is `#3f6bf0` (AA-safe shade of the original `#5d87ff`; dark mode uses `#7c9cff` with ink foreground). Text greens use `text-success` (#0a7d6a), never light teal `#13deb9`. Elevation: tonal well `bg-muted/50` (nested groups) → `shadow-card` (resting cards) → `shadow-lift` (menus, hovered *interactive* cards only) → `shadow-overlay` (dialogs/sheets). Radius: controls `rounded-xl`, cards `rounded-2xl`, one feature surface per page `rounded-3xl`.
8. **Motion System (single source of truth in `@theme`):** easings `--ease-in-out` (movement/exits), `--ease-out` (entrances), `--ease-spring-press` / `--ease-spring-pop` / `--ease-spring-soft` (CSS `linear()` damped springs; small elements bounce more, large panels barely overshoot); durations `--motion-fast` 180ms, `--motion-base` 340ms, `--motion-settle` 640ms. Tailwind syntax: `duration-(--motion-fast) ease-(--ease-in-out)`. Buttons get the press spring globally (don't add `active:scale-*`). Use `motion-pop-in` + `--stagger` only for items appearing from user action; `motion-surface` for clickable cards. Animate only transform/opacity (expand/collapse via grid-rows 0fr→1fr); never `transition-all`. Reduced motion is handled globally.

### Naming & Path Imports
- **Path Aliases:** ALWAYS use `@/...` (e.g., `@/components/ui/button`, `@/lib/supabase/server`, `@/types`). Never use relative traversal (`../../`).
- **Components:** PascalCase (e.g., `CardInstallmentModal.tsx`, `StatCard.tsx`).
- **Utilities & Actions:** camelCase (e.g., `amortizationEngine.ts`, `accountSync.ts`, `liabilities.ts`).
- **Tests:** Co-locate tests with code using `<filename>.test.ts` or `<filename>.test.tsx`.

### Anti-Patterns (What NOT To Do)
- **DO NOT** import server-only modules (`@/lib/supabase/server`, `nodemailer`, `next/headers`, `crypto`, `fs`) into Client Components (`'use client'`).
- **DO NOT** use native browser `alert()`, `confirm()`, or `prompt()`. Use Sonner (`toast.error()`, `toast.success()`) or `<AlertDialog>`.
- **DO NOT** perform hard deletes on core entities; update `deleted_at = new Date().toISOString()`.
- **DO NOT** hardcode tenant IDs; always reference `WEBSITE_ID` from `@/lib/constants`.
- **DO NOT** add raw borders or gradients to UI elements.
- **DO NOT** delete or overwrite the Next.js agent rule comment block at the top of this file.

---

## 6. ACTIVE MEMORY & STATE (DYNAMIC SCRATCHPAD)

> [!NOTE]
> **Agent Protocol:** This section must be reviewed and updated by the AI agent at the end of EVERY turn modifying code. Keep the rolling recent changes log capped at the 5 most recent entries (delete the oldest when adding a new one).

### Current Focus
- Tenvi Properties & Assets 45-Second 16:9 Product Tour (`promo/tenvi-properties-tour/index.html`) + Promo/Explainer Suite: Built standalone double-clickable `1920×1080` product tour in the `#19 Product Tour Alternating with Claims` style showcasing portfolio equity, multi-asset roster, 31-day ledger calendar, 55/45 split loan amortization & depreciation, connected asset tree, zero-login driver verification, 60/30/15-day Document Vault radar, and side-by-side brand lockup.

### Recent Changes (Max 5)
1. `[2026-12-07]`: Tenvi Properties & Assets 45s 16:9 Product Tour (`bang-motion`): Built `promo/tenvi-properties-tour/index.html` (`1920×1080`, `45.0s`, 10 beats) following `#19 Tur produk berselang klaim` with distinct warm architectural limestone (`#F6F5F0`) ↔ deep pine slate (`#0E2923 -> #143D33`) palette, `Space Grotesk` + `Inter` typography, architectural underline reveals, rotating wireframe arcs, 31-day operating calendar UI, 55/45 split financing/depreciation breakdown, connected 4-pillar hub tree, 60/30/15-day Document Vault expiry radar, side-by-side portfolio lockup, and Web Audio UI chimes. Verified across all 10 beats via headless Chrome CDP screenshots (`SCENE_COUNT=0`, zero clipping). (Files: `promo/tenvi-properties-tour/index.html`, `AGENTS.md`).
2. `[2026-12-07]`: Filipino / Tagalog Version of 60s Asset Visual Journalism Explainer (`bang-motion`): Built `promo/tenvi-asset-explainer-tl/index.html` (`1080×1920` 9:16 vertical, Tagalog/Taglish copy, zero VO) matching the 8-zone `starter-explainer-jurnalisme.html` camera rig, documentary Web Audio SFX (`sfxStamp`, `sfxSwipe`, `sfxWhoosh`, `sfxLock`), tightened trailing punctuation attachment, and word-synchronized yellow/red highlighter sweeps. Verified all 8 Tagalog zones via headless Chrome CDP screenshots (`SCENE_COUNT=0`, zero clipping). (Files: `promo/tenvi-asset-explainer-tl/index.html`, `AGENTS.md`).
3. `[2026-12-07]`: Tenvi Asset, Driver Link & Receipt 60s Visual Journalism Explainer (`bang-motion`): Built `promo/tenvi-asset-explainer/index.html` (`1080×1920` 9:16 vertical, zero VO) using `starter-explainer-jurnalisme.html` rig across 8 spatial world zones (`into -> settle -> look -> home` push-through transitions, zero `.scene` `<section>` toggles). Highlights manual 31-day asset calendar logging, Tenvi AI natural-language asset wiring (`NO DATE? ASKS FIRST`), SHA-256 scoped driver links (`20/hr IP`, `48h stale threshold`), pre-filled `"Boundary"` receipt uploads (`≤ 8 MB`), Gemini Vision + duplicate `409` fraud screening, side-by-side owner verification, and synthesized Web Audio documentary SFX (`sfxStamp`, `sfxSwipe`, `sfxWhoosh`, `sfxLock`). Visually verified across key 9:16 frames via Chrome CDP (`SCENE_COUNT=0`). (Files: `promo/tenvi-asset-explainer/index.html`, `AGENTS.md`).
4. `[2026-12-06]`: Tenvi AI 30-Second Opener & 60fps MP4 (`bang-motion`): Created standalone deterministic `1920×1080` 9-beat opener in `promo/tenvi-ai-opener/index.html` using `Tur produk berselang klaim (#19)` with Editorial Pearl (`#F8F9FA`) ↔ Deep Slate Horizon (`#090E17 -> #1E293B`), `Fraunces` + `Inter` typography, SVG directional motion blur, synchronized Web Audio chimes, live SVG donut chart, 3D elevated BDO Titanium card float showcase, official `TenviIcon` squircle lockup, and hidden `?debug=1` scrub bar. Rendered deterministic 1,800-frame 60 fps `promo/tenvi-ai-opener/tenvi-ai-opener.mp4` (`h264`/`aac` `faststart`, `91 MB`) via Chrome CDP + FFmpeg (`-crf 13 -tune grain`) and inspected decoded MP4 frames for zero banding and sharp grain retention. (Files: `promo/tenvi-ai-opener/{index.html,tenvi-ai-opener.mp4}`, `AGENTS.md`).
5. `[2026-12-06]`: Tenvi AI Monthly/Date Total Spending & Income Analytics: Upgraded `ragRetriever.ts`, `financialContext.ts`, `financialParser.ts`, and `guardrails.ts` so Tenvi AI accurately analyzes combined or separate general total spending, total income (including asset revenue breakdown), and net cash flow across any month or date parameter (`this month`, `last month`, abbreviated/full months, `today`, `yesterday`, explicit `Dec 5` / `YYYY-MM-DD`, date ranges, and month comparisons). Fixed `kind` resolution when both spending & income are queried (`kind: 'all'`), excluded `transfer` rows from income/spending totals in both `fetchUserFinancialContext` and `aggregateRetrievedTransactions`, raised RAG query cap from 60 to 2000 for exact sums, fixed `sept` parsing and `"may"` false positives, and added comprehensive tests in `src/lib/ai/ragRetriever.test.ts`. (Files: `src/lib/ai/{guardrails,ragRetriever,ragRetriever.test,financialParser,financialContext}.ts`, `AGENTS.md`).

### Known Issues & Tech Debt
1. **ESLint 9 Flat Config Migration:** `npm run lint` fails because ESLint v9 expects `eslint.config.mjs` (flat configuration) while the project currently lacks the migrated config file.
2. **Sidebar collapse animates width:** shadcn `ui/sidebar.tsx` animates the gap `width` (380ms ease-in-out) when collapsing; content reflows during the transition. Acceptable trade-off; a transform-based rewrite would be needed to remove it.
3. **DashboardTourSpotlight:** highlight still animates position/size (not transform-only), and several `data-tour` targets it references (savings card, cash-flow card, record button) don't exist in the current dashboard markup.
4. **Third-party "Talk to us" voice widget** (`VoiceAgentWidget`, external telli script) renders cramped text in its bubble; styling is inside the vendor script.
5. **Unpolished in the UI pass:** `src/components/Notifications/*` (NotificationTemplatesEditor tabs in settings) and modal field labels still in Title Case in cards modals. (`src/components/AI/*` internals refreshed 2026-12-06.)
6. **Turnstile** needs ≥300px width; on 320px phones it can overflow (compact mode would be a behavior change).

### Next Steps
1. Verify/run any remaining earlier Supabase migrations if not yet applied (`20261130_bili_credit_cards_dynamic_due_date.sql`, `20261201_bili_property_calendar_events.sql`, `20261202_bili_property_remittances.sql`); `20261204_bili_savings_qr_codes.sql` and `20261204_bili_liabilities_monthly_interest_rate.sql` have been applied.
2. Decide on the brand-blue shift (#5d87ff → #3f6bf0 for WCAG AA) — revert is a one-token change in `globals.css` `:root` if the original shade is preferred.
3. Polish `src/components/Notifications/*` and the AI chat panel internals with the same layout/motion system.
4. Guide user to add `CRON_SECRET` to their Vercel Project Environment Variables so Vercel automated daily cron triggers `/api/cron/notifications` with valid authorization.
5. Promo MP4s are ~100 MB (crf 12, grain-safe); make lighter web copies if needed. Consider deleting the unused template logos in `public/images/logos/`.
6. Keep `/AGENTS.md` updated as the mandatory final step for every subsequent task.
