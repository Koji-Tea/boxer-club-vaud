/* Relais des notifications push du Boxer Club Vaud (Cloudflare Worker, offre gratuite).
   L'app ne peut pas envoyer elle-même une notification à un téléphone dont l'app est fermée :
   il faut un petit serveur qui signe l'envoi avec une clé secrète (VAPID). Ce Worker est ce serveur.

   Installation (une seule fois, voir README › Notifications push) :
   1. dash.cloudflare.com › Workers & Pages › Créer › Worker « bcv-push » › Déployer › Modifier le code :
      coller tout ce fichier à la place du code d'exemple, puis Déployer.
   2. Ouvrir l'adresse du Worker (https://bcv-push.<compte>.workers.dev) : la page donne une clé.
      Paramètres › Variables et secrets › Ajouter › type « Secret », nom VAPID, valeur = la clé › Déployer.
   3. Dans l'app : Réglages › Notifications push › coller l'adresse du Worker › Enregistrer.

   Fonctionnement : l'app envoie {to:[uid…], titre, texte, url, tag, cat} avec le jeton de connexion Firebase
   de la personne qui écrit. Le Worker lit les abonnements push/{uid} dans Firestore AVEC CE JETON : les règles
   de la base s'appliquent donc (seuls les membres validés lisent les abonnements, donc seuls eux envoient).
   Aucune donnée n'est gardée ici. */

const PROJET = "boxer-club-vaud";        // projet Firebase
const CONTACT = "https://koji-tea.github.io/boxer-club-vaud/"; // « sub » VAPID : comment joindre l'expéditeur
const MAX_ENVOIS = 45;                   // l'offre gratuite limite à 50 requêtes sortantes par appel

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/* ---------- base64url ---------- */
const b64u = buf => { let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = s => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const concat = (...l) => { const u = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of l) { u.set(x, o); o += x.length; } return u; };
const txt = s => new TextEncoder().encode(s);

/* ---------- Clés VAPID ---------- */
async function nouvellesCles() {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", k.privateKey);
  return JSON.stringify({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d });
}
const clePublique = jwk => b64u(concat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y)));
function lireCles(env) {
  try { const j = JSON.parse(env.VAPID || ""); if (j.x && j.y && j.d) return j; } catch (e) {}
  return null;
}

// Jeton VAPID (JWT ES256) pour un service push (Google, Apple, Mozilla…).
async function jetonVapid(jwk, endpoint) {
  const aud = new URL(endpoint).origin;
  const h = b64u(txt(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const p = b64u(txt(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACT })));
  const key = await crypto.subtle.importKey("jwk", { ...jwk, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, txt(h + "." + p));
  return h + "." + p + "." + b64u(sig);
}

/* ---------- Chiffrement du message (RFC 8291, aes128gcm) ---------- */
async function hkdf(salt, ikm, info, bits) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bits));
}
async function chiffrer(abo, texte) {
  const uaPub = unb64u(abo.p256dh), auth = unb64u(abo.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const ua = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: ua }, eph.privateKey, 256));
  const ikm = await hkdf(auth, secret, concat(txt("WebPush: info\0"), uaPub, asPub), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, txt("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, txt("Content-Encoding: nonce\0"), 96);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const clair = concat(txt(texte), new Uint8Array([2])); // 2 = dernier (et seul) bloc
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, clair));
  const entete = new Uint8Array(21); entete.set(salt); new DataView(entete.buffer).setUint32(16, 4096); entete[20] = 65;
  return concat(entete, asPub, chiffre);
}
async function envoyer(jwk, abo, texte, urgent) {
  const corps = await chiffrer(abo, texte);
  const r = await fetch(abo.endpoint, {
    method: "POST",
    headers: {
      Authorization: "vapid t=" + (await jetonVapid(jwk, abo.endpoint)) + ", k=" + clePublique(jwk),
      "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
      TTL: "86400", Urgency: urgent ? "high" : "normal",
    },
    body: corps,
  });
  return r.status;
}

/* ---------- Lecture des abonnements dans Firestore (avec le jeton de la personne qui envoie) ---------- */
const val = v => !v ? undefined : "stringValue" in v ? v.stringValue : "booleanValue" in v ? v.booleanValue
  : "integerValue" in v ? Number(v.integerValue) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : undefined;
