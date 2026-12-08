// Pastilles des inscrit·es cliquables → fiche membre. Usage : python3 -m http.server 8765 dans le dossier de l app, puis
//   npx firebase emulators:exec --project demo-bcv --only firestore,auth "node tools/test-fiche-inscrits.js"
const {chromium}=require('playwright');
const U='http://localhost:8765/';
const CONF='window.BCV_FIREBASE_CONFIG={apiKey:"demo-key",authDomain:"demo-bcv.firebaseapp.com",projectId:"demo-bcv"};window.BCV_EMULATEUR=true;';
let fails=0;const ok=(c,m)=>{console.log((c?'OK  ':'FAIL')+' '+m);if(!c)fails++};
(async()=>{
  const b=await chromium.launch();
  const mk=async(vp={width:1200,height:850})=>{const ctx=await b.newContext({viewport:vp});
    await ctx.route('**/firebase-config.js',r=>r.fulfill({body:CONF,contentType:'application/javascript'}));
    const p=await ctx.newPage();p.on('pageerror',e=>console.log('PAGEERROR',e.message));return p};
  const go=async(p,h)=>{await p.evaluate(h=>location.hash=h,h);await p.waitForTimeout(900)};
  const reg=async(p,pseudo,mail)=>{await p.goto(U+'#compte/inscription');await p.waitForTimeout(1200);
    await p.fill('#rPseudo',pseudo);await p.fill('#rMail',mail);await p.fill('#rPass','secret123');await p.fill('#dNom','Chien de '+pseudo);
    await p.click('#regForm button.primary');await p.waitForTimeout(2500)};
  const A=await mk({width:1200,height:850});await reg(A,'Lolo','lolo@test.ch');
  await go(A,'#agenda');await A.click('#addCours');await A.fill('#f_titre','Marché de Noël');
  const ds=new Date(Date.now()+864e5*3).toISOString().slice(0,10);
  await A.fill('#f_date',ds);await A.fill('#f_debut','18:45');await A.fill('#f_fin','20:30');
  await A.click('.sheet button.primary');await A.waitForTimeout(1500);
  const B=await mk();await reg(B,'Julie','julie@test.ch');
  await go(A,'#reglages');await A.click('[data-ok][data-r=adherent]');await A.waitForTimeout(2000);
  await B.reload();await B.waitForTimeout(2500);
  await go(B,'#agenda');await B.click('[data-cours]');await B.waitForTimeout(400);await B.click('#reg');await B.waitForTimeout(1500);
  await go(A,'#agenda');await A.click('[data-cours]');await A.waitForTimeout(800);
  ok((await A.$$('[data-fiche]')).length===1,'pastille cliquable pour Julie');
  ok((await A.$$('[data-unins]')).length===1,'croix de désinscription toujours là');
  await A.screenshot({path:'/home/user/scratch/1-cours.png'});
  await A.click('[data-fiche]');await A.waitForTimeout(600);
  const t=await A.textContent('.sheet');ok(t.includes('Julie')&&t.includes('Chien de Julie'),'fiche membre de Julie ouverte');
  ok(t.includes('E-mail'),'admin voit les infos du comité');
  await A.screenshot({path:'/home/user/scratch/2-fiche.png'});
  await A.click('#backU');await A.waitForTimeout(500);ok((await A.textContent('.sheet')).includes('Inscrit·es'),'retour au cours');
  await B.evaluate(()=>closeSheet());await go(B,'#agenda');await B.click('[data-cours]');await B.waitForTimeout(600);
  ok((await B.$$('[data-unins]')).length===0,'adhérente : pas de croix');
  await B.click('[data-fiche]');await B.waitForTimeout(600);
  const tb=await B.textContent('.sheet');ok(tb.includes('Julie')&&!tb.includes('E-mail'),'adhérente : fiche sans données privées');
  await b.close();process.exit(fails?1:0);
})();
