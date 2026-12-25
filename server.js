require('dotenv').config();

const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const GROQ_MODEL = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';

app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'TRADING SENTINEL AI' });
});

const analysisPrompt = (market, timeframe, feedbackContext) => `
You are TRADING SENTINEL, a careful visual chart-reading assistant.
The user-selected market is: ${market}
The selected chart candle interval is: ${timeframe}
Recent user feedback (fallible self-reported calibration context; not verified market data):
${JSON.stringify(feedbackContext || {}).slice(0, 3500)}

Read the supplied chart screenshot carefully:
1. Check image legibility, visible asset label and visible candle interval.
2. Inspect recent visible candles, swing structure, higher highs/lows or lower highs/lows,
   candle bodies, wick rejection, consolidation, breakout and retest.
3. Use only indicators that are clearly visible and readable. Do not invent values.
4. Note support/resistance only when the price scale makes it reasonably identifiable.
5. Distinguish observations from interpretation.

Choose UP, DOWN, or UNCERTAIN. Only choose UP or DOWN when at least two independent
visible clues agree and there is no strong contradictory clue. Otherwise choose UNCERTAIN.
A screenshot is a static snapshot, not live market data. Visual confidence is NOT win
probability. Do not guarantee outcomes, profits, or accuracy.

Calculate visual confidence from 0 to 75:
- legibility: 0-10
- trend structure: 0-15
- candle confirmation: 0-15
- independent confluence: 0-15
- visible context: 0-10
- subtract up to 20 for contradictory signals, chop, missing details or ambiguity.
Do not inflate the score or use a default score.

Choose one contract expiry from exactly: 1m, 2m, 3m, 5m, 10m, 15m.
Compare all six independently. Consider trend maturity, momentum persistence, candle
size, nearby support/resistance, volatility and the selected candle interval.
Do not always choose 1m or 3m. Use 10m/15m only if the visible structure and interval
reasonably support a longer hold. Contract expiry is not the candle interval.
If unclear, state uncertainty in the duration reason.

Return these exact lines first:
DETECTED_ASSET: <visible label or UNKNOWN>
DETECTED_TIMEFRAME: <visible interval or UNKNOWN>
RECOMMENDED_DURATION: <1m|2m|3m|5m|10m|15m>
DURATION_REASON: <one concise chart-specific reason>
FORECAST: <UP|DOWN|UNCERTAIN>
VISUAL_CONFIDENCE: <integer 0-75>
FORECAST_HORIZON: <expected move horizon in visible candles>
FORECAST_REASON: <one concise sentence>

Then provide concise sections with these exact headings:
TREND:
PRICE ACTION:
VISIBLE INDICATORS:
SUPPORT/RESISTANCE:
LIMITATIONS:

Do not invent prices, indicators, labels or candles. If the chart is blurry, cropped,
obstructed or has too few candles, lower confidence and choose UNCERTAIN where appropriate.
OTC instruments are distinct from spot/forex symbols. This is an estimate, not a
backtested prediction or a guarantee.
`;

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function readLine(text, pattern, fallback = '') {
  const match = text.match(pattern);
  return match ? match[1].trim() : fallback;
}

async function callGemini({ market, timeframe, imageBase64, mimeType, feedbackContext }) {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY.includes('PASTE_YOUR_')) {
    throw new Error('Gemini API key is not configured in your local .env file.');
  }
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { text: analysisPrompt(market || 'Unspecified', timeframe || 'Unspecified', feedbackContext) },
            { inlineData: { mimeType, data: imageBase64 } }
          ]
        }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 900 }
      }),
      signal: AbortSignal.timeout(12_000)
    }
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const providerMessage = payload?.error?.message || `HTTP ${response.status}`;
    const prefix = response.status === 429 ? 'Gemini quota/rate limit' :
      response.status === 401 || response.status === 403 ? 'Gemini API authentication/permission error' :
      response.status >= 500 ? 'Gemini service error' : 'Gemini API error';
    throw new Error(`${prefix}: ${providerMessage}`);
  }
  const text = (payload?.candidates?.[0]?.content?.parts || [])
    .map(part => part.text || '').join('\n').trim();
  if (!text) throw new Error('Gemini returned an empty analysis.');
  return text;
}

