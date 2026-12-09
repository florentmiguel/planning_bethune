// ===================== Caisse et stock : comptage de fin de journée =====================
// Montants en centimes (entiers) pour éviter les erreurs d'arrondi.
const BILLETS = [20000, 10000, 5000, 2000, 1000, 500];
const PIECES = [200, 100, 50, 20, 10];
const eur = c => (Math.round(c || 0) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const parseEur = t => { const v = parseFloat(String(t || "").replace(/\s/g, "").replace(",", ".")); return isNaN(v) ? 0 : Math.round(v * 100); };
const eurIn = c => c ? (c / 100).toFixed(2).replace(".", ",") : "";
// Rouleaux de pièces : clé = valeur du rouleau en centimes (2 € × 25 = 50 €, 1 € × 25 = 25 €, 0,50 € × 40 = 20 €)
const ROULEAUX = [{ v: 5000, p: 200, n: 25 }, { v: 2500, p: 100, n: 25 }, { v: 2000, p: 50, n: 40 }];
const rouLbl = v => { const r = ROULEAUX.find(x => x.v === +v); return r ? "Rouleau " + valLbl(r.p) + " (" + r.n + ")" : valLbl(v); };
// Groupe de comptage par chemin ("billets", "fondD.pieces", "remise.billets"…)
const G = (d, g) => g.split(".").reduce((o, k) => (o[k] = o[k] || {}), d);
const somme = (o, vals) => vals.reduce((s, v) => s + v * (+(o || {})[v] || 0), 0);
const ROUV = ROULEAUX.map(r => r.v);
const valLbl = c => c >= 100 ? (c / 100) + " €" : (c / 100).toFixed(2).replace(".", ",") + " €";

let CAI = null, CDAY = "", CD = null, caiTimer = null, caiLoading = false;
// Compteur de ventes : mode d'affichage, lieu (B bar / E à emporter), quantité choisie
let CMODE = (() => { try { return localStorage.getItem("ptg-cmode"); } catch (e) { return null; } })() || "compteur", VLIEU = "B", vBusy = false;
const COUPES = 7, VOPEN = {}; // coupes par bouteille 75 cl
// ventes : [id, iso, pid, fmt, lieu, qte, prix, par, mienne, heure, mode]
// fmt : C coupe, B bouteille, P caution prise, R caution rendue (mode E espèces / C CB)
const isCau = v => v[3] === "P" || v[3] === "R";
// Article (ex. série de capsules) : vendu à l'unité, un seul prix, pas de coupe ni d'équivalent bouteille
const isArt = p => p && p.type === "article";
const artById = id => isArt(((CAI && CAI.produits) || []).find(p => p.id === id));
function venAgg(iso) {
  const r = { m: 0, mB: 0, mE: 0, n: 0, reg: { E: 0, C: 0, X: 0 }, p: {}, div: { m: 0, n: 0, l: {} }, cau: { P: 0, R: 0, E: 0, C: 0, nP: 0, nR: 0, circ: 0 } };
  for (const v of (CAI && CAI.ventes) || []) {
    if (isCau(v)) { // cautions : solde par mode de paiement, et verres en circulation du jour (remis à zéro chaque jour)
      if (v[1] === iso) r.cau.circ += v[3] === "P" ? v[5] : -v[5];
      if (v[1] !== iso) continue;
      const m = v[5] * v[6], sg = v[3] === "P" ? 1 : -1;
      r.cau[v[3]] += m; r.cau["n" + v[3]] += v[5]; r.cau[v[10] === "C" ? "C" : "E"] += sg * m; r.reg[v[10] === "C" ? "C" : "E"] += sg * m;
      continue;
    }
    if (v[1] !== iso) continue;
    if (v[3] === "T") { // paiement partagé : v[6] réglé dans le mode v[10] au lieu de l'autre ; ni CA ni stock
      const x = v[6], m = v[10] === "C" ? "C" : "E"; r.reg[m] += x; r.reg[m === "E" ? "C" : "E"] -= x; r.part = (r.part || 0) + 1; continue;
    }
    if (v[3] === "D") { // article divers (coffrets…) : compté dans le CA, pas dans le stock
      const m = v[5] * v[6], k = (v[13] || "Article divers") + "|" + v[4], L = r.div.l[k] = r.div.l[k] || { q: 0, m: 0 };
      L.q += v[5]; L.m += m; r.div.m += m; r.div.n += v[5]; r.m += m; r.n++; if (v[4] === "B") r.mB += m; else r.mE += m; r.reg[v[10] || "X"] += m; continue;
    }
    const q = v[5], m = q * v[6], x = r.p[v[2]] = r.p[v[2]] || { cB: 0, bB: 0, bE: 0, m: 0 };
    if (v[3] === "C") x.cB += q; else if (v[4] === "B") x.bB += q; else x.bE += q;
    x.m += m; r.m += m; r.n++; if (v[4] === "B") r.mB += m; else r.mE += m; r.reg[v[10] || "X"] += m; // règlement : E espèces, C carte, X non précisé (anciennes ventes)
  }
  for (const k in r.p) { const x = r.p[k]; x.eq = artById(+k) ? null : x.bB + x.bE + x.cB / COUPES; }
  return r;
}
const fmtEq = n => (Math.round(n * 10) / 10).toString().replace(".", ",");
// Paiement partagé : chaque ligne du panier est répartie entre espèces et carte au prorata des deux montants.
// rows = lignes d'un même panier (même v[14]), part espèces (T) comprise. Montants en centimes, arrondis pour retomber pile.
const fmtQ = n => Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString().replace(".", ",");
const modeTxt = m => m === "C" ? "carte" : "espèces";
function partParts(rows) {
  const t = (rows || []).find(v => v[3] === "T"), art = (rows || []).filter(v => v[3] !== "T");
  if (!t || !art.length) return null;
  const tot = art.reduce((s, v) => s + v[5] * v[6], 0); if (!tot) return null;
  const e = t[10] === "E" ? t[6] : tot - t[6]; let reste = e; const lignes = [];
  art.forEach((v, i) => {
    const m = v[5] * v[6], me = i === art.length - 1 ? reste : Math.round(m * e / tot), f = me / m; reste -= me;
    lignes.push({ v, mode: "E", q: v[5] * f, m: me }, { v, mode: "C", q: v[5] * (1 - f), m: m - me });
  });
  return { t, e, c: tot - e, tot, lignes: lignes.filter(x => x.m) };
}
// Regroupe les saisies d'une liste par panier partagé : { grp: rows }
function partGroups(list) { const g = {}; for (const v of list) if (v[14]) (g[v[14]] = g[v[14]] || []).push(v); return g; }

// Calculs d'une journée
function caiCalc(d, produits, iso) {
  const bil = somme(d.billets, BILLETS), pie = somme(d.pieces, PIECES), rou = somme(d.rouleaux, ROUV), esp = bil + pie + rou;
  const cb = (d.cb || []).reduce((s, v) => s + v, 0), ch = (d.cheques || []).reduce((s, v) => s + v, 0);
  // frais payés avec la caisse (et remboursements d'avances) : sorties d'espèces, rajoutées pour retrouver le CA
  const sorties = (d.frais || []).filter(f => f.k === "caisse" || f.k === "remb").reduce((s, f) => s + (f.m || 0), 0);
  const nettes = esp - (d.fond || 0), cau = venAgg(iso).cau, ca = nettes + sorties + cb + ch; // les cautions non rendues = verres vendus : comptées dans le CA
  // remise du soir : fond laissé = toutes les pièces et rouleaux + billets laissés ; retrait = le reste
  const laisse = pie + rou + somme((d.remise || {}).billets, BILLETS), retrait = esp - laisse;
  let btl = 0, valStock = 0; const lignes = stockJour(iso);
  for (const p of produits) {
    const l = lignes[p.id]; if (!l) continue;
    l.pe = isArt(p) ? (p.prix || 0) : p.emp != null ? p.emp : (p.prix || 0); l.val = Math.max(0, l.restant) * l.pe; // valeur au prix à emporter
    if (!isArt(p)) btl += l.vendu;
    valStock += l.val;
  }
  const va = venAgg(iso);
  btl = Math.round(btl * 10) / 10;
  const caVen = va.m + va.cau.E + va.cau.C;
  return { bil, pie, rou, sorties, laisse, retrait, esp, cb, ch, nettes, cau, ca, btl, valStock, lignes, caVen, nVen: va.n + va.cau.nP + va.cau.nR, ecartVen: ca - caVen };
}
// Stock en temps réel, jour après jour depuis le début de l'événement :
//   début = saisi (comptage du matin) sinon restant de la veille ;
//   restant théorique = début + réassort − ventes du compteur (coupes / 7) ;
//   restant = compté (comptage du soir) sinon théorique → devient le début du lendemain.
const stHas = v => v !== "" && v != null;
const r1 = n => Math.round(n * 10) / 10;
// Bouteilles en expo : saisies une fois, reprises chaque jour jusqu'à modification ; ajoutées aux comptages (matin et soir)
function expoJour(iso, avant) {
  let ex = {};
  for (const x of DAYS) { if (avant ? x.iso >= iso : x.iso > iso) break; const d = jourData(x.iso); if (d && d.expoEdit && d.expo) ex = d.expo; }
  return ex;
}
function stockJour(iso) {
  const prev = {}; let res = {}, expo = {};
  for (const x of DAYS) {
    if (x.iso > iso) break;
    const data = CD && CD.iso === x.iso ? CD.d : ((CAI.jours[x.iso] || {}).data || {}), va = venAgg(x.iso); res = {};
    if (data.expoEdit && data.expo) expo = data.expo;
    for (const p of CAI.produits) {
      const st = (data.stock || {})[p.id] || {}, v = va.p[p.id], ex = +expo[p.id] || 0;
      const debut = stHas(st.debut) ? +st.debut + ex : (prev[p.id] || 0), ent = +st.entrees || 0;
      const cpt = !v ? 0 : isArt(p) ? v.bB + v.bE : v.eq, theo = r1(debut + ent - cpt), compte = stHas(st.restant);
      const restant = compte ? +st.restant + ex : theo;
      res[p.id] = { debut: r1(debut), debutAuto: !stHas(st.debut), ent, cpt: r1(cpt), theo, restant, compte, expo: ex, aCompter: r1(theo - ex), vendu: r1(debut + ent - restant), ecart: compte ? r1(restant - theo) : null };
      prev[p.id] = restant;
    }
  }
  return res;
}
async function loadCaisse(force) {
  if (!EVT || caiLoading) return;
  if (CAI && CAI.evt === EVT && !force) return renderCaisse();
  if (CD && CD.iso && caiTimer) force = false;
  caiLoading = true;
  const same = CAI && CAI.evt === EVT;
  try {
    const r = await rpc("ptg_caisse", { p_evt: EVT });
    CAI = { evt: EVT, produits: r.produits, jours: {}, ventes: r.ventes || [], caution: r.caution, t: Date.now() };
    for (const j of r.jours) CAI.jours[j.iso] = j;
    offMerge(); offSnap(); OFF.ok = Date.now();
    // comptage du jour rechargé depuis la base, sauf s'il reste une saisie locale à envoyer
    if (same && !caiPending && !OFF.q.some(o => o.k === "save" && o.evt === EVT)) CD = null;
  } catch (e) {
    caiLoading = false;
    if (!e.net) { $("caisse").innerHTML = "<div class='card' style='color:var(--warn)'>" + escH(explain(e)) + "</div>"; return; }
    // hors ligne : on travaille sur la copie enregistrée dans l'appareil
    if (same) { CAI.t = Date.now(); return; }
    const snap = offGet("ptg-cai-" + EVT);
    if (!snap) { $("caisse").innerHTML = "<div class='card' style='color:var(--warn)'>Hors ligne et aucune copie de la caisse sur cet appareil.<br><span style='font-size:14px;color:var(--mut)'>Ouvre l'onglet Caisse une fois avec du réseau pour la préparer au travail hors ligne.</span></div>"; return; }
    CAI = snap; CAI.t = Date.now(); offMerge();
  }
  if (!same) CD = null;
  caiLoading = false; renderCaisse();
}
let CDAY_LE = "";
function caiDay() {
  const today = isoOf(NOW());
  // appli restée ouverte d'un jour à l'autre : on revient sur aujourd'hui
  if (CDAY_LE && CDAY_LE !== today && rowByIso(today)) CDAY = today;
  CDAY_LE = today;
  if (!CDAY || !rowByIso(CDAY)) CDAY = rowByIso(today) ? today : (DAYS.length ? (today < DAYS[0].iso ? DAYS[0].iso : DAYS[DAYS.length - 1].iso) : "");
  return CDAY;
}
function caiData() {
  if (CD && CD.iso === CDAY) return CD;
  const j = CAI.jours[CDAY], d = JSON.parse(JSON.stringify((j && j.data) || {}));
  d.billets = d.billets || {}; d.pieces = d.pieces || {}; d.rouleaux = d.rouleaux || {}; d.cb = d.cb || []; d.cheques = d.cheques || []; d.stock = d.stock || {};
  d.frais = d.frais || []; d.remise = d.remise || { billets: {}, a: "" }; d.remise.billets = d.remise.billets || {};
  // fond du matin : prérempli avec ce qui a été laissé la veille (pièces, rouleaux, billets laissés)
  // tant que personne n'a recompté ni validé le fond, il suit ce qui a été laissé la veille (même si la veille est saisie après)
  if (!d.expoEdit) d.expo = JSON.parse(JSON.stringify(expoJour(CDAY, true)));
  if (!d.fondV && !d.fondEdit) { const lv = laisseVeille(CDAY); d.fondD = lv ? JSON.parse(JSON.stringify(lv.detail)) : (d.fondD || { billets: {}, pieces: {}, rouleaux: {} }); }
  for (const p of CAI.produits) {
    const st = d.stock[p.id] = d.stock[p.id] || {};
  }
  CD = { iso: CDAY, d, cloture: !!(j && j.cloture), par: j && j.par, maj: j && j.maj };
  return CD;
}
// Redessiner la caisse sans faire remonter les colonnes : on garde la position de défilement
// de la colonne de droite (journal, panier…) et de la page.
function renderCaisse() {
  const el = $("caisse"), avant = el ? el.querySelector(".vside") : null, t = avant ? avant.scrollTop : 0, sc = $("scroller"), wy = sc ? sc.scrollTop : 0;
  renderCaisse0();
  const apres = el ? el.querySelector(".vside") : null; if (apres && t) apres.scrollTop = t;
  if (sc && Math.abs(sc.scrollTop - wy) > 2) sc.scrollTop = wy;
}
function renderCaisse0() {
  const el = $("caisse"); if (!PER()) { el.innerHTML = "<div class='card'>Aucun événement.</div>"; return; }
  if (!CAI || CAI.evt !== EVT) { el.innerHTML = "<div class='card'>Chargement…</div>"; return loadCaisse(); }
  const ae = document.activeElement;
  if (el.contains(ae) && ae.tagName === "INPUT" && !ae.dataset.new && CD && CD.iso === CDAY) return caiTotals();
  const iso = caiDay(), C = caiData(), d = C.d, ro = C.cloture, dis = ro ? " disabled" : "";
  const seg = "<div class='sg' style='margin-top:10px'><button data-cm='compteur' class='" + (CMODE === "compteur" ? "on" : "") + "'>Compteur de ventes</button><button data-cm='comptage' class='" + (CMODE === "comptage" ? "on" : "") + "'>Comptage du soir</button><button data-cm='especes' class='" + (CMODE === "especes" ? "on" : "") + "'>Espèces</button></div>";
  const opts = DAYS.map(x => '<option value="' + x.iso + '"' + (x.iso === iso ? " selected" : "") + ">" + short(x.label) + (CAI.jours[x.iso] && CAI.jours[x.iso].cloture ? " ✓" : CAI.jours[x.iso] ? " •" : "") + "</option>").join("");
  const step = (grp, v) => { const n = +(G(d, grp)[v] || 0); return "<tr><td>" + (/rouleaux/.test(grp) ? rouLbl(v) : valLbl(v)) + "</td><td class='stp'><button data-st='" + grp + "|" + v + "|-1'" + dis + ">−</button><input inputmode='numeric' data-cnt='" + grp + "|" + v + "' value='" + (n || "") + "' placeholder='0'" + dis + "><button data-st='" + grp + "|" + v + "|1'" + dis + ">+</button></td><td data-sub='" + grp + "|" + v + "'>" + eur(n * v) + "</td></tr>"; };
  const liste = (k, titre, item) => "<div class='card cai'><div class='ch'><b>" + titre + "</b><b data-tot='" + k + "'></b></div>" +
    d[k].map((v, i) => "<div class='li'><span>" + item + " " + (i + 1) + "</span><b>" + eur(v) + "</b>" + (ro ? "" : "<button class='clr' data-rm='" + k + "|" + i + "'>×</button>") + "</div>").join("") +
    (ro ? "" : "<div class='li add'><input inputmode='decimal' placeholder='Montant, ex. 45,50' data-new='" + k + "'><button class='lnk' data-add='" + k + "'>Ajouter</button></div>") + "</div>";
  const SJ = stockJour(iso);
  const stock = "<div class='card cai'><div class='ch'><b>Stock (bouteilles 75 cl)</b><b data-tot='btl'></b></div><div style='overflow-x:auto'><table class='stk'><tr><th></th><th>Début</th><th>Réassort</th><th>Restant compté</th><th>Expo</th><th>Vendu</th><th>Écart</th><th>Valeur</th></tr>" +
    CAI.produits.map(p => { const st = d.stock[p.id], e = SJ[p.id];
      return "<tr><td><b>" + escH(p.nom) + "</b><br><small>" + eur(isArt(p) ? p.prix : p.emp != null ? p.emp : p.prix) + (isArt(p) ? " l'unité" : "") + "</small></td>" + ["debut", "entrees", "restant"].map(f => "<td><input inputmode='decimal' data-stk='" + p.id + "|" + f + "'" + (f === "debut" && !isArt(p) ? " data-stkd='" + p.id + "' readonly" : "") + " value='" + (stHas(st[f]) ? String(st[f]).replace(".", ",") : "") + "' placeholder='" + (f === "restant" ? fmtEq(e.aCompter) : f === "debut" ? fmtEq(e.debut) : "0") + "'" + dis + ">" +
        (f === "debut" && !isArt(p) && st.dc != null ? "<small class='stkd' data-stkdl='" + p.id + "'>" + st.dc + " ct + " + (st.db || 0) + "</small>" : "") + "</td>").join("") +
        "<td data-ex='" + p.id + "' style='color:var(--mut)'></td><td data-v='" + p.id + "'></td><td data-c='" + p.id + "'></td><td data-m='" + p.id + "'></td></tr>"; }).join("") + "</table></div>" +
    "<div style='font-size:12px;color:var(--mut);margin-top:6px'>Le stock se déduit en temps réel des ventes du compteur (" + COUPES + " coupes = 1 bouteille). <b>En gris</b> : valeur calculée ; tape un chiffre pour la corriger. Début = restant de la veille, ou comptage du matin. Restant = début + réassort − ventes, ou comptage du soir (il devient le début du lendemain). Compte seulement les frigos et les cartons : les bouteilles en expo s'ajoutent toutes seules. Écart = (compté + expo) − calculé. Valeur = restant × prix à emporter.</div><div class='li big2' style='margin-top:6px'><span>Valeur du stock restant</span><b data-tot='val'></b></div></div>";
  const head = "<div class='card chead'><select id='cday' style='width:100%;font:inherit;font-size:16px;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'>" + opts + "</select>" + seg + "</div>";
  if (CMODE === "compteur") { el.innerHTML = head + venHTML(iso, ro); if (Date.now() - CAI.t > 30000) loadCaisse(true); return; }
  if (CMODE === "especes") { el.innerHTML = head + espHTML(iso, d, ro, C); espTotals(); return; }
  el.innerHTML = head + "<div class='ccols'>" +
    "<div class='note' id='cnote' style='" + (ro ? "background:var(--acc2);color:var(--acc)" : "") + "'>" + (ro ? "Journée validée par " + escH(C.par || "?") + ". Lecture seule." : C.maj ? "Brouillon enregistré" + (C.par ? " par " + escH(C.par) : "") + " — enregistrement automatique." : "Nouvelle journée — enregistrement automatique à chaque saisie.") + "</div>" +
    "<div class='card cai'><div class='ch'><b>Fond de caisse</b></div>" + (d.fondV
      ? "<div class='li'><span>Fond du matin <small style='color:var(--mut)'>validé par " + escH(d.fondV.par) + " à " + hm(new Date(d.fondV.le)) + " (onglet Espèces)</small></span><b>" + eur(d.fond || 0) + "</b></div>"
      : "<div class='li'><span>Fond du matin <small style='color:var(--mut)'>(à valider dans l'onglet Espèces)</small></span><input inputmode='decimal' data-fond value='" + eurIn(d.fond) + "' placeholder='0,00'" + dis + " style='max-width:120px;text-align:right'></div>") + "</div>" +
    "<div class='card cai'><div class='ch'><b>Espèces comptées</b><b data-tot='esp'></b></div><table class='cnt'><tr><th colspan='3' style='text-align:left'>Billets</th></tr>" + BILLETS.map(v => step("billets", v)).join("") +
    "<tr class='sst'><td colspan='2'>Sous-total billets</td><td data-tot='sbillets'></td></tr>" +
    "<tr><th colspan='3' style='text-align:left'>Pièces</th></tr>" + PIECES.map(v => step("pieces", v)).join("") +
    "<tr class='sst'><td colspan='2'>Sous-total pièces</td><td data-tot='spieces'></td></tr>" +
    "<tr><th colspan='3' style='text-align:left'>Rouleaux</th></tr>" + ROUV.map(v => step("rouleaux", v)).join("") +
    "<tr class='sst'><td colspan='2'>Sous-total rouleaux</td><td data-tot='srouleaux'></td></tr></table></div>" +
    liste("cb", "Cartes bancaires", "CB") + liste("cheques", "Chèques", "Chèque") + stock + expoCard(d, dis) +
    "<div class='card cai' id='crecap'></div>" + offStatusHTML() +
    (ro ? (role() === "admin" ? "<button class='big' id='creopen' style='background:var(--warn)'>Rouvrir la journée</button>" : "")
        : "<button class='big' id='cvalid'>Valider la journée</button>") +
    "<button class='big' id='cexp' style='background:var(--card);color:var(--acc);border:1px solid var(--acc)'>Exporter le journal (.xlsx)</button></div>";
  caiTotals();
}
function caiTotals() {
  if (!CD) return; if (CMODE === "especes") return espTotals(); const d = CD.d, k = caiCalc(d, CAI.produits, CD.iso), el = $("caisse");
  const set = (sel, t) => { const n = el.querySelector(sel); if (n) n.textContent = t; };
  set("[data-tot='esp']", eur(k.esp)); set("[data-tot='cb']", eur(k.cb)); set("[data-tot='cheques']", eur(k.ch)); set("[data-tot='btl']", fmtEq(k.btl) + " btl vendues"); set("[data-tot='val']", eur(k.valStock));
  for (const g of ["billets", "pieces"]) for (const v of (g === "billets" ? BILLETS : PIECES)) set("[data-sub='" + g + "|" + v + "']", eur(v * (+d[g][v] || 0)));
  for (const g of ["billets", "pieces"]) set("[data-tot='s" + g + "']", eur((g === "billets" ? BILLETS : PIECES).reduce((t, v) => t + v * (+d[g][v] || 0), 0)));
  for (const v of ROUV) set("[data-sub='rouleaux|" + v + "']", eur(v * (+d.rouleaux[v] || 0))); set("[data-tot='srouleaux']", eur(k.rou));
  for (const p of CAI.produits) { const l = k.lignes[p.id]; set("[data-v='" + p.id + "']", fmtEq(l.vendu)); set("[data-m='" + p.id + "']", eur(l.val));
    const ir = el.querySelector("[data-stk='" + p.id + "|restant']"); if (ir) ir.placeholder = fmtEq(l.aCompter); set("[data-ex='" + p.id + "']", l.expo ? fmtEq(l.expo) : "—");
    const idb = el.querySelector("[data-stk='" + p.id + "|debut']"); if (idb) idb.placeholder = fmtEq(l.debut);
    const c = el.querySelector("[data-c='" + p.id + "']"); if (c) { c.textContent = l.ecart == null ? "—" : (l.ecart > 0 ? "+" : "") + fmtEq(l.ecart); c.style.color = l.ecart != null && Math.abs(l.ecart) >= 0.5 ? "var(--warn)" : ""; } }
  const r = $("crecap"); if (r) r.innerHTML = "<div class='ch'><b>Récapitulatif</b></div>" +
    [["Espèces comptées", eur(k.esp)], ["− Fond de caisse", eur(d.fond || 0)], ["= Espèces du jour", eur(k.nettes)]].concat(k.sorties ? [["+ Frais payés avec la caisse", eur(k.sorties)]] : [], [["+ Cartes bancaires", eur(k.cb)], ["+ Chèques", eur(k.ch)]])
      .map(([a, b]) => "<div class='li'><span>" + a + "</span><b>" + b + "</b></div>").join("") +
    "<div class='li big2'><span>CA caisse</span><b>" + eur(k.ca) + "</b></div>" +
    (k.cau.nP || k.cau.nR ? "<div class='li' style='color:var(--mut)'><span>dont verres non rendus (cautions prises − rendues : espèces " + eur(k.cau.E) + ", CB " + eur(k.cau.C) + ")</span><b>" + eur(k.cau.E + k.cau.C) + "</b></div>" : "") +
    (k.nVen ? "<div class='li'><span>CA d'après le compteur</span><b>" + eur(k.caVen) + "</b></div>" +
      "<div class='li big2' style='color:" + (Math.abs(k.ecartVen) < 1 ? "var(--acc)" : "var(--warn)") + "'><span>Écart caisse − compteur</span><b>" + (k.ecartVen > 0 ? "+" : "") + eur(k.ecartVen) + "</b></div>"
      : "<div class='li' style='color:var(--mut)'><span>Aucune vente au compteur ce jour</span><b></b></div>") + regCtrl(k, CD.iso);
}
// Enregistrement automatique (après 0,8 s sans saisie)
let caiPending = false;
function caiSave(cloture) {
  clearTimeout(caiTimer); setSync("loading", "Enregistrement…"); caiPending = true;
  caiTimer = setTimeout(async () => {
    caiPending = false;
    const C = CD; if (!C) return;
    // enregistré d'abord sur l'appareil, envoyé à la base dès que possible
    CAI.jours[C.iso] = { iso: C.iso, data: JSON.parse(JSON.stringify(C.d)), cloture: !!cloture, par: WHO.nom, maj: new Date().toISOString() };
    offSave(C.iso, C.d, !!cloture);
    const n = $("cnote"); if (n && !cloture) n.textContent = "Brouillon enregistré sur l'appareil à " + hm(new Date()) + (OFF.q.length ? " — envoi à la synchro." : ".");
    if (cloture !== undefined) { CD = null; renderCaisse(); if (cloture) infoBox("Journée du " + rowByIso(C.iso).label + " validée." + (navigator.onLine === false ? "<br><span style='font-size:15px;color:var(--mut)'>Hors ligne : la validation sera envoyée à la prochaine synchro.</span>" : "")); }
  }, cloture === undefined ? 800 : 0);
}
function caiInit() {
  const el = $("caisse");
  el.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.tarif) return;
    if (!CD || CD.cloture) return; const d = CD.d;
    if (t.dataset.cnt) { const [g, v] = t.dataset.cnt.split("|"); G(d, g)[v] = Math.max(0, parseInt(t.value) || 0); if (g.startsWith("fondD")) d.fondEdit = true; if (g === "expo") d.expoEdit = true; }
    else if (t.dataset.stk) { const [pid, f] = t.dataset.stk.split("|"), v = parseFloat(String(t.value).replace(",", ".")); d.stock[pid][f] = t.value.trim() === "" ? "" : Math.max(0, r1(isNaN(v) ? 0 : v)); }
    else if (t.hasAttribute("data-fond")) d.fond = parseEur(t.value);
    else return;
    caiTotals(); caiSave();
  });
  el.addEventListener("toggle", e => { if (e.target.id) VOPEN[e.target.id] = e.target.open; }, true);
  el.addEventListener("change", e => { if (e.target.id === "cday") { CDAY = e.target.value; CD = null; renderCaisse(); } });
  el.addEventListener("click", e => {
    const sd = e.target.closest("[data-stkd]"); if (sd && !sd.disabled && CD && !CD.cloture) return stockDebut(+sd.dataset.stkd);
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.cm) { CMODE = b.dataset.cm; ls.set("ptg-cmode", CMODE); return renderCaisse(); }
    if (venClick(b)) return;
    if (!CD) return; const d = CD.d;
    if (b.dataset.st) { const [g, v, s] = b.dataset.st.split("|"), o = G(d, g); if (g.startsWith("fondD")) d.fondEdit = true; if (g === "expo") d.expoEdit = true; o[v] = Math.max(0, (+o[v] || 0) + (+s)); const i = el.querySelector("[data-cnt='" + g + "|" + v + "']"); i.value = o[v] || ""; caiTotals(); caiSave(); }
    else if (b.dataset.add) { const k = b.dataset.add, i = el.querySelector("[data-new='" + k + "']"), v = parseEur(i.value); if (!v) { i.focus(); return; } d[k].push(v); i.value = ""; caiSave(); renderCaisse(); }
    else if (b.dataset.rm) { const [k, i] = b.dataset.rm.split("|"); confirmBox("Retirer ce montant (" + eur(d[k][i]) + ") ?", () => { d[k].splice(+i, 1); caiSave(); renderCaisse(); }); }
    else if (b.id === "cvalid") { const k = caiCalc(d, CAI.produits, CD.iso); confirmBox("Valider la journée du <b>" + rowByIso(CD.iso).label + "</b> ?<br><span style='font-size:15px'>CA caisse " + eur(k.ca) + (k.nVen ? " · écart " + (k.ecartVen > 0 ? "+" : "") + eur(k.ecartVen) + " / compteur" : "") + "</span><br><span style='font-size:14px;color:var(--mut)'>Les ventes du compteur seront aussi verrouillées.</span><br><span style='font-size:14px;color:var(--mut)'>Elle ne sera plus modifiable, sauf par l'administrateur.</span>", () => caiSave(true), "Valider"); }
    else if (b.id === "creopen") confirmBox("Rouvrir la journée pour la modifier ?", () => caiSave(false), "Rouvrir");
    else if (b.id === "cexp") caiExport();
  });
  el.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.dataset.new) { e.preventDefault(); el.querySelector("[data-add='" + e.target.dataset.new + "']").click(); } });
}
// Journal Excel : caisse, ventes et stock de tous les jours saisis de l'événement
function caiExport() {
  const P2 = CAI.produits, jours = Object.keys(CAI.jours).sort();
  if (!jours.length && !(CAI.ventes || []).length) return infoBox("Aucune journée saisie pour cet événement.");
  const H = t => ({ v: t, s: "hdr" }), T = t => ({ v: t, s: "txt" }), N = c => c == null ? T("") : { v: c / 100, s: "eur" };
  const rc = [[{ v: "Journal de caisse — " + PER().libelle, s: "title" }], [],
    ["Date", "Fond", "Espèces comptées", "dont billets", "dont pièces", "Espèces du jour", "CB", "Chèques", "dont verres non rendus (esp.)", "dont verres non rendus (CB)", "CA caisse", "CA compteur", "Écart / compteur", "Compteur espèces", "Compteur carte", "Écart espèces", "Écart carte", "Validée"].map(H)];
  const rk = [[{ v: "Compteur de ventes — " + PER().libelle, s: "title" }], [], ["Date", "Cuvée / article", "Coupes (bar)", "Bar (btl ou unités)", "À emporter (btl ou unités)", "Équivalent btl", "Montant"].map(H)];
  const totK = { cB: 0, bB: 0, bE: 0, eq: 0, m: 0 };
  const rq = [[{ v: "Cautions verres — " + PER().libelle + (CAI.caution ? " (" + eur(CAI.caution) + " par verre)" : ""), s: "title" }], [],
    ["Date", "Cautions prises", "Cautions rendues", "Verres non rendus (esp.)", "Verres non rendus (CB)", "Verres non rendus (total, dans le CA)", "Verres non revenus (jour)"].map(H)];
  const totQ = { nP: 0, nR: 0, E: 0, C: 0 };
  const rv = [[{ v: "Bouteilles vendues d'après le stock — " + PER().libelle, s: "title" }], [], ["Date"].concat(P2.map(p => p.nom + (isArt(p) ? " (unités)" : "")), ["Total btl (cuvées)"]).map(H)];
  const rs = [[{ v: "Stock restant compté — " + PER().libelle, s: "title" }], [], ["Date"].concat(P2.map(p => p.nom), ["Valeur (prix à emporter)"]).map(H)];
  const tot = { fond: 0, esp: 0, bil: 0, pie: 0, nettes: 0, cb: 0, ch: 0, ca: 0, caVen: 0, ecartVen: 0, cauE: 0, cauC: 0, rE: 0, rC: 0, eE: 0, eC: 0 }, totV = {}, totB = { b: 0, m: 0 };
  const jv = [...new Set(jours.concat((CAI.ventes || []).map(v => v[1])))].sort();
  for (const iso of jv) {
    const va = venAgg(iso), lab = rowByIso(iso) ? rowByIso(iso).label : iso, c = va.cau;
    for (const p of P2) { const x = va.p[p.id]; if (!x) continue;
      rk.push([T(lab), T(p.nom), { v: x.cB, s: "int" }, { v: x.bB, s: "int" }, { v: x.bE, s: "int" }, x.eq == null ? T("") : { v: Math.round(x.eq * 100) / 100, s: "int" }, { v: x.m / 100, s: "eur" }]);
      for (const f in totK) totK[f] += x[f] || 0; }
    for (const k in va.div.l) { const L = va.div.l[k], [nom, lieu] = k.split("|"), q = { v: L.q, s: "int" }; rk.push([T(lab), T(nom + " (divers)"), T(""), lieu === "B" ? q : T(""), lieu === "B" ? T("") : q, T(""), { v: L.m / 100, s: "eur" }]); totK.m += L.m; }
    if (c.nP || c.nR) { rk.push([T(lab), T("Verres (cautions non rendues)"), T(""), T(""), T(""), T(""), { v: (c.P - c.R) / 100, s: "eur" }]); totK.m += c.P - c.R; rq.push([T(lab), { v: c.nP, s: "int" }, { v: c.nR, s: "int" }, { v: c.E / 100, s: "eur" }, { v: c.C / 100, s: "eur" }, { v: (c.E + c.C) / 100, s: "eur" }, { v: c.circ, s: "int" }]); for (const f in totQ) totQ[f] += c[f]; }
  }
  rk.push([{ v: "TOTAL", s: "tot" }, { v: "", s: "tot" }, { v: totK.cB, s: "totInt" }, { v: totK.bB, s: "totInt" }, { v: totK.bE, s: "totInt" }, { v: Math.round(totK.eq * 100) / 100, s: "totInt" }, { v: totK.m / 100, s: "totEur" }]);
  for (const iso of jours) {
    const j = CAI.jours[iso], d = j.data || {}, k = caiCalc(d, P2, iso), lab = rowByIso(iso) ? rowByIso(iso).label : iso;
    for (const f in tot) if (!["rE", "rC", "eE", "eC"].includes(f)) tot[f] += f === "fond" ? (d.fond || 0) : f === "cauE" ? k.cau.E : f === "cauC" ? k.cau.C : k[f];
    rc.push([T(lab), { v: (d.fond || 0) / 100, s: "eur" }, { v: k.esp / 100, s: "eur" }, { v: k.bil / 100, s: "eur" }, { v: k.pie / 100, s: "eur" }, { v: k.nettes / 100, s: "eur" }, { v: k.cb / 100, s: "eur" }, { v: k.ch / 100, s: "eur" }, { v: k.cau.E / 100, s: "eur" }, { v: k.cau.C / 100, s: "eur" }, { v: k.ca / 100, s: "eur" }, { v: k.caVen / 100, s: "eur" }, { v: k.ecartVen / 100, s: "eur" }].concat((() => { const r = venAgg(iso).reg, eE = k.nettes + k.sorties - r.E, eC = k.cb - r.C; tot.rE += r.E; tot.rC += r.C; tot.eE += eE; tot.eC += eC;
      return [{ v: r.E / 100, s: "eur" }, { v: r.C / 100, s: "eur" }, { v: eE / 100, s: "eur" }, { v: eC / 100, s: "eur" }]; })(), [T(j.cloture ? "oui (" + (j.par || "") + ")" : "non")]));
  }
  // stock : chaque jour de l'événement jusqu'au dernier jour saisi ou vendu
  const prem = jv.length ? jv[0] : "", der = jv.length ? jv[jv.length - 1] : "";
  for (const x of DAYS) {
    if (x.iso > der) break; if (x.iso < prem) continue;
    const k = caiCalc(((CAI.jours[x.iso] || {}).data) || {}, P2, x.iso), lab = x.label;
    rv.push([T(lab)].concat(P2.map(p => { const v = k.lignes[p.id].vendu; totV[p.id] = r1((totV[p.id] || 0) + v); return { v, s: "int" }; }), [{ v: k.btl, s: "int" }]));
    totB.b = r1(totB.b + k.btl);
    rs.push([T(lab)].concat(P2.map(p => ({ v: k.lignes[p.id].restant, s: "int" })), [{ v: k.valStock / 100, s: "eur" }]));
  }
  rc.push([{ v: "TOTAL", s: "tot" }, { v: "", s: "tot" }, { v: tot.esp / 100, s: "totEur" }, { v: tot.bil / 100, s: "totEur" }, { v: tot.pie / 100, s: "totEur" }, { v: tot.nettes / 100, s: "totEur" }, { v: tot.cb / 100, s: "totEur" }, { v: tot.ch / 100, s: "totEur" }, { v: tot.cauE / 100, s: "totEur" }, { v: tot.cauC / 100, s: "totEur" }, { v: tot.ca / 100, s: "totEur" }, { v: tot.caVen / 100, s: "totEur" }, { v: tot.ecartVen / 100, s: "totEur" }, { v: tot.rE / 100, s: "totEur" }, { v: tot.rC / 100, s: "totEur" }, { v: tot.eE / 100, s: "totEur" }, { v: tot.eC / 100, s: "totEur" }, { v: "", s: "tot" }]);
  rv.push([{ v: "TOTAL", s: "tot" }].concat(P2.map(p => ({ v: totV[p.id] || 0, s: "totInt" })), [{ v: totB.b, s: "totInt" }]));
  const sheets = ([
    { name: "Caisse", widths: [28, 11, 16, 12, 12, 15, 12, 12, 16, 13, 13, 13, 14, 15, 14, 13, 12, 18], rows: rc },
    { name: "Espèces", widths: [28, 16, 14, 14, 14, 16, 14, 18, 14, 14].concat(BILLETS.map(() => 13)), rows: [[{ v: "Suivi des espèces — " + PER().libelle, s: "title" }], [], ["Date", "Fond validé par", "Fond", "Espèces soir", "Frais caisse", "Recette espèces", "Retrait", "Remis à", "Fond laissé", "Écart fond"].concat(BILLETS.map(v => "Retrait " + valLbl(v) + " (nb)")).map(H)].concat(
      suiviLignes().map(l => [T(l.label), T(l.fondV ? l.fondV.par : "non validé"), { v: l.fond / 100, s: "eur" }, N(l.esp), { v: l.sorties / 100, s: "eur" }, N(l.recette), N(l.retrait), T(l.a), N(l.laisse), l.ecart == null ? T("") : { v: l.ecart / 100, s: "eur" }].concat(BILLETS.map(v => { const d = jourData(l.iso) || {}, r = (+(d.billets || {})[v] || 0) - (+((d.remise || {}).billets || {})[v] || 0); return l.esp == null ? T("") : { v: r, s: "int" }; })))).concat([(() => {
        // ligne TOTAL : frais, recette, retrait, écart de fond et billets retirés
        const L = suiviLignes(), sm = f => L.reduce((t, l) => t + (l[f] || 0), 0), E = c => ({ v: c / 100, s: "totEur" }), V = { v: "", s: "tot" };
        return [{ v: "TOTAL", s: "tot" }, V, V, V, E(sm("sorties")), E(sm("recette")), E(sm("retrait")), V, V, E(sm("ecart"))].concat(BILLETS.map(v => ({ v: L.filter(l => l.esp != null).reduce((t, l) => { const d = jourData(l.iso) || {}; return t + (+(d.billets || {})[v] || 0) - (+((d.remise || {}).billets || {})[v] || 0); }, 0), s: "totInt" })));
      })()]) },
    { name: "Frais", widths: [28, 30, 14, 22, 18, 14], rows: [[{ v: "Notes de frais — " + PER().libelle, s: "title" }], [], ["Date", "Motif", "Montant", "Type", "Qui", "N° ticket"].map(H)].concat(
      DAYS.flatMap(x => ((jourData(x.iso) || {}).frais || []).map(f => [T(x.label), T(f.motif || ""), { v: f.m / 100, s: "eur" }, T(f.k === "caisse" ? "Payé avec la caisse" : f.k === "avance" ? (avances().some(a => a.id === f.id && a.rembIso) ? "Avance remboursée" : "Avance à rembourser") : "Remboursement d'avance"), T(f.par || ""), T(f.ticket || "")]))) },
    { name: "Journal", widths: [24, 8, 30, 12, 8, 12, 12, 12, 16], rows: [[{ v: "Journal des saisies — " + PER().libelle, s: "title" }], [], ["Date", "Heure", "Saisie", "Lieu", "Qté", "Prix unit.", "Montant", "Règlement", "Saisi par"].map(H)].concat(
      (() => { const GP = partGroups(CAI.ventes || []), PP = {}; for (const k in GP) PP[k] = partParts(GP[k]);
        // panier partagé : la part espèces (T) disparaît, chaque article est réparti en deux lignes espèces / carte
        return (CAI.ventes || []).flatMap(v => { const g = v[14] && PP[v[14]]; if (!g) return [{ v }]; if (v[3] === "T") return [];
          return g.lignes.filter(x => x.v === v).map(x => ({ v, x })); }); })()
      .sort((a, b) => a.v[1] < b.v[1] ? -1 : a.v[1] > b.v[1] ? 1 : String(a.v[9]).localeCompare(String(b.v[9]))).map(({ v, x }) => {
        const p = CAI.produits.find(y => y.id === v[2]), sg = v[3] === "R" ? -1 : 1;
        if (x) { const quoi = v[3] === "D" ? (v[13] || "Article divers") + " (divers)" : v[3] === "P" ? "Caution prise" : (p ? p.nom : "?") + (v[3] === "C" ? " · coupe" : isArt(p) ? "" : " · bouteille");
          return [T(rowByIso(v[1]) ? rowByIso(v[1]).label : v[1]), T(v[9] || ""), T(quoi), T(isCau(v) ? "" : v[4] === "B" ? "bar" : "à emporter"), { v: Math.round(x.q * 100) / 100, s: "dec" }, { v: v[6] / 100, s: "eur" }, { v: x.m / 100, s: "eur" }, T(modeTxt(x.mode) + " (partagé)"), T(v[7] || "")]; }
        if (v[3] === "T") return [T(rowByIso(v[1]) ? rowByIso(v[1]).label : v[1]), T(v[9] || ""), T((v[13] || "Paiement partagé") + " — " + eurIn(v[6]).replace(".", ",") + " € en " + (v[10] === "C" ? "carte" : "espèces")), T(""), T(""), T(""), T(""), T("partagé"), T(v[7] || "")];
        const quoi = v[3] === "D" ? (v[13] || "Article divers") + " (divers)" : v[3] === "P" ? "Caution prise" : v[3] === "R" ? "Caution rendue" : (p ? p.nom : "?") + (v[3] === "C" ? " · coupe" : isArt(p) ? "" : " · bouteille");
        return [T(rowByIso(v[1]) ? rowByIso(v[1]).label : v[1]), T(v[9] || ""), T(quoi), T(isCau(v) ? "" : v[4] === "B" ? "bar" : "à emporter"), { v: sg * v[5], s: "int" }, { v: v[6] / 100, s: "eur" }, { v: sg * v[5] * v[6] / 100, s: "eur" }, T(v[10] === "C" ? "carte" : v[10] === "E" ? "espèces" : ""), T(v[7] || "")];
      })) },
    { name: "Compteur", widths: [28, 20, 13, 18, 24, 14, 13], rows: rk },
    { name: "Cautions", widths: [28, 15, 16, 22, 22, 30, 24], rows: rq.concat([[{ v: "TOTAL", s: "tot" }, { v: totQ.nP, s: "totInt" }, { v: totQ.nR, s: "totInt" }, { v: totQ.E / 100, s: "totEur" }, { v: totQ.C / 100, s: "totEur" }, { v: (totQ.E + totQ.C) / 100, s: "totEur" }, { v: totQ.nP - totQ.nR, s: "totInt" }]]) },
    { name: "Vendu (stock)", widths: [28].concat(P2.map(() => 14), [11]), rows: rv },
    { name: "Stock", widths: [28].concat(P2.map(() => 14), [22]), rows: rs }
  ]);
  saveFile(buildTableXlsx(sheets), "Caisse_" + fileName(PER().libelle) + ".xlsx");
}

