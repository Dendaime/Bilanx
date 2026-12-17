import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const firebaseConfigPath = path.join(process.cwd(), 'firebase-applet-config.json');
export const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

function getAdminApp() {
  if (getApps().length > 0) return getApps()[0];

  const rawSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (rawSa) {
    const parsed = JSON.parse(rawSa);
    return initializeApp({
      credential: cert(parsed),
      projectId: parsed.project_id || firebaseConfig.projectId
    });
  }

  return initializeApp({ projectId: firebaseConfig.projectId });
}

const adminApp = getAdminApp();
export const adminAuth = getAuth(adminApp);
export const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

export async function verifyRequestAuth(req, res) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Falta token de autenticación.' });
      return null;
    }
    return await adminAuth.verifyIdToken(token);
  } catch {
    res.status(401).json({ error: 'Token inválido o expirado.' });
    return null;
  }
}

export function normalizeStr(val) {
  return String(val || '').trim().toLowerCase();
}

export function buildIdempotencyId(prefix, uid, key) {
  const hash = crypto
    .createHash('sha256')
    .update(`${prefix}:${uid}:${key}`)
    .digest('hex')
    .slice(0, 28);
  return `${prefix}_${hash}`;
}

export async function matchCategoryByRules(uid, text, txType) {
  const snap = await adminDb
    .collection('categoryRules')
    .where('ownerId', '==', uid)
    .get();
  const normalized = normalizeStr(text);
  const rules = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => r.isActive && r.transactionType === txType)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

  for (const rule of rules) {
    const pat = normalizeStr(rule.pattern);
    if (!pat) continue;
    if (rule.matchType === 'exact' && normalized === pat) return rule.categoryId;
    if (rule.matchType === 'contains' && normalized.includes(pat)) return rule.categoryId;
  }
  return '';
}
