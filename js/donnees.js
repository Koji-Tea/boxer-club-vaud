"use strict";
/* ---------- Rôles ----------
   Les mêmes droits sont vérifiés par la base dans firestore.rules : garder les deux fichiers d'accord. */
const ROLES={
  admin:{l:"Administrateur·rice",d:"Accès complet, y compris tous les rôles."},
  president:{l:"Président·e",d:"Accès complet : cours et agenda, adhérents, cotisations, comptabilité, cabane. Peut nommer le/la caissier·ère."},
  caissier:{l:"Caissier·ère",d:"Comptabilité, notes de frais, cotisations et adhérents. Ne modifie pas les cours ni l’agenda."},
  resp_elevage:{l:"Responsable élevage",d:"Comité : cours et agenda, élevages et portées, cabane. Ne modifie pas la comptabilité ni les adhérents."},
  resp_cabane:{l:"Responsable de la cabane",d:"Comité : gestion de la cabane, cours et agenda. Ne modifie pas la comptabilité ni les adhérents."},
  resp_membres:{l:"Responsable membres",d:"Comité : adhérents, comptes et cotisations. Ne modifie pas la comptabilité, les cours ni l’agenda."},
  secretaire:{l:"Secrétaire",d:"Comité : procès-verbaux, convocations et correspondance ; voit la comptabilité et la cabane, gère les adhérents. Ne modifie pas la comptabilité, les cours ni l’agenda."},
  comite:{l:"Membre du comité",d:"Comité : voit la comptabilité et la cabane, gère les adhérents. Ne modifie pas la comptabilité, les cours ni l’agenda."},
  educ:{l:"Responsable éducation",d:"Comité : crée, modifie et annule les cours, gère les moniteurs et répond aux questions du wiki."},
  moniteur:{l:"Moniteur·rice",d:"Gère l’agenda des cours, les fiches moniteurs et le wiki."},
  eleveur:{l:"Éleveur·euse",d:"Publie et met à jour ses annonces de portées."},
  adherent:{l:"Adhérent·e",d:"Inscriptions aux cours, tchat et groupes, messages privés, liste des adhérents."},
  membre:{l:"Membre (ancien rôle)",d:"Ancien rôle : mêmes droits qu’un·e adhérent·e.",old:true},
  attente:{l:"En attente",d:"Compte créé, en attente de validation par le comité."},
};
const MEMBERS=Object.keys(ROLES).filter(r=>r!=="attente");
// Le comité : voit la comptabilité, la cabane, les contacts et les cotisations des adhérents.
const COMITE=["admin","president","caissier","resp_elevage","resp_cabane","resp_membres","secretaire","comite","educ"];
const COURS_EDIT=["admin","president","resp_elevage","resp_cabane","educ","moniteur"]; // cours, agenda, moniteurs
const ADH_EDIT=["admin","president","caissier","resp_membres","secretaire","comite"];            // comptes et rôles des adhérents
const COTIS_EDIT=["admin","president","caissier","resp_membres"];                    // coche des cotisations
const COMPTA_EDIT=["admin","president","caissier"];                                  // comptabilité, factures, notes payées
// Rôles donnés seulement par l'admin ou le/la président·e (admin : seulement par l'admin).
const SENSITIVE=["admin","president","caissier"];
/* Collections : pub = visibles par tout le monde (vitrine), sinon réservées aux membres validés (ou au comité). */
const COLS={
  cours:{pub:true,write:COURS_EDIT},
  moniteurs:{pub:true,write:COURS_EDIT},
  wiki:{pub:true,write:[...COMITE,"moniteur"]},
  comite:{pub:true,write:COMITE},
  urgences:{pub:true,write:COMITE},
  elevages:{pub:true,write:[...COMITE,"eleveur"],own:true},
  portees:{pub:true,write:[...COMITE,"eleveur"],own:true},
  inscriptions:{},
  messages:{},      // tchat général
  groupes:{write:COMITE},gmsgs:{}, // groupes de discussion (messages dans groupes/{id}/msgs)
  convs:{},dmsgs:{},// messages privés (convs/{a_b}/msgs)
  lus:{},glus:{},   // accusés de lecture du tchat général (lus/{uid}) et des groupes (groupes/{id}/lus/{uid})
  notifs:{},
  idees:{},         // boîte à idées
  users:{},
  prives:{},        // e-mail et téléphone : la personne et le comité seulement
  cotisations:{},   // un document par compte : {paye:{"2026":true},date:{"2026":"2026-03-01"}}
  compta:{write:COMPTA_EDIT},ecritures:{write:COMPTA_EDIT},factures:{write:COMPTA_EDIT},notes:{write:COMITE},
  cabane:{write:COMITE},
  docscomite:{write:COMITE}, // archives du comité : PV, convocations, correspondance
  galeries:{write:COMITE},   // galerie photo (membres)
  fichiers:{},      // factures et tickets scannés
};

let ME=null; // null = visiteur non connecté
const hasRole=l=>!!ME&&l.includes(ME.role);
const isMember=()=>hasRole(MEMBERS);
const isComite=()=>hasRole(COMITE);
const isCoursEdit=()=>hasRole(COURS_EDIT);
const isAdhEdit=()=>hasRole(ADH_EDIT);
const isCotisEdit=()=>hasRole(COTIS_EDIT);
const isComptaEdit=()=>hasRole(COMPTA_EDIT);
const isAdmin=()=>!!ME&&ME.role==="admin";
const isChef=()=>hasRole(["admin","president"]);
const canWrite=c=>hasRole(COLS[c].write||[]);
// Tout le comité peut créer des événements (pas des cours) et modifier ou supprimer les siens.
const peutCreerAgenda=()=>isCoursEdit()||isComite();
const canEditCours=o=>isCoursEdit()||(isComite()&&!!o&&(o.type||"cours")!=="cours"&&o.uid===ME.uid);
// Une annonce de portée : le comité modifie tout, un·e éleveur·euse seulement les siennes.
const canEditDoc=(c,o)=>canWrite(c)&&(!COLS[c].own||isComite()||(o&&o.uid===ME.uid));
// Qui peut donner un rôle : admin seulement par l'admin ; président·e et caissier·ère par l'admin ou le/la président·e.
const canGiveRole=(from,to)=>isAdmin()||(isChef()&&from!=="admin"&&to!=="admin")||(!SENSITIVE.includes(from)&&!SENSITIVE.includes(to));

/* ---------- Club : infos de base (modifiables par le comité dans Réglages) ---------- */
const CLUB={
  nom:"Boxer Club Vaud",adresse:"Chemin de Fossaux, 1024 Ecublens (VD)",lat:46.52994,lon:6.54857,
  site:"https://boxerclubvaud.ch/",facebook:"https://fr-fr.facebook.com/people/Boxer-Club-Vaud/100007298597893",
  maps:"https://www.google.com/maps/place/Boxer+Club+Vaud/@46.5297442,6.5456997,17z/data=!3m1!4b1!4m5!3m4!1s0x478c312372f110bd:0xfda12347fd11970!8m2!3d46.5297442!4d6.5478884",
  dossier:"https://boxerclubvaud.ch/_wys-doc/0-dossier-compile-mars-2025.pdf",
  statutsBCV:"https://boxerclubvaud.ch/_wys-doc/statuts-bcv.pdf",statutsBCS:"https://boxerclubvaud.ch/_wys-doc/bcs-statut-2016-f.pdf",
  fac:"https://boxerclubvaud.ch/_wys-doc/formation-alternative-de-chiens.pdf",facVideos:"https://www.youtube.com/channel/UCmSi0uqQ3SfsTO3Os6xISyg",
  prix:"https://boxerclubvaud.ch/_wys-doc/vente-de-ve-tement-boxer-club-vaud-docx.pdf",catalogue:"https://viewer.joomag.com/clique-2025-swiss-fr/0676085001736773341?short&",
  commande:"https://docs.google.com/spreadsheets/d/1btk3U22VuLwEvJT56jnCPmFBNacCsoRFBdRD2fUh-NY/edit?gid=0#gid=0",
  twintImg:"https://boxerclubvaud.ch/_images/twint-boxer-club-avec-logo.png",
  galeries:"https://boxerclubvaud.ch/galeries/",bcs:"https://boxerhunde.ch/fr/",
  instagram:"https://www.instagram.com/boxer_club_vaud?utm_source=ig_web_button_share_sheet&obrf=ZDNlZDc0MzIxNw==",
};
let CFG={
  annonce:"",
  accueil:"Le Boxer Club Vaud est l’un des treize groupes locaux du Boxer Club Suisse. Fondé en 1961 à Lausanne, il réunit propriétaires, éleveurs et passionnés autour de l’éducation du chien, dans le jeu et la bonne humeur. Toutes les races sont les bienvenues !",
  acces:"Le terrain et la cabane sont en lisière de forêt, près de la Venoge, dans une zone naturelle : merci de tenir les chiens en laisse en arrivant et de ramasser leurs crottes. Les cours ont lieu par tout temps.",
  premiereVisite:"Pour une première visite, prenez contact avec le président, Vincent, au 079 252 77 49.",
  telClub:"079 252 77 49", // numéro du bouton « Contacter le club » de l’accueil
  cotisation:70,          // cotisation annuelle Boxer Club Vaud, en CHF
  qrAdhesion:"",          // QR code de paiement de l’adhésion remplacé dans Réglages ; sinon img/qr-adhesion.png
};
const qrSrc=()=>CFG.qrAdhesion||"img/qr-adhesion.png";
const _cfgEnd={
  detresse:"Boxer en détresse est une section du Boxer Club Suisse qui aide les boxers à trouver un nouveau foyer, sans passer par un refuge. Responsable romande : Suzanne Rochat, 076 481 89 25. Les frais de placement sont de 200 CHF. Les frais d’adoption (500 CHF) et les dons financent la pension et les soins vétérinaires d’urgence. La section fonctionne sans subvention : chaque don compte.",
};

