/* Offline document-structure intelligence. Additive layer; never edits source text. */
(function(root){
 "use strict";
 const norm=s=>String(s||"").replace(/[\u064B-\u065F\u0670]/g,"").replace(/[إأآ]/g,"ا").replace(/ى/g,"ي").trim();
 const patterns={
  task:/^(?:\s*)[☐☑☒✓✔]\s+/,
  bullet:/^\s*[•●▪◦‣⁃*-]\s+/,
  decimal:/^\s*[٠-٩۰-۹0-9]+(?:[.、][٠-٩۰-۹0-9]+)*\s*[.)、:-]\s*/,
  arabicLetter:/^\s*(?:[\(（][أ-ي][\)）]|[أ-ي][.)、:-])\s*/,
  latinLetter:/^\s*(?:[\(（][a-zA-Z][\)）]|[a-zA-Z][.)、:-])\s*/,
  roman:/^\s*(?:[\(（](?:[ivxlcdm]+)[\)）]|(?:[ivxlcdm]+)[.)、:-])\s*/i,
  checkbox:/^\s*(?:\[\s*[xX✓]?\s*\]|☐|☑|☒)\s+/,
  caption:/^\s*(جدول|Table|شكل|صورة|رسم(?:\s+بياني)?|Figure|Chart|Image)\s*(?:رقم\s*)?[（(]?[٠-٩۰-۹0-9]+/i
 };
 function tableCells(line){
  const s=String(line||"").trim();
  if(!s) return null;
  if(/[|｜]/.test(s)){const c=s.split(/[|｜]/).map(x=>x.trim()).filter(Boolean);return c.length>=2?c:null;}
  if(/\t/.test(s)){const c=s.split(/\t+/).map(x=>x.trim()).filter(Boolean);return c.length>=2?c:null;}
  if(/\s{3,}/.test(s)){const c=s.split(/\s{3,}/).map(x=>x.trim()).filter(Boolean);return c.length>=2?c:null;}
  return null;
 }
 function detectList(line){
  const s=String(line||"");
  if(patterns.task.test(s)) return "task-list";
  if(patterns.bullet.test(s)) return "bullet-list";
  if(patterns.decimal.test(s)) return "numbered-list";
  if(patterns.arabicLetter.test(s)) return "lettered-list";
  if(patterns.latinLetter.test(s)) return "lettered-list";
  if(patterns.roman.test(s)) return "roman-list";
  return null;
 }
 function inferIdea(line,index,lines){
  const t=norm(line);
  if(!t) return null;
  if(/^(?:الفكرة الرئيسية|الفكرة المحورية|المحور الرئيسي|الفكرة العامة|أولاً|اولا|الهدف الرئيسي|المبدأ الأساسي)\s*[:：-]?/.test(t)) return "main-idea";
  if(/^(?:فكرة فرعية|تفصيل|توضيح|مثال|ومن ذلك|ويتفرع عن ذلك|كما أن|بالإضافة إلى ذلك)\s*[:：-]?/.test(t)) return "supporting-idea";
  const next=norm(lines[index+1]||"");
  const short=t.length<=95 && !/[.!؟؛،]$/.test(t);
  if(short && next.length>100 && !detectList(line) && !patterns.caption.test(t)) return "possible-subheading";
  return null;
 }
 function analyze(lines,blocks){
  const out=blocks.map((b,i)=>({...b}));
  const tableRows=lines.map(tableCells);
  const tableCandidates=tableRows.map((cells,i)=>cells?i:-1).filter(i=>i>=0);
  const tableSet=new Set();
  for(let p=0;p<tableCandidates.length;){
   let q=p+1;
   while(q<tableCandidates.length && tableCandidates[q]===tableCandidates[q-1]+1) q++;
   if(q-p>=2) for(let k=p;k<q;k++) tableSet.add(tableCandidates[k]);
   p=q;
  }
  const counts=Object.create(null);
  for(let i=0;i<out.length;i++){
   const raw=String(lines[i]||""), t=norm(raw);
   let structure=null, detail={};
   if(tableSet.has(i)){structure="table-row";detail.cells=tableRows[i];detail.tableHeader=(i===Math.min(...[...tableSet].filter(x=>x<=i&&x>=0&&x===i))); }
   else {
    const list=detectList(raw);
    if(list){structure=list;const indent=(raw.match(/^\s*/)||[""])[0].replace(/\t/g,"    ").length;detail.indentLevel=Math.min(8,Math.floor(indent/2));detail.marker=(raw.match(/^[\s\[\]☐☑☒•●▪◦‣⁃*()（）A-Za-z٠-٩۰-۹0-9.-]+/)||[""])[0].trim();}
    else if(patterns.caption.test(t)){structure=/^(?:جدول|table)/i.test(t)?"table-caption":/^(?:شكل|رسم|figure|chart)/i.test(t)?"figure-caption":"image-caption";}
    else {const idea=inferIdea(raw,i,lines);if(idea) structure=idea;}
   }
   if(structure){
    out[i].structureType=structure;out[i].structureDetail=detail;
    out[i].signals=(out[i].signals||[]).concat("document-structure-"+structure);
    if(["task-list","lettered-list","roman-list"].includes(structure) && !["numbered-list","bullet-list"].includes(out[i].type)) out[i].type=structure;
    if(structure==="table-row" || structure==="table-caption" || structure==="figure-caption" || structure==="image-caption") out[i].type=structure;
    counts[structure]=(counts[structure]||0)+1;
   }
  }
  // Mark the first row of each detected contiguous table as its likely header, without assuming certainty.
  for(let i=0;i<out.length;i++) if(out[i].structureType==="table-row" && (i===0 || out[i-1].structureType!=="table-row")) out[i].structureDetail={...(out[i].structureDetail||{}),headerCandidate:true};
  const listGroups=[];let active=null;
  for(let i=0;i<out.length;i++){
   const kind=out[i].structureType;
   if(kind && /^(?:bullet-list|numbered-list|lettered-list|roman-list|task-list)$/.test(kind)){
    if(!active || active.kind!==kind || (out[i].structureDetail?.indentLevel||0)!==(active.indentLevel||0)){active={kind,start:i,count:0,indentLevel:out[i].structureDetail?.indentLevel||0};listGroups.push(active);}
    active.count++;out[i].listGroupId=listGroups.length-1;out[i].listLevel=active.indentLevel;
   }else active=null;
  }
  return {blocks:out,summary:{counts,listGroups:listGroups.map(x=>({...x})),tableRows:counts["table-row"]||0,captions:(counts["table-caption"]||0)+(counts["figure-caption"]||0)+(counts["image-caption"]||0),ideaBlocks:(counts["main-idea"]||0)+(counts["supporting-idea"]||0)+(counts["possible-subheading"]||0)}};
 }
 root.DocumentStructureIntelligence={version:"1.0.0",analyze,detectList,tableCells};
})(window);
