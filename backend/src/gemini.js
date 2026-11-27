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

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature
        }
      }),
      signal: AbortSignal.timeout(Number(process.env.GEMINI_TIMEOUT_MS || 45000))
    });
  } catch (networkErr) {
    if (networkErr?.name === "TimeoutError" || networkErr?.name === "AbortError") {
      throw new AIError("TIMEOUT", "The AI took too long to respond. Please try again.", 504);
    }
    throw new AIError("NETWORK", `Could not reach Gemini: ${networkErr.message}`, 502);
  }

  if (!res.ok) {
    let detail = "", googStatus = "";
    try {
      const body = await res.json();
      detail = body?.error?.message || "";
      googStatus = body?.error?.status || "";
    } catch { /* ignore */ }
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      const label = googStatus ? ` [${googStatus}]` : "";
      throw new AIError("INVALID_KEY", detail ? `Gemini rejected the request${label}: ${detail}` : "Gemini rejected the configured API key.", 502);
    }
    if (res.status === 429) {
      throw new AIError("RATE_LIMIT", "Gemini's free-tier rate limit was hit. Try again shortly.", 429);
    }
    throw new AIError("UPSTREAM", detail || `Gemini request failed (${res.status})`, 502);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  if (!text) {
    const blockReason = data?.promptFeedback?.blockReason;
    throw new AIError("EMPTY", blockReason ? `Blocked by Gemini: ${blockReason}` : "Empty response from model.", 502);
  }

  const cleaned = text.trim().replace(/^```json\s*|^```\s*|```$/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new AIError("PARSE_ERROR", "Could not parse the AI response as JSON.", 502);
  }
}

export { AIError };
