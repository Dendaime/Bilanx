import {
  adminDb,
  buildIdempotencyId,
  matchCategoryByRules,
  normalizeStr,
  verifyRequestAuth
} from './_firebaseAdmin.js';

async function resolveRequestUid(req, res) {
  const shortcutKey =
    String(req.headers['x-bilanx-key'] || req.body?.apiKey || '').trim();
  if (shortcutKey) {
    const snap = await adminDb
      .collection('shortcutKeys')
      .where('key', '==', shortcutKey)
      .limit(1)
      .get();
    if (snap.empty) {
      res.status(401).json({ error: 'Clave de atajo inválida o revocada.' });
      return null;
    }
    return snap.docs[0].data()?.ownerId || snap.docs[0].id;
  }

  const user = await verifyRequestAuth(req, res);
  return user ? user.uid : null;
}

function detectMimeType(cleanBase64, providedMime) {
  const normalized = String(providedMime || '').trim().toLowerCase();
  if (normalized && normalized.includes('/')) return normalized;
  if (cleanBase64.startsWith('JVBERi0')) return 'application/pdf';
  if (cleanBase64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (cleanBase64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const uid = await resolveRequestUid(req, res);
  if (!uid) return;

  try {
    const { imageBase64: rawBase64, mimeType: rawMimeType, defaultAccountId } = req.body || {};
    const imageBase64 = String(rawBase64 || '')
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');

    if (!imageBase64) {
      return res.status(400).json({ error: 'Debés enviar imageBase64 con el comprobante.' });
    }
    const mimeType = detectMimeType(imageBase64, rawMimeType);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({
        error:
          'GEMINI_API_KEY no está configurada en Vercel. Agregala en Settings → Environment Variables para habilitar la extracción con IA.'
      });
    }

    const nowDate = new Date();
    const currentYear = nowDate.getFullYear();
    const todayIso = nowDate.toISOString().slice(0, 10);

    const prompt = `Analizá este comprobante financiero argentino (puede ser imagen o PDF) y devolvé ÚNICAMENTE un JSON válido sin markdown con esta estructura exacta:
{
  "amount": number,
  "currency": "ARS" | "USD",
  "occurredAt": "ISO-8601 string",
  "yearExplicit": boolean,
  "institution": "entidad origen",
  "originName": "nombre completo de quien envia/paga o vacio",
  "originCbuCvu": "cuenta o cbu/cvu de origen solo digitos o vacio",
  "merchant": "comercio o destinatario (nombre completo)",
  "counterpartyCbuCvu": "cbu/cvu destino solo digitos o vacio",
  "counterpartyAlias": "alias destino o vacio",
  "operationNumber": "numero de operacion o vacio",
  "suggestedType": "expense" | "income" | "transfer",
  "description": "descripcion breve"
}
REGLA IMPORTANTE DE FECHA: La fecha actual es ${todayIso} (año ${currentYear}). Si el comprobante muestra día y mes SIN año explícito (por ejemplo "3/dic - 22:04" o "15 de diciembre"), debés usar el año ${currentYear} (o ${currentYear - 1} únicamente si esa fecha quedara en el futuro respecto a ${todayIso}) y devolver "yearExplicit": false. NUNCA uses 2023 o 2024 salvo que ese año aparezca escrito explícitamente en el comprobante (en cuyo caso devolvé "yearExplicit": true).`;

    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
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
    const originCbu = String(extracted.originCbuCvu || '').replace(/\D/g, '');
    const originName = normalizeStr(extracted.originName);
    const destName = normalizeStr(extracted.merchant);
    const alias = normalizeStr(extracted.counterpartyAlias);
    const inst = normalizeStr(extracted.institution);

    const matchedDest = accounts.find(
      (a) =>
        (cbu && String(a.cbuCvu || '').replace(/\D/g, '') === cbu) ||
        (alias && normalizeStr(a.alias) === alias)
    );

    const matchedOriginByCbu = originCbu
      ? accounts.find(
          (a) => a.id !== matchedDest?.id && String(a.cbuCvu || '').replace(/\D/g, '') === originCbu
        )
      : null;

    const originMatchesDestHolder = Boolean(
      originName &&
        destName &&
        (originName.includes(destName) ||
          destName.includes(originName) ||
          originName.split(/\s+/).filter((w) => w.length > 3).some((w) => destName.includes(w)))
    );

    // Si la cuenta destino es propia, verificar si quien envía es un tercero distinto
    const isIncomingFromThirdParty = Boolean(
      matchedDest && !matchedOriginByCbu && originName && destName && !originMatchesDestHolder
    );

    const matchedOriginByInst = inst
      ? accounts.find((a) => {
          if (a.id === matchedDest?.id) return false;
          const aName = normalizeStr(a.name);
          const aInst = normalizeStr(a.institution);
          return (
            (aInst && (inst.includes(aInst) || aInst.includes(inst))) ||
            (aName && (inst.includes(aName) || aName.includes(inst)))
          );
        })
      : null;

    const originAccount = isIncomingFromThirdParty
      ? matchedDest
      : matchedOriginByCbu ||
        matchedOriginByInst ||
        accounts.find((a) => a.id === defaultAccountId && a.id !== matchedDest?.id) ||
        accounts.find((a) => a.id !== matchedDest?.id) ||
        accounts[0];

    if (!originAccount) {
      return res.status(400).json({ error: 'Creá al menos una cuenta antes de ingestar comprobantes.' });
    }

    const isOwnTransfer = Boolean(
      !isIncomingFromThirdParty &&
        matchedDest &&
        matchedDest.id !== originAccount.id &&
        (matchedOriginByCbu || originMatchesDestHolder || !originName)
    );
    const txType = isIncomingFromThirdParty
      ? 'income'
      : isOwnTransfer
        ? 'transfer'
        : extracted.suggestedType === 'income'
          ? 'income'
          : 'expense';

    const categoryId =
      txType === 'transfer'
        ? ''
        : await matchCategoryByRules(
            uid,
            `${extracted.originName || ''} ${extracted.merchant || ''} ${extracted.description || ''}`,
            txType
          );

    const amount = Math.abs(Number(extracted.amount || 0));
    if (!amount || Number.isNaN(amount)) {
      return res.status(422).json({ error: 'No se pudo detectar un monto válido en el comprobante.' });
    }

    let occurredAt = extracted.occurredAt || new Date().toISOString();
    if (extracted.yearExplicit === false && typeof occurredAt === 'string' && /^\d{4}-/.test(occurredAt)) {
      const candidate = `${currentYear}${occurredAt.slice(4)}`;
      occurredAt = candidate.slice(0, 10) > todayIso ? `${currentYear - 1}${occurredAt.slice(4)}` : candidate;
    }
    const opKey =
      extracted.operationNumber ||
      `${occurredAt.slice(0, 10)}:${amount}:${normalizeStr(extracted.merchant)}`;
    const docId = buildIdempotencyId('rcpt', uid, opKey);
    const docRef = adminDb.collection('transactions').doc(docId);
    const existing = await docRef.get();

    if (existing.exists) {
      return res.status(200).json({
        deduplicated: true,
        id: docId,
        transaction: existing.data(),
        summary: 'Este comprobante ya estaba cargado en Bilanx.'
      });
    }

    const canStoreReceipt = typeof imageBase64 === 'string' && imageBase64.length <= 900000;

    const rawDesc = String(extracted.description || extracted.merchant || 'Comprobante importado').trim();
    const isTransferLike =
      isOwnTransfer ||
      extracted.suggestedType === 'transfer' ||
      rawDesc.toLowerCase().includes('transferencia');
    const enrichedDescription = isIncomingFromThirdParty
      ? `Transferencia recibida de ${extracted.originName || 'tercero'}`
      : isOwnTransfer
        ? `Transferencia propia: ${originAccount.name} → ${matchedDest.name}`
        : isTransferLike && txType === 'expense'
          ? rawDesc.toLowerCase().includes('tercero')
            ? rawDesc
            : `Transferencia a terceros: ${extracted.merchant || rawDesc}`
          : rawDesc;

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
      description: enrichedDescription.slice(0, 200),
      merchant: String(extracted.merchant || '').slice(0, 120),
      source: 'receipt_ai',
      externalId: String(extracted.operationNumber || docId).slice(0, 128),
      idempotencyHash: docId,
      operationNumber: String(extracted.operationNumber || '').slice(0, 64),
      counterpartyCbuCvu: cbu.slice(0, 32),
      counterpartyAlias: alias.slice(0, 64),
      hasReceipt: canStoreReceipt,
      createdAt: new Date().toISOString()
    };

    await docRef.set(txData);
    if (canStoreReceipt) {
      await adminDb.collection('receiptFiles').doc(docId).set({
        ownerId: uid,
        mimeType: String(mimeType).slice(0, 80),
        base64: imageBase64,
        createdAt: new Date().toISOString()
      });
    }
    const tipoLabel =
      txType === 'income' ? 'Ingreso' : txType === 'transfer' ? 'Transferencia' : 'Gasto';
    const currPrefix = txData.currency === 'USD' ? 'US$' : '$';
    const summary = `${tipoLabel} de ${currPrefix}${amount.toLocaleString('es-AR')} (${txData.description}) enviado a tu Bandeja.`;
    return res.status(201).json({ deduplicated: false, id: docId, transaction: txData, summary });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno en ingesta.' });
  }
}
