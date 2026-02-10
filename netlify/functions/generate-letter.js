const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const parseJsonFromModelText = (text) => {
  const cleaned = String(text || "")
    .replace(/```json|```/gi, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start === -1 || end === -1 || end <= start) {
      throw new Error("Model nie zwrócił poprawnego JSON.");
    }

    return JSON.parse(cleaned.slice(start, end + 1));
  }
};

const extractTextFromGeminiApi = (payload) => {
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  const chunks = parts
    .map((part) => (typeof part?.text === "string" ? part.text.trim() : ""))
    .filter(Boolean);

  return chunks.join("\n").trim();
};

const jsonResponse = (statusCode, payload) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  },
  body: JSON.stringify(payload),
});

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method Not Allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return jsonResponse(500, {
      error: "Brak GEMINI_API_KEY w zmiennych środowiskowych serwera.",
    });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return jsonResponse(400, { error: "Niepoprawny JSON w body requestu." });
  }

  const model = String(body?.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const experience = String(body?.experience || "");
  const pdfText = String(body?.pdfText || "");
  const jobAd = String(body?.jobAd || "");
  const softSkillsText = String(body?.softSkillsText || "");
  const hardSkillsText = String(body?.hardSkillsText || "");

  if (!jobAd.trim()) {
    return jsonResponse(400, { error: "Pole jobAd jest wymagane." });
  }

  const systemPrompt = `Jesteś ekspertem HR i career coachem. Tworzysz bardzo dobry, konkretny list motywacyjny po polsku dla osoby, która ma lekką lukę kompetencyjną lub zmienia branżę.
Zwróć tylko poprawny JSON bez markdown:
{
  "strategy": "krótkie wyjaśnienie strategii argumentacji (3-5 zdań)",
  "letter": "pełny list motywacyjny po polsku, naturalny, bez ogólników, gotowy do wysłania"
}
W liście:
- odwołaj się do wymagań ogłoszenia,
- wykorzystaj doświadczenie z CV (w tym PDF),
- wykorzystaj umiejętności miękkie i twarde,
- pokaż transfer kompetencji i potencjał,
- ton profesjonalny i konkretny.`;

  const userPrompt = `Dane kandydata:
CV (tekst): ${experience || "Brak"}
CV z PDF: ${pdfText || "Brak"}
Umiejętności miękkie: ${softSkillsText || "Brak"}
Umiejętności twarde: ${hardSkillsText || "Brak"}

Ogłoszenie:
${jobAd}

Ważne: odpowiedź zwróć WYŁĄCZNIE jako JSON (bez żadnych komentarzy i bez markdown).`;

  try {
    const geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
            },
          ],
          generationConfig: {
            temperature: 0.7,
          },
        }),
      },
    );

    if (!geminiResponse.ok) {
      const errorBody = await geminiResponse.text();
      return jsonResponse(geminiResponse.status, {
        error: `Gemini API error: ${errorBody.slice(0, 400)}`,
      });
    }

    const payload = await geminiResponse.json();
    const rawText = extractTextFromGeminiApi(payload);

    if (!rawText) {
      return jsonResponse(502, { error: "Gemini API nie zwróciło treści odpowiedzi." });
    }

    const parsed = parseJsonFromModelText(rawText);
    const strategy = String(parsed?.strategy || "").trim();
    const letter = String(parsed?.letter || "").trim();

    if (!strategy || !letter) {
      return jsonResponse(502, {
        error: "Odpowiedź modelu nie zawiera wymaganych pól strategy/letter.",
      });
    }

    return jsonResponse(200, {
      strategy,
      letter,
      model,
      provider: "gemini",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown backend error";
    return jsonResponse(500, { error: message });
  }
}
