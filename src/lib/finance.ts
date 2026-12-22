import * as XLSX from 'xlsx';
import type { Account, CategoryRule, CurrencyCode, Transaction } from '../types/finance';

export function formatMoney(amount: number, currency: CurrencyCode): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(amount);
}

export function formatTxType(type: Transaction['type']): string {
  if (type === 'income') return 'Ingreso';
  if (type === 'transfer') return 'Transferencia';
  if (type === 'refund') return 'Reintegro';
  return 'Egreso';
}

export function formatTxStatus(status: Transaction['status']): string {
  return status === 'confirmed' ? 'Confirmado' : 'Pendiente';
}

export function formatTxSource(source: Transaction['source']): string {
  switch (source) {
    case 'mercadopago':
      return 'Mercado Pago';
    case 'receipt_ai':
      return 'Comprobante IA';
    case 'import_file':
      return 'Resumen';
    case 'installment_auto':
      return 'Cuotas';
    default:
      return 'Manual';
  }
}

export function computeAccountBalance(account: Account, transactions: Transaction[]): number {
  let balance = account.initialBalance || 0;
  const cutoff = account.balanceCutoffDate || '';
  for (const tx of transactions) {
    if (tx.status !== 'confirmed') continue;
    if (cutoff && tx.occurredAt.slice(0, 10) < cutoff) continue;
    if (tx.accountId === account.id) {
      if (tx.type === 'income' || tx.type === 'refund') balance += tx.amount;
      if (tx.type === 'expense' || tx.type === 'transfer') balance -= tx.amount;
    }
    if (tx.destinationAccountId === account.id && tx.type === 'transfer') {
      balance += tx.amount;
    }
  }
  return balance;
}

export function computeStatementMonth(purchaseDateISO: string, closingDay: number): string {
  const d = new Date(purchaseDateISO);
  const year = d.getFullYear();
  const month = d.getMonth();
  const day = d.getDate();
  const target = day <= closingDay ? new Date(year, month, 1) : new Date(year, month + 1, 1);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`;
}

export function addMonths(ym: string, offset: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function matchLearnedRule(
  rules: CategoryRule[],
  text: string,
  txType: 'income' | 'expense'
): string | undefined {
  const normalized = text.trim().toLowerCase();
  const active = rules
    .filter((r) => r.isActive && r.transactionType === txType)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

  for (const rule of active) {
    const pat = rule.pattern.trim().toLowerCase();
    if (!pat) continue;
    if (rule.matchType === 'exact' && normalized === pat) return rule.categoryId;
    if (rule.matchType === 'contains' && normalized.includes(pat)) return rule.categoryId;
  }
  return undefined;
}

export interface ImportedRow {
  occurredAt: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  currency: CurrencyCode;
  externalId: string;
}

export async function parseStatementFile(file: File, defaultCurrency: CurrencyCode): Promise<ImportedRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const out: ImportedRow[] = [];
  rows.forEach((row, idx) => {
    const keys = Object.keys(row);
    const findVal = (patterns: string[]) => {
      const k = keys.find((key) => patterns.some((p) => key.toLowerCase().includes(p)));
      return k ? row[k] : '';
    };

    const rawDesc = String(findVal(['desc', 'concepto', 'detalle', 'comercio', 'movimiento']) || '').trim();
    const rawAmount = String(findVal(['monto', 'importe', 'amount', 'valor', 'total']) || '')
      .replace(/\$/g, '')
      .replace(/\s/g, '')
      .replace(/\./g, '')
      .replace(',', '.');
    const numeric = Number(rawAmount);
    if (!rawDesc || !numeric || Number.isNaN(numeric)) return;

    const rawDate = findVal(['fecha', 'date', 'dia']);
    let iso = new Date().toISOString();
    if (typeof rawDate === 'number') {
      const parsed = XLSX.SSF.parse_date_code(rawDate);
      if (parsed) {
        iso = new Date(parsed.y, parsed.m - 1, parsed.d).toISOString();
      }
    } else if (rawDate) {
      const d = new Date(String(rawDate));
      if (!Number.isNaN(d.getTime())) iso = d.toISOString();
    }

    out.push({
      occurredAt: iso,
      description: rawDesc.slice(0, 200),
      amount: Math.abs(numeric),
      type: numeric < 0 ? 'expense' : 'income',
      currency: defaultCurrency,
      externalId: `imp_${file.name}_${idx}_${iso.slice(0, 10)}_${Math.abs(numeric)}`
    });
  });

  return out;
}

export const DEFAULT_CATEGORIES: Array<{ name: string; type: 'income' | 'expense'; color: string }> = [
  { name: 'Sueldo / Honorarios', type: 'income', color: '#10b981' },
  { name: 'Inversiones / Rendimientos', type: 'income', color: '#059669' },
  { name: 'Supermercado', type: 'expense', color: '#f59e0b' },
  { name: 'Restaurantes / Delivery', type: 'expense', color: '#f97316' },
  { name: 'Transporte / Combustible', type: 'expense', color: '#3b82f6' },
  { name: 'Vivienda / Expensas', type: 'expense', color: '#6366f1' },
  { name: 'Servicios / Suscripciones', type: 'expense', color: '#8b5cf6' },
  { name: 'Salud / Farmacia', type: 'expense', color: '#ef4444' },
  { name: 'Indumentaria / Compras', type: 'expense', color: '#ec4899' },
  { name: 'Ocio / Salidas', type: 'expense', color: '#14b8a6' }
];
