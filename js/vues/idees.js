"use strict";
/* Boîte à idées : chaque membre validé dépose une idée pour le club (titre, texte, thème), les autres la soutiennent
   d'un « 💡 ». Le comité répond, lui donne un statut (à l'étude, retenue, réalisée…) et exporte toutes les idées en fiche
   (impression / PDF, page à garder, tableur). Le comité est prévenu de chaque nouvelle idée, l'auteur·rice de chaque réponse.
   Base : idees/{id} = {uid, pseudo, titre, texte, cat, statut, likes:{uid:true}, at, reponse, repPar, repAt}. */
const IDEE_CATS=[["cours","🎓","Cours & éducation"],["evenements","🎉","Événements & sorties"],["cabane","🏡","Cabane & terrain"],
  ["club","🐾","Vie du club"],["app","📱","L’app"],["autre","💡","Autre"]];
const IDEE_STATUTS=[["nouvelle","🆕","Nouvelle"],["etude","🔍","À l’étude"],["retenue","👍","Retenue"],["realisee","✅","Réalisée"],["non","💤","Pas pour l’instant"]];
const ideeCat=k=>IDEE_CATS.find(c=>c[0]===k)||IDEE_CATS[IDEE_CATS.length-1];
const ideeStatut=k=>IDEE_STATUTS.find(c=>c[0]===k)||IDEE_STATUTS[0];
const nbSoutiens=x=>Object.keys(x.likes||{}).length;
const jeSoutiens=x=>!!ME&&!!(x.likes||{})[ME.uid];
let IDEE_FILTRE="tout",IDEE_TRI="recent",IDEE_CAT="";

/* ---------- Écriture ---------- */
// patch : champs changés (null = champ effacé ; « likes.uid » = un soutien). En ligne, seuls ces champs partent (les règles le vérifient).
async function majIdee(id,patch){
  const cur=get("idees",id);if(!cur)return false;
  const n={...cur,likes:{...(cur.likes||{})}};
  Object.entries(patch).forEach(([k,v])=>{const[o,c]=k.startsWith("likes.")?[n.likes,k.slice(6)]:[n,k];if(v===null)delete o[c];else o[c]=v});
  S.idees.set(id,n);changed();
  if(MODE==="cloud"){const F=firebase.firestore.FieldValue;
    try{await DB.doc("idees/"+id).update(Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,v===null?F.delete():v])))}
    catch(e){S.idees.set(id,cur);changed();dbErr(e);return false}}
  else saveLocal();
  return true;
}
async function deposerIdee({titre,texte,cat}){
  const o={id:uid(),uid:ME.uid,pseudo:ME.pseudo||"",titre:titre.slice(0,120),texte:texte.slice(0,2000),cat,statut:"nouvelle",likes:{},at:new Date().toISOString()};
  S.idees.set(o.id,o);changed();
  if(MODE==="cloud"){try{await DB.doc("idees/"+o.id).set(clean(o))}catch(e){S.idees.delete(o.id);changed();dbErr(e);return null}}else saveLocal();
  // Le comité est prévenu (enveloppe + notification sur le téléphone).
  all("users").filter(u=>COMITE.includes(u.role)&&u.id!==ME.uid).forEach(u=>notifier(u.id,"💡 Nouvelle idée : "+o.titre,(ME.pseudo||"Un membre")+" a déposé une idée dans la boîte.","#idees/"+o.id));
  return o;
}
const soutenir=x=>majIdee(x.id,{["likes."+ME.uid]:jeSoutiens(x)?null:true});

