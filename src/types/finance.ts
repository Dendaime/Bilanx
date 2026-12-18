export type AccountType = 'cash' | 'bank' | 'wallet' | 'credit_card';
export type CurrencyCode = 'ARS' | 'USD';
export type TransactionType = 'income' | 'expense' | 'transfer' | 'refund';
export type TransactionStatus = 'pending' | 'confirmed';
export type IngestionSource =
  | 'manual'
  | 'mercadopago'
  | 'receipt_ai'
  | 'import_file'
  | 'installment_auto';

export interface Account {
  id: string;
  ownerId: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  institution?: string;
  initialBalance: number;
  balanceCutoffDate?: string;
  cbuCvu?: string;
  alias?: string;
  creditLimit?: number;
  closingDay?: number;
  dueDay?: number;
  color?: string;
  isArchived: boolean;
  createdAt: string;
}

export interface Category {
  id: string;
  ownerId: string;
  name: string;
  type: 'income' | 'expense';
  icon?: string;
  color?: string;
  createdAt: string;
}

export interface InstallmentPlan {
  id: string;
  ownerId: string;
  accountId: string;
  categoryId?: string;
  description: string;
  merchant?: string;
  totalAmount: number;
  installmentsCount: number;
  currency: CurrencyCode;
  exchangeRate?: number;
  purchaseDate: string;
  firstStatementMonth: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  ownerId: string;
  type: TransactionType;
  status: TransactionStatus;
  accountId: string;
  destinationAccountId?: string;
  categoryId?: string;
  amount: number;
  currency: CurrencyCode;
  exchangeRate?: number;
  occurredAt: string;
  statementMonth?: string;
  description: string;
  merchant?: string;
  notes?: string;
  installmentPlanId?: string;
  installmentNumber?: number;
  installmentTotal?: number;
  source: IngestionSource;
  externalId?: string;
  idempotencyHash?: string;
  operationNumber?: string;
  counterpartyCbuCvu?: string;
  counterpartyAlias?: string;
  hasReceipt?: boolean;
  linkedTransactionId?: string;
  createdAt: string;
}

export interface CategoryRule {
  id: string;
  ownerId: string;
  pattern: string;
  matchType: 'contains' | 'exact';
  transactionType: 'income' | 'expense';
  categoryId: string;
  priority?: number;
  usageCount?: number;
  isActive: boolean;
  createdAt: string;
}
