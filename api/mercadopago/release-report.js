import {
  adminDb,
  buildIdempotencyId,
  matchCategoryByRules,
  verifyRequestAuth
} from '../_firebaseAdmin.js';

function parseCsvLine(line, sep) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseNumber(val) {
  if (!val) return 0;
  const cleaned = String(val).replace(/\$/g, '').replace(/\s/g, '');
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return Number(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.')) || 0;
  }
  return Number(cleaned) || 0;
}

async function getValidMpToken(uid, providedToken, providedAccountId) {
  const secretRef = adminDb.collection('userSecrets').doc(uid);
  const secretSnap = await secretRef.get();
  const saved = secretSnap.exists ? secretSnap.data() : {};

  let token = String(providedToken || saved?.mercadoPagoToken || process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
  const accountId = String(providedAccountId || saved?.mercadoPagoAccountId || '').trim();

  if (
    !providedToken &&
    saved?.mercadoPagoRefreshToken &&
    saved?.mercadoPagoExpiresAt &&
    Date.now() > Number(saved.mercadoPagoExpiresAt) - 5 * 60 * 1000 &&
    process.env.MP_CLIENT_ID &&
    process.env.MP_CLIENT_SECRET
  ) {
    const refreshRes = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: process.env.MP_CLIENT_ID,
        client_secret: process.env.MP_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: saved.mercadoPagoRefreshToken
      })
    });
    if (refreshRes.ok) {
      const refreshed = await refreshRes.json();
      token = String(refreshed.access_token || token);
      await secretRef.set(
        {
          mercadoPagoToken: token,
          mercadoPagoRefreshToken: String(refreshed.refresh_token || saved.mercadoPagoRefreshToken),
          mercadoPagoExpiresAt: Date.now() + Number(refreshed.expires_in || 21600) * 1000,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    }
  }

  return { token, accountId };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const uid = user.uid;
    const { action = 'generate', accessToken, accountId, beginDate, endDate } = req.body || {};
    const { token, accountId: resolvedAccountId } = await getValidMpToken(uid, accessToken, accountId);

    if (!token) {
      return res.status(400).json({ error: 'Conectá tu cuenta de Mercado Pago primero.' });
    }
    if (!resolvedAccountId) {
      return res.status(400).json({ error: 'Seleccioná la cuenta de Mercado Pago destino.' });
    }

    if (action === 'generate') {
      // 1. Verificar o crear configuración base del reporte si la cuenta nunca la tuvo
      const cfgCheck = await fetch('https://api.mercadopago.com/v1/account/release_report/config', {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
      });
      if (cfgCheck.status === 404) {
        await fetch('https://api.mercadopago.com/v1/account/release_report/config', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            file_name_prefix: 'bilanx-release-report',
            display_timezone: 'GMT-03',
            include_withdrawal_at_end: true,
            columns: [
              { key: 'DATE' },
              { key: 'SOURCE_ID' },
              { key: 'RECORD_TYPE' },
              { key: 'DESCRIPTION' },
              { key: 'NET_CREDIT_AMOUNT' },
              { key: 'NET_DEBIT_AMOUNT' },
              { key: 'GROSS_AMOUNT' }
            ]
          })
        });
      }

      // 2. Guardar archivos previos para detectar el nuevo sin depender de zona horaria
      let previousFiles = [];
      try {
        const preListRes = await fetch('https://api.mercadopago.com/v1/account/release_report/list', {
          headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
        });
        if (preListRes.ok) {
          const preList = await preListRes.json();
          if (Array.isArray(preList)) {
            previousFiles = preList.map((r) => r.file_name).filter(Boolean);
          }
        }
      } catch {
        // continuar
      }

      const nowIso = new Date().toISOString().slice(0, 19) + 'Z';
      const startIso = beginDate
        ? `${beginDate}T00:00:00Z`
        : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T00:00:00Z';
      const requestedEnd = endDate ? `${endDate}T23:59:59Z` : nowIso;
      const endIso = requestedEnd > nowIso ? nowIso : requestedEnd;

      const genRes = await fetch('https://api.mercadopago.com/v1/account/release_report', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ begin_date: startIso, end_date: endIso })
      });

      const rawText = await genRes.text();
      let body = {};
      try {
        body = JSON.parse(rawText);
      } catch {
        // texto plano
      }

      if (genRes.status === 203 || (!genRes.ok && genRes.status !== 202)) {
        return res.status(400).json({
          error: `Mercado Pago rechazó el reporte (${genRes.status}): ${body.message || rawText.slice(0, 200)}`
        });
      }

      return res.status(200).json({
        status: 'generating',
        previousFiles,
        fileName: body.file_name || null
      });
    }

    const listRes = await fetch('https://api.mercadopago.com/v1/account/release_report/list', {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`
      }
    });

    if (!listRes.ok) {
      const txt = await listRes.text();
      return res.status(502).json({ error: `No se pudo consultar reportes (${listRes.status}): ${txt.slice(0, 200)}` });
    }

    const reports = await listRes.json();
    const list = Array.isArray(reports) ? reports : [];

    if (action === 'check') {
      const previousFiles = new Set(Array.isArray(req.body?.previousFiles) ? req.body.previousFiles : []);
      const expectedFileName = String(req.body?.fileName || '').trim();
      const match = list.find((r) => {
        if (!r.file_name) return false;
        if (expectedFileName && r.file_name === expectedFileName) return true;
        return !previousFiles.has(r.file_name);
      });
      return res.status(200).json({
        ready: Boolean(match?.file_name),
        fileName: match?.file_name || null
      });
    }

    // action === 'import'
    const targetFileName = String(req.body?.fileName || '').trim() || list.find((r) => r.file_name)?.file_name;
    if (!targetFileName) {
      return res.status(404).json({
        error: 'Todavía no hay ningún reporte disponible en Mercado Pago.'
      });
    }

    const dlRes = await fetch(
      `https://api.mercadopago.com/v1/account/release_report/${encodeURIComponent(targetFileName)}`,
      {
        headers: { Authorization: `Bearer ${token}` }
      }
    );

    if (!dlRes.ok) {
      const txt = await dlRes.text();
      return res.status(502).json({ error: `No se pudo descargar el reporte (${dlRes.status}): ${txt.slice(0, 200)}` });
    }

    const csvText = await dlRes.text();
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      return res.status(200).json({ created: 0, skipped: 0, fileName: targetFileName });
    }

    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = parseCsvLine(lines[0], sep).map((h) => h.toUpperCase());
    const idx = (names) => headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));

    const iDate = idx(['DATE', 'RELEASE_DATE', 'FECHA']);
    const iSourceId = idx(['SOURCE_ID', 'OPERATION_ID', 'ID']);
    const iDesc = idx(['DESCRIPTION', 'DETAIL', 'DESCRIPCION']);
    const iRecordType = idx(['RECORD_TYPE', 'TIPO']);
    const iCredit = idx(['NET_CREDIT_AMOUNT', 'CREDIT']);
    const iDebit = idx(['NET_DEBIT_AMOUNT', 'DEBIT']);
    const iGross = idx(['GROSS_AMOUNT', 'AMOUNT']);

    const descMap = {
      payout: 'Transferencia enviada (CBU/Banco)',
      reserve_for_payout: 'Transferencia enviada (CBU/Banco)',
      bank_transfer: 'Transferencia bancaria',
      money_transfer: 'Transferencia Mercado Pago',
      payment: 'Pago / Compra',
      reserve_for_payment: 'Pago / Compra',
      refund: 'Devolución',
      chargeback: 'Contracargo',
      asset_management: 'Mercado Fondo (Rendimiento / Movimiento)',
      asset_management_return: 'Rendimiento diario (Mercado Fondo)',
      asset_management_investment: 'Inversión en Mercado Fondo',
      asset_management_redemption: 'Rescate de Mercado Fondo',
      yield: 'Rendimiento diario (Mercado Fondo)',
      cash_in: 'Ingreso de dinero',
      account_fund: 'Ingreso de dinero',
      credit_payment: 'Cuota Mercado Crédito',
      consumer_credits: 'Cuota Mercado Crédito',
      tax: 'Impuesto / Retención',
      tax_withholding: 'Retención impositiva',
      fee: 'Comisión Mercado Pago',
      shipping: 'Envío'
    };

    const IGNORED_KEYWORDS = [
      'balance',
      'total',
      'subtotal',
      'initial',
      'final',
      'unavailable',
      'saldo'
    ];

    let created = 0;
    let skipped = 0;

    for (let r = 1; r < lines.length; r++) {
      const cols = parseCsvLine(lines[r], sep);
      const recordType = iRecordType >= 0 ? String(cols[iRecordType] || '').trim().toLowerCase() : '';
      const rawDesc = iDesc >= 0 ? String(cols[iDesc] || '').trim() : '';
      const rawDescLower = rawDesc.toLowerCase();
      const rawSourceId = iSourceId >= 0 ? String(cols[iSourceId] || '').trim() : '';

      // Las filas de saldo inicial/final/subtotal no tienen SOURCE_ID o tienen palabras clave de saldo
      if (iSourceId >= 0 && !rawSourceId) {
        continue;
      }
      if (
        IGNORED_KEYWORDS.some((kw) => recordType.includes(kw) || rawDescLower.includes(kw))
      ) {
        continue;
      }
      // Evitar registros de bloqueo/desbloqueo interno que no afectan el saldo real
      if (recordType === 'block' || recordType === 'unblock') {
        continue;
      }

      const credit = iCredit >= 0 ? Math.abs(parseNumber(cols[iCredit])) : 0;
      const debit = iDebit >= 0 ? Math.abs(parseNumber(cols[iDebit])) : 0;
      const gross = iGross >= 0 ? parseNumber(cols[iGross]) : 0;

      let amount = 0;
      let txType = 'expense';
      if (credit > 0) {
        amount = credit;
        txType = 'income';
      } else if (debit > 0) {
        amount = debit;
        txType = 'expense';
      } else if (gross !== 0) {
        amount = Math.abs(gross);
        txType = gross > 0 ? 'income' : 'expense';
      } else {
        continue;
      }

      const rawDate = iDate >= 0 ? cols[iDate] : '';
      const parsedDate = rawDate ? new Date(rawDate) : new Date();
      const occurredAt = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();

      const sourceId = rawSourceId || `rel_${occurredAt}_${amount}_${r}`;
      const docId = buildIdempotencyId('mp', uid, sourceId);
      const ref = adminDb.collection('transactions').doc(docId);
      const snap = await ref.get();
      const existingData = snap.exists ? snap.data() : null;

      let friendlyDesc = descMap[rawDescLower];
      if (!friendlyDesc) {
        if (rawDescLower.startsWith('asset_management')) {
          friendlyDesc =
            txType === 'income'
              ? 'Rendimiento / Rescate Mercado Fondo'
              : 'Inversión Mercado Fondo';
        } else if (rawDescLower.startsWith('reserve_for_')) {
          friendlyDesc = 'Transferencia enviada (CBU/Banco)';
        } else {
          friendlyDesc = rawDesc || 'Movimiento Mercado Pago';
        }
      }

      if (existingData) {
        const uglyExisting =
          existingData.status === 'pending' &&
          /^(asset_management|reserve_for_|reserva para transferencia|movimiento mercado pago)/i.test(
            String(existingData.description || '')
          );
        if (uglyExisting) {
          await ref.set(
            {
              description: friendlyDesc.slice(0, 200),
              merchant: friendlyDesc.slice(0, 120)
            },
            { merge: true }
          );
        }
        skipped += 1;
        continue;
      }

      const categoryId = await matchCategoryByRules(uid, friendlyDesc, txType);

      await ref.set({
        ownerId: uid,
        type: txType,
        status: 'pending',
        accountId: resolvedAccountId,
        ...(categoryId ? { categoryId } : {}),
        amount,
        currency: 'ARS',
        occurredAt,
        description: friendlyDesc.slice(0, 200),
        merchant: friendlyDesc.slice(0, 120),
        source: 'mercadopago',
        externalId: sourceId.slice(0, 128),
        idempotencyHash: docId,
        operationNumber: sourceId.slice(0, 64),
        createdAt: new Date().toISOString()
      });
      created += 1;
    }

    return res.status(200).json({ created, skipped, fileName: targetFileName });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error procesando reporte completo.' });
  }
}
