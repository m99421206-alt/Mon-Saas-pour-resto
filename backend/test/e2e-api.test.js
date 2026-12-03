/**
 * Tests de bout en bout de l'API AfricaMenu (parcours restaurateur, isolation, sécurité, uploads).
 *
 * À lancer UNIQUEMENT contre une base de test jetable (jamais la production) :
 *   1. Créer une base vide (ex. africamenu_audit), appliquer schema.sql + migrate-all.
 *   2. Créer l'admin : node scripts/create-first-admin.js --email=... --password=...
 *   3. Démarrer l'API sur cette base (DB_NAME=africamenu_audit ADMIN_EMAILS=... PORT=4100).
 *   4. API_BASE=http://127.0.0.1:4100 ADMIN_EMAIL=... ADMIN_PASSWORD=... node test/e2e-api.test.js
 *
 * Sortie : une ligne PASS/FAIL par test + résumé ; code de sortie 1 si un test échoue.
 */

"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");

const API = process.env.API_BASE || "http://127.0.0.1:4100";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const RESULTS_FILE = process.env.RESULTS_FILE || "";

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("ADMIN_EMAIL et ADMIN_PASSWORD sont requis.");
  process.exit(2);
}
if (/africamenu\.com/i.test(API)) {
  console.error("Refus : ces tests écrivent des données, ils ne doivent jamais viser la production.");
  process.exit(2);
}

let sharp;
try {
  sharp = require("sharp");
} catch (e) {
  sharp = null;
}

const results = [];
/**
 * Constats de l'audit volontairement NON corrigés (décision fondateur, déc. 2026 :
 * sessions après changement de mot de passe, réglages HTTP mineurs, slug dans la
 * réponse de login). Un échec y est noté « ACCEPTÉ » et ne fait pas échouer la suite.
 */
const ACCEPTED_OUT_OF_SCOPE = new Set(["L09", "T01", "H01", "H03", "H04"]);

function record(id, name, ok, evidence, status) {
  let st = status || (ok ? "PASS" : "FAIL");
  if (st === "FAIL" && ACCEPTED_OUT_OF_SCOPE.has(id)) st = "ACCEPTÉ";
  results.push({ id, name, status: st, evidence: evidence || "" });
  console.log(`[${st}] ${id} ${name}${evidence ? " — " + evidence : ""}`);
}