/* ---------- Affichage ---------- */
function ideeHTML(x,i){
  const[ck,ce,cl]=ideeCat(x.cat),[sk,se,sl]=ideeStatut(x.statut),u=get("users",x.uid)||{};
  const moi=!!ME&&x.uid===ME.uid,n=nbSoutiens(x);
  return`<article class="idee c-${ck} s-${sk}${ARG===x.id?" focus":""}" id="idee-${esc(x.id)}" style="--tilt:${[-1.2,.8,-.5,1.1,-.9,.4][i%6]}deg">
    <div class="idee-h"><span class="idee-cat">${ce} ${esc(cl)}</span><span class="idee-st st-${sk}">${se} ${esc(sl)}</span></div>
    <h3>${esc(x.titre)}</h3>
    <p class="idee-t">${rich(x.texte)}</p>
    ${x.reponse?`<div class="idee-rep"><b>${ico("chat")} Réponse du comité</b>${x.repPar?` <span class="small muted">· ${esc(x.repPar)}</span>`:""}<p>${rich(x.reponse)}</p></div>`:""}
    <div class="idee-f">${avatar(u.pseudo||x.pseudo||"?",u.photo,"sm")}<span class="grow small"><b>${esc(u.pseudo||x.pseudo||"Un membre")}</b><br><span class="muted">${esc(fmtAgo(x.at))}</span></span>
      <button class="soutien${jeSoutiens(x)?" on":""}" data-like="${esc(x.id)}" aria-pressed="${jeSoutiens(x)}" aria-label="Soutenir cette idée">💡 <b>${n}</b></button></div>
    ${isComite()||(moi&&x.statut==="nouvelle")?`<div class="idee-a row wrap">
      ${isComite()?`<button class="btn sm" data-rep="${esc(x.id)}">${ico("chat")} ${x.reponse?"Modifier la réponse":"Répondre"}</button>`:""}
      ${moi&&x.statut==="nouvelle"?`<button class="btn sm ghost" data-edidee="${esc(x.id)}">${ico("edit")} Modifier</button>`:""}
      <button class="iconbtn" data-delidee="${esc(x.id)}" aria-label="Supprimer l’idée">${ico("trash")}</button></div>`:""}
  </article>`;
}
function ideesFiltrees(){
  let l=all("idees");
  if(IDEE_FILTRE!=="tout")l=l.filter(x=>(x.statut||"nouvelle")===IDEE_FILTRE);
  if(IDEE_CAT)l=l.filter(x=>ideeCat(x.cat)[0]===IDEE_CAT);
  return l.sort((a,b)=>IDEE_TRI==="top"?nbSoutiens(b)-nbSoutiens(a)||String(b.at).localeCompare(a.at):String(b.at).localeCompare(a.at));
}
VIEWS.idees={t:"Boîte à idées",r(){
  const lock=membersOnly("La boîte à idées");if(lock)return`<p class="lead">Une idée pour le club ? Une envie de cours, de sortie, une amélioration pour la cabane ? Dépose-la ici.</p>${lock}`;
  const tous=all("idees"),l=ideesFiltrees();
  const nb=k=>tous.filter(x=>(x.statut||"nouvelle")===k).length;
  return`<div class="idee-hero"><div class="grow"><p class="lead">Une envie de cours, de sortie, une amélioration pour la cabane ou pour l’app ? Dépose ton idée : tout le monde peut la soutenir d’un 💡, et le comité y répond.</p></div>
      ${isComite()&&tous.length?`<button class="btn" id="ideeExport">${ico("download")} Exporter la fiche</button>`:""}</div>
    <form class="card idee-new" id="ideeForm">
      <div class="idee-new-h">💡 <b>J’ai une idée !</b></div>
      <input id="iTitre" maxlength="120" placeholder="En quelques mots : « Un cours de pistage le dimanche »" required>
      <textarea id="iTexte" rows="3" maxlength="2000" placeholder="Explique ton idée : pourquoi, pour qui, comment…" required></textarea>
      <div class="chips idee-cats" role="radiogroup" aria-label="Thème">${IDEE_CATS.map(([k,e,lb],i)=>`<label class="chip"><input type="radio" name="iCat" value="${k}"${i===IDEE_CATS.length-1?" checked":""}> ${e} ${esc(lb)}</label>`).join("")}</div>
      <div class="row end"><button class="btn primary">${ico("send")} Déposer mon idée</button></div>
    </form>
    <div class="row between wrap idee-bar">
      <div class="seg">${[["tout","Toutes",tous.length],...IDEE_STATUTS.map(([k,e,lb])=>[k,e+" "+lb,nb(k)])].filter(([k,,n])=>k==="tout"||n).map(([k,lb,n])=>`<button data-filtre="${k}" class="${IDEE_FILTRE===k?"on":""}">${esc(lb)} <span class="muted">${n}</span></button>`).join("")}</div>
      <div class="row wrap"><select id="iCatF" aria-label="Thème"><option value="">Tous les thèmes</option>${IDEE_CATS.map(([k,e,lb])=>`<option value="${k}"${IDEE_CAT===k?" selected":""}>${e} ${esc(lb)}</option>`).join("")}</select>
        <select id="iTri" aria-label="Trier"><option value="recent">Plus récentes</option><option value="top"${IDEE_TRI==="top"?" selected":""}>Plus soutenues</option></select></div>
    </div>
    ${l.length?`<div class="idees">${l.map(ideeHTML).join("")}</div>`
      :`<div class="card soft center idee-vide"><div class="idee-vide-e">📭</div><p>${tous.length?"Aucune idée avec ces filtres.":"La boîte est encore vide. À toi de déposer la première idée !"}</p></div>`}`;
},bind(m){
  if(!isMember())return;
  const f=$("#ideeForm",m);
  f.onsubmit=async e=>{e.preventDefault();const titre=$("#iTitre",m).value.trim(),texte=$("#iTexte",m).value.trim();if(!titre||!texte)return;
    const btn=$("button.primary",f);btn.disabled=true;
    const o=await deposerIdee({titre,texte,cat:(f.elements.iCat.value||"autre")});btn.disabled=false;
    if(o){f.reset();IDEE_FILTRE="tout";toast("Idée déposée, merci ! 💡");rerender()}};
  $$("[data-filtre]",m).forEach(b=>b.onclick=()=>{IDEE_FILTRE=b.dataset.filtre;rerender()});
  $("#iTri",m).onchange=e=>{IDEE_TRI=e.target.value;rerender()};
  $("#iCatF",m).onchange=e=>{IDEE_CAT=e.target.value;rerender()};
  $$("[data-like]",m).forEach(b=>b.onclick=()=>{const x=get("idees",b.dataset.like);if(x)soutenir(x)});
  $$("[data-rep]",m).forEach(b=>b.onclick=()=>repondreIdee(get("idees",b.dataset.rep)));
  $$("[data-edidee]",m).forEach(b=>b.onclick=()=>{const x=get("idees",b.dataset.edidee);
    editSheet("Modifier mon idée",[{k:"titre",l:"Titre",req:true},{k:"texte",l:"Mon idée",t:"textarea",req:true,rows:5},{k:"cat",l:"Thème",t:"select",o:IDEE_CATS.map(([k,e,lb])=>[k,e+" "+lb])}],x,
      {save:async v=>{await majIdee(x.id,{titre:v.titre.slice(0,120),texte:v.texte.slice(0,2000),cat:v.cat,modifie:new Date().toISOString()})}})});
  $$("[data-delidee]",m).forEach(b=>b.onclick=async()=>{const x=get("idees",b.dataset.delidee);if(await confirmBox(`Supprimer l’idée « ${x.titre} » ?`))del("idees",x.id)});
  const ex=$("#ideeExport",m);if(ex)ex.onclick=exportIdees;
  // Arrivée depuis une notification : on montre l'idée.
  if(ARG){const el=$("#idee-"+CSS.escape(ARG),m);if(el)setTimeout(()=>el.scrollIntoView({behavior:"smooth",block:"center"}),150)}
}};
function repondreIdee(x){
  if(!x)return;
  const s=sheet("Réponse du comité",`<p><b>${esc(x.titre)}</b></p><form class="form" id="repF">
    <div class="f"><label for="rSt">Statut</label><select id="rSt">${IDEE_STATUTS.map(([k,e,lb])=>`<option value="${k}"${(x.statut||"nouvelle")===k?" selected":""}>${e} ${esc(lb)}</option>`).join("")}</select></div>
    <div class="f"><label for="rTx">Réponse (visible par tous les membres)</label><textarea id="rTx" rows="4" maxlength="2000" placeholder="Merci pour l’idée ! On en parle à la prochaine séance du comité…">${esc(x.reponse||"")}</textarea></div>
    <div class="row end full"><button type="button" class="btn" data-close>Annuler</button><button class="btn primary">Enregistrer</button></div></form>`);
  $("#repF",s).onsubmit=async e=>{e.preventDefault();
    const statut=$("#rSt",s).value,reponse=$("#rTx",s).value.trim().slice(0,2000);
    const ok=await majIdee(x.id,{statut,reponse:reponse||null,repPar:reponse?(ME.pseudo||""):null,repAt:new Date().toISOString()});
    closeSheet();if(!ok)return;toast("Réponse enregistrée");
    if(x.uid!==ME.uid&&(statut!==x.statut||reponse!==(x.reponse||"")))
      notifier(x.uid,"💡 Ton idée « "+x.titre.slice(0,60)+" » : "+ideeStatut(statut)[2],reponse?reponse.slice(0,200):"Le comité a mis à jour ton idée.","#idees/"+x.id);
  };
}

