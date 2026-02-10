import { useMemo, useState } from "react";
import {
  ArrowRight,
  CircleHelp,
  Clipboard,
  ClipboardCheck,
  FileUp,
  Link2,
  Sparkles,
} from "lucide-react";

const STOP_WORDS = new Set([
  "a",
  "aby",
  "albo",
  "ale",
  "będę",
  "bez",
  "bo",
  "by",
  "być",
  "co",
  "czy",
  "dla",
  "do",
  "i",
  "ich",
  "jak",
  "jako",
  "jest",
  "jestem",
  "lub",
  "na",
  "nad",
  "nie",
  "o",
  "od",
  "oraz",
  "po",
  "pod",
  "praca",
  "pracy",
  "się",
  "stanowisko",
  "tak",
  "te",
  "ten",
  "to",
  "twoje",
  "w",
  "we",
  "z",
  "za",
  "ze",
]);

const SOFT_SKILLS_INFO = `Umiejętności miękkie (soft skills)\n\nKompetencje osobiste i społeczne, które wpływają na sposób pracy z innymi, komunikację i organizację własnej pracy.\n\nPrzykłady z krótkimi opisami:\n\nKomunikatywność – jasne i skuteczne przekazywanie informacji\n\nPraca zespołowa – efektywna współpraca z innymi\n\nZarządzanie czasem – planowanie i realizacja zadań w terminie`;

const HARD_SKILLS_INFO = `Umiejętności twarde (hard skills)\n\nKonkretne, mierzalne kompetencje techniczne, które można potwierdzić doświadczeniem, certyfikatem lub testem.\n\nPrzykłady z krótkimi opisami:\n\nMS Excel – analiza danych, tabele przestawne\n\nJęzyk angielski (B2) – swobodna komunikacja w pracy\n\nObsługa programów graficznych – tworzenie materiałów wizualnych`;

const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER_URL =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const BACKEND_ENDPOINT =
  import.meta.env.VITE_BACKEND_ENDPOINT || "/.netlify/functions/generate-letter";
const DEFAULT_GEMINI_MODEL = import.meta.env.VITE_GEMINI_MODEL || "gemini-2.5-flash";
const AGENT_INFO = `ten Agent nie kłamie w CV. Zamiast tego wykonuje analizę luki (Gap Analysis):

- Wykrywa, których wymagań z oferty Ci brakuje.

- Przeszukuje Twoją historię, by znaleźć umiejętności transferowalne (np. jeśli nie znasz Sprzedaży B2B, ale byłeś świetny w Obsłudze Klienta, to jest Twój "most").

- Generuje argumentację, która udowadnia rekruterowi, że Twój potencjał, unikalne cechy (np. szybka nauka) i determinacja są warte więcej niż "suche" lata stażu.`;

let pdfjsCache;

const normalizeText = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const splitSkills = (value) =>
  value
    .split(/[\n,;]+/)
    .map((skill) => skill.trim())
    .filter(Boolean);

const topKeywords = (text, limit = 8) => {
  const words = normalizeText(text)
    .split(" ")
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));

  return [...new Set(words)].slice(0, limit);
};

const getScenario = (mergedText) => {
  if (
    (mergedText.includes("sprzeda") || mergedText.includes("sales")) &&
    (mergedText.includes("marketing") || mergedText.includes("market"))
  ) {
    return "sales_to_marketing";
  }

  if (
    mergedText.includes("junior") ||
    mergedText.includes("mid") ||
    mergedText.includes("regular") ||
    mergedText.includes("samodziel")
  ) {
    return "junior_to_mid";
  }

  return "generic";
};

const decodePdfTextFallback = async (file) => {
  const buffer = await file.arrayBuffer();
  const raw = new TextDecoder("latin1").decode(buffer);

  const matches = raw.match(/\((?:\\.|[^\\()])*\)/g) || [];
  const decoded = matches
    .map((chunk) =>
      chunk
        .slice(1, -1)
        .replace(/\\\)/g, ")")
        .replace(/\\\(/g, "(")
        .replace(/\\n/g, " ")
        .replace(/\\r/g, " ")
        .replace(/\\t/g, " ")
        .replace(/\\\\/g, "\\"),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  return decoded;
};

const getPdfjs = async () => {
  if (!pdfjsCache) {
    pdfjsCache = await import(/* @vite-ignore */ PDFJS_URL);
    if (pdfjsCache?.GlobalWorkerOptions) {
      pdfjsCache.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    }
  }

  return pdfjsCache;
};

const extractPdfText = async (file) => {
  try {
    const pdfjs = await getPdfjs();
    const data = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data }).promise;

    const pages = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      pages.push(textContent.items.map((item) => item.str).join(" "));
    }

    const output = pages.join("\n").replace(/\s+/g, " ").trim();
    if (output) return output;
  } catch {
    // Fallback niżej.
  }

  return decodePdfTextFallback(file);
};