// ===================== Compteur de ventes (sans encaissement) =====================
// Toucher l'article ouvre un pavé numérique : saisir la quantité, puis Valider.
function venPrix(p, fmt, lieu) { return fmt === "C" ? p.coupe : isArt(p) || lieu !== "E" ? p.prix : p.emp; }
function venHTML(iso, ro) {
  const va = venAgg(iso), adm = role() === "admin", dis = ro ? " disabled" : "", SJ = stockJour(iso);
  // Tuiles regroupées : Coupes / Bouteilles / Capsules (articles à l'unité)
  const tile = (p, fmt) => {
    const pr = venPrix(p, fmt, VLIEU), x = va.p[p.id] || {}, n = fmt === "C" ? x.cB : VLIEU === "B" ? x.bB : x.bE;
    return "<button class='vt' data-vt='" + p.id + "|" + fmt + "'" + dis + (pr ? "" : " style='opacity:.5'") + ">" + (n ? "<span class='vn'>" + n + "</span>" : "") +
      "<b>" + escH(p.nom) + "</b><small>" + (fmt === "C" ? "Coupe" : isArt(p) ? "À l'unité" : "Bouteille 75 cl") + "</small>" +
      (pr ? "<span class='vp'>" + eur(pr) + "</span>" : "<small style='margin-top:auto'>Prix à définir</small>") +
      (SJ[p.id] ? "<small class='vs'" + (SJ[p.id].restant <= 0 ? " style='color:var(--warn)'" : "") + ">Stock " + fmtEq(SJ[p.id].restant) + (isArt(p) ? "" : " btl") + "</small>" : "") + "</button>";
  };
  const vins = CAI.produits.filter(p => !isArt(p)), arts = CAI.produits.filter(isArt);
  // en paysage : 5 colonnes = coupes (2) + bouteilles (2) + capsules (1)
  const groupes = (VLIEU === "B" ? [["Coupes", vins.map(p => tile(p, "C")), 2]] : [])
    .concat([[VLIEU === "B" ? "Bouteilles 75 cl" : "Bouteilles 75 cl à emporter", vins.map(p => tile(p, "B")), 2], ["Capsules", arts.map(p => tile(p, "B")).concat([
      "<button class='vt' data-vdiv" + dis + ">" + (va.div.n ? "<span class='vn'>" + va.div.n + "</span>" : "") + "<b>Article divers</b><small>Coffret…</small><span class='vp' style='font-size:16px'>Prix à saisir</span></button>"]), 1]])
    .filter(g => g[1].length);
  const tilesHTML = "<div class='vgroups'>" + groupes.map(g => "<div class='vgrp' style='--span:" + g[2] + "'><div class='vgrid'>" + g[1].join("") + "</div></div>").join("") + "</div>";
  const mine = (CAI.ventes || []).filter(v => v[1] === iso && (v[8] || adm)), jour = (CAI.ventes || []).filter(v => v[1] === iso);
  const last = mine[mine.length - 1], P = id => CAI.produits.find(p => p.id === id) || { nom: "?" };
  const lbl = v => v[3] === "T" ? "Paiement partagé : " + eur(v[6]) + " en " + (v[10] === "C" ? "carte" : "espèces") + " <small style='color:var(--mut)'>(" + escH(v[13] || "") + ")</small>" : v[3] === "D" ? v[5] + " × " + escH(v[13] || "Article divers") + (v[4] === "B" ? " · bar" : " · à emporter") : isCau(v) ? v[5] + " caution" + (v[5] > 1 ? "s" : "") + " " + (v[3] === "P" ? "prise" : "rendue") + (v[5] > 1 ? "s" : "") + " · " + (v[10] === "C" ? "CB" : "espèces")
    : artById(v[2]) ? v[5] + " × " + escH(P(v[2]).nom) + (v[4] === "B" ? " · bar" : " · à emporter")
    : v[5] + " " + (v[3] === "C" ? "coupe" : "btl") + (v[5] > 1 ? "s" : "") + " " + escH(P(v[2]).nom) + (v[3] === "B" ? (v[4] === "B" ? " · bar" : " · à emporter") : "") + (v[10] ? " · " + (v[10] === "C" ? "carte" : "espèces") : "");
  const sgn = v => v[3] === "R" ? "−" : "+", c = va.cau, cpr = CAI.caution;
  // Journal : un panier à paiement partagé forme un bloc ; chaque article y apparaît en deux lignes (part espèces, part carte)
  const GP = partGroups(jour), PP = {}; for (const k in GP) PP[k] = partParts(GP[k]);
  const splitLbl = x => { const w = x.v.slice(); w[5] = fmtQ(x.q); w[10] = isCau(w) ? x.mode : null; return (isCau(w) ? "+" : "") + lbl(w) + (isCau(w) ? "" : " · " + modeTxt(x.mode)); };
  const delBtn = v => ro || !(v[8] || adm) ? "" : "<button class='clr' data-vdel='" + v[0] + "'>×</button>";
  const jourHTML = () => { const vu = new Set(); return jour.slice().reverse().map(v => {
    const g = v[14] && PP[v[14]];
    if (!g) return "<div class='li'><span>" + v[9] + " · " + (isCau(v) ? sgn(v) : "") + lbl(v) + (!v[8] ? " <small>(" + escH(v[7]) + ")</small>" : "") + "</span><b>" + eur(v[5] * v[6]) + "</b>" + delBtn(v) + "</div>";
    if (vu.has(v[14])) return ""; vu.add(v[14]);
    return "<div class='li vgp'><span>" + g.t[9] + " · <b>Paiement partagé</b> <small style='color:var(--mut)'>" + eur(g.e) + " espèces + " + eur(g.c) + " carte</small>" + (!g.t[8] ? " <small>(" + escH(g.t[7]) + ")</small>" : "") + "</span><b>" + eur(g.tot) + "</b>" + delBtn(g.t) + "</div>" +
      g.lignes.map(x => "<div class='li vsub'><span>" + splitLbl(x) + "</span><b>" + eur(x.m) + "</b></div>").join("");
  }).join(""); };
  const lastP = last && last[14] && PP[last[14]];
  const cauCard = "<div class='card cai'><div class='ch'><b>Caution verres</b><small style='color:var(--mut)'>" + (cpr ? eur(cpr) + " par verre" : "montant à définir") + "</small></div>" +
    "<div class='vgrid' style='margin-top:4px'>" + [["P", "Caution prise", c.nP], ["R", "Caution rendue", c.nR]].map(([k, t, n]) =>
      "<button class='vt' data-vc='" + k + "'" + dis + (cpr ? "" : " style='opacity:.5'") + ">" + (n ? "<span class='vn'>" + n + "</span>" : "") + "<b>" + t + "</b><small>espèces ou CB</small><span class='vp'>" + (k === "R" ? "−" : "+") + (cpr ? eur(cpr) : "?") + "</span></button>").join("") + "</div>" +
    "<div class='li' style='margin-top:8px'><span>Verres en circulation</span><b>" + c.circ + "</b></div></div>";
  const rows = CAI.produits.filter(p => va.p[p.id]).map(p => { const x = va.p[p.id];
    return "<tr><td>" + escH(p.nom) + "</td><td>" + (x.cB || "") + "</td><td>" + (x.bB || "") + "</td><td>" + (x.bE || "") + "</td><td>" + eur(x.m) + "</td></tr>"; }).join("");
  const auj = isoOf(NOW());
  return (iso !== auj && rowByIso(auj) ? "<div class='note' style='display:flex;justify-content:space-between;align-items:center;gap:10px'><span>Attention : tu saisis sur le <b>" + escH(rowByIso(iso).label) + "</b>, pas aujourd'hui.</span><button class='lnk' data-vauj>Aujourd'hui</button></div>" : "") +
    (ro ? "<div class='note'>Journée validée : ventes verrouillées." + (adm ? " Rouvre-la depuis « Comptage du soir »." : "") + "</div>" : "") +
    "<div class='vlay'><div class='vmain'>" +
    "<div class='card cai'><div class='lieu'><button data-vl='B' class='" + (VLIEU === "B" ? "on" : "") + "'>Bar</button><button data-vl='E' class='" + (VLIEU === "E" ? "on" : "") + "'>À emporter</button></div>" +
    tilesHTML + "</div></div><div class='vside'>" + panHTML(ro) +
    "<div class='card cai'><div class='li' style='border:0'><span id='vlast'>" + (lastP ? "<b>Paiement partagé</b> · " + eur(lastP.tot) + " <small style='color:var(--mut)'>(" + eur(lastP.e) + " espèces + " + eur(lastP.c) + " carte)</small>" : last ? "<b>" + sgn(last) + lbl(last) + "</b> · " + eur(last[5] * last[6]) : "<span style='color:var(--mut)'>Touche un article, saisis la quantité, valide.</span>") + "</span>" +
      (last && !ro ? "<button class='lnk' data-vun='" + last[0] + "'>Annuler</button>" : "") + "</div></div>" + cauCard +
    "<div class='card cai'><div class='ch'><b>Ventes du jour</b><b>" + eur(va.m + c.P - c.R) + "</b></div>" +
      "<div class='li'><span>Bar</span><b>" + eur(va.mB) + "</b></div><div class='li'><span>À emporter</span><b>" + eur(va.mE) + "</b></div>" +
      "<div class='li'><span>Réglé en espèces <small style='color:var(--mut)'>(cautions comprises)</small></span><b>" + eur(va.reg.E) + "</b></div><div class='li'><span>Réglé par carte</span><b>" + eur(va.reg.C) + "</b></div>" +
      (va.reg.X ? "<div class='li' style='color:var(--mut)'><span>Règlement non précisé</span><b>" + eur(va.reg.X) + "</b></div>" : "") +
      (va.div.n ? "<div class='li'><span>Articles divers <small style='color:var(--mut)'>(" + [...new Set(Object.keys(va.div.l).map(k => k.split("|")[0]))].map(escH).join(", ") + ")</small></span><b>" + eur(va.div.m) + "</b></div>" : "") +
      (c.nP || c.nR ? "<div class='li'><span>Verres non rendus <small style='color:var(--mut)'>(" + c.nP + " cautions prises, " + c.nR + " rendues)</small></span><b>" + eur(c.P - c.R) + "</b></div>" : "") +
      (rows ? "<div style='overflow-x:auto;margin-top:6px'><table class='stk'><tr><th></th><th>Coupes</th><th>Bar</th><th>Emp.</th><th>Montant</th></tr>" + rows + "</table></div>" : "") + "</div>" +
    offStatusHTML() +
    (jour.length ? "<details class='card cai fold' id='vlist'" + (VOPEN.vlist ? " open" : "") + "><summary><b>Journal des saisies du jour</b><small>" + jour.length + " saisie" + (jour.length > 1 ? "s" : "") + "</small></summary>" +
      "<div style='font-size:12px;color:var(--mut);margin-bottom:4px'>Toutes les saisies, la plus récente en haut. Journal complet de l'événement : export Excel (Comptage du soir), feuille « Journal ».</div>" +
      jourHTML() + "</details>" : "") +
    (adm ? "<details class='card cai fold' id='vtarifs'" + (VOPEN.vtarifs ? " open" : "") + "><summary><b>Tarifs de cet événement</b><small>admin</small></summary>" +
      "<div style='font-size:13px;color:var(--mut)'>Prix en €. Bouteille bar vide = prix général du produit ; bouteille à emporter vide = prix bar. " + COUPES + " coupes par bouteille.</div>" +
      "<div class='li' style='font-size:12px;color:var(--mut)'><span style='flex:1'></span><span class='tcol'>Btl bar</span><span class='tcol'>Btl emp.</span><span class='tcol'>Coupe</span></div>" +
      CAI.produits.map(p => "<div class='li' data-tp='" + p.id + "'><span style='flex:1;min-width:0'>" + escH(p.nom) + "</span>" +
        "<input class='tcol' data-tarif='btl' inputmode='decimal' placeholder='" + eurIn(p.prix_gen) + "' value='" + eurIn(p.prix_evt) + "'>" +
        (isArt(p) ? "<span class='tcol' style='font-size:12px;color:var(--mut);text-align:center'>à l'unité</span><span class='tcol'></span></div>" :
        "<input class='tcol' data-tarif='emp' inputmode='decimal' placeholder='" + eurIn(p.prix_evt || p.prix_gen) + "' value='" + eurIn(p.emp_evt) + "'>" +
        "<input class='tcol' data-tarif='coupe' inputmode='decimal' placeholder='—' value='" + eurIn(p.coupe) + "'></div>")).join("") +
      "<div class='li'><span style='flex:1'>Caution par verre</span><input class='tcol' data-tarif='caution' inputmode='decimal' placeholder='—' value='" + eurIn(CAI.caution) + "'></div>" +
      "<button class='lnk' data-tsave style='margin-top:8px'>Enregistrer les tarifs</button></details>" : "") + "</div></div>";
}
// Pavé numérique de quantité (0 à 9, effacer, retour arrière), puis enregistrement.
// o = { titre, prix, signe, modes (choix espèces / CB), envoi(q, mode) → promesse de la ligne enregistrée, tuile }
function venPad(o) {
  if (vBusy) return;
  let q = "", mode = "E";
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];
  confirmBox("<div style='font-size:16px;color:var(--mut)'>" + o.titre + " · " + eur(o.prix) + "</div>" +
    (o.modes ? "<div class='sg' id='vpm' style='justify-content:center;margin-top:8px'><button data-m='E' class='on'>Espèces</button><button data-m='C'>CB</button></div>" : "") +
    "<div class='pad-q' id='vpq'>0</div><div id='vpt' style='font-size:16px;color:var(--mut);min-height:22px'></div>" +
    "<div class='pad'>" + keys.map(k => "<button data-k='" + k + "'" + (k === "C" || k === "⌫" ? " class='pk2'" : "") + ">" + k + "</button>").join("") + "</div>", () => {}, "Valider");
  const show = () => { $("vpq").textContent = q || "0"; $("vpt").textContent = q ? q + " × " + eur(o.prix) + " = " + (o.signe || "") + eur(+q * o.prix) + (o.modes ? " · " + (mode === "C" ? "CB" : "espèces") : "") : ""; $("myes").disabled = !q; };
  const key = k => { if (k === "C") q = ""; else if (k === "⌫") q = q.slice(0, -1); else if (q.length < 3 && !(q === "" && k === "0")) q += k; if (+q > 500) q = "500"; show(); };
  $("mtxt").onclick = e => {
    const m = e.target.closest("[data-m]"); if (m) { mode = m.dataset.m; $("vpm").querySelectorAll("button").forEach(b => b.classList.toggle("on", b === m)); return show(); }
    const b = e.target.closest("[data-k]"); if (b) key(b.dataset.k); };
  const kb = e => { if ($("modal").classList.contains("hide")) return document.removeEventListener("keydown", kb);
    if (/^[0-9]$/.test(e.key)) key(e.key); else if (e.key === "Backspace") key("⌫"); else if (e.key === "Enter" && q) { e.preventDefault(); $("myes").click(); } };
  document.addEventListener("keydown", kb);
  const close = () => { $("modal").classList.add("hide"); $("mtxt").onclick = null; $("myes").disabled = false; document.removeEventListener("keydown", kb); };
  $("mno").onclick = close;
  $("myes").onclick = () => {
    if (!q) return; const n = +q; close();
    offAdd(o.op(n, mode)); renderCaisse();
  };
  show();
}
function venClick(b) {
  const d = b.dataset, iso = CDAY;
  if (d.vl) { VLIEU = d.vl; renderCaisse(); return true; }
  if (d.vauj !== undefined) { CDAY = isoOf(NOW()); CD = null; renderCaisse(); return true; }
  if (d.vdiv !== undefined) { venDivers(b, iso); return true; }
  if (d.panx !== undefined) { PAN.splice(+d.panx, 1); panSave(); renderCaisse(); return true; }
  if (d.panvide !== undefined) { confirmBox("Vider le panier ?", () => { PAN = []; panSave(); renderCaisse(); }, "Vider"); return true; }
  if (d.panok !== undefined) { panValider(iso); return true; }
  if (d.vt) {
    const [pid, fmt] = d.vt.split("|"), p = CAI.produits.find(x => x.id === +pid);
    if (!venPrix(p, fmt, VLIEU)) { infoBox("Prix " + (fmt === "C" ? "de la coupe" : "de la bouteille") + " non défini pour « " + escH(p.nom) + " ».<br><span style='font-size:15px;color:var(--mut)'>" + (role() === "admin" ? "Renseigne-le dans « Tarifs de cet événement », en bas." : "Demande à l'administrateur de le renseigner.") + "</span>", true); return true; }
    venVente(p, fmt, iso);
    return true;
  }
  if (d.vc) {
    if (!CAI.caution) { infoBox("Montant de la caution non défini.<br><span style='font-size:15px;color:var(--mut)'>" + (role() === "admin" ? "Renseigne-le dans « Tarifs de cet événement », en bas." : "Demande à l'administrateur de le renseigner.") + "</span>", true); return true; }
    venPad({ titre: d.vc === "P" ? "Caution prise" : "Caution rendue", prix: CAI.caution, signe: d.vc === "R" ? "−" : "", modes: true, tuile: b,
      op: (n, mode) => ({ fn: "ptg_caution_add", args: { p_iso: iso, p_sens: d.vc, p_mode: mode, p_qte: n, p_prix: CAI.caution } }) });
    return true;
  }
  if (d.vun || d.vdel) {
    const raw = d.vun || d.vdel, id = /^\d+$/.test(raw) ? +raw : raw, v = CAI.ventes.find(x => x[0] === id); if (!v) return true;
    const go = () => { offDel(v); renderCaisse(); };
    const G = v[14] ? CAI.ventes.filter(x => x[14] === v[14]) : null, gp = G && partParts(G);
    if (gp) return confirmBox("Annuler tout le panier à paiement partagé ?<br><b>" + eur(gp.tot) + "</b> · " + eur(gp.e) + " espèces + " + eur(gp.c) + " carte<br><span style='font-size:15px;color:var(--mut)'>Les articles et la répartition sont annulés ensemble.</span>", go, "Annuler le panier"), true;
    if (d.vun) go(); else confirmBox("Annuler cette saisie ?<br><b>" + v[5] + " × " + (isCau(v) ? "caution " + (v[3] === "P" ? "prise" : "rendue") : (v[3] === "D" ? escH(v[13] || "Article divers") : escH((CAI.produits.find(p => p.id === v[2]) || {}).nom || "?"))) + "</b> · " + eur(v[5] * v[6]), go, "Annuler la saisie");
    return true;
  }
  if (d.tsave !== undefined) {
    const rows = [...$("caisse").querySelectorAll("[data-tp]")], val = (r, k) => { const i = r.querySelector("[data-tarif='" + k + "']"), t = i ? i.value.trim() : ""; return t ? parseEur(t) : null; };
    const ct = $("caisse").querySelector("[data-tarif='caution']").value.trim();
    Promise.all(rows.map(r => rpc("ptg_prix_save", { p_evt: EVT, p_pid: +r.dataset.tp, p_btl: val(r, "btl"), p_coupe: val(r, "coupe"), p_emp: val(r, "emp") }))
      .concat([rpc("ptg_caution_save", { p_evt: EVT, p_cts: ct ? parseEur(ct) : null })]))
      .then(() => { infoBox("Tarifs enregistrés pour « " + escH(PER().libelle) + " »."); return loadCaisse(true); })
      .catch(e => infoBox(escH(explain(e)), true));
    return true;
  }
  return false;
}

