const F=[
{id:1,sev:"High",t:"Duplicate row",d:"P002 appears twice with identical values (rows 3 and 4). Proposed: remove the second copy in the reviewed version."},
{id:2,sev:"High",t:"Impossible value",d:"age = 121 for P005 (row 6). Not corrected automatically; flagged for your review."},
{id:3,sev:"Medium",t:"Number word in numeric column",d:"age = \"forty\" for P002. Proposed: convert to 40, with the original kept untouched."},
{id:4,sev:"Medium",t:"Missing-value token",d:"age = \"nan\" for P004 is treated as missing. Proposed: standardise to a blank."},
{id:5,sev:"Low",t:"Trailing whitespace",d:"occupation \"Teacher  \" (row 2). Proposed: trim whitespace."},
{id:6,sev:"Low",t:"Inconsistent category case",d:"status mixes \"Active\" and \"active\". Proposed: standardise to \"Active\"."},
{id:7,sev:"Medium",t:"Invalid date",d:"consent_date \"not-a-date\" for P004. Review-only: no safe automatic fix."}];
const st={};const box=document.getElementById("findings");
function render(){
box.innerHTML="";let n=0;
F.forEach(f=>{const s=st[f.id];if(s)n++;
const el=document.createElement("div");el.className="finding"+(s?" done":"");
el.innerHTML=`<div><h4>${f.t} <span class="sev">${f.sev}</span></h4><p>${f.d}</p></div><div class="acts"><button class="${s==="acc"?"on":""}" data-id="${f.id}" data-a="acc" aria-pressed="${s==="acc"}">Accept</button><button class="rej ${s==="rej"?"on":""}" data-id="${f.id}" data-a="rej" aria-pressed="${s==="rej"}">Reject</button></div>`;
box.appendChild(el)});
const pct=Math.round(n/F.length*100);
document.getElementById("meterbar").style.width=pct+"%";
document.getElementById("meterlabel").textContent=`${n} of ${F.length} findings reviewed (${pct}%)`;
const acc=F.filter(f=>st[f.id]==="acc").length;
document.getElementById("summary").textContent=n===F.length?`Review complete: ${acc} accepted, ${n-acc} rejected. In the real app, a reviewed copy and R script are rebuilt from the untouched original.`:"Accept or reject each finding. Nothing here changes any real file.";
}
box.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;const id=+b.dataset.id;st[id]=st[id]===b.dataset.a?undefined:b.dataset.a;render();
const nb=box.querySelector(`button[data-id="${id}"][data-a="${b.dataset.a}"]`);nb&&nb.focus()});
document.getElementById("reset").onclick=()=>{for(const k in st)delete st[k];render()};
render();