const buildResult = ({ experience, pdfText, jobAd, softSkillsText, hardSkillsText }) => {
  const softSkills = splitSkills(softSkillsText);
  const hardSkills = splitSkills(hardSkillsText);

  const combinedCv = `${experience} ${pdfText}`.trim();
  const cvLower = normalizeText(combinedCv);
  const skillsLower = normalizeText(`${softSkills.join(" ")} ${hardSkills.join(" ")}`);

  const jobKeywords = topKeywords(jobAd, 10);
  const matchedKeywords = jobKeywords.filter(
    (keyword) => cvLower.includes(keyword) || skillsLower.includes(keyword),
  );
  const missingKeywords = jobKeywords.filter((keyword) => !matchedKeywords.includes(keyword));

  const scenario = getScenario(normalizeText(`${combinedCv} ${jobAd}`));

  const scenarioBridgeText = {
    sales_to_marketing:
      "List pokazuje transfer kompetencji ze sprzedaży do marketingu: praca z klientem, orientacja na wynik i umiejętność wyciągania insightów.",
    junior_to_mid:
      "Narracja podkreśla przejście z poziomu Junior na Mid przez odpowiedzialność, samodzielność i wpływ na wyniki zespołu.",
    generic:
      "Strategia skupia się na domknięciu luki kompetencyjnej przez pokazanie potencjału, transferowalnych doświadczeń i dopasowania do wymagań.",
  };

  const softPreview = softSkills.slice(0, 4).join(", ") || "komunikacja, współpraca, organizacja pracy";
  const hardPreview = hardSkills.slice(0, 4).join(", ") || "narzędzia branżowe i kompetencje techniczne";
  const matchPreview = matchedKeywords.slice(0, 6);
  const missingPreview = missingKeywords.slice(0, 4);

  const strategyParts = [
    scenarioBridgeText[scenario],
    `Do analizy użyto treści CV (w tym tekstu z PDF) oraz umiejętności miękkich i twardych.`,
    matchPreview.length
      ? `Najmocniejsze punkty dopasowania do ogłoszenia: ${matchPreview.join(", ")}.`
      : "W ogłoszeniu brakuje jednoznacznych słów kluczowych, więc nacisk położono na kompetencje transferowalne.",
    missingPreview.length
      ? `W liście subtelnie domknięto luki wobec wymagań: ${missingPreview.join(", ")}.`
      : "Profil jest spójny z kluczowymi wymaganiami i podkreśla gotowość do szybkiego wdrożenia.",
  ];

  const focusSentence =
    matchPreview.length > 0
      ? `W kontekście tej roli szczególnie istotne są obszary: ${matchPreview.join(", ")}.`
      : "W kontekście tej roli podkreśliłem(-am) gotowość do szybkiego wejścia w zakres obowiązków i nauki domeny.";

  const introByScenario = {
    sales_to_marketing:
      "Aplikuję na stanowisko marketingowe, wykorzystując doświadczenie zdobyte w sprzedaży i bezpośredniej pracy z klientem.",
    junior_to_mid:
      "Aplikuję na stanowisko mid-level, opierając się na doświadczeniu zdobytym w roli junior i rosnącej odpowiedzialności projektowej.",
    generic:
      "Aplikuję na wskazane stanowisko, ponieważ moje doświadczenie i kompetencje dobrze odpowiadają profilowi roli.",
  };

  const letter = `Szanowni Państwo,\n\n${introByScenario[scenario]} ${focusSentence}\n\nW dotychczasowej pracy realizowałem(-am) zadania, które przełożyły się na praktyczne zrozumienie potrzeb biznesowych oraz skuteczną współpracę z zespołem. Dzięki temu potrafię szybko adaptować się do nowych wymagań i konsekwentnie dowozić rezultaty.\n\nMoje umiejętności miękkie, które realnie wspierają efektywność pracy: ${softPreview}.\nMoje umiejętności twarde, które wspierają realizację celów stanowiska: ${hardPreview}.\n\nWierzę, że połączenie mojego doświadczenia z Państwa środowiskiem pracy pozwoli mi szybko wnosić wartość i rozwijać się w tej roli. Chętnie opowiem szerzej, jak mogę wesprzeć realizację celów zespołu.\n\nZ wyrazami szacunku,\n[Twoje imię i nazwisko]`;

  return {
    strategy: strategyParts.join(" "),
    letter,
  };
};