// Stock du matin : cartons complets × bouteilles par carton + bouteilles hors carton (frigos…)
function stockDebut(pid) {
  const p = CAI.produits.find(x => x.id === pid), st = CD.d.stock[pid], e = stockJour(CD.iso)[pid];
  const t0 = st.ct || +ls.get("ptg-carton") || 6, ex = e ? e.expo : 0, cur = e ? Math.max(0, e.debut - ex) : 0; // à compter hors expo
  const inp = (id, lab, v) => "<label style='display:flex;justify-content:space-between;align-items:center;gap:12px;margin:10px 0'><span>" + lab + "</span><input id='" + id + "' inputmode='numeric' value='" + (v == null || v === "" ? "" : v) + "' placeholder='0' style='width:96px;font:inherit;font-size:22px;text-align:center;padding:8px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'></label>";
  confirmBox("<b>Stock du matin · " + escH(p.nom) + "</b>" +
    "<div style='font-size:14px;color:var(--mut)'>À compter (frigos + cartons), d'après la veille : " + fmtEq(cur) + " btl" + (ex ? " · + " + fmtEq(ex) + " en expo, ajoutées automatiquement" : "") + (stHas(st.debut) ? " · comptage saisi : " + fmtEq(+st.debut) : "") + "</div>" +
    inp("skc", "Cartons complets", st.dc != null ? st.dc : Math.floor(cur / t0)) +
    inp("skb", "Bouteilles hors carton <small style='color:var(--mut)'>(frigos…)</small>", st.dc != null ? st.db : Math.round(cur - Math.floor(cur / t0) * t0)) +
    inp("skt", "Bouteilles par carton", t0) +
    "<div id='skr' style='font-size:20px;font-weight:700;margin-top:6px'></div>" +
    (stHas(st.debut) ? "<button class='lnk' id='skreset' style='margin-top:8px'>Reprendre le stock calculé (" + fmtEq(stockJour(CD.iso)[pid] ? (() => { const s0 = st.debut; st.debut = ""; const v = stockJour(CD.iso)[pid].debut; st.debut = s0; return v; })() : 0) + " btl)</button>" : ""), () => {
      const v = id => Math.max(0, parseInt($(id).value) || 0), c = v("skc"), b = v("skb"), t = v("skt") || 6;
      st.dc = c; st.db = b; st.ct = t; st.debut = c * t + b; ls.set("ptg-carton", String(t));
      const i = $("caisse").querySelector("[data-stkd='" + pid + "']"); if (i) i.value = st.debut;
      CD.d.stock[pid] = st; caiSave(); renderCaisse();
    }, "Valider");
  const show = () => { const v = id => Math.max(0, parseInt($(id).value) || 0), t = v("skt") || 6; $("skr").textContent = v("skc") + " × " + t + " + " + v("skb") + " = " + (v("skc") * t + v("skb")) + " bouteilles"; };
  $("mtxt").oninput = show; show();
  const rs = $("skreset"); if (rs) rs.onclick = () => { $("modal").classList.add("hide"); $("mtxt").oninput = null; delete st.dc; delete st.db; st.debut = ""; CD.d.stock[pid] = st; caiSave(); renderCaisse(); }; setTimeout(() => { const i = $("skc"); i.focus(); i.select(); }, 50);
  const off = () => { $("mtxt").oninput = null; }; $("myes").addEventListener("click", off, { once: true }); $("mno").addEventListener("click", off, { once: true });
}

