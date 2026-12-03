// Boîte à idées et notifications push, contre les émulateurs Firebase (auth + firestore avec firestore.rules).
// Le relais push/worker.js tourne ici dans Node, branché sur l'émulateur ; un faux service push local reçoit les envois.
// Usage : python3 -m http.server 8765 dans le dossier de l'app, puis
//   npx firebase emulators:exec --project demo-bcv --only firestore,auth "node tools/test-idees-push.js"
const {chromium}=require('playwright');
const http=require('http');
const U='http://localhost:8765/',RELAIS='https://relais.test/';
const CONF='window.BCV_FIREBASE_CONFIG={apiKey:"demo-key",authDomain:"demo-bcv.firebaseapp.com",projectId:"demo-bcv"};window.BCV_EMULATEUR=true;';
let fails=0;const ok=(c,m)=>{console.log((c?'OK  ':'FAIL')+' '+m);if(!c)fails++};
(async()=>{
  const worker=(await import('../push/worker.js')).default;
  // Clé VAPID : la page du relais sans secret en fabrique une.
  const cle=(await (await worker.fetch(new Request(RELAIS),{})).text()).match(/<textarea[^>]*>([^<]+)</)[1];
  const ENV={VAPID:cle,PROJET:'demo-bcv',FIRESTORE_URL:'http://localhost:8080'};
  // Faux service push : on garde ce qu'il reçoit.
  const recus=[];const srv=http.createServer((q,r)=>{let n=0;q.on('data',c=>n+=c.length);q.on('end',()=>{recus.push({url:q.url,auth:q.headers.authorization,enc:q.headers['content-encoding'],n});r.writeHead(201);r.end()})});
  await new Promise(r=>srv.listen(9977,r));
  const appels=[];
  const b=await chromium.launch();
  const mk=async()=>{const ctx=await b.newContext({viewport:{width:1200,height:850}});
    await ctx.route('**/firebase-config.js',r=>r.fulfill({body:CONF,contentType:'application/javascript'}));
    // Le relais : la requête de l'app passe au vrai code du Worker.
    await ctx.route(RELAIS+'**',async r=>{const q=r.request();
      const req=new Request(q.url(),{method:q.method(),headers:q.headers(),body:q.method()==='POST'?q.postData():undefined});
      if(q.method()==='POST')appels.push(JSON.parse(q.postData()));
      const res=await worker.fetch(req,ENV);r.fulfill({status:res.status,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:await res.text()})});
    const p=await ctx.newPage();p.on('pageerror',e=>console.log('PAGEERROR',e.message));return p};
  const go=async(p,h)=>{await p.evaluate(h=>location.hash=h,h);await p.waitForTimeout(700)};
  const reg=async(p,pseudo,mail)=>{await p.goto(U+'#compte/inscription');await p.waitForTimeout(1200);
    await p.fill('#rPseudo',pseudo);await p.fill('#rMail',mail);await p.fill('#rPass','secret123');await p.fill('#dNom','Chien de '+pseudo);
    await p.click('#regForm button.primary');await p.waitForTimeout(2500)};
  const tryW=(p,fn,arg)=>p.evaluate(`(async()=>{try{await (${fn.toString()})(${JSON.stringify(arg)});return 'ok'}catch(e){return 'ERR '+(e.code||'')+' '+e.message}})()`);
  const moi=p=>p.evaluate(()=>firebase.auth().currentUser.uid);

  const A=await mk();await reg(A,'Lolo','lolo@test.ch');const aU=await moi(A);
  const B=await mk();await reg(B,'Bob','bob@test.ch');const bU=await moi(B);
  const C=await mk();await reg(C,'Cleo','cleo@test.ch');const cU=await moi(C);
  await go(A,'#reglages');await A.waitForTimeout(800);await A.click(`[data-ok="${bU}"]`);await A.waitForTimeout(1500);

  // ----- Boîte à idées -----
  await go(C,'#idees');ok(!!(await C.$('.lock')),'boîte à idées fermée au compte en attente');
  await B.waitForTimeout(1000);await go(B,'#idees');
  await B.fill('#iTitre','Cours de pistage');await B.fill('#iTexte','Une fois par mois le dimanche.');await B.click('label.chip:has(input[value=cours])');
  await B.click('#ideeForm button.primary');await B.waitForTimeout(1500);
  ok((await B.$$('.idee')).length===1,'idée déposée');
  const idee=await B.evaluate(()=>all('idees')[0].id);
  await A.waitForTimeout(800);await go(A,'#idees');
  ok((await A.textContent('.idees')).includes('Cours de pistage'),'le comité voit l’idée');
  ok(await A.evaluate(()=>mesNotifs().some(n=>n.titre.includes('Nouvelle idée')&&n.lien.startsWith('#idees/'))),'comité prévenu de la nouvelle idée');
  await A.click(`[data-like="${idee}"]`);await A.waitForTimeout(1200);
  ok(await B.evaluate(id=>Object.keys(get('idees',id).likes||{}).length===1,idee),'soutien enregistré et vu par l’auteur');
  let r=await tryW(B,(a)=>firebase.firestore().doc('idees/'+a.id).update({['likes.'+a.u]:true}),{id:idee,u:cU});
  ok(r.includes('permission'),'on ne soutient pas au nom d’un autre');
  r=await tryW(B,(id)=>firebase.firestore().doc('idees/'+id).update({statut:'retenue'}),idee);ok(r.includes('permission'),'un·e adhérent·e ne change pas le statut');
  r=await tryW(B,(id)=>firebase.firestore().doc('idees/'+id).update({texte:'Deux fois par mois',modifie:'x'}),idee);ok(r==='ok','l’auteur·rice modifie son idée nouvelle');
  r=await tryW(B,()=>firebase.firestore().collection('idees').add({uid:firebase.auth().currentUser.uid,pseudo:'Bob',titre:'x',texte:'y',cat:'autre',statut:'retenue',likes:{},at:'1'}));
  ok(r.includes('permission'),'une nouvelle idée ne peut pas naître « retenue »');
  r=await tryW(B,()=>firebase.firestore().collection('idees').add({uid:firebase.auth().currentUser.uid,pseudo:'Lolo',titre:'x',texte:'y',cat:'autre',statut:'nouvelle',likes:{},at:'1'}));
  ok(r.includes('permission'),'on ne dépose pas une idée sous le pseudo d’un autre');
  await A.click(`[data-rep="${idee}"]`);await A.selectOption('#rSt','retenue');await A.fill('#rTx','Super, on organise ça au printemps !');await A.click('#repF button.primary');await A.waitForTimeout(1500);
  ok((await B.textContent('.idees')).includes('Super, on organise'),'réponse du comité visible');
  ok(await B.evaluate(()=>mesNotifs().some(n=>n.titre.includes('Ton idée')&&n.titre.includes('Retenue'))),'auteur·rice prévenu·e de la réponse');
  r=await tryW(B,(id)=>firebase.firestore().doc('idees/'+id).update({texte:'Changé',modifie:'x'}),idee);ok(r.includes('permission'),'idée retenue : plus modifiable par l’auteur·rice');
  await A.click('#ideeExport');await A.waitForTimeout(300);
  const fiche=await A.evaluate(()=>ficheIdees(''));ok(fiche.includes('Cours de pistage')&&fiche.includes('Réponse du comité')&&fiche.includes('Retenue'),'fiche d’export complète');
  ok(await A.evaluate(()=>csvIdees().split('\r\n').length===2),'export tableur (une ligne par idée)');
  await A.evaluate(()=>closeSheet());

  // ----- Abonnements push : règles -----
  const abo=(id)=>({abos:{tel1:{endpoint:'http://localhost:9977/'+id,p256dh:'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',auth:'tBHItJI5svbpez7KI4CCXg',at:new Date().toISOString()}}});
  r=await tryW(B,(a)=>firebase.firestore().doc('push/'+a.u).set(a.d),{u:bU,d:abo('bob')});ok(r==='ok','chacun·e enregistre son abonnement');
  r=await tryW(A,(a)=>firebase.firestore().doc('push/'+a.u).set(a.d),{u:aU,d:abo('lolo')});ok(r==='ok','abonnement de l’admin');
  r=await tryW(B,(a)=>firebase.firestore().doc('push/'+a.u).set(a.d),{u:aU,d:abo('pirate')});ok(r.includes('permission'),'on n’écrit pas l’abonnement d’un autre');
  r=await tryW(C,(u)=>firebase.firestore().doc('push/'+u).get(),bU);ok(r.includes('permission'),'compte en attente : abonnements illisibles');
  r=await tryW(B,()=>firebase.firestore().collection('push').get());ok(r.includes('permission'),'la liste des abonnements n’est pas lisible');

  // ----- Envoi de bout en bout : app → relais (Worker) → Firestore → service push -----
  await A.evaluate(u=>putCfg({pushUrl:u}),RELAIS.replace(/\/$/,''));await B.waitForTimeout(1200);
  await go(B,'#boite/m/'+aU);await B.waitForTimeout(800);
  await B.evaluate(u=>sendDM(u,'Coucou Lolo'),aU);await B.waitForTimeout(2500);
  const dm=appels.find(x=>x.cat==='prive');
  ok(dm&&dm.to.join()===aU&&dm.tag.startsWith('dm-')&&dm.texte==='Coucou Lolo','message privé : le relais est appelé pour le/la destinataire');
  ok(recus.some(x=>x.url==='/lolo'&&x.enc==='aes128gcm'&&/^vapid t=.+, k=.+/.test(x.auth||'')&&x.n>100),'le relais envoie la notification chiffrée et signée');
  recus.length=0;
  await go(B,'#tchat');await B.fill('#chatIn','Salut le club !');await B.click('#chatForm button');await B.waitForTimeout(2500);
  const t=appels.find(x=>x.cat==='tchat');ok(t&&t.to.includes(aU)&&!t.to.includes(bU)&&!t.to.includes(cU),'tchat : tous les membres validés sauf soi, pas les comptes en attente');
  ok(recus.some(x=>x.url==='/lolo')&&!recus.some(x=>x.url==='/bob'),'tchat : notification reçue par Lolo, pas par l’auteur');
  // Catégorie coupée dans Mon compte : plus rien pour le tchat.
  await A.evaluate(()=>setPushMuet('tchat',true));recus.length=0;
  await B.fill('#chatIn','Encore moi');await B.click('#chatForm button');await B.waitForTimeout(2500);
  ok(!recus.some(x=>x.url==='/lolo'),'tchat coupé : pas de notification');
  // Un compte en attente ne peut pas se servir du relais.
  const j=await C.evaluate(async(a)=>{const t=await firebase.auth().currentUser.getIdToken();const r=await fetch(a.r,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t},body:JSON.stringify({to:[a.u],titre:'x'})});return r.status},{r:RELAIS,u:aU});
  ok(j===403,'compte en attente : le relais refuse ('+j+')');
  // Notification de l'app (enveloppe) → push aussi.
  appels.length=0;await B.evaluate(u=>notifier(u,'Test enveloppe','Bonjour','#boite/notifs'),aU);await B.waitForTimeout(1500);
  ok(appels.some(x=>x.cat==='notif'&&x.tag.startsWith('n-')),'notification de l’app : push envoyé');
  // Réglages : le relais répond.
  await go(A,'#reglages');await A.waitForTimeout(1500);ok((await A.textContent('#pushEtat')).includes('répond'),'Réglages : relais branché et joignable');

  await b.close();srv.close();console.log(fails?fails+' échec(s)':'TOUT EST OK');process.exit(fails?1:0);
})();