/* ---------- Données de départ (reprises de boxerclubvaud.ch) ---------- */
const SEED={
  comite:[
    {nom:"Delia",role:"Présidente",email:"president@boxerclubvaud.ch",tel:"079 725 65 63"},
    {nom:"Natascha",role:"Vice-présidente",email:"vice-president@boxerclubvaud.ch"},
    {nom:"Martina",role:"Secrétaire",email:"secretaire@boxerclubvaud.ch"},
    {nom:"Mandy",role:"Trésorière",email:"tresorier@boxerclubvaud.ch"},
    {nom:"Cécilia",role:"Représentante des membres au comité central",email:"rdm@boxerclubvaud.ch"},
    {nom:"Yan",role:"Président de cabane",email:"cabane@boxerclubvaud.ch"},
    {nom:"Walter",role:"Intendant de cabane",email:"cabane@boxerclubvaud.ch"},
    {nom:"Sylviane et Martina",role:"Monitorat",email:"monitorat@boxerclubvaud.ch"},
  ],
  moniteurs:[
    {nom:"Sylviane",titre:"Monitrice",email:"monitorat@boxerclubvaud.ch",bio:"Fiche à compléter : parcours, chiens, brevets et cours donnés.",specialites:"Éducation"},
    {nom:"Martina",titre:"Monitrice",email:"monitorat@boxerclubvaud.ch",bio:"Fiche à compléter : parcours, chiens, brevets et cours donnés.",specialites:"Éducation"},
  ],
  urgences:[
    {nom:"Urgences sanitaires (ambulance)",tel:"144",cat:"Personnes"},
    {nom:"Police",tel:"117",cat:"Personnes"},
    {nom:"Pompiers",tel:"118",cat:"Personnes"},
    {nom:"Numéro d’urgence européen",tel:"112",cat:"Personnes"},
    {nom:"Tox Info Suisse (intoxications, aussi pour les animaux)",tel:"145",cat:"Chiens",desc:"Chocolat, raisins, xylitol, mort-aux-rats, plantes : appeler tout de suite, puis le vétérinaire."},
    {nom:"Vétérinaire de garde",tel:"",cat:"Chiens",desc:"À compléter par le comité : clinique ou service de garde vétérinaire le plus proche d’Ecublens."},
    {nom:"Delia, présidente du club",tel:"079 725 65 63",cat:"Club"},
    {nom:"Boxer en détresse – Suzanne Rochat",tel:"076 481 89 25",cat:"Club",desc:"Responsable romande, pour un boxer qui doit trouver un nouveau foyer."},
  ],
  elevages:[
    {nom:"Combattants de la Guérite",eleveur:"Frédérique Christen",adresse:"Chalet « La Guérite », 1882 Les Posses-sur-Bex",tel:"078 606 12 56",tel2:"024 498 12 56",email:"frederique@chienboxer.ch",site:"http://www.chienboxer.ch"},
    {nom:"La Pierre du Teide",eleveur:"Sylviane Oberli",adresse:"Impasse des Pâturoirs, 1554 Sédeilles",tel:"079 661 32 82",tel2:"026 668 23 40",email:"sylviane.oberli@bluewin.ch",site:"http://www.boxerduteide.ch"},
  ],
  wiki:[
    {cat:"Le club",q:"Faut-il avoir un boxer pour suivre les cours ?",r:"Non. Le club est un club de race, mais toutes les races sont acceptées aux cours d’éducation."},
    {cat:"Le club",q:"Comment venir à un premier cours ?",r:"Prenez contact avec la présidente, Delia, au 079 725 65 63. Le dossier d’inscription au club se trouve dans la page Soutenir."},
    {cat:"Le club",q:"Que faut-il apporter au cours ?",r:"Une laisse et un collier ou un harnais, des friandises que votre chien aime, de l’eau, des sacs à crottes et une tenue adaptée à la météo : les cours ont lieu par tout temps."},
    {cat:"Le boxer",q:"Le boxer est-il un bon chien de famille ?",r:"Oui. Derrière son allure dissuasive, le boxer est doux, affectueux, joueur et très attaché à sa famille, enfants compris. Il est aussi sensible et obstiné : une éducation précoce et cohérente est indispensable."},
    {cat:"Le boxer",q:"Combien d’exercice lui faut-il ?",r:"Beaucoup : comptez 1 à 2 heures de promenade par jour, plus du jeu et des exercices d’éducation. Un boxer qui s’ennuie devient vite turbulent."},
    {cat:"Le boxer",q:"Quelle taille et quel poids ?",r:"Selon le standard, le mâle mesure 57 à 63 cm au garrot et dépasse 30 kg ; la femelle mesure 53 à 59 cm pour environ 25 kg."},
    {cat:"Le boxer",q:"Quelles couleurs de robe existe-t-il ?",r:"Fauve (du fauve clair au cerf foncé) ou bringé, avec ou sans marques blanches, et un masque noir."},
    {cat:"Le boxer",q:"Quelle est son espérance de vie ?",r:"En moyenne 10 à 12 ans. Une bonne alimentation, un poids de forme et un suivi vétérinaire régulier y contribuent."},
    {cat:"Le boxer",q:"À quel âge commencer l’éducation ?",r:"Dès l’arrivée du chiot à la maison. La socialisation (personnes, chiens, bruits, lieux) est essentielle avant 4 mois. Le boxer est obstiné : faites-vous accompagner par des moniteurs qualifiés."},
    {cat:"Santé",q:"Le boxer supporte-t-il la chaleur ?",r:"Mal. Son museau court le rend sensible à la chaleur. Par temps chaud : promenades tôt le matin ou le soir, de l’eau toujours disponible, de l’ombre, et jamais de chien dans une voiture au soleil, même quelques minutes."},
    {cat:"Santé",q:"Quels sont les signes d’un coup de chaleur ?",r:"Halètement très fort, langue et gencives très rouges ou violacées, bave épaisse, faiblesse, vomissements. Mettez le chien à l’ombre, mouillez-le avec de l’eau fraîche (pas glacée) et appelez le vétérinaire tout de suite."},
    {cat:"Santé",q:"Qu’est-ce que la torsion d’estomac ?",r:"Une urgence vitale fréquente chez les grands chiens à poitrine profonde. Signes : ventre qui gonfle, tentatives de vomir sans résultat, agitation, salivation. Partez immédiatement chez le vétérinaire. Prévention : deux repas par jour plutôt qu’un, et pas d’effort intense juste avant ou après le repas."},
    {cat:"Santé",q:"Quelles maladies surveiller chez le boxer ?",r:"Surtout le cœur (cardiomyopathie, sténose aortique), la dysplasie de la hanche, certaines tumeurs de la peau et la torsion d’estomac. Demandez à l’éleveur les tests de santé des parents et faites contrôler votre chien régulièrement."},
    {cat:"Santé",q:"Mon chien a mangé du chocolat ou du raisin, que faire ?",r:"Appelez immédiatement Tox Info Suisse au 145 (ils conseillent aussi pour les animaux) et votre vétérinaire. Le chocolat, les raisins (frais ou secs), le xylitol (chewing-gums), l’oignon et l’ail sont toxiques pour le chien."},
    {cat:"Au quotidien",q:"Combien de repas par jour ?",r:"Trois à quatre repas pour un chiot, puis deux repas par jour pour l’adulte. Adaptez la quantité à son activité et surveillez sa silhouette : on doit sentir les côtes sans les voir."},
    {cat:"Au quotidien",q:"Le boxer perd-il ses poils ?",r:"Un peu. Son poil court demande peu d’entretien : un brossage par semaine avec un gant suffit."},
    {cat:"Au quotidien",q:"Quelles démarches pour un chien en Suisse ?",r:"Le chien doit être identifié par une puce électronique et enregistré dans la banque de données AMICUS, puis déclaré à la commune (impôt sur les chiens). Une assurance responsabilité civile est vivement conseillée. Vérifiez auprès de votre commune les règles du canton de Vaud."},
    {cat:"Au quotidien",q:"Je dois me séparer de mon boxer, que faire ?",r:"Contactez Boxer en détresse (Suzanne Rochat, 076 481 89 25). Le chien reste souvent chez vous jusqu’à ce qu’une nouvelle famille soit trouvée."},
  ],
};
// Exemples affichés seulement en mode essai (sans base de données), pour voir l'app remplie.
function demoData(){
  const d=n=>{const x=new Date();x.setDate(x.getDate()+n);return isoDay(x)};const an=String(new Date().getFullYear());
  const nextDow=(dow,w=0)=>{const x=new Date();x.setDate(x.getDate()+((dow-x.getDay()+7)%7||7)+7*w);return isoDay(x)};
  const M=[...S.moniteurs.values()];
  const cours=[];
  for(let w=0;w<4;w++){
    cours.push({type:"cours",titre:"Éducation – débutants",date:nextDow(6,w),debut:"09:30",fin:"10:30",lieu:"Terrain d’Ecublens",niveau:"Débutants",moniteur:M[0]&&M[0].id,places:8,description:"Bases de l’éducation : marche en laisse, rappel, assis, couché, attente."});
    cours.push({type:"cours",titre:"Éducation – avancés",date:nextDow(6,w),debut:"10:45",fin:"11:45",lieu:"Terrain d’Ecublens",niveau:"Avancés",moniteur:M[1]&&M[1].id,places:8,description:"Exercices du règlement FAC du Boxer Club Suisse."});
  }
  cours.push({type:"evenement",titre:"Balade en forêt et pique-nique",date:nextDow(0,2),debut:"10:00",fin:"15:00",lieu:"Départ de la cabane",niveau:"Tous",places:30,description:"Balade le long de la Venoge, puis pique-nique canadien à la cabane."});
  const e=[...S.elevages.values()][1];
  return{cours,
    portees:e?[{elevage:e.id,mere:"Cassiopée du Teide",pere:"Orion vom Haus",naissance:d(-35),dispoDes:d(35),description:"Chiots élevés en famille, vermifugés, vaccinés et pucés. Parents testés cœur.",chiots:[
      {nom:"Collier rouge",sexe:"M",robe:"Fauve",dispo:false},{nom:"Collier bleu",sexe:"M",robe:"Bringé",dispo:true},{nom:"Collier vert",sexe:"M",robe:"Fauve",dispo:true},
      {nom:"Collier rose",sexe:"F",robe:"Bringée",dispo:false},{nom:"Collier jaune",sexe:"F",robe:"Fauve",dispo:true}]}]:[],
    messages:[
      {uid:"demo1",pseudo:"Rocky_et_moi",texte:"Salut tout le monde ! Quelqu’un a un bon plan pour un harnais anti-traction ?",at:new Date(Date.now()-5400e3).toISOString()},
      {uid:"demo2",pseudo:"Nala",texte:"On utilise un harnais en Y depuis 6 mois, je l’apporte samedi pour te montrer 🙂",at:new Date(Date.now()-3000e3).toISOString()},
    ],
    users:[
      {id:"demo1",pseudo:"Rocky_et_moi",prenom:"Julien",chien:"Rocky",chiens:[{nom:"Rocky",sexe:"M",naissance:"2023-04-12",race:"Boxer",remarque:"Castré. Un peu timide avec les grands chiens."}],role:"adherent"},
      {id:"demo2",pseudo:"Nala",prenom:"Sophie",chien:"Nala",bcv:true,bcs:true,chiens:[{nom:"Nala",sexe:"F",naissance:"2021-09-02",race:"Boxer bringée",remarque:"Stérilisée."}],role:"adherent"},
      {id:"demo4",pseudo:"Mandy",prenom:"Mandy",chien:"",chiens:[],role:"caissier"},
      {id:"demo3",pseudo:"Bella22",prenom:"Marc",chien:"Bella",chiens:[{nom:"Bella",sexe:"F",naissance:"2025-06-20",race:"Labrador",remarque:"Chiot, pas encore stérilisée."}],role:"attente"},
    ],
    idees:[
      {uid:"demo2",pseudo:"Nala",titre:"Un cours de pistage le dimanche matin",texte:"Plusieurs d’entre nous aimeraient essayer le pistage. Une fois par mois, le dimanche, ce serait top !",cat:"cours",statut:"etude",likes:{demo1:true,local:true},at:new Date(Date.now()-3*864e5).toISOString(),reponse:"Bonne idée ! On cherche un·e moniteur·rice formé·e, on en reparle à la séance de janvier.",repPar:"Mandy"},
      {uid:"demo1",pseudo:"Rocky_et_moi",titre:"Une fontaine à eau pour les chiens",texte:"En été, un point d’eau près du terrain éviterait de porter des bidons.",cat:"cabane",statut:"nouvelle",likes:{demo2:true},at:new Date(Date.now()-864e5).toISOString()},
      {uid:"demo2",pseudo:"Nala",titre:"Raclette de Noël à la cabane",texte:"Avec les chiens, bien sûr 🎄",cat:"evenements",statut:"realisee",likes:{demo1:true,demo4:true,local:true},at:new Date(Date.now()-40*864e5).toISOString()},
    ],
    cotisations:[{id:"demo2",paye:{[an]:true},date:{[an]:d(-40)}}],
    prives:[{id:"demo1",email:"julien@exemple.ch",tel:"079 000 00 01"},{id:"demo2",email:"sophie@exemple.ch",tel:"079 000 00 02"},{id:"demo4",email:"tresorier@boxerclubvaud.ch"}],
    groupes:[{nom:"Balades du dimanche",desc:"Pour organiser les balades entre membres.",membres:["demo1","demo2"],uid:"local",prive:false},
      {nom:"Comité",desc:"Réservé aux membres du comité.",membres:["local"],uid:"local",prive:true}],
    compta:[{id:an,club:8420.5,cabane:2310,majLe:d(-3)}],
    ecritures:[{annee:an,date:d(-60),libelle:"Vente de vêtements",cat:"Vente vêtements",compte:"club",sens:"recette",montant:340},
      {annee:an,date:d(-20),libelle:"Assurance RC du club",cat:"Assurances",compte:"club",sens:"depense",montant:480}],
    factures:[{annee:an,date:d(-10),fournisseur:"Gaz Romand SA",objet:"Bouteille de gaz 10,5 kg",montant:62.4,echeance:d(20),compte:"cabane",payee:false}],
    notes:[{annee:an,uid:"demo4",pseudo:"Mandy",motif:"Friandises pour les cours",date:d(-5),montant:38.9,payee:false,at:new Date().toISOString()}],
    cabane:[
      {kind:"echeance",nom:"Bouteille de gaz",derniere:d(-300),frequence:12,prochaine:d(65),remarque:"Fournisseur : Gaz Romand"},
      {kind:"echeance",nom:"Extincteur (contrôle)",derniere:d(-700),frequence:24,prochaine:d(-5)},
      {kind:"echeance",nom:"Trousse de secours",derniere:d(-200),frequence:12,prochaine:d(165)},
      {kind:"inventaire",nom:"Tables pliantes",quantite:6,lieu:"Réduit",etat:"Bon"},
      {kind:"inventaire",nom:"Haies d’agility",quantite:8,lieu:"Container",etat:"2 à réparer"},
      {kind:"travaux",nom:"Repeindre la terrasse",montant:450,priorite:"Moyenne",statut:"A faire"},
      {kind:"fournisseur",nom:"Gaz Romand SA",categorie:"Gaz",tel:"021 000 00 00"},
      {kind:"cle",nom:"Yan",nombre:2,remarque:"Clé cabane + cadenas container"}]};
}

