import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const registerSchema = z.object({
  fullName: z.string().min(2, 'Please enter your full name'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const transactionSchema = z
  .object({
    kind: z.enum(['income', 'expense', 'transfer']),
    amount: z.coerce.number().positive('Amount must be greater than zero'),
    categoryId: z.string().uuid().optional().nullable(),
    paymentMethod: z.enum([
      'cash',
      'credit_card',
      'debit_card',
      'gcash',
      'maya',
      'bank_transfer',
    ]),
    creditCardId: z.string().uuid().optional().nullable(),
    savingsId: z.string().uuid().optional().nullable(),
    transferToSavingsId: z.string().uuid().optional().nullable(),
    propertyId: z.string().uuid().optional().nullable(),
    occurredOn: z.string().min(1, 'Please select a date'),
    note: z.string().max(300, 'Note is too long').optional().nullable(),
  })
  .refine(
    (data) => {
      if (data.kind === 'transfer') {
        if (!data.savingsId || !data.transferToSavingsId) {
          return false;
        }
        if (data.savingsId === data.transferToSavingsId) {
          return false;
        }
      }
      return true;
    },
    {
      message: 'Transfer requires distinct source and destination accounts',
      path: ['transferToSavingsId'],
    }
  );

export const creditCardSchema = z
  .object({
    name: z.string().min(2, 'Card nickname is required (e.g. BDO Gold)'),
    bankName: z.string().min(2, 'Bank name is required (e.g. BDO, BPI, UnionBank)'),
    last4: z
      .string()
      .length(4, 'Enter exactly the last 4 digits')
      .regex(/^\d{4}$/, 'Must be 4 numbers'),
    creditLimit: z.coerce.number().min(0, 'Credit limit cannot be negative').default(0),
    statementDay: z.coerce
      .number()
      .int()
      .min(1, 'Day must be between 1 and 31')
      .max(31, 'Day must be between 1 and 31'),
    dueDateMode: z.enum(['fixed_day', 'days_after_statement']).default('fixed_day'),
    dueDay: z.coerce
      .number()
      .int()
      .min(1, 'Day must be between 1 and 31')
      .max(31, 'Day must be between 1 and 31')
      .optional(),
    paymentDueDays: z.coerce
      .number()
      .int()
      .min(1, 'Payment window must be between 1 and 60 days')
      .max(60, 'Payment window must be between 1 and 60 days')
      .optional()
      .nullable(),
    shiftWeekendDueDate: z.boolean().default(true),
    colorTheme: z.string().default('slate'),
    remindersEnabled: z.boolean().default(true).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.dueDateMode === 'days_after_statement') {
      if (!data.paymentDueDays || data.paymentDueDays < 1 || data.paymentDueDays > 60) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please enter the number of days after statement date (1-60).',
          path: ['paymentDueDays'],
        });
      }
    } else if (!data.dueDay || data.dueDay < 1 || data.dueDay > 31) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Payment due day must be between 1 and 31.',
        path: ['dueDay'],
      });
    }
  });

export const loanSchema = z.object({
  contactId: z.string().uuid().optional().nullable(),
  newContactName: z.string().optional().nullable(),
  amount: z.coerce.number().positive('Loan amount must be greater than zero'),
  reason: z.string().max(200, 'Reason is too long').optional().nullable(),
  loanedOn: z.string().min(1, 'Date is required'),
  dueDate: z.string().optional().nullable(),
  isInstallment: z.boolean().default(false),
  installmentMonths: z.preprocess(
    (val) => (val === '' || val === null || val === undefined || Number(val) <= 0 ? null : Number(val)),
    z.number().int().positive().nullable().optional()
  ),
  monthlyDueDay: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? null : Number(val)),
    z.number().int().min(1).max(31).nullable().optional()
  ),
  monthlyInterestRate: z.preprocess(
    (val) => (val === '' || val === null || val === undefined ? 0 : Number(val)),
    z.number().min(0, 'Interest rate cannot be negative').default(0).optional().nullable()
  ),
  creditCardId: z.string().uuid().optional().nullable(),
  downpaymentAmount: z.coerce.number().min(0, 'Downpayment cannot be negative').default(0).optional().nullable(),
  downpaymentPaymentMethod: z.string().default('cash').optional(),
  borrowerPhone: z.string().optional().nullable().or(z.literal('')),
  borrowerEmail: z.string().email('Invalid email').optional().nullable().or(z.literal('')),
  notifyBorrower: z.boolean().default(true),
});

export const updateLoanSchema = loanSchema.extend({
  loanId: z.string().uuid('Invalid loan ID'),
});

export const loanPaymentSchema = z.object({
  loanId: z.string().uuid(),
  amount: z.coerce.number().positive('Payment amount must be greater than zero'),
  paymentMethod: z.string().default('cash'),
  paidOn: z.string().min(1, 'Payment date is required'),
  note: z.string().max(200).optional().nullable(),
});

