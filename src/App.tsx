import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  CreditCard,
  FileSpreadsheet,
  Inbox,
  LayoutDashboard,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wallet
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

  // Category CRUD state
  const [newCatName, setNewCatName] = useState('');
  const [newCatType, setNewCatType] = useState<'expense' | 'income'>('expense');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatType, setEditCatType] = useState<'expense' | 'income'>('expense');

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
      await addDoc(collection(db, 'accounts'), payload);
      setAccName('');
      setAccInstitution('');
      setAccInitial('0');
      setAccCutoffDate('');
      setAccCbu('');
      setAccAlias('');
      setStatusMsg('Cuenta creada correctamente.');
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
        await addDoc(collection(db, 'transactions'), {
          ownerId: u.uid,
          type: txType,
          status: 'confirmed',
          accountId: txAccountId,
          ...(txType === 'transfer' ? { destinationAccountId: txDestAccountId } : {}),
          ...(txType !== 'transfer' && txCategoryId ? { categoryId: txCategoryId } : {}),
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
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transactions');
    } finally {
      setBusy(false);
    }
  }

  async function confirmPendingTx(tx: Transaction, learnRule: boolean) {
    if (!user) return;
    setBusy(true);
    try {
      await updateDoc(doc(db, 'transactions', tx.id), { status: 'confirmed' });
      if (learnRule && tx.type !== 'transfer' && tx.categoryId && (tx.merchant || tx.description)) {
        const pattern = (tx.merchant || tx.description).trim().toLowerCase().slice(0, 60);
        await addDoc(collection(db, 'categoryRules'), {
          ownerId: user.uid,
          pattern,
          matchType: 'contains',
          transactionType: tx.type,
          categoryId: tx.categoryId,
          priority: 100,
          usageCount: 1,
          isActive: true,
          createdAt: new Date().toISOString()
        });
      }
      setStatusMsg('Movimiento confirmado.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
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
      await addDoc(collection(db, 'categories'), {
        ownerId: u.uid,
        name: name.slice(0, 60),
        type: newCatType,
        color: newCatType === 'income' ? '#10b981' : '#f59e0b',
        createdAt: new Date().toISOString()
      });
      setNewCatName('');
      setStatusMsg(`Categoría "${name}" creada.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'categories');
    } finally {
      setBusy(false);
    }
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

  async function handleReceiptUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const u = await ensureSignedIn();
    if (!u) return;

    setBusy(true);
    setStatusMsg(null);
    try {
      const idToken = await u.getIdToken();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || '');
          resolve(res.includes(',') ? res.split(',')[1] : res);
        };
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(file);
      });

      const resp = await fetch('/api/ingest-receipt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: file.type || 'image/jpeg',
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
      if (q) {
        const hay = `${tx.description} ${tx.merchant || ''} ${tx.operationNumber || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, searchText, filterFrom, filterTo, filterType, filterAccountId]);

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
    { id: 'accounts', label: 'Cuentas', icon: <Wallet className="h-5 w-5" /> }
  ];

  const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      {/* Sidebar escritorio */}
      <aside className="hidden md:flex md:w-64 md:flex-col border-r border-slate-800 bg-slate-900/60 p-4 justify-between">
        <div>
          <div className="flex items-center gap-3 px-2 py-3 mb-6">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center font-bold text-emerald-400">
              B
            </div>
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
            <span className="md:hidden h-8 w-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center font-bold text-emerald-400 text-sm">
              B
            </span>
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
              onClick={() => {
                setTxType('transfer');
                setShowTxModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 font-semibold text-xs md:text-sm transition"
              title="Transferencia rápida entre cuentas propias"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span className="hidden sm:inline">Transferir</span>
            </button>
            <button
              onClick={() => {
                setTxType('expense');
                setShowTxModal(true);
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm transition"
            >
              <Plus className="h-4 w-4" />
              Nuevo
            </button>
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
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  <p className="text-xs text-slate-400">Ingresos ({currentMonth}) ARS</p>
                  <p className="text-2xl font-bold text-emerald-400 mt-1">
                    {formatMoney(monthlyMetrics.ARS.income, 'ARS')}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  <p className="text-xs text-slate-400">Gastos ({currentMonth}) ARS</p>
                  <p className="text-2xl font-bold text-rose-400 mt-1">
                    {formatMoney(monthlyMetrics.ARS.expense, 'ARS')}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  <p className="text-xs text-slate-400">Ingresos ({currentMonth}) USD</p>
                  <p className="text-2xl font-bold text-emerald-400 mt-1">
                    {formatMoney(monthlyMetrics.USD.income, 'USD')}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  <p className="text-xs text-slate-400">Gastos ({currentMonth}) USD</p>
                  <p className="text-2xl font-bold text-rose-400 mt-1">
                    {formatMoney(monthlyMetrics.USD.expense, 'USD')}
                  </p>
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
                      Todavía no cargaste cuentas. Andá a <strong>Cuentas</strong> para agregar efectivo, bancos, billeteras o tarjetas.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {accounts.map((acc) => {
                        const bal = computeAccountBalance(acc, transactions);
                        return (
                          <div
                            key={acc.id}
                            className="flex items-center justify-between p-3 rounded-xl bg-slate-950/60 border border-slate-800/80"
                          >
                            <div>
                              <p className="font-medium text-sm">{acc.name}</p>
                              <p className="text-xs text-slate-400">
                                {acc.institution || acc.type} · {acc.currency}
                              </p>
                            </div>
                            <span className={`font-semibold ${bal >= 0 ? 'text-slate-100' : 'text-rose-400'}`}>
                              {formatMoney(bal, acc.currency)}
                            </span>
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
            </div>
          )}

          {/* BANDEJA DE ENTRADA (CARGA CERO FRICCIÓN) */}
          {activeTab === 'inbox' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <label className="cursor-pointer p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 transition flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                    <Sparkles className="h-4 w-4" />
                    Ingesta de comprobante (IA)
                  </div>
                  <p className="text-xs text-slate-400">
                    Subí una captura o PDF de transferencia/ticket. Detecta CBU/Alias propio automáticamente.
                  </p>
                  <span className="mt-auto inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Upload className="h-3.5 w-3.5" /> Elegir imagen o PDF
                  </span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleReceiptUpload}
                    className="hidden"
                    disabled={busy}
                  />
                </label>

                <label className="cursor-pointer p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 transition flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-sky-400 font-semibold text-sm">
                    <FileSpreadsheet className="h-4 w-4" />
                    Importar resumen (.xlsx / .csv)
                  </div>
                  <p className="text-xs text-slate-400">
                    Conciliá extractos bancarios o resúmenes de tarjeta con deduplicación automática.
                  </p>
                  <span className="mt-auto inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Upload className="h-3.5 w-3.5" /> Elegir archivo
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelImport}
                    className="hidden"
                    disabled={busy}
                  />
                </label>

                <form
                  onSubmit={handleMercadoPagoSync}
                  className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
                      <RefreshCw className="h-4 w-4" />
                      Sincronizar Mercado Pago
                    </div>
                    {mpConnected && !mpEditingToken && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-medium">
                        Conectado ✓
                      </span>
                    )}
                  </div>
                  {mpConnected && !mpEditingToken ? (
                    <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-400">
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
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={handleMercadoPagoOAuth}
                        disabled={busy}
                        className="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold transition"
                      >
                        Conectar con Mercado Pago
                      </button>
                      <button
                        type="button"
                        onClick={() => setMpEditingToken(true)}
                        className="w-full text-[11px] text-slate-400 hover:text-slate-200 underline"
                      >
                        o pegar Access Token manual
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <input
                        type="password"
                        value={mpToken}
                        onChange={(e) => setMpToken(e.target.value)}
                        placeholder="Access Token (se guarda seguro)"
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setMpEditingToken(false)}
                        className="text-[11px] text-slate-400 hover:text-slate-200 underline"
                      >
                        Volver a Conectar con Mercado Pago
                      </button>
                    </div>
                  )}
                  <select
                    value={mpAccountId}
                    onChange={(e) => setMpAccountId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  >
                    <option value="">Cuenta Mercado Pago...</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="date"
                      value={mpBeginDate}
                      onChange={(e) => setMpBeginDate(e.target.value)}
                      title="Desde fecha"
                      className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                    />
                    <input
                      type="date"
                      value={mpEndDate}
                      onChange={(e) => setMpEndDate(e.target.value)}
                      title="Hasta fecha"
                      className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-[11px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="mt-1 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs font-semibold transition disabled:opacity-50"
                  >
                    Sincronizar pagos y compras
                  </button>
                  <p className="text-[11px] text-slate-500">
                    Excluye transferencias (cárgalas con comprobante IA).
                  </p>
                </form>
              </div>

              <section className="p-4 md:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {pendingTxs.length > 0 && (
                      <input
                        type="checkbox"
                        checked={
                          pendingTxs.length > 0 && selectedPendingIds.length === pendingTxs.length
                        }
                        onChange={toggleSelectAllPending}
                        className="h-4 w-4 accent-emerald-500 rounded cursor-pointer"
                        aria-label="Seleccionar todos"
                      />
                    )}
                    <h3 className="font-semibold">
                      Borradores pendientes de aprobación ({pendingTxs.length})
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

                {pendingTxs.length === 0 ? (
                  <p className="text-sm text-slate-400">
                    Tu bandeja está al día. Los comprobantes, pagos de Mercado Pago y resúmenes importados aparecerán acá.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {pendingTxs.map((tx) => {
                      const isSelected = selectedPendingIds.includes(tx.id);
                      return (
                      <div
                        key={tx.id}
                        className={`p-4 rounded-xl bg-slate-950/70 border transition flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                          isSelected ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectPending(tx.id)}
                            className="mt-1 h-4 w-4 accent-emerald-500 rounded cursor-pointer shrink-0"
                            aria-label={`Seleccionar ${tx.description}`}
                          />
                          <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                              {formatTxSource(tx.source)}
                            </span>
                            <span className="text-xs text-slate-400">{tx.occurredAt.slice(0, 10)}</span>
                            <span
                              className={`text-xs font-semibold ${
                                tx.type === 'income'
                                  ? 'text-emerald-400'
                                  : tx.type === 'transfer'
                                    ? 'text-sky-400'
                                    : 'text-rose-400'
                              }`}
                            >
                              {formatTxType(tx.type)}
                            </span>
                          </div>
                          <p className="font-medium text-sm">{tx.description}</p>
                          <p className="text-lg font-bold text-slate-100">
                            {formatMoney(tx.amount, tx.currency)}
                          </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={tx.accountId}
                            onChange={(e) => updatePendingAccount(tx.id, e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                            title="Cuenta asignada"
                          >
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          {tx.type !== 'transfer' && (
                            <select
                              value={tx.categoryId || ''}
                              onChange={(e) => updatePendingCategory(tx.id, e.target.value)}
                              className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                            >
                              <option value="">Sin categoría</option>
                              {categories
                                .filter((c) => c.type === tx.type)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                            </select>
                          )}
                          <button
                            onClick={() => confirmPendingTx(tx, true)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                            title="Confirmar y recordar regla para este comercio"
                          >
                            <Check className="h-3.5 w-3.5" /> Confirmar + Regla
                          </button>
                          <button
                            onClick={() => confirmPendingTx(tx, false)}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
                          >
                            Confirmar
                          </button>
                          <button
                            onClick={() => handleDeleteTx(tx.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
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
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">
                    Movimientos ({filteredTxs.length} de {transactions.length})
                  </h3>
                  {(searchText || filterFrom || filterTo || filterType !== 'all' || filterAccountId) && (
                    <button
                      onClick={() => {
                        setSearchText('');
                        setFilterFrom('');
                        setFilterTo('');
                        setFilterType('all');
                        setFilterAccountId('');
                      }}
                      className="text-xs text-emerald-400 hover:underline px-1"
                    >
                      Limpiar filtros
                    </button>
                  )}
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
                    <option value="expense">Gastos</option>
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
                        <p className="text-xs text-slate-500">{formatTxType(tx.type)}</p>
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
                      <th className="py-2 pr-4">Estado</th>
                      <th className="py-2 text-right">Monto</th>
                      <th className="py-2 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {filteredTxs.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-3 pr-4 text-slate-400 whitespace-nowrap">
                          {tx.occurredAt.slice(0, 10)}
                        </td>
                        <td className="py-3 pr-4 font-medium">{tx.description}</td>
                        <td className="py-3 pr-4 text-slate-300">{formatTxType(tx.type)}</td>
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
                        <td className="py-3 text-right">
                          <button
                            onClick={() => handleDeleteTx(tx.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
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

          {/* CUENTAS Y REGLAS */}
          {activeTab === 'accounts' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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

              <div className="space-y-4">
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
                            className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2"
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

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">Categorías ({categories.length})</h3>
                    {categories.length === 0 && (
                      <button
                        onClick={seedStarterCategories}
                        disabled={busy}
                        className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-medium"
                      >
                        Cargar categorías base
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleCreateCategory} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="Nueva categoría (ej: Gimnasio)"
                      className="sm:col-span-2 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    />
                    <select
                      value={newCatType}
                      onChange={(e) => setNewCatType(e.target.value as 'expense' | 'income')}
                      className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <option value="expense">Gasto</option>
                      <option value="income">Ingreso</option>
                    </select>
                    <button
                      type="submit"
                      disabled={busy || !newCatName.trim()}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
                    >
                      Agregar
                    </button>
                  </form>

                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {categories.map((c) => {
                      const isEditing = editingCatId === c.id;
                      return (
                        <div
                          key={c.id}
                          className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex flex-col gap-2"
                        >
                          {isEditing ? (
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                              <input
                                value={editCatName}
                                onChange={(e) => setEditCatName(e.target.value)}
                                className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                              />
                              <select
                                value={editCatType}
                                onChange={(e) => setEditCatType(e.target.value as 'expense' | 'income')}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs"
                              >
                                <option value="expense">Gasto</option>
                                <option value="income">Ingreso</option>
                              </select>
                              <div className="flex items-center gap-1">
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
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                    c.type === 'income'
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {c.type === 'income' ? 'Ingreso' : 'Gasto'}
                                </span>
                                <span className="text-xs font-medium text-slate-200 truncate">{c.name}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCatId(c.id);
                                    setEditCatName(c.name);
                                    setEditCatType(c.type);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300"
                                >
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCategory(c)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                                  title="Eliminar categoría"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800">
                  <h3 className="font-semibold mb-3">Reglas aprendidas ({rules.length})</h3>
                  {rules.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Al confirmar un borrador con "Confirmar + Regla", Bilanx recordará la categoría para futuros movimientos.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {rules.map((r) => (
                        <div
                          key={r.id}
                          className="text-xs p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between"
                        >
                          <span>
                            Si contiene <strong>"{r.pattern}"</strong> →{' '}
                            {categories.find((c) => c.id === r.categoryId)?.name || 'Categoría'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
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

            <div className="grid grid-cols-3 gap-2">
              {(['expense', 'income', 'transfer'] as TransactionType[]).map((t) => (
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
                  {t === 'expense' ? 'Gasto' : t === 'income' ? 'Ingreso' : 'Transferencia'}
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
                  .filter((c) => c.type === txType)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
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
    </div>
  );
}
