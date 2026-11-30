// ===================== Caisse et stock : comptage de fin de journée =====================
// Montants en centimes (entiers) pour éviter les erreurs d'arrondi.
const BILLETS = [20000, 10000, 5000, 2000, 1000, 500];
const PIECES = [200, 100, 50, 20, 10];
const eur = c => (Math.round(c || 0) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const parseEur = t => { const v = parseFloat(String(t || "").replace(/\s/g, "").replace(",", ".")); return isNaN(v) ? 0 : Math.round(v * 100); };
const eurIn = c => c ? (c / 100).toFixed(2).replace(".", ",") : "";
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
  const r = { m: 0, mB: 0, mE: 0, n: 0, p: {}, cau: { P: 0, R: 0, E: 0, C: 0, nP: 0, nR: 0, circ: 0 } };
  for (const v of (CAI && CAI.ventes) || []) {
    if (isCau(v)) { // cautions : solde par mode de paiement, et verres en circulation du jour (remis à zéro chaque jour)
      if (v[1] === iso) r.cau.circ += v[3] === "P" ? v[5] : -v[5];
      if (v[1] !== iso) continue;
      const m = v[5] * v[6], sg = v[3] === "P" ? 1 : -1;
      r.cau[v[3]] += m; r.cau["n" + v[3]] += v[5]; r.cau[v[10] === "C" ? "C" : "E"] += sg * m;
      continue;
    }
    if (v[1] !== iso) continue;
    const q = v[5], m = q * v[6], x = r.p[v[2]] = r.p[v[2]] || { cB: 0, bB: 0, bE: 0, m: 0 };
    if (v[3] === "C") x.cB += q; else if (v[4] === "B") x.bB += q; else x.bE += q;
    x.m += m; r.m += m; r.n++; if (v[4] === "B") r.mB += m; else r.mE += m;
  }
  for (const k in r.p) { const x = r.p[k]; x.eq = artById(+k) ? null : x.bB + x.bE + x.cB / COUPES; }
  return r;
}
const fmtEq = n => (Math.round(n * 10) / 10).toString().replace(".", ",");

