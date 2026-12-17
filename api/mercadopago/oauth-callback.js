import { adminDb } from '../_firebaseAdmin.js';

export default async function handler(req, res) {
  const baseUrl = String(process.env.APP_BASE_URL || 'https://bilanx-finanzas.vercel.app').replace(/\/$/, '');
  const redirectWithError = (msg) =>
    res.redirect(302, `${baseUrl}/?mp_error=${encodeURIComponent(msg)}`);

  try {
    const code = String(req.query?.code || '').trim();
    const state = String(req.query?.state || '').trim();

    if (!code || !state) {
      return redirectWithError('Autorización cancelada o incompleta.');
    }

    const stateRef = adminDb.collection('oauthStates').doc(state);
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) {
      return redirectWithError('Sesión OAuth inválida o ya utilizada.');
    }

    const stateData = stateSnap.data();
    await stateRef.delete();

    if (!stateData?.uid || Date.now() > Number(stateData.expiresAt || 0)) {
      return redirectWithError('La solicitud de autorización expiró. Intentá nuevamente.');
    }

    const clientId = String(process.env.MP_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.MP_CLIENT_SECRET || '').trim();
    const redirectUri = `${baseUrl}/api/mercadopago/oauth-callback`;

    const tokenRes = await fetch('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri
      })
    });

    if (!tokenRes.ok) {
      const txt = await tokenRes.text();
      return redirectWithError(`Mercado Pago rechazó el código (${tokenRes.status}): ${txt.slice(0, 120)}`);
    }

    const tokenData = await tokenRes.json();
    const expiresInSec = Number(tokenData.expires_in || 21600);

    await adminDb.collection('userSecrets').doc(stateData.uid).set(
      {
        mercadoPagoToken: String(tokenData.access_token || ''),
        mercadoPagoRefreshToken: String(tokenData.refresh_token || ''),
        mercadoPagoExpiresAt: Date.now() + expiresInSec * 1000,
        mercadoPagoUserId: tokenData.user_id ? String(tokenData.user_id) : '',
        mercadoPagoAuthType: 'oauth',
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );

    return res.redirect(302, `${baseUrl}/?mp_connected=1`);
  } catch (err) {
    return redirectWithError(err instanceof Error ? err.message : 'Error conectando Mercado Pago.');
  }
}