/* ---------- Export en fiche (comité) ---------- */
async function logoData(){
  try{const b=await(await fetch("img/logo-noir.png")).blob();return await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.onerror=()=>r("");f.readAsDataURL(b)})}catch(e){return""}
}
function ficheIdees(logo){
  const l=all("idees").sort((a,b)=>nbSoutiens(b)-nbSoutiens(a)||String(b.at).localeCompare(a.at));
  const d=new Date(),date=`${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`;
  const parSt=IDEE_STATUTS.map(([k,e,lb])=>[k,e,lb,l.filter(x=>(x.statut||"nouvelle")===k)]).filter(g=>g[3].length);
  const qui=x=>(get("users",x.uid)||{}).pseudo||x.pseudo||"Un membre";
  return`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Boîte à idées – Boxer Club Vaud – ${esc(date)}</title><style>
@page{size:A4;margin:14mm}
body{font:13px/1.45 "Nunito Sans",system-ui,-apple-system,"Segoe UI",sans-serif;color:#1A1410;margin:0 auto;max-width:800px;padding:20px}
header{display:flex;align-items:center;gap:16px;border-bottom:3px solid #C8873A;padding-bottom:10px;margin-bottom:14px}
header img{height:46px} header h1{font:600 22px "Oswald","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.04em;margin:0}
header p{margin:2px 0 0;color:#6F6458}
.resume{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}.resume span{background:#F4ECE0;border-radius:999px;padding:3px 10px;font-weight:700}
h2{font:600 16px "Oswald","Arial Narrow",sans-serif;text-transform:uppercase;letter-spacing:.04em;margin:18px 0 8px;color:#9A5E1C}
.i{border:1px solid #E9DFD1;border-left:5px solid #C8873A;border-radius:8px;padding:9px 12px;margin:0 0 9px;break-inside:avoid}
.i h3{margin:0 0 2px;font-size:14px}.m{color:#6F6458;font-size:11.5px}.t{margin:5px 0 0;white-space:pre-wrap}
.r{margin:6px 0 0;padding:6px 9px;background:#F4ECE0;border-radius:6px;white-space:pre-wrap}
footer{margin-top:18px;color:#6F6458;font-size:11px;text-align:center}
</style></head><body>
<header>${logo?`<img alt="Boxer Club Vaud" src="${logo}">`:""}<div><h1>Boîte à idées</h1><p>Boxer Club Vaud · fiche du ${esc(date)} · ${l.length} idée${l.length>1?"s":""}</p></div></header>
<div class="resume">${parSt.map(([k,e,lb,g])=>`<span>${e} ${esc(lb)} : ${g.length}</span>`).join("")}</div>
${parSt.map(([k,e,lb,g])=>`<h2>${e} ${esc(lb)}</h2>${g.map(x=>{const[,ce,cl]=ideeCat(x.cat);
  return`<div class="i"><h3>${esc(x.titre)}</h3><div class="m">${ce} ${esc(cl)} · ${esc(qui(x))} · ${esc(fmtDayY(String(x.at).slice(0,10)))} · 💡 ${nbSoutiens(x)} soutien${nbSoutiens(x)>1?"s":""}</div>
  <p class="t">${esc(x.texte)}</p>${x.reponse?`<p class="r"><b>Réponse du comité${x.repPar?" ("+esc(x.repPar)+")":""} :</b> ${esc(x.reponse)}</p>`:""}</div>`}).join("")}`).join("")}
<footer>Boîte à idées de l’app du Boxer Club Vaud</footer></body></html>`;
}
const csvIdees=()=>{const q=v=>'"'+String(v??"").replace(/"/g,'""')+'"';
  return[["Date","Titre","Idée","Thème","Auteur·rice","Soutiens","Statut","Réponse du comité"].map(q).join(";"),
    ...all("idees").sort((a,b)=>String(a.at).localeCompare(b.at)).map(x=>[String(x.at).slice(0,10),x.titre,x.texte,ideeCat(x.cat)[2],(get("users",x.uid)||{}).pseudo||x.pseudo,nbSoutiens(x),ideeStatut(x.statut)[2],x.reponse||""].map(q).join(";"))].join("\r\n")};
function exportIdees(){
  const s=sheet("Exporter la boîte à idées",`<p class="small">Toutes les idées (${all("idees").length}), classées par statut puis par nombre de soutiens, avec les réponses du comité.</p>
    <div class="list"><button class="card row" id="exPrint">${ico("file")}<span class="grow"><b>Imprimer ou enregistrer en PDF</b><br><span class="small muted">Une fiche A4 prête à imprimer ou à joindre à un PV.</span></span></button>
    <button class="card row" id="exHtml">${ico("download")}<span class="grow"><b>Télécharger la fiche</b><br><span class="small muted">Une page qui s’ouvre sur n’importe quel appareil, même sans l’app.</span></span></button>
    <button class="card row" id="exCsv">${ico("coins")}<span class="grow"><b>Tableur (CSV)</b><br><span class="small muted">Pour Excel ou Numbers : une ligne par idée.</span></span></button></div>`);
  const nom="boite-a-idees-boxer-club-vaud-"+today();
  $("#exPrint",s).onclick=async()=>{const html=ficheIdees(await logoData());
    const fr=document.createElement("iframe");fr.style.cssText="position:fixed;right:0;bottom:0;width:0;height:0;border:0";document.body.appendChild(fr);
    fr.onload=()=>{setTimeout(()=>{try{fr.contentWindow.focus();fr.contentWindow.print()}catch(e){toast("Impression impossible ici : choisis « Télécharger la fiche ».","bad")}setTimeout(()=>fr.remove(),60e3)},300)};
    fr.srcdoc=html;closeSheet()};
  $("#exHtml",s).onclick=async()=>{const html=ficheIdees(await logoData());
    await telechargerFichier({nom:nom+".html",type:"text/html",data:"data:text/html;charset=utf-8;base64,"+btoa(unescape(encodeURIComponent(html)))});closeSheet()};
  $("#exCsv",s).onclick=()=>{telecharger(nom+".csv",csvIdees());closeSheet()};
}
