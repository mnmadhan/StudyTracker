// src/gemini.js
// Thin wrapper around Google Gemini's generateContent endpoint.
// The API key never leaves the server — the frontend never sees it.

class AIError extends Error {
  constructor(code, message, status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const isTimeout = err => err?.name === "TimeoutError" || err?.name === "AbortError";

async function sendRequest({ apiKey, model, system, user, temperature }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { responseMimeType: "application/json", temperature }
      }),
      signal: AbortSignal.timeout(Number(process.env.GEMINI_TIMEOUT_MS || 45000))
    });
  } catch (err) {
    if (isTimeout(err)) {
      throw new AIError("TIMEOUT", "The AI took too long to respond. Please try again.", 504);
    }
    throw new AIError("NETWORK", `Could not reach Gemini: ${err.message}`, 502);
  }
}

async function readErrorBody(res) {
  try {
    const body = await res.json();
    return { detail: body?.error?.message || "", googStatus: body?.error?.status || "" };
  } catch {
    return { detail: "", googStatus: "" };
  }
}

function rejectedMessage({ detail, googStatus }) {
  if (!detail) return "Gemini rejected the configured API key.";
  const label = googStatus ? ` [${googStatus}]` : "";
  return `Gemini rejected the request${label}: ${detail}`;
}

async function throwForFailedResponse(res) {
  const info = await readErrorBody(res);
  if ([400, 401, 403].includes(res.status)) {
    throw new AIError("INVALID_KEY", rejectedMessage(info), 502);
  }
  if (res.status === 429) {
    throw new AIError("RATE_LIMIT", "Gemini's free-tier rate limit was hit. Try again shortly.", 429);
  }
  throw new AIError("UPSTREAM", info.detail || `Gemini request failed (${res.status})`, 502);
}

function extractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map(p => p.text || "").join("");
  if (text) return text;
  const blockReason = data?.promptFeedback?.blockReason;
  const message = blockReason ? `Blocked by Gemini: ${blockReason}` : "Empty response from model.";
  throw new AIError("EMPTY", message, 502);
}

function parseJSONText(text) {
  const cleaned = text.trim().replace(/^```json\s*|^```\s*|```$/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new AIError("PARSE_ERROR", "Could not parse the AI response as JSON.", 502);
  }
}

/**
 * Calls Gemini with a system + user prompt and expects a JSON object back.
 * @param {Object} opts
 * @param {string} opts.system - system instruction
 * @param {string} opts.user - user message
 * @param {number} [opts.temperature]
 * @returns {Promise<any>} parsed JSON response body
 */
export async function callGeminiJSON({ system, user, temperature = 0.6 }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";

  if (!apiKey) {
    throw new AIError("NO_KEY", "Server is not configured with a GEMINI_API_KEY. Add one to backend/.env.", 500);
  }

  const res = await sendRequest({ apiKey, model, system, user, temperature });
  if (!res.ok) await throwForFailedResponse(res);
  return parseJSONText(extractText(await res.json()));
}

export { AIError };
