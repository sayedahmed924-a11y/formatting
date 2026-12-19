/* Local OCR and visual-text analysis for images embedded in DOCX. */
(function(root){
 "use strict";
 const clean=s=>String(s||"").replace(/\s+/g," ").trim();
 const normalizeTarget=t=>{const p=[];for(const x of String(t||"").replace(/\\/g,"/").split("/")){if(!x||x===".")continue;if(x==="..")p.pop();else p.push(x);}return p.join("/");};
 function chartSignals(text){
  const s=String(text||"");
  const numeric=(s.match(/[٠-٩۰-۹0-9]+(?:[.,٫][٠-٩۰-۹0-9]+)?\s*%?/g)||[]).length;
  const labels=(s.match(/(?:المحور|النسبة|القيمة|الإجمالي|السنة|الشهر|الفئة|مقارنة|نتائج|معدل|Chart|Axis|Series|Total|Value|Percent|Revenue|Cost)/gi)||[]).length;
  const kind=/(مخطط|رسم بياني|أعمدة|منحنى|دائري|Chart|Graph|Histogram)/i.test(s)?"chart-or-graph":numeric>=4&&labels>=1?"possible-data-visual":"image-or-illustration";
  return {kind,numericTokens:numeric,chartVocabularyHits:labels,needsReview:numeric>0||labels>0};
 }
 async function recognize(structure,zipLib,options={}){
  if(!root.Tesseract?.createWorker) throw new Error("Tesseract.js local OCR engine is unavailable.");
  if(!structure?.drawings?.length) return {images:[],summary:{processed:0,withText:0,possibleCharts:0}};
  const worker=await root.Tesseract.createWorker(options.languages||"ara+eng",1,{workerPath:options.workerPath||"./vendor/tesseract/worker.min.js",corePath:options.corePath||"./vendor/tesseract-core-simd-lstm.wasm.js",langPath:options.langPath||"./vendor/tessdata",gzip:true});
  const results=[];
  try{
   for(const drawing of structure.drawings){
    const path=drawing.mediaTarget?normalizeTarget("word/"+drawing.mediaTarget):null;
    const entry=path&&zipLib.file(path);
    if(!entry){results.push({...drawing,ocrText:"",status:"media-not-found"});continue;}
    const blob=await entry.async("blob");
    const url=URL.createObjectURL(blob);
    try{
     const result=await worker.recognize(url);
     const ocrText=clean(result?.data?.text||"");
     results.push({...drawing,ocrText,confidence:result?.data?.confidence??null,visual:chartSignals(ocrText),status:"processed"});
    }finally{URL.revokeObjectURL(url);}
   }
  }finally{await worker.terminate();}
  return {images:results,summary:{processed:results.filter(x=>x.status==="processed").length,withText:results.filter(x=>x.ocrText).length,possibleCharts:results.filter(x=>x.visual?.kind==="chart-or-graph"||x.visual?.kind==="possible-data-visual").length}};
 }
 root.WordVisualIntelligence={version:"1.0.0",recognize,chartSignals};
})(window);