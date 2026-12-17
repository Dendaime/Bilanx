import { adminDb, verifyRequestAuth } from '../_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    await adminDb.collection('userSecrets').doc(user.uid).set(
      { mercadoPagoToken: '', mercadoPagoAccountId: '', updatedAt: new Date().toISOString() },
      { merge: true }
    );
    return res.status(200).json({ connected: false });
  } catch {
    return res.status(500).json({ error: 'No se pudo desconectar Mercado Pago.' });
  }
}
