import { verifyRequestAuth } from './_firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const user = await verifyRequestAuth(req, res);
  if (!user) return;

  try {
    const { imageBase64: rawBase64, mimeType: rawMimeType } = req.body || {};
    const imageBase64 = String(rawBase64 || '')
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');

    if (!imageBase64) {
      return res.status(400).json({ error: 'Debés enviar imageBase64.' });
    }

    const mimeType = String(rawMimeType || 'image/jpeg').trim().toLowerCase();
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(400).json({ error: 'GEMINI_API_KEY no está configurada en Vercel.' });
    }

    const nowDate = new Date();
    const currentYear = nowDate.getFullYear();
    const todayIso = nowDate.toISOString().slice(0, 10);

    const prompt = `Analizá esta captura o PDF de un resumen/extracto bancario o de billetera virtual argentina (Mercado Pago, Brubank, Ualá, Banco Hipotecario, Naranja X, etc.).
Extraé TODOS los movimientos visibles y devolvé ÚNICAMENTE un JSON válido sin markdown con esta estructura exacta:
{
  "rows": [
    {
      "date": "YYYY-MM-DD",
      "description": "descripcion breve y legible",
      "amount": number (siempre positivo),
      "type": "income" | "expense",
      "currency": "ARS" | "USD"
    }
  ]
}
REGLAS:
- La fecha actual es ${todayIso} (año ${currentYear}). Si un movimiento muestra día y mes sin año (ej. "15 dic" o "3/dic"), usá el año ${currentYear} (o ${currentYear - 1} solo si quedara en el futuro respecto a ${todayIso}).
- No incluyas líneas de "Saldo inicial", "Saldo final", "Total", "Subtotal" ni encabezados.
- Si es un ingreso/acreditación/transferencia recibida/reintegro/rendimiento positivo, type = "income".
- Si es un pago/débito/transferencia enviada/compra/impuesto/comisión, type = "expense".
- amount debe ser siempre un número positivo sin símbolos ni separadores de miles.`;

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
      return res.status(502).json({ error: `Error analizando resumen: ${errText}` });
    }

    const geminiJson = await geminiRes.json();
    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '{"rows":[]}';
    const parsed = JSON.parse(rawText);
    const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];

    const cleaned = rows
      .map((r, idx) => {
        const amount = Math.abs(Number(r?.amount || 0));
        if (!amount || Number.isNaN(amount)) return null;
        let date = String(r?.date || todayIso).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayIso;
        return {
          occurredAt: `${date}T12:00:00.000Z`,
          description: String(r?.description || 'Movimiento resumen').trim().slice(0, 200),
          amount: Number(amount.toFixed(2)),
          type: r?.type === 'income' ? 'income' : 'expense',
          currency: r?.currency === 'USD' ? 'USD' : 'ARS',
          externalId: `rec_${date}_${amount}_${idx}`
        };
      })
      .filter(Boolean);

    return res.status(200).json({ rows: cleaned });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno en parse-statement.' });
  }
}
