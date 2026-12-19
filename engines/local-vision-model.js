/* Local ONNX image classifier. Model files are bundled by the offline workflow. */
(function(root){
 "use strict";
 const MODEL="./models/vision/mobilenetv4/model.onnx";
 const CONFIG="./models/vision/mobilenetv4/config.json";
 let sessionPromise=null, labelsPromise=null;
 async function loadLabels(){
  if(!labelsPromise) labelsPromise=fetch(CONFIG).then(r=>{if(!r.ok)throw new Error("Vision labels/config unavailable");return r.json();}).then(c=>c.id2label||c.labels||{});
  return labelsPromise;
 }
 async function loadSession(){
  if(!root.ort?.InferenceSession) throw new Error("ONNX Runtime Web is unavailable");
  if(!sessionPromise) sessionPromise=root.ort.InferenceSession.create(MODEL,{executionProviders:["wasm"],graphOptimizationLevel:"all"});
  return sessionPromise;
 }
 async function classify(blob,options={}){
  const [session,labels]=await Promise.all([loadSession(),loadLabels()]);
  const bitmap=await createImageBitmap(blob);
  const canvas=document.createElement("canvas");canvas.width=224;canvas.height=224;
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const scale=Math.max(224/bitmap.width,224/bitmap.height),w=Math.round(bitmap.width*scale),h=Math.round(bitmap.height*scale);
  ctx.drawImage(bitmap,Math.round((224-w)/2),Math.round((224-h)/2),w,h);bitmap.close?.();
  const pixels=ctx.getImageData(0,0,224,224).data, input=new Float32Array(3*224*224);
  const mean=[0.485,0.456,0.406],std=[0.229,0.224,0.225],plane=224*224;
  for(let i=0;i<plane;i++){input[i]=(pixels[i*4]/255-mean[0])/std[0];input[plane+i]=(pixels[i*4+1]/255-mean[1])/std[1];input[2*plane+i]=(pixels[i*4+2]/255-mean[2])/std[2];}
  const inputName=session.inputNames[0], tensor=new root.ort.Tensor("float32",input,[1,3,224,224]);
  const output=await session.run({[inputName]:tensor}), scores=output[session.outputNames[0]].data;
  const max=Math.max(...scores), exps=Array.from(scores,v=>Math.exp(v-max)),sum=exps.reduce((a,b)=>a+b,0);
  const top=exps.map((v,i)=>({index:i,score:v/sum,label:labels[String(i)]||labels[i]||("class-"+i)})).sort((a,b)=>b.score-a.score).slice(0,options.topK||5);
  return {model:"MobileNetV4 Conv Small ImageNet-1K",top,reviewRequired:true};
 }
 root.LocalVisionModel={version:"1.0.0",classify,modelPath:MODEL};
})(window);
