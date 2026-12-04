"use strict";
/* ---------- Notifications push : comme WhatsApp, elles arrivent même quand l'app est fermée ----------
   Chaque téléphone qui accepte les notifications s'abonne auprès de son navigateur (Chrome, Safari…).
   L'abonnement est gardé dans Firestore, push/{uid} : {abos:{appareil:{endpoint,p256dh,auth,at}}, muet:{tchat:true…}}.
   Quand quelqu'un écrit, son app demande au relais (Cloudflare Worker, voir push/worker.js) d'envoyer la notification.
   L'adresse du relais se règle dans Réglages (CFG.pushUrl). On coupe les notifications dans l'app (Mon compte)
   ou dans les réglages du téléphone, comme pour n'importe quelle app. */
const PUSH_CATS=[["tchat","Tchat général"],["groupe","Groupes de discussion"],["prive","Messages privés"],["notif","Notifications de l’app (agenda, notes de frais, idées…)"]];
const pushPossible=()=>"serviceWorker" in navigator&&"PushManager" in window&&notifSupported()&&location.protocol==="https:";
const pushPret=()=>MODE==="cloud"&&!!CFG.pushUrl&&pushPossible();
const appareilId=()=>ls("bcv-appareil")||ls("bcv-appareil",uid());
const pushVoulu=()=>ls("bcv-push")!=="0";
let PUSH_ETAT=""; // "" inconnu, "on" abonné sur cet appareil, "off" pas abonné
const pushActif=()=>PUSH_ETAT==="on";
const MON_PUSH={muet:{}}; // préférences (catégories coupées), lues dans push/{moi}

