import {
  adminDb,
  buildIdempotencyId,
  matchCategoryByRules,
  normalizeStr,
  verifyRequestAuth
} from './_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const uid = user.uid;
    const { imageBase64, mimeType, defaultAccountId } = req.body || {};

    if (!imageBase64 || !mimeType) {
      return res.status(400).json({ error: 'Debés enviar imageBase64 y mimeType.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({
        error:
          'GEMINI_API_KEY no está configurada en Vercel. Agregala en Settings → Environment Variables para habilitar la extracción con IA.'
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
    const alias = normalizeStr(extracted.counterpartyAlias);
    const inst = normalizeStr(extracted.institution);

    const matchedDest = accounts.find(
      (a) =>
        (cbu && String(a.cbuCvu || '').replace(/\D/g, '') === cbu) ||
        (alias && normalizeStr(a.alias) === alias)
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

    const originAccount =
      matchedOriginByInst ||
      accounts.find((a) => a.id === defaultAccountId && a.id !== matchedDest?.id) ||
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
      return res.status(200).json({ deduplicated: true, id: docId, transaction: existing.data() });
    }

    const canStoreReceipt = typeof imageBase64 === 'string' && imageBase64.length <= 900000;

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
    return res.status(201).json({ deduplicated: false, id: docId, transaction: txData });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno en ingesta.' });
  }
}
