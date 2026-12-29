/**
 * Optional Backend Proxy for Gemini Vision OCR
 * --------------------------------------------
 * Deploy this as a Firebase Cloud Function, Cloudflare Worker, or Node/Express route.
 * Keep GEMINI_API_KEY strictly in server environment variables — NEVER in frontend code.
 *
 * Expected POST request body:
 *   { "imageBase64": "data:image/jpeg;base64,..." }
 *
 * Expected JSON response:
 *   {
 *     "placement": 1,
 *     "kills": 14,
 *     "players": [{ "name": "RexOP", "kills": 5 }],
 *     "confidence": 94
 *   }
 */

export async function handleVisionOcrRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'GEMINI_API_KEY not configured on server' });
  }

  const { imageBase64 } = req.body || {};
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    return res.status(400).json({ error: 'Missing imageBase64' });
  }

  const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
  const mimeMatch = imageBase64.match(/^data:(image\/\w+);base64,/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;

  const prompt = [
    'Read this Free Fire match result screenshot.',
    'Return ONLY valid JSON with this exact schema:',
    '{"placement": number (1-12, 0 if unknown), "kills": number, "players": [{"name": string, "kills": number}], "confidence": number (0-100)}',
    'If the screenshot says BOOYAH, placement is 1.',
  ].join('\n');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64Data } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    return res.status(502).json({ error: 'Upstream Gemini API error', detail: errText });
  }

  const payload = await response.json();
  const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(text);

  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.status(200).json(parsed);
}