const octetsB64u=t=>{t=String(t).replace(/-/g,"+").replace(/_/g,"/");while(t.length%4)t+="=";return Uint8Array.from(atob(t),c=>c.charCodeAt(0))};
const cleServeur=async()=>{
  const r=await fetch(CFG.pushUrl,{cache:"no-store"});const j=await r.json();
  if(!j.cle)throw new Error("Le relais des notifications n’est pas encore prêt (clé VAPID manquante).");
  return j.cle;
};
async function enregistrerAbo(sub){
  const j=sub.toJSON();
  await DB.doc("push/"+ME.uid).set({abos:{[appareilId()]:{endpoint:j.endpoint,p256dh:j.keys.p256dh,auth:j.keys.auth,at:new Date().toISOString(),
    app:standalone()?"app":"web",os:isIOS()?"ios":isAndroid()?"android":"autre"}}},{merge:true});
  ls("bcv-push-at",today());
}
// Abonne cet appareil (après l'autorisation des notifications). silencieux = au démarrage, sans message.
async function activerPush(silencieux){
  if(!pushPret()||!ME||!isMember())return false;
  try{
    if(Notification.permission!=="granted"){if(silencieux)return false;
      const p=await Notification.requestPermission();if(p!=="granted"){toast("Notifications refusées : tu peux les réactiver dans les réglages du téléphone.","bad");return false}}
    const reg=await navigator.serviceWorker.ready;const cle=await cleServeur();
    let sub=await reg.pushManager.getSubscription();
    // Nouvelle clé du relais : l'ancien abonnement ne marche plus, on le refait.
    if(sub&&ls("bcv-push-cle")!==cle){await sub.unsubscribe().catch(()=>{});sub=null}
    const neuf=!sub;
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:octetsB64u(cle)});
    ls("bcv-push-cle",cle);ls("bcv-push","1");
    if(neuf||ls("bcv-push-at")!==today()||ls("bcv-push-uid")!==ME.uid)await enregistrerAbo(sub);
    ls("bcv-push-uid",ME.uid);PUSH_ETAT="on";
    if(!silencieux)toast("Notifications activées 🐾 Tu seras prévenu·e même app fermée.");
    return true;
  }catch(e){console.warn("push",e);PUSH_ETAT="off";if(!silencieux)toast(e.message||"Impossible d’activer les notifications sur ce téléphone.","bad");return false}
}
async function desactiverPush(){
  ls("bcv-push","0");PUSH_ETAT="off";
  try{const reg=await navigator.serviceWorker.ready;const sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe()}catch(e){}
  if(ME&&MODE==="cloud")await DB.doc("push/"+ME.uid).update({["abos."+appareilId()]:firebase.firestore.FieldValue.delete()}).catch(()=>{});
  toast("Notifications coupées sur ce téléphone.");
}
// Au démarrage : on garde l'abonnement à jour, on lit ses préférences et on oublie les appareils muets depuis 3 mois.
let PUSH_INIT="";
async function initPush(){
  if(!ME||!isMember()||MODE!=="cloud"||PUSH_INIT===ME.uid)return;PUSH_INIT=ME.uid;
  try{const s=await DB.doc("push/"+ME.uid).get();const d=s.exists?s.data():{};MON_PUSH.muet=d.muet||{};
    const vieux=Object.entries(d.abos||{}).filter(([k,a])=>k!==appareilId()&&(!a.at||Date.now()-new Date(a.at)>90*864e5)).map(([k])=>k);
    if(vieux.length)DB.doc("push/"+ME.uid).update(Object.fromEntries(vieux.map(k=>["abos."+k,firebase.firestore.FieldValue.delete()]))).catch(()=>{});
  }catch(e){}
  if(pushPret()&&pushVoulu()&&Notification.permission==="granted")await activerPush(true);else PUSH_ETAT="off";
  changed();
}
async function setPushMuet(cat,muet){
  MON_PUSH.muet={...MON_PUSH.muet,[cat]:muet};
  await DB.doc("push/"+ME.uid).set({muet:{[cat]:muet}},{merge:true}).catch(dbErr);
}
/* Envoi : to = liste d'uid. Sans relais configuré (ou en mode essai), rien ne part : les notifications de l'app restent. */
// qui / groupe : pour empiler plusieurs messages d'une même conversation dans une seule notification.
async function envoyerPush(to,{titre,texte="",url="#boite",tag="",cat="",qui="",groupe=""}){
  if(MODE!=="cloud"||!CFG.pushUrl||!ME||!AUTH||!AUTH.currentUser)return;
  const l=[...new Set((to||[]).filter(u=>u&&u!==ME.uid))];if(!l.length)return;
  try{
    const jeton=await AUTH.currentUser.getIdToken();
    for(let i=0;i<l.length;i+=15){
      fetch(CFG.pushUrl,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+jeton},
        body:JSON.stringify({to:l.slice(i,i+15),titre:String(titre||"").slice(0,120),texte:String(texte||"").slice(0,240),url,tag,cat,qui,groupe})}).catch(e=>console.warn("push",e));
    }
  }catch(e){console.warn("push",e)}
}
// Test depuis Réglages ou Mon compte : une notification envoyée à soi-même (passe par le relais).
async function testerPush(){
  if(!CFG.pushUrl){toast("Ajoute d’abord l’adresse du relais dans Réglages.","bad");return}
  try{const jeton=await AUTH.currentUser.getIdToken();
    const r=await fetch(CFG.pushUrl,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+jeton},
      body:JSON.stringify({to:[ME.uid],titre:"Boxer Club Vaud 🐾",texte:"Les notifications marchent ! Ferme l’app : elles arriveront quand même.",url:"#compte",tag:"test"})});
    const j=await r.json().catch(()=>({}));
    if(r.status===403)toast("La base refuse la lecture des abonnements : republie les règles Firestore (Console Firebase › Firestore › Règles › Publier).","bad");
    else if(!r.ok||!j.ok)toast("Le relais répond : "+(j.err||r.status),"bad");
    else if(j.envoyes)toast(`Notification envoyée à ${j.envoyes} appareil${j.envoyes>1?"s":""} : elle arrive dans quelques secondes.`);
    else if(pushActif())toast("Le service de notifications du téléphone a refusé l’envoi. Touche « Couper sur ce téléphone », puis « Activer les notifications », et réessaie.","bad");
    else toast("Aucun appareil abonné : active d’abord les notifications sur ce téléphone.","bad");
  }catch(e){toast("Relais injoignable : vérifie son adresse.","bad")}
}
const membresValides=()=>all("users").filter(u=>MEMBERS.includes(u.role)).map(u=>u.id);