export const billSplitSchema = z.object({
  title: z.string().min(2, 'What was this bill for? (e.g. Dinner with Friends)'),
  totalAmount: z.coerce.number().positive('Bill total must be greater than zero'),
  creditCardId: z.string().uuid().optional().nullable(),
  occurredOn: z.string().min(1, 'Date is required'),
  note: z.string().max(200).optional().nullable(),
  participants: z
    .array(
      z.object({
        contactId: z.string().uuid().optional().nullable(),
        name: z.string().min(1, 'Name is required'),
        shareAmount: z.coerce.number().min(0, 'Share amount cannot be negative'),
      })
    )
    .min(1, 'Please add at least one person to split with'),
});

export const savingsAccountSchema = z.object({
  name: z.string().min(2, 'Account or goal nickname is required (e.g. Emergency Fund)'),
  accountType: z.enum(['digital_bank', 'traditional_bank', 'cash', 'ewallet']),
  institutionName: z.string().min(2, 'Please select or enter the bank or account type'),
  accountNumberLast4: z.string().max(8).optional().nullable(),
  currentBalance: z.coerce.number().min(0, 'Balance cannot be negative').default(0),
  targetAmount: z.coerce.number().min(0).optional().nullable(),
  interestRate: z.coerce.number().min(0).max(100).optional().nullable(),
  colorTheme: z.string().default('emerald'),
});

export const savingsBalanceUpdateSchema = z.object({
  id: z.string().uuid(),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  type: z.enum(['deposit', 'withdraw', 'set']),
});

export const savingsQrShareSettingsSchema = z.object({
  accountId: z.string().uuid('Invalid savings account ID'),
  shareEnabled: z.boolean().optional(),
  regenerateToken: z.boolean().optional(),
});

export const notificationSettingsSchema = z.object({
  notifyEmail: z.boolean().default(true),
  emailAddress: z.string().email('Please enter a valid email address').optional().nullable().or(z.literal('')),
  notifySms: z.boolean().default(false),
  phoneNumber: z.string().optional().nullable().or(z.literal('')),
  daysBefore: z.coerce.number().min(1, 'Minimum is 1 day').max(14, 'Maximum is 14 days').default(3),
  loanSmsTemplate: z.string().optional().nullable(),
  loanEmailSubject: z.string().optional().nullable(),
  loanEmailBody: z.string().optional().nullable(),
  cardSmsTemplate: z.string().optional().nullable(),
  cardEmailSubject: z.string().optional().nullable(),
  cardEmailBody: z.string().optional().nullable(),
  smtpEmail: z.string().optional().nullable().or(z.literal('')),
  smtpAppPassword: z.string().optional().nullable().or(z.literal('')),
  httpsmsApiKey: z.string().optional().nullable().or(z.literal('')),
  httpsmsFromNumber: z.string().optional().nullable().or(z.literal('')),
});

export const propertySchema = z.object({
  name: z.string().min(2, 'Property or asset name is required (e.g. Toyota Vios Grab, BGC Studio)'),
  propertyType: z.enum(['vehicle', 'real_estate', 'commercial', 'land', 'equipment', 'other']),
  identifier: z.string().max(50).optional().nullable(),
  estimatedValue: z.coerce.number().min(0, 'Estimated value cannot be negative').default(0),
  purchasePrice: z.coerce.number().min(0).optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  monthlyAmortization: z.coerce.number().min(0).optional().nullable(),
  amortizationDueDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  annualInsuranceAmount: z.coerce.number().min(0).optional().nullable(),
  insuranceRenewalDate: z.string().optional().nullable(),
  expectedIncomeDaily: z.coerce.number().min(0).optional().nullable(),
  expectedIncomeMonthly: z.coerce.number().min(0).optional().nullable(),
  colorTheme: z.string().default('indigo'),
  status: z.enum(['active', 'maintenance', 'inactive', 'sold']).default('active'),
  notes: z.string().max(500).optional().nullable(),
});

export const markStatementPaidSchema = z.object({
  statementId: z.string().uuid('Please provide a valid statement ID'),
  amountPaid: z.coerce.number().positive('Payment amount must be greater than ₱0'),
  paidOn: z.string().optional().nullable(),
  isFullPayment: z.boolean().default(true),
});

export const cardStatementSchema = z.object({
  creditCardId: z.string().uuid('Please select a valid credit card'),
  cycleStart: z.string().optional().nullable(),
  cycleEnd: z.string().min(1, 'Please provide the billing cycle end date'),
  dueDate: z.string().min(1, 'Please provide the payment due date'),
  billedAmount: z.coerce.number().min(0, 'Billed amount cannot be negative'),
  minimumDue: z.coerce.number().min(0, 'Minimum due cannot be negative').default(0),
});

