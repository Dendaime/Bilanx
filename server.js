import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.use(express.json({ limit: '15mb' }));

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Falta token de autenticación.' });
    }
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }
}

function normalizeStr(val) {
  return String(val || '').trim().toLowerCase();
}

function buildIdempotencyId(prefix, uid, key) {
  const hash = crypto
    .createHash('sha256')
    .update(`${prefix}:${uid}:${key}`)
    .digest('hex')
    .slice(0, 28);
  return `${prefix}_${hash}`;
}

async function matchCategoryByRules(uid, text, txType) {
  const snap = await adminDb
    .collection('categoryRules')
    .where('ownerId', '==', uid)
    .get();
  const normalized = normalizeStr(text);
  const rules = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.isActive && r.transactionType === txType)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

  for (const rule of rules) {
    const pat = normalizeStr(rule.pattern);
    if (!pat) continue;
    if (rule.matchType === 'exact' && normalized === pat) return rule.categoryId;
    if (rule.matchType === 'contains' && normalized.includes(pat)) return rule.categoryId;
  }
  return '';
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'bilanx', database: firebaseConfig.firestoreDatabaseId });
});

app.post('/api/ingest-receipt', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { imageBase64, mimeType, defaultAccountId } = req.body || {};

    if (!imageBase64 || !mimeType) {
      return res.status(400).json({ error: 'Debés enviar imageBase64 y mimeType.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({
        error:
          'GEMINI_API_KEY no está configurada en el servidor. Configurala en Cloud Secret Manager para habilitar la extracción automática con IA.'
      });
    }

    const prompt = `Analizá este comprobante financiero argentino (puede ser imagen o PDF) y devolvé ÚNICAMENTE un JSON válido sin markdown con esta estructura exacta:
{
  "amount": number,
  "currency": "ARS" | "USD",
  "occurredAt": "ISO-8601 string",
  "institution": "entidad origen",
  "merchant": "comercio o destinatario",
  "counterpartyCbuCvu": "solo digitos o vacio",
  "counterpartyAlias": "alias o vacio",
  "operationNumber": "numero de operacion o vacio",
  "suggestedType": "expense" | "income" | "transfer",
  "description": "descripcion breve"
}`;

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: imageBase64 } }
            ]
          }
        ],
        generationConfig: { responseMimeType: 'application/json' }
      })
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(502).json({ error: `Error al analizar comprobante: ${errText}` });
    }

    const geminiJson = await geminiRes.json();
    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const extracted = JSON.parse(rawText);

    const accountsSnap = await adminDb
      .collection('accounts')
      .where('ownerId', '==', uid)
      .get();
    const accounts = accountsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    const cbu = String(extracted.counterpartyCbuCvu || '').replace(/\D/g, '');
    const alias = normalizeStr(extracted.counterpartyAlias);

    const matchedDest = accounts.find(
      (a) =>
        (cbu && String(a.cbuCvu || '').replace(/\D/g, '') === cbu) ||
        (alias && normalizeStr(a.alias) === alias)
    );

    const originAccount =
      accounts.find((a) => a.id === defaultAccountId) ||
      accounts.find((a) => a.id !== matchedDest?.id) ||
      accounts[0];

    if (!originAccount) {
      return res.status(400).json({ error: 'Creá al menos una cuenta antes de ingestar comprobantes.' });
    }

    const isOwnTransfer = Boolean(matchedDest && matchedDest.id !== originAccount.id);
    const txType = isOwnTransfer
      ? 'transfer'
      : extracted.suggestedType === 'income'
        ? 'income'
        : 'expense';

    const categoryId =
      txType === 'transfer'
        ? ''
        : await matchCategoryByRules(
            uid,
            `${extracted.merchant || ''} ${extracted.description || ''}`,
            txType
          );

    const amount = Math.abs(Number(extracted.amount || 0));
    if (!amount || Number.isNaN(amount)) {
      return res.status(422).json({ error: 'No se pudo detectar un monto válido en el comprobante.' });
    }

    const occurredAt = extracted.occurredAt || new Date().toISOString();
    const opKey =
      extracted.operationNumber ||
      `${occurredAt.slice(0, 10)}:${amount}:${normalizeStr(extracted.merchant)}`;
    const docId = buildIdempotencyId('rcpt', uid, opKey);
    const docRef = adminDb.collection('transactions').doc(docId);
    const existing = await docRef.get();

    if (existing.exists) {
      return res.json({ deduplicated: true, id: docId, transaction: existing.data() });
    }

    const txData = {
      ownerId: uid,
      type: txType,
      status: 'pending',
      accountId: originAccount.id,
      ...(isOwnTransfer ? { destinationAccountId: matchedDest.id } : {}),
      ...(categoryId ? { categoryId } : {}),
      amount,
      currency: extracted.currency === 'USD' ? 'USD' : 'ARS',
      occurredAt,
      description: String(extracted.description || extracted.merchant || 'Comprobante importado').slice(0, 200),
      merchant: String(extracted.merchant || '').slice(0, 120),
      source: 'receipt_ai',
      externalId: String(extracted.operationNumber || docId).slice(0, 128),
      idempotencyHash: docId,
      operationNumber: String(extracted.operationNumber || '').slice(0, 64),
      counterpartyCbuCvu: cbu.slice(0, 32),
      counterpartyAlias: alias.slice(0, 64),
      createdAt: new Date().toISOString()
    };

    await docRef.set(txData);
    return res.status(201).json({ deduplicated: false, id: docId, transaction: txData });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno en ingesta.' });
  }
});