/* ---------- Stockage ----------
   Mode « cloud » : Firebase (données partagées). Mode « essai » : sans configuration, tout reste dans ce navigateur. */
let S=Object.fromEntries(Object.keys(COLS).map(c=>[c,new Map()]));
let MODE="loading",DB=null,AUTH=null;
const LSKEY="bcv-data-v1";
const all=c=>[...S[c].values()];
const get=(c,id)=>S[c].get(id);
let renderT;
function changed(){clearTimeout(renderT);renderT=setTimeout(()=>window.render&&render(),16)}
// Copie propre pour la base : sans l’identifiant du document ni les champs temporaires (_…). Les id des pièces jointes restent.
const clean=o=>{const c=JSON.parse(JSON.stringify(o,(k,v)=>k.startsWith("_")?undefined:v));delete c.id;return c};
function dbErr(e){
  console.error(e);
  if(e&&e.code==="permission-denied")toast("Ton rôle ne permet pas cette modification.","bad");
  else toast("Enregistrement impossible pour l’instant. Vérifie la connexion puis réessaie.","bad");
}
async function put(col,o){
  o={...o};if(!o.id)o.id=uid();const now=new Date().toISOString();if(!o.createdAt)o.createdAt=now;o.updatedAt=now;
  if(COLS[col].own&&!o.uid&&ME)o.uid=ME.uid;
  S[col].set(o.id,o);changed();
  if(MODE==="cloud"){try{await DB.collection(col).doc(o.id).set(clean(o))}catch(e){dbErr(e);throw e}}else saveLocal();
  return o;
}
async function del(col,id){
  const old=S[col].get(id);S[col].delete(id);changed();
  if(MODE==="cloud"){try{await DB.collection(col).doc(id).delete()}catch(e){if(old)S[col].set(id,old);changed();dbErr(e)}}else saveLocal();
}
async function putCfg(p){
  CFG={...CFG,...p};changed();
  if(MODE==="cloud"){try{await DB.doc("config/main").set(clean(CFG))}catch(e){dbErr(e)}}else saveLocal();
}
let saveT;
function saveLocal(){clearTimeout(saveT);saveT=setTimeout(()=>{ls(LSKEY,JSON.stringify({cfg:CFG,me:ME,data:Object.fromEntries(Object.keys(COLS).map(c=>[c,all(c)]))}))},120)}
function seedInto(target,list,withOrder=true){return list.map((o,i)=>({...o,id:uid()+i,...(withOrder?{ordre:i}:{}),createdAt:new Date().toISOString()}))}
function loadLocal(){
  let j=null;try{j=JSON.parse(ls(LSKEY)||"null")}catch(e){}
  if(j){CFG={...CFG,...j.cfg};ME=j.me===undefined?ME:j.me;Object.keys(COLS).forEach(c=>{S[c]=new Map((j.data[c]||[]).map(o=>[o.id,o]))});return}
  ["comite","moniteurs","urgences","elevages","wiki"].forEach(c=>{S[c]=new Map(seedInto(c,SEED[c]).map(o=>[o.id,o]))});
  const demo=demoData();
  Object.entries(demo).forEach(([c,list])=>list.forEach((o,i)=>{const id=o.id||uid()+i;S[c].set(id,{...o,id,createdAt:new Date().toISOString()})}));
  ME={uid:"local",pseudo:"Essai",prenom:"",chien:"",chiens:[],role:"admin"};
  S.users.set("local",{id:"local",...ME});
  saveLocal();
}
// Mode essai : on peut changer de rôle pour voir l'app comme un visiteur, un·e adhérent·e, le comité…
function demoRole(r){
  if(r==="visiteur")ME=null;else{ME={uid:"local",pseudo:"Essai",role:r,...(ME||{}),role:r};S.users.set("local",{id:"local",...ME})}
  saveLocal();changed();
}

