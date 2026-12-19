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
  // Tiny trainable neural classifier: trained only from the user's local corrections.
  const NEURAL_KEY = "formatting.offline.neural.v1";
  const neuralLabels = ["heading","paragraph","definition","objective","procedure","warning","conclusion","recommendation","question","reference","signature","causal","condition","obligation","evidence","example","comparison","result","action","numbered-list","bullet-list","numeric","caption"];
  function neuralFeatures(value) {
    const t = normalize(value).toLowerCase();
    const f = new Array(32).fill(0);
    const tokens = t.split(/\s+/).filter(Boolean);
    f[0] = Math.min(t.length / 500, 1); f[1] = Math.min(tokens.length / 80, 1);
    f[2] = /[؟?]/.test(t) ? 1 : 0; f[3] = /[:：]$/.test(t) ? 1 : 0;
    f[4] = /[٠-٩0-9]/.test(t) ? 1 : 0; f[5] = /[•▪◦]/.test(t) ? 1 : 0;
    f[6] = /^(?:الباب|الفصل|القسم|المبحث|المطلب|المادة)/.test(t) ? 1 : 0;
    f[7] = /^(?:تعريف|يقصد|يعرف)/.test(t) ? 1 : 0;
    f[8] = /^(?:الهدف|تهدف|الغرض)/.test(t) ? 1 : 0;
    f[9] = /^(?:خطوات|إجراءات|آلية)/.test(t) ? 1 : 0;
    f[10] = /^(?:تنبيه|تحذير|ملاحظة|هام)/.test(t) ? 1 : 0;
    f[11] = /^(?:الخلاصة|ختاماً|نخلص)/.test(t) ? 1 : 0;
    f[12] = /^(?:التوصيات|يوصى|نوصي|ينبغي)/.test(t) ? 1 : 0;
    f[13] = /^(?:المراجع|المصادر)/.test(t) ? 1 : 0;
    f[14] = /^(?:لأن|بسبب|نتيجة)/.test(t) ? 1 : 0;
    f[15] = /^(?:إذا|في حال|بشرط)/.test(t) ? 1 : 0;
    f[16] = /^(?:يجب|يلتزم|يتعين)/.test(t) ? 1 : 0;
    f[17] = /^(?:وفقاً|استناداً|يتضح)/.test(t) ? 1 : 0;
    f[18] = /^(?:مثال|على سبيل المثال)/.test(t) ? 1 : 0;
    f[19] = /^(?:بالمقارنة|في المقابل|بينما)/.test(t) ? 1 : 0;
    f[20] = /^(?:وبالتالي|لذلك|ومن ثم)/.test(t) ? 1 : 0;
    f[21] = /^(?:يرجى|على الإدارة|يتم اتخاذ)/.test(t) ? 1 : 0;
    f[22] = /^(?:[٠-٩0-9]+[.)、-])/.test(t) ? 1 : 0;
    f[23] = /^[•▪◦*-]/.test(t) ? 1 : 0;
    f[24] = /جدول|شكل|رسم بياني/.test(t) ? 1 : 0;
    f[25] = /[\u0600-\u06FF]/.test(t) ? 1 : 0;
    f[26] = /[.!؟]{2,}/.test(t) ? 1 : 0;
    f[27] = tokens.length ? Math.min(tokens.filter(x => x.length > 8).length / tokens.length, 1) : 0;
    f[28] = /،/.test(t) ? 1 : 0; f[29] = /؛/.test(t) ? 1 : 0;
    f[30] = /%|٪|جنيه|ريال/.test(t) ? 1 : 0; f[31] = /توقيع|يعتمد|مدير/.test(t) ? 1 : 0;
    return f;
  }
  // Curated Arabic starter corpus: supervised examples for the offline formatter classifier.
  // User corrections are merged with these examples and receive additional weight through repetition.
  const BUILTIN_TRAINING = [
    ["الباب الأول: الإطار العام للدراسة","heading"],["الفصل الثاني: الإجراءات التنفيذية","heading"],["المبحث الثالث: النتائج والتوصيات","heading"],
    ["يهدف هذا التقرير إلى توضيح الإجراءات الإدارية المتبعة","objective"],["الغرض من هذه الدراسة قياس مستوى الأداء","objective"],["تهدف الخطة إلى تحسين جودة الخدمات","objective"],
    ["يقصد بالمصطلح مجموعة القواعد المنظمة للعمل","definition"],["التعريف الإجرائي هو وصف قابل للقياس","definition"],["تعرف الجودة بأنها مطابقة النتائج للمعايير","definition"],
    ["تتناول هذه الفقرة الموضوع بصورة عامة وتشرح خلفيته","paragraph"],["وتشير البيانات إلى وجود عدة عوامل مؤثرة في النتائج","paragraph"],["كما يتضح من العرض السابق ارتباط هذه العناصر ببعضها","paragraph"],
    ["أولاً: استلام الطلب ومراجعة المستندات","numbered-list"],["٢- اعتماد البيانات من الموظف المختص","numbered-list"],["3) إرسال النتيجة إلى الإدارة المعنية","numbered-list"],
    ["• مراجعة الطلبات المقدمة","bullet-list"],["▪ إرفاق المستندات المطلوبة","bullet-list"],["◦ متابعة حالة المعاملة","bullet-list"],
    ["تنبيه: يجب التأكد من صحة البيانات قبل الاعتماد","warning"],["تحذير: يمنع تعديل السجل بعد إغلاق الدورة","warning"],["ملاحظة هامة: يرجى الاحتفاظ بنسخة من المستند","warning"],
    ["تتمثل الإجراءات في استلام الطلب ثم فحصه واعتماده","procedure"],["آلية التنفيذ تبدأ بمراجعة البيانات ثم تسجيل القرار","procedure"],["خطوات العمل هي الفحص والتدقيق ثم إصدار النتيجة","procedure"],
    ["نخلص مما سبق إلى أن النظام حقق أهدافه الأساسية","conclusion"],["وفي الختام تؤكد النتائج أهمية تطوير الإجراءات","conclusion"],["الخلاصة أن البيانات تحتاج إلى مراجعة دورية","conclusion"],
    ["نوصي بتحديث قاعدة البيانات بصورة منتظمة","recommendation"],["يوصى بتوحيد نماذج العمل بين الإدارات","recommendation"],["ينبغي مراجعة التقارير قبل اعتمادها","recommendation"],
    ["هل تم استكمال جميع المستندات المطلوبة؟","question"],["ما أسباب انخفاض نسبة الإنجاز؟","question"],["متى يتم إعلان النتيجة النهائية؟","question"],
    ["المراجع والمصادر","reference"],["المصدر: التقرير السنوي للكلية","reference"],["قائمة المراجع العلمية والإدارية","reference"],
    ["يعتمد، عميد الكلية","signature"],["التوقيع: مدير الإدارة المختصة","signature"],["رئيس القسم: الاسم والتوقيع","signature"],
    ["انخفضت النتيجة بسبب تأخر استكمال البيانات","causal"],["يرجع ذلك إلى زيادة عدد الطلبات","causal"],["نتج عن المراجعة تصحيح بعض السجلات","causal"],
    ["إذا استوفى الطالب الشروط يتم اعتماد الطلب","condition"],["في حال عدم اكتمال المستندات يعاد الطلب","condition"],["يشترط لقبول الطلب تقديم أصل المستند","condition"],
    ["يجب على الموظف مراجعة البيانات قبل الحفظ","obligation"],["يلتزم مقدم الطلب بصحة المعلومات المقدمة","obligation"],["يتعين اعتماد القرار من السلطة المختصة","obligation"],
    ["وفقاً للائحة المعتمدة في العام الجامعي الحالي","evidence"],["استناداً إلى محضر مجلس الكلية","evidence"],["تشير النتائج المسجلة إلى تحسن الأداء","evidence"],
    ["مثال: تقديم طلب استخراج بيان حالة","example"],["على سبيل المثال يمكن استخدام النموذج الإلكتروني","example"],["ومن أمثلة ذلك مراجعة ملفات الطلاب","example"],
    ["بالمقارنة مع العام السابق ارتفعت نسبة النجاح","comparison"],["في المقابل انخفضت مدة تنفيذ المعاملة","comparison"],["بينما زادت الطلبات تراجع متوسط زمن الإنجاز","comparison"],
    ["وبالتالي يتم اعتماد النتيجة بعد المراجعة","result"],["لذلك ترتب على القرار تحديث حالة الطالب","result"],["ومن ثم أصبحت الإجراءات أكثر وضوحاً","result"],
    ["يرجى إرسال المستندات إلى الإدارة المختصة","action"],["على الإدارة اتخاذ اللازم نحو تنفيذ القرار","action"],["يتم اتخاذ إجراءات التصحيح فور اكتشاف الخطأ","action"],
    ["١٢٥٠","numeric"],["2026/2027","numeric"],["35%","numeric"],
    ["شكل (1): الهيكل التنظيمي للإدارة","caption"],["جدول رقم ٢: بيان أعداد الطلاب","caption"],["رسم بياني يوضح تطور النتائج","caption"],
    ["تقرير سنوي عن إنجازات الكلية خلال العام الجامعي","heading"],["ملخص تنفيذي لأبرز مؤشرات الأداء والنتائج","heading"],["تحليل الوضع الراهن والتحديات المؤسسية","heading"],
    ["بلغ إجمالي الطلبات التي تم إنجازها خلال الفترة ١٢٥٠ طلباً","paragraph"],["أظهرت نتائج الاستبيان ارتفاع مستوى رضا المستفيدين","paragraph"],["تم تنفيذ الخطة وفق الجدول الزمني المعتمد","paragraph"],
    ["تتمثل مشكلة الدراسة في قياس أثر التحول الرقمي على جودة الخدمة","objective"],["يهدف التقرير إلى تقييم كفاءة الأداء التشغيلي","objective"],["تسعى المبادرة إلى خفض زمن إنجاز المعاملات","objective"],
    ["اعتمدت الدراسة على المنهج الوصفي وتحليل البيانات","procedure"],["تم جمع البيانات من السجلات الرسمية ومراجعتها","procedure"],["جرى احتساب المؤشرات وفق منهجية موحدة","procedure"],
    ["سجلت الإدارة نسبة إنجاز بلغت ٩٢٪ خلال الربع الأخير","numeric"],["بلغت التكلفة الإجمالية ٢٥٠ ألف جنيه","numeric"],["معدل التغير السنوي: ١٥٪","numeric"],
    ["توصي اللجنة بتحديث آلية المتابعة ورفع تقارير شهرية","recommendation"],["يوصى بتخصيص موارد إضافية لمعالجة التأخير","recommendation"],["ينبغي ربط مؤشرات الأداء بالأهداف الاستراتيجية","recommendation"],
    ["خلص التقرير إلى تحسن مستوى الالتزام بالإجراءات","conclusion"],["أثبت التحليل وجود علاقة بين التدريب وتحسن الإنتاجية","conclusion"],["تؤكد النتائج الحاجة إلى تطوير نظام المتابعة","conclusion"],
    ["محضر اجتماع لجنة تطوير الأداء المنعقد اليوم","heading"],["تم الاتفاق على مراجعة الخطة في الاجتماع القادم","paragraph"],["القرار: تكليف الإدارة المختصة بتنفيذ التوصيات","action"],
    ["تقرير مالي يوضح الإيرادات والمصروفات الفعلية","heading"],["بلغت الإيرادات المحققة ٧٥٠ ألف جنيه","numeric"],["يوضح الجدول مقارنة الموازنة التقديرية بالمصروفات الفعلية","caption"],
    ["تقرير فني عن حالة البنية التحتية ونظم التشغيل","heading"],["تم فحص الخوادم وتسجيل الملاحظات الفنية","procedure"],["يوصى بتحديث النسخ الاحتياطية بصورة دورية","recommendation"],
    ["دراسة حالة حول أسباب تعثر تنفيذ المشروع","heading"],["تتمثل المخاطر الرئيسية في نقص الموارد وتأخر التوريد","warning"],["تم اقتراح خطة لمعالجة المخاطر ومتابعة التنفيذ","procedure"],
    ["جدول (٣): مقارنة الأداء بين الإدارات","caption"],["شكل رقم ٤: تطور عدد المعاملات المنجزة","caption"],["المرفقات: بيان تفصيلي بالمؤشرات والنتائج","reference"],
    ["تقرير متابعة تنفيذ الخطة التشغيلية","heading"],["نسبة الإنجاز الفعلية مقارنة بالمستهدف","paragraph"],["الإجراء التصحيحي المقترح لمعالجة الانحراف","recommendation"],
    ["تقرير بحثي يتناول أثر المتغيرات على النتائج","heading"],["تم اختبار الفرضية باستخدام البيانات المتاحة","procedure"],["تتفق هذه النتيجة مع ما توصلت إليه الدراسات السابقة","evidence"],
    ["تقرير موارد بشرية عن التدريب وتقييم العاملين","heading"],["شارك في البرنامج التدريبي ٨٥ موظفاً","numeric"],["أوصت الإدارة بإعداد خطة تدريب سنوية","recommendation"],
    ["تقرير جودة عن حالات عدم المطابقة والإجراءات التصحيحية","heading"],["تم رصد ثلاث حالات عدم مطابقة خلال المراجعة","numeric"],["يجب إغلاق الملاحظات قبل موعد التدقيق القادم","obligation"],
    ["تقرير مشروع: نطاق العمل والجدول الزمني والمخرجات","heading"],["تأخر تسليم المرحلة الثانية بسبب اعتماد المورد","causal"],["تم تحديث الجدول الزمني وإعادة توزيع المهام","action"],
    ["التوصيات التنفيذية ذات الأولوية","heading"],["المخاطر والمعوقات التي تؤثر على تحقيق المستهدفات","heading"],["المؤشرات الرئيسية لقياس مستوى الأداء","heading"]
  ];
  function getTrainingCorpus(userSamples) {
    const curated = BUILTIN_TRAINING.map(([key, preferredType]) => ({ key, preferredType, source: "builtin" }));
    const corrections = (userSamples || []).filter(x => neuralLabels.includes(x.preferredType))
      .map(x => ({ key: x.key, preferredType: x.preferredType, source: "user" }));
    // Give explicit user corrections three training presentations to prioritize personal feedback.
    return curated.concat(corrections.flatMap(x => [x, x, x]));
  }
  function neuralRandom(seed) {
    let x = seed >>> 0;
    return () => { x = (1664525 * x + 1013904223) >>> 0; return (x / 4294967296 - 0.5) * 0.18; };
  }
  function createNeuralModel(inputSize, hiddenSize, outputSize, seedOffset) {
    const rand = neuralRandom(73129 + outputSize * 17 + (seedOffset || 0));
    return { inputSize, hiddenSize, outputSize,
      w1: Array.from({length:hiddenSize},()=>Array.from({length:inputSize},rand)), b1:Array(hiddenSize).fill(0),
      w2: Array.from({length:outputSize},()=>Array.from({length:hiddenSize},rand)), b2:Array(outputSize).fill(0) };
  }
  const sigmoid = x => 1 / (1 + Math.exp(-clamp(x, -30, 30)));
  function neuralForward(model, x) {
    const hidden = model.w1.map((row,i)=>sigmoid(row.reduce((sum,w,j)=>sum+w*x[j],model.b1[i])));
    const logits = model.w2.map((row,i)=>row.reduce((sum,w,j)=>sum+w*hidden[j],model.b2[i]));
    const max = Math.max(...logits), exps = logits.map(v=>Math.exp(v-max)), total=exps.reduce((a,b)=>a+b,0);
    return { hidden, probs: exps.map(v=>v/total) };
  }
  function trainNeuralModel(samples, labels, epochs, seedOffset) {
    const model = createNeuralModel(32, 20, labels.length, seedOffset), rate = 0.12;
    for (let epoch=0; epoch<epochs; epoch++) for (const sample of samples) {
      const x=neuralFeatures(sample.key), target=labels.indexOf(sample.preferredType);
      if(target<0) continue;
      const pass=neuralForward(model,x), delta2=pass.probs.map((p,i)=>p-(i===target?1:0));
      const delta1=model.b1.map((_,j)=>pass.hidden[j]*(1-pass.hidden[j])*model.w2.reduce((sum,row,i)=>sum+row[j]*delta2[i],0));
      for(let i=0;i<labels.length;i++){ for(let j=0;j<20;j++) model.w2[i][j]-=rate*delta2[i]*pass.hidden[j]; model.b2[i]-=rate*delta2[i]; }
      for(let j=0;j<20;j++){ for(let k=0;k<32;k++) model.w1[j][k]-=rate*delta1[j]*x[k]; model.b1[j]-=rate*delta1[j]; }
    }
    return model;
  }
  function readNeuralModel() {
    try { return JSON.parse(root.localStorage.getItem(NEURAL_KEY)||"null"); } catch (_) { return null; }
  }
  let neuralCache = null;
  function getNeuralState() {
    if (neuralCache) return neuralCache;
    const data=readLearning(), corrections=(data.corrections||[]).filter(x=>neuralLabels.includes(x.preferredType));
    const samples=getTrainingCorpus(corrections);
    const labels=neuralLabels.slice();
    const signature=samples.map(x=>x.key+"::"+x.preferredType).join("|");
    let model=readNeuralModel();
    if(!Array.isArray(model)||!model.length||model[0].signature!==signature||model[0].labels.join("|")!==labels.join("|")) {
      model=[0,1,2].map(seed=>{ const m=trainNeuralModel(samples,labels,70,seed*7919); m.labels=labels; m.sampleCount=samples.length; m.userCorrections=corrections.length; m.signature=signature; return m; });
      try { root.localStorage.setItem(NEURAL_KEY,JSON.stringify(model)); } catch (_) {}
    }
    return (neuralCache={ready:true,samples:samples.length,labels:labels.length,userCorrections:corrections.length,model});
  }
  function neuralPredict(text) {
    const state=getNeuralState();
    if(!state.ready) return {ready:false};
    const models=Array.isArray(state.model)?state.model:[state.model];
    const passes=models.map(model=>neuralForward(model,neuralFeatures(text)).probs);
    const probs=passes[0].map((_,i)=>passes.reduce((sum,p)=>sum+p[i],0)/passes.length);
    const best=probs.indexOf(Math.max(...probs));
    return {ready:true,type:state.model[0].labels[best],confidence:probs[best],ensembleSize:models.length,trainingSamples:state.samples,userCorrections:state.userCorrections||0};
  }
  // Document-level contextual reasoning: interpret each block using its neighbors and section structure.
  function contextualizeBlocks(lines, blocks) {
    const headingStack = [];
    let activeList = null;
    return blocks.map((block, index) => {
      const text = normalize(lines[index]);
      const previous = blocks[index - 1] || null;
      const next = blocks[index + 1] || null;
      const nextText = normalize(lines[index + 1] || "");
      let contextualType = block.type;
      let contextualConfidence = block.confidence;
      const signals = (block.signals || []).slice();
      const shortStandalone = text.length > 2 && text.length <= 85 && !/[.!؟؛،]$/.test(text);
      const hasFollowingBody = !!nextText && nextText.length >= 90 && next.type !== "heading";
      const explicitHeading = /^(?:الباب|الفصل|القسم|المبحث|المطلب|الفرع|المحور|المادة|تمهيد|مقدمة|خاتمة|النتائج|التوصيات)\b/.test(text);
      if (text && (explicitHeading || (shortStandalone && hasFollowingBody && (!previous || previous.type === "empty" || previous.type === "paragraph" || previous.type === "heading")))) {
        if (!block.neuralUsed || block.neuralConfidence < 0.82 || explicitHeading) {
          contextualType = "heading";
          contextualConfidence = explicitHeading ? 0.97 : Math.max(contextualConfidence, 0.79);
          signals.push(explicitHeading ? "document-structure-keyword" : "heading-supported-by-following-paragraph");
        }
      }
      if (contextualType === "heading") {
        const level = detectHeadingLevel(text);
        headingStack.length = Math.max(0, level - 1);
        headingStack[level - 1] = text;
        headingStack.length = level;
        activeList = null;
      }
      const numbered = /^(?:[٠-٩۰-۹0-9]+)[.)、-]/.test(text);
      const bullet = /^[•▪◦*-]\s*/.test(text);
      if (numbered || bullet) {
        const kind = numbered ? "numbered-list" : "bullet-list";
        if (activeList && activeList.kind === kind) activeList.count++;
        else activeList = { kind, count: 1, start: index };
        contextualType = kind;
        signals.push("neighboring-list-sequence");
      } else if (text && contextualType !== "heading" && contextualType !== "empty" && activeList && /^\\s{2,}\\S/.test(String(lines[index] || ""))) {
        // Preserve an indented wrapped line as part of the preceding list item.
        signals.push("list-context-continuation");
      } else if (text && contextualType !== "empty" && contextualType !== "heading" && !numbered && !bullet) {
        activeList = null;
      }
      const path = headingStack.filter(Boolean);
      return { ...block, type: contextualType, confidence: contextualConfidence,
        contextualType, contextualConfidence, context: { previousType: previous ? previous.type : null,
          nextType: next ? next.type : null, sectionPath: path, listGroup: activeList ? activeList.start : null }, signals };
    });
  }
  // Lightweight semantic-attention layer: hashed Arabic token vectors and local topic coherence.
  // It complements the supervised neural ensemble without changing or generating source text.
  const semanticStopWords = new Set(["من","في","على","إلى","عن","أن","إن","هو","هي","هذا","هذه","ذلك","تلك","تم","مع","و","أو","ثم","كما","قد","لا","ما","كل","بعد","قبل","بين","حتى","كان","تكون","يكون"]);
  function semanticVector(value) {
    const tokens = normalize(value).toLowerCase().match(/[\u0600-\u06FFa-z0-9]+/g) || [];
    const vector = new Array(64).fill(0);
    const useful = tokens.filter(token => token.length > 1 && !semanticStopWords.has(token));
    useful.forEach(token => {
      let hash = 2166136261;
      for (let i = 0; i < token.length; i++) hash = Math.imul(hash ^ token.charCodeAt(i), 16777619);
      const index = (hash >>> 0) % vector.length;
      vector[index] += 1 / Math.sqrt(token.length);
      // Character n-grams provide a tolerant signal for Arabic inflections and spelling variants.
      for (let n = 2; n <= 3; n++) for (let j = 0; j <= token.length - n; j++) {
        let gramHash = 0;
        for (let k = 0; k < n; k++) gramHash = (gramHash * 31 + token.charCodeAt(j + k)) >>> 0;
        vector[gramHash % vector.length] += 0.12 / n;
      }
    });
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
    return vector.map(value => value / norm);
  }
  function semanticCosine(a, b) {
    return a.reduce((sum, value, index) => sum + value * (b[index] || 0), 0);
  }
  function applySemanticAttention(lines, blocks) {
    const vectors = lines.map(line => semanticVector(line));
    const documentVector = new Array(64).fill(0);
    vectors.forEach(vector => vector.forEach((value, index) => { documentVector[index] += value; }));
    const documentNorm = Math.sqrt(documentVector.reduce((sum, value) => sum + value * value, 0)) || 1;
    for (let i = 0; i < documentVector.length; i++) documentVector[i] /= documentNorm;
    let coherent = 0, evaluated = 0;
    const enriched = blocks.map((block, index) => {
      if (!String(lines[index] || "").trim() || block.type === "empty") return { ...block, semanticAttention: null };
      const previous = index > 0 ? blocks[index - 1] : null;
      const next = index + 1 < blocks.length ? blocks[index + 1] : null;
      const prevScore = previous && previous.type !== "empty" ? semanticCosine(vectors[index], vectors[index - 1]) : 0;
      const nextScore = next && next.type !== "empty" ? semanticCosine(vectors[index], vectors[index + 1]) : 0;
      const topicScore = semanticCosine(vectors[index], documentVector);
      const neighborCount = (previous && previous.type !== "empty" ? 1 : 0) + (next && next.type !== "empty" ? 1 : 0);
      const localCoherence = neighborCount ? (prevScore + nextScore) / neighborCount : topicScore;
      const attention = clamp(localCoherence * 0.72 + topicScore * 0.28, 0, 1);
      evaluated++;
      coherent += attention;
      const semanticSignals = [];
      if (prevScore >= 0.22) semanticSignals.push("semantic-link-previous");
      if (nextScore >= 0.22) semanticSignals.push("semantic-link-next");
      if (topicScore >= 0.28) semanticSignals.push("document-topic-alignment");
      return { ...block, semanticAttention: { previous: Number(prevScore.toFixed(3)), next: Number(nextScore.toFixed(3)),
        topic: Number(topicScore.toFixed(3)), coherence: Number(attention.toFixed(3)) },
        signals: (block.signals || []).concat(semanticSignals) };
    });
    return { blocks: enriched, coherence: evaluated ? Number((coherent / evaluated).toFixed(3)) : 0, evaluated };
  }
  // Report-domain attention: identify the report family and reinterpret sections in that domain.
  const reportProfiles = {
    academic: /جامعة|كلية|طالب|مقرر|دراسي|امتحان|تخرج|بحث|دراسة|فرضية|عينة/g,
    administrative: /إدارة|قرار|خطاب|محضر|معاملة|إجراء|اعتماد|تعميم|مرفقات/g,
    financial: /ميزانية|إيرادات|مصروفات|مبلغ|جنيه|تكلفة|موازنة|سداد|فاتورة|ربحية/g,
    technical: /نظام|خادم|شبكة|برنامج|تشغيل|تقني|صيانة|أمن معلومات|قاعدة بيانات/g,
    performance: /مؤشر|إنجاز|مستهدف|أداء|إنتاجية|كفاءة|فعالية|نسبة|تقييم/g,
    project: /مشروع|مرحلة|نطاق العمل|جدول زمني|مخرج|مخاطر|توريد|تنفيذ/g,
    meeting: /اجتماع|محضر|جلسة|الحاضرون|جدول الأعمال|توصية اللجنة|قرار اللجنة/g,
    quality: /جودة|مطابقة|تدقيق|مراجعة|ملاحظة|تصحيح|عدم المطابقة|معيار/g,
    humanResources: /موظف|عاملين|موارد بشرية|تدريب|تعيين|حضور|انصراف|كفاءة العاملين/g,
    research: /منهجية|فرضية|متغير|عينة|استبيان|تحليل إحصائي|نتائج الدراسة|الدراسات السابقة/g
  };
  function detectReportProfile(source) {
    const text = normalize(source).toLowerCase();
    const scores = Object.entries(reportProfiles).map(([name, re]) => ({
      name, score: (text.match(new RegExp(re.source, "g")) || []).length
    })).sort((a, b) => b.score - a.score);
    const best = scores[0] || { name: "general", score: 0 };
    const total = scores.reduce((sum, item) => sum + item.score, 0);
    return { type: best.score ? best.name : "general", score: best.score,
      confidence: best.score ? Number(clamp(best.score / Math.max(3, total * 0.55), 0.25, 0.96).toFixed(3)) : 0.4,
      alternatives: scores.filter(x => x.score > 0).slice(0, 3).map(x => ({ type: x.name, score: x.score })) };
  }
  function inferReportSectionRole(line, profile) {
    const t = normalize(line);
    if (/^(?:الملخص التنفيذي|ملخص التقرير|الملخص)/.test(t)) return "executive-summary";
    if (/^(?:نطاق العمل|حدود الدراسة|نطاق التقرير)/.test(t)) return "scope";
    if (/^(?:المنهجية|منهجية العمل|مصادر البيانات|آلية القياس)/.test(t)) return "methodology";
    if (/^(?:الوضع الراهن|تحليل الوضع|التحليل|عرض النتائج|النتائج)/.test(t)) return "analysis";
    if (/^(?:المؤشرات|مؤشرات الأداء|النتائج الرقمية|البيانات المالية)/.test(t)) return "metrics";
    if (/^(?:المخاطر|التحديات|المعوقات|الملاحظات)/.test(t)) return "risks";
    if (/^(?:الإجراءات التصحيحية|خطة المعالجة|الإجراءات المتخذة)/.test(t)) return "corrective-actions";
    if (/^(?:التوصيات|التوصيات التنفيذية|خطة العمل)/.test(t)) return "recommendations";
    if (/^(?:النتيجة النهائية|الخلاصة|الاستنتاجات)/.test(t)) return "conclusion";
    if (profile === "meeting" && /^(?:الحاضرون|جدول الأعمال|التكليفات)/.test(t)) return "meeting-record";
    return "content";
  }
  function applyReportContext(lines, blocks, profile) {
    let currentRole = "opening";
    return blocks.map((block, index) => {
      const role = inferReportSectionRole(lines[index] || "", profile.type);
      if (role !== "content") currentRole = role;
      const contextSignals = [];
      if (role !== "content") contextSignals.push("report-section-" + role);
      if (profile.type !== "general" && profile.confidence >= 0.45) contextSignals.push("report-domain-" + profile.type);
      return { ...block, reportContext: { domain: profile.type, sectionRole: role, activeSectionRole: currentRole,
        domainConfidence: profile.confidence }, signals: (block.signals || []).concat(contextSignals) };
    });
  }
  function analyze(source) {
    const lines = String(source || "").split(/\r?\n/);
    let blocks = lines.map((line, index) => {
      const semantic = semanticType(line, index, lines);
      const neural = neuralPredict(line);
      const basic = classifyLine(line);
      const type = neural.ready && neural.confidence >= 0.72 ? neural.type : (semantic.confidence >= 0.72 ? semantic.type : basic);
      return { index, text: line, type, confidence: neural.ready && neural.confidence >= 0.72 ? neural.confidence : semantic.confidence,
        neuralConfidence: neural.ready ? neural.confidence : null, neuralUsed: !!(neural.ready && neural.confidence >= 0.72), signals: semantic.signals };
    });
    blocks = contextualizeBlocks(lines, blocks);
    const structuralLayer = root.DocumentStructureIntelligence ? root.DocumentStructureIntelligence.analyze(lines, blocks) : { blocks, summary: { counts: {}, listGroups: [], tableRows: 0, captions: 0, ideaBlocks: 0 } };
    blocks = structuralLayer.blocks;
    const semanticLayer = applySemanticAttention(lines, blocks);
    blocks = semanticLayer.blocks;
    const reportProfile = detectReportProfile(source);
    blocks = applyReportContext(lines, blocks, reportProfile);
    const reportVocabularyMatches = root.ReportVocabularyArabic
      ? root.ReportVocabularyArabic.findMatches(source, 120) : [];
    const reportVocabularyDomains = Object.create(null);
    reportVocabularyMatches.forEach(entry => { reportVocabularyDomains[entry.domain] = (reportVocabularyDomains[entry.domain] || 0) + 1; });
    const counts = Object.create(null);
    blocks.forEach(block => { counts[block.type] = (counts[block.type] || 0) + 1; });
    const paragraphsDetail = analyzeParagraphs(lines, blocks);
    const documentType = detectDocumentType(source);
    const words = String(source || "").trim().split(/\s+/).filter(Boolean).length;
    const headingCount = (counts.heading || 0) + (counts.title || 0);
    const density = words ? clamp(Math.round((headingCount + (counts["numbered-list"] || 0) + (counts["bullet-list"] || 0)) / Math.max(1, lines.length) * 100), 0, 100) : 0;
    return { lines: lines.length, words, paragraphs: counts.paragraph || 0, headings: headingCount,
      lists: (counts["numbered-list"] || 0) + (counts["bullet-list"] || 0), notices: (counts.warning || 0) + (counts.notice || 0),
      questions: counts.question || 0, categories: counts, blocks, paragraphsDetail, documentType, reportProfile,
      reportVocabulary: (() => { const matches = root.ReportVocabularyArabic ? root.ReportVocabularyArabic.findMatches(source, 120) : []; const domains = Object.create(null); matches.forEach(x => { domains[x.domain] = (domains[x.domain] || 0) + 1; }); return { count: root.ReportVocabularyArabic ? root.ReportVocabularyArabic.count : 0, matched: matches.length, matches, domains }; })(),
      documentStructure: structuralLayer.summary,
      semanticCoherence: semanticLayer.coherence, semanticEvaluated: semanticLayer.evaluated,
      language: /[\\u0600-\\u06FF]/.test(source) ? "ar" : "und", structureDensity: density,
      confidence: clamp(blocks.reduce((n, b) => n + b.confidence, 0) / Math.max(1, blocks.length), 0.4, 0.98) };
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
    if (result.reportProfile.type !== "general") recommendations.push("report-domain-" + result.reportProfile.type);
    if (result.reportProfile.type === "performance") recommendations.push("kpi-summary-and-trend-layout");
    if (result.reportProfile.type === "project") recommendations.push("project-milestones-and-risks-layout");
    if (result.reportProfile.type === "meeting") recommendations.push("meeting-decisions-and-actions-layout");
    if (result.reportProfile.type === "quality") recommendations.push("audit-findings-corrective-actions-layout");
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
    neuralCache = null;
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
    version: "2.0.0",
    model: null,
    analyze,
    inferLayout,
    classifyLine,
    semanticType,
    neuralFeatures,
    neuralPredict,
    getNeuralStatus() { const n=getNeuralState(); return {ready:n.ready,samples:n.samples,classes:n.labels,userCorrections:n.userCorrections||0,ensembleSize:n.ready&&Array.isArray(n.model)?n.model.length:0,trainedOn:"built-in Arabic examples + local user corrections",reason:n.reason||null}; },
    rememberCorrection,
    loadOnnxModel,
    getLearningStats() { const d = readLearning(); return { corrections: d.corrections.length, neural: (() => { const n = getNeuralState(); return { ready: n.ready, samples: n.samples, classes: n.labels }; })() }; },
    getRuntimeStatus() {
      return { offlineEngine: true, onnxRuntime: !!(root.ort && root.ort.InferenceSession), generativeModel: !!this.model };
    }
  };
})(window);