app.get('/api/mercadopago/status', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const snap = await adminDb.collection('userSecrets').doc(uid).get();
    const data = snap.exists ? snap.data() : null;
    return res.json({
      connected: Boolean(data?.mercadoPagoToken),
      defaultAccountId: data?.mercadoPagoAccountId || ''
    });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo verificar el estado de Mercado Pago.' });
  }
});

app.delete('/api/mercadopago/token', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    await adminDb.collection('userSecrets').doc(uid).set(
      { mercadoPagoToken: '', mercadoPagoAccountId: '', updatedAt: new Date().toISOString() },
      { merge: true }
    );
    return res.json({ connected: false });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo desconectar Mercado Pago.' });
  }
});

app.post('/api/mercadopago/sync', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { accessToken, accountId, beginDate, endDate, maxResults = 200 } = req.body || {};

    const secretRef = adminDb.collection('userSecrets').doc(uid);
    const secretSnap = await secretRef.get();
    const saved = secretSnap.exists ? secretSnap.data() : {};

    const providedToken = String(accessToken || '').trim();
    const token = providedToken || String(saved?.mercadoPagoToken || process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    const resolvedAccountId = String(accountId || saved?.mercadoPagoAccountId || '').trim();

    if (!token) {
      return res.status(400).json({ error: 'Ingresá tu Access Token de Mercado Pago (se guardará de forma segura).' });
    }
    if (!resolvedAccountId) {
      return res.status(400).json({ error: 'Seleccioná la cuenta de Mercado Pago destino.' });
    }

    if (providedToken || (resolvedAccountId && resolvedAccountId !== saved?.mercadoPagoAccountId)) {
      await secretRef.set(
        {
          ...(providedToken ? { mercadoPagoToken: providedToken } : {}),
          mercadoPagoAccountId: resolvedAccountId,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    }

    // Obtener ID del usuario dueño del token para distinguir ingresos vs gastos
    let mpUserId = null;
    try {
      const meRes = await fetch('https://api.mercadopago.com/users/me', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (meRes.ok) {
        const me = await meRes.json();
        mpUserId = me?.id ? String(me.id) : null;
      }
    } catch {
      // Continuar sin mpUserId si falla
    }

    const pageSize = 50;
    const cap = Math.min(Math.max(Number(maxResults) || 200, 1), 500);
    let offset = 0;
    let totalChecked = 0;
    let created = 0;
    let skipped = 0;

    while (offset < cap) {
      const params = new URLSearchParams({
        sort: 'date_created',
        criteria: 'desc',
        limit: String(pageSize),
        offset: String(offset)
      });

      if (beginDate || endDate) {
        params.set('range', 'date_created');
        const startIso = beginDate
          ? new Date(`${beginDate}T00:00:00.000Z`).toISOString()
          : '2020-01-01T00:00:00.000Z';
        const endIso = endDate
          ? new Date(`${endDate}T23:59:59.999Z`).toISOString()
          : new Date().toISOString();
        params.set('begin_date', startIso);
        params.set('end_date', endIso);
      }

      const mpUrl = `https://api.mercadopago.com/v1/payments/search?${params.toString()}`;
      const mpRes = await fetch(mpUrl, {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!mpRes.ok) {
        const txt = await mpRes.text();
        return res.status(502).json({ error: `Mercado Pago respondió ${mpRes.status}: ${txt.slice(0, 200)}` });
      }

      const data = await mpRes.json();
      const results = Array.isArray(data.results) ? data.results : [];
      if (results.length === 0) break;

      totalChecked += results.length;

      for (const p of results) {
        if (p.status !== 'approved') continue;
        const docId = buildIdempotencyId('mp', uid, String(p.id));
        const ref = adminDb.collection('transactions').doc(docId);
        const snap = await ref.get();
        if (snap.exists) {
          skipped += 1;
          continue;
        }

        const collectorId = p.collector_id ? String(p.collector_id) : '';
        const isIncome = Boolean(mpUserId && collectorId && collectorId === mpUserId);
        const txType = isIncome ? 'income' : 'expense';

        const descParts = [
          p.description,
          p.statement_descriptor,
          p.payment_method_id ? `(${p.payment_method_id})` : ''
        ].filter(Boolean);
        const desc = String(descParts.join(' · ') || p.operation_type || 'Movimiento Mercado Pago').slice(0, 200);
        const categoryId = await matchCategoryByRules(uid, desc, txType);

        await ref.set({
          ownerId: uid,
          type: txType,
          status: 'pending',
          accountId: resolvedAccountId,
          ...(categoryId ? { categoryId } : {}),
          amount: Math.abs(Number(p.transaction_amount || 0)),
          currency: p.currency_id === 'USD' ? 'USD' : 'ARS',
          occurredAt: p.date_approved || p.date_created || new Date().toISOString(),
          description: desc,
          merchant: String(p.statement_descriptor || p.description || '').slice(0, 120),
          source: 'mercadopago',
          externalId: String(p.id),
          idempotencyHash: docId,
          operationNumber: String(p.id),
          createdAt: new Date().toISOString()
        });
        created += 1;
      }

      if (results.length < pageSize) break;
      offset += pageSize;
    }

    return res.json({ created, skipped, totalChecked });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error sincronizando Mercado Pago.' });
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const PORT = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, host, () => {
  console.log(`Bilanx server listening on http://localhost:${PORT}`);
});