async function callGroq({ market, timeframe, imageBase64, mimeType, feedbackContext }) {
  if (!process.env.GROQ_API_KEY || process.env.GROQ_API_KEY.includes('PASTE_YOUR_')) {
    throw new Error('GROQ_API_KEY is not configured. Add it to your local .env file to enable the backup AI.');
  }
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: analysisPrompt(market || 'Unspecified', timeframe || 'Unspecified', feedbackContext) },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }
        ]
      }],
      temperature: 0.2,
      max_completion_tokens: 900
    }),
    signal: AbortSignal.timeout(20_000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload?.error?.message || `HTTP ${response.status}`;
    if (response.status === 429 || response.status === 503) {
      throw new Error(`Groq backup is busy or its free-tier limit was reached: ${detail}`);
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Groq rejected the backup API key: ${detail}`);
    }
    throw new Error(`Groq API error: ${detail}`);
  }
  const text = payload?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Groq returned an empty chart analysis.');
  return text;
}

function buildSignal(text, market, timeframe, provider) {
  const detectedAsset = readLine(text, /^DETECTED_ASSET:\s*([^\r\n]+)/im, 'UNKNOWN');
  const detectedTimeframe = readLine(text, /^DETECTED_TIMEFRAME:\s*([^\r\n]+)/im, 'UNKNOWN');
  const duration = readLine(text, /^RECOMMENDED_DURATION:\s*(1m|2m|3m|5m|10m|15m)\s*$/im, 'Not clear');
  const durationReason = readLine(text, /^DURATION_REASON:\s*([^\r\n]+)/im, 'The chart does not provide enough evidence for a precise expiry.');
  const direction = readLine(text, /^FORECAST:\s*(UP|DOWN|UNCERTAIN)\s*$/im, 'UNCERTAIN').toUpperCase();
  const confidence = Math.max(0, Math.min(75, Number(readLine(text, /^VISUAL_CONFIDENCE:\s*(\d{1,3})\s*$/im, '0')) || 0));
  const horizon = readLine(text, /^FORECAST_HORIZON:\s*([^\r\n]+)/im, 'Not clear');
  const reason = readLine(text, /^FORECAST_REASON:\s*([^\r\n]+)/im, 'The chart did not provide a clear directional explanation.');
  const assetMismatch = detectedAsset !== 'UNKNOWN' && normalize(detectedAsset) !== normalize(market);
  const timeframeMismatch = detectedTimeframe !== 'UNKNOWN' && normalize(detectedTimeframe) !== normalize(timeframe);
  const mismatch = assetMismatch || timeframeMismatch;
  const signal = !mismatch && confidence >= 55 && direction === 'UP' ? 'BUY' :
    !mismatch && confidence >= 55 && direction === 'DOWN' ? 'SELL' : 'WAIT';
  return {
    market, timeframe, detectedAsset, detectedTimeframe, assetMismatch, timeframeMismatch,
    direction, confidence, duration, durationReason, horizon, reason, signal,
    analysisProvider: provider,
    explanation: text,
    limitations: 'Screenshot-only estimate. Not live data, not backtested and not a guarantee.'
  };
}

app.post('/api/analyze', async (req, res) => {
  const { market, timeframe, imageBase64, mimeType, feedbackContext } = req.body || {};
  if (!imageBase64 || imageBase64.length > 3_700_000 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    return res.status(400).json({ error: 'Please upload a valid JPG, PNG or WEBP chart screenshot.' });
  }

  let geminiError = null;
  try {
    const text = await callGemini({ market, timeframe, imageBase64, mimeType, feedbackContext });
    return res.json(buildSignal(text, market, timeframe, 'Gemini'));
  } catch (error) {
    geminiError = error;
    console.warn('Gemini unavailable; trying Groq backup:', error.message);
  }

  try {
    const text = await callGroq({ market, timeframe, imageBase64, mimeType, feedbackContext });
    return res.json(buildSignal(text, market, timeframe, 'Groq · Qwen 3.8 27B'));
  } catch (groqError) {
    console.error('Both chart-analysis providers failed:', {
      gemini: geminiError?.message,
      groq: groqError?.message
    });
    const message = groqError.message.includes('GROQ_API_KEY')
      ? `Gemini failed (${geminiError.message}). ${groqError.message}`
      : `Gemini failed (${geminiError.message}). Groq backup failed (${groqError.message}).`;
    return res.status(503).json({ error: message });
  }
});

// Vercel imports this Express app as a serverless function.
// Keep app.listen only for local PC development.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`TRADING SENTINEL is running at http://localhost:${PORT}`);
  });
}

module.exports = app;