// Calculs d'une journée
function caiCalc(d, produits, iso) {
  const bil = BILLETS.reduce((s, v) => s + v * (+(d.billets || {})[v] || 0), 0), pie = PIECES.reduce((s, v) => s + v * (+(d.pieces || {})[v] || 0), 0), esp = bil + pie;
  const cb = (d.cb || []).reduce((s, v) => s + v, 0), ch = (d.cheques || []).reduce((s, v) => s + v, 0);
  const nettes = esp - (d.fond || 0), cau = venAgg(iso).cau, ca = nettes + cb + ch; // les cautions non rendues = verres vendus : comptées dans le CA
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
  return { bil, pie, esp, cb, ch, nettes, cau, ca, btl, valStock, lignes, caVen, nVen: va.n + va.cau.nP + va.cau.nR, ecartVen: ca - caVen };
}
// Stock en temps réel, jour après jour depuis le début de l'événement :
//   début = saisi (comptage du matin) sinon restant de la veille ;
//   restant théorique = début + réassort − ventes du compteur (coupes / 7) ;
//   restant = compté (comptage du soir) sinon théorique → devient le début du lendemain.
const stHas = v => v !== "" && v != null;
const r1 = n => Math.round(n * 10) / 10;
function stockJour(iso) {
  const prev = {}; let res = {};
  for (const x of DAYS) {
    if (x.iso > iso) break;
    const data = CD && CD.iso === x.iso ? CD.d : ((CAI.jours[x.iso] || {}).data || {}), va = venAgg(x.iso); res = {};
    for (const p of CAI.produits) {
      const st = (data.stock || {})[p.id] || {}, v = va.p[p.id];
      const debut = stHas(st.debut) ? +st.debut : (prev[p.id] || 0), ent = +st.entrees || 0;
      const cpt = !v ? 0 : isArt(p) ? v.bB + v.bE : v.eq, theo = r1(debut + ent - cpt), compte = stHas(st.restant);
      const restant = compte ? +st.restant : theo;
      res[p.id] = { debut: r1(debut), debutAuto: !stHas(st.debut), ent, cpt: r1(cpt), theo, restant, compte, vendu: r1(debut + ent - restant), ecart: compte ? r1(restant - theo) : null };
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
  d.billets = d.billets || {}; d.pieces = d.pieces || {}; d.cb = d.cb || []; d.cheques = d.cheques || []; d.stock = d.stock || {};
  for (const p of CAI.produits) {
    const st = d.stock[p.id] = d.stock[p.id] || {};
  }
  CD = { iso: CDAY, d, cloture: !!(j && j.cloture), par: j && j.par, maj: j && j.maj };
  return CD;
}
function renderCaisse() {
  const el = $("caisse"); if (!PER()) { el.innerHTML = "<div class='card'>Aucun événement.</div>"; return; }
  if (!CAI || CAI.evt !== EVT) { el.innerHTML = "<div class='card'>Chargement…</div>"; return loadCaisse(); }
  const ae = document.activeElement;
  if (el.contains(ae) && ae.tagName === "INPUT" && !ae.dataset.new && CD && CD.iso === CDAY) return caiTotals();
  const iso = caiDay(), C = caiData(), d = C.d, ro = C.cloture, dis = ro ? " disabled" : "";
  const seg = "<div class='sg' style='margin-top:10px'><button data-cm='compteur' class='" + (CMODE === "compteur" ? "on" : "") + "'>Compteur de ventes</button><button data-cm='comptage' class='" + (CMODE === "comptage" ? "on" : "") + "'>Comptage du soir</button></div>";
  const opts = DAYS.map(x => '<option value="' + x.iso + '"' + (x.iso === iso ? " selected" : "") + ">" + short(x.label) + (CAI.jours[x.iso] && CAI.jours[x.iso].cloture ? " ✓" : CAI.jours[x.iso] ? " •" : "") + "</option>").join("");
  const step = (grp, v) => { const n = +(d[grp][v] || 0); return "<tr><td>" + valLbl(v) + "</td><td class='stp'><button data-st='" + grp + "|" + v + "|-1'" + dis + ">−</button><input inputmode='numeric' data-cnt='" + grp + "|" + v + "' value='" + (n || "") + "' placeholder='0'" + dis + "><button data-st='" + grp + "|" + v + "|1'" + dis + ">+</button></td><td data-sub='" + grp + "|" + v + "'>" + eur(n * v) + "</td></tr>"; };
  const liste = (k, titre, item) => "<div class='card cai'><div class='ch'><b>" + titre + "</b><b data-tot='" + k + "'></b></div>" +
    d[k].map((v, i) => "<div class='li'><span>" + item + " " + (i + 1) + "</span><b>" + eur(v) + "</b>" + (ro ? "" : "<button class='clr' data-rm='" + k + "|" + i + "'>×</button>") + "</div>").join("") +
    (ro ? "" : "<div class='li add'><input inputmode='decimal' placeholder='Montant, ex. 45,50' data-new='" + k + "'><button class='lnk' data-add='" + k + "'>Ajouter</button></div>") + "</div>";
  const SJ = stockJour(iso);
  const stock = "<div class='card cai'><div class='ch'><b>Stock (bouteilles 75 cl)</b><b data-tot='btl'></b></div><div style='overflow-x:auto'><table class='stk'><tr><th></th><th>Début</th><th>Réassort</th><th>Restant</th><th>Vendu</th><th>Écart</th><th>Valeur</th></tr>" +
    CAI.produits.map(p => { const st = d.stock[p.id], e = SJ[p.id];
      return "<tr><td><b>" + escH(p.nom) + "</b><br><small>" + eur(isArt(p) ? p.prix : p.emp != null ? p.emp : p.prix) + (isArt(p) ? " l'unité" : "") + "</small></td>" + ["debut", "entrees", "restant"].map(f => "<td><input inputmode='decimal' data-stk='" + p.id + "|" + f + "'" + (f === "debut" && !isArt(p) ? " data-stkd='" + p.id + "' readonly" : "") + " value='" + (stHas(st[f]) ? String(st[f]).replace(".", ",") : "") + "' placeholder='" + (f === "restant" ? fmtEq(e.theo) : f === "debut" ? fmtEq(e.debut) : "0") + "'" + dis + ">" +
        (f === "debut" && !isArt(p) && st.dc != null ? "<small class='stkd' data-stkdl='" + p.id + "'>" + st.dc + " ct + " + (st.db || 0) + "</small>" : "") + "</td>").join("") +
        "<td data-v='" + p.id + "'></td><td data-c='" + p.id + "'></td><td data-m='" + p.id + "'></td></tr>"; }).join("") + "</table></div>" +
    "<div style='font-size:12px;color:var(--mut);margin-top:6px'>Le stock se déduit en temps réel des ventes du compteur (" + COUPES + " coupes = 1 bouteille). <b>En gris</b> : valeur calculée ; tape un chiffre pour la corriger. Début = restant de la veille, ou comptage du matin. Restant = début + réassort − ventes, ou comptage du soir (il devient le début du lendemain). Écart = compté − calculé. Valeur = restant × prix à emporter.</div><div class='li big2' style='margin-top:6px'><span>Valeur du stock restant</span><b data-tot='val'></b></div></div>";
  const head = "<div class='card chead'><select id='cday' style='width:100%;font:inherit;font-size:16px;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'>" + opts + "</select>" + seg + "</div>";
  if (CMODE === "compteur") { el.innerHTML = head + venHTML(iso, ro); if (Date.now() - CAI.t > 30000) loadCaisse(true); return; }
  el.innerHTML = head + "<div class='ccols'>" +
    "<div class='note' id='cnote' style='" + (ro ? "background:var(--acc2);color:var(--acc)" : "") + "'>" + (ro ? "Journée validée par " + escH(C.par || "?") + ". Lecture seule." : C.maj ? "Brouillon enregistré" + (C.par ? " par " + escH(C.par) : "") + " — enregistrement automatique." : "Nouvelle journée — enregistrement automatique à chaque saisie.") + "</div>" +
    "<div class='card cai'><div class='ch'><b>Fond de caisse</b></div><div class='li'><span>Fond du matin</span><input inputmode='decimal' data-fond value='" + eurIn(d.fond) + "' placeholder='0,00'" + dis + " style='max-width:120px;text-align:right'></div></div>" +
    "<div class='card cai'><div class='ch'><b>Espèces comptées</b><b data-tot='esp'></b></div><table class='cnt'><tr><th colspan='3' style='text-align:left'>Billets</th></tr>" + BILLETS.map(v => step("billets", v)).join("") +
    "<tr class='sst'><td colspan='2'>Sous-total billets</td><td data-tot='sbillets'></td></tr>" +
    "<tr><th colspan='3' style='text-align:left'>Pièces</th></tr>" + PIECES.map(v => step("pieces", v)).join("") +
    "<tr class='sst'><td colspan='2'>Sous-total pièces</td><td data-tot='spieces'></td></tr></table></div>" +
    liste("cb", "Cartes bancaires", "CB") + liste("cheques", "Chèques", "Chèque") + stock +
    "<div class='card cai' id='crecap'></div>" + offStatusHTML() +
    (ro ? (role() === "admin" ? "<button class='big' id='creopen' style='background:var(--warn)'>Rouvrir la journée</button>" : "")
        : "<button class='big' id='cvalid'>Valider la journée</button>") +
    "<button class='big' id='cexp' style='background:var(--card);color:var(--acc);border:1px solid var(--acc)'>Exporter le journal (.xlsx)</button></div>";
  caiTotals();
}
function caiTotals() {
  if (!CD) return; const d = CD.d, k = caiCalc(d, CAI.produits, CD.iso), el = $("caisse");
  const set = (sel, t) => { const n = el.querySelector(sel); if (n) n.textContent = t; };
  set("[data-tot='esp']", eur(k.esp)); set("[data-tot='cb']", eur(k.cb)); set("[data-tot='cheques']", eur(k.ch)); set("[data-tot='btl']", fmtEq(k.btl) + " btl vendues"); set("[data-tot='val']", eur(k.valStock));
  for (const g of ["billets", "pieces"]) for (const v of (g === "billets" ? BILLETS : PIECES)) set("[data-sub='" + g + "|" + v + "']", eur(v * (+d[g][v] || 0)));
  for (const g of ["billets", "pieces"]) set("[data-tot='s" + g + "']", eur((g === "billets" ? BILLETS : PIECES).reduce((t, v) => t + v * (+d[g][v] || 0), 0)));
  for (const p of CAI.produits) { const l = k.lignes[p.id]; set("[data-v='" + p.id + "']", fmtEq(l.vendu)); set("[data-m='" + p.id + "']", eur(l.val));
    const ir = el.querySelector("[data-stk='" + p.id + "|restant']"); if (ir) ir.placeholder = fmtEq(l.theo);
    const idb = el.querySelector("[data-stk='" + p.id + "|debut']"); if (idb) idb.placeholder = fmtEq(l.debut);
    const c = el.querySelector("[data-c='" + p.id + "']"); if (c) { c.textContent = l.ecart == null ? "—" : (l.ecart > 0 ? "+" : "") + fmtEq(l.ecart); c.style.color = l.ecart != null && Math.abs(l.ecart) >= 0.5 ? "var(--warn)" : ""; } }
  const r = $("crecap"); if (r) r.innerHTML = "<div class='ch'><b>Récapitulatif</b></div>" +
    [["Espèces comptées", eur(k.esp)], ["− Fond de caisse", eur(d.fond || 0)], ["= Espèces du jour", eur(k.nettes)], ["+ Cartes bancaires", eur(k.cb)], ["+ Chèques", eur(k.ch)]]
      .map(([a, b]) => "<div class='li'><span>" + a + "</span><b>" + b + "</b></div>").join("") +
    "<div class='li big2'><span>CA caisse</span><b>" + eur(k.ca) + "</b></div>" +
    (k.cau.nP || k.cau.nR ? "<div class='li' style='color:var(--mut)'><span>dont verres non rendus (cautions prises − rendues : espèces " + eur(k.cau.E) + ", CB " + eur(k.cau.C) + ")</span><b>" + eur(k.cau.E + k.cau.C) + "</b></div>" : "") +
    (k.nVen ? "<div class='li'><span>CA d'après le compteur</span><b>" + eur(k.caVen) + "</b></div>" +
      "<div class='li big2' style='color:" + (Math.abs(k.ecartVen) < 1 ? "var(--acc)" : "var(--warn)") + "'><span>Écart caisse − compteur</span><b>" + (k.ecartVen > 0 ? "+" : "") + eur(k.ecartVen) + "</b></div>"
      : "<div class='li' style='color:var(--mut)'><span>Aucune vente au compteur ce jour</span><b></b></div>");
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
    if (t.dataset.cnt) { const [g, v] = t.dataset.cnt.split("|"); d[g][v] = Math.max(0, parseInt(t.value) || 0); }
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
    if (b.dataset.st) { const [g, v, s] = b.dataset.st.split("|"); d[g][v] = Math.max(0, (+d[g][v] || 0) + (+s)); const i = el.querySelector("[data-cnt='" + g + "|" + v + "']"); i.value = d[g][v] || ""; caiTotals(); caiSave(); }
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
  const H = t => ({ v: t, s: "hdr" }), T = t => ({ v: t, s: "txt" });
  const rc = [[{ v: "Journal de caisse — " + PER().libelle, s: "title" }], [],
    ["Date", "Fond", "Espèces comptées", "dont billets", "dont pièces", "Espèces du jour", "CB", "Chèques", "dont verres non rendus (esp.)", "dont verres non rendus (CB)", "CA caisse", "CA compteur", "Écart / compteur", "Validée"].map(H)];
  const rk = [[{ v: "Compteur de ventes — " + PER().libelle, s: "title" }], [], ["Date", "Cuvée / article", "Coupes (bar)", "Bar (btl ou unités)", "À emporter (btl ou unités)", "Équivalent btl", "Montant"].map(H)];
  const totK = { cB: 0, bB: 0, bE: 0, eq: 0, m: 0 };
  const rq = [[{ v: "Cautions verres — " + PER().libelle + (CAI.caution ? " (" + eur(CAI.caution) + " par verre)" : ""), s: "title" }], [],
    ["Date", "Cautions prises", "Cautions rendues", "Verres non rendus (esp.)", "Verres non rendus (CB)", "Verres non rendus (total, dans le CA)", "Verres non revenus (jour)"].map(H)];
  const totQ = { nP: 0, nR: 0, E: 0, C: 0 };
  const rv = [[{ v: "Bouteilles vendues d'après le stock — " + PER().libelle, s: "title" }], [], ["Date"].concat(P2.map(p => p.nom + (isArt(p) ? " (unités)" : "")), ["Total btl (cuvées)"]).map(H)];
  const rs = [[{ v: "Stock restant compté — " + PER().libelle, s: "title" }], [], ["Date"].concat(P2.map(p => p.nom), ["Valeur (prix à emporter)"]).map(H)];
  const tot = { fond: 0, esp: 0, bil: 0, pie: 0, nettes: 0, cb: 0, ch: 0, ca: 0, caVen: 0, ecartVen: 0, cauE: 0, cauC: 0 }, totV = {}, totB = { b: 0, m: 0 };
  const jv = [...new Set(jours.concat((CAI.ventes || []).map(v => v[1])))].sort();
  for (const iso of jv) {
    const va = venAgg(iso), lab = rowByIso(iso) ? rowByIso(iso).label : iso, c = va.cau;
    for (const p of P2) { const x = va.p[p.id]; if (!x) continue;
      rk.push([T(lab), T(p.nom), { v: x.cB, s: "int" }, { v: x.bB, s: "int" }, { v: x.bE, s: "int" }, x.eq == null ? T("") : { v: Math.round(x.eq * 100) / 100, s: "int" }, { v: x.m / 100, s: "eur" }]);
      for (const f in totK) totK[f] += x[f] || 0; }
    if (c.nP || c.nR) { rk.push([T(lab), T("Verres (cautions non rendues)"), T(""), T(""), T(""), T(""), { v: (c.P - c.R) / 100, s: "eur" }]); totK.m += c.P - c.R; rq.push([T(lab), { v: c.nP, s: "int" }, { v: c.nR, s: "int" }, { v: c.E / 100, s: "eur" }, { v: c.C / 100, s: "eur" }, { v: (c.E + c.C) / 100, s: "eur" }, { v: c.circ, s: "int" }]); for (const f in totQ) totQ[f] += c[f]; }
  }
  rk.push([{ v: "TOTAL", s: "tot" }, { v: "", s: "tot" }, { v: totK.cB, s: "totInt" }, { v: totK.bB, s: "totInt" }, { v: totK.bE, s: "totInt" }, { v: Math.round(totK.eq * 100) / 100, s: "totInt" }, { v: totK.m / 100, s: "totEur" }]);
  for (const iso of jours) {
    const j = CAI.jours[iso], d = j.data || {}, k = caiCalc(d, P2, iso), lab = rowByIso(iso) ? rowByIso(iso).label : iso;
    for (const f in tot) tot[f] += f === "fond" ? (d.fond || 0) : f === "cauE" ? k.cau.E : f === "cauC" ? k.cau.C : k[f];
    rc.push([T(lab), { v: (d.fond || 0) / 100, s: "eur" }, { v: k.esp / 100, s: "eur" }, { v: k.bil / 100, s: "eur" }, { v: k.pie / 100, s: "eur" }, { v: k.nettes / 100, s: "eur" }, { v: k.cb / 100, s: "eur" }, { v: k.ch / 100, s: "eur" }, { v: k.cau.E / 100, s: "eur" }, { v: k.cau.C / 100, s: "eur" }, { v: k.ca / 100, s: "eur" }, { v: k.caVen / 100, s: "eur" }, { v: k.ecartVen / 100, s: "eur" }, T(j.cloture ? "oui (" + (j.par || "") + ")" : "non")]);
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
  rc.push([{ v: "TOTAL", s: "tot" }, { v: "", s: "tot" }, { v: tot.esp / 100, s: "totEur" }, { v: tot.bil / 100, s: "totEur" }, { v: tot.pie / 100, s: "totEur" }, { v: tot.nettes / 100, s: "totEur" }, { v: tot.cb / 100, s: "totEur" }, { v: tot.ch / 100, s: "totEur" }, { v: tot.cauE / 100, s: "totEur" }, { v: tot.cauC / 100, s: "totEur" }, { v: tot.ca / 100, s: "totEur" }, { v: tot.caVen / 100, s: "totEur" }, { v: tot.ecartVen / 100, s: "totEur" }, { v: "", s: "tot" }]);
  rv.push([{ v: "TOTAL", s: "tot" }].concat(P2.map(p => ({ v: totV[p.id] || 0, s: "totInt" })), [{ v: totB.b, s: "totInt" }]));
  const sheets = ([
    { name: "Caisse", widths: [28, 11, 16, 12, 12, 15, 12, 12, 16, 13, 13, 13, 14, 18], rows: rc },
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
    .concat([[VLIEU === "B" ? "Bouteilles 75 cl" : "Bouteilles 75 cl à emporter", vins.map(p => tile(p, "B")), 2], ["Capsules", arts.map(p => tile(p, "B")), 1]])
    .filter(g => g[1].length);
  const tilesHTML = "<div class='vgroups'>" + groupes.map(g => "<div class='vgrp' style='--span:" + g[2] + "'><div class='vgrid'>" + g[1].join("") + "</div></div>").join("") + "</div>";
  const mine = (CAI.ventes || []).filter(v => v[1] === iso && (v[8] || adm));
  const last = mine[mine.length - 1], P = id => CAI.produits.find(p => p.id === id) || { nom: "?" };
  const lbl = v => isCau(v) ? v[5] + " caution" + (v[5] > 1 ? "s" : "") + " " + (v[3] === "P" ? "prise" : "rendue") + (v[5] > 1 ? "s" : "") + " · " + (v[10] === "C" ? "CB" : "espèces")
    : artById(v[2]) ? v[5] + " × " + escH(P(v[2]).nom) + (v[4] === "B" ? " · bar" : " · à emporter")
    : v[5] + " " + (v[3] === "C" ? "coupe" : "btl") + (v[5] > 1 ? "s" : "") + " " + escH(P(v[2]).nom) + (v[3] === "B" ? (v[4] === "B" ? " · bar" : " · à emporter") : "");
  const sgn = v => v[3] === "R" ? "−" : "+", c = va.cau, cpr = CAI.caution;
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
    tilesHTML + "</div></div><div class='vside'>" +
    "<div class='card cai'><div class='li' style='border:0'><span id='vlast'>" + (last ? "<b>" + sgn(last) + lbl(last) + "</b> · " + eur(last[5] * last[6]) : "<span style='color:var(--mut)'>Touche un article, saisis la quantité, valide.</span>") + "</span>" +
      (last && !ro ? "<button class='lnk' data-vun='" + last[0] + "'>Annuler</button>" : "") + "</div></div>" + cauCard +
    "<div class='card cai'><div class='ch'><b>Ventes du jour</b><b>" + eur(va.m + c.P - c.R) + "</b></div>" +
      "<div class='li'><span>Bar</span><b>" + eur(va.mB) + "</b></div><div class='li'><span>À emporter</span><b>" + eur(va.mE) + "</b></div>" +
      (c.nP || c.nR ? "<div class='li'><span>Verres non rendus <small style='color:var(--mut)'>(" + c.nP + " cautions prises, " + c.nR + " rendues)</small></span><b>" + eur(c.P - c.R) + "</b></div>" : "") +
      (rows ? "<div style='overflow-x:auto;margin-top:6px'><table class='stk'><tr><th></th><th>Coupes</th><th>Bar</th><th>Emp.</th><th>Montant</th></tr>" + rows + "</table></div>" : "") + "</div>" +
    offStatusHTML() +
    (mine.length ? "<details class='card cai fold' id='vlist'" + (VOPEN.vlist ? " open" : "") + "><summary><b>Dernières saisies</b><small>" + (adm ? "toutes" : "les miennes") + "</small></summary>" +
      mine.slice(-15).reverse().map(v => "<div class='li'><span>" + v[9] + " · " + (isCau(v) ? sgn(v) : "") + lbl(v) + (adm && !v[8] ? " <small>(" + escH(v[7]) + ")</small>" : "") + "</span><b>" + eur(v[5] * v[6]) + "</b>" + (ro ? "" : "<button class='clr' data-vdel='" + v[0] + "'>×</button>") + "</div>").join("") + "</details>" : "") +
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
  if (d.vt) {
    const [pid, fmt] = d.vt.split("|"), p = CAI.produits.find(x => x.id === +pid);
    if (!venPrix(p, fmt, VLIEU)) { infoBox("Prix " + (fmt === "C" ? "de la coupe" : "de la bouteille") + " non défini pour « " + escH(p.nom) + " ».<br><span style='font-size:15px;color:var(--mut)'>" + (role() === "admin" ? "Renseigne-le dans « Tarifs de cet événement », en bas." : "Demande à l'administrateur de le renseigner.") + "</span>", true); return true; }
    const lieu = fmt === "C" ? "B" : VLIEU;
    venPad({ titre: (fmt === "C" ? "Coupe" : isArt(p) ? "Article" : "Bouteille") + " · " + escH(p.nom) + (fmt === "B" ? (lieu === "B" ? " · bar" : " · à emporter") : ""), prix: venPrix(p, fmt, lieu), tuile: b,
      op: n => ({ fn: "ptg_vente_add", args: { p_iso: iso, p_pid: p.id, p_fmt: fmt, p_lieu: lieu, p_qte: n, p_prix: venPrix(p, fmt, lieu) } }) });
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
    if (d.vun) go(); else confirmBox("Annuler cette saisie ?<br><b>" + v[5] + " × " + (isCau(v) ? "caution " + (v[3] === "P" ? "prise" : "rendue") : escH((CAI.produits.find(p => p.id === v[2]) || {}).nom || "?")) + "</b> · " + eur(v[5] * v[6]), go, "Annuler la saisie");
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
  const t0 = st.ct || +ls.get("ptg-carton") || 6, cur = e ? e.debut : 0;
  const inp = (id, lab, v) => "<label style='display:flex;justify-content:space-between;align-items:center;gap:12px;margin:10px 0'><span>" + lab + "</span><input id='" + id + "' inputmode='numeric' value='" + (v == null || v === "" ? "" : v) + "' placeholder='0' style='width:96px;font:inherit;font-size:22px;text-align:center;padding:8px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'></label>";
  confirmBox("<b>Stock du matin · " + escH(p.nom) + "</b>" +
    "<div style='font-size:14px;color:var(--mut)'>Calculé d'après la veille : " + fmtEq(cur) + " btl" + (stHas(st.debut) ? " · comptage saisi : " + fmtEq(+st.debut) : "") + "</div>" +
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
    ? [op.cid, a.p_iso, null, a.p_sens, "B", a.p_qte, a.p_prix, WHO ? WHO.nom : "", true, hh, a.p_mode, op.cid, 1]
    : [op.cid, a.p_iso, a.p_pid, a.p_fmt, a.p_lieu, a.p_qte, a.p_prix, WHO ? WHO.nom : "", true, hh, null, op.cid, 1];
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
  CAI.ventes = CAI.ventes.filter(x => x !== v);
  if (v[12]) { // pas encore envoyée : on la retire simplement de la file
    const i = OFF.q.findIndex(o => o.k === "add" && o.cid === v[11]);
    if (i >= 0) OFF.q.splice(i, 1); else OFF.q.push({ k: "del", evt: EVT, cid: v[11] }); // en cours d'envoi : annulée après
  } else OFF.q.push({ k: "del", evt: EVT, id: v[0] });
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
  const quoi = cau ? a.p_qte + " caution(s) " + (a.p_sens === "P" ? "prise(s)" : "rendue(s)") + " · " + (a.p_mode === "C" ? "CB" : "espèces")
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
