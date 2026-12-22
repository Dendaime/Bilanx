import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CreditCard,
  ExternalLink,
  FileSpreadsheet,
  Hand,
  Inbox,
  LayoutDashboard,
  Link2,
  LogIn,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Scale,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Wallet,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  logoutUser,
  OperationType,
  signInWithGoogle
} from './lib/firebase';
import {
  addMonths,
  computeAccountBalance,
  computeStatementMonth,
  DEFAULT_CATEGORIES,
  formatMoney,
  formatTxSource,
  formatTxStatus,
  formatTxType,
  matchLearnedRule,
  parseStatementFile
} from './lib/finance';
import type {
  Account,
  AccountType,
  Category,
  CategoryRule,
  CurrencyCode,
  InstallmentPlan,
  Transaction,
  TransactionType
} from './types/finance';

type Tab = 'dashboard' | 'inbox' | 'transactions' | 'cards' | 'accounts';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [installmentPlans, setInstallmentPlans] = useState<InstallmentPlan[]>([]);
  const [rules, setRules] = useState<CategoryRule[]>([]);

  const [showTxModal, setShowTxModal] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedPendingIds, setSelectedPendingIds] = useState<string[]>([]);

  // Form states for new transaction
  const [txType, setTxType] = useState<TransactionType>('expense');
  const [txAccountId, setTxAccountId] = useState('');
  const [txDestAccountId, setTxDestAccountId] = useState('');
  const [txCategoryId, setTxCategoryId] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txCurrency, setTxCurrency] = useState<CurrencyCode>('ARS');
  const [txExchangeRate, setTxExchangeRate] = useState('1200');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txDesc, setTxDesc] = useState('');
  const [txMerchant, setTxMerchant] = useState('');
  const [txInstallments, setTxInstallments] = useState('1');

  // Form states for new account
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('wallet');
  const [accCurrency, setAccCurrency] = useState<CurrencyCode>('ARS');
  const [accInstitution, setAccInstitution] = useState('');
  const [accInitial, setAccInitial] = useState('0');
  const [accCutoffDate, setAccCutoffDate] = useState('');
  const [accCbu, setAccCbu] = useState('');
  const [accAlias, setAccAlias] = useState('');
  const [accClosing, setAccClosing] = useState('25');
  const [accDue, setAccDue] = useState('5');

  // Inline edit initial balance & cutoff date for existing accounts
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [editAccInitial, setEditAccInitial] = useState('0');
  const [editAccCutoff, setEditAccCutoff] = useState('');

  // Category CRUD & Parametrización state
  const [paramSubTab, setParamSubTab] = useState<'accounts' | 'categories' | 'rules' | 'sync' | 'shortcuts'>('accounts');
  const [pendingReturnContext, setPendingReturnContext] = useState<{
    txId: string;
    field: 'account' | 'category';
  } | null>(null);
  const [inboxNotesDraft, setInboxNotesDraft] = useState('');
  const [inboxAmountDraft, setInboxAmountDraft] = useState('');
  const [inboxDescDraft, setInboxDescDraft] = useState('');
  const [inboxTypeDraft, setInboxTypeDraft] = useState<TransactionType>('expense');
  const [nettingTx, setNettingTx] = useState<Transaction | null>(null);
  const [nettingSearch, setNettingSearch] = useState('');
  const [nettingStatusFilter, setNettingStatusFilter] = useState<'all' | 'pending' | 'confirmed'>('all');
  const [nettingSelectedIds, setNettingSelectedIds] = useState<string[]>([]);
  const [txLinkedId, setTxLinkedId] = useState('');

  const [mpManualOpen, setMpManualOpen] = useState(false);
  const [mpManualInput, setMpManualInput] = useState('');

  // Modal de edición completa de movimiento en Movimientos
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editTxType, setEditTxType] = useState<TransactionType>('expense');
  const [editTxAccountId, setEditTxAccountId] = useState('');
  const [editTxDestAccountId, setEditTxDestAccountId] = useState('');
  const [editTxCategoryId, setEditTxCategoryId] = useState('');
  const [editTxAmount, setEditTxAmount] = useState('');
  const [editTxCurrency, setEditTxCurrency] = useState<CurrencyCode>('ARS');
  const [editTxDate, setEditTxDate] = useState('');
  const [editTxDesc, setEditTxDesc] = useState('');
  const [editTxMerchant, setEditTxMerchant] = useState('');
  const [editTxNotes, setEditTxNotes] = useState('');
  const [editTxStatus, setEditTxStatus] = useState<Transaction['status']>('confirmed');

  // Modo Conciliación
  const [showReconcileModal, setShowReconcileModal] = useState(false);
  const [recAccountId, setRecAccountId] = useState('');
  const [recFrom, setRecFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [recTo, setRecTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [recBusy, setRecBusy] = useState(false);
  const [recStatus, setRecStatus] = useState('');
  const [recRows, setRecRows] = useState<
    Array<{
      occurredAt: string;
      description: string;
      amount: number;
      type: 'income' | 'expense';
      currency: CurrencyCode;
      externalId: string;
    }>
  >([]);
  const [recResult, setRecResult] = useState<{
    matched: Array<{ statement: (typeof recRows)[number]; bilanx: Transaction }>;
    missingInBilanx: Array<(typeof recRows)[number]>;
    extraInBilanx: Transaction[];
  } | null>(null);
  const [recGroups, setRecGroups] = useState<
    Array<{ id: string; realIds: string[]; bilanxIds: string[] }>
  >([]);
  const [recSelectedRealIds, setRecSelectedRealIds] = useState<string[]>([]);
  const [recSelectedBilanxIds, setRecSelectedBilanxIds] = useState<string[]>([]);
  const [recOnlyUnmatched, setRecOnlyUnmatched] = useState(false);

  // Filtros y orden por columna en Conciliación
  const [recRealSearch, setRecRealSearch] = useState('');
  const [recRealType, setRecRealType] = useState<'all' | 'income' | 'expense'>('all');
  const [recRealSort, setRecRealSort] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');
  const [recBilanxSearch, setRecBilanxSearch] = useState('');
  const [recBilanxType, setRecBilanxType] = useState<'all' | 'income' | 'expense' | 'transfer' | 'refund'>('all');
  const [recBilanxSort, setRecBilanxSort] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');

  // Conciliaciones guardadas en el mismo módulo
  type SavedReconciliation = {
    id: string;
    name: string;
    accountId: string;
    accountName: string;
    from: string;
    to: string;
    savedAt: string;
    rows: typeof recRows;
    groups: Array<{ id: string; realIds: string[]; bilanxIds: string[] }>;
  };
  const [showSavedRecs, setShowSavedRecs] = useState(false);
  const [savedRecs, setSavedRecs] = useState<SavedReconciliation[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem('bilanx-reconciliations');
      return raw ? (JSON.parse(raw) as SavedReconciliation[]) : [];
    } catch {
      return [];
    }
  });
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleMatchType, setNewRuleMatchType] = useState<'contains' | 'exact'>('contains');
  const [newRuleTxType, setNewRuleTxType] = useState<'expense' | 'income'>('expense');
  const [newRuleCategoryId, setNewRuleCategoryId] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatType, setNewCatType] = useState<'expense' | 'income'>('expense');
  const [newCatColor, setNewCatColor] = useState('#f59e0b');
  const [catFilterType, setCatFilterType] = useState<'all' | 'expense' | 'income'>('all');
  const [catSearch, setCatSearch] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<'expense' | 'income'>('expense');

  // Theme (dark / light) & Carga dropdown menu
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    return window.localStorage.getItem('bilanx-theme') === 'light' ? 'light' : 'dark';
  });
  const [showCargaMenu, setShowCargaMenu] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  // Inbox search, filter & sort state
  const [inboxSearch, setInboxSearch] = useState('');
  const [inboxTypeFilter, setInboxTypeFilter] = useState<'all' | 'expense' | 'income' | 'transfer' | 'refund'>('all');
  const [inboxAccountFilter, setInboxAccountFilter] = useState('all');
  const [inboxDateField, setInboxDateField] = useState<'occurredAt' | 'createdAt'>('occurredAt');
  const [inboxDateFrom, setInboxDateFrom] = useState('');
  const [inboxDateTo, setInboxDateTo] = useState('');
  const [inboxSortBy, setInboxSortBy] = useState<
    'occurredAt_desc' | 'occurredAt_asc' | 'createdAt_desc' | 'createdAt_asc' | 'amount_desc' | 'amount_asc'
  >('occurredAt_desc');

  // Receipt viewer modal state (Hotelab-style zoom, pan, rotate)
  const [receiptModal, setReceiptModal] = useState<{
    title: string;
    mimeType: string;
    dataUrl: string;
  } | null>(null);
  const [receiptZoom, setReceiptZoom] = useState(1);
  const [receiptRotation, setReceiptRotation] = useState(0);
  const [receiptPanMode, setReceiptPanMode] = useState(true);
  const [receiptPan, setReceiptPan] = useState({ x: 0, y: 0 });
  const [receiptDragging, setReceiptDragging] = useState(false);
  const receiptDragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [expandedInboxId, setExpandedInboxId] = useState<string | null>(null);
  const [bridgeAccountId, setBridgeAccountId] = useState('');

  // iOS Shortcut key state
  const [shortcutKey, setShortcutKey] = useState('');
  const [shortcutBusy, setShortcutBusy] = useState(false);
  const [copiedField, setCopiedField] = useState<'url' | 'key' | null>(null);

  // Mercado Pago sync state
  const [mpToken, setMpToken] = useState('');
  const [mpAccountId, setMpAccountId] = useState('');
  const [mpConnected, setMpConnected] = useState(false);
  const [mpEditingToken, setMpEditingToken] = useState(false);
  const [mpBeginDate, setMpBeginDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d.toISOString().slice(0, 10);
  });
  const [mpEndDate, setMpEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Transactions filter state
  const [searchText, setSearchText] = useState('');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all');
  const [filterAccountId, setFilterAccountId] = useState('');
  const [filterCategoryId, setFilterCategoryId] = useState('');

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mp_connected') === '1') {
      setStatusMsg('¡Mercado Pago conectado correctamente! Ya podés sincronizar tus movimientos.');
      setMpConnected(true);
      setActiveTab('inbox');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.get('mp_error')) {
      setStatusMsg(`Error de Mercado Pago: ${params.get('mp_error')}`);
      setActiveTab('inbox');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setMpConnected(false);
      return;
    }
    let cancelled = false;
    user
      .getIdToken()
      .then((idToken) =>
        fetch('/api/mercadopago/status', {
          headers: { Authorization: `Bearer ${idToken}` }
        })
      )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setMpConnected(Boolean(data.connected));
        if (data.defaultAccountId) {
          setMpAccountId((prev) => prev || data.defaultAccountId);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem('bilanx-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (receiptModal) {
      setReceiptZoom(1);
      setReceiptRotation(0);
      setReceiptPan({ x: 0, y: 0 });
      setReceiptPanMode(true);
    }
  }, [receiptModal]);

  useEffect(() => {
    if (activeTab === 'accounts' && paramSubTab === 'shortcuts' && user && !shortcutKey) {
      void loadShortcutKey();
    }
  }, [activeTab, paramSubTab, user, shortcutKey]);

  async function loadShortcutKey() {
    if (!user) return;
    setShortcutBusy(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/shortcut-key', {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      const data = await res.json();
      if (res.ok && data.key) {
        setShortcutKey(data.key);
      }
    } catch {
      // ignore
    } finally {
      setShortcutBusy(false);
    }
  }

  async function handleGenerateShortcutKey() {
    if (!user) return;
    setShortcutBusy(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/shortcut-key', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo generar la clave.');
      setShortcutKey(data.key || '');
      setStatusMsg('Clave de Atajo generada. Copiala y pegala en el Atajo de tu iPhone.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error generando clave de Atajo.');
    } finally {
      setShortcutBusy(false);
    }
  }

  async function copyShortcutValue(value: string, field: 'url' | 'key') {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setStatusMsg('No se pudo copiar automáticamente. Copialo manualmente.');
    }
  }

  useEffect(() => {
    if (!user) {
      setAccounts([]);
      setCategories([]);
      setTransactions([]);
      setInstallmentPlans([]);
      setRules([]);
      return;
    }

    const unsubs = [
      onSnapshot(
        query(collection(db, 'accounts'), where('ownerId', '==', user.uid)),
        (snap) => setAccounts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Account, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'accounts')
      ),
      onSnapshot(
        query(collection(db, 'categories'), where('ownerId', '==', user.uid)),
        (snap) => setCategories(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'categories')
      ),
      onSnapshot(
        query(collection(db, 'transactions'), where('ownerId', '==', user.uid)),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))
            .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
          setTransactions(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
      ),
      onSnapshot(
        query(collection(db, 'installmentPlans'), where('ownerId', '==', user.uid)),
        (snap) =>
          setInstallmentPlans(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InstallmentPlan, 'id'>) }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'installmentPlans')
      ),
      onSnapshot(
        query(collection(db, 'categoryRules'), where('ownerId', '==', user.uid)),
        (snap) => setRules(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CategoryRule, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'categoryRules')
      )
    ];

    return () => unsubs.forEach((u) => u());
  }, [user]);

  async function ensureSignedIn(): Promise<User | null> {
    if (auth.currentUser) return auth.currentUser;
    try {
      setAuthError(null);
      const res = await signInWithGoogle();
      return res?.user ?? auth.currentUser;
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
      return null;
    }
  }

  async function seedStarterCategories() {
    const u = await ensureSignedIn();
    if (!u) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      const now = new Date().toISOString();
      for (const cat of DEFAULT_CATEGORIES) {
        const ref = doc(collection(db, 'categories'));
        batch.set(ref, {
          ownerId: u.uid,
          name: cat.name,
          type: cat.type,
          color: cat.color,
          createdAt: now
        });
      }
      await batch.commit();
      setStatusMsg('Categorías base cargadas.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    const u = await ensureSignedIn();
    if (!u || !accName.trim()) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        ownerId: u.uid,
        name: accName.trim(),
        type: accType,
        currency: accCurrency,
        institution: accInstitution.trim(),
        initialBalance: Number(accInitial) || 0,
        ...(accCutoffDate ? { balanceCutoffDate: accCutoffDate } : {}),
        cbuCvu: accCbu.replace(/\D/g, '').slice(0, 32),
        alias: accAlias.trim().toLowerCase().slice(0, 64),
        isArchived: false,
        createdAt: new Date().toISOString()
      };
      if (accType === 'credit_card') {
        payload.closingDay = Math.min(31, Math.max(1, Number(accClosing) || 25));
        payload.dueDay = Math.min(31, Math.max(1, Number(accDue) || 5));
      }
      const createdRef = await addDoc(collection(db, 'accounts'), payload);
      setAccName('');
      setAccInstitution('');
      setAccInitial('0');
      setAccCutoffDate('');
      setAccCbu('');
      setAccAlias('');
      if (pendingReturnContext?.field === 'account') {
        await updateDoc(doc(db, 'transactions', pendingReturnContext.txId), {
          accountId: createdRef.id
        });
        setPendingReturnContext(null);
        setActiveTab('inbox');
        setStatusMsg('Cuenta creada y asignada al movimiento en Bandeja.');
      } else {
        setStatusMsg('Cuenta creada correctamente.');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'accounts');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTransaction(e: React.FormEvent) {
    e.preventDefault();
    const u = await ensureSignedIn();
    if (!u) return;
    const amount = Math.abs(Number(txAmount));
    if (!amount || !txAccountId) return;
    if (txType !== 'transfer' && !txDesc.trim()) return;
    if (txType === 'transfer' && (!txDestAccountId || txDestAccountId === txAccountId)) {
      setStatusMsg('Elegí una cuenta destino distinta para la transferencia.');
      return;
    }

    const originAcc = accounts.find((a) => a.id === txAccountId);
    const destAcc = accounts.find((a) => a.id === txDestAccountId);
    const finalDesc =
      txDesc.trim() ||
      (txType === 'transfer'
        ? `Transferencia ${originAcc?.name || 'Origen'} → ${destAcc?.name || 'Destino'}`
        : '');

    setBusy(true);
    try {
      const account = accounts.find((a) => a.id === txAccountId);
      const count = account?.type === 'credit_card' && txType === 'expense' ? Math.max(1, Number(txInstallments) || 1) : 1;
      const now = new Date().toISOString();
      const occurredAt = new Date(`${txDate}T12:00:00`).toISOString();
      const rate = Number(txExchangeRate) > 0 ? Number(txExchangeRate) : undefined;

      if (count > 1 && account) {
        const firstMonth = computeStatementMonth(occurredAt, account.closingDay || 25);
        const planRef = await addDoc(collection(db, 'installmentPlans'), {
          ownerId: u.uid,
          accountId: txAccountId,
          ...(txCategoryId ? { categoryId: txCategoryId } : {}),
          description: txDesc.trim(),
          merchant: txMerchant.trim(),
          totalAmount: amount,
          installmentsCount: count,
          currency: txCurrency,
          ...(rate ? { exchangeRate: rate } : {}),
          purchaseDate: occurredAt,
          firstStatementMonth: firstMonth,
          createdAt: now
        });

        const base = Math.floor((amount / count) * 100) / 100;
        const last = Number((amount - base * (count - 1)).toFixed(2));
        const batch = writeBatch(db);
        for (let i = 1; i <= count; i++) {
          const txRef = doc(collection(db, 'transactions'));
          batch.set(txRef, {
            ownerId: u.uid,
            type: 'expense',
            status: 'confirmed',
            accountId: txAccountId,
            ...(txCategoryId ? { categoryId: txCategoryId } : {}),
            amount: i === count ? last : base,
            currency: txCurrency,
            ...(rate ? { exchangeRate: rate } : {}),
            occurredAt,
            statementMonth: addMonths(firstMonth, i - 1),
            description: `${txDesc.trim()} (${i}/${count})`,
            merchant: txMerchant.trim(),
            installmentPlanId: planRef.id,
            installmentNumber: i,
            installmentTotal: count,
            source: 'installment_auto',
            createdAt: now
          });
        }
        await batch.commit();
        setStatusMsg(`Compra en ${count} cuotas registrada.`);
      } else {
        const statementMonth =
          account?.type === 'credit_card'
            ? computeStatementMonth(occurredAt, account.closingDay || 25)
            : undefined;
        const linkedTx =
          txType === 'refund' && txLinkedId
            ? transactions.find((t) => t.id === txLinkedId)
            : undefined;
        const resolvedCatId = txCategoryId || linkedTx?.categoryId || '';
        await addDoc(collection(db, 'transactions'), {
          ownerId: u.uid,
          type: txType,
          status: 'confirmed',
          accountId: txAccountId,
          ...(txType === 'transfer' ? { destinationAccountId: txDestAccountId } : {}),
          ...(txType !== 'transfer' && resolvedCatId ? { categoryId: resolvedCatId } : {}),
          ...(txType === 'refund' && txLinkedId ? { linkedTransactionId: txLinkedId } : {}),
          amount,
          currency: txCurrency,
          ...(rate ? { exchangeRate: rate } : {}),
          occurredAt,
          ...(statementMonth ? { statementMonth } : {}),
          description: finalDesc,
          merchant: txMerchant.trim(),
          source: 'manual',
          createdAt: now
        });
        setStatusMsg('Movimiento guardado.');
      }

      setShowTxModal(false);
      setTxAmount('');
      setTxDesc('');
      setTxMerchant('');
      setTxInstallments('1');
      setTxLinkedId('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  function buildInboxDraftUpdates(tx: Transaction) {
    if (expandedInboxId !== tx.id) {
      return {
        updates: {} as Record<string, unknown>,
        effectiveDesc: tx.description,
        effectiveAmount: tx.amount,
        effectiveType: tx.type
      };
    }
    const parsedAmount = Number(inboxAmountDraft.replace(',', '.'));
    const effectiveAmount =
      parsedAmount > 0 && !Number.isNaN(parsedAmount) ? Number(parsedAmount.toFixed(2)) : tx.amount;
    const effectiveDesc = inboxDescDraft.trim().slice(0, 200) || tx.description;
    const effectiveType = inboxTypeDraft || tx.type;
    const effectiveNotes = inboxNotesDraft.trim().slice(0, 300);
    return {
      updates: {
        description: effectiveDesc,
        amount: effectiveAmount,
        type: effectiveType,
        notes: effectiveNotes
      } as Record<string, unknown>,
      effectiveDesc,
      effectiveAmount,
      effectiveType
    };
  }

  async function confirmPendingTx(tx: Transaction, learnRule: boolean) {
    if (!user) return;
    setBusy(true);
    try {
      const { updates, effectiveDesc, effectiveType } = buildInboxDraftUpdates(tx);
      await updateDoc(doc(db, 'transactions', tx.id), { ...updates, status: 'confirmed' });
      if (learnRule && effectiveType !== 'transfer' && tx.categoryId && (tx.merchant || effectiveDesc)) {
        const pattern = (tx.merchant || effectiveDesc).trim().toLowerCase().slice(0, 60);
        await addDoc(collection(db, 'categoryRules'), {
          ownerId: user.uid,
          pattern,
          matchType: 'contains',
          transactionType: effectiveType === 'income' ? 'income' : 'expense',
          categoryId: tx.categoryId,
          priority: 100,
          usageCount: 1,
          isActive: true,
          createdAt: new Date().toISOString()
        });
      }
      setExpandedInboxId(null);
      setStatusMsg('Movimiento confirmado.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function confirmWithBridgeTransfer(tx: Transaction, otherAccountId: string) {
    if (!user || !otherAccountId || otherAccountId === tx.accountId) return;
    setBusy(true);
    try {
      const { updates, effectiveAmount, effectiveType } = buildInboxDraftUpdates(tx);
      const batch = writeBatch(db);
      batch.update(doc(db, 'transactions', tx.id), { ...updates, status: 'confirmed' });

      const txAcc = accounts.find((a) => a.id === tx.accountId);
      const otherAcc = accounts.find((a) => a.id === otherAccountId);
      const isIncome = effectiveType === 'income';
      const fromId = isIncome ? tx.accountId : otherAccountId;
      const toId = isIncome ? otherAccountId : tx.accountId;
      const fromName = isIncome ? txAcc?.name || 'Origen' : otherAcc?.name || 'Origen';
      const toName = isIncome ? otherAcc?.name || 'Destino' : txAcc?.name || 'Destino';

      const transferRef = doc(collection(db, 'transactions'));
      batch.set(transferRef, {
        ownerId: user.uid,
        type: 'transfer',
        status: 'confirmed',
        accountId: fromId,
        destinationAccountId: toId,
        amount: effectiveAmount,
        currency: tx.currency,
        ...(tx.exchangeRate ? { exchangeRate: tx.exchangeRate } : {}),
        occurredAt: tx.occurredAt,
        description: `${isIncome ? 'Transferencia' : 'Fondeo'} ${fromName} → ${toName}`.slice(0, 200),
        source: 'manual',
        createdAt: new Date().toISOString()
      });

      await batch.commit();
      setExpandedInboxId(null);
      setBridgeAccountId('');
      setStatusMsg(`Confirmado y transferido (${fromName} → ${toName}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function updatePendingCategory(txId: string, categoryId: string) {
    try {
      await updateDoc(doc(db, 'transactions', txId), { categoryId });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${txId}`);
    }
  }

  async function updatePendingAccount(txId: string, accountId: string) {
    try {
      await updateDoc(doc(db, 'transactions', txId), { accountId });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${txId}`);
    }
  }

  async function handleDeleteTx(txId: string) {
    try {
      await deleteDoc(doc(db, 'transactions', txId));
      setSelectedPendingIds((prev) => prev.filter((id) => id !== txId));
      setStatusMsg('Movimiento eliminado.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `transactions/${txId}`);
    }
  }

  function toggleSelectPending(txId: string) {
    setSelectedPendingIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  }

  function toggleSelectAllPending() {
    if (selectedPendingIds.length === pendingTxs.length) {
      setSelectedPendingIds([]);
    } else {
      setSelectedPendingIds(pendingTxs.map((t) => t.id));
    }
  }

  async function handleBulkConfirmPending() {
    if (selectedPendingIds.length === 0) return;
    setBusy(true);
    try {
      const ids = [...selectedPendingIds];
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach((id) => {
          batch.update(doc(db, 'transactions', id), { status: 'confirmed' });
        });
        await batch.commit();
      }
      setSelectedPendingIds([]);
      setStatusMsg(`Se confirmaron ${ids.length} movimientos.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkDeletePending() {
    if (selectedPendingIds.length === 0) return;
    if (!window.confirm(`¿Eliminar ${selectedPendingIds.length} borradores seleccionados?`)) return;
    setBusy(true);
    try {
      const ids = [...selectedPendingIds];
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach((id) => {
          batch.delete(doc(db, 'transactions', id));
        });
        await batch.commit();
      }
      setSelectedPendingIds([]);
      setStatusMsg(`Se eliminaron ${ids.length} borradores.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(acc: Account) {
    if (!window.confirm(`¿Eliminar la cuenta "${acc.name}"?`)) return;
    try {
      await deleteDoc(doc(db, 'accounts', acc.id));
      setStatusMsg(`Cuenta "${acc.name}" eliminada.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `accounts/${acc.id}`);
    }
  }

  async function handleSaveAccountBalance(acc: Account) {
    setBusy(true);
    try {
      await updateDoc(doc(db, 'accounts', acc.id), {
        initialBalance: Number(editAccInitial) || 0,
        balanceCutoffDate: editAccCutoff.trim()
      });
      setEditingAccId(null);
      setStatusMsg(`Saldo inicial y fecha de corte actualizados en "${acc.name}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `accounts/${acc.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    const u = await ensureSignedIn();
    const name = newCatName.trim();
    if (!u || !name) return;
    setBusy(true);
    try {
      const createdRef = await addDoc(collection(db, 'categories'), {
        ownerId: u.uid,
        name: name.slice(0, 60),
        type: newCatType,
        color: newCatColor || (newCatType === 'income' ? '#10b981' : '#f59e0b'),
        createdAt: new Date().toISOString()
      });
      setNewCatName('');
      if (pendingReturnContext?.field === 'category') {
        await updateDoc(doc(db, 'transactions', pendingReturnContext.txId), {
          categoryId: createdRef.id
        });
        setPendingReturnContext(null);
        setActiveTab('inbox');
        setStatusMsg(`Categoría "${name}" creada y asignada al movimiento en Bandeja.`);
      } else {
        setStatusMsg(`Categoría "${name}" creada.`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'categories');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    const u = await ensureSignedIn();
    const pattern = newRulePattern.trim().toLowerCase();
    if (!u || !pattern || !newRuleCategoryId) return;
    setBusy(true);
    try {
      await addDoc(collection(db, 'categoryRules'), {
        ownerId: u.uid,
        pattern: pattern.slice(0, 80),
        matchType: newRuleMatchType,
        transactionType: newRuleTxType,
        categoryId: newRuleCategoryId,
        priority: 10,
        isActive: true,
        createdAt: new Date().toISOString()
      });
      setNewRulePattern('');
      setStatusMsg(`Regla "${pattern}" creada correctamente.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'categoryRules');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRule(ruleId: string) {
    try {
      await deleteDoc(doc(db, 'categoryRules', ruleId));
      setStatusMsg('Regla eliminada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `categoryRules/${ruleId}`);
    }
  }

  async function updatePendingNotes(txId: string, notes: string) {
    setBusy(true);
    try {
      await updateDoc(doc(db, 'transactions', txId), {
        notes: notes.trim().slice(0, 300)
      });
      setStatusMsg('Observación guardada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${txId}`);
    } finally {
      setBusy(false);
    }
  }

  async function updatePendingDetails(
    txId: string,
    amountStr: string,
    description: string,
    type: TransactionType,
    notes: string,
    linkedTransactionId?: string
  ) {
    const parsedAmount = Number(amountStr.replace(',', '.'));
    if (!parsedAmount || parsedAmount <= 0 || Number.isNaN(parsedAmount)) {
      setStatusMsg('Ingresá un monto válido mayor a 0.');
      return;
    }
    setBusy(true);
    try {
      const linkedTx =
        type === 'refund' && linkedTransactionId
          ? transactions.find((t) => t.id === linkedTransactionId)
          : undefined;
      const updatePayload: Record<string, unknown> = {
        amount: Number(parsedAmount.toFixed(2)),
        description: description.trim().slice(0, 200) || 'Movimiento',
        type,
        notes: notes.trim().slice(0, 300)
      };
      if (type === 'refund' && linkedTransactionId) {
        updatePayload.linkedTransactionId = linkedTransactionId;
        if (linkedTx?.categoryId) {
          updatePayload.categoryId = linkedTx.categoryId;
        }
      }
      await updateDoc(doc(db, 'transactions', txId), updatePayload);
      setStatusMsg('Movimiento actualizado en Bandeja.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${txId}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyNetting() {
    if (!nettingTx || nettingSelectedIds.length === 0) return;
    const selectedTxs = transactions.filter((t) => nettingSelectedIds.includes(t.id));
    if (selectedTxs.length === 0) return;

    const allTxs = [nettingTx, ...selectedTxs];
    const signedVal = (t: Transaction) => (t.type === 'expense' ? -t.amount : t.amount);
    const signedTotal = Number(allTxs.reduce((acc, t) => acc + signedVal(t), 0).toFixed(2));
    const allSameType = allTxs.every(
      (t) => (t.type === 'expense') === (nettingTx.type === 'expense')
    );

    const breakdown = allTxs
      .map((t, idx) => {
        const isSameSignAsFirst = (t.type === 'expense') === (nettingTx.type === 'expense');
        const op = idx === 0 ? '' : isSameSignAsFirst ? ' + ' : ' − ';
        return `${op}${t.description} (${formatMoney(t.amount, t.currency)})`;
      })
      .join('');
    const prefix = allSameType ? 'Agrupado' : 'Neteado';
    const netNote = `${prefix}: ${breakdown}`;

    // Si hay un gasto confirmado entre los seleccionados y el actual es un reintegro pendiente, conservar el gasto confirmado
    const primaryTarget =
      nettingTx.type !== 'expense' && selectedTxs.length === 1 && selectedTxs[0].type === 'expense'
        ? selectedTxs[0]
        : nettingTx;
    const toDelete = allTxs.filter((t) => t.id !== primaryTarget.id);
    const mergedNotes = [primaryTarget.notes, netNote].filter(Boolean).join(' · ').slice(0, 300);

    setBusy(true);
    try {
      const batch = writeBatch(db);
      const primaryRef = doc(db, 'transactions', primaryTarget.id);
      if (Math.abs(signedTotal) <= 0.01) {
        batch.delete(primaryRef);
      } else {
        const finalType: TransactionType = signedTotal < 0 ? 'expense' : 'income';
        const flippedToIncome = primaryTarget.type === 'expense' && finalType === 'income';
        batch.update(primaryRef, {
          type: finalType,
          ...(flippedToIncome ? { status: 'pending', categoryId: '' } : {}),
          amount: Math.abs(signedTotal),
          notes: mergedNotes
        });
      }
      for (const d of toDelete) {
        batch.delete(doc(db, 'transactions', d.id));
      }
      await batch.commit();

      setNettingTx(null);
      setNettingSelectedIds([]);
      setNettingSearch('');
      setStatusMsg(
        Math.abs(signedTotal) <= 0.01
          ? `Compensación completa: "${primaryTarget.description}" quedó en $0 y se eliminaron los movimientos.`
          : `${prefix} aplicado: "${primaryTarget.description}" quedó en ${formatMoney(Math.abs(signedTotal), primaryTarget.currency)} (${toDelete.length} movimiento(s) integrado(s)).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function handleFix2024To2026() {
    const targets = transactions.filter((t) => t.occurredAt.startsWith('2024-'));
    if (targets.length === 0) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      for (const t of targets) {
        const updateData: Record<string, unknown> = {
          occurredAt: `2026${t.occurredAt.slice(4)}`
        };
        if (t.statementMonth?.startsWith('2024-')) {
          updateData.statementMonth = `2026${t.statementMonth.slice(4)}`;
        }
        batch.update(doc(db, 'transactions', t.id), updateData);
      }
      await batch.commit();
      setStatusMsg(`¡Listo! Se corrigieron ${targets.length} movimiento(s) de 2024 a 2026.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjustMpBalance(acc: Account, currentBal: number) {
    const u = await ensureSignedIn();
    if (!u) return;
    const raw = mpManualInput.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
    const realVal = Number(raw);
    if (Number.isNaN(realVal)) {
      setStatusMsg('Ingresá un monto válido para el saldo real de Mercado Pago.');
      return;
    }
    const diff = Number((realVal - currentBal).toFixed(2));
    if (Math.abs(diff) < 0.01) {
      setStatusMsg('El saldo ya está conciliado (diferencia $0,00).');
      return;
    }
    setBusy(true);
    try {
      const txTypeAdj: TransactionType = diff < 0 ? 'expense' : 'income';
      await addDoc(collection(db, 'transactions'), {
        ownerId: u.uid,
        type: txTypeAdj,
        status: 'confirmed',
        accountId: acc.id,
        amount: Math.abs(diff),
        currency: acc.currency,
        occurredAt: new Date().toISOString(),
        description: `Ajuste según saldo real ${acc.name}`,
        notes: `Saldo Bilanx ${formatMoney(currentBal, acc.currency)} → Saldo real ${formatMoney(realVal, acc.currency)}`,
        source: 'manual',
        createdAt: new Date().toISOString()
      });
      setMpManualOpen(false);
      setMpManualInput('');
      setStatusMsg(
        `Ajuste registrado (${txTypeAdj === 'expense' ? 'Egreso' : 'Ingreso'} de ${formatMoney(Math.abs(diff), acc.currency)}). Saldo actualizado.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  function openEditTxModal(tx: Transaction) {
    setEditingTx(tx);
    setEditTxType(tx.type);
    setEditTxAccountId(tx.accountId);
    setEditTxDestAccountId(tx.destinationAccountId || '');
    setEditTxCategoryId(tx.categoryId || '');
    setEditTxAmount(String(tx.amount));
    setEditTxCurrency(tx.currency);
    setEditTxDate(tx.occurredAt.slice(0, 10));
    setEditTxDesc(tx.description);
    setEditTxMerchant(tx.merchant || '');
    setEditTxNotes(tx.notes || '');
    setEditTxStatus(tx.status);
  }

  async function handleSaveEditTx(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx) return;
    const parsedAmount = Number(editTxAmount.replace(',', '.'));
    if (!parsedAmount || parsedAmount <= 0 || Number.isNaN(parsedAmount)) {
      setStatusMsg('Ingresá un monto válido mayor a 0.');
      return;
    }
    if (!editTxAccountId) {
      setStatusMsg('Seleccioná una cuenta principal.');
      return;
    }
    if (editTxType === 'transfer' && (!editTxDestAccountId || editTxDestAccountId === editTxAccountId)) {
      setStatusMsg('Seleccioná una cuenta destino diferente a la cuenta origen.');
      return;
    }
    setBusy(true);
    try {
      const occurredAt = editTxDate
        ? `${editTxDate}T${editingTx.occurredAt.slice(11) || '12:00:00.000Z'}`
        : editingTx.occurredAt;
      const payload: Record<string, unknown> = {
        type: editTxType,
        status: editTxStatus,
        accountId: editTxAccountId,
        amount: Number(parsedAmount.toFixed(2)),
        currency: editTxCurrency,
        occurredAt,
        description: editTxDesc.trim().slice(0, 200) || 'Movimiento',
        merchant: editTxMerchant.trim().slice(0, 120),
        notes: editTxNotes.trim().slice(0, 300)
      };
      if (editTxType === 'transfer') {
        payload.destinationAccountId = editTxDestAccountId;
        payload.categoryId = deleteField();
      } else {
        payload.destinationAccountId = deleteField();
        payload.categoryId = editTxCategoryId ? editTxCategoryId : deleteField();
      }
      await updateDoc(doc(db, 'transactions', editingTx.id), payload);
      setEditingTx(null);
      setStatusMsg('Movimiento actualizado correctamente.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${editingTx.id}`);
    } finally {
      setBusy(false);
    }
  }

  function runReconciliation(
    accountId: string,
    from: string,
    to: string,
    rows: Array<{
      occurredAt: string;
      description: string;
      amount: number;
      type: 'income' | 'expense';
      currency: CurrencyCode;
      externalId: string;
    }>
  ) {
    const periodTxs = transactions.filter((t) => {
      const involvesAccount =
        t.accountId === accountId || (t.type === 'transfer' && t.destinationAccountId === accountId);
      if (!involvesAccount) return false;
      const d = t.occurredAt.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });

    const getDirection = (t: Transaction): 'income' | 'expense' => {
      if (t.type === 'income' || t.type === 'refund') return 'income';
      if (t.type === 'transfer') {
        return t.destinationAccountId === accountId ? 'income' : 'expense';
      }
      return 'expense';
    };

    const usedBilanxIds = new Set<string>();
    const matched: Array<{ statement: (typeof rows)[number]; bilanx: Transaction }> = [];
    const missingInBilanx: Array<(typeof rows)[number]> = [];

    for (const row of rows) {
      const rowTime = new Date(row.occurredAt).getTime();
      const candidate = periodTxs.find((t) => {
        if (usedBilanxIds.has(t.id)) return false;
        if (t.currency !== row.currency) return false;
        if (getDirection(t) !== row.type) return false;
        if (Math.abs(t.amount - row.amount) > 0.05) return false;
        const txTime = new Date(t.occurredAt).getTime();
        if (Number.isNaN(rowTime) || Number.isNaN(txTime)) return true;
        return Math.abs(rowTime - txTime) <= 3 * 86400000;
      });
      if (candidate) {
        usedBilanxIds.add(candidate.id);
        matched.push({ statement: row, bilanx: candidate });
      } else {
        missingInBilanx.push(row);
      }
    }

    const extraInBilanx = periodTxs.filter((t) => !usedBilanxIds.has(t.id));
    setRecResult({ matched, missingInBilanx, extraInBilanx });
    setRecGroups(
      matched.map((m, i) => ({
        id: `auto_${Date.now()}_${i}`,
        realIds: [m.statement.externalId],
        bilanxIds: [m.bilanx.id]
      }))
    );
    setRecSelectedRealIds([]);
    setRecSelectedBilanxIds([]);
  }

  async function handleReconcileFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    if (!recAccountId) {
      setRecStatus('Primero seleccioná una cuenta.');
      return;
    }
    const u = await ensureSignedIn();
    if (!u) return;

    const acc = accounts.find((a) => a.id === recAccountId);
    const defaultCurrency: CurrencyCode = acc?.currency || 'ARS';
    setRecBusy(true);
    setRecStatus(`Procesando ${files.length} archivo(s)...`);

    try {
      const extracted: Array<{
        occurredAt: string;
        description: string;
        amount: number;
        type: 'income' | 'expense';
        currency: CurrencyCode;
        externalId: string;
      }> = [];

      const idToken = await u.getIdToken();
      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
          const parsed = await parseStatementFile(file, defaultCurrency);
          extracted.push(...parsed);
        } else {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const s = String(reader.result || '');
              resolve(s.includes(',') ? s.split(',')[1] : s);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          const res = await fetch('/api/parse-statement', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`
            },
            body: JSON.stringify({
              imageBase64: base64,
              mimeType: file.type || 'image/jpeg'
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || `Error procesando ${file.name}`);
          if (Array.isArray(data.rows)) {
            extracted.push(...data.rows);
          }
        }
      }

      const filteredByRange = extracted.filter((r) => {
        const d = r.occurredAt.slice(0, 10);
        if (recFrom && d < recFrom) return false;
        if (recTo && d > recTo) return false;
        return true;
      });
      const finalRows = filteredByRange.length > 0 ? filteredByRange : extracted;
      setRecRows(finalRows);
      runReconciliation(recAccountId, recFrom, recTo, finalRows);
      setRecStatus(
        filteredByRange.length > 0
          ? `Se analizaron ${filteredByRange.length} movimiento(s) en el rango seleccionado.`
          : `Se analizaron ${extracted.length} movimiento(s) del resumen.`
      );
    } catch (err) {
      setRecStatus(err instanceof Error ? err.message : 'Error al procesar el resumen.');
    } finally {
      setRecBusy(false);
    }
  }

  async function handleAddMissingRecRow(row: (typeof recRows)[number]) {
    const u = await ensureSignedIn();
    if (!u || !recAccountId) return;
    setRecBusy(true);
    try {
      await addDoc(collection(db, 'transactions'), {
        ownerId: u.uid,
        type: row.type,
        status: 'pending',
        accountId: recAccountId,
        amount: row.amount,
        currency: row.currency,
        occurredAt: row.occurredAt,
        description: row.description,
        source: 'import_file',
        externalId: row.externalId,
        createdAt: new Date().toISOString()
      });
      setRecResult((prev) =>
        prev
          ? {
              ...prev,
              missingInBilanx: prev.missingInBilanx.filter((r) => r.externalId !== row.externalId)
            }
          : null
      );
      setRecStatus(`"${row.description}" agregado a tu Bandeja.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transactions');
    } finally {
      setRecBusy(false);
    }
  }

  function handleLinkSelected() {
    if (recSelectedRealIds.length + recSelectedBilanxIds.length < 2) return;
    const newGroup = {
      id: `grp_${Date.now()}`,
      realIds: [...recSelectedRealIds],
      bilanxIds: [...recSelectedBilanxIds]
    };
    setRecGroups((prev) => [...prev, newGroup]);
    setRecSelectedRealIds([]);
    setRecSelectedBilanxIds([]);
    setRecStatus(
      `Vinculación creada (${newGroup.realIds.length} real ↔ ${newGroup.bilanxIds.length} Bilanx).`
    );
  }

  function handleUnlinkGroup(groupId: string) {
    setRecGroups((prev) => prev.filter((g) => g.id !== groupId));
    setRecStatus('Vínculo deshecho.');
  }

  function handleSaveReconciliation() {
    if (!recAccountId || recRows.length === 0) {
      setRecStatus('Cargá un resumen primero para guardar la conciliación.');
      return;
    }
    const acc = accounts.find((a) => a.id === recAccountId);
    const entry: SavedReconciliation = {
      id: `rec_${Date.now()}`,
      name: `${acc?.name || 'Cuenta'} · ${recFrom} a ${recTo}`,
      accountId: recAccountId,
      accountName: acc?.name || 'Cuenta',
      from: recFrom,
      to: recTo,
      savedAt: new Date().toISOString(),
      rows: recRows,
      groups: recGroups
    };
    const next = [entry, ...savedRecs].slice(0, 30);
    setSavedRecs(next);
    try {
      window.localStorage.setItem('bilanx-reconciliations', JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    setRecStatus(`Conciliación guardada: "${entry.name}".`);
  }

  function handleLoadReconciliation(entry: SavedReconciliation) {
    setRecAccountId(entry.accountId);
    setRecFrom(entry.from);
    setRecTo(entry.to);
    setRecRows(entry.rows);
    setRecGroups(entry.groups || []);
    setRecResult({
      matched: [],
      missingInBilanx: entry.rows,
      extraInBilanx: []
    });
    setRecSelectedRealIds([]);
    setRecSelectedBilanxIds([]);
    setShowSavedRecs(false);
    setRecStatus(`Conciliación cargada: "${entry.name}".`);
  }

  function handleDeleteSavedReconciliation(id: string) {
    const next = savedRecs.filter((s) => s.id !== id);
    setSavedRecs(next);
    try {
      window.localStorage.setItem('bilanx-reconciliations', JSON.stringify(next));
    } catch {
      // ignore
    }
    setRecStatus('Conciliación eliminada.');
  }

  async function handleUpdateCategory(catId: string) {
    const name = editCatName.trim();
    if (!name) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'categories', catId), {
        name: name.slice(0, 60),
        type: editCatType
      });
      setEditingCatId(null);
      setStatusMsg('Categoría actualizada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `categories/${catId}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteCategory(cat: Category) {
    if (!window.confirm(`¿Eliminar la categoría "${cat.name}"?`)) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'categories', cat.id));
      setStatusMsg(`Categoría "${cat.name}" eliminada.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `categories/${cat.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleViewReceipt(tx: Transaction) {
    setLoadingReceipt(true);
    try {
      const snap = await getDoc(doc(db, 'receiptFiles', tx.id));
      if (!snap.exists()) {
        setStatusMsg('No se encontró el archivo adjunto para este comprobante.');
        return;
      }
      const data = snap.data() as { mimeType?: string; base64?: string };
      const mime = data.mimeType || 'image/jpeg';
      const b64 = data.base64 || '';
      if (!b64) {
        setStatusMsg('El archivo del comprobante está vacío.');
        return;
      }
      setReceiptModal({
        title: tx.description,
        mimeType: mime,
        dataUrl: `data:${mime};base64,${b64}`
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `receiptFiles/${tx.id}`);
    } finally {
      setLoadingReceipt(false);
    }
  }

  async function handleReceiptUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const u = await ensureSignedIn();
    if (!u) return;

    setBusy(true);
    setStatusMsg(null);
    try {
      const idToken = await u.getIdToken();
      let finalMime = file.type || 'image/jpeg';
      let base64 = '';

      if (finalMime.startsWith('image/') && file.size > 400000) {
        // Comprimir imágenes grandes (ej. capturas de iPhone) para guardarlas en la nube y agilizar la IA
        base64 = await new Promise<string>((resolve, reject) => {
          const img = new Image();
          const objectUrl = URL.createObjectURL(file);
          img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            const maxDim = 1400;
            let w = img.width;
            let h = img.height;
            if (w > maxDim || h > maxDim) {
              const ratio = Math.min(maxDim / w, maxDim / h);
              w = Math.round(w * ratio);
              h = Math.round(h * ratio);
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return reject(new Error('No se pudo procesar la imagen.'));
            ctx.drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
            finalMime = 'image/jpeg';
            resolve(dataUrl.split(',')[1] || '');
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('No se pudo leer la imagen.'));
          };
          img.src = objectUrl;
        });
      } else {
        base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = String(reader.result || '');
            resolve(res.includes(',') ? res.split(',')[1] : res);
          };
          reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
          reader.readAsDataURL(file);
        });
      }

      const resp = await fetch('/api/ingest-receipt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: finalMime,
          defaultAccountId: accounts[0]?.id
        })
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Error procesando comprobante.');
      setStatusMsg(
        json.deduplicated
          ? 'Comprobante ya importado previamente (duplicado evitado).'
          : 'Comprobante analizado y enviado a la bandeja de entrada.'
      );
      setActiveTab('inbox');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error subiendo comprobante.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleExcelImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const u = await ensureSignedIn();
    if (!u) return;
    const targetAcc = accounts[0];
    if (!targetAcc) {
      setStatusMsg('Creá primero al menos una cuenta en la pestaña Cuentas.');
      return;
    }

    setBusy(true);
    try {
      const rows = await parseStatementFile(file, targetAcc.currency);
      let added = 0;
      const now = new Date().toISOString();
      for (const row of rows.slice(0, 100)) {
        const safeId = `imp_${u.uid.slice(0, 8)}_${btoa(unescape(encodeURIComponent(row.externalId)))
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 24)}`;
        const catId = matchLearnedRule(rules, row.description, row.type);
        await setDoc(
          doc(db, 'transactions', safeId),
          {
            ownerId: u.uid,
            type: row.type,
            status: 'pending',
            accountId: targetAcc.id,
            ...(catId ? { categoryId: catId } : {}),
            amount: row.amount,
            currency: row.currency,
            occurredAt: row.occurredAt,
            description: row.description,
            source: 'import_file',
            externalId: row.externalId.slice(0, 128),
            idempotencyHash: safeId,
            createdAt: now
          },
          { merge: false }
        );
        added += 1;
      }
      setStatusMsg(`Se importaron ${added} movimientos a la bandeja de entrada.`);
      setActiveTab('inbox');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error importando archivo.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  }

  async function handleMercadoPagoOAuth() {
    const u = await ensureSignedIn();
    if (!u) return;
    setBusy(true);
    try {
      const idToken = await u.getIdToken();
      const resp = await fetch('/api/mercadopago/oauth-start', {
        headers: { Authorization: `Bearer ${idToken}` }
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'No se pudo iniciar OAuth con Mercado Pago.');
      window.location.href = json.authUrl;
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error conectando Mercado Pago.');
      setBusy(false);
    }
  }

  async function handleMercadoPagoDisconnect() {
    const u = await ensureSignedIn();
    if (!u) return;
    setBusy(true);
    try {
      const idToken = await u.getIdToken();
      await fetch('/api/mercadopago/token', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` }
      });
      setMpConnected(false);
      setMpEditingToken(false);
      setMpToken('');
      setStatusMsg('Mercado Pago desconectado.');
    } catch {
      setStatusMsg('No se pudo desconectar Mercado Pago.');
    } finally {
      setBusy(false);
    }
  }

  async function handleMercadoPagoSync(e: React.FormEvent) {
    e.preventDefault();
    const u = await ensureSignedIn();
    if (!u) return;
    setBusy(true);
    try {
      const idToken = await u.getIdToken();
      const resp = await fetch('/api/mercadopago/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          accessToken: mpToken,
          accountId: mpAccountId || accounts[0]?.id,
          beginDate: mpBeginDate || undefined,
          endDate: mpEndDate || undefined,
          maxResults: 300
        })
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Error sincronizando Mercado Pago.');
      setMpConnected(true);
      setMpEditingToken(false);
      setMpToken('');
      setStatusMsg(
        `Mercado Pago: ${json.created} nuevos borradores, ${json.skipped} ya existentes (${json.totalChecked} revisados).`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Error con Mercado Pago.');
    } finally {
      setBusy(false);
    }
  }

  const pendingTxs = useMemo(() => transactions.filter((t) => t.status === 'pending'), [transactions]);

  const duplicateMap = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const tx of pendingTxs) {
      const txTime = new Date(tx.occurredAt).getTime();
      const matches = transactions.filter((other) => {
        if (other.id === tx.id) return false;
        if (other.type !== tx.type || other.currency !== tx.currency) return false;
        if (Math.abs(other.amount - tx.amount) >= 0.01) return false;
        const otherTime = new Date(other.occurredAt).getTime();
        if (Number.isNaN(txTime) || Number.isNaN(otherTime)) return false;
        return Math.abs(txTime - otherTime) <= 2 * 86400000;
      });
      if (matches.length > 0) {
        map.set(tx.id, matches);
      }
    }
    return map;
  }, [pendingTxs, transactions]);

  const filteredPendingTxs = useMemo(() => {
    const q = inboxSearch.trim().toLowerCase();
    return pendingTxs
      .filter((tx) => {
        if (inboxTypeFilter !== 'all' && tx.type !== inboxTypeFilter) return false;
        if (inboxAccountFilter !== 'all' && tx.accountId !== inboxAccountFilter) return false;
        if (q) {
          const accName = accounts.find((a) => a.id === tx.accountId)?.name || '';
          const haystack = `${tx.description} ${tx.merchant || ''} ${accName} ${tx.operationNumber || ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        const dateVal = (inboxDateField === 'createdAt' ? tx.createdAt || tx.occurredAt : tx.occurredAt).slice(0, 10);
        if (inboxDateFrom && dateVal < inboxDateFrom) return false;
        if (inboxDateTo && dateVal > inboxDateTo) return false;
        return true;
      })
      .sort((a, b) => {
        if (inboxSortBy === 'occurredAt_desc') return b.occurredAt.localeCompare(a.occurredAt);
        if (inboxSortBy === 'occurredAt_asc') return a.occurredAt.localeCompare(b.occurredAt);
        const ca = a.createdAt || a.occurredAt;
        const cb = b.createdAt || b.occurredAt;
        if (inboxSortBy === 'createdAt_desc') return cb.localeCompare(ca);
        if (inboxSortBy === 'createdAt_asc') return ca.localeCompare(cb);
        if (inboxSortBy === 'amount_desc') return b.amount - a.amount;
        return a.amount - b.amount;
      });
  }, [
    pendingTxs,
    inboxSearch,
    inboxTypeFilter,
    inboxAccountFilter,
    inboxDateField,
    inboxDateFrom,
    inboxDateTo,
    inboxSortBy,
    accounts
  ]);

  function openReceiptInNewTab() {
    if (!receiptModal) return;
    try {
      const [header, b64] = receiptModal.dataUrl.split(',');
      const mime = header?.match(/data:([^;]+);/)?.[1] || receiptModal.mimeType || 'image/jpeg';
      const bin = atob(b64 || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch {
      window.open(receiptModal.dataUrl, '_blank', 'noopener,noreferrer');
    }
  }
  const confirmedTxs = useMemo(() => transactions.filter((t) => t.status === 'confirmed'), [transactions]);

  const filteredTxs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return transactions.filter((tx) => {
      const dateStr = tx.occurredAt.slice(0, 10);
      if (filterFrom && dateStr < filterFrom) return false;
      if (filterTo && dateStr > filterTo) return false;
      if (filterType !== 'all' && tx.type !== filterType) return false;
      if (filterAccountId && tx.accountId !== filterAccountId && tx.destinationAccountId !== filterAccountId) {
        return false;
      }
      if (filterCategoryId) {
        const isAdj = !tx.categoryId && tx.description.toLowerCase().includes('ajuste');
        if (filterCategoryId === '__transfers__' && tx.type !== 'transfer') return false;
        else if (filterCategoryId === '__adjustments__' && !isAdj) return false;
        else if (filterCategoryId === '__none__' && (tx.type === 'transfer' || tx.categoryId || isAdj)) return false;
        else if (
          filterCategoryId !== '__transfers__' &&
          filterCategoryId !== '__adjustments__' &&
          filterCategoryId !== '__none__' &&
          tx.categoryId !== filterCategoryId
        ) {
          return false;
        }
      }
      if (q) {
        const hay = `${tx.description} ${tx.merchant || ''} ${tx.operationNumber || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, searchText, filterFrom, filterTo, filterType, filterAccountId, filterCategoryId]);

  const currentMonth = new Date().toISOString().slice(0, 7);
  const monthlyMetrics = useMemo(() => {
    const res = {
      ARS: { income: 0, expense: 0 },
      USD: { income: 0, expense: 0 }
    };
    for (const tx of confirmedTxs) {
      if (tx.type === 'transfer') continue; // Regla contable estricta: nunca inflar métricas
      const ym = tx.statementMonth || tx.occurredAt.slice(0, 7);
      if (ym !== currentMonth) continue;
      if (tx.type === 'income') res[tx.currency].income += tx.amount;
      if (tx.type === 'expense') res[tx.currency].expense += tx.amount;
      if (tx.type === 'refund') res[tx.currency].expense = Math.max(0, res[tx.currency].expense - tx.amount);
    }
    return res;
  }, [confirmedTxs, currentMonth]);

  const cardProjections = useMemo(() => {
    const map = new Map<string, { ARS: number; USD: number; count: number }>();
    for (const tx of confirmedTxs) {
      if (!tx.statementMonth) continue;
      const cur = map.get(tx.statementMonth) || { ARS: 0, USD: 0, count: 0 };
      cur[tx.currency] += tx.amount;
      cur.count += 1;
      map.set(tx.statementMonth, cur);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [confirmedTxs]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return categories
      .filter((c) => {
        if (catFilterType !== 'all' && c.type !== catFilterType) return false;
        if (q && !c.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [categories, catFilterType, catSearch]);

  const navItems: Array<{ id: Tab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Resumen', icon: <LayoutDashboard className="h-5 w-5" /> },
    {
      id: 'inbox',
      label: 'Bandeja',
      icon: <Inbox className="h-5 w-5" />,
      badge: pendingTxs.length || undefined
    },
    { id: 'transactions', label: 'Movimientos', icon: <ArrowLeftRight className="h-5 w-5" /> },
    { id: 'cards', label: 'Tarjetas', icon: <CreditCard className="h-5 w-5" /> },
    { id: 'accounts', label: 'Parametrización', icon: <SlidersHorizontal className="h-5 w-5" /> }
  ];

  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar escritorio */}
      <aside className="hidden md:flex md:w-64 md:flex-col border-r border-slate-800 bg-slate-900/60 p-4 justify-between">
        <div>
          <div className="flex items-center gap-3 px-2 py-3 mb-6">
            <img
              src="/icon.png"
              alt="Bilanx"
              className="h-9 w-9 rounded-xl bg-white p-1 object-contain shadow-sm"
            />
            <div>
              <h1 className="font-bold text-lg tracking-tight">Bilanx</h1>
              <p className="text-xs text-slate-400">Finanzas personales</p>
            </div>
          </div>
          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  activeTab === item.id
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  {item.label}
                </span>
                {item.badge ? (
                  <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500/20 text-amber-300">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-800">
          {user ? (
            <div className="flex items-center justify-between gap-2 px-2">
              <div className="truncate">
                <p className="text-xs font-medium text-slate-200 truncate">{user.displayName || user.email}</p>
                <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
              </div>
              <button
                onClick={() => logoutUser()}
                className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                title="Cerrar sesión"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => ensureSignedIn()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition"
            >
              <LogIn className="h-4 w-4" />
              Iniciar sesión con Google
            </button>
          )}
        </div>
      </aside>

      {/* Contenido principal */}
      <main className="flex-1 safe-main-pb md:pb-8 overflow-y-auto">
        <header className="sticky top-0 z-20 backdrop-blur-xl bg-slate-950/85 border-b border-slate-800/90 px-4 md:px-8 pb-3 safe-top flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/icon.png"
              alt="Bilanx"
              className="md:hidden h-8 w-8 rounded-lg bg-white p-0.5 object-contain shadow-sm"
            />
            <h2 className="text-base md:text-lg font-semibold capitalize">
              {navItems.find((n) => n.id === activeTab)?.label}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {!user && authReady && (
              <button
                onClick={() => ensureSignedIn()}
                className="md:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-medium text-emerald-300"
              >
                <LogIn className="h-3.5 w-3.5" /> Entrar
              </button>
            )}
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-emerald-300 hover:border-emerald-500/40 transition"
              title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => {
                setTxType('transfer');
                setShowTxModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-400 font-semibold text-xs md:text-sm transition"
              title="Transferencia rápida entre cuentas propias"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span className="hidden sm:inline">Transferir</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowCargaMenu((prev) => !prev)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition"
              >
                <Plus className="h-4 w-4" />
                Carga
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {showCargaMenu && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setShowCargaMenu(false)}
                  />
                  <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl p-1.5 z-40 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCargaMenu(false);
                        setTxType('expense');
                        setShowTxModal(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm text-slate-100 hover:bg-slate-800 transition"
                    >
                      <Plus className="h-4 w-4 text-emerald-400 shrink-0" />
                      <div>
                        <p className="font-medium leading-tight">Manual</p>
                        <p className="text-[11px] text-slate-400">Gasto, ingreso o cuotas</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setShowCargaMenu(false);
                        receiptInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm text-slate-100 hover:bg-slate-800 transition disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
                      <div>
                        <p className="font-medium leading-tight">Ingesta de comprobante (IA)</p>
                        <p className="text-[11px] text-slate-400">Imagen o PDF automático</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setShowCargaMenu(false);
                        excelInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm text-slate-100 hover:bg-slate-800 transition disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-sky-400 shrink-0" />
                      <div>
                        <p className="font-medium leading-tight">Importar resumen</p>
                        <p className="text-[11px] text-slate-400">Excel (.xlsx) o CSV</p>
                      </div>
                    </button>
                  </div>
                </>
              )}

              <input
                ref={receiptInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={handleReceiptUpload}
                className="hidden"
                disabled={busy}
              />
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelImport}
                className="hidden"
                disabled={busy}
              />
            </div>
          </div>
        </header>

        <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6">
          {authError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-2">
              <span>{authError}</span>
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium text-emerald-300"
              >
                Abrir en navegador para iniciar sesión
              </a>
            </div>
          )}

          {isEmbedded && !user && (
            <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 flex items-center justify-between">
              <span>Para iniciar sesión con Google sin bloqueos de ventana emergente:</span>
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-400 underline font-medium"
              >
                Open in Browser to Sign In
              </a>
            </div>
          )}

          {statusMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-sm flex items-center justify-between">
              <span>{statusMsg}</span>
              <button onClick={() => setStatusMsg(null)} className="text-xs opacity-70 hover:opacity-100">
                Cerrar
              </button>
            </div>
          )}

          {!user && authReady && (
            <div className="p-6 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-900/50 border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-white">Tus finanzas en ARS y USD, sin fricción</h3>
                <p className="text-sm text-slate-400 mt-1">
                  Iniciá sesión con Google para guardar tus cuentas, tarjetas en cuotas y bandeja de comprobantes en la nube.
                </p>
              </div>
              <button
                onClick={() => ensureSignedIn()}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm flex items-center gap-2 shrink-0"
              >
                <LogIn className="h-4 w-4" />
                Iniciar sesión con Google
              </button>
            </div>
          )}

          {/* DASHBOARD */}
          {activeTab === 'dashboard' && (() => {
            const accountBalances = accounts.map((acc) => ({
              acc,
              bal: computeAccountBalance(acc, transactions)
            }));
            const consolidatedARS = accountBalances
              .filter((x) => x.acc.currency === 'ARS')
              .reduce((sum, x) => sum + x.bal, 0);
            const consolidatedUSD = accountBalances
              .filter((x) => x.acc.currency === 'USD')
              .reduce((sum, x) => sum + x.bal, 0);
            const targetMpAcc = accounts.find(
              (a) =>
                a.id === mpAccountId ||
                a.name.toLowerCase().includes('mercado pago') ||
                (a.institution || '').toLowerCase().includes('mercado pago')
            );

            return (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  <p className="text-xs text-slate-400">Ingresos ({currentMonth}) ARS</p>
                  <p className="text-2xl font-bold text-emerald-400 mt-1">
                    {formatMoney(monthlyMetrics.ARS.income, 'ARS')}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  <p className="text-xs text-slate-400">Egresos ({currentMonth}) ARS</p>
                  <p className="text-2xl font-bold text-rose-400 mt-1">
                    {formatMoney(monthlyMetrics.ARS.expense, 'ARS')}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900 border border-emerald-500/30">
                  <p className="text-xs text-slate-400">Saldo consolidado actual</p>
                  <p className={`text-2xl font-bold mt-1 ${consolidatedARS >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                    {formatMoney(consolidatedARS, 'ARS')}
                  </p>
                  {Math.abs(consolidatedUSD) > 0.001 && (
                    <p className="text-xs text-slate-400 mt-0.5">
                      USD: {formatMoney(consolidatedUSD, 'USD')}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">Saldos por cuenta</h3>
                    <button
                      onClick={() => setActiveTab('accounts')}
                      className="text-xs text-emerald-400 hover:underline"
                    >
                      Gestionar
                    </button>
                  </div>
                  {accounts.length === 0 ? (
                    <p className="text-sm text-slate-400">
                      Todavía no cargaste cuentas. Andá a <strong>Parametrización</strong> para agregar efectivo, bancos, billeteras o tarjetas.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold text-emerald-300">Saldo consolidado actual</p>
                          {Math.abs(consolidatedUSD) > 0.001 && (
                            <p className="text-[11px] text-slate-400">
                              USD: {formatMoney(consolidatedUSD, 'USD')}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className={`text-base font-bold tabular-nums text-right ${consolidatedARS >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                            {formatMoney(consolidatedARS, 'ARS')}
                          </span>
                          <div className="w-[84px] shrink-0" />
                        </div>
                      </div>

                      {accountBalances.map(({ acc, bal }) => {
                        const isMpAcc =
                          acc.id === mpAccountId ||
                          acc.name.toLowerCase().includes('mercado pago') ||
                          (acc.institution || '').toLowerCase().includes('mercado pago');
                        return (
                          <div
                            key={acc.id}
                            className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="font-medium text-sm truncate">{acc.name}</p>
                                <p className="text-xs text-slate-400">
                                  {acc.institution || acc.type} · {acc.currency}
                                </p>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className={`font-semibold tabular-nums text-right ${bal >= 0 ? 'text-slate-100' : 'text-rose-400'}`}>
                                  {formatMoney(bal, acc.currency)}
                                </span>
                                <div className="w-[84px] flex justify-end shrink-0">
                                  {!isMpAcc && targetMpAcc && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTxType('transfer');
                                        setTxAccountId(acc.id);
                                        setTxDestAccountId(targetMpAcc.id);
                                        setTxCurrency(acc.currency);
                                        setTxDate(new Date().toISOString().slice(0, 10));
                                        setTxDesc(`Transferencia a ${targetMpAcc.name}`);
                                        setTxAmount(bal > 0 ? String(Number(bal.toFixed(2))) : '');
                                        setShowTxModal(true);
                                      }}
                                      className="w-full py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[11px] font-semibold text-center transition"
                                      title={`Transferir desde ${acc.name} hacia ${targetMpAcc.name} con fecha de hoy`}
                                    >
                                      → MP
                                    </button>
                                  )}
                                  {isMpAcc && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMpManualOpen((prev) => !prev);
                                        setMpManualInput('');
                                      }}
                                      className="w-full py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] font-medium flex items-center justify-center gap-1 transition"
                                      title="Ingresar saldo real actual de Mercado Pago y ajustar diferencia"
                                    >
                                      <RefreshCw className="h-3 w-3" />
                                      Saldo MP
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                            {isMpAcc && mpManualOpen && (() => {
                              const parsedManual = Number(
                                mpManualInput.replace(/\s/g, '').replace(/\./g, '').replace(',', '.')
                              );
                              const hasValidManual =
                                mpManualInput.trim() !== '' && !Number.isNaN(parsedManual);
                              const manualDiff = hasValidManual
                                ? Number((parsedManual - bal).toFixed(2))
                                : null;
                              return (
                                <div className="pt-2.5 border-t border-slate-800/80 space-y-2 text-xs">
                                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={mpManualInput}
                                      onChange={(e) => setMpManualInput(e.target.value)}
                                      placeholder="Pegá tu saldo real en MP (ej: 579200,30)"
                                      className="flex-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs"
                                    />
                                    <button
                                      type="button"
                                      disabled={busy || manualDiff === null || Math.abs(manualDiff) < 0.01}
                                      onClick={() => handleAdjustMpBalance(acc, bal)}
                                      className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shrink-0 disabled:opacity-40"
                                    >
                                      Ajustar según saldo real
                                    </button>
                                  </div>
                                  {manualDiff !== null && (
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-slate-400">
                                        {Math.abs(manualDiff) < 0.01
                                          ? 'Coincide exacto con Bilanx.'
                                          : manualDiff < 0
                                            ? `Se generará un Egreso de ${formatMoney(Math.abs(manualDiff), acc.currency)}.`
                                            : `Se generará un Ingreso de ${formatMoney(manualDiff, acc.currency)}.`}
                                      </span>
                                      <span
                                        className={`font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                                          Math.abs(manualDiff) < 0.01
                                            ? 'bg-emerald-500/15 text-emerald-300'
                                            : 'bg-amber-500/15 text-amber-300'
                                        }`}
                                      >
                                        {Math.abs(manualDiff) < 0.01
                                          ? 'Conciliado ✓'
                                          : `Dif: ${manualDiff > 0 ? '+' : ''}${formatMoney(manualDiff, acc.currency)}`}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold">Últimos movimientos confirmados</h3>
                    <button
                      onClick={() => setActiveTab('transactions')}
                      className="text-xs text-emerald-400 hover:underline"
                    >
                      Ver todos
                    </button>
                  </div>
                  {confirmedTxs.length === 0 ? (
                    <p className="text-sm text-slate-400">Sin movimientos confirmados todavía.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {confirmedTxs.slice(0, 6).map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/70"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="p-2 rounded-lg bg-slate-800">
                              {tx.type === 'income' ? (
                                <ArrowDownLeft className="h-4 w-4 text-emerald-400" />
                              ) : tx.type === 'transfer' ? (
                                <ArrowLeftRight className="h-4 w-4 text-sky-400" />
                              ) : (
                                <ArrowUpRight className="h-4 w-4 text-rose-400" />
                              )}
                            </div>
                            <div className="truncate">
                              <p className="text-sm font-medium truncate">{tx.description}</p>
                              <p className="text-xs text-slate-500">{tx.occurredAt.slice(0, 10)}</p>
                            </div>
                          </div>
                          <span
                            className={`text-sm font-semibold shrink-0 ${
                              tx.type === 'income'
                                ? 'text-emerald-400'
                                : tx.type === 'transfer'
                                  ? 'text-sky-400'
                                  : 'text-rose-400'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                            {formatMoney(tx.amount, tx.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Composición de Ingresos y Egresos (mes actual ARS) */}
              {(() => {
                const palette = [
                  '#9fb84d', '#38bdf8', '#f59e0b', '#fb7185', '#a78bfa',
                  '#34d399', '#f97316', '#60a5fa', '#e879f9', '#94a3b8'
                ];
                const buildBreakdown = (kind: 'income' | 'expense') => {
                  const totals = new Map<string, { name: string; color: string; amount: number }>();
                  for (const tx of confirmedTxs) {
                    if (tx.type === 'transfer') continue;
                    if (tx.currency !== 'ARS') continue;
                    const ym = tx.statementMonth || tx.occurredAt.slice(0, 7);
                    if (ym !== currentMonth) continue;
                    if (kind === 'income' && tx.type !== 'income') continue;
                    if (kind === 'expense' && tx.type !== 'expense' && tx.type !== 'refund') continue;

                    const cat = tx.categoryId ? categories.find((c) => c.id === tx.categoryId) : null;
                    const key = cat?.id || '__none__';
                    const cur = totals.get(key) || {
                      name: cat?.name || 'Sin categoría',
                      color: cat?.color || '',
                      amount: 0
                    };
                    if (kind === 'expense' && tx.type === 'refund') {
                      cur.amount -= tx.amount;
                    } else {
                      cur.amount += tx.amount;
                    }
                    totals.set(key, cur);
                  }
                  const list = Array.from(totals.values())
                    .filter((item) => item.amount > 0.01)
                    .sort((a, b) => b.amount - a.amount)
                    .map((item, idx) => ({
                      ...item,
                      color: item.color || palette[idx % palette.length]
                    }));
                  const total = list.reduce((s, i) => s + i.amount, 0);
                  return { list, total };
                };

                const incomeData = buildBreakdown('income');
                const expenseData = buildBreakdown('expense');

                const renderCompositionCard = (
                  title: string,
                  data: { list: Array<{ name: string; color: string; amount: number }>; total: number },
                  accentClass: string
                ) => {
                  const r = 42;
                  const c = 2 * Math.PI * r;
                  let offset = 0;
                  return (
                    <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-sm sm:text-base">{title}</h3>
                        <span className={`text-xs font-bold tabular-nums ${accentClass}`}>
                          {formatMoney(data.total, 'ARS')}
                        </span>
                      </div>
                      {data.list.length === 0 ? (
                        <p className="text-xs text-slate-400 py-6 text-center">
                          Sin movimientos confirmados en este mes.
                        </p>
                      ) : (
                        <div className="flex flex-col sm:flex-row items-center gap-5">
                          <div className="relative h-32 w-32 shrink-0">
                            <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90">
                              <circle
                                cx="55"
                                cy="55"
                                r={r}
                                fill="none"
                                stroke="rgba(148,163,184,0.15)"
                                strokeWidth="14"
                              />
                              {data.list.map((item) => {
                                const pct = data.total > 0 ? item.amount / data.total : 0;
                                const dash = pct * c;
                                const el = (
                                  <circle
                                    key={item.name}
                                    cx="55"
                                    cy="55"
                                    r={r}
                                    fill="none"
                                    stroke={item.color}
                                    strokeWidth="14"
                                    strokeDasharray={`${dash} ${c - dash}`}
                                    strokeDashoffset={-offset}
                                  />
                                );
                                offset += dash;
                                return el;
                              })}
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                              <span className="text-[10px] text-slate-400">{data.list.length}</span>
                              <span className="text-[9px] text-slate-500 uppercase">categ.</span>
                            </div>
                          </div>

                          <div className="flex-1 w-full overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead className="text-[10px] uppercase text-slate-500 border-b border-slate-800">
                                <tr>
                                  <th className="py-1.5 text-left">Categoría</th>
                                  <th className="py-1.5 text-right">Monto</th>
                                  <th className="py-1.5 text-right">%</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60">
                                {data.list.map((item) => {
                                  const pct = data.total > 0 ? (item.amount / data.total) * 100 : 0;
                                  return (
                                    <tr key={item.name}>
                                      <td className="py-2 pr-2">
                                        <span className="inline-flex items-center gap-2 text-slate-200 truncate max-w-[160px]">
                                          <span
                                            className="h-2.5 w-2.5 rounded-full shrink-0"
                                            style={{ backgroundColor: item.color }}
                                          />
                                          {item.name}
                                        </span>
                                      </td>
                                      <td className="py-2 text-right font-medium tabular-nums whitespace-nowrap">
                                        {formatMoney(item.amount, 'ARS')}
                                      </td>
                                      <td className="py-2 text-right text-slate-400 tabular-nums whitespace-nowrap">
                                        {pct.toFixed(1)}%
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </section>
                  );
                };

                return (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {renderCompositionCard(`Composición de Ingresos (${currentMonth})`, incomeData, 'text-emerald-400')}
                    {renderCompositionCard(`Composición de Egresos (${currentMonth})`, expenseData, 'text-rose-400')}
                  </div>
                );
              })()}
            </div>
            );
          })()}

          {/* BANDEJA DE ENTRADA (DESPEJADA CON FILTROS Y ALERTA DE DUPLICADOS) */}
          {activeTab === 'inbox' && (
            <div className="space-y-4">
              {duplicateMap.size > 0 && (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs sm:text-sm text-amber-200 space-y-0.5">
                    <p className="font-semibold">
                      Se detectaron {duplicateMap.size} movimiento(s) sospechosos de estar duplicados
                    </p>
                    <p className="text-xs text-amber-200/80">
                      Revisá las tarjetas marcadas en ámbar abajo: cada una indica exactamente con qué otro movimiento coincide (mismo monto, tipo y fecha cercana).
                    </p>
                  </div>
                </div>
              )}

              {/* Barra de búsqueda, filtros y ordenamiento */}
              <section className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="relative">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={inboxSearch}
                      onChange={(e) => setInboxSearch(e.target.value)}
                      placeholder="Buscar descripción, comercio, cuenta..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm"
                    />
                  </div>
                  <select
                    value={inboxTypeFilter}
                    onChange={(e) =>
                      setInboxTypeFilter(e.target.value as 'all' | 'expense' | 'income' | 'transfer' | 'refund')
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm"
                  >
                    <option value="all">Todos los tipos</option>
                    <option value="expense">Egresos</option>
                    <option value="income">Ingresos</option>
                    <option value="refund">Reintegros</option>
                    <option value="transfer">Transferencias</option>
                  </select>
                  <select
                    value={inboxAccountFilter}
                    onChange={(e) => setInboxAccountFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm"
                  >
                    <option value="all">Todas las cuentas</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={inboxSortBy}
                    onChange={(e) =>
                      setInboxSortBy(
                        e.target.value as
                          | 'occurredAt_desc'
                          | 'occurredAt_asc'
                          | 'createdAt_desc'
                          | 'createdAt_asc'
                          | 'amount_desc'
                          | 'amount_asc'
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm"
                  >
                    <option value="occurredAt_desc">Orden: Fecha comprobante (reciente)</option>
                    <option value="occurredAt_asc">Orden: Fecha comprobante (antigua)</option>
                    <option value="createdAt_desc">Orden: Fecha de carga (reciente)</option>
                    <option value="createdAt_asc">Orden: Fecha de carga (antigua)</option>
                    <option value="amount_desc">Orden: Monto (mayor a menor)</option>
                    <option value="amount_asc">Orden: Monto (menor a mayor)</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <select
                    value={inboxDateField}
                    onChange={(e) => setInboxDateField(e.target.value as 'occurredAt' | 'createdAt')}
                    className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  >
                    <option value="occurredAt">Filtrar por: Fecha de comprobante</option>
                    <option value="createdAt">Filtrar por: Fecha de carga</option>
                  </select>
                  <input
                    type="date"
                    value={inboxDateFrom}
                    onChange={(e) => setInboxDateFrom(e.target.value)}
                    title="Desde"
                    className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  />
                  <span className="text-xs text-slate-500">a</span>
                  <input
                    type="date"
                    value={inboxDateTo}
                    onChange={(e) => setInboxDateTo(e.target.value)}
                    title="Hasta"
                    className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                  />
                  {(inboxSearch ||
                    inboxTypeFilter !== 'all' ||
                    inboxAccountFilter !== 'all' ||
                    inboxDateFrom ||
                    inboxDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setInboxSearch('');
                        setInboxTypeFilter('all');
                        setInboxAccountFilter('all');
                        setInboxDateFrom('');
                        setInboxDateTo('');
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>
              </section>

              <section className="p-4 md:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {filteredPendingTxs.length > 0 && (
                      <input
                        type="checkbox"
                        checked={
                          filteredPendingTxs.length > 0 &&
                          filteredPendingTxs.every((t) => selectedPendingIds.includes(t.id))
                        }
                        onChange={toggleSelectAllPending}
                        className="h-4 w-4 accent-emerald-500 rounded cursor-pointer"
                        aria-label="Seleccionar todos"
                      />
                    )}
                    <h3 className="font-semibold">
                      Borradores pendientes ({filteredPendingTxs.length}
                      {filteredPendingTxs.length !== pendingTxs.length ? ` de ${pendingTxs.length}` : ''})
                    </h3>
                  </div>

                  {selectedPendingIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleBulkConfirmPending}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                      >
                        <Check className="h-3.5 w-3.5" /> Confirmar ({selectedPendingIds.length})
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleBulkDeletePending}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-semibold text-xs flex items-center gap-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Eliminar ({selectedPendingIds.length})
                      </button>
                    </div>
                  )}
                </div>

                {filteredPendingTxs.length === 0 ? (
                  <p className="text-sm text-slate-400">
                    {pendingTxs.length === 0
                      ? 'Tu bandeja está al día. Usá el botón + Carga arriba para subir comprobantes, importar resúmenes o cargar manualmente.'
                      : 'Ningún borrador coincide con los filtros actuales.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredPendingTxs.map((tx) => {
                      const isSelected = selectedPendingIds.includes(tx.id);
                      const isExpanded = expandedInboxId === tx.id;
                      const otherAccounts = accounts.filter((a) => a.id !== tx.accountId);
                      const dupMatches = duplicateMap.get(tx.id) || [];
                      return (
                      <div
                        key={tx.id}
                        className={`p-4 rounded-xl bg-slate-950/70 border transition space-y-3 ${
                          dupMatches.length > 0
                            ? 'border-amber-500/55 bg-amber-500/5'
                            : isSelected
                              ? 'border-emerald-500/50 bg-emerald-500/5'
                              : 'border-slate-800'
                        }`}
                      >
                        {dupMatches.length > 0 && (
                          <div className="px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <span className="font-semibold">Posible duplicado:</span>{' '}
                              este movimiento (<strong>{tx.description}</strong> · {tx.occurredAt.slice(0, 10)}) coincide con{' '}
                              {dupMatches.map((m, idx) => (
                                <span key={m.id}>
                                  {idx > 0 ? ', ' : ''}
                                  <strong>{m.description}</strong> ({m.occurredAt.slice(0, 10)} ·{' '}
                                  {m.status === 'confirmed' ? 'Confirmado' : 'En Bandeja'})
                                </span>
                              ))}
                              .
                            </div>
                          </div>
                        )}
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectPending(tx.id)}
                              className="mt-1 h-4 w-4 accent-emerald-500 rounded cursor-pointer shrink-0"
                              aria-label={`Seleccionar ${tx.description}`}
                            />
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 whitespace-nowrap">
                                  {formatTxSource(tx.source)}
                                </span>
                                <span className="text-xs text-slate-400 whitespace-nowrap" title="Fecha del comprobante">
                                  Comp: {tx.occurredAt.slice(0, 10)}
                                </span>
                                {tx.createdAt && (
                                  <span className="text-[11px] text-slate-500 whitespace-nowrap" title="Fecha de carga en Bilanx">
                                    · Carga: {tx.createdAt.slice(0, 10)}
                                  </span>
                                )}
                                <span
                                  className={`text-xs font-semibold whitespace-nowrap ${
                                    tx.type === 'income'
                                      ? 'text-emerald-400'
                                      : tx.type === 'transfer'
                                        ? 'text-sky-400'
                                        : 'text-rose-400'
                                  }`}
                                >
                                  {formatTxType(tx.type)}
                                </span>
                                {tx.type === 'transfer' && (() => {
                                  const originName = accounts.find((a) => a.id === tx.accountId)?.name || 'Origen';
                                  const destName = tx.destinationAccountId
                                    ? accounts.find((a) => a.id === tx.destinationAccountId)?.name
                                    : null;
                                  return destName ? (
                                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 whitespace-nowrap font-medium">
                                      Propia: {originName} → {destName}
                                    </span>
                                  ) : (
                                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 whitespace-nowrap font-medium">
                                      Terceros{tx.merchant ? `: ${tx.merchant}` : ''}
                                    </span>
                                  );
                                })()}
                              </div>
                              <p className="font-medium text-sm text-slate-100 truncate">{tx.description}</p>
                              <p className="text-lg font-bold text-slate-100">
                                {formatMoney(tx.amount, tx.currency)}
                              </p>
                              {tx.notes && (
                                <p className="text-xs text-slate-400 italic truncate">
                                  Obs: {tx.notes}
                                </p>
                              )}
                              {tx.linkedTransactionId && (() => {
                                const linked = transactions.find((t) => t.id === tx.linkedTransactionId);
                                if (!linked) return null;
                                return (
                                  <p className="text-xs text-emerald-300/90 truncate">
                                    Netea: <strong>{linked.description}</strong> ({formatMoney(linked.amount, linked.currency)} · {linked.occurredAt.slice(0, 10)})
                                  </p>
                                );
                              })()}
                            </div>
                          </div>

                          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                            <select
                              value={tx.accountId}
                              onChange={(e) => {
                                if (e.target.value === '__create_account__') {
                                  setPendingReturnContext({ txId: tx.id, field: 'account' });
                                  setActiveTab('accounts');
                                  setParamSubTab('accounts');
                                  return;
                                }
                                void updatePendingAccount(tx.id, e.target.value);
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs max-w-[160px]"
                              title={tx.type === 'transfer' ? 'Cuenta origen' : 'Cuenta asignada'}
                            >
                              {accounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name}
                                </option>
                              ))}
                              <option value="__create_account__">+ Crear nueva cuenta...</option>
                            </select>
                            {tx.type === 'transfer' && (
                              <select
                                value={tx.destinationAccountId || ''}
                                onChange={(e) => {
                                  const destId = e.target.value;
                                  void updateDoc(doc(db, 'transactions', tx.id), {
                                    destinationAccountId: destId ? destId : deleteField()
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-sky-500/40 text-xs max-w-[175px]"
                                title="Cuenta destino (vacío = terceros)"
                              >
                                <option value="">→ Terceros (externo)</option>
                                {accounts
                                  .filter((a) => a.id !== tx.accountId)
                                  .map((a) => (
                                    <option key={a.id} value={a.id}>
                                      → {a.name}
                                    </option>
                                  ))}
                              </select>
                            )}
                            {tx.type !== 'transfer' && (
                              <select
                                value={tx.categoryId || ''}
                                onChange={(e) => {
                                  if (e.target.value === '__create_category__') {
                                    setPendingReturnContext({ txId: tx.id, field: 'category' });
                                    setNewCatType(tx.type === 'income' ? 'income' : 'expense');
                                    setActiveTab('accounts');
                                    setParamSubTab('categories');
                                    return;
                                  }
                                  void updatePendingCategory(tx.id, e.target.value);
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs max-w-[175px]"
                                title="Categoría"
                              >
                                <option value="">Sin categoría</option>
                                {categories
                                  .filter((c) => c.type === (tx.type === 'income' ? 'income' : 'expense'))
                                  .map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                <option value="__create_category__">+ Crear nueva categoría...</option>
                              </select>
                            )}

                            <div className="flex items-center gap-1.5 ml-auto sm:ml-0">
                              {tx.hasReceipt && (
                                <button
                                  type="button"
                                  disabled={loadingReceipt}
                                  onClick={() => handleViewReceipt(tx)}
                                  className="h-9 w-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 flex items-center justify-center transition"
                                  title="Ver comprobante"
                                  aria-label="Ver comprobante"
                                >
                                  <Receipt className="h-4 w-4" />
                                </button>
                              )}
                              {tx.type !== 'transfer' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setNettingTx(tx);
                                    setNettingSelectedIds([]);
                                    setNettingSearch('');
                                    setNettingStatusFilter('all');
                                  }}
                                  className="h-9 w-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 flex items-center justify-center transition"
                                  title="Vincular / Netear con otro movimiento"
                                  aria-label="Vincular / Netear"
                                >
                                  <Link2 className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => confirmPendingTx(tx, false)}
                                className="h-9 w-9 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center transition"
                                title="Confirmar"
                                aria-label="Confirmar"
                              >
                                <Check className="h-4 w-4 stroke-[2.5]" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isExpanded) {
                                    setExpandedInboxId(null);
                                  } else {
                                    setExpandedInboxId(tx.id);
                                    setBridgeAccountId(otherAccounts[0]?.id || '');
                                    setInboxNotesDraft(tx.notes || '');
                                    setInboxAmountDraft(String(tx.amount));
                                    setInboxDescDraft(tx.description);
                                    setInboxTypeDraft(tx.type);
                                  }
                                }}
                                className={`h-9 w-9 rounded-xl border flex items-center justify-center transition ${
                                  isExpanded
                                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                                }`}
                                title="Más opciones (Editar monto / Tipo / Observaciones / Regla / Transferir)"
                                aria-label="Más opciones"
                              >
                                <Plus className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-45' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTx(tx.id)}
                                className="h-9 w-9 rounded-xl text-slate-400 hover:text-rose-400 hover:bg-slate-800 flex items-center justify-center transition"
                                title="Eliminar"
                                aria-label="Eliminar"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="pt-3 border-t border-slate-800/90 space-y-3">
                            {/* Edición rápida de monto, descripción, tipo (incl. Reintegro) y observaciones */}
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <input
                                type="text"
                                value={inboxDescDraft}
                                onChange={(e) => setInboxDescDraft(e.target.value)}
                                placeholder="Descripción"
                                className="sm:col-span-5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs"
                              />
                              <input
                                type="number"
                                step="0.01"
                                value={inboxAmountDraft}
                                onChange={(e) => setInboxAmountDraft(e.target.value)}
                                placeholder="Monto neto"
                                className="sm:col-span-3 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs"
                              />
                              <select
                                value={inboxTypeDraft}
                                onChange={(e) => setInboxTypeDraft(e.target.value as TransactionType)}
                                className="sm:col-span-4 px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs"
                              >
                                <option value="expense">Gasto</option>
                                <option value="income">Ingreso</option>
                                <option value="refund">Reintegro / Devolución</option>
                                {tx.type === 'transfer' && <option value="transfer">Transferencia</option>}
                              </select>
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <input
                                type="text"
                                value={inboxNotesDraft}
                                onChange={(e) => setInboxNotesDraft(e.target.value)}
                                placeholder="Observaciones (ej: Original $12.000 - devolución $11.000)"
                                className="flex-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  updatePendingDetails(
                                    tx.id,
                                    inboxAmountDraft,
                                    inboxDescDraft,
                                    inboxTypeDraft,
                                    inboxNotesDraft
                                  )
                                }
                                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold text-xs shrink-0"
                              >
                                Guardar cambios
                              </button>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => confirmPendingTx(tx, true)}
                                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 font-medium text-xs flex items-center justify-center gap-1.5 shrink-0"
                              >
                                <Sparkles className="h-3.5 w-3.5" />
                                Confirmar + Recordar regla
                              </button>

                              {tx.type !== 'transfer' && otherAccounts.length > 0 && (
                                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 sm:justify-end">
                                  <span className="text-xs text-slate-400 whitespace-nowrap">
                                    {tx.type === 'income' ? 'Y transferir a:' : 'Fondeado desde:'}
                                  </span>
                                  <select
                                    value={bridgeAccountId}
                                    onChange={(e) => setBridgeAccountId(e.target.value)}
                                    className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs min-w-[140px]"
                                  >
                                    {otherAccounts.map((a) => (
                                      <option key={a.id} value={a.id}>
                                        {a.name}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={busy || !bridgeAccountId}
                                    onClick={() => confirmWithBridgeTransfer(tx, bridgeAccountId)}
                                    className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                                  >
                                    <ArrowLeftRight className="h-3.5 w-3.5" />
                                    Confirmar y transferir
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* MOVIMIENTOS */}
          {activeTab === 'transactions' && (
            <section className="p-4 md:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
              {transactions.some((t) => t.occurredAt.startsWith('2024-')) && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-200">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>
                      Tenés{' '}
                      <strong>
                        {transactions.filter((t) => t.occurredAt.startsWith('2024-')).length} movimiento(s)
                      </strong>{' '}
                      con año <strong>2024</strong> (entre Bandeja y Confirmados).
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleFix2024To2026}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shrink-0 disabled:opacity-50"
                  >
                    Corregir todos a 2026
                  </button>
                </div>
              )}
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    Movimientos ({filteredTxs.length} de {transactions.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    {(searchText || filterFrom || filterTo || filterType !== 'all' || filterAccountId || filterCategoryId) && (
                      <button
                        onClick={() => {
                          setSearchText('');
                          setFilterFrom('');
                          setFilterTo('');
                          setFilterType('all');
                          setFilterAccountId('');
                          setFilterCategoryId('');
                        }}
                        className="text-xs text-emerald-400 hover:underline px-1"
                      >
                        Limpiar filtros
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!recAccountId && accounts[0]) setRecAccountId(filterAccountId || accounts[0].id);
                        if (filterFrom) setRecFrom(filterFrom);
                        if (filterTo) setRecTo(filterTo);
                        setShowReconcileModal(true);
                      }}
                      className="px-3 py-1.5 rounded-xl md:rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-semibold text-xs flex items-center justify-center gap-1.5 transition shrink-0"
                    >
                      <Scale className="h-3.5 w-3.5" />
                      Conciliación
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 md:flex md:flex-wrap items-center gap-2">
                  <input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder="Buscar comercio, detalle o nro..."
                    className="col-span-2 md:w-56 px-3 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  />
                  <input
                    type="date"
                    value={filterFrom}
                    onChange={(e) => setFilterFrom(e.target.value)}
                    title="Desde"
                    className="w-full md:w-auto px-2.5 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  />
                  <input
                    type="date"
                    value={filterTo}
                    onChange={(e) => setFilterTo(e.target.value)}
                    title="Hasta"
                    className="w-full md:w-auto px-2.5 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  />
                  <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value as 'all' | TransactionType)}
                    className="w-full md:w-auto px-2.5 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  >
                    <option value="all">Todos los tipos</option>
                    <option value="expense">Egresos</option>
                    <option value="income">Ingresos</option>
                    <option value="transfer">Transferencias</option>
                  </select>
                  <select
                    value={filterAccountId}
                    onChange={(e) => setFilterAccountId(e.target.value)}
                    className="w-full md:w-auto px-2.5 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  >
                    <option value="">Todas las cuentas</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={filterCategoryId}
                    onChange={(e) => setFilterCategoryId(e.target.value)}
                    className="w-full md:w-auto px-2.5 py-2 md:py-1.5 rounded-xl md:rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  >
                    <option value="">Todas las categorías</option>
                    <option value="__transfers__">Transferencias</option>
                    <option value="__adjustments__">Ajustes</option>
                    <option value="__none__">Sin categoría</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Vista tarjetas en móvil (iPhone) */}
              <div className="md:hidden space-y-2.5">
                {filteredTxs.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4 text-center">Sin movimientos para este filtro.</p>
                ) : (
                  filteredTxs.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800/90 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[11px] text-slate-400">{tx.occurredAt.slice(0, 10)}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full ${
                              tx.status === 'confirmed'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {formatTxStatus(tx.status)}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-slate-100 truncate">{tx.description}</p>
                        <p className="text-xs text-slate-500">
                          {formatTxType(tx.type)}
                          {(() => {
                            if (tx.type === 'transfer') return ' · Transferencias';
                            const cat = categories.find((c) => c.id === tx.categoryId);
                            if (cat) return ` · ${cat.name}`;
                            if (tx.description.toLowerCase().includes('ajuste')) return ' · Ajustes';
                            return ' · Sin categoría';
                          })()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-sm font-bold ${
                            tx.type === 'income'
                              ? 'text-emerald-400'
                              : tx.type === 'transfer'
                                ? 'text-sky-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                          {formatMoney(tx.amount, tx.currency)}
                        </span>
                        {tx.hasReceipt && (
                          <button
                            type="button"
                            disabled={loadingReceipt}
                            onClick={() => handleViewReceipt(tx)}
                            className="p-2 rounded-lg text-emerald-300 active:bg-slate-800"
                            aria-label="Ver comprobante"
                            title="Ver comprobante"
                          >
                            <Receipt className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditTxModal(tx)}
                          className="p-2 rounded-lg text-slate-300 active:bg-slate-800 active:text-emerald-300"
                          aria-label="Editar"
                          title="Editar movimiento"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteTx(tx.id)}
                          className="p-2 rounded-lg text-slate-400 active:bg-slate-800 active:text-rose-400"
                          aria-label="Eliminar"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Vista tabla en escritorio */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-4">Fecha</th>
                      <th className="py-2 pr-4">Descripción</th>
                      <th className="py-2 pr-4">Tipo</th>
                      <th className="py-2 pr-4">Categoría</th>
                      <th className="py-2 pr-4">Estado</th>
                      <th className="py-2 text-right">Monto</th>
                      <th className="py-2 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredTxs.map((tx) => {
                      const cat = tx.categoryId ? categories.find((c) => c.id === tx.categoryId) : null;
                      const isAdj = !cat && tx.type !== 'transfer' && tx.description.toLowerCase().includes('ajuste');
                      return (
                      <tr key={tx.id}>
                        <td className="py-3 pr-4 text-slate-400 whitespace-nowrap">
                          {tx.occurredAt.slice(0, 10)}
                        </td>
                        <td className="py-3 pr-4 font-medium">{tx.description}</td>
                        <td className="py-3 pr-4 text-slate-300 whitespace-nowrap">{formatTxType(tx.type)}</td>
                        <td className="py-3 pr-4 text-xs text-slate-300 whitespace-nowrap">
                          {tx.type === 'transfer' ? (
                            <span className="inline-flex items-center gap-1.5 text-sky-300">
                              <span className="h-2 w-2 rounded-full shrink-0 bg-sky-400" />
                              Transferencias
                            </span>
                          ) : cat ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: cat.color || '#9fb84d' }}
                              />
                              {cat.name}
                            </span>
                          ) : isAdj ? (
                            <span className="inline-flex items-center gap-1.5 text-amber-300">
                              <span className="h-2 w-2 rounded-full shrink-0 bg-amber-400" />
                              Ajustes
                            </span>
                          ) : (
                            <span className="text-slate-500">Sin categoría</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full ${
                              tx.status === 'confirmed'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {formatTxStatus(tx.status)}
                          </span>
                        </td>
                        <td className="py-3 text-right font-semibold whitespace-nowrap">
                          {formatMoney(tx.amount, tx.currency)}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {tx.hasReceipt && (
                            <button
                              type="button"
                              disabled={loadingReceipt}
                              onClick={() => handleViewReceipt(tx)}
                              className="p-1.5 text-emerald-300 hover:text-emerald-200 mr-1"
                              title="Ver comprobante"
                            >
                              <Receipt className="h-4 w-4 inline" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditTxModal(tx)}
                            className="p-1.5 text-slate-300 hover:text-emerald-300 mr-1"
                            title="Editar movimiento"
                          >
                            <Pencil className="h-4 w-4 inline" />
                          </button>
                          <button
                            onClick={() => handleDeleteTx(tx.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4 inline" />
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TARJETAS Y PROYECCIÓN DE CUOTAS */}
          {activeTab === 'cards' && (
            <div className="space-y-6">
              <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
                <h3 className="font-semibold mb-4">Proyección de resúmenes por mes</h3>
                {cardProjections.length === 0 ? (
                  <p className="text-sm text-slate-400">
                    Cuando cargues compras en cuotas en una cuenta de tipo Tarjeta de Crédito, verás acá el compromiso mes a mes.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {cardProjections.map(([ym, totals]) => (
                      <div key={ym} className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
                        <p className="text-xs text-slate-400">Resumen {ym}</p>
                        <p className="text-lg font-bold text-slate-100 mt-1">
                          {formatMoney(totals.ARS, 'ARS')}
                        </p>
                        {totals.USD > 0 && (
                          <p className="text-sm font-semibold text-emerald-400">
                            + {formatMoney(totals.USD, 'USD')}
                          </p>
                        )}
                        <p className="text-xs text-slate-500 mt-1">{totals.count} consumos/cuotas</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
                <h3 className="font-semibold mb-4">Planes de cuotas activos ({installmentPlans.length})</h3>
                <div className="space-y-2.5">
                  {installmentPlans.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 flex items-center justify-between"
                    >
                      <div>
                        <p className="font-medium text-sm">{p.description}</p>
                        <p className="text-xs text-slate-400">
                          {p.installmentsCount} cuotas · 1er resumen: {p.firstStatementMonth}
                        </p>
                      </div>
                      <span className="font-semibold text-sm">
                        {formatMoney(p.totalAmount, p.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* PARAMETRIZACIÓN (Submódulos: Cuentas y Categorías) */}
          {activeTab === 'accounts' && (
            <div className="space-y-6">
              {pendingReturnContext && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs sm:text-sm text-emerald-300">
                    Creando {pendingReturnContext.field === 'account' ? 'nueva cuenta' : 'nueva categoría'} para tu movimiento en <strong>Bandeja</strong>. Al guardarla volverás automáticamente con la selección lista.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingReturnContext(null);
                      setActiveTab('inbox');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
                  >
                    Cancelar y volver
                  </button>
                </div>
              )}

              {/* Submódulos */}
              <div className="flex flex-wrap items-center gap-2 p-1 rounded-2xl bg-slate-900 border border-slate-800 w-full sm:w-fit">
                <button
                  type="button"
                  onClick={() => setParamSubTab('accounts')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
                    paramSubTab === 'accounts'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Wallet className="h-4 w-4" />
                  Cuentas ({accounts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setParamSubTab('categories')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
                    paramSubTab === 'categories'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Tag className="h-4 w-4" />
                  Categorías ({categories.length})
                </button>
                <button
                  type="button"
                  onClick={() => setParamSubTab('rules')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
                    paramSubTab === 'rules'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Sparkles className="h-4 w-4" />
                  Reglas ({rules.length})
                </button>
                <button
                  type="button"
                  onClick={() => setParamSubTab('sync')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
                    paramSubTab === 'sync'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <RefreshCw className="h-4 w-4" />
                  Sincronizar
                </button>
                <button
                  type="button"
                  onClick={() => setParamSubTab('shortcuts')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
                    paramSubTab === 'shortcuts'
                      ? 'bg-emerald-500 text-slate-950 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Smartphone className="h-4 w-4" />
                  Atajos
                </button>
              </div>

              {/* SUBMÓDULO 1: CUENTAS */}
              {paramSubTab === 'accounts' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  <form
                    onSubmit={handleCreateAccount}
                    className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
                  >
                    <h3 className="font-semibold">Nueva cuenta</h3>
                    <input
                      required
                      value={accName}
                      onChange={(e) => setAccName(e.target.value)}
                      placeholder="Nombre (ej: Mercado Pago, Visa Galicia, Efectivo USD)"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <select
                        value={accType}
                        onChange={(e) => setAccType(e.target.value as AccountType)}
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      >
                        <option value="wallet">Billetera Virtual</option>
                        <option value="bank">Banco</option>
                        <option value="cash">Efectivo</option>
                        <option value="credit_card">Tarjeta de Crédito</option>
                      </select>
                      <select
                        value={accCurrency}
                        onChange={(e) => setAccCurrency(e.target.value as CurrencyCode)}
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      >
                        <option value="ARS">ARS</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        value={accInstitution}
                        onChange={(e) => setAccInstitution(e.target.value)}
                        placeholder="Entidad (Brubank, Ualá...)"
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={accInitial}
                        onChange={(e) => setAccInitial(e.target.value)}
                        placeholder="Saldo al inicio"
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400">
                        Fecha de corte del saldo inicial (opcional, ej: 01/12/2026)
                      </label>
                      <input
                        type="date"
                        value={accCutoffDate}
                        onChange={(e) => setAccCutoffDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        value={accCbu}
                        onChange={(e) => setAccCbu(e.target.value)}
                        placeholder="CBU / CVU (opcional)"
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                      <input
                        value={accAlias}
                        onChange={(e) => setAccAlias(e.target.value)}
                        placeholder="Alias (opcional)"
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      />
                    </div>
                    {accType === 'credit_card' && (
                      <div className="grid grid-cols-2 gap-3">
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={accClosing}
                          onChange={(e) => setAccClosing(e.target.value)}
                          placeholder="Día de cierre"
                          className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                        />
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={accDue}
                          onChange={(e) => setAccDue(e.target.value)}
                          placeholder="Día de vencimiento"
                          className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                        />
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm"
                    >
                      Guardar cuenta
                    </button>
                  </form>

                  <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
                    <h3 className="font-semibold mb-3">Tus cuentas ({accounts.length})</h3>
                    {accounts.length === 0 ? (
                      <p className="text-xs text-slate-400">Todavía no creaste cuentas.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {accounts.map((acc) => {
                          const isEditing = editingAccId === acc.id;
                          return (
                            <div
                              key={acc.id}
                              className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-medium truncate">{acc.name}</p>
                                  <p className="text-xs text-slate-400">
                                    {acc.institution || acc.type} · {acc.currency}
                                    {acc.balanceCutoffDate ? ` · Corte: ${acc.balanceCutoffDate}` : ''}
                                  </p>
                                  <p className="text-xs text-emerald-400/90 mt-0.5">
                                    Saldo inicial: {formatMoney(acc.initialBalance || 0, acc.currency)}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isEditing) {
                                        setEditingAccId(null);
                                      } else {
                                        setEditingAccId(acc.id);
                                        setEditAccInitial(String(acc.initialBalance || 0));
                                        setEditAccCutoff(acc.balanceCutoffDate || '');
                                      }
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-emerald-300 font-medium"
                                  >
                                    {isEditing ? 'Cancelar' : 'Saldo / Corte'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAccount(acc)}
                                    className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                                    title="Eliminar cuenta"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>

                              {isEditing && (
                                <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={editAccInitial}
                                    onChange={(e) => setEditAccInitial(e.target.value)}
                                    placeholder="Saldo inicial"
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                                  />
                                  <input
                                    type="date"
                                    value={editAccCutoff}
                                    onChange={(e) => setEditAccCutoff(e.target.value)}
                                    title="Fecha de corte (ej: 01/12/2026)"
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleSaveAccountBalance(acc)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
                                  >
                                    Guardar corte
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUBMÓDULO 2: CATEGORÍAS */}
              {paramSubTab === 'categories' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Nueva categoría */}
                  <div className="lg:col-span-5 space-y-4">
                    <form
                      onSubmit={handleCreateCategory}
                      className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="font-semibold">Nueva categoría</h3>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Organizá tus ingresos y gastos a medida.
                          </p>
                        </div>
                        {categories.length === 0 && (
                          <button
                            type="button"
                            onClick={seedStarterCategories}
                            disabled={busy}
                            className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-medium"
                          >
                            Cargar base
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-400">Nombre / Descripción</label>
                        <input
                          required
                          value={newCatName}
                          onChange={(e) => setNewCatName(e.target.value)}
                          placeholder="Ej: Supermercado, Gimnasio, Sueldo..."
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-400">Tipo</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setNewCatType('expense')}
                            className={`py-2 rounded-xl text-xs font-semibold border transition ${
                              newCatType === 'expense'
                                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Gasto
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewCatType('income')}
                            className={`py-2 rounded-xl text-xs font-semibold border transition ${
                              newCatType === 'income'
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Ingreso
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs text-slate-400">Color identificatorio</label>
                        <div className="flex flex-wrap gap-2">
                          {[
                            '#10b981',
                            '#f59e0b',
                            '#f97316',
                            '#ef4444',
                            '#ec4899',
                            '#8b5cf6',
                            '#6366f1',
                            '#3b82f6',
                            '#14b8a6',
                            '#64748b'
                          ].map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setNewCatColor(hex)}
                              className={`h-7 w-7 rounded-full transition ${
                                newCatColor === hex
                                  ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 scale-110'
                                  : 'opacity-80 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: hex }}
                              aria-label={`Color ${hex}`}
                            />
                          ))}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={busy || !newCatName.trim()}
                        className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm disabled:opacity-50"
                      >
                        Crear categoría
                      </button>
                    </form>
                  </div>

                  {/* Tus categorías con filtros */}
                  <div className="lg:col-span-7 p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">
                          Tus categorías ({filteredCategories.length} de {categories.length})
                        </h3>
                        <p className="text-xs text-slate-400">Filtrá por tipo o buscá por descripción.</p>
                      </div>
                      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
                        {(
                          [
                            { id: 'all', label: 'Todas' },
                            { id: 'expense', label: 'Egresos' },
                            { id: 'income', label: 'Ingresos' }
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setCatFilterType(f.id)}
                            className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                              catFilterType === f.id
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <input
                      value={catSearch}
                      onChange={(e) => setCatSearch(e.target.value)}
                      placeholder="Buscar categoría por descripción..."
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                    />

                    {filteredCategories.length === 0 ? (
                      <p className="text-sm text-slate-400 py-8 text-center">
                        No hay categorías que coincidan con el filtro.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                        {filteredCategories.map((c) => {
                          const isEditing = editingCatId === c.id;
                          return (
                            <div
                              key={c.id}
                              className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 transition"
                            >
                              {isEditing ? (
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                  <input
                                    value={editCatName}
                                    onChange={(e) => setEditCatName(e.target.value)}
                                    className="sm:col-span-6 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                                  />
                                  <select
                                    value={editCatType}
                                    onChange={(e) => setEditCatType(e.target.value as 'expense' | 'income')}
                                    className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                                  >
                                    <option value="expense">Gasto</option>
                                    <option value="income">Ingreso</option>
                                  </select>
                                  <div className="sm:col-span-3 flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleUpdateCategory(c.id)}
                                      className="flex-1 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs"
                                    >
                                      Guardar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCatId(null)}
                                      className="px-2 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <span
                                      className="h-3 w-3 rounded-full shrink-0"
                                      style={{ backgroundColor: c.color || '#64748b' }}
                                    />
                                    <span className="text-sm font-medium text-slate-100 truncate">
                                      {c.name}
                                    </span>
                                    <span
                                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                                        c.type === 'income'
                                          ? 'bg-emerald-500/15 text-emerald-300'
                                          : 'bg-rose-500/15 text-rose-300'
                                      }`}
                                    >
                                      {c.type === 'income' ? 'Ingreso' : 'Gasto'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingCatId(c.id);
                                        setEditCatName(c.name);
                                        setEditCatType(c.type);
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCategory(c)}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                                      title="Eliminar categoría"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUBMÓDULO: REGLAS APRENDIDAS */}
              {paramSubTab === 'rules' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleCreateRule}
                    className="lg:col-span-5 p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
                  >
                    <div>
                      <h3 className="font-semibold">Nueva regla automática</h3>
                      <p className="text-xs text-slate-400">
                        Auto-categorizá futuros movimientos según comercio o descripción.
                      </p>
                    </div>
                    <input
                      value={newRulePattern}
                      onChange={(e) => setNewRulePattern(e.target.value)}
                      placeholder="Texto o comercio a detectar (ej: pedidosya, ypf)"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      required
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={newRuleMatchType}
                        onChange={(e) => setNewRuleMatchType(e.target.value as 'contains' | 'exact')}
                        className="px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      >
                        <option value="contains">Si contiene</option>
                        <option value="exact">Coincidencia exacta</option>
                      </select>
                      <select
                        value={newRuleTxType}
                        onChange={(e) => {
                          setNewRuleTxType(e.target.value as 'expense' | 'income');
                          setNewRuleCategoryId('');
                        }}
                        className="px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      >
                        <option value="expense">Para Egresos</option>
                        <option value="income">Para Ingresos</option>
                      </select>
                    </div>
                    <select
                      value={newRuleCategoryId}
                      onChange={(e) => setNewRuleCategoryId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                      required
                    >
                      <option value="">Elegir categoría a asignar...</option>
                      {categories
                        .filter((c) => c.type === newRuleTxType)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busy || !newRulePattern.trim() || !newRuleCategoryId}
                      className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm disabled:opacity-50"
                    >
                      Guardar regla
                    </button>
                  </form>

                  <div className="lg:col-span-7 p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                    <div>
                      <h3 className="font-semibold">Reglas aprendidas ({rules.length})</h3>
                      <p className="text-xs text-slate-400">
                        Se aplican automáticamente al importar comprobantes, resúmenes o movimientos de Mercado Pago.
                      </p>
                    </div>
                    {rules.length === 0 ? (
                      <p className="text-sm text-slate-400 py-6 text-center">
                        Todavía no tenés reglas. Creá una a la izquierda o usá &quot;Confirmar + Recordar regla&quot; en la Bandeja.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                        {rules.map((r) => {
                          const cat = categories.find((c) => c.id === r.categoryId);
                          return (
                            <div
                              key={r.id}
                              className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                                    {r.matchType === 'exact' ? 'Exacto' : 'Contiene'}
                                  </span>
                                  <span className="font-semibold text-slate-100">
                                    &quot;{r.pattern}&quot;
                                  </span>
                                  <span className="text-slate-500">→</span>
                                  <span className="font-medium text-emerald-300">
                                    {cat?.name || 'Categoría'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500">
                                  Aplica a: {r.transactionType === 'income' ? 'Ingresos' : 'Egresos'}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleDeleteRule(r.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 shrink-0"
                                title="Eliminar regla"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUBMÓDULO 3: SINCRONIZAR (MERCADO PAGO) */}
              {paramSubTab === 'sync' && (
                <div className="max-w-xl">
                  <form
                    onSubmit={handleMercadoPagoSync}
                    className="p-5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-amber-400 font-semibold text-base">
                        <RefreshCw className="h-5 w-5" />
                        Sincronizar Mercado Pago
                      </div>
                      {mpConnected && !mpEditingToken && (
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-medium">
                          Conectado ✓
                        </span>
                      )}
                    </div>
                    {mpConnected && !mpEditingToken ? (
                      <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-400">
                        <span>Cuenta vinculada</span>
                        <button
                          type="button"
                          onClick={handleMercadoPagoDisconnect}
                          disabled={busy}
                          className="text-rose-400 hover:underline font-medium"
                        >
                          Desconectar
                        </button>
                      </div>
                    ) : !mpEditingToken ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={handleMercadoPagoOAuth}
                          disabled={busy}
                          className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-bold transition"
                        >
                          Conectar con Mercado Pago
                        </button>
                        <button
                          type="button"
                          onClick={() => setMpEditingToken(true)}
                          className="w-full text-xs text-slate-400 hover:text-slate-200 underline"
                        >
                          o pegar Access Token manual
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <input
                          type="password"
                          value={mpToken}
                          onChange={(e) => setMpToken(e.target.value)}
                          placeholder="Access Token (se guarda seguro)"
                          className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setMpEditingToken(false)}
                          className="text-xs text-slate-400 hover:text-slate-200 underline"
                        >
                          Volver a Conectar con Mercado Pago
                        </button>
                      </div>
                    )}
                    <select
                      value={mpAccountId}
                      onChange={(e) => setMpAccountId(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                    >
                      <option value="">Cuenta Mercado Pago...</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        value={mpBeginDate}
                        onChange={(e) => setMpBeginDate(e.target.value)}
                        title="Desde fecha"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                      />
                      <input
                        type="date"
                        value={mpEndDate}
                        onChange={(e) => setMpEndDate(e.target.value)}
                        title="Hasta fecha"
                        className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="mt-1 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-sm font-semibold transition disabled:opacity-50"
                    >
                      Sincronizar pagos y compras
                    </button>
                    <p className="text-xs text-slate-500">
                      Excluye transferencias (cárgalas con comprobante IA desde + Carga o el Atajo de iPhone).
                    </p>
                  </form>
                </div>
              )}

              {/* SUBMÓDULO 4: ATAJOS (IPHONE / COMPARTIR COMPROBANTES) */}
              {paramSubTab === 'shortcuts' && (
                <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <Smartphone className="h-5 w-5 text-emerald-400 shrink-0" />
                    <div>
                      <h3 className="text-base font-semibold text-slate-100">
                        Atajo de iPhone (Compartir comprobantes)
                      </h3>
                      <p className="text-xs text-slate-400">
                        Enviá capturas o PDFs directo a tu Bandeja desde el menú Compartir de iOS.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                      <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                        1. URL del Endpoint (POST)
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="text-xs text-emerald-300 bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800 truncate flex-1">
                          {`${window.location.origin}/api/ingest-receipt`}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            copyShortcutValue(`${window.location.origin}/api/ingest-receipt`, 'url')
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 shrink-0"
                        >
                          {copiedField === 'url' ? '¡Copiada!' : 'Copiar'}
                        </button>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1.5">
                      <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                        2. Tu Clave Personal (Header: x-bilanx-key)
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="text-xs text-amber-300 bg-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-800 truncate flex-1">
                          {shortcutKey || 'Aún no generaste una clave'}
                        </code>
                        {shortcutKey && (
                          <button
                            type="button"
                            onClick={() => copyShortcutValue(shortcutKey, 'key')}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 shrink-0"
                          >
                            {copiedField === 'key' ? '¡Copiada!' : 'Copiar'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={shortcutBusy}
                          onClick={handleGenerateShortcutKey}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold shrink-0 disabled:opacity-50"
                        >
                          {shortcutKey ? 'Regenerar' : 'Generar'}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-300 bg-slate-950/50 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                    <p className="font-semibold text-slate-200">Cómo armarlo en la app Atajos (iOS):</p>
                    <p>1. Creá un atajo llamado <strong>Enviar a Bilanx</strong> y activá <strong>Mostrar en hoja para compartir</strong> (recibe Imágenes y PDFs).</p>
                    <p>2. Agregá <strong>Codificar en Base64</strong> sobre <em>Entrada del atajo</em>.</p>
                    <p>3. Agregá <strong>Obtener contenido de URL</strong> con la URL de arriba, método <strong>POST</strong>, encabezado <code className="text-emerald-300">x-bilanx-key</code> = tu clave, y cuerpo JSON con clave <code className="text-emerald-300">imageBase64</code> = <em>Codificado en Base64</em>.</p>
                    <p>4. Agregá <strong>Obtener valor de diccionario</strong> (clave <code className="text-emerald-300">summary</code>) y luego <strong>Mostrar notificación</strong>.</p>
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Navegación inferior móvil tipo app (con safe-area para Home Indicator de iPhone) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-900/95 backdrop-blur-xl border-t border-slate-800/90 flex justify-around pt-1.5 px-2 safe-bottom">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[60px] min-h-[48px] px-2 py-1 rounded-xl text-[11px] font-medium transition active:scale-95 ${
              activeTab === item.id ? 'text-emerald-400' : 'text-slate-400'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge ? (
              <span className="absolute top-0.5 right-2 px-1.5 text-[10px] rounded-full bg-amber-500 text-slate-950 font-bold">
                {item.badge}
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      {/* Modal nuevo movimiento (Bottom Sheet en iPhone, centrado en PC) */}
      {showTxModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
          <form
            onSubmit={handleCreateTransaction}
            className="w-full sm:max-w-md p-5 sm:p-6 rounded-t-3xl sm:rounded-2xl bg-slate-900 border-t sm:border border-slate-800 space-y-3 max-h-[90dvh] overflow-y-auto safe-bottom"
          >
            <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto mb-1 sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Nuevo movimiento</h3>
              <button
                type="button"
                onClick={() => setShowTxModal(false)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Cerrar
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['expense', 'income', 'refund', 'transfer'] as TransactionType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTxType(t)}
                  className={`py-2 rounded-xl text-xs font-semibold border ${
                    txType === t
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  {t === 'expense'
                    ? 'Gasto'
                    : t === 'income'
                      ? 'Ingreso'
                      : t === 'refund'
                        ? 'Reintegro'
                        : 'Transferencia'}
                </button>
              ))}
            </div>

            <select
              required
              value={txAccountId}
              onChange={(e) => setTxAccountId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
            >
              <option value="">Cuenta origen / principal...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            </select>

            {txType === 'transfer' ? (
              <select
                required
                value={txDestAccountId}
                onChange={(e) => setTxDestAccountId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              >
                <option value="">Cuenta destino...</option>
                {accounts
                  .filter((a) => a.id !== txAccountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
              </select>
            ) : (
              <select
                value={txCategoryId}
                onChange={(e) => setTxCategoryId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              >
                <option value="">Categoría (opcional)...</option>
                {categories
                  .filter((c) => c.type === (txType === 'income' ? 'income' : 'expense'))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            )}

            {txType === 'refund' && (
              <select
                value={txLinkedId}
                onChange={(e) => setTxLinkedId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              >
                <option value="">Vincular con gasto a netear (opcional)...</option>
                {transactions
                  .filter((t) => t.type === 'expense')
                  .slice(0, 60)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.occurredAt.slice(0, 10)} · {t.description} · {formatMoney(t.amount, t.currency)} (
                      {t.status === 'confirmed' ? 'Confirmado' : 'En Bandeja'})
                    </option>
                  ))}
              </select>
            )}

            <div className="grid grid-cols-2 gap-3">
              <input
                required
                type="number"
                step="0.01"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="Monto"
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
              <select
                value={txCurrency}
                onChange={(e) => setTxCurrency(e.target.value as CurrencyCode)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              >
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
              <input
                type="number"
                step="0.01"
                value={txExchangeRate}
                onChange={(e) => setTxExchangeRate(e.target.value)}
                placeholder="Cotización USD ref."
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
            </div>

            <input
              required={txType !== 'transfer'}
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              placeholder={
                txType === 'transfer'
                  ? 'Descripción (opcional, se completa sola)'
                  : 'Descripción (ej: Supermercado, Pago resumen Visa)'
              }
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
            />

            {accounts.find((a) => a.id === txAccountId)?.type === 'credit_card' && txType === 'expense' && (
              <input
                type="number"
                min={1}
                max={48}
                value={txInstallments}
                onChange={(e) => setTxInstallments(e.target.value)}
                placeholder="Cantidad de cuotas (1 = un pago)"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm"
            >
              Guardar movimiento
            </button>
          </form>
        </div>
      )}

      {/* Modal visor de comprobante estilo Hotelab (zoom, pan, rotar, reset, abrir en pestaña) */}
      {receiptModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setReceiptModal(null)}
        >
          <div
            className="w-full max-w-4xl h-[88dvh] rounded-2xl bg-slate-900 border border-slate-800 flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Barra superior estilo Hotelab */}
            <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900">
              <h3 className="font-semibold text-sm text-slate-100 truncate max-w-[220px] sm:max-w-xs">
                {receiptModal.title}
              </h3>
              <div className="flex items-center gap-1.5 flex-wrap">
                {!receiptModal.mimeType.includes('pdf') && (
                  <>
                    <span className="text-xs font-medium text-slate-400 mr-1 tabular-nums">
                      {Math.round(receiptZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setReceiptPanMode((prev) => !prev)}
                      className={`h-8 w-8 rounded-lg border flex items-center justify-center transition ${
                        receiptPanMode
                          ? 'bg-emerald-500 text-slate-950 border-emerald-500'
                          : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-emerald-500/50'
                      }`}
                      title="Mover / arrastrar imagen"
                    >
                      <Hand className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptRotation((r) => (r + 90) % 360)}
                      className="h-8 w-8 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-slate-200 flex items-center justify-center transition"
                      title="Rotar 90°"
                    >
                      <RotateCw className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                      className="h-8 w-8 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-slate-200 flex items-center justify-center transition"
                      title="Acercar"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                      className="h-8 w-8 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-slate-200 flex items-center justify-center transition"
                      title="Alejar"
                    >
                      <ZoomOut className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptZoom(1);
                        setReceiptRotation(0);
                        setReceiptPan({ x: 0, y: 0 });
                      }}
                      className="h-8 w-8 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-slate-200 flex items-center justify-center transition"
                      title="Restablecer vista"
                    >
                      <RotateCcw className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={openReceiptInNewTab}
                  className="h-8 px-2.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-xs font-medium text-slate-200 flex items-center gap-1 transition"
                  title="Abrir en nueva pestaña"
                >
                  Abrir <ExternalLink className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptModal(null)}
                  className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
                  title="Cerrar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Área de visualización interactiva */}
            <div
              className={`flex-1 overflow-hidden flex items-center justify-center bg-slate-950 relative select-none ${
                !receiptModal.mimeType.includes('pdf') && receiptPanMode
                  ? receiptDragging
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : ''
              }`}
              onWheel={(e) => {
                if (receiptModal.mimeType.includes('pdf')) return;
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.15 : -0.15;
                setReceiptZoom((z) => Math.min(4, Math.max(0.5, Number((z + delta).toFixed(2)))));
              }}
              onMouseDown={(e) => {
                if (receiptModal.mimeType.includes('pdf') || !receiptPanMode) return;
                setReceiptDragging(true);
                receiptDragStart.current = {
                  x: e.clientX,
                  y: e.clientY,
                  panX: receiptPan.x,
                  panY: receiptPan.y
                };
              }}
              onMouseMove={(e) => {
                if (!receiptDragging) return;
                setReceiptPan({
                  x: receiptDragStart.current.panX + (e.clientX - receiptDragStart.current.x),
                  y: receiptDragStart.current.panY + (e.clientY - receiptDragStart.current.y)
                });
              }}
              onMouseUp={() => setReceiptDragging(false)}
              onMouseLeave={() => setReceiptDragging(false)}
            >
              {receiptModal.mimeType.includes('pdf') ? (
                <iframe
                  src={receiptModal.dataUrl}
                  title={receiptModal.title}
                  className="w-full h-full bg-white"
                />
              ) : (
                <img
                  src={receiptModal.dataUrl}
                  alt={receiptModal.title}
                  draggable={false}
                  style={{
                    transform: `translate(${receiptPan.x}px, ${receiptPan.y}px) scale(${receiptZoom}) rotate(${receiptRotation}deg)`,
                    transition: receiptDragging ? 'none' : 'transform 150ms ease'
                  }}
                  className="max-w-full max-h-full object-contain rounded-lg shadow-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
      {/* Modal buscador para Vincular / Agrupar / Netear movimientos (en Bandeja o Confirmados) */}
      {nettingTx && (() => {
        const q = nettingSearch.trim().toLowerCase();
        const candidates = transactions.filter((t) => {
          if (t.id === nettingTx.id) return false;
          if (t.currency !== nettingTx.currency) return false;
          if (t.type === 'transfer') return false;
          if (nettingStatusFilter !== 'all' && t.status !== nettingStatusFilter) return false;
          if (q) {
            const hay = `${t.description} ${t.merchant || ''} ${t.amount} ${t.occurredAt.slice(0, 10)}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const selectedTxs = transactions.filter((t) => nettingSelectedIds.includes(t.id));
        const allTxs = [nettingTx, ...selectedTxs];
        const signedVal = (t: Transaction) => (t.type === 'expense' ? -t.amount : t.amount);
        const signedTotal = Number(allTxs.reduce((acc, t) => acc + signedVal(t), 0).toFixed(2));
        const allSameType = allTxs.every(
          (t) => (t.type === 'expense') === (nettingTx.type === 'expense')
        );

        return (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
            onClick={() => setNettingTx(null)}
          >
            <div
              className="w-full max-w-2xl max-h-[88dvh] rounded-2xl bg-slate-900 border border-slate-800 flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-semibold text-base flex items-center gap-2">
                    <Link2 className="h-4 w-4 text-amber-300 shrink-0" />
                    Vincular movimientos (agrupar o netear)
                  </h3>
                  <p className="text-xs text-slate-400 truncate mt-0.5">
                    Base: <strong>{nettingTx.description}</strong> ({formatTxType(nettingTx.type)} · {formatMoney(nettingTx.amount, nettingTx.currency)}). Mismo tipo se suma; tipo opuesto se netea.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setNettingTx(null)}
                  className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={nettingSearch}
                    onChange={(e) => setNettingSearch(e.target.value)}
                    placeholder="Buscar por comercio, descripción, monto o fecha..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 shrink-0">
                  {(
                    [
                      ['all', 'Todos'],
                      ['pending', 'En Bandeja'],
                      ['confirmed', 'Confirmados']
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setNettingStatusFilter(val)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                        nettingStatusFilter === val
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {candidates.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-8">
                    No se encontraron movimientos en {nettingTx.currency} que coincidan.
                  </p>
                ) : (
                  candidates.map((c) => {
                    const checked = nettingSelectedIds.includes(c.id);
                    const sameSign = (c.type === 'expense') === (nettingTx.type === 'expense');
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setNettingSelectedIds((prev) =>
                            prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                          checked
                            ? 'bg-emerald-500/10 border-emerald-500/50'
                            : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            readOnly
                            className="h-4 w-4 accent-emerald-500 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-medium text-slate-100 truncate">
                                {c.description}
                              </span>
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap font-medium ${
                                  c.status === 'confirmed'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-amber-500/15 text-amber-300'
                                }`}
                              >
                                {c.status === 'confirmed' ? 'Confirmado' : 'En Bandeja'}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 whitespace-nowrap">
                                {sameSign ? '+ Suma' : '− Netea'} ({formatTxType(c.type)})
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {c.occurredAt.slice(0, 10)} · {accounts.find((a) => a.id === c.accountId)?.name || 'Cuenta'}
                            </p>
                          </div>
                        </div>
                        <span className="font-semibold text-sm text-slate-100 whitespace-nowrap shrink-0">
                          {formatMoney(c.amount, c.currency)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="p-4 border-t border-slate-800 bg-slate-950/60 space-y-3">
                {selectedTxs.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 space-y-0.5">
                    {Math.abs(signedTotal) <= 0.01 ? (
                      <p className="font-semibold">
                        Resultado: se compensan en <span className="text-emerald-300">$0,00</span> y se eliminan todos.
                      </p>
                    ) : (
                      <p className="font-semibold">
                        Resultado ({allSameType ? 'Agrupado en 1 línea' : 'Neteado'}):{' '}
                        <span className="text-emerald-300">
                          {signedTotal < 0 ? 'Gasto' : 'Ingreso'} de {formatMoney(Math.abs(signedTotal), nettingTx.currency)}
                        </span>
                      </p>
                    )}
                    <p className="text-emerald-200/80">
                      Se integrarán {allTxs.length} movimientos en una sola línea con el detalle completo en Observaciones.
                    </p>
                  </div>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setNettingTx(null)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy || nettingSelectedIds.length === 0}
                    onClick={handleApplyNetting}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
                  >
                    Aplicar vinculación
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Modal de edición completa de movimiento */}
      {editingTx && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end md:items-center justify-center md:p-6"
        >
          <form
            onSubmit={handleSaveEditTx}
            className="w-full md:max-w-2xl rounded-t-3xl md:rounded-2xl bg-slate-900 border-t md:border border-slate-800 p-5 md:p-6 pb-8 md:pb-6 space-y-4 max-h-[94dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Editar movimiento</h3>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['expense', 'income', 'refund', 'transfer'] as TransactionType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setEditTxType(t)}
                  className={`py-2 rounded-xl text-xs font-semibold border ${
                    editTxType === t
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  {t === 'expense'
                    ? 'Gasto'
                    : t === 'income'
                      ? 'Ingreso'
                      : t === 'refund'
                        ? 'Reintegro'
                        : 'Transferencia'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Cuenta principal</label>
                <select
                  required
                  value={editTxAccountId}
                  onChange={(e) => setEditTxAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                >
                  <option value="">Elegir cuenta...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
              </div>
              {editTxType === 'transfer' ? (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Cuenta destino</label>
                  <select
                    required
                    value={editTxDestAccountId}
                    onChange={(e) => setEditTxDestAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  >
                    <option value="">Elegir destino...</option>
                    {accounts
                      .filter((a) => a.id !== editTxAccountId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.currency})
                        </option>
                      ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Categoría</label>
                  <select
                    value={editTxCategoryId}
                    onChange={(e) => setEditTxCategoryId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                  >
                    <option value="">Sin categoría</option>
                    {categories
                      .filter((c) => c.type === (editTxType === 'income' ? 'income' : 'expense'))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-400 mb-1">Monto</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  value={editTxAmount}
                  onChange={(e) => setEditTxAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Moneda</label>
                <select
                  value={editTxCurrency}
                  onChange={(e) => setEditTxCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                >
                  <option value="ARS">ARS</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Fecha</label>
                <input
                  type="date"
                  required
                  value={editTxDate}
                  onChange={(e) => setEditTxDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Estado</label>
                <select
                  value={editTxStatus}
                  onChange={(e) => setEditTxStatus(e.target.value as Transaction['status'])}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
                >
                  <option value="confirmed">Confirmado</option>
                  <option value="pending">Pendiente (Bandeja)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Descripción</label>
              <input
                type="text"
                required
                value={editTxDesc}
                onChange={(e) => setEditTxDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Observaciones</label>
              <input
                type="text"
                value={editTxNotes}
                onChange={(e) => setEditTxNotes(e.target.value)}
                placeholder="Notas opcionales..."
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Modal Modo Conciliación (estilo Concilens lado a lado) */}
      {showReconcileModal && (() => {
        const recAcc = accounts.find((a) => a.id === recAccountId);
        const recCurrency: CurrencyCode = recAcc?.currency || 'ARS';

        const getDir = (t: Transaction): 'income' | 'expense' => {
          if (t.type === 'income' || t.type === 'refund') return 'income';
          if (t.type === 'transfer') return t.destinationAccountId === recAccountId ? 'income' : 'expense';
          return 'expense';
        };
        const getRealSigned = (r: (typeof recRows)[number]) => (r.type === 'income' ? r.amount : -r.amount);
        const getBilanxSigned = (t: Transaction) => (getDir(t) === 'income' ? t.amount : -t.amount);

        const hasData = recRows.length > 0 || Boolean(recResult);
        const periodBilanxTxs = transactions.filter((t) => {
          const involvesAccount =
            t.accountId === recAccountId || (t.type === 'transfer' && t.destinationAccountId === recAccountId);
          if (!involvesAccount) return false;
          const d = t.occurredAt.slice(0, 10);
          if (recFrom && d < recFrom) return false;
          if (recTo && d > recTo) return false;
          return true;
        });

        const groupByRealId = new Map<string, (typeof recGroups)[number]>();
        const groupByBilanxId = new Map<string, (typeof recGroups)[number]>();
        for (const g of recGroups) {
          for (const rid of g.realIds) groupByRealId.set(rid, g);
          for (const bid of g.bilanxIds) groupByBilanxId.set(bid, g);
        }

        const unmatchedRealCount = recRows.filter((r) => !groupByRealId.has(r.externalId)).length;
        const unmatchedBilanxCount = periodBilanxTxs.filter((t) => !groupByBilanxId.has(t.id)).length;

        const rq = recRealSearch.trim().toLowerCase();
        const displayedReal = recRows
          .filter((r) => {
            if (recOnlyUnmatched && groupByRealId.has(r.externalId)) return false;
            if (recRealType !== 'all' && r.type !== recRealType) return false;
            if (rq) {
              const hay = `${r.description} ${r.amount} ${r.occurredAt.slice(0, 10)}`.toLowerCase();
              if (!hay.includes(rq)) return false;
            }
            return true;
          })
          .sort((a, b) => {
            if (recRealSort === 'date_asc') return a.occurredAt.localeCompare(b.occurredAt);
            if (recRealSort === 'amount_desc') return b.amount - a.amount;
            if (recRealSort === 'amount_asc') return a.amount - b.amount;
            return b.occurredAt.localeCompare(a.occurredAt);
          });

        const bq = recBilanxSearch.trim().toLowerCase();
        const displayedBilanx = periodBilanxTxs
          .filter((t) => {
            if (recOnlyUnmatched && groupByBilanxId.has(t.id)) return false;
            if (recBilanxType !== 'all' && t.type !== recBilanxType) return false;
            if (bq) {
              const hay = `${t.description} ${t.merchant || ''} ${t.amount} ${t.occurredAt.slice(0, 10)}`.toLowerCase();
              if (!hay.includes(bq)) return false;
            }
            return true;
          })
          .sort((a, b) => {
            if (recBilanxSort === 'date_asc') return a.occurredAt.localeCompare(b.occurredAt);
            if (recBilanxSort === 'amount_desc') return b.amount - a.amount;
            if (recBilanxSort === 'amount_asc') return a.amount - b.amount;
            return b.occurredAt.localeCompare(a.occurredAt);
          });

        const realVisibleNet = displayedReal.reduce((s, r) => s + getRealSigned(r), 0);
        const bilanxVisibleNet = displayedBilanx.reduce((s, t) => s + getBilanxSigned(t), 0);

        const selRealNet = recRows
          .filter((r) => recSelectedRealIds.includes(r.externalId))
          .reduce((s, r) => s + getRealSigned(r), 0);
        const selBilanxNet = periodBilanxTxs
          .filter((t) => recSelectedBilanxIds.includes(t.id))
          .reduce((s, t) => s + getBilanxSigned(t), 0);
        const selDiff = Number((selRealNet - selBilanxNet).toFixed(2));

        return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
          <div className="w-full max-w-6xl max-h-[94dvh] rounded-2xl bg-slate-900 border border-slate-800 flex flex-col overflow-hidden shadow-2xl">
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-base flex items-center gap-2">
                  <Scale className="h-4 w-4 text-emerald-400" />
                  Modo Conciliación
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Seleccioná 1 o más movimientos de cada lado para vincularlos y ver el neto de la diferencia en vivo.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSavedRecs((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition ${
                    showSavedRecs
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  Guardadas ({savedRecs.length})
                </button>
                <button
                  type="button"
                  disabled={!hasData}
                  onClick={handleSaveReconciliation}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition"
                >
                  <Save className="h-3.5 w-3.5" />
                  Guardar
                </button>
                <button
                  type="button"
                  onClick={() => setShowReconcileModal(false)}
                  className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Panel de conciliaciones guardadas */}
            {showSavedRecs && (
              <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/70 space-y-2 max-h-44 overflow-y-auto">
                <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  Conciliaciones guardadas
                </p>
                {savedRecs.length === 0 ? (
                  <p className="text-xs text-slate-500">Todavía no guardaste ninguna conciliación.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {savedRecs.map((s) => (
                      <div
                        key={s.id}
                        className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadReconciliation(s)}
                          className="text-left min-w-0 flex-1 hover:text-emerald-300 transition"
                        >
                          <p className="font-medium truncate">{s.name}</p>
                          <p className="text-[10px] text-slate-500">
                            {s.savedAt.slice(0, 10)} · {s.rows.length} reales · {s.groups.length} vínculos
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSavedReconciliation(s.id)}
                          className="p-1 text-slate-400 hover:text-rose-400 shrink-0"
                          title="Eliminar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Controles superiores */}
            <div className="p-4 border-b border-slate-800 space-y-3 bg-slate-950/40">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <select
                  value={recAccountId}
                  onChange={(e) => {
                    setRecAccountId(e.target.value);
                    setRecSelectedRealIds([]);
                    setRecSelectedBilanxIds([]);
                    if (recRows.length > 0 && e.target.value) {
                      runReconciliation(e.target.value, recFrom, recTo, recRows);
                    }
                  }}
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs sm:text-sm"
                >
                  <option value="">Seleccioná la cuenta a conciliar...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={recFrom}
                  onChange={(e) => {
                    setRecFrom(e.target.value);
                    if (recRows.length > 0 && recAccountId) {
                      runReconciliation(recAccountId, e.target.value, recTo, recRows);
                    }
                  }}
                  title="Desde"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                />
                <input
                  type="date"
                  value={recTo}
                  onChange={(e) => {
                    setRecTo(e.target.value);
                    if (recRows.length > 0 && recAccountId) {
                      runReconciliation(recAccountId, recFrom, e.target.value, recRows);
                    }
                  }}
                  title="Hasta"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs transition">
                    <FileSpreadsheet className="h-4 w-4" />
                    {recBusy ? 'Analizando...' : 'Adjuntar Excel / CSV o Capturas / PDF'}
                    <input
                      type="file"
                      multiple
                      accept=".xlsx,.xls,.csv,image/*,application/pdf"
                      onChange={handleReconcileFiles}
                      className="hidden"
                      disabled={recBusy}
                    />
                  </label>
                  {hasData && (
                    <button
                      type="button"
                      onClick={() => setRecOnlyUnmatched((v) => !v)}
                      className={`px-3 py-2 rounded-xl border text-xs font-medium transition ${
                        recOnlyUnmatched
                          ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      {recOnlyUnmatched ? 'Mostrando solo sin vincular' : 'Mostrar solo sin vincular'}
                    </button>
                  )}
                </div>
                {recStatus && <span className="text-xs text-slate-300">{recStatus}</span>}
              </div>

              {/* Barra flotante de vinculación muchos-a-muchos */}
              {(recSelectedRealIds.length > 0 || recSelectedBilanxIds.length > 0) && (
                <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/35 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      Real ({recSelectedRealIds.length}):{' '}
                      <strong className="text-emerald-300 tabular-nums">{formatMoney(selRealNet, recCurrency)}</strong>
                    </span>
                    <span>
                      Bilanx ({recSelectedBilanxIds.length}):{' '}
                      <strong className="text-sky-300 tabular-nums">{formatMoney(selBilanxNet, recCurrency)}</strong>
                    </span>
                    <span className={`font-bold tabular-nums px-2 py-0.5 rounded-full ${Math.abs(selDiff) < 0.05 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}`}>
                      Neto dif: {selDiff > 0 ? '+' : ''}{formatMoney(selDiff, recCurrency)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRecSelectedRealIds([]);
                        setRecSelectedBilanxIds([]);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                    >
                      Limpiar
                    </button>
                    <button
                      type="button"
                      disabled={recSelectedRealIds.length + recSelectedBilanxIds.length < 2}
                      onClick={handleLinkSelected}
                      className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold disabled:opacity-40"
                    >
                      Vincular ({recSelectedRealIds.length} ↔ {recSelectedBilanxIds.length})
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!hasData ? (
              <div className="flex-1 flex items-center justify-center p-10 text-sm text-slate-400 text-center">
                Elegí la cuenta, el rango de fechas y adjuntá el archivo o una o más capturas del resumen para iniciar la conciliación lado a lado.
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                  {/* Columna Izquierda: REAL */}
                  <div className="rounded-2xl bg-slate-950/60 border border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/70 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                          Movimientos reales ({displayedReal.length})
                        </h4>
                        <span className="text-xs font-bold tabular-nums text-emerald-300">
                          Subtotal neto: {formatMoney(realVisibleNet, recCurrency)}
                        </span>
                      </div>
                      <div className="grid grid-cols-12 gap-1.5">
                        <input
                          value={recRealSearch}
                          onChange={(e) => setRecRealSearch(e.target.value)}
                          placeholder="Buscar..."
                          className="col-span-5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                        />
                        <select
                          value={recRealType}
                          onChange={(e) => setRecRealType(e.target.value as 'all' | 'income' | 'expense')}
                          className="col-span-3 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                        >
                          <option value="all">Todos</option>
                          <option value="income">Ingresos</option>
                          <option value="expense">Egresos</option>
                        </select>
                        <select
                          value={recRealSort}
                          onChange={(e) => setRecRealSort(e.target.value as 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc')}
                          className="col-span-4 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                        >
                          <option value="date_desc">Fecha ↓</option>
                          <option value="date_asc">Fecha ↑</option>
                          <option value="amount_desc">Monto ↓</option>
                          <option value="amount_asc">Monto ↑</option>
                        </select>
                      </div>
                      <p className="text-[10px] text-amber-300">{unmatchedRealCount} sin vincular</p>
                    </div>
                    <div className="p-2.5 space-y-2 max-h-[50dvh] overflow-y-auto">
                      {displayedReal.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">Sin movimientos para mostrar.</p>
                      ) : (
                        displayedReal.map((r) => {
                          const grp = groupByRealId.get(r.externalId);
                          const isSelected = recSelectedRealIds.includes(r.externalId);
                          return (
                            <div
                              key={r.externalId}
                              onClick={() => {
                                if (grp) return;
                                setRecSelectedRealIds((prev) =>
                                  prev.includes(r.externalId) ? prev.filter((id) => id !== r.externalId) : [...prev, r.externalId]
                                );
                              }}
                              className={`p-2.5 rounded-xl border text-xs transition ${
                                grp
                                  ? 'bg-emerald-500/8 border-emerald-500/30'
                                  : isSelected
                                    ? 'bg-sky-500/15 border-sky-400 cursor-pointer'
                                    : 'bg-slate-900/70 border-slate-800 hover:border-amber-500/50 cursor-pointer'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-medium text-slate-100 truncate">{r.description}</p>
                                  <p className="text-[11px] text-slate-400">
                                    {r.occurredAt.slice(0, 10)} · {r.type === 'income' ? 'Ingreso' : 'Gasto'}
                                  </p>
                                </div>
                                <span className={`font-semibold tabular-nums shrink-0 ${r.type === 'income' ? 'text-emerald-300' : 'text-rose-300'}`}>
                                  {r.type === 'income' ? '+' : '-'}{formatMoney(r.amount, r.currency)}
                                </span>
                              </div>
                              <div className="mt-2 flex items-center justify-between gap-2">
                                {grp ? (
                                  <>
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 truncate">
                                      ✓ Vinculado ({grp.realIds.length} ↔ {grp.bilanxIds.length})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleUnlinkGroup(grp.id);
                                      }}
                                      className="text-[10px] text-rose-300 hover:underline shrink-0"
                                    >
                                      Desvincular
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-[10px] text-amber-300">
                                      {isSelected ? '✓ Seleccionado' : 'Clic para seleccionar'}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={recBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleAddMissingRecRow(r);
                                      }}
                                      className="px-2 py-0.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[10px] shrink-0"
                                    >
                                      + Bandeja
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Columna Derecha: BILANX */}
                  <div className="rounded-2xl bg-slate-950/60 border border-slate-800 overflow-hidden">
                    <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900/70 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                          Registrado en Bilanx ({displayedBilanx.length})
                        </h4>
                        <span className="text-xs font-bold tabular-nums text-sky-300">
                          Subtotal neto: {formatMoney(bilanxVisibleNet, recCurrency)}
                        </span>
                      </div>
                      <div className="grid grid-cols-12 gap-1.5">
                        <input
                          value={recBilanxSearch}
                          onChange={(e) => setRecBilanxSearch(e.target.value)}
                          placeholder="Buscar..."
                          className="col-span-5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                        />
                        <select
                          value={recBilanxType}
                          onChange={(e) => setRecBilanxType(e.target.value as 'all' | 'income' | 'expense' | 'transfer' | 'refund')}
                          className="col-span-3 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                        >
                          <option value="all">Todos</option>
                          <option value="income">Ingresos</option>
                          <option value="expense">Egresos</option>
                          <option value="refund">Reintegros</option>
                          <option value="transfer">Transf.</option>
                        </select>
                        <select
                          value={recBilanxSort}
                          onChange={(e) => setRecBilanxSort(e.target.value as 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc')}
                          className="col-span-4 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                        >
                          <option value="date_desc">Fecha ↓</option>
                          <option value="date_asc">Fecha ↑</option>
                          <option value="amount_desc">Monto ↓</option>
                          <option value="amount_asc">Monto ↑</option>
                        </select>
                      </div>
                      <p className="text-[10px] text-rose-300">{unmatchedBilanxCount} sin vincular</p>
                    </div>
                    <div className="p-2.5 space-y-2 max-h-[50dvh] overflow-y-auto">
                      {displayedBilanx.length === 0 ? (
                        <p className="text-xs text-slate-500 py-6 text-center">Sin movimientos para mostrar.</p>
                      ) : (
                        displayedBilanx.map((t) => {
                          const grp = groupByBilanxId.get(t.id);
                          const isSelected = recSelectedBilanxIds.includes(t.id);
                          const dir = getDir(t);
                          return (
                            <div
                              key={t.id}
                              onClick={() => {
                                if (grp) return;
                                setRecSelectedBilanxIds((prev) =>
                                  prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                                );
                              }}
                              className={`p-2.5 rounded-xl border text-xs transition ${
                                grp
                                  ? 'bg-emerald-500/8 border-emerald-500/30'
                                  : isSelected
                                    ? 'bg-sky-500/15 border-sky-400 cursor-pointer'
                                    : 'bg-slate-900/70 border-slate-800 hover:border-rose-500/50 cursor-pointer'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-medium text-slate-100 truncate">{t.description}</p>
                                  <p className="text-[11px] text-slate-400">
                                    {t.occurredAt.slice(0, 10)} · {formatTxType(t.type)} · {formatTxStatus(t.status)}
                                  </p>
                                </div>
                                <span className={`font-semibold tabular-nums shrink-0 ${dir === 'income' ? 'text-emerald-300' : 'text-rose-300'}`}>
                                  {dir === 'income' ? '+' : '-'}{formatMoney(t.amount, t.currency)}
                                </span>
                              </div>
                              <div className="mt-2 flex items-center justify-between gap-2">
                                {grp ? (
                                  <>
                                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 truncate">
                                      ✓ Vinculado ({grp.realIds.length} ↔ {grp.bilanxIds.length})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleUnlinkGroup(grp.id);
                                      }}
                                      className="text-[10px] text-rose-300 hover:underline shrink-0"
                                    >
                                      Desvincular
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-[10px] text-rose-300">
                                      {isSelected ? '✓ Seleccionado' : 'Clic para seleccionar'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openEditTxModal(t);
                                      }}
                                      className="p-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
                                      title="Editar movimiento"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        );
      })()}
    </div>
  );
}
