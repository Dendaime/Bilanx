import { adminDb, verifyRequestAuth } from '../_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const snap = await adminDb.collection('userSecrets').doc(user.uid).get();
    const data = snap.exists ? snap.data() : null;
    return res.status(200).json({
      connected: Boolean(data?.mercadoPagoToken),
      defaultAccountId: data?.mercadoPagoAccountId || '',
      authType: data?.mercadoPagoAuthType || 'manual',
      oauthEnabled: Boolean(process.env.MP_CLIENT_ID && process.env.MP_CLIENT_SECRET)
    });
  } catch {
    return res.status(500).json({ error: 'No se pudo verificar el estado de Mercado Pago.' });
  }
}