/* ---------- Firebase ---------- */
let unsubs=[],REGISTERING=false;
function listenPublic(){
  Object.keys(COLS).filter(c=>COLS[c].pub).forEach(c=>{
    DB.collection(c).onSnapshot(s=>{S[c]=new Map(s.docs.map(d=>[d.id,{...d.data(),id:d.id}]));changed()},e=>console.warn(c,e.code));
  });
  DB.doc("config/main").onSnapshot(s=>{if(s.exists)CFG={...CFG,...s.data()};changed()},()=>{});
}
// Abonnements qui s'ouvrent à la demande : messages d'un groupe ou d'une conversation privée.
let DYN={};
function dynSub(key,col,q,fx=d=>d){
  if(DYN[key]||MODE!=="cloud")return;
  DYN[key]=q.onSnapshot(s=>{s.docChanges().forEach(ch=>{const d=fx({...ch.doc.data(),id:ch.doc.id});if(ch.type==="removed")S[col].delete(d.id);else S[col].set(d.id,d)});changed()},
    e=>{console.warn(key,e.code);delete DYN[key]});
}
function dynOff(key){if(key){if(DYN[key])DYN[key]();delete DYN[key];return}Object.values(DYN).forEach(u=>u());DYN={}}
const PRIVATE_COLS=Object.keys(COLS).filter(c=>!COLS[c].pub);
function listenMembers(){
  unsubs.forEach(u=>u());unsubs=[];dynOff();
  PRIVATE_COLS.forEach(c=>S[c]=new Map());
  if(!ME)return;
  const sub=(c,q)=>unsubs.push(q.onSnapshot(s=>{S[c]=new Map(s.docs.map(d=>[d.id,{...d.data(),id:d.id}]));changed()},e=>console.warn(c,e.code)));
  const subDoc=(c,ref)=>unsubs.push(ref.onSnapshot(s=>{S[c]=new Map(s.exists?[[s.id,{...s.data(),id:s.id}]]:[]);changed()},e=>console.warn(c,e.code)));
  // Son propre profil : un changement de rôle par le comité s'applique tout de suite.
  unsubs.push(DB.doc("users/"+ME.uid).onSnapshot(s=>{if(!s.exists)return;const was=ME.role;ME={...ME,...s.data()};if(ME.role!==was)listenMembers();changed()},()=>{}));
  if(!isMember())return;
  sub("users",DB.collection("users"));
  sub("inscriptions",DB.collection("inscriptions"));
  sub("galeries",DB.collection("galeries"));
  sub("idees",DB.collection("idees"));
  sub("messages",DB.collection("messages").orderBy("at","desc").limit(200));
  sub("lus",DB.collection("lus"));
  // Groupes : on écoute aussi le fil des groupes rejoints, pour signaler les nouveaux messages.
  // Groupes privés : invisibles sauf pour leurs membres. On écoute donc les groupes ouverts et ceux dont on fait partie
  // (l'administrateur·rice voit tout, pour pouvoir supprimer un groupe abandonné).
  const gq=isAdmin()?[DB.collection("groupes")]:[DB.collection("groupes").where("prive","==",false),DB.collection("groupes").where("membres","array-contains",ME.uid)];
  const gm=gq.map(()=>new Map());
  gq.forEach((q,i)=>unsubs.push(q.onSnapshot(s=>{gm[i]=new Map(s.docs.map(d=>[d.id,{...d.data(),id:d.id}]));
    S.groupes=new Map(gm.flatMap(m=>[...m]));all("groupes").filter(dansGroupe).forEach(g=>watchGroupe(g.id));
    // Anciens groupes (créés avant les groupes privés) : on les marque « ouverts » pour que tout le monde les voie.
    if(isAdmin())all("groupes").filter(g=>g.prive===undefined).forEach(g=>{g.prive=false;DB.doc("groupes/"+g.id).update({prive:false}).catch(e=>console.warn(e.code))});
    changed()},e=>console.warn("groupes",e.code))));
  sub("notifs",DB.collection("notifs").where("to","==",ME.uid));
  sub("convs",DB.collection("convs").where("p","array-contains",ME.uid));
  if(isComite()){
    ["prives","cotisations","compta","ecritures","factures","notes","cabane","docscomite"].forEach(c=>sub(c,DB.collection(c)));
  }else{
    subDoc("prives",DB.doc("prives/"+ME.uid));subDoc("cotisations",DB.doc("cotisations/"+ME.uid));
  }
}
async function connect(){
  const conf=window.BCV_FIREBASE_CONFIG;
  if(!conf||!window.firebase)return false;
  firebase.initializeApp(conf);
  DB=firebase.firestore();AUTH=firebase.auth();
  if(window.BCV_EMULATEUR){AUTH.useEmulator("http://localhost:9099");DB.useEmulator("localhost",8080)}
  DB.enablePersistence({synchronizeTabs:true}).catch(()=>{});
  MODE="cloud";listenPublic();
  AUTH.onAuthStateChanged(async u=>{
    if(REGISTERING)return; // register() s'occupe du profil
    if(!u){ME=null;listenMembers();changed();return}
    let p=null;try{const s=await DB.doc("users/"+u.uid).get();p=s.exists?s.data():null}catch(e){}
    if(!p){// Compte sans profil (inscription interrompue) : on propose de terminer l'inscription.
      ME={uid:u.uid,email:u.email,role:"attente",pseudo:"",_noProfile:true};
    }else{
      ME={uid:u.uid,email:u.email,...p};
      // Anciens comptes : l'e-mail n'était pas encore dans les contacts privés.
      DB.doc("prives/"+u.uid).get().then(s=>{if(!s.exists)return DB.doc("prives/"+u.uid).set({email:u.email})}).catch(()=>{});
    }
    listenMembers();changed();
  });
  return true;
}
async function initStore(){
  let ok=false;try{ok=await connect()}catch(e){console.error(e);ok=false}
  if(!ok){MODE="local";loadLocal()}
  changed();
}

/* ---------- Comptes ----------
   Chaque compte peut décrire ses chiens : {nom, sexe (M/F), naissance, race, photo, remarque (castré, stérilisée…)}. */
const nomsChiens=l=>(l||[]).map(c=>c.nom).filter(Boolean).join(", ");
const SEXES={M:"Mâle",F:"Femelle"};
/* ---------- Chiens partagés entre plusieurs maîtres ----------
   La fiche d'un chien est tenue par un·e « titulaire » (dans son profil, avec un id stable).
   Les autres maîtres ont seulement un lien dans leur profil : {lien: uid du/de la titulaire, id, nom}.
   Un chien noté « déjà inscrit par un autre maître » à la création du compte attend d'être relié : {nom, aRelier:true, autre: pseudo}. */
