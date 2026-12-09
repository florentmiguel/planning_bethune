// ===================== Aide : notice selon le profil + information RGPD =====================
// Les mentions propres à l'entreprise se règlent dans config.js (bloc « rgpd »).
function aideHTML(role) {
  const R = (window.POINTEUSE_CONFIG && window.POINTEUSE_CONFIG.rgpd) || {};
  const v = (k, def) => R[k] ? escH(R[k]) : '<span style="color:var(--warn)">' + (def || "[à compléter dans config.js]") + "</span>";
  const sec = (titre, corps, open) => '<details class="fold aide"' + (open ? " open" : "") + "><summary><span>" + titre + "</span></summary><div class='aidetxt'>" + corps + "</div></details>";
  const ROLE = { admin: "administrateur", responsable: "responsable", salarie: "salarié" };

  // ---------- Notice commune ----------
  const base =
    sec("Se connecter",
      "<p>Saisis ton <b>code personnel</b> (remis par l'administrateur). Il reste mémorisé sur ce téléphone ; ne le communique à personne.</p>" +
      "<p>Pour avoir l'appli comme une icône : sur iPhone, <b>Partager → Sur l'écran d'accueil</b> ; sur Android, menu <b>⋮ → Ajouter à l'écran d'accueil</b>.</p>" +
      "<p>Si tu travailles sur plusieurs événements, choisis-le dans le <b>menu en haut</b> de la page.</p>", role === "salarie") +
    sec("Pointer (onglet Pointer)",
      "<p>1. En arrivant : <b>Pointer l'arrivée</b>. 2. En partant : <b>Pointer le départ</b>. 3. Puis <b>Signer la journée</b> pour valider tes heures.</p>" +
      "<p>L'heure enregistrée est celle du <b>serveur</b> (heure de Paris), pas celle du téléphone.</p>" +
      "<p>Poste de nuit : le départ pointé le lendemain matin est rattaché au jour de l'arrivée.</p>" +
      "<p>Sans réseau, le pointage n'est pas enregistré : réessaie dès que le réseau revient. En cas d'oubli ou d'erreur, demande une correction à ton responsable.</p>" +
      "<p>Ton <b>horaire prévu</b> du jour s'affiche sous la date.</p>") +
    sec("Planning",
      "<p>Les horaires <b>prévus</b>, semaine par semaine (flèches ‹ ›). Le jour même est encadré en vert.</p>" +
      (role === "salarie" ? "<p>Tu y vois tes propres horaires.</p>" : role === "responsable" ? "<p>Tu y vois tes horaires et ceux des salariés de tes événements.</p>" : "<p>Tu y vois les horaires de toute l'équipe.</p>")) +
    sec("Totaux",
      "<p>Totaux par semaine, par mois et général. Le <b>détail jour par jour</b> se déplie, semaine par semaine.</p>" +
      "<p>Un jour complet non signé peut être signé depuis le détail (lien <b>Signer</b>).</p>" +
      "<p><b>Exporter le détail (.xlsx)</b> télécharge un fichier Excel de tes heures" + (role === "salarie" ? "" : " (ou de la personne sélectionnée)") + ".</p>");

  // ---------- Compléments selon le profil ----------
  const resp =
    sec("Corriger des heures (onglet Pointages)",
      "<p>Choisis la personne dans la barre de prénoms (toi ou un salarié de l'événement), puis modifie l'arrivée ou le départ du jour concerné. Le × efface la journée.</p>" +
      "<p>Si la journée était déjà signée, la signature est conservée et complétée automatiquement par « <i>modif. le … par …</i> ». Toute modification est enregistrée dans un historique.</p>" +
      "<p>Tu ne peux pas modifier les heures d'un autre responsable.</p>") +
    sec("Compter les ventes (onglet Caisse → Compteur)",
      "<p>Choisis <b>Bar</b> ou <b>À emporter</b>, puis touche l'article (ex. coupe de Tradition). Une fenêtre s'ouvre : règle la <b>quantité</b> (− / + ou saisie directe) et, au bar, le nombre de <b>cautions verres</b> (autant que de coupes ; 2 pour une bouteille, à ajuster), puis <b>Ajouter au panier</b>. Ajoute ainsi tous les articles du client (bar et à emporter mélangés), puis <b>Valider</b> : le total à facturer s'affiche, choisis <b>espèces</b> ou <b>carte</b> ; pour un règlement en deux fois, coche <b>Paiement partiel</b> et saisis le montant en espèces et le montant par carte (l'un se complète d'après l'autre), puis valide. Toutes les lignes et les cautions sont enregistrées ensemble. Une ligne se retire du panier avec ×. Dans le journal, un paiement partiel forme un bloc : chaque article y apparaît sur deux lignes, part espèces et part carte, au prorata des deux montants (ex. 10 € espèces sur 32 € → 0,31 btl en espèces, 0,69 btl par carte). L'annuler annule tout le panier d'un coup. Si le même panier est validé deux fois de suite (réseau lent), l'appli demande confirmation.</p>" +
      "<p>Le soir, le comptage contrôle séparément les <b>espèces</b> (compteur espèces face aux espèces du jour) et la <b>carte</b> (compteur carte face au total CB).</p>" +
      "<p><b>Annuler</b> retire la dernière saisie. Les saisies précédentes s'annulent depuis « Dernières saisies ». Tu ne peux annuler que les tiennes.</p>" +
      "<p>Le compteur <b>n'encaisse pas</b> : il sert à suivre les ventes et le stock. Les paiements passent par la caisse habituelle (espèces, terminal CB). Il faut du réseau pour chaque saisie, sinon un message d'erreur s'affiche et la vente n'est pas comptée.</p>") +
    sec("Articles à l'unité (capsules…)",
      "<p>Les articles (ex. série de capsules) ont une seule tuile « À l'unité », en mode Bar comme À emporter. Touche-la, règle la quantité, choisis le règlement, valide. Ils ont leur propre ligne de stock, comptée en unités.</p>") +
    sec("Article divers (coffrets…)",
      "<p>La tuile <b>Article divers</b> (avec les capsules) sert aux ventes sans tarif prévu : saisis la <b>désignation</b> (ex. « Coffret 2 flûtes »), le <b>prix unitaire</b> et la quantité, puis Valider. La vente compte dans le CA du compteur, mais pas dans le stock des cuvées.</p>") +
    sec("Caution des verres (onglet Caisse → Compteur)",
      "<p>Touche <b>Caution prise</b> quand un client laisse une caution, <b>Caution rendue</b> quand il rapporte le verre. Choisis <b>Espèces</b> ou <b>CB</b>, tape le nombre de verres, puis Valider.</p>" +
      "<p>Une caution non rendue est un verre vendu : elle compte dans le chiffre d'affaires, au compteur comme dans le comptage du soir. Chaque jour, le CA inclut les cautions prises − rendues du jour (une caution rendue le lendemain vient en déduction ce jour-là). « Verres en circulation » = cautions prises − rendues du jour ; ce compteur repart de zéro chaque jour (le stock, lui, continue d'un jour à l'autre).</p>") +
    sec("Espèces : fond, frais, remise (onglet Caisse → Espèces)",
      "<p><b>Le matin</b> : le fond est prérempli avec ce qui a été laissé la veille au soir (toutes les pièces et rouleaux + les billets laissés). Recompte, corrige si besoin, puis <b>Valider le fond</b> : il est enregistré à ton nom et repris automatiquement dans le comptage du soir. L'écart avec la veille s'affiche.</p>" +
      "<p><b>Notes de frais</b> : montant, motif, n° de ticket, et « payé avec la caisse » (sortie d'espèces, rajoutée au CA pour que l'écart reste juste) ou « avancé par… » (à rembourser). Une avance se rembourse avec la caisse par le bouton <b>Rembourser</b>.</p>" +
      "<p><b>Le soir</b>, après le comptage : indique les <b>billets que tu laisses</b> ; les pièces et rouleaux restent toujours en caisse. L'appli calcule le fond laissé pour demain et le <b>retrait</b> ; note à qui il est remis. Le tableau de suivi récapitule chaque jour : fond, espèces, frais, recette, retrait, fond laissé, écart de fond.</p>" +
      "<p><b>Rouleaux</b> : 2 € (25 pièces, 50 €), 1 € (25 pièces, 25 €), 0,50 € (40 pièces, 20 €).</p>") +
    sec("Sans réseau (hors ligne)",
      "<p>La caisse fonctionne <b>sans réseau</b> : chaque saisie (vente, caution, annulation, comptage) est d'abord enregistrée sur l'appareil, avec une copie de secours, puis envoyée à la base dès que le réseau revient (automatiquement, ou bouton <b>Synchroniser</b>).</p>" +
      "<p>Ouvre l'onglet Caisse <b>une fois avec du réseau</b> avant l'événement pour préparer l'appareil. Une saisie n'est jamais comptée deux fois, même si la synchro est relancée.</p>" +
      "<p><b>Télécharger une sauvegarde</b> crée un fichier à garder (ex. le soir, avant de synchroniser). <b>Restaurer</b> le recharge sur l'appareil si besoin. Si la base refuse une saisie (journée déjà validée…), elle est signalée dans la carte Synchronisation.</p>" +
      "<p>Le pointage des heures, lui, a besoin du réseau (heure du serveur).</p>") +
    sec("Stock",
      "<p>Les chiffres <b>en gris</b> sont calculés : début = restant de la veille ; restant = début + réassort − ventes du compteur. Tu n'as rien à saisir si tout est juste.</p>" +
      "<p><b>Comptage le soir</b> : tape le restant réel ; il remplace le calcul et devient le début du lendemain. L'écart (compté − calculé) s'affiche.</p>" +
      "<p><b>Comptage le matin</b> : touche la case <b>Début</b> et saisis les <b>cartons complets</b> et les <b>bouteilles hors carton</b> (frigos…), 6 bouteilles par carton par défaut. « Reprendre le stock calculé » annule ce comptage.</p>" +
      "<p><b>Bouteilles en expo</b> (encart sous le stock) : saisis-les une fois, elles sont reprises chaque jour et ajoutées automatiquement aux comptages du soir et du matin. Tu ne comptes que les frigos et les cartons ; modifie l'encart seulement quand l'expo change.</p>") +
    sec("Comptage du soir (onglet Caisse → Comptage)",
      "<p>Saisis le fond de caisse, les billets et pièces, chaque CB et chèque, puis le stock restant par cuvée. L'<b>écart</b> compare le CA de la caisse au CA du <b>compteur de ventes</b>. Le <b>stock se déduit en temps réel</b> des ventes du compteur (7 coupes = 1 bouteille) ; le stock restant est aussi affiché sur chaque tuile. La <b>valeur du stock</b> restant est calculée au prix à emporter.</p>" +
      "<p><b>Valider la journée</b> verrouille le comptage et les ventes du jour. Seul l'administrateur peut la rouvrir.</p>");
  const adm =
    sec("Pointer pour quelqu'un",
      "<p>Dans l'onglet Pointer, la barre de prénoms permet de pointer pour n'importe quel membre de l'équipe (l'heure est alors celle de ton téléphone).</p>") +
    sec("Saisir les horaires prévus (onglet Horaires)",
      "<p>Choisis la personne, puis saisis début et fin de chaque jour. Coche <b>Horaire fractionné</b> pour un 2e créneau (journée avec coupure).</p>" +
      "<p>Dans l'en-tête de chaque semaine : <b>Copier → suivante</b> ou <b>→ toutes</b> recopie la semaine jour par jour (lundi sur lundi…). Les horaires déjà saisis sont remplacés. Prépare de préférence une semaine complète avant de la copier.</p>") +
    sec("Événements et comptes (onglet Admin)",
      "<p><b>Événements</b> : nom, dates, équipe (case cochée) et <b>place</b> de chacun (ordre des colonnes dans l'Excel). <b>Archivé</b> masque l'événement aux non-administrateurs sans rien effacer. <b>Supprimer</b> efface définitivement l'événement et toutes ses heures : télécharge l'Excel avant.</p>" +
      "<p><b>Comptes</b> : prénom, code personnel (8 caractères minimum, unique), rôle (salarié, responsable, administrateur), actif. Un compte qui a des heures ne peut pas être supprimé : décoche <b>Actif</b> pour le désactiver.</p>" +
      "<p>Rôles : <b>salarié</b> = pointe et voit ses heures ; <b>responsable</b> = voit et corrige ses heures et celles des salariés ; <b>administrateur</b> = tout.</p>") +
    sec("Tarifs de la caisse",
      "<p><b>Admin → Produits</b> : cuvées et articles à l'unité (type « Article », ex. série de capsules), avec leur prix général. <b>Caisse → Compteur → Tarifs de cet événement</b> : prix de la bouteille au bar (vide = prix général), de la bouteille à emporter (vide = prix bar) et de la coupe, ainsi que le montant de la caution par verre, propres à l'événement. Une vente garde le prix du moment où elle a été saisie.</p>") +
    sec("Planning complet (.xlsx)",
      "<p>Onglet Totaux : <b>Télécharger le planning complet</b> = toutes les personnes de l'événement, avec formules et totaux, prêt à imprimer (A4 paysage).</p>");

  // ---------- RGPD : information des personnes ----------
  const rgpd =
    "<p><b>Responsable du traitement</b> : " + v("responsable") + ".<br><b>Contact pour exercer vos droits</b> : " + v("contact") + ".</p>" +
    "<p><b>Finalités</b> : décompte de la durée du travail (enregistrement des heures d'arrivée et de départ, signature des journées), planification des horaires de présence sur les événements, préparation des éléments de paie.</p>" +
    "<p><b>Base légale</b> : obligation légale de l'employeur de décompter la durée du travail (Code du travail, art. L3171-2 et suivants) et exécution du contrat de travail.</p>" +
    "<p><b>Données traitées</b> : prénom, rôle, code personnel, événements auxquels vous êtes affecté, horaires prévus, heures d'arrivée et de départ, signatures et historique des corrections (date, heure, auteur).<br>" +
    "<b>Aucune</b> géolocalisation, photo, donnée biométrique ni suivi de navigation. L'heure de pointage est celle du serveur.</p>" +
    "<p><b>Qui y a accès</b> : vous-même (vos données) ; les responsables (leurs données et celles des salariés de leurs événements) ; l'administrateur (" + v("admin", "l'employeur") + "). Les données ne sont ni vendues ni utilisées à d'autres fins.</p>" +
    "<p><b>Hébergement</b> : base de données " + v("hebergement", "Supabase — [région à préciser dans config.js]") + " ; page web hébergée par GitHub Pages (GitHub Inc.), qui peut enregistrer l'adresse IP des visiteurs dans ses journaux techniques.</p>" +
    "<p><b>Durée de conservation</b> : " + v("conservation", "jusqu'à l'établissement de la paie de la période, puis archivage pendant la durée légale applicable [à préciser dans config.js]") + ".</p>" +
    "<p><b>Sur votre téléphone</b> : l'appli garde en mémoire locale votre code et une copie des données affichées, uniquement pour fonctionner (pas de cookie publicitaire ni de mesure d'audience). « Changer de code / se déconnecter » efface cette mémoire.</p>" +
    "<p><b>Vos droits</b> : accès, rectification, effacement, limitation et, le cas échéant, opposition (RGPD, art. 15 à 21), auprès du contact ci-dessus. En cas de difficulté, vous pouvez saisir la CNIL (cnil.fr).</p>";
  const oblig =
    "<ul>" +
    "<li><b>Informer chaque salarié avant la mise en service</b> (cette page, complétée, peut servir ; une note de service écrite est recommandée).</li>" +
    "<li><b>Informer / consulter le CSE</b>, s'il existe, avant la mise en place d'un dispositif de contrôle des horaires.</li>" +
    "<li><b>Inscrire le traitement au registre des activités de traitement</b> (RGPD, art. 30).</li>" +
    "<li><b>Hébergement</b> : vérifier que le projet Supabase est en région Union européenne et accepter son accord de traitement des données (DPA).</li>" +
    "<li><b>Durée de conservation</b> : la fixer dans config.js et supprimer (onglet Admin) les événements dont les données ne sont plus nécessaires, après export.</li>" +
    "<li><b>Sécurité</b> : codes personnels uniques et non partagés ; désactiver le compte d'une personne qui part ; ne jamais diffuser la clé secrète Supabase.</li>" +
    "<li><b>Fiabilité</b> : en cas de litige, le décompte doit être fiable et non falsifiable ; l'historique des corrections (table pointages_log) en garde la trace.</li>" +
    "</ul>" +
    "<p style='font-size:13px;color:var(--mut)'>Références : CNIL, « L'accès aux locaux et le contrôle des horaires sur le lieu de travail » ; CNIL, référentiel « Durées de conservation — Gestion des ressources humaines » (avril 2026) ; Code du travail, art. L3171-2, D3171-16, L3245-1. Ce récapitulatif ne remplace pas un conseil juridique.</p>";

  return {
    notice: "<div class='card'><b style='font-size:18px'>Notice</b><div style='font-size:13px;color:var(--mut)'>Pour ton profil : " + (ROLE[role] || "—") + "</div>" +
      base + (role === "responsable" || role === "admin" ? resp : "") + (role === "admin" ? adm : "") + "</div>",
    rgpd: "<div class='card'><b style='font-size:18px'>Données personnelles</b><div style='font-size:13px;color:var(--mut)'>Information prévue par le RGPD</div><div class='aidetxt' style='padding-left:0'>" + rgpd + "</div>" +
      (role === "admin" ? sec("Obligations de l'employeur (administrateur)", oblig, false) : "") + "</div>"
  };
}