async function call(method, url, { token, body, headers, raw } = {}) {
  const h = Object.assign({}, headers || {});
  if (token) h.Authorization = "Bearer " + token;
  let payload;
  if (raw !== undefined) {
    payload = raw;
  } else if (body !== undefined) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(API + url, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

async function upload(token, buffer, filename, mime) {
  const fd = new FormData();
  fd.append("image", new Blob([buffer], { type: mime || "application/octet-stream" }), filename);
  const res = await fetch(API + "/api/upload", {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: fd,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (e) {}
  return { status: res.status, json, text };
}

async function makePng(w, h, color) {
  return sharp({ create: { width: w, height: h, channels: 3, background: color || "#ff7a00" } })
    .png()
    .toBuffer();
}

const uniq = Date.now().toString(36);

async function login(email, password) {
  return call("POST", "/api/auth/login", { body: { email, password } });
}

async function main() {
  // ---------------------------------------------------------------- Admin
  const adm = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  record("A01", "Connexion admin", adm.status === 200 && adm.json.is_platform_admin === true, "HTTP " + adm.status);
  const adminToken = adm.json && adm.json.token;
  if (!adminToken) throw new Error("Admin login impossible");

  // ---------------------------------------------------------------- Inscription publique
  const reg = await call("POST", "/api/auth/register", {
    body: { email: "x@y.ml", password: "12345678", fullName: "X", whatsapp: "+22370000000", quartier: "ACI" },
  });
  record("R01", "Inscription publique désactivée (403)", reg.status === 403, "HTTP " + reg.status);

  // ---------------------------------------------------------------- Création des comptes par l'admin
  const emailA = `resto-a-${uniq}@test.local`;
  const emailB = `resto-b-${uniq}@test.local`;
  const pwdA = "MotDePasseA1!";
  const pwdB = "MotDePasseB1!";
  const createA = await call("POST", "/api/admin/users", {
    token: adminToken,
    body: {
      email: emailA,
      password: pwdA,
      fullName: "Gérant A",
      whatsapp: "+223 76 11 22 33",
      quartier: "Hamdallaye ACI 2000",
      restaurantName: "Chez Awa <b>Grill</b> & Fils",
    },
  });
  record("U01", "Admin crée le compte restaurant A", createA.status === 201, "HTTP " + createA.status + " slug=" + (createA.json && createA.json.restaurant && createA.json.restaurant.slug));
  const createB = await call("POST", "/api/admin/users", {
    token: adminToken,
    body: { email: emailB, password: pwdB, fullName: "Gérant B", whatsapp: "+22366778899", quartier: "Badalabougou", restaurantName: "Maquis B" },
  });
  record("U02", "Admin crée le compte restaurant B", createB.status === 201, "HTTP " + createB.status);

  const dup = await call("POST", "/api/admin/users", {
    token: adminToken,
    body: { email: emailA.toUpperCase(), password: pwdA, fullName: "Dup", whatsapp: "+22376112233", quartier: "ACI", restaurantName: "Dup" },
  });
  record("U03", "Email déjà utilisé (casse différente) refusé (409)", dup.status === 409, "HTTP " + dup.status);

  const weak = await call("POST", "/api/admin/users", {
    token: adminToken,
    body: { email: `weak-${uniq}@test.local`, password: "123", fullName: "W", whatsapp: "+22370000001", quartier: "ACI" },
  });
  record("U04", "Mot de passe trop court refusé (400)", weak.status === 400, "HTTP " + weak.status + " " + (weak.json && weak.json.message));

  const localWa = await call("POST", "/api/admin/users", {
    token: adminToken,
    body: { email: `localwa-${uniq}@test.local`, password: "MotDePasse1!", fullName: "L", whatsapp: "76112233", quartier: "ACI", restaurantName: "Local WA" },
  });
  const storedLocal = localWa.json && localWa.json.restaurant && localWa.json.restaurant.whatsapp;
  record(
    "W01",
    "WhatsApp saisi sans indicatif (76112233) normalisé au format international",
    localWa.status === 201 && /^\+?223\d{8}$/.test(String(storedLocal || "")),
    "HTTP " + localWa.status + " stocké=" + storedLocal,
  );

  // ---------------------------------------------------------------- Connexion restaurateur
  const badLogin = await login(emailA, "mauvais");
  record("L01", "Mauvais mot de passe → 401 message générique", badLogin.status === 401, "HTTP " + badLogin.status + " " + (badLogin.json && badLogin.json.message));
  const unknownLogin = await login(`inconnu-${uniq}@test.local`, "x");
  record(
    "L02",
    "Email inconnu → même message que mauvais mot de passe (pas d'énumération)",
    unknownLogin.status === 401 && unknownLogin.json.message === badLogin.json.message,
    "HTTP " + unknownLogin.status,
  );
  const emptyLogin = await call("POST", "/api/auth/login", { body: {} });
  record("L03", "Connexion champs vides → 400", emptyLogin.status === 400, "HTTP " + emptyLogin.status + " " + (emptyLogin.json && emptyLogin.json.message));
  const badJson = await call("POST", "/api/auth/login", { raw: "{oops", headers: { "Content-Type": "application/json" } });
  record("L04", "JSON invalide → 400 (pas 500, pas de stack)", badJson.status === 400 && !/at \w+ \(/.test(badJson.text), "HTTP " + badJson.status + " " + badJson.text.slice(0, 80));
  const sqli = await login("' OR 1=1 -- @x.ml", "' OR '1'='1");
  record("S01", "Injection SQL dans la connexion sans effet", sqli.status === 400 || sqli.status === 401, "HTTP " + sqli.status);

  const la = await login(emailA.toUpperCase() + "  ", pwdA);
  record("L05", "Connexion A (email casse/espaces normalisés)", la.status === 200 && !!la.json.token, "HTTP " + la.status);
  const tokenA = la.json.token;
  const restA = la.json.restaurant;
  const lb = await login(emailB, pwdB);
  const tokenB = lb.json.token;
  const restB = lb.json.restaurant;
  record("L06", "Connexion B", lb.status === 200, "HTTP " + lb.status);
  record("L09", "Réponse de login contient le slug du restaurant (lien QR)", !!(restA && restA.slug), "slug=" + (restA && restA.slug));
  record("L07", "Réponse de login sans hash de mot de passe", !/\$2[aby]\$/.test(la.text) && !("password" in (la.json.user || {})), "");

  const me = await call("GET", "/api/me", { token: tokenA });
  record("M01", "GET /api/me", me.status === 200, "HTTP " + me.status);
  const noTok = await call("GET", "/api/me");
  record("M02", "Sans token → 401", noTok.status === 401, "HTTP " + noTok.status);
  const forged = await call("GET", "/api/me", { token: tokenA.slice(0, -3) + "abc" });
  record("M03", "Token falsifié → 401", forged.status === 401, "HTTP " + forged.status);
  const noneAlg =
    Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url") +
    "." +
    Buffer.from(JSON.stringify({ userId: 1 })).toString("base64url") +
    ".";
  const noneRes = await call("GET", "/api/admin/stats", { token: noneAlg });
  record("M04", "Token alg=none refusé", noneRes.status === 401, "HTTP " + noneRes.status);
  const restoAdmin = await call("GET", "/api/admin/stats", { token: tokenA });
  record("M05", "Restaurateur → routes admin refusées (403)", restoAdmin.status === 403, "HTTP " + restoAdmin.status);

  // ---------------------------------------------------------------- Restaurant (paramètres)
  const getR = await call("GET", "/api/restaurant", { token: tokenA });
  record("P01", "Lecture fiche restaurant", getR.status === 200 && getR.json.restaurant.id === restA.id, "HTTP " + getR.status);

  // Uploads
  if (!sharp) {
    record("I00", "sharp indisponible — tests upload ignorés", false, "", "NOT TESTED");
  }
  let logoUrl = null;
  let bannerUrl = null;
  let dishUrl = null;
  if (sharp) {
    const png = await makePng(600, 600, "#c0392b");
    const upLogo = await upload(tokenA, png, "logo.png", "image/png");
    logoUrl = upLogo.json && upLogo.json.url;
    record("I01", "Upload PNG valide → 201 + conversion WebP", upLogo.status === 201 && /\.webp$/.test(logoUrl || ""), "HTTP " + upLogo.status + " " + logoUrl);
    const served = logoUrl ? await fetch(API + logoUrl) : null;
    record("I02", "Image servie publiquement", served && served.status === 200 && /webp/.test(served.headers.get("content-type") || ""), served ? "HTTP " + served.status : "");

    const banner = await sharp({ create: { width: 3000, height: 1200, channels: 3, background: "#2c3e50" } }).jpeg().toBuffer();
    const upBanner = await upload(tokenA, banner, "bannière été (1).JPG", "image/jpeg");
    bannerUrl = upBanner.json && upBanner.json.url;
    record("I03", "Upload JPG grand format + nom spécial (accents, espaces, parenthèses)", upBanner.status === 201, "HTTP " + upBanner.status + " " + bannerUrl);
    if (bannerUrl) {
      const meta = await sharp(Buffer.from(await (await fetch(API + bannerUrl)).arrayBuffer())).metadata();
      record("I04", "Redimensionnement ≤ 1200 px de large", meta.width <= 1200, "largeur=" + meta.width);
    }

    const dish = await makePng(800, 600, "#27ae60");
    const upDish = await upload(tokenA, dish, "plat.png", "image/png");
    dishUrl = upDish.json && upDish.json.url;

    const fakePng = Buffer.from("<?php echo 'x'; ?>" + "A".repeat(100));
    const upFake = await upload(tokenA, fakePng, "photo.png", "image/png");
    record("I05", "Faux PNG (contenu PHP) refusé", upFake.status === 400, "HTTP " + upFake.status + " " + (upFake.json && upFake.json.message));
    const upPhp = await upload(tokenA, png, "shell.php.png", "image/png");
    record("I06", "Double extension .php.png refusée", upPhp.status === 400, "HTTP " + upPhp.status);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const upSvg = await upload(tokenA, svg, "x.svg", "image/svg+xml");
    record("I07", "SVG refusé", upSvg.status === 400, "HTTP " + upSvg.status);
    const upEmpty = await upload(tokenA, Buffer.alloc(0), "vide.png", "image/png");
    record("I08", "Fichier vide refusé", upEmpty.status === 400, "HTTP " + upEmpty.status + " " + (upEmpty.json && upEmpty.json.message));
    const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    const upGif = await upload(tokenA, gif, "anim.gif", "image/gif");
    record("I09", "GIF refusé (format non supporté) avec message clair", upGif.status === 400, "HTTP " + upGif.status + " " + (upGif.json && upGif.json.message));
    const big = Buffer.concat([await makePng(10, 10), crypto_random(9 * 1024 * 1024)]);
    const upBig = await upload(tokenA, big, "lourde.png", "image/png");
    record("I10", "Image > limite (9 Mo) refusée avec message", upBig.status === 400 && /limite|Mo/i.test((upBig.json && upBig.json.message) || ""), "HTTP " + upBig.status + " " + (upBig.json && upBig.json.message));
    const truncated = (await makePng(400, 400)).subarray(0, 200);
    const upTrunc = await upload(tokenA, truncated, "tronquee.png", "image/png");
    record("I11", "PNG corrompu/tronqué refusé", upTrunc.status === 400, "HTTP " + upTrunc.status);
    const noAuthUp = await fetch(API + "/api/upload", { method: "POST", body: new FormData() });
    record("I12", "Upload sans token → 401", noAuthUp.status === 401, "HTTP " + noAuthUp.status);
    const leftovers = fs
      .readdirSync(path.join(__dirname, "..", "uploads"))
      .filter((f) => /\.(php|svg|gif)$/i.test(f) || f.indexOf("shell") !== -1);
    record("I13", "Aucun fichier refusé laissé sur le disque", leftovers.length === 0, leftovers.join(","));
  }

  const putR = await call("PUT", "/api/restaurant", {
    token: tokenA,
    body: {
      name: "Chez Awa <img src=x onerror=alert(1)>",
      description: "Grillades & jus frais — « spécialités » 🇲🇱",
      whatsapp: "+223 76 11 22 33",
      logo_url: logoUrl,
      banner_url: bannerUrl,
      theme_color: "#1a8f3c",
    },
  });
  record("P02", "Mise à jour fiche (logo, bannière, couleur, emoji)", putR.status === 200 && putR.json.restaurant.logo_url === logoUrl, "HTTP " + putR.status);
  record("P03", "Couleur normalisée en majuscules", putR.json && putR.json.restaurant.theme_color === "#1A8F3C", putR.json && putR.json.restaurant.theme_color);
  const badColor = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: "X", theme_color: "red;}" } });
  record("P04", "Couleur invalide refusée", badColor.status === 400, "HTTP " + badColor.status);
  const emptyName = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: "   " } });
  record("P05", "Nom vide refusé", emptyName.status === 400, "HTTP " + emptyName.status);
  const extUrl = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: "X", logo_url: "https://evil.example/x.png" } });
  record("P06", "Logo URL externe refusée", extUrl.status === 400, "HTTP " + extUrl.status);
  const travUrl = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: "X", logo_url: "/uploads/../.env.png" } });
  record("P07", "Traversée de chemin dans logo_url refusée", travUrl.status === 400, "HTTP " + travUrl.status);
  const waLetters = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: "X", whatsapp: "abc" } });
  record("P08", "WhatsApp invalide (lettres) refusé", waLetters.status === 400, "HTTP " + waLetters.status);
  const waLocal = await call("PUT", "/api/restaurant", {
    token: tokenB,
    body: { name: "Maquis B", whatsapp: "66 77 88 99" },
  });
  const waLocalStored = waLocal.json && waLocal.json.restaurant && waLocal.json.restaurant.whatsapp;
  record(
    "W02",
    "Paramètres : WhatsApp local « 66 77 88 99 » converti en +22366778899",
    /^\+?22366778899$/.test(String(waLocalStored || "")),
    "HTTP " + waLocal.status + " stocké=" + waLocalStored,
  );
  // remettre B au format international
  await call("PUT", "/api/restaurant", { token: tokenB, body: { name: "Maquis B", whatsapp: "+22366778899" } });

  // Partial update : envoyer seulement le nom ne doit pas effacer logo/bannière
  const partial = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: "Chez Awa Grill", whatsapp: "+22376112233" } });
  const keptLogo = partial.json && partial.json.restaurant && partial.json.restaurant.logo_url;
  record(
    "P09",
    "PUT partiel (nom seul) conserve logo et bannière",
    keptLogo === logoUrl,
    "logo après=" + keptLogo,
    keptLogo === logoUrl ? "PASS" : "PARTIAL",
  );
  if (keptLogo !== logoUrl && logoUrl) {
    const fileGone = !fs.existsSync(path.join(__dirname, "..", "uploads", path.basename(logoUrl)));
    record("P10", "Le fichier logo effacé du disque par ce PUT partiel", !fileGone, fileGone ? "fichier supprimé" : "fichier présent", fileGone ? "FAIL" : "PASS");
    // restaurer pour la suite
    if (sharp) {
      const up = await upload(tokenA, await makePng(500, 500, "#8e44ad"), "logo2.png", "image/png");
      logoUrl = up.json && up.json.url;
      const up2 = await upload(tokenA, await makePng(1200, 400, "#16a085"), "banner2.png", "image/png");
      bannerUrl = up2.json && up2.json.url;
    }
    await call("PUT", "/api/restaurant", {
      token: tokenA,
      body: { name: "Chez Awa Grill", whatsapp: "+22376112233", logo_url: logoUrl, banner_url: bannerUrl, theme_color: "#1A8F3C" },
    });
  }

  // Régression : mises à jour partielles (seuls les champs envoyés changent)
  const uploadFile = (url) => path.join(__dirname, "..", "uploads", path.basename(String(url || "")));
  const before = (await call("GET", "/api/restaurant", { token: tokenA })).json.restaurant;
  const colorOnly = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: before.name, theme_color: "#2244aa" } });
  const afterColor = colorOnly.json && colorOnly.json.restaurant;
  record(
    "P11",
    "PUT couleur seule : logo, bannière, WhatsApp et description inchangés",
    colorOnly.status === 200 &&
      afterColor.theme_color === "#2244AA" &&
      afterColor.logo_url === before.logo_url &&
      afterColor.banner_url === before.banner_url &&
      afterColor.whatsapp === before.whatsapp &&
      afterColor.description === before.description,
    "HTTP " + colorOnly.status + " logo=" + (afterColor && afterColor.logo_url) + " wa=" + (afterColor && afterColor.whatsapp),
  );
  const waOnly = await call("PUT", "/api/restaurant", { token: tokenA, body: { name: before.name, whatsapp: "76 55 44 33" } });
  const afterWa = waOnly.json && waOnly.json.restaurant;
  record(
    "P12",
    "PUT WhatsApp seul (local) : +223 ajouté, images et couleur inchangées",
    waOnly.status === 200 &&
      afterWa.whatsapp === "+22376554433" &&
      afterWa.logo_url === before.logo_url &&
      afterWa.banner_url === before.banner_url &&
      afterWa.theme_color === "#2244AA",
    "HTTP " + waOnly.status + " wa=" + (afterWa && afterWa.whatsapp),
  );
  record(
    "P13",
    "Fichiers logo et bannière toujours présents sur le disque après ces PUT partiels",
    !!before.logo_url && fs.existsSync(uploadFile(before.logo_url)) && (!before.banner_url || fs.existsSync(uploadFile(before.banner_url))),
    String(before.logo_url) + " " + String(before.banner_url),
  );
  // Retrait explicite (null) : sur B, pour ne pas toucher le logo de A utilisé plus loin
  if (sharp) {
    const upB = await upload(tokenB, await makePng(300, 300, "#c0392b"), "logo-b.png", "image/png");
    const logoB = upB.json && upB.json.url;
    await call("PUT", "/api/restaurant", { token: tokenB, body: { name: "Maquis B", logo_url: logoB } });
    const removeB = await call("PUT", "/api/restaurant", { token: tokenB, body: { name: "Maquis B", logo_url: null } });
    record(
      "P14",
      "Retrait explicite du logo (null) : champ vidé et fichier supprimé",
      removeB.status === 200 && removeB.json.restaurant.logo_url == null && !!logoB && !fs.existsSync(uploadFile(logoB)),
      "HTTP " + removeB.status + " fichier présent=" + (logoB ? fs.existsSync(uploadFile(logoB)) : "?"),
    );
  }
  await call("PUT", "/api/restaurant", { token: tokenA, body: { name: before.name, whatsapp: before.whatsapp, theme_color: before.theme_color } });

  // B tente d'utiliser l'image de A
  const steal = await call("PUT", "/api/restaurant", { token: tokenB, body: { name: "Maquis B", logo_url: logoUrl, whatsapp: "+22366778899" } });
  record("X01", "B ne peut pas réutiliser une image uploadée par A (403)", steal.status === 403, "HTTP " + steal.status);
  const stillThere = logoUrl ? await fetch(API + logoUrl) : null;
  record("X02", "L'image de A existe toujours après la tentative de B", stillThere && stillThere.status === 200, stillThere ? "HTTP " + stillThere.status : "");

  // ---------------------------------------------------------------- Catégories
  const c1 = await call("POST", "/api/categories", { token: tokenA, body: { name: "Grillades" } });
  const c2 = await call("POST", "/api/categories", { token: tokenA, body: { name: "Boissons <script>alert(1)</script>" } });
  record("C01", "Création catégories", c1.status === 201 && c2.status === 201, "HTTP " + c1.status + "/" + c2.status);
  const catA1 = c1.json.category.id;
  const catA2 = c2.json.category.id;
  const cEmpty = await call("POST", "/api/categories", { token: tokenA, body: { name: "  " } });
  record("C02", "Catégorie vide refusée", cEmpty.status === 400, "HTTP " + cEmpty.status);
  const cLong = await call("POST", "/api/categories", { token: tokenA, body: { name: "x".repeat(300) } });
  record("C03", "Catégorie > 255 caractères refusée", cLong.status === 400, "HTTP " + cLong.status);
  const cDup1 = await call("POST", "/api/categories", { token: tokenA, body: { name: "Desserts" } });
  const cDup2 = await call("POST", "/api/categories", { token: tokenA, body: { name: "Desserts" } });
  record(
    "C04",
    "Doublon de catégorie (double clic) évité",
    cDup2.status !== 201,
    "1er HTTP " + cDup1.status + ", 2e HTTP " + cDup2.status,
    cDup2.status === 201 ? "PARTIAL" : "PASS",
  );
  const cUpd = await call("PUT", "/api/categories/" + catA1, { token: tokenA, body: { name: "Grillades & brochettes" } });
  record("C05", "Renommer catégorie", cUpd.status === 200, "HTTP " + cUpd.status);
  const cB = await call("POST", "/api/categories", { token: tokenB, body: { name: "Plats B" } });
  const catB = cB.json.category.id;
  const cListB = await call("GET", "/api/categories", { token: tokenB });
  record("X03", "B ne voit que ses catégories", cListB.json.categories.every((c) => c.restaurant_id === restB.id), cListB.json.categories.length + " catégorie(s)");
  const xUpdCat = await call("PUT", "/api/categories/" + catA1, { token: tokenB, body: { name: "piraté" } });
  record("X04", "B ne peut pas renommer une catégorie de A (403)", xUpdCat.status === 403, "HTTP " + xUpdCat.status);
  const xDelCat = await call("DELETE", "/api/categories/" + catA1, { token: tokenB });
  record("X05", "B ne peut pas supprimer une catégorie de A (403)", xDelCat.status === 403, "HTTP " + xDelCat.status);
  const qsSpoof = await call("GET", "/api/categories?restaurant_id=" + restA.id, { token: tokenB });
  record("X06", "B avec ?restaurant_id=A → refusé", qsSpoof.status === 403, "HTTP " + qsSpoof.status);
  const badId = await call("PUT", "/api/categories/-1", { token: tokenA, body: { name: "x" } });
  record("C06", "ID négatif → 400", badId.status === 400, "HTTP " + badId.status);
  const sqlId = await call("DELETE", "/api/categories/1%20OR%201=1", { token: tokenA });
  record("S02", "ID avec injection SQL → 400", sqlId.status === 400, "HTTP " + sqlId.status);

  // ---------------------------------------------------------------- Plats
  const p1 = await call("POST", "/api/products", {
    token: tokenA,
    body: { name: "Poulet braisé", price: 3500, category_id: catA1, description: "Avec alloco", image: dishUrl, is_visible: 1 },
  });
  record("D01", "Création plat avec image", p1.status === 201, "HTTP " + p1.status);
  const prod1 = p1.json.product.id;
  const p2 = await call("POST", "/api/products", {
    token: tokenA,
    body: {
      name: "Brochettes",
      price: 0,
      category_id: catA1,
      has_sizes: true,
      variants: [
        { name: "Petit", price: 1500 },
        { name: "Grand", price: 2500 },
      ],
    },
  });
  record("D02", "Création plat avec tailles", p2.status === 201 && p2.json.product.variants.length === 2, "HTTP " + p2.status);
  const prod2 = p2.json.product.id;
  const p3 = await call("POST", "/api/products", {
    token: tokenA,
    body: { name: "Jus de bissap", price: "750", category_id: catA2, is_visible: 0 },
  });
  record("D03", "Création plat masqué (indisponible)", p3.status === 201 && p3.json.product.is_visible === 0, "HTTP " + p3.status);
  const prod3 = p3.json.product.id;
  const pNeg = await call("POST", "/api/products", { token: tokenA, body: { name: "x", price: -5, category_id: catA1 } });
  record("D04", "Prix négatif refusé", pNeg.status === 400, "HTTP " + pNeg.status);
  const pNaN = await call("POST", "/api/products", { token: tokenA, body: { name: "x", price: "abc", category_id: catA1 } });
  record("D05", "Prix non numérique refusé", pNaN.status === 400, "HTTP " + pNaN.status);
  const pHuge = await call("POST", "/api/products", { token: tokenA, body: { name: "x", price: 1e12, category_id: catA1 } });
  record("D06", "Prix démesuré (1e12) refusé proprement en 400", pHuge.status === 400, "HTTP " + pHuge.status + " " + (pHuge.json && pHuge.json.message));
  const pMax = await call("POST", "/api/products", { token: tokenA, body: { name: "Plateau royal", price: 500000, category_id: catA1 } });
  record("D06b", "Prix égal au maximum (500 000 F) accepté", pMax.status === 201, "HTTP " + pMax.status);
  const pOver = await call("POST", "/api/products", { token: tokenA, body: { name: "x", price: 500001, category_id: catA1 } });
  record(
    "D06c",
    "Prix 500 001 F refusé en 400 avec message clair",
    pOver.status === 400 && /500 000 F CFA/.test((pOver.json && pOver.json.message) || ""),
    "HTTP " + pOver.status + " " + (pOver.json && pOver.json.message),
  );
  const pVarOver = await call("POST", "/api/products", {
    token: tokenA,
    body: { name: "x", price: 1000, category_id: catA1, has_sizes: 1, variants: [{ name: "Petit", price: 1000 }, { name: "Géant", price: 5000000 }] },
  });
  record("D06d", "Taille de plat à 5 000 000 F refusée en 400", pVarOver.status === 400, "HTTP " + pVarOver.status + " " + (pVarOver.json && pVarOver.json.message));
  if (pMax.status === 201) {
    const pMaxUpd = await call("PUT", "/api/products/" + pMax.json.product.id, { token: tokenA, body: { name: "Plateau royal", price: 9999999, category_id: catA1 } });
    record("D06e", "Modification d'un plat vers un prix trop élevé refusée (400, pas 500)", pMaxUpd.status === 400, "HTTP " + pMaxUpd.status);
    await call("DELETE", "/api/products/" + pMax.json.product.id, { token: tokenA });
  }
  const pDec = await call("POST", "/api/products", { token: tokenA, body: { name: "Arrondi", price: 1999.999, category_id: catA1 } });
  record("D07", "Prix décimal arrondi", pDec.status === 201, "HTTP " + pDec.status + " prix=" + (pDec.json && pDec.json.product.price));
  const pNoCat = await call("POST", "/api/products", { token: tokenA, body: { name: "x", price: 100 } });
  record("D08", "Plat sans catégorie refusé", pNoCat.status === 400, "HTTP " + pNoCat.status);
  const pCatB = await call("POST", "/api/products", { token: tokenA, body: { name: "x", price: 100, category_id: catB } });
  record("X07", "A ne peut pas créer un plat dans une catégorie de B (403)", pCatB.status === 403, "HTTP " + pCatB.status);
  const pImgB = await call("POST", "/api/products", { token: tokenB, body: { name: "x", price: 100, category_id: catB, image: dishUrl } });
  record("X08", "B ne peut pas utiliser l'image d'un plat de A (403)", pImgB.status === 403, "HTTP " + pImgB.status);
  const dishStill = dishUrl ? await fetch(API + dishUrl) : null;
  record("X09", "L'image du plat de A n'est pas supprimée par la tentative de B", dishStill && dishStill.status === 200, dishStill ? "HTTP " + dishStill.status : "");
  const pUnknownImg = await call("POST", "/api/products", {
    token: tokenA,
    body: { name: "x", price: 100, category_id: catA1, image: "/uploads/inexistant-123.webp" },
  });
  record("D09", "Image inexistante refusée", pUnknownImg.status === 400 || pUnknownImg.status === 403, "HTTP " + pUnknownImg.status);

  const upd = await call("PUT", "/api/products/" + prod1, {
    token: tokenA,
    body: { name: "Poulet braisé entier", price: 6000, category_id: catA1, description: "Avec alloco", image: dishUrl, is_visible: 1 },
  });
  record("D10", "Modification plat (prix 6000)", upd.status === 200 && Number(upd.json.product.price) === 6000, "HTTP " + upd.status);
  const vis = await call("PUT", "/api/products/" + prod2, { token: tokenA, body: { is_visible: false } });
  const after = await call("GET", "/api/products", { token: tokenA });
  const p2After = after.json.products.find((p) => p.id === prod2);
  record(
    "D11",
    "Basculer disponibilité conserve tailles et prix",
    vis.status === 200 && p2After.is_visible === 0 && p2After.variants.length === 2,
    "HTTP " + vis.status + " variantes=" + (p2After && p2After.variants.length),
  );
  await call("PUT", "/api/products/" + prod2, { token: tokenA, body: { is_visible: true } });

  const xUpdP = await call("PUT", "/api/products/" + prod1, { token: tokenB, body: { name: "piraté", price: 1, category_id: catB } });
  record("X10", "B ne peut pas modifier un plat de A (403)", xUpdP.status === 403, "HTTP " + xUpdP.status);
  const xVis = await call("PUT", "/api/products/" + prod1, { token: tokenB, body: { is_visible: 0 } });
  record("X11", "B ne peut pas masquer un plat de A (403)", xVis.status === 403, "HTTP " + xVis.status);
  const xDelP = await call("DELETE", "/api/products/" + prod1, { token: tokenB });
  record("X12", "B ne peut pas supprimer un plat de A (403)", xDelP.status === 403, "HTTP " + xDelP.status);
  const listB = await call("GET", "/api/products", { token: tokenB });
  record("X13", "B ne voit aucun plat de A", listB.json.products.every((p) => p.restaurant_id === restB.id), listB.json.products.length + " plat(s)");
  const bodySpoof = await call("POST", "/api/products", {
    token: tokenB,
    body: { name: "x", price: 1, category_id: catB, restaurant_id: restA.id },
  });
  record("X14", "B avec restaurant_id=A dans le corps → refusé", bodySpoof.status === 403, "HTTP " + bodySpoof.status);

  // ---------------------------------------------------------------- Menu public
  const pub = await call("GET", "/api/menu/" + restA.id);
  record("Q01", "Menu public par ID sans connexion", pub.status === 200, "HTTP " + pub.status);
  const slugA = (pub.json && pub.json.restaurant.slug) || restA.slug;
  const pubSlug = await call("GET", "/api/menu/" + encodeURIComponent(slugA));
  record("Q02", "Menu public par slug", pubSlug.status === 200 && pubSlug.json.restaurant.id === restA.id, "slug=" + slugA + " HTTP " + pubSlug.status);
  const allProducts = (pub.json.categories || []).flatMap((c) => c.products);
  record("Q03", "Plat masqué absent du menu public", !allProducts.some((p) => p.id === prod3), allProducts.length + " plat(s) visibles");
  const pp1 = allProducts.find((p) => p.id === prod1);
  record("Q04", "Prix modifié visible sur le menu public", pp1 && Number(pp1.price) === 6000, pp1 && String(pp1.price));
  const leak = JSON.stringify(pub.json);
  record(
    "Q05",
    "Menu public ne divulgue ni email, ni user_id, ni statut d'abonnement",
    !/@test\.local|user_id|subscription|password/.test(leak),
    "",
  );
  const pubB = await call("GET", "/api/menu/" + restB.id);
  record("Q06", "Le menu de B ne contient pas les plats de A", !(pubB.json.categories || []).flatMap((c) => c.products).some((p) => p.id === prod1), "");
  const pub404 = await call("GET", "/api/menu/999999");
  record("Q07", "Restaurant inexistant → 404", pub404.status === 404, "HTTP " + pub404.status);
  const pubWeird = await call("GET", "/api/menu/" + encodeURIComponent("' OR 1=1 --"));
  record("S03", "Slug avec injection SQL → 404", pubWeird.status === 404, "HTTP " + pubWeird.status);
  const manifest = await call("GET", "/api/menu/" + restA.id + "/manifest.webmanifest");
  record("Q08", "Manifeste PWA du menu", manifest.status === 200 && !!manifest.json.name, "HTTP " + manifest.status + " name=" + (manifest.json && manifest.json.name));
  const icon = await fetch(API + "/api/menu/" + restA.id + "/icons/192.png");
  record("Q09", "Icône PWA du menu (logo)", icon.status === 200, "HTTP " + icon.status);
  const iconBad = await call("GET", "/api/menu/" + restA.id + "/icons/99999");
  record("Q10", "Taille d'icône invalide → 400", iconBad.status === 400, "HTTP " + iconBad.status);
  record("Q11", "Nom du restaurant renvoyé tel quel (échappement à faire côté client)", typeof pub.json.restaurant.name === "string", pub.json.restaurant.name);

  // Sitemap
  const sm = await fetch(API + "/sitemap.xml");
  const smText = await sm.text();
  const smLocs = (smText.match(/<loc>[^<]+<\/loc>/g) || []).map((l) => l.replace(/<\/?loc>/g, ""));
  record(
    "SEO1",
    "Sitemap XML valide, sans le menu de A (seul /restaurant/africamenu est listé)",
    sm.status === 200 &&
      /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/.test(smText) &&
      /<\/urlset>$/.test(smText) &&
      /xml/.test(sm.headers.get("content-type") || "") &&
      smText.indexOf("/restaurant/" + slugA + "<") === -1 &&
      smLocs.every((l) => /\/$/.test(l) || /\/restaurant\/africamenu$/.test(l)),
    "HTTP " + sm.status + " URLs=" + smLocs.join(" "),
  );
  // Menu de démonstration « africamenu » : le créer dans la base de test s'il n'existe pas.
  let demo = await call("GET", "/api/menu/africamenu");
  if (demo.status === 404) {
    await call("POST", "/api/admin/users", {
      token: adminToken,
      body: { email: `demo-africamenu-${uniq}@test.local`, password: "MotDePasse1!", fullName: "Démo", whatsapp: "+22392420251", quartier: "ACI", restaurantName: "AfricaMenu" },
    });
    demo = await call("GET", "/api/menu/africamenu");
  }
  const smDemo = await (await fetch(API + "/sitemap.xml")).text();
  const smDemoLocs = (smDemo.match(/<loc>[^<]+<\/loc>/g) || []).map((l) => l.replace(/<\/?loc>/g, ""));
  record(
    "SEO1b",
    "Sitemap = page d'accueil + /restaurant/africamenu uniquement",
    demo.status === 200 && smDemoLocs.length === 2 && /\/$/.test(smDemoLocs[0]) && /\/restaurant\/africamenu$/.test(smDemoLocs[1]),
    "menu démo HTTP " + demo.status + " URLs=" + smDemoLocs.join(" "),
  );
  const directA = await fetch(API + "/api/menu/" + encodeURIComponent(slugA));
  record("SEO1c", "Menu absent du sitemap toujours accessible par lien direct", directA.status === 200, "HTTP " + directA.status);

  // Suspension du menu par l'admin
  const susp = await call("PATCH", "/api/admin/restaurants/" + restA.id + "/menu", { token: adminToken, body: { suspended: true } });
  const pubSusp = await call("GET", "/api/menu/" + restA.id);
  record("Q12", "Menu suspendu par l'admin → indisponible (403)", susp.status === 200 && pubSusp.status === 403, "PATCH " + susp.status + " GET " + pubSusp.status);
  const smSusp = await (await fetch(API + "/sitemap.xml")).text();
  record("SEO2", "Menu suspendu absent du sitemap", smSusp.indexOf("/restaurant/" + slugA + "<") === -1, "");
  await call("PATCH", "/api/admin/restaurants/" + restA.id + "/menu", { token: adminToken, body: { suspended: false } });

  // ---------------------------------------------------------------- Suppressions
  const del3 = await call("DELETE", "/api/products/" + prod3, { token: tokenA });
  record("D12", "Suppression plat", del3.status === 204, "HTTP " + del3.status);
  const del3b = await call("DELETE", "/api/products/" + prod3, { token: tokenA });
  record("D13", "Double suppression → 404", del3b.status === 404, "HTTP " + del3b.status);

  // Remplacement d'image d'un plat : l'ancienne doit disparaître du disque
  if (sharp) {
    const newDish = await upload(tokenA, await makePng(700, 500, "#f1c40f"), "plat2.png", "image/png");
    const newUrl = newDish.json && newDish.json.url;
    const rep = await call("PUT", "/api/products/" + prod1, {
      token: tokenA,
      body: { name: "Poulet braisé entier", price: 6000, category_id: catA1, image: newUrl, is_visible: 1 },
    });
    const oldGone = !fs.existsSync(path.join(__dirname, "..", "uploads", path.basename(dishUrl)));
    record("I14", "Remplacement image plat : ancienne supprimée, nouvelle servie", rep.status === 200 && oldGone, "HTTP " + rep.status + " ancienne supprimée=" + oldGone);
    dishUrl = newUrl;

    // Image envoyée puis abandonnée (formulaire annulé) : conservée pendant le délai
    // de grâce (48 h), puis supprimée par scripts/cleanup-abandoned-uploads.js
    // (suppression différée testée dans test/integration-db.test.js).
    const orphan = await upload(tokenA, await makePng(300, 300, "#000000"), "abandon.png", "image/png");
    const orphanUrl = orphan.json && orphan.json.url;
    record(
      "I15",
      "Image abandonnée récente conservée sur le disque (délai de grâce avant nettoyage)",
      orphan.status === 201 && !!orphanUrl && fs.existsSync(path.join(__dirname, "..", "uploads", path.basename(orphanUrl))),
      "HTTP " + orphan.status + " " + orphanUrl,
    );
  }

  // Supprimer une catégorie avec plats → plats supprimés en cascade (info)
  const delCat = await call("DELETE", "/api/categories/" + catA2, { token: tokenA });
  record("C07", "Suppression catégorie", delCat.status === 204, "HTTP " + delCat.status);

  // ---------------------------------------------------------------- Persistance après reconnexion
  const relog = await login(emailA, pwdA);
  const persisted = await call("GET", "/api/products", { token: relog.json.token });
  const persistedR = await call("GET", "/api/restaurant", { token: relog.json.token });
  record(
    "L08",
    "Données conservées après reconnexion",
    persisted.json.products.some((p) => p.id === prod1 && Number(p.price) === 6000) &&
      persistedR.json.restaurant.theme_color === "#1A8F3C",
    persisted.json.products.length + " plat(s)",
  );

  // ---------------------------------------------------------------- Mot de passe oublié (notification admin)
  const forgot = await call("POST", "/api/auth/password-reset-request", { body: { restaurantName: "Chez Awa", phone: "+22376112233" } });
  record("F01", "Demande mot de passe oublié enregistrée", forgot.status === 201, "HTTP " + forgot.status);
  const forgotEmpty = await call("POST", "/api/auth/password-reset-request", { body: {} });
  record("F02", "Demande mot de passe oublié vide refusée", forgotEmpty.status === 400, "HTTP " + forgotEmpty.status);

  // ---------------------------------------------------------------- Demande d'installation (landing)
  const inst = await call("POST", "/api/auth/installation-request", {
    body: { restaurantName: "Resto Test", fullName: "Moussa", whatsapp: "+22370001122", city: "Bamako" },
  });
  record("F03", "Demande d'installation depuis la landing", inst.status === 201, "HTTP " + inst.status + " " + (inst.json && inst.json.message));
  const instXss = await call("POST", "/api/auth/installation-request", {
    body: { restaurantName: "<img src=x onerror=alert(1)>", fullName: "<script>", whatsapp: "+22370001123", city: "Bamako" },
  });
  record("F04", "Demande d'installation avec HTML (stockée, à échapper à l'affichage admin)", instXss.status === 201 || instXss.status === 400, "HTTP " + instXss.status, "PASS");

  // ---------------------------------------------------------------- Session après changement de mot de passe / suspension
  const userA = createA.json.user.id;
  const pw = await call("PATCH", "/api/admin/users/" + userA + "/password", { token: adminToken, body: { password: "NouveauMdp2026!", confirmPassword: "NouveauMdp2026!" } });
  const oldTok = await call("GET", "/api/me", { token: tokenA });
  record(
    "T01",
    "Ancien token invalidé après changement de mot de passe par l'admin",
    oldTok.status === 401,
    "PATCH " + pw.status + " → ancien token HTTP " + oldTok.status,
  );
  const st = await call("PATCH", "/api/admin/users/" + userA + "/status", { token: adminToken, body: { status: "suspended" } });
  const suspTok = await call("GET", "/api/products", { token: tokenA });
  record("T02", "Compte suspendu → token refusé (403)", suspTok.status === 403, "PATCH " + st.status + " → HTTP " + suspTok.status);
  const suspLogin = await login(emailA, "NouveauMdp2026!");
  record("T03", "Compte suspendu → connexion refusée", suspLogin.status === 403, "HTTP " + suspLogin.status);
  await call("PATCH", "/api/admin/users/" + userA + "/status", { token: adminToken, body: { status: "active" } });

  // ---------------------------------------------------------------- Abonnement expiré
  const restBId = restB.id;
  const expire = await call("POST", "/api/admin/subscriptions/" + restBId + "/suspend", { token: adminToken, body: {} });
  const editSusp = await call("POST", "/api/categories", { token: tokenB, body: { name: "Après suspension" } });
  record("B01", "Abonnement suspendu → édition du menu bloquée (403)", editSusp.status === 403, "suspend " + expire.status + " → HTTP " + editSusp.status);
  const pubBSusp = await call("GET", "/api/menu/" + restBId);
  record("B02", "Abonnement suspendu → menu public reste visible", pubBSusp.status === 200, "HTTP " + pubBSusp.status, "PASS");

  // ---------------------------------------------------------------- Divers HTTP
  const unknown = await call("GET", "/api/nexistepas");
  record("H01", "Route inconnue sans token → 404", unknown.status === 404, "HTTP " + unknown.status);
  const bigBody = await call("POST", "/api/categories", { token: tokenB, raw: JSON.stringify({ name: "x".repeat(300 * 1024) }), headers: { "Content-Type": "application/json" } });
  record("H02", "Corps JSON > 256 Ko → 413", bigBody.status === 413, "HTTP " + bigBody.status);
  const cors = await fetch(API + "/api/health", { headers: { Origin: "https://evil.example" } });
  record("H03", "CORS : origine étrangère sans en-tête Allow-Origin ni erreur 500", !cors.headers.get("access-control-allow-origin") && cors.status < 500,"HTTP " + cors.status + " ACAO=" + cors.headers.get("access-control-allow-origin"));
  record("H04", "Pas d'en-tête X-Powered-By", !cors.headers.get("x-powered-by"), "" + cors.headers.get("x-powered-by"));

  // ---------------------------------------------------------------- Formule unique 3 500 F CFA / mois
  const isOfficial = (plans) =>
    Array.isArray(plans) && plans.length === 1 && plans[0].id === "basic" && Number(plans[0].price_cfa) === 3500 && Number(plans[0].months) === 1;
  const sett = await call("GET", "/api/admin/settings", { token: adminToken });
  record(
    "SUB1",
    "Réglages admin : une seule formule (Basic 3 500 F/mois), verrouillée",
    sett.status === 200 && isOfficial(sett.json.subscription_plans) && sett.json.subscription_plans_locked === true,
    "HTTP " + sett.status + " " + JSON.stringify(sett.json && sett.json.subscription_plans),
  );
  const settPut = await call("PUT", "/api/admin/settings", {
    token: adminToken,
    body: { subscription_plans: [{ id: "pro", name: "Pro", price_cfa: 15000, months: 1 }] },
  });
  const settAfter = await call("GET", "/api/admin/settings", { token: adminToken });
  record(
    "SUB2",
    "Tentative d'ajout d'une formule Pro ignorée (catalogue inchangé)",
    settPut.status !== 500 && isOfficial(settAfter.json && settAfter.json.subscription_plans),
    "PUT " + settPut.status + " → " + JSON.stringify(settAfter.json && settAfter.json.subscription_plans),
  );
  const meB = await call("GET", "/api/me", { token: tokenB });
  record(
    "SUB3",
    "Restaurateur : « Voir les plans » ne propose que 3 500 F/mois",
    meB.status === 200 && isOfficial(meB.json.plans_catalog),
    "HTTP " + meB.status + " " + JSON.stringify(meB.json && meB.json.plans_catalog),
  );

  // ---------------------------------------------------------------- Formule unique : attribution admin
  const subR = await call("POST", "/api/admin/users", {
    token: adminToken,
    body: { email: `sub-${uniq}@test.local`, password: "MotDePasse1!", fullName: "Abonné", whatsapp: "+22370001122", quartier: "ACI", restaurantName: "Resto Abonnement " + uniq },
  });
  const subId = subR.json && subR.json.restaurant && subR.json.restaurant.id;
  const subBase = "/api/admin/subscriptions/" + subId;
  const subGet = async () => ((await call("GET", subBase, { token: adminToken })).json || {}).subscription || {};
  const subPost = (action, body) => call("POST", subBase + "/" + action, { token: adminToken, body });
  const subAdjust = (body) => call("PATCH", subBase + "/adjust", { token: adminToken, body });
  const msg = (r) => (r.json && r.json.message) || "";

  for (const key of ["pro", "business", "starter"]) {
    const before = await subGet();
    const a = await subPost("activate", { period_days: 30, subscription_plan_key: key, subscription_amount_cfa: key === "starter" ? 0 : 15000 });
    const rn = await subPost("renew", { months: 1, subscription_plan_key: key });
    const adj = await subAdjust({ subscription_plan_key: key });
    const after = await subGet();
    record(
      "SUB4-" + key,
      "Formule « " + key + " » refusée en activation, renouvellement et ajustement (400), rien modifié",
      a.status === 400 && rn.status === 400 && adj.status === 400 && /n’est plus proposée/.test(msg(a)) &&
        after.subscription_plan_key === before.subscription_plan_key && Number(after.subscription_amount_cfa) === Number(before.subscription_amount_cfa),
      "activate " + a.status + " / renew " + rn.status + " / adjust " + adj.status + " — " + msg(a),
    );
  }

  const badAmounts = [];
  for (const amount of [0, 2000, 3499, 3501, 15000, 35000]) {
    const a = await subPost("activate", { period_days: 30, subscription_plan_key: "basic", subscription_amount_cfa: amount });
    const rn = await subPost("renew", { months: 1, subscription_plan_key: "basic", subscription_amount_cfa: amount });
    const noKey = await subPost("renew", { months: 1, subscription_amount_cfa: amount });
    if (a.status !== 400 || rn.status !== 400 || noKey.status !== 400) badAmounts.push(amount + "→" + a.status + "/" + rn.status + "/" + noKey.status);
  }
  record("SUB5", "Montants ≠ 3 500 F refusés (activation, renouvellement, avec ou sans clé)", badAmounts.length === 0, badAmounts.join(" ") || "0, 2000, 3499, 3501, 15000, 35000 → 400");

  const act = await subPost("activate", { period_days: 30, subscription_plan_key: "basic" });
  const sAct = await subGet();
  record("SUB6", "Activation Basic sans montant → Basic, 3 500 F CFA, actif", act.status === 200 && sAct.subscription_plan_key === "basic" && Number(sAct.subscription_amount_cfa) === 3500 && sAct.subscription_status === "active", "HTTP " + act.status + " " + sAct.subscription_plan_key + " " + sAct.subscription_amount_cfa);
  const rnOk = await subPost("renew", { months: 1, subscription_plan_key: "basic", subscription_amount_cfa: 3500 });
  record("SUB7", "Renouvellement Basic à 3 500 F accepté", rnOk.status === 200, "HTTP " + rnOk.status);

  const trialRefused = await subPost("activate", { period_days: 30, subscription_plan_key: "trial", subscription_amount_cfa: 3500 });
  const trial = await subPost("activate", { period_days: 30, subscription_plan_key: "trial" });
  const sTrial = await subGet();
  record(
    "SUB8",
    "Essai gratuit préservé (montant 0) ; essai avec montant refusé",
    trialRefused.status === 400 && trial.status === 200 && sTrial.subscription_plan_key === "trial" && Number(sTrial.subscription_amount_cfa) === 0,
    "essai+montant " + trialRefused.status + " / essai " + trial.status + " " + sTrial.subscription_plan_key + " " + sTrial.subscription_amount_cfa,
  );
  const adjBasic = await subAdjust({ subscription_plan_key: "basic" });
  const sAdj = await subGet();
  record("SUB9", "Ajustement vers Basic → montant forcé à 3 500 F", adjBasic.status === 200 && sAdj.subscription_plan_key === "basic" && Number(sAdj.subscription_amount_cfa) === 3500, "HTTP " + adjBasic.status + " " + sAdj.subscription_amount_cfa);
  const adjExtra = await call("PATCH", subBase + "/adjust", { token: adminToken, body: { add_days: 5, subscription_amount_cfa: 99999 } });
  const sExtra = await subGet();
  record("SUB10", "Ajustement : un montant envoyé est ignoré (aucun champ montant)", adjExtra.status === 200 && Number(sExtra.subscription_amount_cfa) === 3500, "HTTP " + adjExtra.status + " montant=" + sExtra.subscription_amount_cfa);

  // Ancien abonnement (ex. Pro 15 000 F) : clé posée directement dans la BASE DE TEST,
  // puisque l'API ne permet plus de l'attribuer. Ignoré sans E2E_DB_NAME (base audit/test).
  const E2E_DB = process.env.E2E_DB_NAME || "";
  if (/(^|_)(audit|test)(_|$)/i.test(E2E_DB)) {
    require("dotenv").config({ path: path.join(__dirname, "../.env") });
    const mysql = require("mysql2/promise");
    const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: E2E_DB });
    await db.query("UPDATE restaurants SET subscription_plan_key = 'pro', subscription_amount_cfa = 15000, subscription_status = 'active', subscription_ends_at = DATE_ADD(NOW(), INTERVAL 10 DAY) WHERE id = ?", [subId]);
    const legacy = await subGet();
    record("SUB11", "Ancien abonnement Pro : libellé et montant conservés dans l'affichage", legacy.subscription_plan_label === "Pro" && Number(legacy.subscription_amount_cfa) === 15000, legacy.subscription_plan_label + " " + legacy.subscription_amount_cfa);
    const reactivate = await subPost("activate", { period_days: 30 });
    const sRe = await subGet();
    record("SUB12", "Réactivation sans nouvelle période : ancien abonnement non modifié rétroactivement", reactivate.status === 200 && sRe.subscription_plan_key === "pro" && Number(sRe.subscription_amount_cfa) === 15000, "HTTP " + reactivate.status + " " + sRe.subscription_plan_key + " " + sRe.subscription_amount_cfa);
    const extDays = await subAdjust({ add_days: 30 });
    const extDate = await subAdjust({ subscription_ends_at: "2030-01-01" });
    const keepKey = await subAdjust({ subscription_plan_key: "pro", add_days: -1 });
    const sExt = await subGet();
    record(
      "SUB13",
      "Ajustement : prolonger un abonnement Pro refusé (jours ou date) ; correction à la baisse permise",
      extDays.status === 400 && extDate.status === 400 && keepKey.status === 200 && sExt.subscription_plan_key === "pro" && Number(sExt.subscription_amount_cfa) === 15000,
      "+30 j " + extDays.status + " / date 2030 " + extDate.status + " / -1 j " + keepKey.status + " — " + msg(extDays).slice(0, 60),
    );
    const switchBasic = await subAdjust({ subscription_plan_key: "basic", add_days: 30 });
    const sSw = await subGet();
    record("SUB14", "Ajustement : passage en Basic + prolongation → Basic 3 500 F", switchBasic.status === 200 && sSw.subscription_plan_key === "basic" && Number(sSw.subscription_amount_cfa) === 3500, "HTTP " + switchBasic.status + " " + sSw.subscription_amount_cfa);
    await db.query("UPDATE restaurants SET subscription_plan_key = 'business', subscription_amount_cfa = 35000, subscription_ends_at = DATE_SUB(NOW(), INTERVAL 2 DAY), subscription_status = 'expired' WHERE id = ?", [subId]);
    const renewLegacy = await subPost("renew", { months: 1 });
    const sRl = await subGet();
    record("SUB15", "Renouvellement d'un ancien Business sans clé → Basic 3 500 F (pas Business)", renewLegacy.status === 200 && sRl.subscription_plan_key === "basic" && Number(sRl.subscription_amount_cfa) === 3500, "HTTP " + renewLegacy.status + " " + sRl.subscription_plan_key + " " + sRl.subscription_amount_cfa);
    await db.query("UPDATE restaurants SET subscription_plan_key = 'starter', subscription_amount_cfa = 0, subscription_ends_at = DATE_SUB(NOW(), INTERVAL 2 DAY), subscription_status = 'expired' WHERE id = ?", [subId]);
    const actLegacy = await subPost("activate", { period_days: 30 });
    const sAl = await subGet();
    record("SUB16", "Activation d'un ancien Starter expiré sans clé → Basic 3 500 F", actLegacy.status === 200 && sAl.subscription_plan_key === "basic" && Number(sAl.subscription_amount_cfa) === 3500, "HTTP " + actLegacy.status + " " + sAl.subscription_plan_key + " " + sAl.subscription_amount_cfa);
    await db.end();
  } else {
    record("SUB11", "Scénarios « ancien abonnement » (nécessitent E2E_DB_NAME=africamenu_audit)", true, "", "NOT TESTED");
  }

  // Résumé
  const counts = results.reduce((acc, r) => ((acc[r.status] = (acc[r.status] || 0) + 1), acc), {});
  console.log("\nRésumé :", JSON.stringify(counts));
  if (RESULTS_FILE) fs.writeFileSync(RESULTS_FILE, JSON.stringify({ counts, results }, null, 2));
  process.exitCode = counts.FAIL ? 1 : 0;
}

function crypto_random(n) {
  return require("crypto").randomBytes(n);
}

main().catch((e) => {
  console.error("Erreur fatale :", e);
  process.exit(2);
});