const chienId=()=>"c"+uid();
const estLien=c=>!!(c&&c.lien);
const estFiche=c=>!!(c&&c.nom&&!c.lien&&!c.aRelier);
const usersDe=uid=>uid===(ME&&ME.uid)?{...(get("users",uid)||{}),...ME,id:uid}:get("users",uid);
// La fiche visée par un lien, avec son ou sa titulaire ; null si elle n'existe plus.
// Suit aussi une fusion : fiche « remplacée » par celle d'un autre maître, ou fiche devenue elle-même un lien (ancien = son id d'avant).
function ficheLiee(l,saut=0){
  const t=usersDe(l.lien);if(!t)return null;
  const c=(t.chiens||[]).find(x=>estFiche(x)&&(l.id&&x.id?x.id===l.id:norm(x.nom)===norm(l.nom)));
  if(c)return redirige(t.id,c)||{c,t};
  const v=saut<2&&(t.chiens||[]).find(x=>estLien(x)&&(l.id?x.ancien===l.id:norm(x.nom)===norm(l.nom)));
  return v?ficheLiee(v,saut+1):null;
}
// Fusion faite par un maître sans droit sur le profil de l'autre : sa fiche gardée porte remplace:[{u, id, nom}].
// La fiche remplacée est alors affichée comme un lien, et le profil de l'autre maître se met à jour à sa prochaine ouverture.
function redirige(tid,c){
  for(const u of all("users")){if(u.id===tid)continue;const v=usersDe(u.id);
    const y=(v.chiens||[]).find(x=>estFiche(x)&&(x.remplace||[]).some(r=>r.u===tid&&(r.id&&c.id?r.id===c.id:norm(r.nom)===norm(c.nom))));
    if(y)return{c:y,t:v}}
  return null;
}
const cleChien=(tid,c)=>tid+"/"+(c.id||norm(c.nom));
const memeFiche=(a,tid,c)=>a&&a.t.id===tid&&(a.c===c||(c.id&&a.c.id===c.id)||(!c.id&&norm(a.c.nom)===norm(c.nom)));
// Tous les maîtres d'un chien (titulaire en premier).
function maitresDe(tid,c){
  const t=usersDe(tid);
  const autres=all("users").filter(u=>u.id!==tid&&(usersDe(u.id).chiens||[]).some(l=>(estLien(l)&&memeFiche(ficheLiee(l),tid,c))||(estFiche(l)&&memeFiche(redirige(u.id,l),tid,c))));
  return[t,...autres].filter(Boolean);
}
// Les chiens du club, un seul par fiche, avec tous leurs maîtres.
function chiensDuClub(){
  const us=all("users").filter(u=>MEMBERS.includes(u.role)).map(u=>usersDe(u.id)),m=new Map(),key=cleChien;
  us.forEach(u=>{const l=u.chiens||[];(l.length?l.filter(estFiche):u.chien?[{nom:u.chien}]:[]).forEach(c=>m.set(key(u.id,c),{c,t:u,maitres:[u]}))});
  const ajoute=(f,u)=>{const e=f&&m.get(key(f.t.id,f.c));if(e&&!e.maitres.some(x=>x.id===u.id))e.maitres.push(u)};
  // Fiches remplacées par une fusion : retirées, leur titulaire devient maître de la fiche gardée.
  [...m.values()].forEach(e=>{const r=redirige(e.t.id,e.c);if(r&&m.has(key(r.t.id,r.c))){m.delete(key(e.t.id,e.c));ajoute(r,e.t)}});
  us.forEach(u=>(u.chiens||[]).filter(estLien).forEach(l=>ajoute(ficheLiee(l),u)));
  return[...m.values()].sort((a,b)=>String(a.c.nom).localeCompare(b.c.nom,"fr"));
}
// Les chiens d'un compte, liens résolus : {c (données de la fiche), t (titulaire), i (place dans le profil), lien, aRelier, perdu}.
function chiensDe(u){
  if(!u.id)u={...u,id:u.uid}; // ME porte uid, les comptes de la liste portent id
  return(u.chiens||[]).map((x,i)=>{
    if(x.aRelier)return{c:x,t:u,i,aRelier:true};
    if(!estLien(x)){const r=redirige(u.id,x);return r?{c:r.c,t:r.t,i,lien:true}:{c:x,t:u,i}}
    const f=ficheLiee(x);return f?{c:f.c,t:f.t,i,lien:true}:{c:x,t:null,i,lien:true,perdu:true};
  }).filter(d=>d.c&&d.c.nom);
}
// Écrit la liste des chiens d'un compte (le sien, ou celui d'un·e autre pour le comité).
async function ecrireChiens(id,list){
  const o={chiens:list,chien:nomsChiens(list)};
  if(id===ME.uid)ME={...ME,...o};
  if(MODE==="cloud"){try{await DB.doc("users/"+id).update(o)}catch(e){dbErr(e);throw e}}
  else{const u=get("users",id);if(u)S.users.set(id,{...u,...o});saveLocal()}
  changed();
}
// Se relier à un chien déjà inscrit (remplace éventuellement un chien « à relier » ou une fiche en double à la place i).
// Le comité peut aussi relier le chien d'un·e autre (pour : son uid), par exemple à la validation d'un compte.
async function relierChien(tid,c,i,pour=ME.uid){
  if(tid===pour)throw new Error("C’est déjà son chien.");
  const l=[...(usersDe(pour).chiens||[])];
  if(l.some((x,j)=>j!==i&&estLien(x)&&memeFiche(ficheLiee(x),tid,c)))throw new Error(c.nom+" est déjà relié à ce compte.");
  const lien={lien:tid,id:c.id||"",nom:c.nom};
  if(i!=null&&l[i])l[i]=lien;else l.push(lien);
  await ecrireChiens(pour,l);
}
// Fusionne deux fiches du même chien : on garde « a », « b » devient un lien vers « a ».
// Chaque maître de l'un des deux chiens peut le faire (il n'écrit que dans son propre profil) ; le comité peut le faire pour tout le monde.
const peutFusionner=d=>isAdhEdit()||!!(ME&&d&&d.maitres&&d.maitres.some(u=>u.id===ME.uid));
const completer=(a,b)=>{const o={...a};["photo","sexe","naissance","race","remarque","vaccinDate"].forEach(k=>{if(!o[k]&&b[k])o[k]=b[k]});
  if(o.vaccin===undefined&&b.vaccin!==undefined)o.vaccin=b.vaccin;return o};
