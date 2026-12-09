# Planning Événements — pointeuse mobile

Pointage, signature, totaux et export Excel pour **plusieurs événements en parallèle** (marché de Noël, salons…), chacun avec ses dates et **son équipe**.

Hébergement : GitHub Pages. Base de données : Supabase (PostgreSQL).

## Fichiers
| Fichier | Rôle |
|---|---|
| `index.html` | la page |
| `xlsx.js` | génération du fichier Excel (planning complet d'un événement ou détail d'une personne) |
| `config.js` | adresse et clé **Publishable** Supabase ; mentions RGPD de l'entreprise (bloc `rgpd`) |
| `caisse.js` | onglet Caisse (compteur de ventes, comptage, stock, journal Excel, mode hors ligne) |
| `sw.js` | fonctionnement sans réseau (copie des fichiers de l'appli) |
| `aide.js` | aide intégrée (menu ☰) : notice selon le profil + information RGPD |
| `supabase/schema.sql` | installation neuve (tables + fonctions + premiers comptes + premier événement) |
| `supabase/migration-v3.sql` | passage depuis la version « colonnes B/F/J » — **une seule fois** |
| `supabase/fonctions.sql` | fonctions seules (à relancer après une mise à jour des fonctions) |

## Installation neuve
1. Supabase > SQL Editor : coller `supabase/schema.sql`, remplacer les 4 codes `CODE-…-A-CHANGER`, puis **Run**.
2. Renseigner `config.js` : Project URL (`https://xxxx.supabase.co`) et clé **Publishable** (`sb_publishable_…`).
3. Envoyer le dossier sur GitHub, puis Settings > Pages > branche `main`, dossier `/ (root)`.

## Mise à jour depuis la version « colonnes B/F/J »
Supabase > SQL Editor : coller `supabase/migration-v3.sql` > **Run** (une seule fois). Comptes, codes et pointages sont conservés ; l'événement « Marché de Noël de Béthune 2026 » est créé avec l'équipe actuelle. Remplacer ensuite `index.html` et `xlsx.js` sur GitHub et supprimer `planning.js`.

## Droits (rôle global, valable pour tous les événements)
| Rôle | Événements | Voit | Pointe / signe | Corrige les heures | Administration |
|---|---|---|---|---|---|
| admin | tous | tout le monde | tout le monde | tout le monde | comptes, événements, équipes, Excel complet |
| responsable | ceux de ses équipes | lui + les salariés | lui + les salariés | lui + les salariés | non |
| salarié | ceux de ses équipes | lui seul | lui seul, **heure du serveur** | non | non |

Chacun peut exporter **son détail** (ou celui d'une personne qu'il voit) en .xlsx.

## Administration (onglet Totaux, administrateur)
- **Événements** : nom, date de début, date de fin (400 jours max.), équipe (cases à cocher) et **place** de chacun (ordre des colonnes dans l'Excel), archivé.
- **Comptes** : prénom, code (8 caractères min.), rôle, actif.
- Les heures sont rattachées à la personne **et** à l'événement : une même personne peut travailler sur deux événements, ses heures sont séparées.
- Si plusieurs événements sont visibles, un menu en haut de la page permet de choisir l'événement.

## Onglets
| Onglet | Qui | Rôle |
|---|---|---|
| Pointer | tous | pointage personnel (l'admin peut pointer pour n'importe qui) ; affiche l'horaire prévu |
| Planning | tous | horaires prévus de la semaine, jour par jour (salarié : lui ; responsable : lui + salariés ; admin : tous) |
| Pointages | responsables, admin | corriger les heures réellement pointées |
| Horaires | admin | saisir les horaires **prévus** (créneau unique ou fractionné) et copier une semaine |
| Caisse | responsables, admin | **Espèces** : fond du matin validé (pièces + rouleaux repris de la veille), notes de frais, remise du soir, suivi. **Compteur** : ventes coupe / bouteille, bar / à emporter, quantité au pavé numérique, prix par événement, caution des verres prise / rendue en espèces ou CB (sans encaissement). **Comptage du soir** : fond, billets, pièces, CB, chèques, stock par cuvée, écart caisse − compteur, stock déduit en temps réel (7 coupes = 1 bouteille), corrigé par le comptage du soir ou du matin, validation, journal Excel |
| Totaux | tous | totaux, détail dépliant, exports Excel |
| Admin | admin | événements, équipes, comptes, produits (cuvées et prix) |

## Excel
Généré par l'appli : une ligne par jour, un bloc Début / Fin / Durée / Signature par personne, totaux par semaine, par mois et général (formules Excel), en-têtes figés, impression A4 paysage sur la largeur d'une page.

## RGPD
Menu ☰ (en haut à droite) : Notice et Données personnelles — information des utilisateurs (finalités, base légale, données, destinataires, hébergement, conservation, droits) et, pour l'administrateur, la liste des obligations de l'employeur. Une information courte s'affiche à la première connexion de chaque compte. Compléter le bloc `rgpd` de `config.js` (responsable, contact, hébergement, durée de conservation).

## Sécurité
Tables fermées (RLS sans politique) ; la clé publique ne donne accès qu'aux fonctions `ptg_*`, qui vérifient le code, l'événement et les droits. Toute modification est tracée avec son auteur dans `pointages_log`.

## Maintien en éveil de Supabase (plan gratuit)
Supabase met en pause un projet gratuit sans activité en base pendant environ 7 jours. Le fichier `.github/workflows/maintien-supabase.yml` appelle tous les 3 jours la fonction `ptg_ping` (simple lecture).
1. Relancer `supabase/fonctions.sql` (crée `ptg_ping`).
2. GitHub → Settings → Secrets and variables → Actions → New repository secret : `SUPABASE_URL` et `SUPABASE_KEY` (clé Publishable, jamais la clé secrète).
3. Onglet Actions → « Maintien Supabase » → Run workflow pour tester (coche verte attendue).
Sur un dépôt public, GitHub désactive les tâches planifiées après 60 jours sans activité sur le dépôt : réactiver depuis l'onglet Actions si un e-mail le signale.

## Hors ligne
La caisse enregistre chaque saisie sur l'appareil (localStorage + copie IndexedDB) puis l'envoie à la base (file d'attente, identifiant unique par saisie : pas de doublon). Sauvegarde / restauration par fichier JSON dans Caisse → Synchronisation. `sw.js` garde une copie des fichiers de l'appli pour l'ouvrir sans réseau (après une première ouverture en ligne).

## Planning partagé
Un responsable voit dans l'onglet Planning les horaires prévus des autres responsables de l'événement (lecture seule). Il ne voit ni ne corrige leurs heures.
