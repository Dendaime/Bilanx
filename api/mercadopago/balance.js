import { adminDb, verifyRequestAuth } from '../_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const uid = user.uid;
    const secretRef = adminDb.collection('userSecrets').doc(uid);
    const secretSnap = await secretRef.get();
    const saved = secretSnap.exists ? secretSnap.data() : {};

    let token = String(saved?.mercadoPagoToken || process.env.MERCADOPAGO_ACCESS_TOKEN || '').trim();

    if (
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
      return res.status(400).json({ error: 'Conectá tu cuenta de Mercado Pago en Parametrización → Sincronizar.' });
    }

    const meRes = await fetch('https://api.mercadopago.com/users/me', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!meRes.ok) {
      const errText = await meRes.text();
      return res.status(502).json({ error: `No se pudo identificar tu usuario de Mercado Pago: ${errText}` });
    }
    const me = await meRes.json();
    const mpUserId = me?.id;
    if (!mpUserId) {
      return res.status(502).json({ error: 'No se obtuvo el ID de usuario de Mercado Pago.' });
    }

    const balRes = await fetch(
      `https://api.mercadopago.com/users/${encodeURIComponent(mpUserId)}/mercadopago_account/balance`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!balRes.ok) {
      if (balRes.status === 403) {
        return res.status(403).json({
          code: 'mp_balance_forbidden',
          error:
            'Mercado Pago restringe la consulta automática de saldo en cuentas vinculadas por OAuth. Podés verificar la diferencia usando el Modo Conciliación en Movimientos.'
        });
      }
      const errText = await balRes.text();
      return res.status(502).json({ error: `No se pudo consultar el saldo en Mercado Pago: ${errText}` });
    }
    const bal = await balRes.json();
    return res.status(200).json({
      totalAmount: Number(bal.total_amount ?? 0),
      availableBalance: Number(bal.available_balance ?? 0),
      unavailableBalance: Number(bal.unavailable_balance ?? 0),
      currency: bal.currency_id === 'USD' ? 'USD' : 'ARS',
      fetchedAt: new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error consultando saldo de Mercado Pago.' });
  }
}
