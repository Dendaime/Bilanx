import crypto from 'node:crypto';
import { adminDb, verifyRequestAuth } from './_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const uid = user.uid;
    const docRef = adminDb.collection('shortcutKeys').doc(uid);

    if (req.method === 'GET') {
      const snap = await docRef.get();
      if (!snap.exists) {
        return res.json({ hasKey: false, key: '' });
      }
      const data = snap.data() || {};
      return res.json({
        hasKey: Boolean(data.key),
        key: data.key || '',
        updatedAt: data.updatedAt || null
      });
    }

    // POST: generate or regenerate key
    const newKey = `blx_${crypto.randomBytes(24).toString('hex')}`;
    const now = new Date().toISOString();
    await docRef.set(
      {
        ownerId: uid,
        key: newKey,
        updatedAt: now
      },
      { merge: true }
    );

    return res.json({ hasKey: true, key: newKey, updatedAt: now });
  } catch (err) {
    console.error('shortcut-key error:', err);
    return res.status(500).json({ error: err?.message || 'Error al gestionar la clave del atajo.' });
  }
}
