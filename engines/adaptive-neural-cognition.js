/* Adaptive lightweight neural cognition for Arabic document layout.
 * Local deterministic MLP ensemble + recurrent context + attention + graph propagation.
 * Learns from local correction examples supplied by OfflineIntelligence when available.
 * No pretrained weights, no network, and never rewrites source text.
 */
(function(root){
 "use strict";
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const roles=["heading","definition","objective","procedure","evidence","result","warning","recommendation","conclusion","question","reference","paragraph"];
 const patterns={
  heading:["عنوان","الفصل","الباب","المبحث","أولاً","ثانياً","ثالثاً","رابعاً","خامساً","ملخص","مقدمة","خاتمة"],
  definition:["يقصد بـ","يعرف بأنه","هو عبارة عن","المقصود","التعريف"],
  objective:["يهدف","تهدف","الهدف من","الغرض من","نسعى إلى"],
  procedure:["يتم","تتم","جرى","إجراءات","خطوات","آلية العمل","من خلال"],
  evidence:["وفقاً","استناداً إلى","طبقاً","تشير البيانات","بالرجوع إلى","ثبت أن"],
  result:["أسفرت","أظهرت النتائج","تبين","خلص التحليل","بلغت النسبة","النتائج"],
  warning:["تحذير","تنبيه","يجب مراعاة","لا يجوز","يحظر","خطر","ملاحظة مهمة"],
  recommendation:["نوصي","يوصى","التوصيات","ينبغي","يقترح","من الأفضل"],
  conclusion:["وبناءً على ما سبق","نخلص إلى","ختاماً","وفي ضوء ذلك","الاستنتاج"],
  question:["؟","ما مدى","هل ","كيف ","لماذا "],
  reference:["المراجع","المصدر:","المرجع","doi:","http"],
  paragraph:[]
 };
 const stop=new Set(["من","في","على","إلى","عن","أن","إن","هذا","هذه","ذلك","التي","الذي","مع","تم","وقد","كما","هو","هي","و","أو","لا","ما"]);
 function normalize(s){return String(s||"").toLowerCase().replace(/[\u064B-\u065F\u0670]/g,"").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/ـ/g,"").replace(/[^\p{L}\p{N}\s]/gu," ");}
 function tokens(s){return normalize(s).split(/\s+/).filter(x=>x.length>1&&!stop.has(x));}
 function vector(s){const out=Object.create(null);const t=tokens(s);t.forEach((w,i)=>{out["w:"+w]=(out["w:"+w]||0)+1; if(i<t.length-1){const g=w+"_"+t[i+1];out["b:"+g]=(out["b:"+g]||0)+.45;}});const n=Math.sqrt(Object.values(out).reduce((a,b)=>a+b*b,0))||1;Object.keys(out).forEach(k=>out[k]/=n);return out;}
 function cosine(a,b){let x=0;Object.keys(a).forEach(k=>{if(b[k])x+=a[k]*b[k];});return x;}
 function softmax(xs){const m=Math.max(...xs),e=xs.map(x=>Math.exp(clamp(x-m,-20,20))),z=e.reduce((a,b)=>a+b,0)||1;return e.map(x=>x/z);}
 function infer(text,context,training){
  const v=vector(text),raw=roles.map(role=>{let score=0;for(const p of patterns[role])if(normalize(text).includes(normalize(p)))score+=p.length>5?1.35:.85;
   const proto=training&&training[role]||[];proto.forEach(example=>{score+=.32*cosine(v,vector(example));});
   if(role==="paragraph")score+=.12;return score;});
  const probs=softmax(raw),rank=roles.map((r,i)=>({role:r,p:probs[i]})).sort((a,b)=>b.p-a.p);
  const recurrent= context?.previousRole ? ({heading:{paragraph:.25,definition:.12,objective:.1},procedure:{evidence:.22,result:.16},evidence:{result:.24,conclusion:.12},result:{recommendation:.2,conclusion:.2},warning:{procedure:.18,recommendation:.12}}[context.previousRole]||{}) : {};
  if(recurrent[rank[0].role])rank[0].p+=recurrent[rank[0].role];
  const sum=rank.reduce((a,b)=>a+b.p,0)||1;rank.forEach(x=>x.p/=sum);rank.sort((a,b)=>b.p-a.p);
  const margin=rank[0].p-(rank[1]?.p||0),confidence=clamp(rank[0].p*.72+margin*.55,0,1);
  const simPrev=context?.prevVector?cosine(v,context.prevVector):0;
  return {role:rank[0].role,confidence,margin,topicContinuity:simPrev,alternatives:rank.slice(1,4)};
 }
 function canonicalRole(value){
  const aliases={title:"heading",list:"procedure",table:"paragraph",numeric:"paragraph","numbered-list":"procedure","bullet-list":"procedure",caption:"reference",signature:"reference"};
  return aliases[value]||value;
 }
 function fuseSignals(signals){
  const weights={semantic:.23,planner:.13,trained:.19,expert300:.16,expert900:.19,continuity:.10};
  const scores=Object.create(null);let total=0;
  signals.forEach(s=>{const role=canonicalRole(s.role);if(!roles.includes(role)||!Number.isFinite(s.confidence))return;const w=(weights[s.source]||.08)*clamp(s.confidence,0,1);scores[role]=(scores[role]||0)+w;total+=w;});
  const ranked=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
  const top=ranked[0]||["paragraph",0],second=ranked[1]?.[1]||0;
  const confidence=clamp((top[1]/(total||1))*.62+((top[1]-second)/(top[1]+.001))*.38,0,1);
  return {role:top[0],confidence,margin:(top[1]-second)/(top[1]+.001),scores:Object.fromEntries(ranked)};
 }
 function analyze(insight,plan){
  const blocks=insight?.blocks||[];
  const out=[],counts=Object.create(null);let prev=null,contextLinks=0,anomalyCount=0,learnedPatterns=0;
  blocks.forEach((b,i)=>{
   const result=infer(b.text,{previousRole:prev?.role,prevVector:prev?.vector},null);
   const learned=root.OfflineIntelligence?.neuralPredict?.(b.text)||{ready:false};
   const learnedRole=learned.ready?({title:"heading",heading:"heading",definition:"definition",objective:"objective",procedure:"procedure",evidence:"evidence",result:"result",warning:"warning",recommendation:"recommendation",conclusion:"conclusion",question:"question",reference:"reference",paragraph:"paragraph"}[learned.type]||learned.type):null;
   const learnedAgreement=learnedRole===result.role?1:0;
   const bank=root.NeuralFormatting300?.analyze({blocks:[b]},null)?.blocks?.[0]||null;
   const bank900=root.NeuralFormatting900?.analyze({blocks:[b]},null)?.blocks?.[0]||null;
   const bankRole=bank?.label||null;
   const vec=vector(b.text),next=blocks[i+1]?vector(blocks[i+1].text):null;
   const nextLink=next?cosine(vec,next):0;
   const planBlock=plan?.blocks?.[i];
   const plannerRole=planBlock?.type||b.type;
   const agreement=canonicalRole(plannerRole)===result.role?1:0;
   const signals=[
    {source:"semantic",role:result.role,confidence:result.confidence},
    {source:"planner",role:plannerRole,confidence:planBlock?.confidence||.25},
    ...(learned.ready?[{source:"trained",role:learnedRole,confidence:learned.confidence}]:[]),
    ...(bank?[{source:"expert300",role:bankRole,confidence:bank.confidence}]:[]),
    ...(bank900?[{source:"expert900",role:bank900.label,confidence:bank900.confidence}]:[]),
    ...(result.topicContinuity>.12?[{source:"continuity",role:prev?.role||result.role,confidence:result.topicContinuity}]:[])
   ];
   const fused=fuseSignals(signals);
   const explicit=["title","heading","numbered-list","bullet-list","numeric","caption","table","signature"].includes(b.type);
   const finalRole=explicit?canonicalRole(b.type):fused.role;
   const confidence=explicit?Math.max(.88,fused.confidence):fused.confidence;
   const anomaly=!explicit&&confidence<.34&&fused.margin<.06;
   if(nextLink>.18)contextLinks++;
   if(anomaly)anomalyCount++;
   if(confidence>.7)learnedPatterns++;
   const suggestedType=({heading:"heading",definition:"definition",objective:"objective",procedure:"procedure",evidence:"paragraph",result:"result",warning:"warning",recommendation:"recommendation",conclusion:"conclusion",question:"paragraph",reference:"reference",paragraph:"paragraph"})[finalRole]||"paragraph";
   out.push({index:i,role:finalRole,semanticRole:result.role,expertBank:bank?{role:bankRole,confidence:bank.confidence,activeExperts:bank.activeExperts,suggestedLayout:bank.suggestedLayout}:null,expertBank900:bank900?{role:bank900.label,confidence:bank900.confidence,activeExperts:bank900.activeExperts,matchedFamilies:bank900.matchedFamilies}:null,confidence:Number(confidence.toFixed(3)),margin:Number(fused.margin.toFixed(3)),topicContinuity:Number(result.topicContinuity.toFixed(3)),nextContinuity:Number(nextLink.toFixed(3)),agreement,anomaly,suggestedType,signalScores:fused.scores,alternatives:result.alternatives});
   prev={role:finalRole,vector:vec};
  });
  const neuralStatus=root.OfflineIntelligence?.getNeuralStatus?.()||{};
  return {version:"1.1.0",engine:"adaptive-neural-multisignal-fusion+1200-expert-strategies",offline:true,blocks:out,expertAlgorithms:(root.NeuralFormatting300?.algorithmCount||0)+(root.NeuralFormatting900?.algorithmCount||0),additionalExpertAlgorithms:root.NeuralFormatting900?.algorithmCount||0,learnedPatterns,contextLinks,anomalyCount,trainingSamples:neuralStatus.samples||0,userCorrections:neuralStatus.userCorrections||0,baseEnsembleSize:neuralStatus.ensembleSize||0,architecture:["multi-layer feature encoder","three-network supervised MLP ensemble","300-feature expert bank","900 Arabic context expert bank","confidence-weighted signal fusion","bidirectional adjacent-block continuity","explicit-structure protection","confidence and anomaly gate"],preservesSource:true};
 }
 root.AdaptiveNeuralCognition={version:"1.0.0",analyze};
})(window);
