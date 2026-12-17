import crypto from 'node:crypto';
import { adminDb, verifyRequestAuth } from '../_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  const clientId = String(process.env.MP_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.MP_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return res.status(400).json({
      error:
        'OAuth de Mercado Pago aún no está configurado en el servidor (faltan MP_CLIENT_ID y MP_CLIENT_SECRET en Vercel).'
    });
  }

  try {
    const baseUrl = String(process.env.APP_BASE_URL || 'https://bilanx-finanzas.vercel.app').replace(/\/$/, '');
    const redirectUri = `${baseUrl}/api/mercadopago/oauth-callback`;
    const state = crypto.randomBytes(24).toString('hex');

    await adminDb.collection('oauthStates').doc(state).set({
      uid: user.uid,
      createdAt: Date.now(),
      expiresAt: Date.now() + 10 * 60 * 1000
    });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      platform_id: 'mp',
      state,
      redirect_uri: redirectUri
    });

    const authUrl = `https://auth.mercadopago.com.ar/authorization?${params.toString()}`;
    return res.status(200).json({ authUrl });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo iniciar la conexión OAuth con Mercado Pago.' });
  }
}