// ===================== Hors ligne : file d'attente, copie locale, sauvegarde, synchro =====================
// Chaque saisie est d'abord enregistrée sur l'appareil (localStorage + copie IndexedDB), puis envoyée à la base.
// Une saisie porte un identifiant unique (cid) : la rejouer ne l'enregistre jamais deux fois.
// File OFF.q : { k: "add", fn, evt, cid, args } | { k: "del", evt, id } | { k: "save", evt, iso, data, cloture }
const OFF = { q: [], rej: [], busy: false, ok: 0 };
function offGet(k) { try { return JSON.parse(ls.get(k) || "null"); } catch (e) { return null; } }
function offPut(k, v) { ls.set(k, JSON.stringify(v)); idbPut(k, v); }
const uuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
  "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
// Copie de secours dans IndexedDB (résiste mieux au nettoyage du navigateur que localStorage seul)
let IDB = null;
function idbOpen() {
  if (IDB || !window.indexedDB) return IDB;
  IDB = new Promise(res => { try { const r = indexedDB.open("ptg-sauvegarde", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } });
  return IDB;
}
function idbPut(k, v) { const o = idbOpen(); if (o) o.then(db => { if (db) try { db.transaction("kv", "readwrite").objectStore("kv").put(JSON.parse(JSON.stringify(v)), k); } catch (e) {} }); }
function idbGet(k) { const o = idbOpen(); return o ? o.then(db => db ? new Promise(res => { try { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } }) : null) : Promise.resolve(null); }
function offPersist() { offPut("ptg-q", OFF.q); offPut("ptg-rej", OFF.rej); }
function offSnap() { if (CAI && CAI.evt) offPut("ptg-cai-" + CAI.evt, CAI); }
function offRowFrom(op) {
  const a = op.args, now = new Date(), hh = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  return op.fn === "ptg_caution_add"
    ? [op.cid, a.p_iso, null, a.p_sens, "B", a.p_qte, a.p_prix, WHO ? WHO.nom : "", true, hh, a.p_mode, op.cid, 1, null, a.p_grp || null]
    : [op.cid, a.p_iso, a.p_pid, a.p_fmt, a.p_lieu, a.p_qte, a.p_prix, WHO ? WHO.nom : "", true, hh, a.p_mode || null, op.cid, 1, a.p_libelle || null, a.p_grp || null];
}
// Recolle les saisies pas encore envoyées sur les données reçues de la base
function offMerge() {
  if (!CAI) return;
  const mine = OFF.q.filter(o => o.evt === CAI.evt), have = new Set(CAI.ventes.map(v => v[11]).filter(Boolean));
  const del = new Set(mine.filter(o => o.k === "del").map(o => o.id));
  CAI.ventes = CAI.ventes.filter(v => !del.has(v[0]));
  for (const o of mine) {
    if (o.k === "add" && !have.has(o.cid)) { CAI.ventes.push(o.row || offRowFrom(o)); have.add(o.cid); }
    if (o.k === "save") CAI.jours[o.iso] = { iso: o.iso, data: JSON.parse(JSON.stringify(o.data)), cloture: o.cloture, par: WHO ? WHO.nom : "", maj: o.at };
  }
}
function offAdd(o) {
  const op = { k: "add", fn: o.fn, evt: EVT, cid: uuid(), args: Object.assign({ p_evt: EVT }, o.args), at: new Date().toISOString() };
  op.args.p_cid = op.cid; op.args.p_at = op.at; op.row = offRowFrom(op);
  OFF.q.push(op); CAI.ventes.push(op.row); offPersist(); offSnap(); offFlush();
}
function offDel(v) {
  // panier à paiement partagé : toutes ses lignes partent ensemble (la base annule tout le panier à partir d'une seule)
  const rows = v[14] ? CAI.ventes.filter(x => x[14] === v[14]) : [v]; let envoye = false;
  CAI.ventes = CAI.ventes.filter(x => !rows.includes(x));
  for (const r of rows) {
    if (r[12]) { // pas encore envoyée : on la retire simplement de la file
      const i = OFF.q.findIndex(o => o.k === "add" && o.cid === r[11]);
      if (i >= 0 && !(OFF.busy && i === 0)) OFF.q.splice(i, 1); else OFF.q.push({ k: "del", evt: EVT, cid: r[11] }); // en cours d'envoi : annulée après
    } else if (!envoye) { OFF.q.push({ k: "del", evt: EVT, id: r[0] }); envoye = true; }
  }
  offPersist(); offSnap(); offFlush();
}
function offSave(iso, data, cloture) {
  OFF.q = OFF.q.filter(o => !(o.k === "save" && o.evt === EVT && o.iso === iso));
  OFF.q.push({ k: "save", evt: EVT, iso, data: JSON.parse(JSON.stringify(data)), cloture, at: new Date().toISOString() });
  offPersist(); offSnap(); offFlush();
}
// Envoie la file dans l'ordre. Réseau absent : on s'arrête et on réessaie plus tard. Refus de la base : mis de côté (rejets).
async function offFlush(manuel) {
  if (OFF.busy || !CODE) return; if (!OFF.q.length) { if (manuel) offStatus(); return; }
  OFF.busy = true; offStatus();
  let net = false;
  while (OFF.q.length) {
    const o = OFF.q[0];
    try {
      if (o.k === "add") {
        const row = await rpc(o.fn, o.args);
        const still = OFF.q[0] === o; if (still) OFF.q.shift();
        const c = CAI && CAI.evt === o.evt ? CAI : null;
        if (c) { const i = c.ventes.findIndex(v => v[11] === o.cid); if (i >= 0) c.ventes[i] = row; }
        const late = OFF.q.findIndex(x => x.k === "del" && x.cid === o.cid); // annulée pendant l'envoi
        if (late >= 0) { OFF.q[late] = { k: "del", evt: o.evt, id: row[0] }; if (c) c.ventes = c.ventes.filter(v => v[0] !== row[0]); }
      } else if (o.k === "del") {
        if (o.id != null) await rpc("ptg_vente_annuler", { p_evt: o.evt, p_id: o.id });
        OFF.q.shift();
      } else if (o.k === "save") {
        await rpc("ptg_caisse_save", { p_evt: o.evt, p_iso: o.iso, p_data: o.data, p_cloture: o.cloture });
        OFF.q.shift();
      } else OFF.q.shift();
    } catch (e) {
      if (e.net || e.timeout) { net = true; break; }
      if (e.badCode) break;
      OFF.q.shift(); OFF.rej.push(Object.assign({ erreur: explain(e), le: new Date().toISOString() }, o));
      if (CAI && o.k === "add") CAI.ventes = CAI.ventes.filter(v => v[11] !== o.cid);
    }
    offPersist();
  }
  OFF.busy = false; offPersist(); offSnap();
  if (!net) OFF.ok = Date.now();
  setSync(net ? "local" : "ok", net ? "Hors ligne — " + OFF.q.length + " saisie(s) sur l'appareil" : "Caisse synchronisée");
  if (view === "caisse") { const a = document.activeElement; if (!($("caisse").contains(a) && a.tagName === "INPUT")) renderCaisse(); else offStatus(); }
  if (OFF.rej.length && !OFF.rejVu) { OFF.rejVu = true; infoBox("<b>" + OFF.rej.length + " saisie(s) refusée(s) par la base</b> pendant la synchro (ex. journée déjà validée).<br><span style='font-size:15px;color:var(--mut)'>Détail dans Caisse → Compteur → Synchronisation.</span>", true); }
}
function offStatusHTML() {
  const n = OFF.q.length, off = navigator.onLine === false;
  return "<div class='card cai' id='vsync'><div class='ch'><b>Synchronisation</b><small style='color:" + (n ? "var(--warn)" : "var(--acc)") + "'>" +
    (OFF.busy ? "envoi en cours…" : n ? n + " saisie" + (n > 1 ? "s" : "") + " sur l'appareil" + (off ? " · hors ligne" : "") : "tout est envoyé") + "</small></div>" +
    "<div style='font-size:13px;color:var(--mut)'>" + (OFF.ok ? "Dernière synchro : " + hm(new Date(OFF.ok)) + ". " : "") + "Les saisies sont gardées sur cet appareil (avec copie de secours) et envoyées dès que le réseau revient.</div>" +
    (OFF.rej.length ? "<div class='note' style='margin:8px 0'><b>" + OFF.rej.length + " saisie(s) refusée(s)</b>" + OFF.rej.map((r, i) => rejHTML(r, i)).join("") + "<button class='lnk' data-offrej style='margin-top:6px'>Effacer la liste</button></div>" : "") +
    "<div class='li' style='border:0;gap:12px;flex-wrap:wrap'><button class='lnk' data-offsync>Synchroniser</button><button class='lnk' data-offdl>Télécharger une sauvegarde</button><label class='lnk' style='cursor:pointer'>Restaurer<input type='file' accept='.json,application/json' data-offup hidden></label></div></div>";
}
// Détail d'une saisie refusée, avec « Reporter au jour de la saisie » et « Renvoyer » (après réouverture de la journée)
const jm = iso => iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "";
function rejHTML(r, i) {
  if (r.k !== "add") return "<div style='margin-top:6px;font-size:14px'>" + (r.k === "del" ? "Annulation" : "Comptage du " + jm(r.iso)) + " — " + escH(r.erreur) + "</div>";
  const a = r.args, cau = r.fn === "ptg_caution_add", p = cau ? null : ((CAI && CAI.produits) || []).find(x => x.id === a.p_pid);
  const quoi = a.p_fmt === "T" ? "Paiement partagé : " + eur(a.p_prix) + " en " + (a.p_mode === "C" ? "carte" : "espèces") : a.p_fmt === "D" ? a.p_qte + " × " + escH(a.p_libelle || "Article divers") + (a.p_lieu === "B" ? " · bar" : " · à emporter") : cau ? a.p_qte + " caution(s) " + (a.p_sens === "P" ? "prise(s)" : "rendue(s)") + " · " + (a.p_mode === "C" ? "CB" : "espèces")
    : a.p_qte + " " + (a.p_fmt === "C" ? "coupe(s)" : isArt(p) ? "×" : "btl") + " " + escH(p ? p.nom : "?") + (a.p_fmt === "B" ? (a.p_lieu === "B" ? " · bar" : " · à emporter") : "");
  const dl = new Date(r.at), jour = isoOf(dl), h = String(dl.getHours()).padStart(2, "0") + ":" + String(dl.getMinutes()).padStart(2, "0");
  return "<div style='margin-top:8px;font-size:14px;line-height:1.4'>Jour <b>" + jm(a.p_iso) + "</b> · " + quoi + " · " + eur(a.p_qte * (a.p_prix || 0)) +
    "<br><span style='color:var(--mut)'>saisie le " + jm(jour) + " à " + h + (r.row ? " par " + escH(r.row[7]) : "") + " — " + escH(r.erreur) + "</span><br>" +
    (jour !== a.p_iso && rowByIso(jour) ? "<button class='lnk' data-rejmv='" + i + "|" + jour + "'>Reporter au " + jm(jour) + "</button> " : "") +
    "<button class='lnk' data-rejmv='" + i + "|" + a.p_iso + "'>Renvoyer sur le " + jm(a.p_iso) + "</button></div>";
}
function rejMove(i, iso) {
  const r = OFF.rej[i]; if (!r || r.k !== "add") return;
  const op = JSON.parse(JSON.stringify(r)); delete op.erreur; delete op.le;
  op.args.p_iso = iso; if (op.row) { op.row[1] = iso; op.row[12] = 1; }
  OFF.rej.splice(i, 1); OFF.q.push(op); OFF.rejVu = false; offPersist();
  if (CAI && CAI.evt === op.evt) { offMerge(); offSnap(); }
  renderCaisse(); offFlush(true);
}
function offStatus() { const c = $("vsync"); if (c) c.outerHTML = offStatusHTML(); }
// Sauvegarde fichier : file d'attente, rejets et copies locales de la caisse
function offBackup() {
  const caisses = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^ptg-cai-/.test(k)) caisses[k] = offGet(k); }
  const b = { app: "Planning Événements", type: "sauvegarde-caisse", le: new Date().toISOString(), par: WHO && WHO.nom, file: OFF.q, rejets: OFF.rej, caisses };
  const d = new Date(), f = "sauvegarde-caisse-" + isoOf(d) + "-" + String(d.getHours()).padStart(2, "0") + "h" + String(d.getMinutes()).padStart(2, "0") + ".json";
  saveFile(new Blob([JSON.stringify(b)], { type: "application/json" }), f);
}
function offRestore(file) {
  const r = new FileReader();
  r.onload = () => {
    let b; try { b = JSON.parse(r.result); } catch (e) { return infoBox("Fichier de sauvegarde illisible.", true); }
    if (!b || b.type !== "sauvegarde-caisse" || !Array.isArray(b.file)) return infoBox("Ce fichier n'est pas une sauvegarde de caisse.", true);
    const have = new Set(OFF.q.map(o => o.cid).filter(Boolean)); let n = 0;
    // on ne rejoue que les ventes / cautions (sans risque de doublon) et les comptages de jours inconnus de cet appareil
    for (const o of b.file) {
      const ok = o.k === "add" ? !have.has(o.cid) : o.k === "save" ? !(CAI && CAI.evt === o.evt && CAI.jours[o.iso]) && !OFF.q.some(x => x.k === "save" && x.evt === o.evt && x.iso === o.iso) : false;
      if (ok) { OFF.q.push(o); n++; }
    }
    offPersist(); if (CAI) { offMerge(); offSnap(); }
    infoBox(n + " saisie(s) restaurée(s) depuis la sauvegarde du " + escH(new Date(b.le).toLocaleString("fr-FR")) + ".<br><span style='font-size:15px;color:var(--mut)'>Elles seront envoyées à la synchro. Une saisie déjà présente dans la base n'est jamais comptée deux fois.</span>");
    renderCaisse(); offFlush(true);
  };
  r.readAsText(file);
}
function offInit() {
  OFF.q = offGet("ptg-q") || []; OFF.rej = offGet("ptg-rej") || [];
  // localStorage vidé par le navigateur ? On reprend la copie IndexedDB
  if (!OFF.q.length) idbGet("ptg-q").then(q => { if (Array.isArray(q) && q.length && !OFF.q.length) { OFF.q = q; ls.set("ptg-q", JSON.stringify(q)); if (CAI) { offMerge(); renderCaisse(); } offFlush(); } });
  window.addEventListener("online", () => offFlush());
  setInterval(() => { if (OFF.q.length) offFlush(); }, 60000);
  const el = $("caisse");
  el.addEventListener("click", e => {
    const mv = e.target.closest("[data-rejmv]"); if (mv) { const [i, iso] = mv.dataset.rejmv.split("|"); return rejMove(+i, iso); }
    const b = e.target.closest("[data-offsync],[data-offdl],[data-offrej]"); if (!b) return;
    if (b.dataset.offsync !== undefined) { OFF.rejVu = false; offFlush(true).then(() => loadCaisse(true)); }
    if (b.dataset.offdl !== undefined) offBackup();
    if (b.dataset.offrej !== undefined) confirmBox("Effacer la liste des saisies refusées ?<br><span style='font-size:15px;color:var(--mut)'>Pense à télécharger une sauvegarde avant si tu veux les garder.</span>", () => { OFF.rej = []; offPersist(); offStatus(); }, "Effacer");
  });
  el.addEventListener("change", e => { if (e.target.dataset && e.target.dataset.offup !== undefined && e.target.files[0]) offRestore(e.target.files[0]); });
}