async function fusionnerChiens(a,b){
  if(a.t.id===b.t.id&&a.c===b.c)return;
  const moi=ME.uid,pos=(l,d)=>l.findIndex(x=>x===d.c||(d.c.id&&x.id===d.c.id)||(!d.c.id&&estFiche(x)&&norm(x.nom)===norm(d.c.nom)));
  // Je tiens la fiche gardée : je la complète et je marque l'autre comme remplacée (son profil suivra tout seul).
  if(a.t.id===moi){
    const l=[...(ME.chiens||[])],ia=pos(l,a);if(ia<0)throw new Error("Fiche introuvable, recharge la page.");
    const k={...completer(a.c,b.c),id:a.c.id||chienId()};
    if(b.t.id===moi){const ib=pos(l,b);l[ia]=k;if(ib>=0)l.splice(ib,1)}
    else{k.remplace=[...(k.remplace||[]).filter(r=>!(r.u===b.t.id&&(r.id||"")===(b.c.id||"")&&r.nom===b.c.nom)),{u:b.t.id,id:b.c.id||"",nom:b.c.nom}];l[ia]=k}
    return ecrireChiens(moi,l);
  }
  // Je tiens la fiche en double : elle devient un lien vers la fiche gardée.
  if(b.t.id===moi){
    const l=[...(ME.chiens||[])],ib=pos(l,b);if(ib<0)throw new Error("Fiche introuvable, recharge la page.");
    if(l.some((x,j)=>j!==ib&&estLien(x)&&memeFiche(ficheLiee(x),a.t.id,a.c)))l.splice(ib,1);
    else{const apport={};Object.entries(completer(a.c,b.c)).forEach(([k,v])=>{if(a.c[k]===undefined||a.c[k]==="")apport[k]=v});
      l[ib]={lien:a.t.id,id:a.c.id||"",nom:a.c.nom,ancien:b.c.id||"",...(Object.keys(apport).length?{apport}:{})}}
    return ecrireChiens(moi,l);
  }
  if(!isAdhEdit())throw new Error("Seuls les maîtres de ce chien ou le comité peuvent fusionner ces fiches.");
  // Comité : écrit directement dans les profils concernés.
  const lu=id=>[...(usersDe(id).chiens||[])];
  const idA=a.c.id||chienId();
  const complet={...completer(a.c,b.c),id:idA};
  if(!(complet.carnet||[]).length&&(b.c.carnet||[]).length&&a.t.id===b.t.id)complet.carnet=b.c.carnet;
  const lien={lien:a.t.id,id:idA,nom:complet.nom};
  const relies=all("users").map(u=>usersDe(u.id)).filter(u=>(u.chiens||[]).some(l=>estLien(l)&&memeFiche(ficheLiee(l),b.t.id,b.c)));
  const ecr=new Map();
  const liste=id=>{if(!ecr.has(id))ecr.set(id,lu(id));return ecr.get(id)};
  const la=liste(a.t.id),ia=pos(la,a);if(ia>=0)la[ia]=complet;
  const lb=liste(b.t.id),ib=pos(lb,b);
  if(ib>=0){if(b.t.id===a.t.id||lb.some(x=>estLien(x)&&x.lien===a.t.id&&(x.id===idA||norm(x.nom)===norm(a.c.nom))))lb.splice(ib,1);else lb[ib]={...lien,ancien:b.c.id||""}}
  relies.forEach(u=>{const l=liste(u.id);const j=l.findIndex(x=>estLien(x)&&memeFiche(ficheLiee(x),b.t.id,b.c));if(j<0)return;
    if(u.id===a.t.id||l.some((x,k)=>k!==j&&estLien(x)&&x.lien===a.t.id&&x.id===idA))l.splice(j,1);else l[j]=lien});
  for(const[id,l] of ecr)await ecrireChiens(id,l);
}
// À l'ouverture : chaque chien reçoit un id stable, et les liens sont mis à jour (id, nom) pour survivre à un changement de nom.
let soinChiens=false;
function soignerChiens(){
  if(soinChiens||!ME||!ME.uid||ME._noProfile||!isMember()||!S.users.size||!(ME.chiens||[]).length)return;
  let chg=false;
  const l=ME.chiens.map(x=>{
    // Ma fiche a été fusionnée par un autre maître : elle devient un lien vers la fiche gardée.
    if(estFiche(x)){const r=redirige(ME.uid,x);if(r){chg=true;return{lien:r.t.id,id:r.c.id||"",nom:r.c.nom,ancien:x.id||""}}}
    if(estFiche(x)&&!x.id){chg=true;return{...x,id:chienId()}}
    // Un autre maître a fusionné sa fiche dans la mienne : je reprends les infos qui me manquent (photo, naissance…).
    if(estFiche(x)){const ap={};all("users").forEach(u=>u.id!==ME.uid&&(u.chiens||[]).forEach(l=>{if(estLien(l)&&l.apport&&l.lien===ME.uid&&(l.id?l.id===x.id:norm(l.nom)===norm(x.nom)))
        Object.entries(l.apport).forEach(([k,v])=>{if((x[k]===undefined||x[k]==="")&&ap[k]===undefined)ap[k]=v})}));
      if(Object.keys(ap).length){chg=true;return{...x,...ap}}}
    if(estLien(x)){const f=ficheLiee(x);if(f&&(f.t.id!==x.lien||(f.c.id&&x.id!==f.c.id)||x.nom!==f.c.nom)){chg=true;return{...x,lien:f.t.id,id:f.c.id||x.id||"",nom:f.c.nom}}}
    return x});
  if(!chg)return;
  soinChiens=true;ecrireChiens(ME.uid,l).catch(()=>{}).finally(()=>setTimeout(()=>soinChiens=false,3000));
}
const PSEUDO_RE=/^[A-Za-z0-9À-ÿ._-]{3,20}$/;
const pseudoKey=p=>norm(p).replace(/[^a-z0-9._-]/g,"");
async function register({pseudo,email,pass,prenom,chiens,tel,bcv,bcs}){
  if(!PSEUDO_RE.test(pseudo))throw new Error("Le pseudo doit faire 3 à 20 caractères : lettres, chiffres, point, tiret ou souligné.");
  if(MODE!=="cloud"){ME={uid:"local",pseudo,prenom,bcv:!!bcv,bcs:!!bcs,chiens:chiens||[],chien:nomsChiens(chiens),role:"admin"};S.users.set("local",{id:"local",...ME});S.prives.set("local",{id:"local",email,tel:tel||""});saveLocal();changed();return}
  const key=pseudoKey(pseudo);
  const taken=await DB.doc("pseudos/"+key).get().then(s=>s.exists).catch(()=>false);
  if(taken)throw new Error("Ce pseudo est déjà pris. Choisis-en un autre.");
  let cred;REGISTERING=true;
  try{cred=await AUTH.createUserWithEmailAndPassword(email,pass)}
  catch(e){REGISTERING=false;throw new Error({"auth/email-already-in-use":"Un compte existe déjà avec cet e-mail. Connecte-toi plutôt.","auth/weak-password":"Mot de passe trop court : 6 caractères au minimum.","auth/invalid-email":"Adresse e-mail invalide."}[e.code]||"Inscription impossible : "+(e.message||e.code))}
  try{await finishProfile(cred.user,{pseudo,prenom,chiens,tel,bcv,bcs})}
  catch(e){await cred.user.delete().catch(()=>{});ME=null;throw e}
  finally{REGISTERING=false}
}
// Crée la fiche et réserve le pseudo. Le tout premier compte devient administrateur.
async function finishProfile(user,{pseudo,prenom,chiens,tel,bcv,bcs}){
  const key=pseudoKey(pseudo);
  const first=!(await DB.doc("config/setup").get().then(s=>s.exists).catch(()=>true));
  const prof={pseudo,pk:key,prenom:prenom||"",bcv:!!bcv,bcs:!!bcs,chiens:chiens||[],chien:nomsChiens(chiens),role:first?"admin":"attente",at:new Date().toISOString()};
  const b=DB.batch();
  b.set(DB.doc("pseudos/"+key),{uid:user.uid,email:user.email});
  b.set(DB.doc("users/"+user.uid),prof);
  b.set(DB.doc("prives/"+user.uid),{email:user.email,tel:tel||""});
  if(first)b.set(DB.doc("config/setup"),{admin:user.uid,at:prof.at});
  try{await b.commit()}catch(e){throw new Error(e.code==="permission-denied"?"Ce pseudo est déjà pris. Choisis-en un autre.":"Inscription impossible pour l’instant, réessaie.")}
  ME={uid:user.uid,email:user.email,...prof};listenMembers();changed();
}
// Connexion avec le pseudo ou l'e-mail.
async function login(id,pass){
  id=id.trim();let email=id;
  if(!id.includes("@")){
    const s=await DB.doc("pseudos/"+pseudoKey(id)).get().catch(()=>null);
    if(!s||!s.exists)throw new Error("Pseudo ou mot de passe incorrect.");
    email=s.data().email;
  }
  try{await AUTH.signInWithEmailAndPassword(email,pass)}catch(e){throw new Error(e.code==="auth/too-many-requests"?"Trop d’essais. Patiente quelques minutes.":"Pseudo ou mot de passe incorrect.")}
}
async function logout(){if(MODE==="cloud")await AUTH.signOut();else demoRole("visiteur")}
async function resetPassword(id){
  let email=id.trim();
  if(!email.includes("@")){const s=await DB.doc("pseudos/"+pseudoKey(email)).get().catch(()=>null);email=s&&s.exists?s.data().email:""}
  if(email)await AUTH.sendPasswordResetEmail(email).catch(()=>{});
}
async function updateProfile(p){
  const old=ME.pseudo;
  if(p.pseudo&&p.pseudo!==old){
    if(!PSEUDO_RE.test(p.pseudo))throw new Error("Le pseudo doit faire 3 à 20 caractères : lettres, chiffres, point, tiret ou souligné.");
    if(MODE==="cloud"){
      const k=pseudoKey(p.pseudo),ko=pseudoKey(old);
      if(k!==ko){
        const s=await DB.doc("pseudos/"+k).get();if(s.exists)throw new Error("Ce pseudo est déjà pris.");
        const b=DB.batch();b.set(DB.doc("pseudos/"+k),{uid:ME.uid,email:ME.email});if(old)b.delete(DB.doc("pseudos/"+ko));
        b.update(DB.doc("users/"+ME.uid),{pseudo:p.pseudo,pk:k});await b.commit();
      }else await DB.doc("users/"+ME.uid).update({pseudo:p.pseudo});
    }
  }
  const rest={prenom:p.prenom||"",photo:p.photo||"",chiens:p.chiens||ME.chiens||[],bcv:p.bcv??!!ME.bcv,bcs:p.bcs??!!ME.bcs};rest.chien=nomsChiens(rest.chiens);
  if(p.tel!==undefined)await savePrive({tel:p.tel});
  ME={...ME,...rest,pseudo:p.pseudo||old};
  if(MODE==="cloud")await DB.doc("users/"+ME.uid).update(rest);else{S.users.set("local",{id:"local",...ME});saveLocal()}
  changed();
}
async function setRole(id,role){
  const u=get("users",id);if(u&&!canGiveRole(u.role,role)){toast("Seul·e l’admin ou le/la président·e peut donner ou retirer ce rôle.","bad");return}
  if(MODE==="cloud"){try{await DB.doc("users/"+id).update({role})}catch(e){dbErr(e)}}
  else{const u=get("users",id);if(u){S.users.set(id,{...u,role});if(id==="local")ME={...ME,role};saveLocal();changed()}}
}
/* ---------- Contacts privés ---------- */
const priveDe=uid=>get("prives",uid)||{};
async function savePrive(p){
  const o={...(get("prives",ME.uid)||{}),...p,id:ME.uid};if(!o.email&&ME.email)o.email=ME.email;
  S.prives.set(ME.uid,o);changed();
  if(MODE==="cloud"){try{await DB.doc("prives/"+ME.uid).set(clean(o),{merge:true})}catch(e){dbErr(e)}}else saveLocal();
}
/* ---------- Cotisations ---------- */
// Année fiscale du club : du 1er octobre au 30 septembre. Elle porte le nom de l'année où elle commence
// (« 2025 » = 1.10.2025 – 30.9.2026) et s'affiche « 2025 - 2026 ».
const exoDe=d=>{const s=String(d||"");if(!/^\d{4}-\d{2}/.test(s))return s.slice(0,4);const y=+s.slice(0,4);return String(+s.slice(5,7)>=10?y:y-1)};
const labelAn=an=>/^\d{4}$/.test(String(an))?`${an} - ${+an+1}`:String(an||"");
const debutAn=an=>an+"-10-01",finAn=an=>(+an+1)+"-09-30";
const anneeCotis=()=>exoDe(today());
const cotisPayee=(uid,an=anneeCotis())=>!!((get("cotisations",uid)||{}).paye||{})[an];
const cotisDate=(uid,an=anneeCotis())=>((get("cotisations",uid)||{}).date||{})[an]||"";
const montantCotis=()=>Number(CFG.cotisation)||70;
async function setCotis(uid,val,date,an=anneeCotis()){
  const o=get("cotisations",uid)||{id:uid,paye:{},date:{}};
  const dt=val?(date||cotisDate(uid,an)||today()):"";
  const n={...o,id:uid,paye:{...(o.paye||{}),[an]:!!val},date:{...(o.date||{}),[an]:dt},by:ME.pseudo||"",at:new Date().toISOString()};
  S.cotisations.set(uid,n);changed();
  if(MODE==="cloud"){try{await DB.doc("cotisations/"+uid).set(clean(n))}catch(e){S.cotisations.set(uid,o);changed();dbErr(e)}}else saveLocal();
}
async function removeUser(u){
  if(MODE==="cloud"){
    try{const b=DB.batch();b.delete(DB.doc("users/"+u.id));if(u.pseudo)b.delete(DB.doc("pseudos/"+pseudoKey(u.pseudo)));await b.commit()}catch(e){dbErr(e)}
  }else{S.users.delete(u.id);saveLocal();changed()}
}
// Premier administrateur en ligne : copie le contenu de départ (comité, wiki, urgences…) si la base est vide.
async function importSeed(){
  for(const c of ["comite","moniteurs","urgences","elevages","wiki"]){
    if(S[c].size)continue;
    for(const o of seedInto(c,SEED[c]))await put(c,o);
  }
  await putCfg({});
}

