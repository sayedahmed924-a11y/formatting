/* 300 lightweight neural-inspired expert strategies for Arabic document formatting.
 * 30 linguistic/structural/context feature families x 10 independent scoring transforms.
 * This is an explainable expert ensemble, not 300 separately trained deep networks.
 * It combines with the project's actually trained local MLP ensemble and user corrections.
 * Offline, deterministic, no external model weights, and source text is immutable.
 */
(function(root){
"use strict";
const FAMILIES=[["length","paragraph-length","length"],["sentences","sentence-count","sentences"],["tokens","token-density","tokens"],["question","question-mark","question"],["colon","colon-intro","colon"],["digits","numeric-density","digits"],["percent","percentage-cues","percent"],["currency","currency-cues","currency"],["date","date-patterns","date"],["heading","heading-markers","heading"],["definition","definition-markers","definition"],["objective","objective-markers","objective"],["method","procedure-markers","method"],["evidence","evidence-markers","evidence"],["result","result-markers","result"],["warning","warning-markers","warning"],["recommendation","recommendation-markers","recommendation"],["conclusion","conclusion-markers","conclusion"],["reference","reference-markers","reference"],["list","list-markers","list"],["table","table-markers","table"],["capital","latin-capitals","capital"],["punctuation","punctuation-density","punctuation"],["connectors","discourse-connectors","connectors"],["repetition","term-repetition","repetition"],["continuity","neighbor-similarity","continuity"],["contrast","contrast-markers","contrast"],["causal","causal-markers","causal"],["obligation","obligation-markers","obligation"],["action","action-verbs","action"]];
const TRANSFORMS=["presence","intensity","threshold-low","threshold-high","smoothstep","saturation","log-scale","context-gated","neighbor-gated","confidence-calibrated"];
const LABELS=["heading","definition","objective","procedure","evidence","result","warning","recommendation","conclusion","question","reference","paragraph","table","list"];
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const norm=s=>String(s||"").toLowerCase().replace(/[\u064B-\u065F\u0670]/g,"").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/ـ/g,"").replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
const patterns={
question:/[؟?]|\b(هل|كيف|لماذا|ما مدى)\b/,
colon:/:|：/,
percent:/%|٪|نسبة|مئوية/,
currency:/جنيه|ريال|دولار|عملة|\$|€|£/,
date:/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b20\d{2}\b/,
heading:/^(الفصل|الباب|المبحث|القسم|عنوان|مقدمة|خاتمة|أولا|ثانيا|ثالثا|رابعا|خامسا)\b/,
definition:/يقصد ب|يعرف ب|تعريف|المقصود|هو عبارة عن/,
objective:/يهدف|تهدف|الهدف من|الغرض من|نسعى الى/,
method:/اجراءات|خطوات|منهجية|يتم تنفيذ|الية العمل|جرى/,
evidence:/وفقا|استنادا|طبقا|تشير البيانات|ثبت ان|بالرجوع الى/,
result:/اظهرت النتائج|اسفرت|تبين|النتائج|بلغت النسبة|خلص التحليل/,
warning:/تحذير|تنبيه|لا يجوز|يحظر|خطر|يجب مراعاة|ملاحظة مهمة/,
recommendation:/نوصي|يوصى|التوصيات|ينبغي|يقترح|من الافضل/,
conclusion:/ختاما|نخلص الى|بناء على ما سبق|وفي ضوء ذلك|الاستنتاج/,
reference:/المراجع|المصدر|المرجع|doi|https?:/,
list:/^\s*(?:[-•*▪◦]|\d+[.)-]|[أ-ي][.)-])/,
table:/\||\t|جدول|عمود|صف|خانة/,
connectors:/بالاضافة|علاوة على|من ناحية|من جهة|وبالتالي|لذلك|نتيجة لذلك|على الرغم/,
contrast:/لكن|بينما|في المقابل|على النقيض|رغم ذلك/,
causal:/بسبب|نتيجة ل|نظرا ل|يؤدي الى|ينتج عن|بالتالي/,
obligation:/يجب|يتعين|يلزم|يتوجب|من الضروري|يحظر/,
action:/تنفيذ|اعتماد|مراجعة|تحديث|ارسال|تسجيل|اصدار|متابعة/
};
function features(text,prev,next){
 const raw=String(text||""),t=norm(raw),words=t?t.split(" "):[],sent=(raw.match(/[.!؟?؛;]/g)||[]).length+1;
 const digit=(raw.match(/[0-9٠-٩۰-۹]/g)||[]).length;
 const punctuation=(raw.match(/[،؛:,.!?؟()[\]{}]/g)||[]).length;
 const unique=new Set(words).size;
 const hits={};
 Object.keys(patterns).forEach(k=>hits[k]=patterns[k].test(t)?1:0);
 const sim=(a,b)=>{const A=new Set(norm(a).split(" ").filter(Boolean)),B=new Set(norm(b).split(" ").filter(Boolean));if(!A.size||!B.size)return 0;let n=0;A.forEach(x=>{if(B.has(x))n++});return n/Math.sqrt(A.size*B.size)};
 return {
 length:clamp(words.length/90),sentences:clamp(sent/8),tokens:clamp(unique/60),
 question:hits.question,colon:hits.colon,digits:clamp(digit/Math.max(1,raw.length)*12),
 percent:hits.percent,currency:hits.currency,date:hits.date,heading:hits.heading,
 definition:hits.definition,objective:hits.objective,method:hits.method,evidence:hits.evidence,
 result:hits.result,warning:hits.warning,recommendation:hits.recommendation,conclusion:hits.conclusion,
 reference:hits.reference,list:hits.list,table:hits.table,capital:clamp((raw.match(/[A-Z]/g)||[]).length/Math.max(1,raw.length)*20),
 punctuation:clamp(punctuation/Math.max(1,words.length)),connectors:hits.connectors,
 repetition:1-clamp(unique/Math.max(1,words.length)),continuity:Math.max(sim(raw,prev),sim(raw,next)),
 contrast:hits.contrast,causal:hits.causal,obligation:hits.obligation,action:hits.action
 };
}
function target(f,label){
 const map={
 heading:["heading"],definition:["definition"],objective:["objective"],method:["procedure"],evidence:["evidence"],result:["result"],warning:["warning"],recommendation:["recommendation"],conclusion:["conclusion"],question:["question"],reference:["reference"],list:["list"],table:["table"]
 };
 return (map[f]||[]).includes(label);
}
function transform(v,kind,ctx){
 switch(kind){
 case "presence":return v>0?1:0;
 case "intensity":return clamp(v*1.7);
 case "threshold-low":return v>.12?1:0;
 case "threshold-high":return v>.55?1:0;
 case "smoothstep":return v*v*(3-2*v);
 case "saturation":return v/(.35+v);
 case "log-scale":return clamp(Math.log1p(v*9)/Math.log(10));
 case "context-gated":return v*(.35+.65*ctx.continuity);
 case "neighbor-gated":return v*(.4+.6*ctx.continuity);
 case "confidence-calibrated":return v*(.5+.5*ctx.baseConfidence);
 default:return v;
 }
}
function analyze(insight,base){
 const blocks=insight?.blocks||[],results=[];
 let totalVotes=0,active=0;
 blocks.forEach((b,i)=>{
  const prev=blocks[i-1]?.text||"",next=blocks[i+1]?.text||"";
  const f=features(b.text,prev,next),ctx={continuity:f.continuity,baseConfidence:base?.blocks?.[i]?.confidence||.5};
  const scores=Object.fromEntries(LABELS.map(x=>[x,0]));
  const evidence=Object.create(null);
  FAMILIES.forEach(([key],fi)=>{
   const v=f[key]||0;
   TRANSFORMS.forEach((kind,ti)=>{
    const signal=transform(v,kind,ctx);
    const expertIndex=fi*TRANSFORMS.length+ti;
    if(signal<.04)return;
    let best=key;
    if(key==="length"||key==="sentences"||key==="tokens"||key==="capital"||key==="punctuation"||key==="repetition"||key==="continuity"||key==="connectors")best="paragraph";
    if(key==="digits"||key==="percent"||key==="currency"||key==="date")best="table";
    if(key==="list")best="list";
    if(!LABELS.includes(best))return;
    const weight=.35+(ti%4)*.12+(fi%3)*.06;
    scores[best]+=signal*weight;
    evidence[best]=(evidence[best]||0)+1;
    active++;totalVotes+=signal;
   });
  });
  const learned=root.OfflineIntelligence?.neuralPredict?.(b.text);
  if(learned?.ready&&LABELS.includes(learned.type)){scores[learned.type]+=.8*learned.confidence;}
  const prior=base?.blocks?.[i];
  if(prior?.role&&LABELS.includes(prior.role))scores[prior.role]+=.45*(prior.confidence||.5);
  const sorted=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
  const sum=sorted.reduce((a,x)=>a+x[1],0)||1;
  const top=sorted[0],second=sorted[1],confidence=clamp(top[1]/sum*.55+(top[1]-second[1])/(top[1]+.001)*.45);
  const explicit=["title","heading","numbered-list","bullet-list","numeric","caption","table","signature"].includes(b.type);
  results.push({index:i,label:top[0],confidence:Number(confidence.toFixed(3)),margin:Number(((top[1]-second[1])/(top[1]+.001)).toFixed(3)),explicitProtected:explicit,features:f,expertVotes:evidence,activeExperts:Object.values(evidence).reduce((a,x)=>a+x,0),suggestedLayout:({heading:"hierarchical-heading",definition:"definition-block",objective:"objective-highlight",procedure:"stepwise-procedure",evidence:"evidence-paragraph",result:"result-highlight",warning:"warning-callout",recommendation:"recommendation-panel",conclusion:"conclusion-panel",question:"question-prompt",reference:"reference-style",table:"structured-table",list:"structured-list",paragraph:"balanced-paragraph"})[top[0]]||"balanced-paragraph"});
 });
 return {version:"1.0.0",totalExpertAlgorithms:FAMILIES.length*TRANSFORMS.length,families:FAMILIES.length,transforms:TRANSFORMS.length,blocks:results,activeExpertVotes:active,averageSignal:Number((totalVotes/Math.max(1,active)).toFixed(3)),offline:true,immutableSource:true,description:"300 neural-inspired expert scoring strategies combined with the existing trained MLP ensemble"};
}
root.NeuralFormatting300={analyze,algorithmCount:FAMILIES.length*TRANSFORMS.length,families:FAMILIES.map(x=>x[1]),transforms:TRANSFORMS.slice()};
})(window);