// ===================== Espèces : fond du matin, notes de frais, remise du soir, suivi =====================
const jourData = iso => CD && CD.iso === iso ? CD.d : ((CAI.jours[iso] || {}).data || null);
// Ce qui a été laissé en caisse le soir du dernier jour saisi avant `iso`
function laisseVeille(iso) {
  const avant = DAYS.filter(x => x.iso < iso).reverse();
  for (const x of avant) {
    const d = jourData(x.iso); if (!d || !(d.pieces || d.billets)) continue;
    const detail = { billets: JSON.parse(JSON.stringify((d.remise || {}).billets || {})), pieces: JSON.parse(JSON.stringify(d.pieces || {})), rouleaux: JSON.parse(JSON.stringify(d.rouleaux || {})) };
    return { iso: x.iso, detail, total: somme(detail.billets, BILLETS) + somme(detail.pieces, PIECES) + somme(detail.rouleaux, ROUV) };
  }
  return null;
}
const fondTotal = f => somme((f || {}).billets, BILLETS) + somme((f || {}).pieces, PIECES) + somme((f || {}).rouleaux, ROUV);
// Avances (frais payés par quelqu'un) et leur remboursement, sur tout l'événement
function avances() {
  const tout = [], remb = {};
  for (const x of DAYS) { const d = jourData(x.iso); if (!d) continue;
    for (const f of d.frais || []) { if (f.k === "avance") tout.push(Object.assign({ iso: x.iso }, f)); if (f.k === "remb") remb[f.ref] = x.iso; } }
  return tout.map(a => Object.assign(a, { rembIso: remb[a.id] || null }));
}
function espHTML(iso, d, ro, C) {
  const dis = ro ? " disabled" : "", lv = laisseVeille(iso), fv = d.fondV, adm = role() === "admin";
  const step = (grp, v) => { const n = +(G(d, grp)[v] || 0), lock = dis || (grp.startsWith("fondD") && fv ? " disabled" : "");
    return "<tr><td>" + (/rouleaux/.test(grp) ? rouLbl(v) : valLbl(v)) + "</td><td class='stp'><button data-st='" + grp + "|" + v + "|-1'" + lock + ">−</button><input inputmode='numeric' data-cnt='" + grp + "|" + v + "' value='" + (n || "") + "' placeholder='0'" + lock + "><button data-st='" + grp + "|" + v + "|1'" + lock + ">+</button></td><td data-sub='" + grp + "|" + v + "'></td></tr>"; };
  const grp3 = (base, sous) => "<table class='cnt'>" +
    "<tr><th colspan='3' style='text-align:left'>Billets</th></tr>" + BILLETS.map(v => step(base + "billets", v)).join("") +
    (sous ? "" : "<tr><th colspan='3' style='text-align:left'>Pièces</th></tr>" + PIECES.map(v => step(base + "pieces", v)).join("") +
    "<tr><th colspan='3' style='text-align:left'>Rouleaux</th></tr>" + ROUV.map(v => step(base + "rouleaux", v)).join("")) + "</table>";
  // 1. fond du matin
  const fond = "<div class='card cai'><div class='ch'><b>1 · Fond de caisse du matin</b><b data-tot='fondD'></b></div>" +
    "<div style='font-size:13px;color:var(--mut);margin-bottom:6px'>" + (lv ? "Prérempli avec ce qui a été laissé le " + escH(rowByIso(lv.iso).label) + " au soir : <b>" + eur(lv.total) + "</b> (toutes les pièces et rouleaux + billets laissés). Recompte et corrige si besoin." : "Premier jour : saisis le fond billet par billet.") + "</div>" +
    grp3("fondD.") +
    "<div class='li'><span>Écart avec le fond laissé la veille</span><b data-tot='fecart'></b></div>" +
    (fv ? "<div class='note' style='background:var(--acc2);color:var(--acc);margin:8px 0 0'>Fond validé par <b>" + escH(fv.par) + "</b> le " + new Date(fv.le).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + "." + (ro ? "" : " <button class='lnk' data-fdev>Recompter</button>") + "</div>"
        : (ro ? "" : "<button class='big' data-fval style='margin-top:10px'>Valider le fond (" + escH(WHO ? WHO.nom : "") + ")</button>")) + "</div>";
  // 2. notes de frais du jour + avances à rembourser
  const av = avances().filter(a => !a.rembIso), P = d.frais;
  const fr = f => f.k === "caisse" ? "payé avec la caisse" : f.k === "avance" ? "avancé par " + escH(f.par || "?") + (avances().find(a => a.id === f.id && a.rembIso) ? " · remboursé" : " · à rembourser") : "remboursement à " + escH(f.par || "?");
  const frais = "<div class='card cai'><div class='ch'><b>2 · Notes de frais</b><b data-tot='frais'></b></div>" +
    (P.length ? P.map((f, i) => "<div class='li'><span>" + escH(f.motif || "—") + (f.ticket ? " <small style='color:var(--mut)'>n° " + escH(f.ticket) + "</small>" : "") + "<br><small style='color:var(--mut)'>" + fr(f) + "</small></span><b>" + eur(f.m) + "</b>" + (ro ? "" : "<button class='clr' data-frm='" + i + "'>×</button>") + "</div>").join("") : "<div style='font-size:13px;color:var(--mut)'>Aucune note de frais ce jour.</div>") +
    (ro ? "" : "<div class='frf'><input data-fr='m' inputmode='decimal' placeholder='Montant'><input data-fr='motif' placeholder='Motif (glaçons, gobelets…)'><input data-fr='ticket' placeholder='N° de ticket'>" +
      "<select data-fr='k'><option value='caisse'>Payé avec la caisse</option><option value='avance'>Avancé par…</option></select><input data-fr='par' placeholder='Qui a payé' value='" + escH(WHO ? WHO.nom : "") + "'>" +
      "<button class='lnk' data-fadd>Ajouter</button></div>") +
    (av.length ? "<div class='ch' style='margin-top:10px'><b style='font-size:14px'>Avances à rembourser</b><b>" + eur(av.reduce((t, a) => t + a.m, 0)) + "</b></div>" +
      av.map(a => "<div class='li'><span>" + escH(a.motif || "—") + " <small style='color:var(--mut)'>· " + escH(a.par || "?") + " · " + jm(a.iso) + "</small></span><b>" + eur(a.m) + "</b>" + (ro ? "" : "<button class='lnk' data-frb='" + a.id + "'>Rembourser (caisse)</button>") + "</div>").join("") : "") + "</div>";
  // 3. remise du soir
  const remise = "<div class='card cai'><div class='ch'><b>3 · Remise du soir</b></div>" +
    "<div style='font-size:13px;color:var(--mut);margin-bottom:6px'>D'après le comptage du soir. Toutes les pièces et rouleaux restent dans le fond ; indique les billets que tu laisses.</div>" +
    "<div class='li'><span>Espèces comptées</span><b data-tot='resp'></b></div><div class='li'><span>Pièces + rouleaux (restent en caisse)</span><b data-tot='rpie'></b></div>" +
    // ventilation : billets comptés le soir − billets laissés = billets retirés
    "<table class='cnt rtab'><tr><th style='text-align:left'>Billet</th><th>Comptés</th><th>Laissés</th><th>Retirés</th><th>Montant retiré</th></tr>" +
    BILLETS.map(v => { const n = +(d.remise.billets[v] || 0);
      return "<tr><td>" + valLbl(v) + "</td><td>" + (+d.billets[v] || 0) + "</td><td class='stp'><button data-st='remise.billets|" + v + "|-1'" + dis + ">−</button><input inputmode='numeric' data-cnt='remise.billets|" + v + "' value='" + (n || "") + "' placeholder='0'" + dis + "><button data-st='remise.billets|" + v + "|1'" + dis + ">+</button></td><td data-rret='" + v + "'></td><td data-rmt='" + v + "'></td></tr>"; }).join("") +
    "<tr class='sst'><td>Billets</td><td data-tot='rbc'></td><td data-tot='rbl'></td><td data-tot='rbr'></td><td data-tot='rbm'></td></tr></table>" +
    "<div class='li big2'><span>Fond laissé pour demain</span><b data-tot='rlaisse'></b></div>" +
    "<div class='li big2'><span>Retrait</span><b data-tot='rretrait'></b></div>" +
    "<div class='li'><span>Remis à</span><input data-remise-a value='" + escH(d.remise.a || "") + "' placeholder='Anne-Claire, banque…'" + dis + " style='max-width:200px'></div>" +
    "<div id='rwarn' class='note' style='display:none;margin:8px 0 0'></div></div>";
  return "<div class='ccols'>" + fond + frais + remise + "<div class='card cai' id='esuivi'></div>" + offStatusHTML() + "</div>";
}
function espTotals() {
  if (!CD) return; const d = CD.d, el = $("caisse"), k = caiCalc(d, CAI.produits, CD.iso), lv = laisseVeille(CD.iso);
  const set = (sel, t) => { const n = el.querySelector(sel); if (n) n.textContent = t; };
  for (const g of ["fondD.billets", "fondD.pieces", "fondD.rouleaux", "remise.billets"]) for (const v of (/billets/.test(g) ? BILLETS : /pieces/.test(g) ? PIECES : ROUV)) set("[data-sub='" + g + "|" + v + "']", eur(v * (+G(d, g)[v] || 0)));
  const ft = fondTotal(d.fondD); set("[data-tot='fondD']", eur(ft));
  const fe = el.querySelector("[data-tot='fecart']"); if (fe) { const e = lv ? ft - lv.total : null; fe.textContent = e == null ? "—" : (e > 0 ? "+" : "") + eur(e); fe.style.color = e ? "var(--warn)" : ""; }
  set("[data-tot='frais']", eur((d.frais || []).reduce((t, f) => t + (f.m || 0), 0)));
  let nc = 0, nl = 0, nr = 0, mr = 0;
  for (const v of BILLETS) { const c = +d.billets[v] || 0, l = +d.remise.billets[v] || 0, r = c - l; nc += c; nl += l; nr += r; mr += r * v;
    const a = el.querySelector("[data-rret='" + v + "']"); if (a) { a.textContent = r; a.style.color = r < 0 ? "var(--warn)" : ""; a.style.fontWeight = r > 0 ? "700" : ""; }
    set("[data-rmt='" + v + "']", eur(r * v)); }
  set("[data-tot='rbc']", nc); set("[data-tot='rbl']", nl); set("[data-tot='rbr']", nr); set("[data-tot='rbm']", eur(mr));
  set("[data-tot='resp']", eur(k.esp)); set("[data-tot='rpie']", eur(k.pie + k.rou)); set("[data-tot='rlaisse']", eur(k.laisse)); set("[data-tot='rretrait']", eur(k.retrait));
  // billets laissés > billets comptés ?
  const trop = BILLETS.filter(v => (+d.remise.billets[v] || 0) > (+d.billets[v] || 0)), w = $("rwarn");
  if (w) { w.style.display = trop.length || k.retrait < 0 ? "" : "none"; w.textContent = trop.length ? "Plus de billets laissés que de billets comptés : " + trop.map(valLbl).join(", ") + "." : k.retrait < 0 ? "Le fond laissé dépasse les espèces comptées." : ""; }
  const s = $("esuivi"); if (s) s.innerHTML = suiviHTML(CD.iso);
}
// Suivi des espèces : une ligne par jour jusqu'au jour affiché
function suiviLignes(jusqua) {
  const L = []; let laisseAvant = null;
  for (const x of DAYS) {
    if (jusqua && x.iso > jusqua) break;
    const d = jourData(x.iso); if (!d || !(d.billets || d.pieces || d.fond)) { continue; }
    const k = caiCalc(d, CAI.produits, x.iso), j = CAI.jours[x.iso] || {};
    const fv = d.fond || 0, compte = k.esp > 0, recette = compte ? k.esp - fv + k.sorties : null; // soir pas encore compté : pas de recette ni de remise
    L.push({ iso: x.iso, label: x.label, fond: fv, fondV: d.fondV, esp: compte ? k.esp : null, sorties: k.sorties, recette, retrait: compte ? k.retrait : null, laisse: compte ? k.laisse : null, a: (d.remise || {}).a || "",
      ecart: laisseAvant == null || !d.fondV ? null : fv - laisseAvant, valide: !!j.cloture });
    laisseAvant = k.esp ? k.laisse : laisseAvant;
  }
  return L;
}
function suiviHTML(jusqua) {
  const L = suiviLignes(jusqua); if (!L.length) return "<div class='ch'><b>4 · Suivi des espèces</b></div><div style='font-size:13px;color:var(--mut)'>Rien à afficher pour l'instant.</div>";
  const t = L.reduce((a, l) => ({ recette: a.recette + (l.recette || 0), sorties: a.sorties + l.sorties, retrait: a.retrait + (l.retrait || 0), ecart: a.ecart + (l.ecart || 0) }), { recette: 0, sorties: 0, retrait: 0, ecart: 0 });
  const e = v => v == null ? "—" : eur(v);
  return "<div class='ch'><b>4 · Suivi des espèces</b><small style='color:var(--mut)'>✓ = journée validée</small></div><div style='overflow-x:auto'><table class='stk'><tr><th></th><th>Fond</th><th>Espèces soir</th><th>Frais caisse</th><th>Recette esp.</th><th>Retrait</th><th>Fond laissé</th><th>Écart fond</th></tr>" +
    L.map(l => "<tr><td><b>" + jm(l.iso) + "</b>" + (l.valide ? " ✓" : "") + "</td><td>" + e(l.fond) + (l.fondV ? "" : " <small style='color:var(--warn)'>non validé</small>") + "</td><td>" + e(l.esp) + "</td><td>" + (l.sorties ? eur(l.sorties) : "") + "</td><td>" + e(l.recette) + "</td><td>" + e(l.retrait) + (l.a ? "<br><small style='color:var(--mut)'>" + escH(l.a) + "</small>" : "") + "</td><td>" + e(l.laisse) + "</td><td style='color:" + (l.ecart ? "var(--warn)" : "") + "'>" + (l.ecart == null ? "—" : (l.ecart > 0 ? "+" : "") + eur(l.ecart)) + "</td></tr>").join("") +
    "<tr class='sst'><td>Total</td><td></td><td></td><td>" + eur(t.sorties) + "</td><td>" + eur(t.recette) + "</td><td>" + eur(t.retrait) + "</td><td></td><td>" + (t.ecart > 0 ? "+" : "") + eur(t.ecart) + "</td></tr></table></div>";
}
function espInit() {
  const el = $("caisse");
  el.addEventListener("click", e => {
    if (CMODE !== "especes" || !CD || CD.cloture) return;
    const b = e.target.closest("button"); if (!b) return; const d = CD.d;
    if (b.dataset.fval !== undefined) {
      const t = fondTotal(d.fondD), lv = laisseVeille(CD.iso), ec = lv ? t - lv.total : 0;
      const ok = () => { d.fond = t; d.fondV = { par: WHO ? WHO.nom : "?", le: new Date().toISOString(), total: t }; caiSave(); renderCaisse(); };
      if (!t) return infoBox("Le fond est vide : saisis les billets, pièces et rouleaux.", true);
      confirmBox("Valider le fond de caisse ?<br><b>" + eur(t) + "</b>" + (lv ? "<br><span style='font-size:15px;color:" + (ec ? "var(--warn)" : "var(--mut)") + "'>Laissé la veille : " + eur(lv.total) + " · écart " + (ec > 0 ? "+" : "") + eur(ec) + "</span>" : "") + "<br><span style='font-size:15px;color:var(--mut)'>Validé au nom de " + escH(WHO ? WHO.nom : "") + ".</span>", ok, "Valider");
    }
    if (b.dataset.fdev !== undefined) confirmBox("Recompter le fond ?<br><span style='font-size:15px;color:var(--mut)'>La validation de " + escH(d.fondV.par) + " sera retirée ; il faudra revalider.</span>", () => { delete d.fondV; d.fondEdit = true; caiSave(); renderCaisse(); }, "Recompter");
    if (b.dataset.fadd !== undefined) {
      const v = k => { const i = el.querySelector("[data-fr='" + k + "']"); return i ? i.value.trim() : ""; }, m = parseEur(v("m"));
      if (!m || m <= 0) return infoBox("Indique le montant de la note de frais.", true);
      if (!v("motif")) return infoBox("Indique le motif de la note de frais.", true);
      d.frais.push({ id: uuid(), k: v("k") || "caisse", m, motif: v("motif"), ticket: v("ticket"), par: v("par") || (WHO ? WHO.nom : ""), saisi: WHO ? WHO.nom : "", le: new Date().toISOString() });
      caiSave(); renderCaisse();
    }
    if (b.dataset.frm !== undefined) { const f = d.frais[+b.dataset.frm];
      if (f && f.k === "avance" && avances().some(a => a.id === f.id && a.rembIso)) return infoBox("Cette avance a déjà été remboursée : annule d'abord le remboursement.", true);
      confirmBox("Supprimer cette note de frais ?<br><b>" + escH(f.motif) + " · " + eur(f.m) + "</b>", () => { d.frais.splice(+b.dataset.frm, 1); caiSave(); renderCaisse(); }, "Supprimer"); }
    if (b.dataset.frb) { const a = avances().find(x => x.id === b.dataset.frb); if (!a) return;
      confirmBox("Rembourser " + escH(a.par) + " avec les espèces de la caisse ?<br><b>" + escH(a.motif) + " · " + eur(a.m) + "</b><br><span style='font-size:15px;color:var(--mut)'>Le remboursement sort de la caisse aujourd'hui.</span>", () => {
        d.frais.push({ id: uuid(), k: "remb", m: a.m, motif: "Remboursement : " + a.motif, par: a.par, ref: a.id, refIso: a.iso, saisi: WHO ? WHO.nom : "", le: new Date().toISOString() }); caiSave(); renderCaisse(); }, "Rembourser"); }
  });
  el.addEventListener("input", e => { if (CMODE === "especes" && CD && e.target.dataset && e.target.hasAttribute("data-remise-a")) { CD.d.remise.a = e.target.value; caiSave(); } });
}

