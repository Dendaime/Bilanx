import {
  adminDb,
  buildIdempotencyId,
  matchCategoryByRules,
  verifyRequestAuth
} from '../_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const uid = user.uid;
    const { accessToken, accountId, beginDate, endDate, maxResults = 200 } = req.body || {};

    const secretRef = adminDb.collection('userSecrets').doc(uid);
    const secretSnap = await secretRef.get();
    const saved = secretSnap.exists ? secretSnap.data() : {};

    const providedToken = String(accessToken || '').trim();
    let token = providedToken || String(saved?.mercadoPagoToken || process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();
    const resolvedAccountId = String(accountId || saved?.mercadoPagoAccountId || '').trim();

    // Auto-renovar token OAuth si está vencido o por vencer en menos de 5 minutos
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

    if (!token) {
      return res.status(400).json({ error: 'Conectá tu cuenta de Mercado Pago primero.' });
    }
    if (!resolvedAccountId) {
      return res.status(400).json({ error: 'Seleccioná la cuenta de Mercado Pago destino.' });
    }

    if (providedToken || (resolvedAccountId && resolvedAccountId !== saved?.mercadoPagoAccountId)) {
      await secretRef.set(
        {
          ...(providedToken ? { mercadoPagoToken: providedToken, mercadoPagoAuthType: 'manual' } : {}),
          mercadoPagoAccountId: resolvedAccountId,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    }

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
        const existingData = snap.exists ? snap.data() : null;
        if (existingData && existingData.status === 'confirmed') {
          skipped += 1;
          continue;
        }

        const collectorId = p.collector_id ? String(p.collector_id) : '';
        const isIncome = Boolean(mpUserId && collectorId && collectorId === mpUserId);
        const txType = isIncome ? 'income' : 'expense';

        const methodLabels = {
          account_money: 'Dinero disponible',
          debit_card: 'Tarjeta de débito',
          credit_card: 'Tarjeta de crédito',
          bank_transfer: 'Transferencia',
          ticket: 'Efectivo'
        };
        const methodLabel = methodLabels[p.payment_type_id] || methodLabels[p.payment_method_id] || '';

        const itemTitle = p.additional_info?.items?.[0]?.title;
        const poi = p.point_of_interaction || {};
        const bankInfo = poi.transaction_data?.bank_info || {};
        const counterpartyName = isIncome
          ? bankInfo.payer?.account_holder_name || [p.payer?.first_name, p.payer?.last_name].filter(Boolean).join(' ')
          : bankInfo.collector?.account_holder_name || poi.business_info?.branch || poi.business_info?.unit;

        const rawDesc = p.description && p.description !== 'Varios' && p.description !== 'recurring_payment'
          ? p.description
          : '';
        const primaryLabel =
          counterpartyName ||
          itemTitle ||
          rawDesc ||
          p.statement_descriptor ||
          (p.operation_type === 'recurring_payment' ? 'Suscripción / Débito automático' : 'Movimiento Mercado Pago');

        const descParts = [
          primaryLabel,
          rawDesc && rawDesc !== primaryLabel ? rawDesc : '',
          methodLabel ? `(${methodLabel})` : ''
        ].filter(Boolean);
        const desc = String(descParts.join(' · ')).slice(0, 200);
        const categoryId = existingData?.categoryId || (await matchCategoryByRules(uid, desc, txType));

        if (existingData) {
          await ref.set(
            {
              type: txType,
              description: desc,
              merchant: String(counterpartyName || p.statement_descriptor || primaryLabel || '').slice(0, 120),
              ...(categoryId ? { categoryId } : {})
            },
            { merge: true }
          );
          skipped += 1;
          continue;
        }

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
          merchant: String(counterpartyName || p.statement_descriptor || primaryLabel || '').slice(0, 120),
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

    return res.status(200).json({ created, skipped, totalChecked });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error sincronizando Mercado Pago.' });
  }
}