const parseJsonFromModelText = (text) => {
  const cleaned = text.replace(/```json|```/gi, "").trim();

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

const readErrorMessage = async (response) => {
  const text = await response.text();

  try {
    const parsed = JSON.parse(text);
    if (typeof parsed?.error === "string" && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // Ignorujemy i zwracamy surowy tekst.
  }

  return text;
};

const extractTextFromGeminiApi = (payload) => {
  const chunks = [];
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (typeof part?.text === "string" && part.text.trim()) {
      chunks.push(part.text.trim());
    }
  }

  return chunks.join("\n").trim();
};

const generateWithBackend = async ({
  model,
  experience,
  pdfText,
  jobAd,
  softSkillsText,
  hardSkillsText,
}) => {
  const response = await fetch(BACKEND_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: model || DEFAULT_GEMINI_MODEL,
      experience,
      pdfText,
      jobAd,
      softSkillsText,
      hardSkillsText,
    }),
  });

  if (!response.ok) {
    const errorBody = await readErrorMessage(response);
    throw new Error(`Błąd backendu (${response.status}): ${errorBody.slice(0, 300)}`);
  }

  const data = await response.json();
  const strategy = String(data?.strategy || "").trim();
  const letter = String(data?.letter || "").trim();

  if (!strategy || !letter) {
    throw new Error("Backend nie zwrócił wymaganych pól strategy/letter.");
  }

  return {
    strategy,
    letter,
    model: String(data?.model || model || DEFAULT_GEMINI_MODEL),
  };
};

function SkillTooltip({ infoText }) {
  return (
    <span className="group relative inline-flex items-center">
      <button
        type="button"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-indigo-300/60 text-indigo-200 transition hover:bg-indigo-400/15"
        aria-label="Pokaż definicję"
      >
        <CircleHelp className="h-3.5 w-3.5" />
      </button>
      <span className="pointer-events-none absolute left-0 top-7 z-20 hidden w-80 whitespace-pre-line rounded-xl border border-indigo-200/30 bg-slate-900/95 p-3 text-xs leading-relaxed text-slate-100 shadow-2xl group-hover:block group-focus-within:block">
        {infoText}
      </span>
    </span>
  );
}

function AgentInfoTooltip() {
  return (
    <div className="group relative">
      <button
        type="button"
        className="text-sm font-medium text-indigo-100/90 transition hover:text-white"
        aria-label="Informacje o agencie"
      >
        o agencie
      </button>
      <div className="pointer-events-none absolute right-0 top-8 z-30 hidden w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-white/20 bg-slate-900/95 p-4 text-left text-xs leading-relaxed text-slate-100 shadow-2xl group-hover:block group-focus-within:block">
        <p className="whitespace-pre-line text-slate-100">{AGENT_INFO}</p>
      </div>
    </div>
  );
}