async function abonnements(jeton, uids, env) {
  const base = `projects/${env.PROJET || PROJET}/databases/(default)/documents`;
  // FIRESTORE_URL : seulement pour les tests contre l'émulateur (tools/test-idees-push.js).
  const r = await fetch(`${env.FIRESTORE_URL || "https://firestore.googleapis.com"}/v1/${base}:batchGet`, {
    method: "POST", headers: { Authorization: "Bearer " + jeton, "Content-Type": "application/json" },
    body: JSON.stringify({ documents: uids.map(u => `${base}/push/${u}`) }),
  });
  if (!r.ok) throw Object.assign(new Error("firestore " + r.status), { status: r.status === 401 || r.status === 403 ? 403 : 502 });
  const out = [];
  for (const x of await r.json()) {
    if (!x.found) continue;
    const d = val({ mapValue: { fields: x.found.fields || {} } }) || {};
    out.push({ uid: x.found.name.split("/").pop(), muet: d.muet || {}, abos: Object.values(d.abos || {}) });
  }
  return out;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const jwk = lireCles(env);
    if (req.method === "GET") {
      if (jwk) return json({ ok: true, cle: clePublique(jwk) });
      // Première visite : on fabrique une clé à enregistrer comme secret « VAPID » dans Cloudflare.
      const cle = await nouvellesCles();
      return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Boxer Club Vaud – notifications</title><body style="font:16px system-ui;max-width:680px;margin:40px auto;padding:0 16px">
<h1>Presque prêt !</h1><p>Copie cette clé, puis dans Cloudflare : <b>Paramètres › Variables et secrets › Ajouter</b>,
type <b>Secret</b>, nom <b>VAPID</b>, valeur = la clé ci-dessous, puis <b>Déployer</b>. Garde-la pour toi : c'est elle qui signe les notifications.</p>
<textarea readonly rows="5" style="width:100%;font:13px monospace" onclick="this.select()">${cle}</textarea>
<p>Recharge ensuite cette page : elle doit afficher <code>"ok":true</code>.</p></body>`, { headers: { "Content-Type": "text/html;charset=utf-8" } });
    }
    if (req.method !== "POST") return json({ ok: false, err: "méthode" }, 405);
    if (!jwk) return json({ ok: false, err: "Clé VAPID absente : ouvrir l'adresse du Worker pour la créer." }, 500);
    let b;
    try { b = await req.json(); } catch (e) { return json({ ok: false, err: "json" }, 400); }
    const jeton = String(req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const to = [...new Set((Array.isArray(b.to) ? b.to : []).filter(u => typeof u === "string" && /^[\w-]{1,128}$/.test(u)))].slice(0, 40);
    if (!jeton || !to.length) return json({ ok: false, err: "jeton ou destinataires manquants" }, 400);
    const cat = String(b.cat || "");
    const msg = JSON.stringify({
      titre: String(b.titre || "Boxer Club Vaud").slice(0, 120), texte: String(b.texte || "").slice(0, 240),
      url: String(b.url || "#boite").slice(0, 200), tag: String(b.tag || "").slice(0, 80), t: Date.now(),
      qui: String(b.qui || "").slice(0, 40), groupe: String(b.groupe || "").slice(0, 80),
    });
    let gens;
    try { gens = await abonnements(jeton, to, env); } catch (e) { return json({ ok: false, err: e.message }, e.status || 502); }
    const liste = gens.filter(g => !(cat && g.muet[cat] === true)).flatMap(g => g.abos.filter(a => a && a.endpoint && a.p256dh && a.auth).map(a => ({ ...a, uid: g.uid })));
    const res = await Promise.all(liste.slice(0, MAX_ENVOIS).map(a => envoyer(jwk, a, msg, true).catch(() => 0)));
    // 404 / 410 : l'abonnement n'existe plus (app désinstallée, notifications coupées). L'app de la personne le retirera.
    return json({ ok: true, envoyes: res.filter(s => s >= 200 && s < 300).length, morts: liste.filter((a, i) => res[i] === 404 || res[i] === 410).map(a => a.uid), reste: Math.max(0, liste.length - MAX_ENVOIS) });
  },
};