// Article divers (coffrets…) : désignation, prix unitaire et quantité saisis à la vente
function venDivers(tile, iso) {
  if (vBusy) return;
  const inp = (id, lab, ph, mode, v) => "<label style='display:block;margin:10px 0 0;text-align:left'><span style='font-size:14px;color:var(--mut)'>" + lab + "</span><input id='" + id + "' " + (mode ? "inputmode='" + mode + "' " : "") + "placeholder='" + ph + "' value='" + (v || "") + "' style='width:100%;font:inherit;font-size:20px;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'></label>";
  confirmBox("<b>Article divers · " + (VLIEU === "B" ? "bar" : "à emporter") + "</b>" + inp("dvl", "Désignation", "Coffret 2 flûtes…", "", "") + inp("dvp", "Prix unitaire (€)", "45,00", "decimal", "") + inp("dvq", "Quantité", "1", "numeric", "1") +
    "<div id='dvt' style='font-size:18px;font-weight:700;margin-top:10px;min-height:24px'></div>", () => {}, "Ajouter au panier");
  const val = () => ({ l: $("dvl").value.trim(), p: parseEur($("dvp").value), q: Math.min(500, Math.max(0, parseInt($("dvq").value) || 0)) });
  const show = () => { const v = val(); $("dvt").textContent = v.p > 0 && v.q ? "Ligne : " + eur(v.q * v.p) : ""; $("myes").disabled = !(v.l && v.p > 0 && v.q); };
  $("mtxt").oninput = show; show(); setTimeout(() => $("dvl").focus(), 50);
  selTout(["dvp", "dvq"]);
  const close = () => { $("modal").classList.add("hide"); $("mtxt").oninput = null; $("mtxt").onclick = null; $("myes").disabled = false; };
  $("mno").onclick = close;
  $("myes").onclick = () => { const v = val(); if (!(v.l && v.p > 0 && v.q)) return; close();
    panAdd({ k: "d", libelle: v.l.slice(0, 80), lieu: VLIEU, q: v.q, c: 0, pr: v.p, cp: 0 }); };
}

