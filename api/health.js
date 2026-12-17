import { firebaseConfig } from './_firebaseAdmin.js';

export default function handler(_req, res) {
  res.status(200).json({
    ok: true,
    service: 'bilanx',
    runtime: 'vercel',
    database: firebaseConfig.firestoreDatabaseId
  });
}