export const liabilitySchema = z.object({
  name: z.string().min(2, 'Liability nickname is required (e.g. BPI Housing Loan)'),
  lenderName: z.string().min(2, 'Lender or bank name is required (e.g. BPI, Metrobank)'),
  liabilityType: z.enum([
    'mortgage',
    'auto_loan',
    'personal_loan',
    'student_loan',
    'business_loan',
    'credit_card_installment',
    'other',
  ]).default('mortgage'),
  originalPrincipal: z.coerce.number().min(0, 'Original principal cannot be negative').default(0),
  currentPrincipalBalance: z.coerce.number().min(0, 'Current principal balance cannot be negative'),
  interestRateType: z.enum(['annual', 'monthly', 'monthly_addon']).default('annual'),
  interestRate: z.coerce.number().min(0, 'Interest rate cannot be negative').default(0),
  annualInterestRate: z.coerce.number().min(0, 'Interest rate cannot be negative').default(0).optional(),
  termMonths: z.coerce.number().int().positive().optional().nullable(),
  monthlyPayment: z.coerce.number().min(0, 'Monthly payment cannot be negative').default(0),
  isAmortizationOverridden: z.boolean().default(false),
  dueDay: z.coerce.number().int().min(1).max(31).optional().nullable(),
  startDate: z.string().optional().nullable(),
  firstPaymentDate: z.string().optional().nullable().or(z.literal('')),
  propertyId: z.string().uuid().optional().nullable().or(z.literal('')),
  linkedAccountType: z.enum(['credit_card', 'savings']).optional().nullable().or(z.literal('')),
  creditCardId: z.string().uuid().optional().nullable().or(z.literal('')),
  savingsId: z.string().uuid().optional().nullable().or(z.literal('')),
  status: z.enum(['active', 'paid_off', 'refinanced', 'defaulted']).default('active'),
  notes: z.string().max(500).optional().nullable(),
  paidInstallmentNumbers: z.array(z.number()).optional().nullable(),
});

export const updateLiabilitySchema = liabilitySchema.extend({
  liabilityId: z.string().uuid('Invalid liability ID'),
});

export const liabilityPaymentSchema = z.object({
  liabilityId: z.string().uuid('Invalid liability ID'),
  amount: z.coerce.number().positive('Payment amount must be greater than zero'),
  principalAmount: z.coerce.number().min(0).optional().nullable(),
  interestAmount: z.coerce.number().min(0).optional().nullable(),
  paidOn: z.string().min(1, 'Payment date is required'),
  savingsAccountId: z.string().uuid().optional().nullable(),
  note: z.string().max(200).optional().nullable(),
});

export const cardInstallmentSchema = z.object({
  creditCardId: z.string().uuid('Please select a valid credit card'),
  merchantName: z.string().min(2, 'Merchant / transaction name is required (e.g. Apple Store)'),
  principal: z.coerce.number().positive('Total purchase amount must be greater than 0'),
  termMonths: z.coerce.number().int().min(1, 'Term must be at least 1 month'),
  monthlyAddonRate: z.coerce.number().min(0, 'Monthly rate cannot be negative').default(0),
  transactionDate: z.string().min(1, 'Please select the transaction date'),
  firstBillingMonth: z.string().optional().nullable().or(z.literal('')),
  monthlyAmortization: z.coerce.number().min(0, 'Monthly amortization cannot be negative'),
  isAmortizationOverridden: z.boolean().default(false),
  notes: z.string().max(500).optional().nullable(),
  paidInstallmentNumbers: z.array(z.number()).optional().nullable(),
});

export const propertyCalendarEventSchema = z.object({
  propertyId: z.string().uuid('Invalid property or asset ID'),
  dates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format (YYYY-MM-DD)'))
    .min(1, 'Please select at least one date'),
  eventType: z.enum(['coding', 'maintenance']),
  note: z.string().max(300, 'Note must be 300 characters or fewer').optional().nullable(),
});

export const uploadLinkSettingsSchema = z.object({
  propertyId: z.string().uuid('Invalid property or asset ID'),
  label: z.string().max(120, 'Label must be 120 characters or fewer').optional().nullable(),
  isActive: z.boolean().default(true),
  staleThresholdHours: z.coerce
    .number()
    .int()
    .min(1, 'Minimum threshold is 1 hour')
    .max(720, 'Maximum threshold is 720 hours (30 days)')
    .default(48),
});

export const verifyRemittanceSchema = z.object({
  remittanceId: z.string().uuid('Invalid remittance ID'),
  decision: z.enum(['verify', 'reject']),
  amount: z.coerce.number().positive('Amount must be greater than zero').optional(),
  coveredDates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format (YYYY-MM-DD)'))
    .min(1)
    .optional(),
  operatorNote: z.string().max(300, 'Note must be 300 characters or fewer').optional().nullable(),
});