// ===================== Vente : quantité + cautions verres + règlement, total à facturer =====================
// Bar : coupe ou bouteille + cautions (coupes : autant que de coupes ; bouteille : 2 par défaut). À emporter : pas de caution.
// Règlement espèces ou CB pour toute la vente (vin + cautions) : contrôle séparé des espèces et de la carte le soir.
let VREG = null; // pas de règlement pré-choisi : on le touche à chaque vente
function regHTML() {
  return "<div style='display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px'>" +
    [["E", "Espèces"], ["C", "Carte"]].map(([k, t]) => "<button data-reg='" + k + "' class='regb" + (VREG === k ? " on" : "") + "'>" + t + "</button>").join("") + "</div>";
}
function regMaj() { document.querySelectorAll("#mtxt [data-reg]").forEach(b => b.classList.toggle("on", b.dataset.reg === VREG)); }
function venVente(p, fmt, iso) {
  if (vBusy) return;
  const lieu = fmt === "C" ? "B" : VLIEU, pr = venPrix(p, fmt, lieu), bar = lieu === "B" && !isArt(p), cp = CAI.caution || 0;
  let q = 1, c = !bar || !cp ? 0 : fmt === "C" ? 1 : 2, lie = true; VREG = null;
  const unite = fmt === "C" ? "coupe" : isArt(p) ? "unité" : "btl";
  const stp = (k, lab) => "<div style='display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)'><span style='text-align:left;font-size:16px'>" + lab + "</span><span class='vst'><button data-q='" + k + "|-1'>−</button><input id='vq" + k + "' inputmode='numeric'><button data-q='" + k + "|1'>+</button></span></div>";
  confirmBox("<b>" + (fmt === "C" ? "Coupe" : isArt(p) ? "Article" : "Bouteille") + " · " + escH(p.nom) + " · " + (lieu === "B" ? "bar" : "à emporter") + "</b>" +
    "<div style='font-size:14px;color:var(--mut)'>" + eur(pr) + (fmt === "C" ? " la coupe" : isArt(p) ? " l'unité" : " la bouteille") + "</div>" +
    stp("q", fmt === "C" ? "Coupes" : isArt(p) ? "Quantité" : "Bouteilles") +
    (bar && cp ? stp("c", "Cautions verres <small style='color:var(--mut)'>" + eur(cp) + " / verre</small>") : "") +
    "<div id='vfact' style='background:var(--bg);border-radius:12px;padding:10px 12px;margin-top:12px;font-size:15px;text-align:left'></div>", () => {}, "Ajouter au panier");
  const show = () => {
    $("vqq").value = q; if ($("vqc")) $("vqc").value = c;
    $("vfact").innerHTML = "<div style='display:flex;justify-content:space-between'><span>" + q + " " + unite + (q > 1 && unite !== "unité" ? "s" : "") + " × " + eur(pr) + "</span><span>" + eur(q * pr) + "</span></div>" +
      (c ? "<div style='display:flex;justify-content:space-between'><span>" + c + " caution" + (c > 1 ? "s" : "") + " × " + eur(cp) + "</span><span>" + eur(c * cp) + "</span></div>" : "") +
      "<div style='display:flex;justify-content:space-between;font-size:20px;font-weight:700;margin-top:6px'><span>Ligne</span><span>" + eur(q * pr + c * cp) + "</span></div>";
    $("myes").disabled = !(q > 0);
  };
  const lire = k => Math.min(500, Math.max(0, parseInt($("vq" + k).value) || 0));
  selTout(["vqq", "vqc"]);
  $("mtxt").onclick = e => {
    const b = e.target.closest("[data-q]"); if (!b) return; const [k, d] = b.dataset.q.split("|");
    if (k === "q") { const old = q; q = Math.max(1, q + +d); if (fmt === "C" && lie && c === old) c = q; } else { c = Math.max(0, c + +d); lie = false; }
    show();
  };
  $("mtxt").oninput = e => { if (e.target.id === "vqq") { const old = q; q = Math.max(1, lire("q")); if (fmt === "C" && lie && c === old) c = q; } if (e.target.id === "vqc") { c = lire("c"); lie = false; }
    const t = e.target, pos = t.value.length; show(); t.setSelectionRange && t.setSelectionRange(pos, pos); };
  const close = () => { $("modal").classList.add("hide"); $("mtxt").onclick = null; $("mtxt").oninput = null; $("myes").disabled = false; };
  $("mno").onclick = close;
  $("myes").onclick = () => {
    if (!(q > 0)) return; close();
    panAdd({ k: "p", pid: p.id, nom: p.nom, fmt, lieu, q, c, pr, cp, art: isArt(p) });
  };
  show();
}