/* ---------- Inscriptions aux cours ---------- */
const insId=(c,u)=>c+"_"+u;
const inscritsDe=cid=>all("inscriptions").filter(i=>i.cours===cid);
const estInscrit=cid=>!!ME&&S.inscriptions.has(insId(cid,ME.uid));
async function sInscrire(c){
  const o={id:insId(c.id,ME.uid),cours:c.id,uid:ME.uid,pseudo:ME.pseudo||"",chien:ME.chien||"",at:new Date().toISOString()};
  S.inscriptions.set(o.id,o);changed();
  if(MODE==="cloud"){try{await DB.doc("inscriptions/"+o.id).set(clean(o))}catch(e){S.inscriptions.delete(o.id);changed();dbErr(e);return false}}else saveLocal();
  return true;
}
const seDesinscrire=c=>del("inscriptions",insId(c.id,ME.uid));

/* ---------- Tchat ---------- */
/* Un message contient un texte, ou un message vocal ({blob,dur,mime} : voir js/vocal.js). */
const PEND=new Set(); // messages pas encore arrivés sur le serveur (petite horloge au lieu des coches)
async function sendMessage(t){
  const o={id:uid(),uid:ME.uid,pseudo:ME.pseudo||"",at:new Date().toISOString()},ok=await addAt("messages","messages/",o,t);
  if(ok)envoyerPush(membresValides(),{titre:"Tchat : "+(ME.pseudo||"nouveau message"),texte:apercuMsg(o),url:"#tchat",tag:"t-general",cat:"tchat",qui:ME.pseudo,groupe:"Tchat du club"});
  return ok;
}


/* ---------- Écriture dans une sous-collection (groupes, conversations) ---------- */
async function addAt(col,path,o,t){
  if(typeof t==="string")o.texte=t.slice(0,2000);else if(t)prepVocal(o,t);
  if(path.endsWith("/"))path+=o.id;
  S[col].set(o.id,o);PEND.add(o.id);changed();
  if(MODE==="cloud"){
    try{if(t&&t.blob)await upVocal(o,t);await DB.doc(path).set(clean(o))}
    catch(e){PEND.delete(o.id);S[col].delete(o.id);delVocal(o);changed();dbErr(e);return false}
  }else saveLocal();
  PEND.delete(o.id);changed();
  return true;
}
/* ---------- Réactions emoji sur un message (une par personne, comme WhatsApp) ----------
   Stockées dans le message : reac = {uid: "👍"}. Choisir le même emoji une deuxième fois l'enlève. */
const msgPath=x=>x.c?`convs/${x.c}/msgs/${x.id}`:x.g?`groupes/${x.g}/msgs/${x.id}`:`messages/${x.id}`;
const msgCol=x=>x.c?"dmsgs":x.g?"gmsgs":"messages";
async function reagir(x,emoji){
  if(!ME||!x)return;
  const col=msgCol(x),cur=S[col].get(x.id)||x,old=(cur.reac||{})[ME.uid],nv=old===emoji?null:emoji;
  const reac={...(cur.reac||{})};if(nv)reac[ME.uid]=nv;else delete reac[ME.uid];
  S[col].set(x.id,{...cur,reac});changed();
  if(MODE==="cloud"){try{await DB.doc(msgPath(x)).update({["reac."+ME.uid]:nv||firebase.firestore.FieldValue.delete()})}catch(e){S[col].set(x.id,cur);changed();dbErr(e)}}
  else saveLocal();
}
async function delAt(col,path,id){
  const old=S[col].get(id);S[col].delete(id);changed();
  if(MODE==="cloud"){try{await DB.doc(path).delete()}catch(e){if(old)S[col].set(id,old);changed();dbErr(e)}}else saveLocal();
}

/* ---------- Groupes de discussion ----------
   Le comité crée les groupes ; chacun·e rejoint ou quitte un groupe ouvert. Un groupe privé est caché :
   seul·es ses membres le voient, et un membre du comité qui en fait partie y invite les autres. Seuls les membres d'un groupe en lisent le fil. */
const dansGroupe=g=>!!ME&&!!g&&(g.membres||[]).includes(ME.uid);
const groupeVisible=g=>!g.prive||dansGroupe(g);
const gereGroupe=g=>isComite()&&(!g.prive||dansGroupe(g)||isAdmin());
async function setMembresGroupe(g,membres){
  const avant=new Set(g.membres||[]);
  const n=await put("groupes",{...g,membres});
  membres.filter(u=>!avant.has(u)&&u!==ME.uid).forEach(u=>notifier(u,"Invitation au groupe « "+g.nom+" »",(ME.pseudo||"Le comité")+" t’a ajouté·e au groupe"+(g.prive?" privé":"")+" « "+g.nom+" ».","#tchat/"+g.id));
  return n;
}
function watchGroupe(gid){const g=get("groupes",gid);if(!dansGroupe(g))return;
  dynSub("g:"+gid,"gmsgs",DB.collection("groupes").doc(gid).collection("msgs").orderBy("at","desc").limit(200));
  dynSub("l:"+gid,"glus",DB.collection("groupes").doc(gid).collection("lus"),d=>({...d,id:gid+"|"+d.id,k:gid,uid:d.id}))}
async function rejoindreGroupe(g,on){
  const m=new Set(g.membres||[]);on?m.add(ME.uid):m.delete(ME.uid);
  S.groupes.set(g.id,{...g,membres:[...m]});changed();
  if(MODE==="cloud"){
    if(!on)dynOff("g:"+g.id);
    try{const F=firebase.firestore.FieldValue;await DB.doc("groupes/"+g.id).update({membres:on?F.arrayUnion(ME.uid):F.arrayRemove(ME.uid)})}catch(e){S.groupes.set(g.id,g);changed();dbErr(e)}
  }else saveLocal();
}
async function sendGroupe(gid,t){
  const o={id:uid(),g:gid,uid:ME.uid,pseudo:ME.pseudo||"",at:new Date().toISOString()},ok=await addAt("gmsgs",`groupes/${gid}/msgs/`,o,t),g=get("groupes",gid);
  if(ok&&g)envoyerPush(g.membres||[],{titre:g.nom+" : "+(ME.pseudo||"nouveau message"),texte:apercuMsg(o),url:"#tchat/"+gid,tag:"t-"+gid,cat:"groupe",qui:ME.pseudo,groupe:g.nom});
  return ok;
}
// Supprimer un message (tchat, groupe ou privé) : le son d'un message vocal part avec.
const delMsg=x=>{delVocal(x);return delAt(msgCol(x),msgPath(x),x.id)};
const delGroupeMsg=delMsg;

/* ---------- Accusés de lecture (coches grises / bleues) ----------
   Tchat général et groupes : chaque membre enregistre jusqu'où il a lu (lus/{uid} et groupes/{id}/lus/{uid} : {at}).
   Messages privés : la conversation garde déjà lu.{uid}. */
