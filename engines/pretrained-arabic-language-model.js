/* Pretrained multilingual semantic language model for Arabic document understanding.
 * Model: paraphrase-multilingual-MiniLM-L12-v2 (quantized ONNX, ~118 MB).
 * It creates sentence embeddings and compares them with Arabic discourse prototypes.
 * All inference runs locally; source text is never rewritten.
 */
(function(root){
 "use strict";
 const MODEL_ID="paraphrase-multilingual-MiniLM-L12-v2";
 const PROTOTYPES={
  heading:["عنوان رئيسي لقسم في تقرير رسمي","اسم فصل أو محور أو عنوان فرعي في مستند"],
  objective:["هدف التقرير أو الغاية التي يسعى المستند إلى تحقيقها","الأهداف المحددة للدراسة أو المشروع"],
  procedure:["منهجية العمل والخطوات والإجراءات المتبعة","طريقة التنفيذ ومراحل العمل وآلية الدراسة"],
  evidence:["دليل أو مستند أو بيانات يستند إليها التحليل","وفقاً للبيانات والمصادر والوثائق المتاحة"],
  result:["نتائج التحليل وما أسفرت عنه الدراسة","أظهرت النتائج والمؤشرات ما تحقق فعلياً"],
  warning:["تحذير أو تنبيه بشأن خطر أو مخالفة أو أمر مهم","ملاحظة جوهرية تتطلب الانتباه والحذر"],
  recommendation:["توصية أو مقترح لتحسين العمل أو معالجة مشكلة","يوصى باتخاذ إجراء أو تطوير آلية العمل"],
  conclusion:["خلاصة التقرير والاستنتاج النهائي","النتيجة العامة التي انتهى إليها التحليل"],
  definition:["تعريف مصطلح وشرح معناه ومفهومه","يقصد بالمصطلح المعنى أو التعريف التالي"],
  comparison:["مقارنة بين خيارين أو أكثر وبيان أوجه الاختلاف","مقارنة المؤشرات والنتائج بين الفترات"],
  causal:["تفسير السبب والنتيجة والعلاقة بينهما","حدث ذلك بسبب عامل أدى إلى نتيجة محددة"],
  condition:["شرط أو حالة يلزم تحققها قبل تنفيذ إجراء","في حال تحقق الشرط أو عند استيفاء المتطلبات"],
  obligation:["التزام أو واجب أو مسؤولية يتعين تنفيذها","يجب على الجهة الالتزام بالمتطلبات المحددة"],
  action:["إجراء تنفيذي أو مهمة مطلوبة من جهة محددة","يرجى اتخاذ الإجراء اللازم ومتابعة التنفيذ"],
  reference:["مصدر أو مرجع أو إحالة علمية أو قانونية","قائمة المراجع والمصادر المستخدمة في المستند"],
  question:["سؤال يحتاج إلى إجابة أو توضيح","استفسار مطروح ضمن التقرير"],
  paragraph:["فقرة تفسيرية أو وصفية تعرض معلومات مترابطة","شرح عام لموضوع أو فكرة داخل التقرير"]
 };
 let pipePromise=null, prototypePromise=null;
 function cosine(a,b){let d=0,aa=0,bb=0;for(let i=0;i<a.length;i++){d+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];}return d/((Math.sqrt(aa*bb))||1);}
 function vectorRows(tensor,count){
  const data=tensor.data, dims=tensor.dims, width=dims[dims.length-1];
  const rows=[];
  for(let r=0;r<count;r++)rows.push(Array.from(data.slice(r*width,(r+1)*width)));
  return rows;
 }
 async function load(){
  if(!root.TransformersRuntime?.pipeline)throw new Error("مكتبة Transformers.js المحلية لم يتم تحميلها");
  if(!pipePromise)pipePromise=(async()=>{
   const {env,pipeline}=root.TransformersRuntime;
   env.allowRemoteModels=false;env.allowLocalModels=true;
   env.localModelPath="./models/pretrained/";
   env.backends.onnx.wasm.wasmPaths="./vendor/transformers/";
   return pipeline("feature-extraction",MODEL_ID,{dtype:"q8",device:"wasm"});
  })();
  return pipePromise;
 }
 async function embedBatch(pipe,texts){
  const out=await pipe(texts,{pooling:"mean",normalize:true});
  return vectorRows(out,texts.length);
 }
 async function getPrototypes(pipe){
  if(!prototypePromise)prototypePromise=(async()=>{
   const roles=Object.keys(PROTOTYPES),flat=roles.flatMap(r=>PROTOTYPES[r]);
   const embeddings=[];
   for(let i=0;i<flat.length;i+=12)embeddings.push(...await embedBatch(pipe,flat.slice(i,i+12)));
   const result={};
   let at=0;
   for(const role of roles){const a=embeddings[at++],b=embeddings[at++];result[role]=a.map((v,i)=>(v+b[i])/2);}
   return result;
  })();
  return prototypePromise;
 }
 async function analyze(insight,onProgress){
  const blocks=insight?.blocks||[];
  const candidates=blocks.map((b,i)=>({b,i})).filter(x=>String(x.b.text||"").trim().length>=12);
  if(!candidates.length)return {ready:true,model:MODEL_ID,processed:0,blocks:[],averageConfidence:0};
  const pipe=await load(), prototypes=await getPrototypes(pipe), results=[];
  for(let start=0;start<candidates.length;start+=12){
   const batch=candidates.slice(start,start+12);
   const vectors=await embedBatch(pipe,batch.map(x=>String(x.b.text).slice(0,700)));
   batch.forEach((item,j)=>{
    const ranked=Object.entries(prototypes).map(([role,vec])=>({role,score:cosine(vectors[j],vec)})).sort((a,b)=>b.score-a.score);
    const best=ranked[0],second=ranked[1],margin=best.score-second.score;
    const confidence=Math.max(0,Math.min(.99,.5+(best.score*.35)+(margin*.8)));
    const result={index:item.i,role:best.role,score:Number(best.score.toFixed(4)),margin:Number(margin.toFixed(4)),confidence:Number(confidence.toFixed(3)),alternatives:ranked.slice(1,4)};
    results.push(result);
    const block=item.b;
    block.pretrainedLanguage={model:MODEL_ID,role:best.role,confidence:result.confidence,score:result.score,alternatives:result.alternatives};
    // Conservative update: preserve strong existing classifications and explicit structural types.
    const protectedTypes=["title","heading","numbered-list","bullet-list","numeric","caption","table","signature"];
    if(!protectedTypes.includes(block.type)&&confidence>=.69&&margin>=.035){
     block.pretrainedSemanticRole=best.role;
     if(best.role!=="paragraph")block.type=best.role;
    }
   });
   if(onProgress)onProgress(Math.min(candidates.length,start+batch.length),candidates.length);
  }
  const avg=results.reduce((s,x)=>s+x.confidence,0)/Math.max(1,results.length);
  return {ready:true,model:MODEL_ID,processed:results.length,averageConfidence:Number(avg.toFixed(3)),blocks:results,offline:true};
 }
 root.PretrainedArabicLanguageModel={version:"1.0.0",model:MODEL_ID,load,analyze,getStatus(){return {model:MODEL_ID,loaded:!!pipePromise,pretrained:true,offline:true};}};
})(window);
