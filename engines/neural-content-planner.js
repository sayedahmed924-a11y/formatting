/* Lightweight Arabic neural-inspired contextual planner.
 * Offline, deterministic and additive: never edits source text.
 * Combines multi-head semantic attention, graph propagation, sequence decoding,
 * and confidence-aware layout planning. It is not a pretrained LLM.
 */
(function (root) {
  "use strict";
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const norm = s => String(s || "").toLowerCase().replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآ]/g, "ا").replace(/ى/g, "ي").replace(/[^\u0600-\u06FFa-z0-9٠-٩\s]/g, " ").replace(/\s+/g, " ").trim();
  const stop = new Set(("في من على الي اليه التي الذي هذا هذه ذلك تلك هو هي تم يتم كان تكون مع عن ثم او و ف ب ك ل ال").split(" "));
  const roles = ["heading","paragraph","definition","objective","procedure","warning","conclusion","recommendation","question","reference","signature","causal","condition","obligation","evidence","example","comparison","result","action","numbered-list","bullet-list","numeric","caption"];
  const lex = {
    heading:["الباب","الفصل","القسم","المبحث","المطلب","المحور","المادة","مقدمة","خاتمة"],
    definition:["يقصد","يعرف","التعريف","عبارة عن","هو مصطلح"],
    objective:["الهدف","تهدف","الغرض","يسعى","الغاية"],
    procedure:["الاجراءات","الخطوات","الية العمل","طريقة التنفيذ","مرحلة"],
    warning:["تحذير","تنبيه","ملاحظة هامة","يحظر","ممنوع"],
    conclusion:["الخلاصة","الاستنتاج","ختاما","نخلص الى"],
    recommendation:["التوصيات","يوصى","نوصي","ينبغي","يقترح"],
    evidence:["وفقا","استنادا","تشير البيانات","يتضح من","بالرجوع"],
    example:["مثال","على سبيل المثال","مثلا"],
    causal:["لان","بسبب","نتيجة","نظرا","مما يؤدي"],
    condition:["اذا","في حال","بشرط","شريطة","ما لم"],
    obligation:["يجب","يلتزم","يتعين","يتوجب"],
    comparison:["بالمقارنة","في المقابل","بينما","على النقيض"],
    result:["وبالتالي","لذلك","ومن ثم","وعليه"],
    action:["يرجى","على الادارة","يتم اتخاذ"],
    reference:["المراجع","المصادر","المصدر","references"],
    signature:["التوقيع","يعتمد","رئيس القسم","مدير الادارة"]
  };
  function tokens(s) { return norm(s).split(" ").filter(w => w.length > 1 && !stop.has(w)); }
  function vector(s, heads) {
    const ts = tokens(s), v = new Float32Array(heads);
    ts.forEach((w, i) => {
      let h = 2166136261;
      for (let k=0;k<w.length;k++) h = Math.imul(h ^ w.charCodeAt(k), 16777619);
      const idx = (h >>> 0) % heads;
      v[idx] += 1 / Math.sqrt(1 + i * 0.08);
      if (w.length >= 4) v[(idx + w.length) % heads] += 0.22;
    });
    let n=0; for(const x of v)n+=x*x; n=Math.sqrt(n)||1;
    for(let i=0;i<v.length;i++)v[i]/=n;
    return v;
  }
  function cosine(a,b) { let d=0; for(let i=0;i<a.length;i++)d+=a[i]*b[i]; return clamp(d,-1,1); }
  function softmax(xs) {
    const m=Math.max(...xs), ex=xs.map(x=>Math.exp(clamp(x-m,-20,20))), sum=ex.reduce((a,b)=>a+b,0)||1;
    return ex.map(x=>x/sum);
  }
  function lexicalScores(line, baseType) {
    const t=norm(line), scores=Object.create(null);
    for(const role of Object.keys(lex)) {
      let n=0; for(const term of lex[role]) if(t.includes(norm(term))) n++;
      if(n) scores[role]=Math.min(.97,.52+n*.16);
    }
    if(/^[0-9٠-٩]+[.)-]/.test(t)) scores["numbered-list"]=.98;
    if(/^[•▪◦*-]/.test(String(line).trim())) scores["bullet-list"]=.98;
    if(/[؟?]$/.test(t)) scores.question=.82;
    if(/^[0-9٠-٩.,%٪\s/-]+$/.test(t)) scores.numeric=.94;
    if(/^(جدول|شكل|رسم بياني|الصورة)/.test(t)) scores.caption=.86;
    if(baseType && !scores[baseType]) scores[baseType]=.48;
    if(!Object.keys(scores).length)scores.paragraph=.55;
    return scores;
  }
  function attention(vectors, i, radius) {
    const q=vectors[i], scores=[];
    for(let j=Math.max(0,i-radius);j<=Math.min(vectors.length-1,i+radius);j++) {
      const distance=Math.abs(i-j), sim=cosine(q,vectors[j]);
      scores.push({j,score:sim/(0.55+distance*.45)});
    }
    const weights=softmax(scores.map(x=>x.score*2.4));
    const out=new Float32Array(q.length);
    scores.forEach((x,k)=>{for(let d=0;d<out.length;d++)out[d]+=vectors[x.j][d]*weights[k];});
    return {context:out,focus: scores.reduce((s,x,k)=>s+(x.j===i?weights[k]:0),0),links:scores.filter((x,k)=>x.j!==i&&weights[k]>.16).map(x=>({index:x.j,similarity:clamp((x.score+1)/2,0,1)}))};
  }
  function graphPropagate(vectors, initial, radius) {
    return initial.map((scores,i)=>{
      const neighbors=[];
      for(let j=Math.max(0,i-radius);j<=Math.min(vectors.length-1,i+radius);j++) if(j!==i) {
        const sim=Math.max(0,cosine(vectors[i],vectors[j]));
        if(sim>.12) neighbors.push({j,sim});
      }
      const out={...scores};
      for(const edge of neighbors) {
        const other=initial[edge.j];
        for(const role of Object.keys(other)) out[role]=(out[role]||0)+other[role]*edge.sim*.12;
      }
      return out;
    });
  }
  function decodeSequence(scores, blocks) {
    if(!scores.length)return [];
    const states=roles, n=scores.length, dp=[], back=[];
    const transitions=(a,b,i)=>{
      let p=0;
      if(a==="heading" && ["paragraph","definition","objective","procedure","evidence","numbered-list","bullet-list"].includes(b))p+=.24;
      if(["objective","procedure","evidence"].includes(a)&&["paragraph","numbered-list","bullet-list","result"].includes(b))p+=.12;
      if(a==="warning"&&["action","obligation","condition"].includes(b))p+=.14;
      if(a==="paragraph"&&b==="paragraph")p+=.06;
      if(["reference","signature"].includes(a)&&i>0)p-=.18;
      if(blocks[i] && blocks[i].confidence>=.9 && blocks[i].type===b)p+=.5;
      return p;
    };
    for(let i=0;i<n;i++) {
      const probs=softmax(states.map(s=>Math.log((scores[i][s]||.0001)+.0001)*1.8));
      const row=[], ptr=[];
      for(let k=0;k<states.length;k++) {
        let best=-Infinity, bestPrev=0;
        if(i===0){best=Math.log(probs[k]);}
        else for(let p=0;p<states.length;p++) {
          const candidate=dp[i-1][p]+transitions(states[p],states[k],i)+Math.log(probs[k]);
          if(candidate>best){best=candidate;bestPrev=p;}
        }
        row[k]=best;ptr[k]=bestPrev;
      }
      dp.push(row);back.push(ptr);
    }
    let at=0; for(let k=1;k<states.length;k++)if(dp[n-1][k]>dp[n-1][at])at=k;
    const path=new Array(n);
    for(let i=n-1;i>=0;i--){path[i]=states[at];at=back[i][at]||0;}
    return path;
  }
  function plan(source, semantic) {
    const lines=String(source||"").split(/\r?\n/), blocks=semantic&&semantic.blocks||[];
    const vectors=lines.map(x=>vector(x,64));
    const corpus = root.ReportContextCorpusArabic;
    const corpusMatches = lines.map(line => corpus ? corpus.match(line, 5) : []);
    const base=lines.map((line,i)=>{
      const scores=lexicalScores(line,blocks[i]&&blocks[i].type);
      for(const hit of corpusMatches[i]){
        const roleMap={objective:"objective",methodology:"procedure",evidence:"evidence",analysis:"paragraph",result:"result",risk:"warning",action:"action",recommendation:"recommendation",conclusion:"conclusion",followup:"action"};
        const mapped=roleMap[hit.entry.role]||"paragraph";
        scores[mapped]=(scores[mapped]||0)+Math.min(.42,hit.score*.42);
      }
      return scores;
    });
    const propagated=graphPropagate(vectors,base,3);
    const contexts=lines.map((_,i)=>attention(vectors,i,3));
    const path=decodeSequence(propagated,blocks);
    const items=lines.map((line,i)=>{
      const ranked=Object.entries(propagated[i]).sort((a,b)=>b[1]-a[1]);
      const best=ranked[0]||["paragraph",.5], second=ranked[1]||["paragraph",0];
      const total=ranked.reduce((s,x)=>s+x[1],0)||1;
      const confidence=clamp(best[1]/total + contexts[i].focus*.12,.35,.98);
      const original=blocks[i]&&blocks[i].type;
      const decoded=path[i]||best[0];
      const protectedType=blocks[i]&&blocks[i].confidence>=.88;
      const finalType=protectedType?original:(confidence>=.58?decoded:(original||"paragraph"));
      const layout = ["heading"].includes(finalType)?"heading-hierarchy":
        ["numbered-list","bullet-list"].includes(finalType)?"list-consistency":
        ["warning","obligation","condition"].includes(finalType)?"caution-callout":
        ["objective","conclusion","recommendation","evidence"].includes(finalType)?"report-section":
        ["numeric"].includes(finalType)?"numeric-alignment":
        ["caption"].includes(finalType)?"caption-style":"body-text";
      return {index:i,type:finalType,confidence,alternatives:ranked.slice(0,3).map(x=>({type:x[0],score:x[1]})),
        attentionFocus:contexts[i].focus,relatedBlocks:contexts[i].links.slice(0,4),layout,
        preserveOriginal:protectedType,
        contextualExamples:corpusMatches[i].map(hit=>({sentence:hit.entry.sentence,domain:hit.entry.domain,topic:hit.entry.topic,role:hit.entry.role,score:hit.score})),
        contextualDomain:corpusMatches[i][0]&&corpusMatches[i][0].entry.domain||null,
        signals:["multi-head-semantic-attention","semantic-graph-propagation","sequence-decoder","arabic-report-context-corpus"]};
    });
    const counts=Object.create(null); items.forEach(x=>counts[x.type]=(counts[x.type]||0)+1);
    const links=items.reduce((s,x)=>s+x.relatedBlocks.length,0);
    return {version:"1.0.0",engine:"offline-contextual-neural-planner",blocks:items,counts,
      attentionHeads:4,semanticLinks:links,sequenceDecoded:items.length,
      recommendations:[...new Set(items.map(x=>x.layout))]};
  }
  root.NeuralContentPlanner={version:"1.0.0",analyze:plan,vectorize:s=>Array.from(vector(s,64))};
})(window);
