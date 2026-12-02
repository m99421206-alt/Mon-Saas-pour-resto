# AfricaMenu — Guide de préparation et déploiement

Ce document décrit comment installer AfricaMenu en local (mode « prod-like »), initialiser la base de données, sécuriser l’API et valider le projet **avant** une mise en ligne.

Le déploiement réel (serveur, domaine, HTTPS, DNS) est une étape séparée — voir [Décisions reportées](#décisions-reportées-au-jour-j).

---

## Prérequis

- **Node.js** 18 ou plus (`backend/package.json`)
- **MySQL** 8+ (InnoDB, utf8mb4)
- Un éditeur / serveur statique pour le frontend (Live Server, nginx, Netlify, etc.)
- En production future : nom de domaine + certificat HTTPS (Let’s Encrypt)

---

## Structure du projet

| Composant | Emplacement                     | Rôle                                                            |
| --------- | ------------------------------- | --------------------------------------------------------------- |
| Frontend  | Racine + `frontend/`, `assets/` | Pages HTML/CSS/JS statiques                                     |
| API       | `backend/src/server.js`         | Express, port 4000 par défaut                                   |
| Base      | MySQL                           | Données restaurants, plats, abonnements                         |
| Uploads   | `backend/uploads/`              | Images logo, bannière, plats (**doit être persistant** en prod) |

```text
Navigateur → Frontend statique → API (JSON) → MySQL
                              → /uploads/ (images)
```

### Page d’accueil (`index.html`)

| Fichier | Rôle |
| ------- | ---- |
| [`assets/js/main.js`](assets/js/main.js) | Scroll-reveal, menu mobile, modal installation (scripts chargés au clic), liens WhatsApp, Google Analytics différé |
| [`assets/css/styles.css`](assets/css/styles.css) | Styles landing + états `[data-reveal]` / `prefers-reduced-motion` |
| [`assets/js/landing-install-request.js`](assets/js/landing-install-request.js) | Formulaire « demande d’installation » (API setup assistance) |

**Animations :** sans JavaScript, pas de classe `js-landing` → contenu visible (CSS). Avec JS, si l’`IntersectionObserver` ne déclenche pas, `scheduleLandingFallback` (~2,6 s après le boot) force `.is-visible` sur tous les blocs ; contrôle viewport à 800 ms en complément. En **réduction des animations**, tout est affiché tout de suite (CSS + JS).

**Connexion restaurateur :** lien direct vers [`frontend/pages/login.html`](frontend/pages/login.html) (header / footer). Pas d’ancre `#connexion` sur la landing.

**Contact :** section `#contact` (cartes WhatsApp / téléphone / e-mail) — le formulaire « Envoyez-nous un message » a été retiré ; pas de backend contact dédié.

---

## Installation locale (prod-like)

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Après une mise à jour des dépendances (`git pull`), réinstallez et redémarrez l’API :

```bash
cd backend
npm install
npm audit --omit=dev   # attendu : 0 vulnérabilité
pm2 restart all        # ou votre commande de redémarrage
```

Éditez `backend/.env` : au minimum `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`, `ADMIN_EMAILS`, `CORS_ORIGIN`.

### 2. Base MySQL

Créez la base (une seule fois) :

```sql
CREATE DATABASE AfricaMenu CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Puis, depuis `backend/` :

```bash
npm run db:schema
```

### 3. Migrations base de données

#### Installation neuve (base vide)

```bash
cd backend
npm run db:schema
```

Le fichier [`backend/sql/schema.sql`](backend/sql/schema.sql) crée **toutes** les tables et colonnes de la version actuelle. Aucune migration incrémentielle n’est requise ensuite.

Pour générer les slugs manquants sur d’éventuels restaurants de test importés à la main :

```bash
npm run db:restaurant-slugs
```

#### Mise à jour d’une base existante (local ou VPS)

Après `git pull`, relancez **toutes** les migrations incrémentielles (idempotentes — safe à répéter) :

```bash
cd backend
npm run db:migrate-all
```

Équivalent manuel (même ordre) :

| Ordre | Commande | Rôle |
| ----- | -------- | ---- |
| 1 | `npm run db:settings` | Logo, bannière, thème, variantes produits |
| 2 | `npm run db:admin-timestamps` | `created_at` sur users / products |
| 3 | `npm run db:audit-log` | Table `audit_logs` |
| 4 | `npm run db:audit-impersonation` | Colonnes impersonation admin dans `audit_logs` |
| 5 | `npm run db:user-status` | `users.account_status` |
| 6 | `npm run db:admin-restaurants` | Ville, statut abo, menu suspendu, `created_at` restaurant |
| 7 | `npm run db:restaurant-slugs` | Colonne + index `slug`, génération pour lignes sans slug |
| 8 | `npm run db:admin-subscriptions` | Dates et montant abonnement |
| 9 | `npm run db:subscription-plan-key` | Clé de plan (`trial`, `monthly`, …) |
| 10 | `npm run db:admin-platform-settings` | Table `platform_settings` |
| 11 | `npm run db:onboarding` | Flags onboarding restaurant |
| 12 | `npm run db:registration-fields` | `full_name`, `phone`, `country` |
| 13 | `npm run db:product-is-visible` | `products.is_visible` (menu public) |
| 14 | `npm run db:admin-notifications` | Table `admin_notifications` |
| 15 | `npm run db:admin-notifications-group` | Regroupement / `updated_at` notifications |
| 16 | `npm run db:performance-indexes` | Index SQL performance |
| 17 | `npm run db:upload-registry` | Table `upload_files` (quota 100 images / restaurant) |

#### Déploiement VPS (checklist migrations)

```bash
cd /var/www/africamenu
git pull

cd backend
npm install
npm run db:migrate-all    # après chaque mise à jour backend
pm2 restart all
```

**Avant une migration risquée** (conversion WebP, grosse refonte) :

```bash
npm run backup
npm run db:migrate-all
# ou migration ciblée : npm run db:upload-registry
pm2 restart all
```

#### Migrations optionnelles (données / assets)

| Commande | Quand l’utiliser |
| -------- | ---------------- |
| `npm run db:uploads-webp` | Convertir d’anciens PNG/JPG déjà en base (dry-run puis `--apply`) |
| `npm run assets:webp` | Convertir images statiques marketing (`assets/`, `docs/`) |

> **Note :** `init-db.js` supprime automatiquement un BOM UTF-8 en tête de `schema.sql` (erreur MySQL fréquente sous Windows).

### 4. Démarrer l’API

```bash
npm start
# ou en dev : npm run dev
```

Vérification :

```bash
curl http://localhost:4000/health
# Attendu : {"ok":true,"service":"AfricaMenu-api","db":"up"}
```

### 5. Frontend

Servez la **racine du dépôt** (où se trouve `index.html`) avec un serveur HTTP statique.

Exemples :

- VS Code Live Server sur le dossier projet
- `npx serve .` à la racine

Ouvrez `index.html` ou `frontend/pages/login.html`.

**Configuration** : [`frontend/js/config.js`](frontend/js/config.js)

- `PUBLIC_SITE_ORIGIN` : laisser **vide** en prod (QR code = `window.location.origin`)
- `API_URL` : auto (`hostname:4000`) si API sur la même machine ; sinon URL API explicite
- `SUPPORT_WHATSAPP` : numéro support plateforme pour abonnements

---

## Checklist sécurité production

Avant toute mise en ligne, vérifiez dans `backend/.env` :

| Variable       | Exigence                                                    |
| -------------- | ----------------------------------------------------------- |
| `NODE_ENV`     | `production`                                                |
| `JWT_SECRET`   | Clé longue aléatoire (ex. `openssl rand -hex 32`)           |
| `ADMIN_EMAILS` | **Obligatoire** — emails admin séparés par des virgules     |
| `CORS_ORIGIN`  | URL exacte du frontend (ex. `https://app.votredomaine.com`) |
| `DB_*`         | Identifiants MySQL dédiés, mot de passe fort                |

Comportements activés en production :

- CORS LAN désactivé (seules les origines `CORS_ORIGIN` sont acceptées)
- Admin **bloqué** si `ADMIN_EMAILS` est vide
- Rate limit inscription (10 req/min/IP en prod)
- **Login : 5 échecs → blocage 15 min** (par email + IP, configurable via `LOGIN_MAX_ATTEMPTS` / `LOGIN_LOCKOUT_MINUTES`)
- **Isolation restaurant** : middleware `requireRestaurantOwner` sur `/api/products`, `/api/categories`, `/api/restaurant`, `/api/me`, `/upload` — refus **403** si `restaurant_id` étranger ou accès à un produit/catégorie d'un autre restaurant
- Headers sécurité (`helmet`)
- Erreurs 500 génériques (pas de stack trace exposée)

---

## Checklist tests manuels (local mode prod)

Simulez la production dans `backend/.env` :

```env
NODE_ENV=production
ADMIN_EMAILS=votre@email.com
CORS_ORIGIN=http://127.0.0.1:5500
JWT_SECRET=test_secret_local_assez_long_pour_jwt
```

Redémarrez l’API. Cochez chaque parcours :

| #   | Parcours       | Fichier / endpoint                                                   | OK  |
| --- | -------------- | -------------------------------------------------------------------- | --- |
| 1   | Landing        | `index.html`                                                         | ☐   |
| 2   | Inscription    | `frontend/pages/register.html` → POST `/register`                    | ☐   |
| 3   | Connexion      | `frontend/pages/login.html` → POST `/login`                          | ☐   |
| 4   | Onboarding     | `frontend/pages/onboarding.html`                                     | ☐   |
| 5   | Dashboard      | `frontend/pages/dashboard.html` — stats, lien menu, QR               | ☐   |
| 6   | Catégories     | `frontend/pages/categories.html` — CRUD                              | ☐   |
| 7   | Plats          | `frontend/pages/mes-plats.html` — CRUD + image                       | ☐   |
| 8   | Paramètres     | `frontend/pages/parametres.html` — logo, bannière, thème             | ☐   |
| 9   | Menu public    | `https://votredomaine/restaurant/<slug>` (ou `/menu/<id>` legacy)     | ☐   |
| 10  | QR code        | `frontend/pages/qr-code.html` — URL sans `PUBLIC_SITE_ORIGIN`        | ☐   |
| 11  | Abonnement     | `frontend/pages/mon-abonnement.html`                                 | ☐   |
| 12  | Admin autorisé | `frontend/pages/admin-dashboard.html` avec email dans `ADMIN_EMAILS` | ☐   |
| 13  | Admin refusé   | Même pages admin avec compte restaurant **non** listé → 403          | ☐   |
| 14  | Santé API      | `GET https://votredomaine/health` → JSON `"db":"up"`                 | ☐   |
| 15  | Sitemap SEO    | `GET https://votredomaine/sitemap.xml` → XML avec `/restaurant/`     | ☐   |
| 16  | HTTPS          | `http://` redirige vers `https://`                                   | ☐   |
| 17  | Upload         | Paramètres ou Mes plats — image JPG/PNG                              | ☐   |

---

## Sauvegardes automatiques (données clients)

Chaque restaurant AfricaMenu repose sur **deux éléments** à sauvegarder ensemble :

| Élément                | Contenu                                                               |
| ---------------------- | --------------------------------------------------------------------- |
| **Base MySQL**         | Comptes, restaurants, catégories, plats, abonnements, journal d’audit |
| **`backend/uploads/`** | Logos, bannières, photos des plats (URLs `/uploads/…` en base)        |

### Lancer une sauvegarde manuelle

Depuis `backend/` :

```bash
npm run backup
```

Résultat dans `backups/africamenu_YYYYMMDD_HHMMSS/` :

- `database.sql.gz` — export MySQL compressé
- `uploads.zip` (Windows) ou `uploads.tar.gz` (Linux/macOS)
- `manifest.json` — métadonnées

Variables optionnelles dans `.env` :

| Variable                | Défaut       | Rôle                                            |
| ----------------------- | ------------ | ----------------------------------------------- |
| `BACKUP_DIR`            | `../backups` | Dossier de sortie                               |
| `BACKUP_RETENTION_DAYS` | `14`         | Suppression auto des sauvegardes plus anciennes |
| `MYSQLDUMP_PATH`        | auto         | Chemin `mysqldump` si absent du PATH            |

### Planifier (automatique)

**Windows — Planificateur de tâches**

1. Créer une tâche quotidienne (ex. 02:00)
2. Action : `powershell.exe -ExecutionPolicy Bypass -File "C:\chemin\backend\scripts\backup.ps1"`
3. Stocker les sauvegardes hors du projet (ex. `D:\Backups\AfricaMenu`) via `BACKUP_DIR` dans `.env`

**Linux — cron**

```cron
0 2 * * * /chemin/vers/backend/scripts/backup.sh >> /var/log/africamenu-backup.log 2>&1
```

En production : copier les sauvegardes **hors site** (rsync, S3, snapshot disque).

### Restaurer une sauvegarde

```bash
# Linux / VPS — remplacer par le vrai dossier (ls ../backups/)
npm run backup:restore -- ../backups/africamenu_20260914_183836 --yes
```

Confirmer avec `oui` quand demandé, ou ajouter **`--yes`** pour éviter la question interactive.  
**Attention :** écrase la base courante et le dossier `uploads/`.

Vérification Linux après restore :

```bash
ls uploads | wc -l
du -sh uploads
pm2 restart all
```

Restauration manuelle SQL :

```bash
gunzip -c backup/database.sql.gz | mysql -u USER -p AfricaMenu
```

Fréquence recommandée en prod : **quotidienne** + avant chaque migration majeure.

---

## Fichiers à ne pas déployer

| Exclure                                 | Raison                                        |
| --------------------------------------- | --------------------------------------------- |
| `node_modules/`                         | Réinstaller avec `npm install` sur le serveur |
| `.env`                                  | Secrets                                       |
| `backend/uploads/` (vide au 1er deploy) | Créer le dossier avec droits d’écriture       |
| `dossier de resto/`                     | Images de démo locales                        |
| `.git/`                                 | Optionnel sur le serveur                      |

---

## Performance / cache navigateur

Optimisations déjà en place dans le code :

- **Images uploadées** : compressées et converties automatiquement en **WebP** à l’upload (`sharp`), redimensionnées à 1600px max. Cache long sans risque car chaque fichier a un nom unique (horodatage + aléatoire). En production, **nginx** sert `/uploads/` directement (`expires 30d` → `Cache-Control: max-age=2592000`, sans `immutable`) ; l’en-tête `Cache-Control: public, max-age=2592000, immutable` de l’API Express (`backend/src/server.js`) ne s’applique que lorsque l’API sert elle-même `/uploads` (sans nginx devant, ex. en développement).
- **Assets statiques** (`assets/images/`) : servis en **WebP** dans le HTML/CSS/JS. Les PNG/JPG d’origine restent sur disque en backup mais ne sont plus référencés. Le dossier `docs/img/` n’est **pas public** : nginx bloque `/docs/` (aucune page ne l’utilise).
- **Polices & Font Awesome** : chargées en **non bloquant** (`media="print" onload`) sur toutes les pages → meilleur FCP/LCP.
- **Scripts** : tous chargés avec `defer`.
- **Menu client** : un seul appel API (`/menu/:id`), images `loading="lazy"`, bannière `fetchpriority="high"`.

À configurer côté **nginx** (obligatoire en production) — voir [`nginx/africamenu.conf.example`](nginx/africamenu.conf.example) :

```nginx
# Pages HTML : jamais de cache long (connexion, admin, menu public)
location ~ ^/frontend/pages/[^/]+\.html$ {
  expires -1;            # => Cache-Control: no-cache
  try_files $uri =404;
}

# CSS/JS de l'app (chemins absolus /frontend/css/ et /frontend/js/ dans le HTML)
location /frontend/ {
  expires 30d;
  try_files $uri =404;
}

# Landing + images marketing
location /assets/ {
  expires 30d;
  try_files $uri =404;
}

# Raccourcis legacy (anciennes URLs /css/ et /js/) — optionnel
location /css/ { alias /var/www/africamenu/frontend/css/; expires 30d; }
location /js/  { alias /var/www/africamenu/frontend/js/;  expires 30d; }
```

> ⚠️ **Pas de `add_header` dans une `location`** : nginx supprime alors **tous** les en-têtes de sécurité du bloc `server` (HSTS, X-Frame-Options, nosniff…) pour cette location. Utiliser uniquement `expires`. **Pas de `^~`** sur `/frontend/`, `/assets/`, `/uploads/` : il désactive les règles de blocage (voir « Sécurité nginx » ci-dessous).

Sans `location /frontend/`, le menu public (`/menu/<slug>`) et la connexion renvoient **404** sur `config.js`, `menu-client.css`, etc.

**Uploads d’images** (POST `/api/upload`) — sans `client_max_body_size`, nginx coupe à **1 Mo** (erreur **413**) avant l’API :

```nginx
client_max_body_size 64M;

location ^~ /api/ {          # ^~ : l'API n'est pas évaluée par les regex de blocage
  client_max_body_size 64M;
  proxy_read_timeout 120s;
  proxy_send_timeout 120s;
  # … proxy_pass, headers …
}
```

La limite applicative (Multer) est configurable en admin (**1–64 Mo**, défaut **5 Mo**) ; nginx doit rester au moins égale à la valeur admin.

### Sécurité nginx — fichiers internes bloqués (obligatoire)

`root /var/www/africamenu` pointe sur **tout le dépôt** (`.git`, `backend/.env`, `backups/`, code source…). Les deux configurations du dépôt ([`nginx/africamenu.vps.conf`](nginx/africamenu.vps.conf) et [`nginx/africamenu.conf.example`](nginx/africamenu.conf.example)) contiennent un bloc « Blocage des fichiers internes » qui renvoie **404** pour :

- tout chemin contenant un fichier/dossier caché (`/.git/`, `/.env`, `/backend/.env.save`, `/.idea/`, `/.vscode/`…) — sauf `/.well-known/` (attention : un fichier `.txt` sous `/.well-known/`, ex. `security.txt`, reste bloqué par la règle des extensions ; lui créer une `location =` dédiée si nécessaire) ;
- `/backend/`, `/backups/`, `/node_modules/`, `/scripts/`, `/nginx/`, `/postman/`, `/docs/`, `/dossier de resto/` ;
- `/assets/images/design img/` (documents internes), `/ancien-dashboard.css`, `/fiveserver.config.js` ;
- les extensions de dumps, archives, configs, documents et sorties de process (`.sql`, `.gz`, `.zip`, `.bak`, `.md`, `.txt`, `.yml`, `.conf`, `.pem`, `.pptx`, `.out`, `.pid`…), `robots.txt` restant servi par sa `location =` ;
- les manifestes de dépendances et fichiers de build/process, à toute profondeur : `package.json`, `package-lock.json`, `npm-shrinkwrap.json`, `composer.json`, `Dockerfile`, `Makefile`, `Procfile`, `*.config.js` / `.cjs` / `.mjs` / `.ts` (ex. `ecosystem.config.js` de PM2) — `/frontend/js/config.js` reste public ;
- **à la racine, liste blanche** : seuls `index.html`, `robots.txt`, `favicon.ico`, `favicon-48x48.png`, `apple-touch-icon.png`, `android-chrome-192x192.png` (logo des données structurées de `index.html`), `site.webmanifest`, `mon-menu.html` (ancienne URL, aucun fichier à la racine) et un éventuel `google<hex>.html` (vérification Search Console) sont servis ; tout autre fichier racine renvoie 404 (dont `android-chrome-512x512.png`, référencé nulle part : les manifestes utilisent `/frontend/android-chrome-512x512.png`). Pour publier un nouveau fichier à la racine, l’ajouter à cette liste dans **les deux** fichiers nginx.

Règles à respecter en modifiant la config :

1. Ces `location ~` doivent rester **avant** toute autre `location` regex (la première regex qui correspond gagne).
2. Ne pas ajouter `^~` aux préfixes statiques (`/frontend/`, `/assets/`, `/uploads/`, `/css/`, `/js/`) : `^~` empêche l’évaluation des regex de blocage. Seuls `/api/` et `/upload` (proxy Express) l’utilisent.
3. Garder les deux fichiers nginx du dépôt **identiques** sur ce bloc, et reporter toute modification faite directement sur le VPS dans le dépôt.

Vérification après chaque rechargement de nginx (code HTTP uniquement : requêtes **HEAD** `-I`, le contenu des fichiers n’est jamais téléchargé) :

```bash
for p in /.git/config /backend/.env /backend/.env.save /backend/src/server.js /backups/ /DEPLOY.md /nginx/africamenu.vps.conf; do
  printf '%-28s ' "$p"; curl -s -I -o /dev/null -w '%{http_code}\n' "https://www.africamenu.com$p"; done
# attendu : 404 sur chaque ligne — tout autre code (200, 301, 403…) est un échec à corriger

curl -sI https://www.africamenu.com/frontend/pages/login.html | grep -iE 'x-frame|strict-transport|x-content-type|cache-control'
# attendu (4 lignes) : X-Frame-Options: SAMEORIGIN, Strict-Transport-Security: max-age=…,
#                      X-Content-Type-Options: nosniff, Cache-Control: no-cache
```

### Erreur 500 sur `/frontend/pages/*.html`

Symptôme : l’API répond (`/api/health` → 200) mais les pages statiques renvoient **500 nginx**.

1. Lire la cause exacte :
   ```bash
   sudo tail -30 /var/log/nginx/africamenu.error.log
   ```
2. Vérifier que les fichiers existent :
   ```bash
   ls -la /var/www/africamenu/frontend/pages/categories.html
   ls -la /var/www/africamenu/index.html
   ```
3. **Ne pas utiliser `alias` pour `/frontend/`** si `root` pointe déjà sur la racine du dépôt — les alias mal placés provoquent des 500. Dans les configurations du dépôt, seuls `/uploads/`, `/css/` et `/js/` utilisent `alias` (ainsi que `/assets/` dans [`nginx/africamenu.conf.example`](nginx/africamenu.conf.example) ; [`nginx/africamenu.vps.conf`](nginx/africamenu.vps.conf) sert `/assets/` via `root` + `try_files`). `/frontend/` passe toujours par `root` + `try_files`.
4. Si HTTPS (Certbot) : appliquez les mêmes `location` dans le bloc `listen 443 ssl`, pas seulement le port 80.
5. Recharger :
   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   curl -sI https://www.africamenu.com/frontend/pages/login.html | head -1
   ```
   Attendu : **`HTTP/2 200`** (pas 500). Utiliser `www.` : le domaine sans `www` répond volontairement `301` vers `https://www.africamenu.com`.

### Réécriture des URLs publiques propres

Format **canonique** : `/restaurant/<slug>`. Legacy : `/menu/<id>`.

```nginx
location /restaurant/ {
  try_files $uri $uri/ /frontend/pages/mon-menu.html;
}

location /menu/ {
  try_files $uri $uri/ /frontend/pages/mon-menu.html;
}

# Ancien format /<slug> → redirection canonique
location ~ ^/(?!api/|uploads/|css/|js/|frontend/|assets/|restaurant/|menu/|upload|favicon\.ico|robots\.txt|sitemap\.xml|health)([^/.]+)$ {
  return 301 /restaurant/$1;
}
```

Dans les configurations réelles, cette regex est placée **après** les regex de blocage des fichiers internes (voir « Sécurité nginx »).

Voir [`nginx/africamenu.conf.example`](nginx/africamenu.conf.example) pour la config complète (`/health`, `/sitemap.xml`, `client_max_body_size`, etc.).

> Note : si tu modifies un fichier CSS/JS, pense à versionner l’URL (`dashboard.css?v=2`) ou à vider le cache CDN, sinon les visiteurs garderont l’ancienne version en cache.

---

## Migration WebP (uploads existants + assets statiques)

**Avant toute migration** : sauvegarde obligatoire.

```bash
cd backend
npm run backup
```

### Uploads déjà en base (`backend/uploads/`)

Les **nouveaux** uploads sont déjà convertis à l’upload. Pour migrer les anciens PNG/JPG :

```bash
cd backend
npm run db:uploads-webp              # simulation (dry-run)
npm run db:uploads-webp -- --apply   # conversion + mise à jour MySQL
```

Met à jour : `restaurants.logo_url`, `restaurants.banner_url`, `products.image`, `product_variants.image`, et `upload_files` si présente. Les originaux PNG/JPG sont **conservés** sur disque.

### Assets statiques (`assets/images/`, `docs/img/`)

```bash
cd backend
npm run assets:webp                              # simulation
npm run assets:webp -- --apply --update-refs   # conversion + MAJ index.html / frontend / docs
```

Un rapport des fichiers code modifiés est écrit dans `backend/scripts/assets-webp-ref-report.json`.

> `docs/img/` est converti par ce script mais n’est **pas servi** en production (nginx bloque `/docs/`). Seuls `assets/images/` et `frontend/` sont publics.

---

## Stockage des uploads

Les images sont enregistrées dans `backend/uploads/`.

- **VPS** : dossier sur disque persistant, servi par l’API (`/uploads/…`) ou nginx
- **PaaS éphémère** (Railway, Render sans volume) : prévoir un volume attaché ou un stockage objet (S3, Cloudinary) — non implémenté dans cette version

---

## HTTPS, monitoring et SEO (production VPS)

Config nginx complète : [`nginx/africamenu.conf.example`](nginx/africamenu.conf.example)  
(inclut `/health`, `/api/health`, `/sitemap.xml`, redirection HTTP→HTTPS, menus `/restaurant/`).

### 1. DNS

Pointer `A` (et `AAAA` si IPv6) vers l’IP du VPS :

| Enregistrement | Valeur        |
| -------------- | ------------- |
| `africamenu.com` | IP du VPS   |
| `www.africamenu.com` | IP du VPS ou CNAME vers `@ |

### 2. Configuration nginx et certificat Let’s Encrypt (Certbot)

> ⚠️ **Ne jamais copier directement** un fichier du dépôt sur `/etc/nginx/sites-available/…` : la config active peut contenir des lignes ajoutées par Certbot (`# managed by Certbot`) et des règles ajoutées à la main, et un fichier invalide laissé en place casserait nginx au prochain redémarrage. Utiliser la procédure **A** (nouveau serveur) ou **B** (serveur déjà en production). Fichier de référence : [`nginx/africamenu.vps.conf`](nginx/africamenu.vps.conf) ([`nginx/africamenu.conf.example`](nginx/africamenu.conf.example) en est une variante commentée, avec le même bloc de sécurité).

#### A. Nouveau serveur (aucune configuration AfricaMenu existante)

**Pourquoi un bloc HTTP provisoire.** La vraie configuration (`africamenu.vps.conf`) référence des fichiers `/etc/letsencrypt/…` qui n’existent pas encore : l’installer en premier ferait échouer `nginx -t`. Il faut donc obtenir le certificat d’abord. Or `certbot certonly --nginx` valide le domaine par le défi HTTP‑01 : Let’s Encrypt appelle `http://<domaine>/.well-known/acme-challenge/<jeton>` et le plugin nginx de Certbot doit injecter temporairement ce chemin dans un bloc `server` qui répond pour ce domaine. **Sans bloc dont le `server_name` correspond, le résultat dépend de la version de Certbot et de la config par défaut du serveur** (bloc temporaire généré sur le port 80, ou échec « no matching server block ») : on ne s’y fie pas. La procédure installe donc un bloc **HTTP provisoire** avec exactement `server_name africamenu.com www.africamenu.com`, qui ne sert **aucun fichier** (404 partout), puis le remplace par la vraie configuration.

**Prérequis** (la procédure échoue sinon) :

- DNS : `africamenu.com` **et** `www.africamenu.com` pointent vers ce VPS (enregistrements `A`). S’il existe des enregistrements `AAAA`, ils doivent aussi pointer vers ce VPS : Let’s Encrypt les utilise en priorité.
- Ports **80** et **443** ouverts (UFW : `Nginx Full`, ou `80/tcp` et `443/tcp`), nginx installé et actif.
- Dépôt déjà présent dans `/var/www/africamenu` (avec `nginx/africamenu.vps.conf`).
- Paquets : `certbot` et `python3-certbot-nginx`.
- Quota Let’s Encrypt (5 certificats identiques par semaine) : toujours passer d’abord le test `--dry-run` (serveur de test, sans quota).

Exécuter les étapes **une par une, dans le même terminal**. Chaque étape vérifie la précédente et affiche `STOP` sans rien modifier en cas de problème.

```bash
# A.0) Paquets Certbot, puis contrôles préalables (lecture seule)
sudo apt update && sudo apt install -y certbot python3-certbot-nginx
dig +short A africamenu.com;    dig +short A www.africamenu.com      # = IPv4 de ce VPS
dig +short AAAA africamenu.com; dig +short AAAA www.africamenu.com   # vide, ou IPv6 de ce VPS
hostname -I                                                          # adresses de ce VPS, pour comparer
sudo ufw status | grep -E "Nginx Full|80/tcp|443/tcp"
systemctl is-active nginx
sudo test -f /var/www/africamenu/nginx/africamenu.vps.conf && echo "Dépôt OK"
```

```bash
# A.1) Bloc HTTP provisoire (aucun fichier servi), uniquement pour obtenir le certificat
CONF=/etc/nginx/sites-available/africamenu
LINK=/etc/nginx/sites-enabled/africamenu
NEW=/var/www/africamenu/nginx/africamenu.vps.conf
BOOT=/etc/nginx/sites-available/africamenu-bootstrap
BOOT_LINK=/etc/nginx/sites-enabled/africamenu-bootstrap
BOOT_OK=0; CERT_OK=0
if sudo test -e "$CONF" || sudo test -e "$LINK"; then
  echo "STOP : une configuration AfricaMenu existe déjà → utiliser la procédure B."
elif sudo test -e "$BOOT" || sudo test -e "$BOOT_LINK"; then
  echo "STOP : $BOOT existe déjà (procédure A déjà commencée ?) — vérifier son contenu avant de continuer."
else
  printf '%s\n' \
    '# PROVISOIRE — procédure A de DEPLOY.md (obtention du certificat). Désactivé à l’étape A.4.' \
    'server {' \
    '  listen 80;' \
    '  listen [::]:80;' \
    '  server_name africamenu.com www.africamenu.com;' \
    '  location / { return 404; }' \
    '}' | sudo tee "$BOOT" >/dev/null
  if sudo ln -s "$BOOT" "$BOOT_LINK" && sudo nginx -t && sudo systemctl reload nginx; then
    BOOT_OK=1; echo "Bloc provisoire actif."
  else
    sudo rm -f "$BOOT_LINK" "$BOOT"   # retire uniquement les 2 fichiers créés à l'instant
    echo "ÉCHEC : bloc provisoire retiré, configuration nginx inchangée."
  fi
fi
```

```bash
# A.2) Test à blanc (serveur de test Let's Encrypt), puis certificat réel
#   --deploy-hook : avec « certonly », Certbot n'installe pas le certificat et ne recharge pas
#   nginx après un renouvellement ; sans ce hook, nginx servirait l'ancien certificat jusqu'à
#   expiration. Le hook est enregistré dans /etc/letsencrypt/renewal/africamenu.com.conf.
if [ "$BOOT_OK" != 1 ]; then
  echo "STOP : bloc provisoire non actif (A.1)"
elif ! sudo certbot certonly --nginx --dry-run -d africamenu.com -d www.africamenu.com; then
  echo "STOP : test à blanc en échec (DNS, port 80, pare-feu ?) — ne pas demander le certificat réel."
elif sudo certbot certonly --nginx -d africamenu.com -d www.africamenu.com \
       --deploy-hook "systemctl reload nginx"; then
  echo "Certificat obtenu."
else
  echo "STOP : échec de l'obtention du certificat réel."
fi
```

```bash
# A.3) Vérifier les fichiers dont dépend nginx/africamenu.vps.conf
CERT_OK=1
for f in /etc/letsencrypt/live/africamenu.com/fullchain.pem \
         /etc/letsencrypt/live/africamenu.com/privkey.pem \
         /etc/letsencrypt/options-ssl-nginx.conf \
         /etc/letsencrypt/ssl-dhparams.pem; do
  if sudo test -s "$f"; then echo "OK        $f"; else echo "MANQUANT  $f"; CERT_OK=0; fi
done
# Si MANQUANT :
#  - live/africamenu.com/… : vérifier « sudo certbot certificates » (un ancien certificat peut avoir
#    créé live/africamenu.com-0001) — ne pas modifier la config pour s'y adapter sans comprendre pourquoi.
#  - ssl-dhparams.pem : sudo openssl dhparam -out /etc/letsencrypt/ssl-dhparams.pem 2048
#  - options-ssl-nginx.conf : normalement installé par le plugin nginx de Certbot ; s'il manque, STOP
#    (vérifier le paquet python3-certbot-nginx) — ne pas écrire ce fichier à la main.
# Après correction, relancer A.3 avant A.4.
```

```bash
# A.4) Remplacer le bloc provisoire par la configuration AfricaMenu
if [ "$CERT_OK" != 1 ]; then
  echo "STOP : fichiers TLS manquants (A.3)"
elif sudo test -e "$CONF" || sudo test -e "$LINK"; then
  echo "STOP : une configuration AfricaMenu existe déjà → utiliser la procédure B."
elif ! { sudo cp "$NEW" "$CONF" && sudo cmp -s "$NEW" "$CONF" && sudo ln -s "$CONF" "$LINK"; }; then
  sudo rm -f "$LINK" "$CONF"
  echo "ÉCHEC de la copie : rien n'est installé, bloc provisoire toujours actif."
else
  sudo rm -f "$BOOT_LINK"            # désactive le bloc provisoire (même server_name) ; $BOOT est conservé
  if sudo nginx -t && sudo systemctl reload nginx && sudo systemctl is-active --quiet nginx; then
    echo "Configuration AfricaMenu installée et rechargée."
  else
    sudo rm -f "$LINK" "$CONF"; sudo ln -s "$BOOT" "$BOOT_LINK"
    echo "ÉCHEC : configuration AfricaMenu retirée, bloc provisoire réactivé — nginx NON rechargé avec la nouvelle configuration."
    sudo nginx -t
    sudo systemctl is-active --quiet nginx || echo "ALERTE : nginx n'est pas actif — vérifier « sudo systemctl status nginx »."
  fi
fi
```

```bash
# A.5) Vérifications : boucle curl de la section « Sécurité nginx », puis renouvellement à blanc
#      (le plugin nginx utilisera cette fois le bloc port 80 de la vraie configuration)
sudo certbot renew --dry-run
```

Le fichier provisoire `/etc/nginx/sites-available/africamenu-bootstrap` reste sur le disque, **désactivé** ; il peut être supprimé à la main une fois l’installation validée.

#### B. VPS déjà en production (mise à jour de la configuration)

Exécuter les étapes **une par une, dans le même terminal** (les variables de l’étape 0 sont réutilisées). Chaque étape vérifie que la précédente a réussi (`READY`, `BACKUP_OK`, `CAND_OK`) : sinon elle affiche `STOP` **sans rien modifier**. L’étape 0 définit aussi la fonction `restore_backup`, utilisée par les étapes 4 et 6. Si une étape affiche `STOP` ou une erreur, **ne pas continuer**.

```bash
# 0) Variables, fonction de restauration et contrôles préalables
READY=0; BACKUP_OK=0; CAND_OK=0
NEW=/var/www/africamenu/nginx/africamenu.vps.conf      # version du dépôt (après git pull)
LINK=/etc/nginx/sites-enabled/africamenu
CONF=$(sudo readlink -f "$LINK")                       # fichier réellement actif
BACKUP_DIR=/root/nginx-backups                         # hors du dossier web
STAMP=$(date +%Y%m%d-%H%M%S)
BAK="$BACKUP_DIR/africamenu.$STAMP.conf"
CAND="$BACKUP_DIR/africamenu.$STAMP.candidate.conf"
restore_backup() {   # remet la sauvegarde en place ET vérifie le résultat octet par octet
  if sudo cp -p "$BAK" "$CONF" && sudo cmp -s "$BAK" "$CONF"; then
    echo "Configuration précédente restaurée dans $CONF."; return 0
  fi
  echo "ALERTE : restauration impossible — NE PAS redémarrer nginx ; restaurer à la main : sudo cp -p $BAK $CONF"; return 1
}
if [ -z "$CONF" ] || ! sudo test -f "$CONF"; then
  echo "STOP : fichier actif introuvable ($LINK)"
elif ! sudo test -f "$NEW"; then
  echo "STOP : $NEW introuvable (git pull effectué ?)"
elif sudo test -e "$BAK" || sudo test -e "$CAND"; then
  echo "STOP : une sauvegarde $STAMP existe déjà — relancer l'étape 0 (jamais d'écrasement de sauvegarde)"
elif ! sudo nginx -t; then
  echo "STOP : la configuration ACTUELLE est déjà invalide — la corriger avant toute mise à jour"
else
  READY=1; echo "Étape 0 OK — fichier actif : $CONF"
fi
```

```bash
# 1) Sauvegarde de la configuration active (fichier + vue complète chargée par nginx)
#    Dossier root:root 700 (chmod/chown appliqués même s'il existait déjà : mkdir -m ne les corrige pas).
if [ "$READY" = 1 ]; then
  sudo mkdir -p "$BACKUP_DIR" && sudo chown root:root "$BACKUP_DIR" && sudo chmod 700 "$BACKUP_DIR"
  sudo cp -p "$CONF" "$BAK"
  sudo nginx -T 2>/dev/null | sudo tee "$BACKUP_DIR/nginx-T.$STAMP.txt" >/dev/null
  if [ "$(sudo stat -c '%a %U' "$BACKUP_DIR")" = "700 root" ] && sudo cmp -s "$CONF" "$BAK"; then
    BACKUP_OK=1; echo "Sauvegarde OK : $BAK"
  else
    echo "STOP : sauvegarde invalide ou droits du dossier incorrects ($(sudo stat -c '%a %U' "$BACKUP_DIR"))"
  fi
else
  echo "STOP : étape 0 non validée"
fi
```

```bash
# 2) Comparaison OBLIGATOIRE entre la config active et la version du dépôt
#   lignes « - » : présentes UNIQUEMENT sur le VPS → lignes Certbot, règles ajoutées à la main… à conserver
#   lignes « + » : nouveautés du dépôt
if [ "$BACKUP_OK" = 1 ]; then
  sudo diff -u "$CONF" "$NEW" | less
  sudo grep -n "managed by Certbot" "$CONF"
else
  echo "STOP : sauvegarde (étape 1) non faite"
fi
```

```bash
# 3) Préparer une version candidate (jamais directement dans le fichier actif)
if [ "$BACKUP_OK" != 1 ]; then
  echo "STOP : sauvegarde (étape 1) non faite"
elif ! { sudo cp "$NEW" "$CAND" && sudo cmp -s "$NEW" "$CAND"; }; then
  echo "STOP : copie de la version candidate en échec"
else
  sudo nano "$CAND"                 # reporter les lignes Certbot et les règles manuelles à conserver
  sudo diff -u "$CONF" "$CAND"      # ne doit plus montrer QUE les changements voulus
  CAND_OK=1
fi
```

```bash
# 4) Installation. Ordre strict : copie vérifiée → nginx -t → rechargement → contrôle « actif ».
#    Le message de réussite n'est affiché QUE si les quatre réussissent ; sinon la sauvegarde est restaurée.
if [ "$BACKUP_OK" != 1 ] || [ "$CAND_OK" != 1 ] || ! sudo test -s "$CAND"; then
  echo "STOP : sauvegarde (étape 1) ou version candidate (étape 3) manquante — rien n'est installé"
elif ! { sudo cp "$CAND" "$CONF" && sudo cmp -s "$CAND" "$CONF"; }; then
  echo "ÉCHEC de la copie de la candidate vers $CONF."
  restore_backup
  echo "nginx NON rechargé (il continue avec la configuration en mémoire)."
elif ! sudo nginx -t; then
  echo "ÉCHEC nginx -t sur la nouvelle configuration."
  restore_backup && sudo nginx -t   # doit de nouveau afficher « syntax is ok »
  echo "nginx NON rechargé (il continue avec la configuration en mémoire)."
elif ! { sudo systemctl reload nginx && sudo systemctl is-active --quiet nginx; }; then
  echo "ÉCHEC du rechargement de nginx — retour à la configuration précédente."
  if restore_backup && sudo nginx -t && sudo systemctl reload nginx && sudo systemctl is-active --quiet nginx; then
    echo "Configuration précédente rechargée."
  else
    echo "ALERTE : vérifier immédiatement « sudo systemctl status nginx » et « sudo nginx -t »."
  fi
else
  echo "Nouvelle configuration active (copie vérifiée, nginx -t OK, rechargement OK, nginx actif)."
fi
```

5. Vérifier immédiatement : boucle `curl` de la section « Sécurité nginx », pages publiques, connexion, upload d’image, menu public, `/health`, `/sitemap.xml`, puis `sudo certbot renew --dry-run`.
6. Retour arrière si un problème apparaît **après** le rechargement :

```bash
if [ "$BACKUP_OK" != 1 ]; then
  echo "Variables perdues : utiliser la procédure manuelle ci-dessous"
elif restore_backup && sudo nginx -t && sudo systemctl reload nginx && sudo systemctl is-active --quiet nginx; then
  echo "Configuration précédente rétablie et rechargée."
else
  echo "ÉCHEC du retour arrière — ne pas redémarrer nginx ; vérifier « sudo nginx -t » et « sudo systemctl status nginx »."
fi
# Si le terminal a été fermé (variables perdues) — choisir la sauvegarde dans la liste :
#   sudo ls -lt /root/nginx-backups/
#   B=/root/nginx-backups/africamenu.<date>.conf; C=/etc/nginx/sites-available/africamenu
#   sudo cp -p "$B" "$C" && sudo cmp -s "$B" "$C" && sudo nginx -t && sudo systemctl reload nginx && echo "Rétabli"
```

**Sauvegardes** : `/root/nginx-backups/` (dossier `root:root`, droits `700`, hors du dossier web) contient pour chaque mise à jour la configuration d’origine (`africamenu.<date>.conf`, droits d’origine conservés par `cp -p` pour pouvoir la restaurer telle quelle), la version candidate et la sortie complète de `nginx -T`. Aucune étape ne les supprime ni ne les écrase (l’étape 0 s’arrête si le nom existe déjà). Les conserver au moins jusqu’à validation de la nouvelle configuration en production ; tout nettoyage ultérieur est manuel.

**Important :** les blocs `location` (`/api/`, `/health`, `/sitemap.xml`, `/restaurant/`, etc.) doivent exister dans le **`server { listen 443 ssl … }`**, pas seulement sur le port 80. Sinon le site HTTPS répond mais `/health` ou `/sitemap.xml` renvoient `index.html`.

### 3. Variables `.env` production

```env
NODE_ENV=production
CORS_ORIGIN=https://www.africamenu.com
SITE_ORIGIN=https://www.africamenu.com
```

`SITE_ORIGIN` force les URLs absolues du **sitemap** (`https://www.africamenu.com/restaurant/<slug>`). Le domaine apex `africamenu.com` est **normalisé en www** côté API. Nginx redirige HTTP/HTTPS apex → **www** (voir [`nginx/africamenu.vps.conf`](nginx/africamenu.vps.conf)).

### 4. Vérifications après déploiement

```bash
# Santé API (JSON, pas du HTML)
curl -sS https://www.africamenu.com/health
# Attendu : {"ok":true,"service":"AfricaMenu-api","db":"up"}

curl -sS https://www.africamenu.com/api/health

# Sitemap (XML, pas index.html) — URLs en https://www.africamenu.com/…
curl -sSI https://www.africamenu.com/sitemap.xml | head -5
curl -sS https://www.africamenu.com/sitemap.xml | head -20
cd backend && node scripts/verify-sitemap.js https://www.africamenu.com/sitemap.xml

# Robots
curl -sS https://www.africamenu.com/robots.txt

# Redirections canoniques
curl -sSI http://africamenu.com/ | head -5
# Attendu : 301 → https://www.africamenu.com/…
curl -sSI https://africamenu.com/ | head -5
# Attendu : 301 → https://www.africamenu.com/…

# En-têtes sécurité (bloc www HTTPS)
curl -sSI https://www.africamenu.com/ | grep -iE 'strict-transport|x-frame|x-content-type|referrer-policy'
# Attendu : HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy
```

| Test | OK | Problème probable |
| ---- | -- | ----------------- |
| `/health` → JSON `db:"up"` | ✅ | PM2 arrêté, MySQL down, ou nginx sert `index.html` |
| `/sitemap.xml` → XML `<urlset` | ✅ | Proxy nginx manquant sur le bloc HTTPS |
| `/sitemap.xml` contient `https://` | ✅ | `SITE_ORIGIN` ou `X-Forwarded-Proto` manquant |
| `robots.txt` → `Sitemap:` | ✅ | Fichier [`robots.txt`](robots.txt) absent à la racine web |

### 5. Monitoring uptime (optionnel)

Surveillez `GET https://africamenu.com/health` toutes les 5 min (UptimeRobot, Better Stack, cron + alerte). Alerte si status ≠ 200 ou `"db":"down"`.

---

## Décisions reportées au jour J

| Sujet               | Options                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| Hébergement         | VPS + nginx, PaaS (Railway/Render), frontend statique séparé (Netlify/Vercel) |
| Domaine             | ex. `africamenu.com`, sous-domaines `app.` / `api.`                           |
| Uploads             | Disque VPS vs cloud                                                           |
| Paiement abonnement | WhatsApp manuel (actuel) vs passerelle future                                 |
| Email               | Validation format (actuel) vs confirmation par lien                           |

---

## Version de préparation

Lorsque les phases de préparation sont terminées, le dépôt peut être tagué :

```bash
git tag -a v0.9.0-preprod -m "AfricaMenu prêt pour déploiement (pré-production)"
```

---

## Dépannage rapide

| Problème                     | Piste                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------- |
| CORS bloqué                  | Vérifier `CORS_ORIGIN` = URL exacte du frontend (protocole + port)            |
| `JWT_SECRET manquant`        | Renseigner dans `.env`                                                        |
| Admin 503                    | `ADMIN_EMAILS` vide en `NODE_ENV=production`                                  |
| QR ne s’ouvre pas sur mobile | En dev, renseigner `PUBLIC_SITE_ORIGIN` avec l’IP LAN ; en prod, laisser vide |
| CSS/JS 404 en prod | Vérifier `location /frontend/` (et `/assets/`) dans nginx ; recharger `sudo nginx -t && sudo systemctl reload nginx` |
| Menu public écran blanc | Onglet Réseau : `config.js` ou `mon-menu.js` en 404 → alias nginx manquant |
| Upload image **413** | Ajouter `client_max_body_size 64M;` dans le bloc `server` ou `location /api/` nginx, puis `sudo nginx -t && sudo systemctl reload nginx` |
| Upload refusé côté app | Limite admin (défaut **5 Mo**) dans Paramètres plateforme ; nginx doit être ≥ cette valeur |
| **500** sur pages HTML/CSS | Voir ci-dessous — souvent alias nginx cassé après édition manuelle |
| `/health` db down            | MySQL arrêté ou mauvais `DB_*`                                                |
| `/health` renvoie du HTML    | Proxy `/health` absent du bloc **HTTPS** nginx → ajouter `location = /health` |
| `/sitemap.xml` = page d’accueil | Idem — proxy manquant sur 443 ; voir [`nginx/africamenu.conf.example`](nginx/africamenu.conf.example) |
| Sitemap en `http://`         | Renseigner `SITE_ORIGIN=https://…` dans `.env` + `X-Forwarded-Proto` nginx    |
| Landing : blocs invisibles   | Erreur JS ou `main.js` absent ; filet ~2,6 s dans [`assets/js/main.js`](assets/js/main.js) doit tout révéler |
