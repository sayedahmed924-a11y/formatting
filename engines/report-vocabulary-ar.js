/* Offline Arabic report vocabulary: 5,000 domain-labelled report terms and expressions. */
(function(root){
"use strict";
const norm=s=>String(s||"").replace(/[\u064B-\u065F\u0670]/g,"").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي").replace(/ـ/g,"").toLowerCase().trim();
const groups=[
["academic",["الدراسة","البحث العلمي","الرسالة العلمية","الفرضية","العينة البحثية","المتغيرات","النتائج البحثية","المراجع العلمية","الإطار النظري","المنهج البحثي"]],
["administrative",["المعاملة الإدارية","القرار الإداري","المذكرة الإدارية","محضر الاجتماع","المراسلات الرسمية","الإجراءات الإدارية","سير العمل","التفويض الإداري","الاعتماد الإداري","الأرشفة"]],
["financial",["الموازنة التقديرية","الإيرادات","المصروفات","التكاليف التشغيلية","التدفقات النقدية","المستحقات المالية","التسويات المالية","الموقف المالي","المراجعة المالية","الانحراف المالي"]],
["technical",["البنية التحتية","الأنظمة التقنية","قواعد البيانات","أمن المعلومات","كفاءة التشغيل","الصيانة الدورية","الأداء التقني","النسخ الاحتياطي","الأعطال الفنية","خطة التطوير التقني"]],
["performance",["مؤشرات الأداء","معدل الإنجاز","الإنتاجية","جودة الخدمة","كفاءة الأداء","تحقيق المستهدفات","مستوى الالتزام","رضا المستفيدين","مقارنة النتائج","قياس الأثر"]],
["project",["نطاق المشروع","الجدول الزمني","مراحل التنفيذ","المخرجات","الموارد المتاحة","إدارة المخاطر","خطة التوريد","نسبة التقدم","المعالم الرئيسية","إغلاق المشروع"]],
["meeting",["جدول الأعمال","الحضور والغياب","المناقشات","قرارات اللجنة","التكليفات","محضر الجلسة","الموضوعات المطروحة","الإجراءات اللاحقة","المواعيد المحددة","متابعة القرارات"]],
["quality",["معايير الجودة","نتائج التدقيق","حالات عدم المطابقة","الملاحظات الرقابية","الإجراءات التصحيحية","الإجراءات الوقائية","تحليل الأسباب الجذرية","خطة التحسين","قياس الامتثال","إغلاق الملاحظات"]],
["human-resources",["القوى العاملة","الاحتياجات الوظيفية","خطة التدريب","تقييم العاملين","معدلات الحضور","توزيع المهام","الكفاءات المهنية","التطوير الوظيفي","عبء العمل","الرضا الوظيفي"]],
["general-reporting",["الملخص التنفيذي","خلفية التقرير","أهداف التقرير","نطاق التقرير","منهجية إعداد التقرير","مصادر المعلومات","تحليل البيانات","النتائج الرئيسية","التوصيات التنفيذية","الخلاصة النهائية"]]
];
const qualifiers=["الفعلي","التقديري","التفصيلي","الدوري","السنوي"];
const templates=["تحليل {q} {h}","تقييم {q} {h}","متابعة {q} {h}","قياس {q} {h}","مراجعة {q} {h}","تقرير عن {q} {h}","بيان {q} {h}","مقارنة {q} {h}","نتائج {q} {h}","خطة تحسين {q} {h}"];
const entries=[],seen=new Set();
for(const [domain,heads] of groups)for(const head of heads)for(const q of qualifiers)for(const pattern of templates){
const term=pattern.replace("{q}",q).replace("{h}",head),key=norm(term);
if(!seen.has(key)){seen.add(key);entries.push({term,domain,kind:"report-expression"});}
}
const words=[
["تقرير","general-reporting"],["ملخص","general-reporting"],["مقدمة","general-reporting"],["منهجية","general-reporting"],["تحليل","general-reporting"],["نتيجة","general-reporting"],["استنتاج","general-reporting"],["توصية","general-reporting"],["مؤشر","performance"],["مستهدف","performance"],["إنجاز","performance"],["انحراف","performance"],["موازنة","financial"],["إيراد","financial"],["مصروف","financial"],["تكلفة","financial"],["اعتماد","administrative"],["تكليف","administrative"],["محضر","meeting"],["قرار","administrative"],["فرضية","academic"],["عينة","academic"],["متغير","academic"],["مرجع","academic"],["صيانة","technical"],["تشغيل","technical"],["خادم","technical"],["شبكة","technical"],["مخاطر","project"],["مخرج","project"],["توريد","project"],["مرحلة","project"],["تدقيق","quality"],["مطابقة","quality"],["امتثال","quality"],["تصحيح","quality"],["موظف","human-resources"],["تدريب","human-resources"],["كفاءة","human-resources"],["حضور","human-resources"]];
for(const [term,domain] of words)entries.push({term,domain,kind:"report-word"});
function findMatches(source,limit=80){const text=norm(source),found=[],used=new Set();for(const e of entries){const k=norm(e.term);if(k.length>2&&text.includes(k)&&!used.has(k)){used.add(k);found.push(e);if(found.length>=limit)break;}}return found;}
root.ReportVocabularyArabic={version:"1.0.0",entries,count:entries.length,domains:groups.map(x=>x[0]),findMatches,normalize:norm};
})(window);
