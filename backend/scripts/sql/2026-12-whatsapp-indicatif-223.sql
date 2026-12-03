-- =============================================================================
-- AfricaMenu — ajout de l'indicatif +223 aux numéros WhatsApp enregistrés
-- sans indicatif (8 chiffres). Préparé le 2026-12-03. NE PAS EXÉCUTER sans
-- l'accord du fondateur.
--
-- Contexte : 3 menus en production (le-souk, le-king, africamenu) ont un numéro
-- à 8 chiffres. Depuis la correction du code, les liens WhatsApp de ces menus
-- fonctionnent déjà (le +223 est ajouté à l'affichage). Ce script ne fait donc
-- qu'harmoniser les données : il est recommandé mais pas indispensable.
--
-- Garanties :
--  - seules les valeurs composées EXACTEMENT de 8 chiffres sont modifiées ;
--  - le numéro lui-même ne change pas : « 76112233 » devient « +22376112233 » ;
--  - tout numéro déjà au format international est ignoré ;
--  - tout se fait dans une transaction : vérifier l'étape 3 avant le COMMIT.
--
-- Avant tout : sauvegarde de la base (mysqldump) et sélection de la bonne base.
-- =============================================================================

-- 1) APERÇU — lecture seule. Attendu : 3 lignes (le-souk, le-king, africamenu).
SELECT id, slug, whatsapp, CONCAT('+223', whatsapp) AS whatsapp_apres
FROM restaurants
WHERE whatsapp REGEXP '^[0-9]{8}$';

SELECT u.id, r.slug, u.phone, CONCAT('+223', u.phone) AS phone_apres
FROM users u
JOIN restaurants r ON r.user_id = u.id
WHERE u.phone REGEXP '^[0-9]{8}$';

-- 2) CORRECTION — dans une transaction.
START TRANSACTION;

UPDATE restaurants
SET whatsapp = CONCAT('+223', whatsapp)
WHERE whatsapp REGEXP '^[0-9]{8}$';
-- Attendu : « 3 rows affected ». Sinon : ROLLBACK; et ne pas continuer.

-- Numéro de contact du compte restaurateur (copie du WhatsApp, mise à jour
-- par l'application à chaque enregistrement des paramètres). Limité aux
-- comptes liés à un restaurant.
UPDATE users u
JOIN restaurants r ON r.user_id = u.id
SET u.phone = CONCAT('+223', u.phone)
WHERE u.phone REGEXP '^[0-9]{8}$';

-- 3) VÉRIFICATION — doit renvoyer 0 ligne pour chacune des deux requêtes.
SELECT id, slug, whatsapp FROM restaurants WHERE whatsapp REGEXP '^[0-9]{8}$';
SELECT u.id, u.phone FROM users u JOIN restaurants r ON r.user_id = u.id WHERE u.phone REGEXP '^[0-9]{8}$';

-- 4) Si tout est conforme :
COMMIT;
-- Sinon :
-- ROLLBACK;
