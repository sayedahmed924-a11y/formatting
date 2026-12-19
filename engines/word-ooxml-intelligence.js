/* Deep OOXML structure reader for DOCX. Additive and offline; source text is never rewritten. */
(function(root){
 "use strict";
 const textOf=n=>Array.from(n?.getElementsByTagNameNS("*","t")||[]).map(x=>x.textContent||"").join("");
 const attr=(n,name)=>n?.getAttribute(name)||"";
 const int=(v,d=1)=>{const n=parseInt(v,10);return Number.isFinite(n)?n:d;};
 function parseDocumentXml(xml){
  const doc=xml?.documentElement?xml:new DOMParser().parseFromString(String(xml||""),"application/xml");
  if(doc.getElementsByTagName("parsererror").length) throw new Error("Invalid WordprocessingML document.xml");
  const ns="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const tables=Array.from(doc.getElementsByTagNameNS(ns,"tbl")).map((tbl,ti)=>{
   const rows=Array.from(tbl.getElementsByTagNameNS(ns,"tr")).map((tr,ri)=>{
    const cells=Array.from(tr.getElementsByTagNameNS(ns,"tc")).map((tc,ci)=>{
     const props=tc.getElementsByTagNameNS(ns,"tcPr")[0];
     const spanNode=props?.getElementsByTagNameNS(ns,"gridSpan")[0];
     const mergeNode=props?.getElementsByTagNameNS(ns,"vMerge")[0];
     const merge=mergeNode? (attr(mergeNode,"val")==="restart"?"restart":"continue"):null;
     const paragraphs=Array.from(tc.getElementsByTagNameNS(ns,"p")).map(p=>textOf(p));
     return {index:ci,text:paragraphs.join("\n"),gridSpan:spanNode?int(attr(spanNode,"val")):1,verticalMerge:merge,paragraphs};
    });
    return {index:ri,cells};
   });
   const grid=tbl.getElementsByTagNameNS(ns,"tblGrid")[0];
   const columns=grid?Array.from(grid.getElementsByTagNameNS(ns,"gridCol")).length:Math.max(0,...rows.map(r=>r.cells.reduce((n,c)=>n+c.gridSpan,0)));
   return {index:ti,rows,columns,complex:rows.some(r=>r.cells.some(c=>c.gridSpan>1||c.verticalMerge)),rowCount:rows.length};
  });
  const paragraphs=Array.from(doc.getElementsByTagNameNS(ns,"body")[0]?.children||[]).filter(n=>n.localName==="p").map(p=>({text:textOf(p),style:attr(p.getElementsByTagNameNS(ns,"pStyle")[0],"val")||"Normal"}));
  const drawings=Array.from(doc.getElementsByTagNameNS("*","docPr")).map((n,i)=>{let p=n.parentNode;while(p&&p.localName!=="inline"&&p.localName!=="anchor")p=p.parentNode;const blip=p?.getElementsByTagNameNS("*","blip")[0];return {index:i,name:attr(n,"name"),description:attr(n,"descr"),title:attr(n,"title"),relationshipId:attr(blip,"embed")||attr(blip,"link")||null};});
  return {tables,paragraphs,drawings,summary:{tables:tables.length,complexTables:tables.filter(t=>t.complex).length,mergedCells:tables.reduce((n,t)=>n+t.rows.reduce((m,r)=>m+r.cells.filter(c=>c.gridSpan>1||c.verticalMerge).length,0),0),imagesAndDrawings:drawings.length}};
 }
 async function read(file,zipLib){
  if(!zipLib?.loadAsync) throw new Error("JSZip offline library is required to inspect Word structure.");
  const zip=await zipLib.loadAsync(file);
  const main=zip.file("word/document.xml");if(!main) throw new Error("Word document.xml was not found.");
  const xml=await main.async("string");
  const structure=parseDocumentXml(xml);
  const relFile=zip.file("word/_rels/document.xml.rels");
  const rels=relFile?await relFile.async("string"):"";
  const relDoc=rels?new DOMParser().parseFromString(rels,"application/xml"):null;
  const relMap=new Map(Array.from(relDoc?.getElementsByTagNameNS("*","Relationship")||[]).map(r=>[attr(r,"Id"),attr(r,"Target")]));
  const media=Object.keys(zip.files).filter(p=>/^word\/media\//i.test(p)&&!zip.files[p].dir);
  structure.drawings=structure.drawings.map(d=>({...d,mediaTarget:d.relationshipId?relMap.get(d.relationshipId)||null:null}));
  structure.mediaFiles=media;
  structure.summary.mediaFiles=media.length;
  return structure;
 }
 root.WordOOXMLIntelligence={version:"1.0.0",parseDocumentXml,read};
})(window);