/* Offline Arabic document intelligence layer.
 * Deterministic, privacy-first analysis. Never rewrites source text.
 * Optional ONNX Runtime model can be loaded from ./models/arabic-format.onnx.
 */
(function (root) {
  "use strict";
  const STORE_KEY = "formatting.offline.learning.v1";
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const normalize = s => String(s || "").replace(/[\u064B-\u065F\u0670]/g, "").replace(/[إأآ]/g, "ا").replace(/ى/g, "ي").trim();
  const patterns = {
    heading: /^(?:الباب|الفصل|القسم|المادة|المبحث|أولاً|ثانياً|ثالثاً|رابعاً|خامساً|تمهيد|مقدمة|خاتمة|التوصيات|النتائج|الملخص)(?:\s|[:：.-]|$)/i,
    numbered: /^(?:[٠-٩۰-۹0-9]+[.)、-]|(?:\d+|[٠-٩]+)\s*[-ـ])/,
    bullet: /^[•▪◦*-]\s*/,
    question: /^(?:سؤال|س:|السؤال|ما هو|لماذا|كيف)/
  };
  function classifyLine(line) {
    const t = normalize(line);
    if (!t) return "empty";
    if (patterns.heading.test(t) || (t.length < 90 && /:$/.test(t))) return "heading";
    if (patterns.numbered.test(t)) return "numbered-list";
    if (patterns.bullet.test(t)) return "bullet-list";
    if (patterns.question.test(t)) return "question";
    if (/^(?:تنبيه|ملاحظة|تحذير|هام|ملحوظة)[:：]/.test(t)) return "notice";
    if (/^[\d٠-٩۰-۹.,،٪%\s/-]+$/.test(t)) return "numeric";
    return "paragraph";
  }
  function analyze(source) {
    const lines = String(source || "").split(/\r?\n/);
    const counts = Object.create(null);
    lines.forEach(line => { const k = classifyLine(line); counts[k] = (counts[k] || 0) + 1; });
    return {
      lines: lines.length,
      paragraphs: counts.paragraph || 0,
      headings: counts.heading || 0,
      lists: (counts["numbered-list"] || 0) + (counts["bullet-list"] || 0),
      notices: counts.notice || 0,
      questions: counts.question || 0,
      categories: counts,
      language: /[\u0600-\u06FF]/.test(source) ? "ar" : "und",
      confidence: clamp(0.55 + Math.min(lines.length, 100) / 500, 0.55, 0.75)
    };
  }
  function readLearning() {
    try { return JSON.parse(root.localStorage.getItem(STORE_KEY) || '{"corrections":[],"decisions":{}}'); }
    catch (_) { return { corrections: [], decisions: {} }; }
  }
  function rememberCorrection(original, preferredType) {
    if (!original || !preferredType) return false;
    const data = readLearning();
    const key = normalize(original).slice(0, 180);
    data.corrections = data.corrections.filter(x => x.key !== key);
    data.corrections.push({ key, preferredType, updatedAt: new Date().toISOString() });
    data.corrections = data.corrections.slice(-500);
    try { root.localStorage.setItem(STORE_KEY, JSON.stringify(data)); return true; }
    catch (_) { return false; }
  }
  async function loadOnnxModel(path) {
    if (!root.ort || !root.ort.InferenceSession) {
      return { ready: false, reason: "ONNX Runtime غير موجود محلياً. شغّل أداة تجهيز المكتبات أولاً." };
    }
    try {
      if (root.ort.env && root.ort.env.wasm) root.ort.env.wasm.wasmPaths = "./vendor/";
      const session = await root.ort.InferenceSession.create(path || "./models/arabic-format.onnx", { executionProviders: ["wasm"] });
      root.OfflineIntelligence.model = session;
      return { ready: true, inputs: session.inputNames, outputs: session.outputNames };
    } catch (error) {
      return { ready: false, reason: String(error && error.message || error) };
    }
  }
  root.OfflineIntelligence = {
    version: "1.0.0",
    model: null,
    analyze,
    classifyLine,
    rememberCorrection,
    loadOnnxModel,
    getLearningStats() { const d = readLearning(); return { corrections: d.corrections.length }; },
    getRuntimeStatus() {
      return { offlineEngine: true, onnxRuntime: !!(root.ort && root.ort.InferenceSession), generativeModel: !!this.model };
    }
  };
})(window);
