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
  const semanticRules = [
    { type: "definition", re: /^(?:يقصد بـ|يعرف(?:\s+)?|التعريف|هو عبارة عن|هي عبارة عن|يعني أن)\s*/i, weight: 0.9 },
    { type: "objective", re: /^(?:الهدف من|تهدف(?: هذه| هذه الوثيقة)?|الأهداف|الغرض من|يسعى هذا)(?:\s|$|[:：])/i, weight: 0.86 },
    { type: "procedure", re: /^(?:إجراءات|خطوات|آلية العمل|طريقة التنفيذ|يتم(?:\s+)?(?:أولاً|ثانياً)|مرحلة)(?:\s|$|[:：])/i, weight: 0.85 },
    { type: "warning", re: /^(?:تحذير|تنبيه|ملاحظة هامة|هام جداً|يرجى الانتباه|يحظر|ممنوع)\s*[:：-]?/i, weight: 0.94 },
    { type: "conclusion", re: /^(?:الخلاصة|الاستنتاجات|وفي الختام|ختاماً|نخلص إلى)(?:\s|$|[:：])/i, weight: 0.88 },
    { type: "recommendation", re: /^(?:التوصيات|يوصى بـ|نوصي بـ|من الأفضل|ينبغي)(?:\s|$|[:：])/i, weight: 0.84 },
    { type: "question", re: /^(?:سؤال|السؤال|س\s*[:：]|لماذا|كيف|ما هو|ما هي)(?:\s|$|[:：])/i, weight: 0.86 },
    { type: "reference", re: /^(?:المراجع|المصادر|المصدر|References|Sources)\s*[:：]?$/i, weight: 0.96 },
    { type: "signature", re: /^(?:وتفضلوا بقبول|مع خالص التحية|التوقيع|الاسم\s*[:：]|يعتمد|رئيس القسم|مدير)(?:\s|$|[:：])/i, weight: 0.8 },
    { type: "causal", re: /^(?:لأن|بسبب|نتيجة ل|نظراً ل|حيث إن|مما يؤدي إلى|يرجع ذلك إلى)(?:\s|$|[:：])/i, weight: 0.86 },
    { type: "condition", re: /^(?:إذا|في حال|بشرط|شريطة أن|ما لم|على أن)(?:\s|$|[:：])/i, weight: 0.84 },
    { type: "obligation", re: /^(?:يجب على|يلتزم|يتعين على|يتوجب على|من الواجب)(?:\s|$|[:：])/i, weight: 0.88 },
    { type: "evidence", re: /^(?:الدليل على|يتضح من|تشير البيانات|وفقاً للبيانات|استناداً إلى|بالرجوع إلى)(?:\s|$|[:：])/i, weight: 0.83 },
    { type: "example", re: /^(?:مثال|على سبيل المثال|ومن أمثلة ذلك|مثلاً)(?:\s|$|[:：])/i, weight: 0.88 },
    { type: "comparison", re: /^(?:بالمقارنة|على النقيض|في المقابل|بينما|أما بالنسبة إلى)(?:\s|$|[:：])/i, weight: 0.82 },
    { type: "result", re: /^(?:وبالتالي|لذلك|ومن ثم|وعليه|مما سبق)(?:\s|$|[:：])/i, weight: 0.84 },
    { type: "action", re: /^(?:على الإدارة|يرجى من|يرجى اتخاذ|يتخذ الإجراء|يتم اتخاذ)(?:\s|$|[:：])/i, weight: 0.82 }
  ];
  const domainLexicons = {
    academic: /جامعة|كلية|طالب|طلاب|مقرر|دراسي|امتحان|درجات|تخرج|قيد|فرقة|قسم/i,
    administrative: /إدارة|إداري|خطاب|قرار|محضر|صادر|وارد|مرفقات|اعتماد|تعميم/i,
    legal: /قانون|مادة|لائحة|طرف|التزام|جزاء|مسؤولية|عقد|بند|محكمة/i,
    financial: /مبلغ|جنيه|ريال|ميزانية|مصروفات|سداد|فاتورة|ضريبة|إجمالي|نسبة/i,
    technical: /نظام|برنامج|بيانات|خادم|شبكة|تقنية|ملف|قاعدة|تشغيل|واجهة/i,
    scientific: /منهجية|عينة|نتائج|تحليل|فرضية|تجربة|بحث|دراسة|قياس|جدول/i
  };
  function semanticType(line, index, all) {
    const t = normalize(line);
    if (!t) return { type: "empty", confidence: 1, signals: [] };
    for (const rule of semanticRules) if (rule.re.test(t)) return { type: rule.type, confidence: rule.weight, signals: [rule.type] };
    if (patterns.numbered.test(t)) return { type: "numbered-list", confidence: 0.99, signals: ["explicit-number"] };
    if (patterns.bullet.test(t)) return { type: "bullet-list", confidence: 0.99, signals: ["explicit-bullet"] };
    if (/^(?:الباب|الفصل|القسم|المادة|المبحث|الجزء)\s*\S+/i.test(t)) return { type: "heading", confidence: 0.96, signals: ["structural-keyword"] };
    if (/^[\d٠-٩۰-۹.,،٪%\s/-]+$/.test(t)) return { type: "numeric", confidence: 0.98, signals: ["numeric-only"] };
    if (/^(?:جدول|شكل|رسم بياني|الصورة)\s*\(?\s*[\d٠-٩]+/i.test(t)) return { type: "caption", confidence: 0.88, signals: ["caption-prefix"] };
    if (t.length < 100 && /:$/.test(t)) return { type: "heading", confidence: 0.76, signals: ["terminal-colon"] };
    if (t.length < 75 && /^[\u0600-\u06FF\w][^.!؟]{2,}$/.test(t) && all && all[index + 1] && String(all[index + 1]).trim().length > 100) {
      return { type: "heading", confidence: 0.63, signals: ["short-line-before-long-paragraph"] };
    }
    if (/[؟?]$/.test(t)) return { type: "question", confidence: 0.72, signals: ["question-mark"] };
    if (/\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4})\b/.test(t)) return { type: "date-or-record", confidence: 0.72, signals: ["date-pattern"] };
    return { type: "paragraph", confidence: 0.68, signals: ["default-prose"] };
  }
  function detectDocumentType(source) {
    const types = Object.entries(domainLexicons).map(([name, re]) => ({ name, score: (String(source).match(new RegExp(re.source, "gi")) || []).length }));
    types.sort((a, b) => b.score - a.score);
    return types[0] && types[0].score ? { type: types[0].name, score: types[0].score, confidence: clamp(types[0].score / Math.max(5, String(source).split(/\s+/).length / 35), 0.2, 0.95) } : { type: "general", score: 0, confidence: 0.45 };
  }
  const discourseMarkers = [
    { relation: "cause", re: /(?:لأن|بسبب|نتيجة ل|نظراً ل|حيث إن|مما يؤدي إلى)/ },
    { relation: "condition", re: /(?:إذا|في حال|بشرط|شريطة أن|ما لم)/ },
    { relation: "contrast", re: /(?:لكن|غير أن|على النقيض|في المقابل|بينما)/ },
    { relation: "sequence", re: /(?:أولاً|ثانياً|ثالثاً|بعد ذلك|ثم|لاحقاً|أخيراً)/ },
    { relation: "inference", re: /(?:وبالتالي|لذلك|ومن ثم|وعليه|نستنتج)/ },
    { relation: "evidence", re: /(?:وفقاً لـ|استناداً إلى|يتضح من|تشير البيانات|بالرجوع إلى)/ },
    { relation: "example", re: /(?:على سبيل المثال|مثال|مثلاً|ومن أمثلة ذلك)/ }
  ];
  function detectDiscourseRelation(text) {
    const t = normalize(text);
    for (const item of discourseMarkers) if (item.re.test(t)) return item.relation;
    return "neutral";
  }
  function detectParagraphRole(text, index, all) {
    const t = normalize(text);
    if (!t) return "separator";
    const first = semanticType(t, index, all || []);
    if (first.confidence >= 0.78 && first.type !== "paragraph") return first.type;
    const relation = detectDiscourseRelation(t);
    if (relation !== "neutral") return relation;
    if (t.length > 260 && /[.!؟]/.test(t)) return "explanatory";
    if (t.length < 90 && /[:：]$/.test(t)) return "subheading";
    return "body";
  }
  function detectHeadingLevel(text) {
    const t = normalize(text);
    const numbered = t.match(/^([0-9٠-٩۰-۹]+(?:[.、-][0-9٠-٩۰-۹]+)*)/);
    if (numbered) return Math.min(4, numbered[1].split(/[.、-]/).length);
    if (/^(?:الباب|الجزء)(?:\s|$)/.test(t)) return 1;
    if (/^(?:الفصل|القسم|المبحث)(?:\s|$)/.test(t)) return 2;
    if (/^(?:المطلب|الفرع|المحور)(?:\s|$)/.test(t)) return 3;
    return 2;
  }
  function analyzeParagraphs(lines, blocks) {
    const groups = [];
    let current = [];
    lines.forEach((line, index) => {
      if (!String(line).trim()) {
        if (current.length) { groups.push(current); current = []; }
      } else current.push(index);
    });
    if (current.length) groups.push(current);
    return groups.map((indexes, groupIndex) => {
      const text = indexes.map(i => lines[i]).join(" ");
      const types = indexes.map(i => blocks[i].type);
      const role = detectParagraphRole(text, indexes[0], lines);
      return { index: groupIndex, lineIndexes: indexes, role, relation: detectDiscourseRelation(text),
        sentenceCount: (text.match(/[.!؟]+/g) || []).length || 1,
        headingLevel: types.includes("heading") ? detectHeadingLevel(text) : null,
        wordCount: text.split(/\s+/).filter(Boolean).length };
    });
  }
  function analyze(source) {
    const lines = String(source || "").split(/\r?\n/);
    const counts = Object.create(null);
    const blocks = lines.map((line, index) => {
      const semantic = semanticType(line, index, lines);
      const basic = classifyLine(line);
      const type = semantic.confidence >= 0.72 ? semantic.type : basic;
      counts[type] = (counts[type] || 0) + 1;
      return { index, text: line, type, confidence: semantic.confidence, signals: semantic.signals };
    });
    const documentType = detectDocumentType(source);
    const words = String(source || "").trim().split(/\s+/).filter(Boolean).length;
    const headingCount = (counts.heading || 0) + (counts.title || 0);
    const density = words ? clamp(Math.round((headingCount + (counts["numbered-list"] || 0) + (counts["bullet-list"] || 0)) / Math.max(1, lines.length) * 100), 0, 100) : 0;
    return {
      lines: lines.length, words, paragraphs: counts.paragraph || 0, headings: headingCount,
      lists: (counts["numbered-list"] || 0) + (counts["bullet-list"] || 0), notices: (counts.warning || 0) + (counts.notice || 0),
      questions: counts.question || 0, categories: counts, blocks, paragraphsDetail, documentType,
      language: /[\u0600-\u06FF]/.test(source) ? "ar" : "und", structureDensity: density,
      confidence: clamp(blocks.reduce((n, b) => n + b.confidence, 0) / Math.max(1, blocks.length), 0.4, 0.98)
    };
  }
  function inferLayout(source) {
    const result = analyze(source);
    const recommendations = [];
    if (result.headings > 1) recommendations.push("hierarchical-headings");
    if (result.lists > 0) recommendations.push("consistent-lists");
    if ((result.categories.numeric || 0) > 2) recommendations.push("numeric-alignment");
    if ((result.categories.warning || 0) + (result.categories.notice || 0) > 0) recommendations.push("warning-callouts");
    if ((result.categories.reference || 0) > 0) recommendations.push("reference-section");
    if ((result.categories.objective || 0) + (result.categories.conclusion || 0) + (result.categories.recommendation || 0) > 0) recommendations.push("report-structure");
    if ((result.categories.objective || 0) + (result.categories.conclusion || 0) + (result.categories.recommendation || 0) > 0) recommendations.push("report-structure");
    if (result.documentType.type === "academic") recommendations.push("academic-report-layout");
    if (result.documentType.type === "administrative") recommendations.push("official-memo-layout");
    if (result.documentType.type === "financial") recommendations.push("financial-data-layout");
    return { ...result, recommendations };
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
    version: "1.2.0",
    model: null,
    analyze,
    inferLayout,
    classifyLine,
    semanticType,
    rememberCorrection,
    loadOnnxModel,
    getLearningStats() { const d = readLearning(); return { corrections: d.corrections.length }; },
    getRuntimeStatus() {
      return { offlineEngine: true, onnxRuntime: !!(root.ort && root.ort.InferenceSession), generativeModel: !!this.model };
    }
  };
})(window);