function marquerLu(k,at){
  if(!ME||!at||!isMember())return;
  const gen=k==="general",col=gen?"lus":"glus",id=gen?ME.uid:k+"|"+ME.uid,cur=get(col,id);
  if(cur&&String(cur.at)>=String(at))return;
  S[col].set(id,{id,k,uid:ME.uid,at});
  if(MODE==="cloud")DB.doc(gen?"lus/"+ME.uid:`groupes/${k}/lus/${ME.uid}`).set({at}).catch(e=>console.warn("lu",e.code));else saveLocal();
}
// Qui a lu ce message (sans son auteur·rice).
function lecteurs(k,x){
  const gen=k==="general";
  return all(gen?"lus":"glus").filter(l=>(gen||l.k===k)&&(l.uid||l.id)!==x.uid&&String(l.at)>=String(x.at)).map(l=>l.uid||l.id);
}
// État d'un de ses messages : "pend" (en cours d'envoi), "env" (envoyé, pas encore lu), "lu" (vu).
function etatTchat(k,x){
  if(PEND.has(x.id))return{s:"pend"};
  const qui=lecteurs(k,x),g=k!=="general"&&get("groupes",k);
  const tot=g?(g.membres||[]).filter(u=>u!==x.uid).length:all("users").filter(u=>MEMBERS.includes(u.role)&&u.id!==x.uid).length;
  return{s:qui.length?"lu":"env",qui,tot};
}
function etatDM(cid,x){
  if(PEND.has(x.id))return{s:"pend"};
  const cv=get("convs",cid),o=cv&&(cv.p||[]).find(u=>u!==x.uid);
  return{s:o&&String((cv.lu||{})[o]||"")>=String(x.at)?"lu":"env"};
}

/* ---------- Messages non lus du tchat (mémorisé sur cet appareil) ---------- */
function vuLe(k){const key="bcv-vu-"+k;let v=ls(key);if(v===null){v=new Date().toISOString();ls(key,v)}return v}
const marquerVu=(k,at)=>{const v=at||new Date().toISOString();if(String(v)>String(ls("bcv-vu-"+k)||""))ls("bcv-vu-"+k,v)};
function nonLusCanal(k){
  if(!isMember())return 0;const vu=vuLe(k||"general");
  return(k?all("gmsgs").filter(x=>x.g===k):all("messages")).filter(x=>x.uid!==ME.uid&&String(x.at)>vu).length;
}
const tchatNonLus=()=>!isMember()?0:nonLusCanal("")+all("groupes").filter(dansGroupe).reduce((a,g)=>a+nonLusCanal(g.id),0);
// Rond de couleur « non lu », avec le nombre.
const dotNL=n=>n?` <em class="nonlu" aria-label="${n} non lu${n>1?"s":""}">${n>99?"99+":n}</em>`:"";

/* ---------- Messages privés ---------- */
const convId=(a,b)=>[a,b].sort().join("_");
const autreDe=cv=>(cv.p||[]).find(x=>x!==ME.uid)||ME.uid;
const convNonLue=cv=>!!cv.lastBy&&cv.lastBy!==ME.uid&&String((cv.lu||{})[ME.uid]||"")<String(cv.lastAt||"");
function watchConv(cid){dynSub("c:"+cid,"dmsgs",DB.collection("convs").doc(cid).collection("msgs").orderBy("at","desc").limit(200))}
async function sendDM(to,t){
  const cid=convId(ME.uid,to),at=new Date().toISOString(),old=get("convs",cid)||{};
  const msg={id:uid(),c:cid,uid:ME.uid,at};
  if(typeof t==="string")msg.texte=t.slice(0,2000);else prepVocal(msg,t);
  const cv={p:[ME.uid,to].sort(),noms:{...(old.noms||{}),[ME.uid]:ME.pseudo||"",[to]:(get("users",to)||{}).pseudo||(old.noms||{})[to]||""},
    last:apercuMsg(msg).slice(0,140),lastAt:at,lastBy:ME.uid,lu:{...(old.lu||{}),[ME.uid]:at}};
  S.dmsgs.set(msg.id,msg);S.convs.set(cid,{...cv,id:cid});PEND.add(msg.id);changed();
  if(MODE==="cloud"){
    try{if(t.blob)await upVocal(msg,t);const b=DB.batch();b.set(DB.doc("convs/"+cid),cv);b.set(DB.doc(`convs/${cid}/msgs/${msg.id}`),clean(msg));await b.commit()}
    catch(e){PEND.delete(msg.id);S.dmsgs.delete(msg.id);delVocal(msg);if(old.p)S.convs.set(cid,old);else S.convs.delete(cid);changed();dbErr(e);return false}
  }else saveLocal();
  PEND.delete(msg.id);changed();
  envoyerPush([to],{titre:"Message de "+(ME.pseudo||"un membre"),texte:apercuMsg(msg),url:"#boite/m/"+ME.uid,tag:"dm-"+cid,cat:"prive",groupe:"Message de "+(ME.pseudo||"un membre")});
  return true;
}
async function lireConv(cid){
  const cv=get("convs",cid);if(!cv||!convNonLue(cv))return;
  // Jamais avant le dernier message (si l'horloge du téléphone retarde, la coche passerait quand même au bleu).
  const now=new Date().toISOString(),at=now>String(cv.lastAt||"")?now:String(cv.lastAt);
  S.convs.set(cid,{...cv,lu:{...(cv.lu||{}),[ME.uid]:at}});changed();
  if(MODE==="cloud")DB.doc("convs/"+cid).update({["lu."+ME.uid]:at}).catch(e=>console.warn(e));else saveLocal();
}
const delDM=delMsg;

/* ---------- Notifications dans l'app (enveloppe en haut) ---------- */
const mesNotifs=()=>ME?all("notifs").filter(n=>n.to===ME.uid).sort((a,b)=>String(b.at).localeCompare(a.at)):[];
const nbNonLus=()=>!isMember()?0:mesNotifs().filter(n=>!n.lu).length+all("convs").filter(convNonLue).length;
async function notifier(to,titre,texte,lien){
  if(!to||!ME)return;
  const o={id:uid(),to,from:ME.uid,titre:String(titre).slice(0,150),texte:String(texte||"").slice(0,300),lien:lien||"",at:new Date().toISOString(),lu:false};
  if(MODE==="cloud"){try{await DB.doc("notifs/"+o.id).set(o);envoyerPush([to],{titre:o.titre,texte:o.texte,url:o.lien||"#boite/notifs",tag:"n-"+o.id,cat:"notif"})}catch(e){console.warn("notif",e.code)}}
  else{S.notifs.set(o.id,o);saveLocal();changed()}
}
async function lireNotif(n){
  if(n.lu)return;S.notifs.set(n.id,{...n,lu:true});changed();
  if(MODE==="cloud")DB.doc("notifs/"+n.id).update({lu:true}).catch(e=>console.warn(e));else saveLocal();
}
const delNotif=n=>delAt("notifs","notifs/"+n.id,n.id);
// Comptes qui ont un rôle donné (pour prévenir le/la caissier·ère, par exemple).
const comptesRole=(...roles)=>{for(const r of roles){const l=all("users").filter(u=>u.role===r);if(l.length)return l}return[]};

/* ---------- Fichiers (factures, tickets) ----------
   Sans service de stockage : chaque fichier est un document de la base (moins de 1 Mo). Les photos sont réduites. */
const PDF_MAX=700*1024;
async function lireFichier(file){
  if(/^image\//.test(file.type)){const data=await shrinkImage(file,1600,.72);return{nom:file.name.replace(/\.\w+$/,"")+".jpg",type:"image/jpeg",data}}
  if(file.type==="application/pdf"){
    if(file.size>PDF_MAX)throw new Error("Ce PDF est trop lourd ("+Math.round(file.size/1024)+" Ko, maximum 700 Ko). Prends plutôt une photo du document.");
    const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file)});
    return{nom:file.name,type:file.type,data};
  }
  throw new Error("Format non pris en charge : photo ou PDF seulement.");
}
// Fichiers en attente dans un formulaire : envoyés à l'enregistrement.
const PENDING={};
async function envoyerFichiers(list,extra={}){
  const out=[];
  for(const f of list||[]){
    if(!f.tmp){out.push(f);continue}
    const p=PENDING[f.tmp];if(!p)continue;
    const o={id:uid(),nom:p.nom,type:p.type,data:p.data,uid:ME.uid,at:new Date().toISOString(),...extra};
    if(MODE==="cloud"){try{await DB.doc("fichiers/"+o.id).set(o)}catch(e){dbErr(e);throw e}}else{S.fichiers.set(o.id,o);saveLocal()}
    delete PENDING[f.tmp];out.push({id:o.id,nom:o.nom,type:o.type});
  }
  return out;
}
async function getFichier(id){
  if(S.fichiers.has(id))return S.fichiers.get(id);
  if(MODE!=="cloud")return null;
  const s=await DB.doc("fichiers/"+id).get();if(!s.exists)return null;
  const o={...s.data(),id};S.fichiers.set(id,o);return o;
}
async function supprimerFichiers(list){for(const f of list||[])if(f.id){S.fichiers.delete(f.id);if(MODE==="cloud")await DB.doc("fichiers/"+f.id).delete().catch(()=>{})}if(MODE!=="cloud")saveLocal()}