function App() {
  const [experience, setExperience] = useState("");
  const [jobAd, setJobAd] = useState("");
  const [softSkills, setSoftSkills] = useState("");
  const [hardSkills, setHardSkills] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pdfText, setPdfText] = useState("");
  const [pdfName, setPdfName] = useState("");
  const [pdfState, setPdfState] = useState({ status: "idle", message: "" });
  const [generationInfo, setGenerationInfo] = useState("");
  const [apiError, setApiError] = useState("");

  const canGenerate = useMemo(
    () =>
      jobAd.trim() &&
      (experience.trim() || pdfText.trim()) &&
      softSkills.trim() &&
      hardSkills.trim() &&
      pdfState.status !== "processing",
    [jobAd, experience, pdfText, softSkills, hardSkills, pdfState.status],
  );

  const handlePdfUpload = async (event) => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (file.type !== "application/pdf") {
      setPdfState({ status: "error", message: "Wybierz plik PDF z CV." });
      setPdfText("");
      setPdfName("");
      return;
    }

    setPdfState({ status: "processing", message: "Analizuję cały dokument PDF..." });
    setPdfName(file.name);

    try {
      const text = await extractPdfText(file);

      if (!text) {
        setPdfState({
          status: "error",
          message:
            "Nie udało się odczytać tekstu z PDF. Upewnij się, że to PDF tekstowy (nie skan obrazu).",
        });
        setPdfText("");
        return;
      }

      setPdfText(text);
      setPdfState({
        status: "ready",
        message: `Załadowano ${file.name}. Odczytano około ${text.length} znaków z CV.`,
      });
    } catch {
      setPdfState({
        status: "error",
        message: "Wystąpił błąd przy analizie PDF. Spróbuj ponownie lub wklej CV ręcznie.",
      });
      setPdfText("");
    }
  };

  const handleGenerate = async () => {
    if (!canGenerate) return;

    setLoading(true);
    setCopied(false);
    setApiError("");
    setGenerationInfo("");

    try {
      const generated = await generateWithBackend({
        model: DEFAULT_GEMINI_MODEL,
        experience,
        pdfText,
        jobAd,
        softSkillsText: softSkills,
        hardSkillsText: hardSkills,
      });

      setResult(generated);
      setGenerationInfo(`Wygenerowano przez Gemini (${generated.model}).`);
    } catch (error) {
      setResult(null);
      setApiError(error instanceof Error ? error.message : "Nieznany błąd generowania.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.letter) return;

    try {
      await navigator.clipboard.writeText(result.letter);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-20 -top-24 h-72 w-72 rounded-full bg-indigo-500/30 blur-3xl" />
        <div className="absolute right-0 top-1/4 h-80 w-80 rounded-full bg-fuchsia-500/20 blur-3xl" />
        <div className="absolute bottom-0 left-1/4 h-72 w-72 rounded-full bg-cyan-400/20 blur-3xl" />
      </div>

      <main className="relative mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <header className="mb-8 flex items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 backdrop-blur">
              <Link2 className="h-6 w-6 text-indigo-300" />
            </div>
            <div>
              <p className="text-sm uppercase tracking-[0.2em] text-indigo-200/80">Gap Bridger</p>
              <h1 className="text-3xl font-bold leading-tight text-white sm:text-4xl">Most do Kariery</h1>
            </div>
          </div>
          <AgentInfoTooltip />
        </header>

        <section className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
            <h2 className="mb-6 text-2xl font-semibold text-white">Opowiedz o sobie i celu</h2>

            <div className="space-y-5">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-200">
                  Twoje obecne CV / Doświadczenie
                </span>
                <textarea
                  value={experience}
                  onChange={(e) => setExperience(e.target.value)}
                  rows={4}
                  className="w-full resize-y rounded-2xl border border-white/20 bg-slate-900/70 px-4 py-3 text-sm text-slate-100 outline-none ring-indigo-300 transition focus:border-indigo-300 focus:ring"
                  placeholder="Wklej tutaj swoje dotychczasowe obowiązki..."
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-200">
                  CV w PDF (analiza całego dokumentu)
                </span>
                <div className="rounded-2xl border border-white/20 bg-slate-900/60 p-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-indigo-300/50 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-100 transition hover:bg-indigo-500/20">
                    <FileUp className="h-4 w-4" />
                    Wybierz PDF z CV
                    <input type="file" accept="application/pdf" className="hidden" onChange={handlePdfUpload} />
                  </label>

                  {pdfName ? <p className="mt-2 text-xs text-slate-300">Plik: {pdfName}</p> : null}

                  {pdfState.message ? (
                    <p
                      className={`mt-2 text-xs ${
                        pdfState.status === "error" ? "text-rose-300" : "text-emerald-300"
                      }`}
                    >
                      {pdfState.message}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-slate-400">
                      Jeśli PDF jest skanem obrazu bez warstwy tekstowej, wklej też treść CV ręcznie.
                    </p>
                  )}
                </div>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-200">Treść Ogłoszenia o Pracę</span>
                <textarea
                  value={jobAd}
                  onChange={(e) => setJobAd(e.target.value)}
                  rows={5}
                  className="w-full resize-y rounded-2xl border border-white/20 bg-slate-900/70 px-4 py-3 text-sm text-slate-100 outline-none ring-indigo-300 transition focus:border-indigo-300 focus:ring"
                  placeholder="Wklej wymagania z oferty, na którą aplikujesz..."
                />
              </label>

              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-sm font-medium text-indigo-100">
                  Umiejętności miękkie
                  <SkillTooltip infoText={SOFT_SKILLS_INFO} />
                </span>
                <textarea
                  value={softSkills}
                  onChange={(e) => setSoftSkills(e.target.value)}
                  rows={3}
                  className="w-full resize-y rounded-2xl border border-indigo-300/60 bg-indigo-500/10 px-4 py-3 text-sm text-slate-50 outline-none ring-indigo-300 transition focus:border-indigo-200 focus:ring"
                  placeholder="Np. komunikatywność, praca zespołowa, zarządzanie czasem..."
                />
              </label>

              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-sm font-medium text-indigo-100">
                  Umiejętności twarde
                  <SkillTooltip infoText={HARD_SKILLS_INFO} />
                </span>
                <textarea
                  value={hardSkills}
                  onChange={(e) => setHardSkills(e.target.value)}
                  rows={3}
                  className="w-full resize-y rounded-2xl border border-indigo-300/60 bg-indigo-500/10 px-4 py-3 text-sm text-slate-50 outline-none ring-indigo-300 transition focus:border-indigo-200 focus:ring"
                  placeholder="Np. Excel, język angielski B2, Google Analytics, Canva..."
                />
              </label>

              <div className="rounded-2xl border border-white/20 bg-slate-900/55 p-4">
                <p className="text-sm font-medium text-slate-100">
                  Generowanie działa zawsze przez Gemini (backend Netlify Functions).
                </p>
              </div>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={!canGenerate || loading}
                className="group inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 px-5 py-4 text-sm font-semibold tracking-wide text-white shadow-lg shadow-indigo-700/30 transition hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Sparkles className="h-5 w-5 animate-pulse" />
                    Generuję przez Gemini...
                  </>
                ) : (
                  <>
                    ZBUDUJ MOST DO TEJ PRACY ✨
                    <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
            <h2 className="mb-2 text-2xl font-semibold text-white">Panel Rekomendacji Aplikacyjnej</h2>
            <p className="mb-6 text-sm text-slate-300">
              Strategia argumentacji i gotowy list motywacyjny dopasowany do Twojego profilu.
            </p>
            {generationInfo ? (
              <p className="mb-4 rounded-xl border border-white/20 bg-slate-900/40 px-3 py-2 text-xs text-slate-200">
                {generationInfo}
              </p>
            ) : null}
            {apiError ? (
              <p className="mb-4 rounded-xl border border-rose-300/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {apiError}
              </p>
            ) : null}

            {!result && !loading ? (
              <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-dashed border-white/20 bg-slate-900/35 p-8 text-center text-sm text-slate-300">
                Wynik pojawi się tutaj po analizie CV, umiejętności i ogłoszenia.
              </div>
            ) : null}

            {loading ? (
              <div className="flex min-h-[420px] items-center justify-center">
                <div className="rounded-2xl border border-white/20 bg-slate-900/50 px-6 py-5 text-sm text-slate-200">
                  Analizuję profil i tworzę spersonalizowaną rekomendację...
                </div>
              </div>
            ) : null}

            {result ? (
              <div className="space-y-4">
                <article className="rounded-2xl border border-slate-200/30 bg-slate-100/90 p-5 text-slate-800">
                  <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                    <Sparkles className="h-5 w-5 text-indigo-600" />
                    Strategia
                  </h3>
                  <p className="text-sm leading-relaxed">{result.strategy}</p>
                </article>

                <article className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-800 shadow-md">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-lg font-semibold">List Motywacyjny</h3>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      {copied ? <ClipboardCheck className="h-4 w-4" /> : <Clipboard className="h-4 w-4" />}
                      {copied ? "Skopiowano" : "Kopiuj do schowka"}
                    </button>
                  </div>
                  <p className="whitespace-pre-line text-sm leading-relaxed">{result.letter}</p>
                </article>
              </div>
            ) : null}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