// Contrôle séparé espèces / carte : ce que dit le compteur face à ce qui a été compté
function regCtrl(k, iso) {
  const r = venAgg(iso).reg; if (!r.E && !r.C) return "";
  const espJour = k.nettes + k.sorties; // espèces du jour, frais payés avec la caisse rajoutés
  const L = (t, cpt, cai) => { const e = cai - cpt; return "<div class='li'><span>" + t + " <small style='color:var(--mut)'>compteur " + eur(cpt) + " · compté " + eur(cai) + "</small></span><b style='color:" + (Math.abs(e) < 1 ? "var(--acc)" : "var(--warn)") + "'>" + (e > 0 ? "+" : "") + eur(e) + "</b></div>"; };
  return "<div class='ch' style='margin-top:10px'><b style='font-size:14px'>Contrôle par règlement</b><small style='color:var(--mut)'>écart</small></div>" +
    L("Espèces", r.E, espJour) + L("Carte", r.C, k.cb) +
    (r.X ? "<div style='font-size:12px;color:var(--mut)'>" + eur(r.X) + " de ventes sans règlement précisé (saisies avant cette version) : l'écart par règlement est faussé d'autant.</div>" : "") +
    (k.ch ? "<div style='font-size:12px;color:var(--mut)'>Chèques : " + eur(k.ch) + " (non suivis au compteur).</div>" : "");
}

// Toucher un chiffre le sélectionne en entier : la saisie au pavé numérique le remplace au lieu de s'ajouter
function selTout(ids) {
  for (const id of ids) { const i = $(id); if (!i) continue;
    const sel = () => setTimeout(() => { try { i.setSelectionRange(0, i.value.length); } catch (e) { i.select(); } }, 0);
    i.addEventListener("focus", sel); i.addEventListener("click", sel); i.addEventListener("mouseup", e => e.preventDefault()); }
}

// ===================== Panier : plusieurs articles validés en une fois, avec un seul règlement =====================
// Ligne : { k: "p" (produit) | "d" (article divers), pid, nom | libelle, fmt, lieu, q, c (cautions), pr, cp }
let PANLAST = null; // dernier panier validé (détection de doublon)
let PAN = (() => { try { return JSON.parse(localStorage.getItem("ptg-panier") || "[]"); } catch (e) { return []; } })();
function panSave() { try { localStorage.setItem("ptg-panier", JSON.stringify(PAN)); } catch (e) {} }
const panLigne = l => l.q * l.pr + (l.c || 0) * (l.cp || 0);
const panTotal = () => PAN.reduce((t, l) => t + panLigne(l), 0);
const panNom = l => l.k === "d" ? l.q + " × " + escH(l.libelle) : l.q + " " + (l.fmt === "C" ? "coupe" + (l.q > 1 ? "s" : "") : l.art ? "×" : "btl" + (l.q > 1 ? "s" : "")) + " " + escH(l.nom);
function panAdd(l) { PAN.push(l); panSave(); renderCaisse(); }
function panHTML(ro) {
  const n = PAN.length;
  const lignes = PAN.map((l, i) => "<div class='li'><span>" + panNom(l) + " <small style='color:var(--mut)'>· " + (l.lieu === "B" ? "bar" : "à emporter") + (l.c ? " · + " + l.c + " caution" + (l.c > 1 ? "s" : "") : "") + "</small></span><b>" + eur(panLigne(l)) + "</b><button class='clr' data-panx='" + i + "'>×</button></div>").join("");
  return "<div class='card cai vpan'><div class='ch'><b>Panier</b><b>" + (n ? eur(panTotal()) : "") + "</b></div>" +
    (n ? lignes + "<div class='pbtn'><button class='lnk' data-panvide>Vider</button><button class='big' data-panok" + (ro ? " disabled" : "") + ">Valider · " + eur(panTotal()) + "</button></div>"
       : "<div style='font-size:13px;color:var(--mut)'>Touche des articles pour les ajouter, puis Valider.</div>") + "</div>" +
    (n ? "<div class='vbar'><span><b>Panier</b> · " + n + " ligne" + (n > 1 ? "s" : "") + "</span><button data-panok" + (ro ? " disabled" : "") + ">Valider · " + eur(panTotal()) + "</button></div>" : "");
}
function panValider(iso) {
  if (!PAN.length) return; VREG = null;
  const tot = panTotal(), champ = (id, lab) => "<label style='display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:8px'><span style='font-size:17px'>" + lab + "</span><input id='" + id + "' inputmode='decimal' placeholder='0,00' style='width:140px;font:inherit;font-size:22px;text-align:right;padding:8px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'></label>";
  confirmBox("<b>Valider le panier</b><div style='text-align:left;margin-top:8px'>" +
    PAN.map(l => "<div style='display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)'><span>" + panNom(l) + (l.c ? " <small style='color:var(--mut)'>+ " + l.c + " caution" + (l.c > 1 ? "s" : "") + "</small>" : "") + "</span><b>" + eur(panLigne(l)) + "</b></div>").join("") + "</div>" +
    "<div style='display:flex;justify-content:space-between;font-size:24px;font-weight:700;margin:10px 0 0'><span>À facturer</span><span>" + eur(tot) + "</span></div>" +
    "<div id='pboutons' style='display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px'>" + [["E", "Espèces"], ["C", "Carte"]].map(([k, t]) => "<button data-reg='" + k + "' class='regb'>" + t + "</button>").join("") + "</div>" +
    "<label style='display:flex;align-items:center;gap:10px;margin-top:12px;font-size:17px;text-align:left'><input type='checkbox' id='ppart' style='width:26px;height:26px'> Paiement partiel (espèces + carte)</label>" +
    "<div id='pmix' style='display:none;text-align:left'>" + champ("pesp", "Espèces") + champ("pcb", "Carte") + "</div>" +
    "<div id='pmsg' style='font-size:13px;color:var(--warn);margin-top:8px'>Choisis le règlement.</div>", () => {}, "Valider");
  $("myes").disabled = true;
  let dernier = null; // dernier montant tapé : l'autre se complète tout seul
  const v = id => parseEur($(id).value || "") || 0;
  const maj = () => {
    const part = $("ppart").checked; $("pmix").style.display = part ? "" : "none"; $("pboutons").style.display = part ? "none" : "grid";
    let ok = false, msg;
    if (part) {
      const e = v("pesp"), c = v("pcb"), reste = tot - e - c;
      ok = e > 0 && c > 0 && Math.abs(reste) < 1;
      msg = ok ? eur(e) + " en espèces + " + eur(c) + " par carte." : Math.abs(reste) >= 1 ? (reste > 0 ? "Reste à répartir : " + eur(reste) : "Trop saisi : " + eur(-reste)) : "Saisis les deux montants.";
    } else { regMaj(); ok = !!VREG; msg = VREG ? "Réglé " + (VREG === "C" ? "par carte" : "en espèces") + "." : "Choisis le règlement."; }
    $("myes").disabled = !ok; $("pmsg").style.color = ok ? "var(--mut)" : "var(--warn)"; $("pmsg").textContent = msg;
  };
  $("mtxt").onclick = e => { const r = e.target.closest("[data-reg]"); if (!r) return; VREG = r.dataset.reg; maj(); };
  $("mtxt").oninput = e => {
    const id = e.target.id;
    if (id === "ppart") { if (e.target.checked) setTimeout(() => $("pesp").focus(), 50); }
    if (id === "pesp" || id === "pcb") { dernier = id; const autre = id === "pesp" ? "pcb" : "pesp", r = tot - v(id); $(autre).value = v(id) > 0 && r > 0 ? eurIn(r) : ""; }
    maj();
  };
  $("ppart").onchange = () => { if ($("ppart").checked) setTimeout(() => $("pesp").focus(), 50); maj(); };
  selTout(["pesp", "pcb"]);
  const close = () => { $("modal").classList.add("hide"); $("mtxt").onclick = null; $("mtxt").oninput = null; $("myes").disabled = false; };
  $("mno").onclick = close;
  $("myes").onclick = () => {
    const part = $("ppart").checked, e = v("pesp"), c = v("pcb");
    if (part ? !(e > 0 && c > 0 && Math.abs(tot - e - c) < 1) : !VREG) return; close();
    const mode = part ? "C" : VREG; // paiement partiel : tout en carte, puis la part espèces transférée
    const g = part ? { p_grp: uuid() } : {}; // même identifiant pour tout le panier partagé : annulé d'un bloc
    const go = () => {
      for (const l of PAN) {
        if (l.k === "d") offAdd({ fn: "ptg_vente_add", args: Object.assign({ p_iso: iso, p_pid: null, p_fmt: "D", p_lieu: l.lieu, p_qte: l.q, p_prix: l.pr, p_libelle: l.libelle, p_mode: mode }, g) });
        else offAdd({ fn: "ptg_vente_add", args: Object.assign({ p_iso: iso, p_pid: l.pid, p_fmt: l.fmt, p_lieu: l.lieu, p_qte: l.q, p_prix: l.pr, p_mode: mode }, g) });
        if (l.c > 0) offAdd({ fn: "ptg_caution_add", args: Object.assign({ p_iso: iso, p_sens: "P", p_mode: mode, p_qte: l.c, p_prix: l.cp }, g) });
      }
      if (part) offAdd({ fn: "ptg_vente_add", args: Object.assign({ p_iso: iso, p_pid: null, p_fmt: "T", p_lieu: "B", p_qte: 1, p_prix: e, p_mode: "E", p_libelle: "panier de " + eurIn(tot) + " € : " + eurIn(e) + " € espèces + " + eurIn(c) + " € carte" }, g) });
      PANLAST = { sig, t: Date.now(), h: hm(new Date()) }; PAN = []; panSave(); renderCaisse();
    };
    // Réseau lent : le même panier validé deux fois de suite est presque toujours un doublon → on demande
    const sig = JSON.stringify([iso, part ? [e, c] : VREG, PAN.map(l => [l.k, l.pid, l.libelle, l.fmt, l.lieu, l.q, l.c, l.pr])]);
    if (PANLAST && PANLAST.sig === sig && Date.now() - PANLAST.t < 10 * 60000)
      setTimeout(() => confirmBox("<b>Ce panier vient déjà d'être validé</b> à " + PANLAST.h + ", à l'identique.<br><span style='font-size:15px;color:var(--mut)'>Vérifie le journal avant de le valider une deuxième fois.</span>", go, "Valider quand même"), 50);
    else go();
  };
}

// Encart « Bouteilles en expo » : repris d'un jour à l'autre, à modifier seulement quand l'expo change
function expoCard(d, dis) {
  return "<div class='card cai'><div class='ch'><b>Bouteilles en expo</b><small style='color:var(--mut)'>reprises chaque jour</small></div>" +
    "<div style='font-size:12px;color:var(--mut);margin-bottom:4px'>Ajoutées automatiquement aux comptages du soir et du matin : compte seulement les frigos et les cartons.</div>" +
    "<table class='cnt'>" + CAI.produits.map(p => { const n = +((d.expo || {})[p.id] || 0);
      return "<tr><td>" + escH(p.nom) + "</td><td class='stp'><button data-st='expo|" + p.id + "|-1'" + dis + ">−</button><input inputmode='numeric' data-cnt='expo|" + p.id + "' value='" + (n || "") + "' placeholder='0'" + dis + "><button data-st='expo|" + p.id + "|1'" + dis + ">+</button></td><td></td></tr>"; }).join("") + "</table></div>";
}
