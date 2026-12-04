// Garde l'application disponible hors connexion (les données passent par le cache de Firestore).
// Changer le numéro de version à chaque mise en ligne pour forcer la mise à jour sur les téléphones.
const C="bcv-v43";
const FILES=["./","index.html","css/app.css","firebase-config.js","manifest.webmanifest","icon-192.png","icon-512.png","icon-maskable-512.png","apple-touch-icon.png","favicon.ico",
  "img/logo-noir.png","img/logo-blanc.png","img/favicon.png","img/qr-adhesion.png",
  "js/outils.js","js/donnees.js","js/rappels.js","js/vocal.js","js/push.js","js/vues/vitrine.js","js/vues/cours.js","js/vues/chiots.js","js/vues/wiki.js","js/vues/membres.js","js/vues/messages.js","js/vues/compta.js","js/vues/cabane.js","js/vues/galerie.js","js/vues/idees.js","js/app.js",
  "vendor/firebase-app-compat.js","vendor/firebase-auth-compat.js","vendor/firebase-firestore-compat.js"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
// Réseau d'abord (toujours la dernière version), cache en secours sans connexion.
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET")return;const u=new URL(e.request.url);
  if(u.origin!==location.origin&&u.host!=="fonts.googleapis.com"&&u.host!=="fonts.gstatic.com")return;
  const req=e.request.mode==="navigate"?new Request(e.request.url,{cache:"no-cache",credentials:"same-origin"}):new Request(e.request,{cache:"no-cache"});
  e.respondWith(fetch(req).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request)));
});
// Notification push (envoyée par le relais, voir push/worker.js) : elle s'affiche même quand l'app est fermée.
// Si l'app est déjà ouverte à l'écran, elle signale elle-même le message (sauf sur iPhone, qui exige d'afficher chaque push).
self.addEventListener("push",e=>{
  let d={};try{d=e.data?e.data.json():{}}catch(x){d={texte:e.data&&e.data.text()}}
  const ios=/iphone|ipad|ipod|macintosh/i.test(self.navigator.userAgent)&&!/chrome|android/i.test(self.navigator.userAgent);
  e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async l=>{
    // Le test (Mon compte) s'affiche toujours : on le lance justement avec l'app ouverte.
    if(!ios&&d.tag!=="test"&&l.some(c=>c.visibilityState==="visible"&&c.focused))return;
    // Plusieurs messages de la même conversation : une seule notification qui les empile (les 5 derniers), comme WhatsApp.
    const ligne=(d.qui?d.qui+" : ":"")+(d.texte||"");
    const old=d.tag?(await self.registration.getNotifications({tag:d.tag}))[0]:null;
    const n=old&&old.data&&old.data.n?old.data.n+1:1,lignes=[...(old&&old.data&&old.data.l)||[],ligne].slice(-5);
    const titre=(n>1&&d.groupe?d.groupe:d.titre||"Boxer Club Vaud")+(n>1?" ("+n+" messages)":"");
    return self.registration.showNotification(titre,{body:n>1?lignes.join("\n"):d.texte||"",tag:d.tag||undefined,renotify:!!d.tag,
      icon:"icon-192.png",badge:"img/favicon.png",timestamp:d.t||Date.now(),data:{url:d.url||"#boite",t:d.t||Date.now(),n,l:lignes}});
  }));
});
// Le téléphone a renouvelé l'abonnement : l'app le réenregistrera à sa prochaine ouverture.
self.addEventListener("pushsubscriptionchange",()=>{});
// Toucher une notification ouvre l'app au bon endroit (agenda, tchat, message…) et la notification disparaît.
self.addEventListener("notificationclick",e=>{
  e.notification.close();
  const url="./"+String((e.notification.data&&e.notification.data.url)||"#agenda").replace(/^\.?\//,"");
  e.waitUntil(self.clients.matchAll({type:"window"}).then(l=>{const w=l[0];if(w){w.focus();w.navigate&&w.navigate(url)}else self.clients.openWindow(url)}));
});
