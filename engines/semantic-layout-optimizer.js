/* Neuro-symbolic document layout optimizer.
 * Offline and additive: ranks presentation choices from semantic, structural and discourse signals.
 * It does not rewrite source text and is not a pretrained language model.
 */
(function(root){
 "use strict";
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const normalize=s=>String(s||"").toLowerCase().replace(/[\u064B-\u065F\u0670]/g,"").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي").replace(/[^\u0600-\u06FFa-z0-9٠-٩\s]/g," ").replace(/\s+/g," ").trim();
 const stop=new Set("في من على الي التي الذي هذا هذه هو هي تم يتم كان مع عن ثم او و ف ب ك ل ال".split(" "));
 function terms(s){return normalize(s).split(" ").filter(x=>x.length>1&&!stop.has(x));}
 function similarity(a,b){const A=new Set(terms(a)),B=new Set(terms(b));if(!A.size||!B.size)return 0;let n=0;A.forEach(x=>{if(B.has(x))n++;});return n/Math.sqrt(A.size*B.size);}
 function softmax(xs){const m=Math.max(...xs),e=xs.map(x=>Math.exp(x-m)),z=e.reduce((a,b)=>a+b,0)||1;return e.map(x=>x/z);}
 function classifyDiscourse(text,type){
  const t=normalize(text);
  if(/^(الهدف|تهدف|الغرض|الغاية)/.test(t))return "objective";
  if(/^(المنهجية|الاجراءات|خطوات|الية العمل)/.test(t))return "method";
  if(/^(النتائج|اظهرت النتائج|تبين|يتضح)/.test(t))return "finding";
  if(/^(التوصيات|يوصي|يوصى|نوصي)/.test(t))return "recommendation";
  if(/^(الخلاصة|الاستنتاج|ختاما)/.test(t))return "conclusion";
  if(/^(المخاطر|التحديات|المعوقات|تحذير)/.test(t))return "risk";
  if(type==="heading"||type==="title")return "heading";
  return "body";
 }
 function analyze(insight){
  const blocks=(insight&&insight.blocks)||[], enriched=blocks.map((b,i)=>{
   const prev=blocks[i-1],next=blocks[i+1], role=classifyDiscourse(b.text,b.type);
   const p=prev?similarity(b.text,prev.text):0,n=next?similarity(b.text,next.text):0;
   const sequence=(role==="finding"&&prev&&["method","objective"].includes(classifyDiscourse(prev.text,prev.type)))||
    (role==="recommendation"&&prev&&["finding","risk","body"].includes(classifyDiscourse(prev.text,prev.type)));
   const signals=[];
   if(p>.22)signals.push("semantic-continuity-previous");
   if(n>.22)signals.push("semantic-continuity-next");
   if(sequence)signals.push("discourse-sequence-match");
   const heading=b.type==="heading"||b.type==="title";
   const visualRole=heading?"section-heading":role==="risk"||b.type==="warning"?"warning-callout":
    role==="recommendation"||b.type==="recommendation"?"recommendation-panel":
    ["numeric","table","caption"].includes(b.type)?"structured-data":
    ["numbered-list","bullet-list"].includes(b.type)?"list-layout":"readable-paragraph";
   const logits=[p*1.25+n*1.1,sequence?1.1:0,heading?1.4:0,role==="risk"?1.0:0,role==="recommendation"?0.8:0];
   const probs=softmax(logits);
   return {...b,discourseRole:role,semanticContinuity:Number(((p+n)/2).toFixed(3)),
    layoutRole:visualRole,layoutConfidence:Number(clamp(Math.max(...probs),.35,.97).toFixed(3)),
    neuralLayoutSignals:signals};
  });
  const pairs=enriched.filter(x=>x.semanticContinuity>.22).length;
  const counts={};enriched.forEach(x=>counts[x.layoutRole]=(counts[x.layoutRole]||0)+1);
  const recommendations=[];
  if(counts["section-heading"])recommendations.push("hierarchical-heading-rhythm");
  if(counts["warning-callout"])recommendations.push("visually-distinct-warning-panels");
  if(counts["recommendation-panel"])recommendations.push("highlight-actionable-recommendations");
  if(counts["structured-data"])recommendations.push("consistent-data-table-and-number-alignment");
  if(pairs)recommendations.push("preserve-semantic-paragraph-grouping");
  return {blocks:enriched,semanticContinuityPairs:pairs,layoutCounts:counts,recommendations,
   architecture:["multi-signal semantic scorer","discourse sequence decoder","adjacent-paragraph similarity graph","confidence-aware layout selector"]};
 }
 root.SemanticLayoutOptimizer={analyze,similarity,classifyDiscourse};
})(window);
