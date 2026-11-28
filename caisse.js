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
const COUPES = 6, VOPEN = {}; // coupes par bouteille 75 cl
// ventes : [id, iso, pid, fmt, lieu, qte, prix, par, mienne, heure, mode]
// fmt : C coupe, B bouteille, P caution prise, R caution rendue (mode E espèces / C CB)
const isCau = v => v[3] === "P" || v[3] === "R";
// Article (ex. série de capsules) : vendu à l'unité, un seul prix, pas de coupe ni d'équivalent bouteille
const isArt = p => p && p.type === "article";
const artById = id => isArt(((CAI && CAI.produits) || []).find(p => p.id === id));
function venAgg(iso) {
  const r = { m: 0, mB: 0, mE: 0, n: 0, p: {}, cau: { P: 0, R: 0, E: 0, C: 0, nP: 0, nR: 0, circ: 0 } };
  for (const v of (CAI && CAI.ventes) || []) {
    if (isCau(v)) { // cautions : solde par mode de paiement, et verres en circulation cumulés jusqu'à ce jour
      if (v[1] <= iso) r.cau.circ += v[3] === "P" ? v[5] : -v[5];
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
  const esp = BILLETS.concat(PIECES).reduce((s, v) => s + v * (+((d.billets || {})[v] || (d.pieces || {})[v] || 0)), 0);
  const cb = (d.cb || []).reduce((s, v) => s + v, 0), ch = (d.cheques || []).reduce((s, v) => s + v, 0);
  const nettes = esp - (d.fond || 0), cau = venAgg(iso).cau, ca = nettes + cb + ch; // les cautions non rendues = verres vendus : comptées dans le CA
  let btl = 0, valStock = 0; const lignes = {};
  for (const p of produits) {
    const st = (d.stock || {})[p.id] || {}, rest = st.restant == null || st.restant === "" ? null : +st.restant;
    const vendu = rest == null ? null : (+st.debut || 0) + (+st.entrees || 0) - rest;
    const pe = isArt(p) ? (p.prix || 0) : p.emp != null ? p.emp : (p.prix || 0), val = rest == null ? null : rest * pe; // valeur au prix à emporter
    lignes[p.id] = { vendu, val, pe };
    if (vendu != null && !isArt(p)) btl += vendu;
    if (val != null) valStock += val;
  }
  const va = venAgg(iso);
  for (const p of produits) lignes[p.id].cpt = !va.p[p.id] ? 0 : isArt(p) ? va.p[p.id].bB + va.p[p.id].bE : va.p[p.id].eq;
  const caVen = va.m + va.cau.E + va.cau.C;
  return { esp, cb, ch, nettes, cau, ca, btl, valStock, lignes, caVen, nVen: va.n + va.cau.nP + va.cau.nR, ecartVen: ca - caVen };
}
// Stock restant de la veille (dernier jour saisi avant) pour préremplir le stock de début
function caiPrevRestant(iso, pid) {
  const prev = Object.keys(CAI.jours).filter(k => k < iso).sort().reverse();
  for (const k of prev) { const st = ((CAI.jours[k].data || {}).stock || {})[pid]; if (st && st.restant != null && st.restant !== "") return +st.restant; }
  return null;
}
async function loadCaisse(force) {
  if (!EVT || caiLoading) return;
  if (CAI && CAI.evt === EVT && !force) return renderCaisse();
  if (CD && CD.iso && caiTimer) force = false;
  caiLoading = true;
  try {
    const r = await rpc("ptg_caisse", { p_evt: EVT });
    const same = CAI && CAI.evt === EVT;
    CAI = { evt: EVT, produits: r.produits, jours: {}, ventes: r.ventes || [], caution: r.caution, t: Date.now() };
    for (const j of r.jours) CAI.jours[j.iso] = j;
    if (!same) CD = null;
  } catch (e) { $("caisse").innerHTML = "<div class='card' style='color:var(--warn)'>" + escH(explain(e)) + "</div>"; caiLoading = false; return; }
  caiLoading = false; renderCaisse();
}
function caiDay() {
  const today = isoOf(NOW());
  if (!CDAY || !rowByIso(CDAY)) CDAY = rowByIso(today) ? today : (DAYS.length ? (today < DAYS[0].iso ? DAYS[0].iso : DAYS[DAYS.length - 1].iso) : "");
  return CDAY;
}
function caiData() {
  if (CD && CD.iso === CDAY) return CD;
  const j = CAI.jours[CDAY], d = JSON.parse(JSON.stringify((j && j.data) || {}));
  d.billets = d.billets || {}; d.pieces = d.pieces || {}; d.cb = d.cb || []; d.cheques = d.cheques || []; d.stock = d.stock || {};
  for (const p of CAI.produits) {
    const st = d.stock[p.id] = d.stock[p.id] || {};
    if (st.debut == null) { const pr = caiPrevRestant(CDAY, p.id); st.debut = pr == null ? "" : pr; }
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
  const stock = "<div class='card cai'><div class='ch'><b>Stock (bouteilles 75 cl)</b><b data-tot='btl'></b></div><div style='overflow-x:auto'><table class='stk'><tr><th></th><th>Début</th><th>Réassort</th><th>Restant</th><th>Vendu</th><th>Compteur</th><th>Valeur</th></tr>" +
    CAI.produits.map(p => { const st = d.stock[p.id];
      return "<tr><td><b>" + escH(p.nom) + "</b><br><small>" + eur(isArt(p) ? p.prix : p.emp != null ? p.emp : p.prix) + (isArt(p) ? " l'unité" : "") + "</small></td>" + ["debut", "entrees", "restant"].map(f => "<td><input inputmode='numeric' data-stk='" + p.id + "|" + f + "' value='" + (st[f] === "" || st[f] == null ? "" : st[f]) + "' placeholder='" + (f === "restant" ? "?" : "0") + "'" + dis + "></td>").join("") +
        "<td data-v='" + p.id + "'></td><td data-c='" + p.id + "'></td><td data-m='" + p.id + "'></td></tr>"; }).join("") + "</table></div>" +
    "<div style='font-size:12px;color:var(--mut);margin-top:6px'>Vendu = début + réassort − restant compté. Le début est repris du restant de la veille. Compteur = bouteilles d'après le compteur de ventes (" + COUPES + " coupes = 1 bouteille). Valeur = restant × prix à emporter.</div><div class='li big2' style='margin-top:6px'><span>Valeur du stock restant</span><b data-tot='val'></b></div></div>";
  const head = "<div class='card'><select id='cday' style='width:100%;font:inherit;font-size:16px;padding:9px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink)'>" + opts + "</select>" + seg + "</div>";
  if (CMODE === "compteur") { el.innerHTML = head + venHTML(iso, ro); if (Date.now() - CAI.t > 30000) loadCaisse(true); return; }
  el.innerHTML = head +
    "<div class='note' id='cnote' style='" + (ro ? "background:var(--acc2);color:var(--acc)" : "") + "'>" + (ro ? "Journée validée par " + escH(C.par || "?") + ". Lecture seule." : C.maj ? "Brouillon enregistré" + (C.par ? " par " + escH(C.par) : "") + " — enregistrement automatique." : "Nouvelle journée — enregistrement automatique à chaque saisie.") + "</div>" +
    "<div class='card cai'><div class='ch'><b>Fond de caisse</b></div><div class='li'><span>Fond du matin</span><input inputmode='decimal' data-fond value='" + eurIn(d.fond) + "' placeholder='0,00'" + dis + " style='max-width:120px;text-align:right'></div></div>" +
    "<div class='card cai'><div class='ch'><b>Espèces comptées</b><b data-tot='esp'></b></div><table class='cnt'><tr><th colspan='3' style='text-align:left'>Billets</th></tr>" + BILLETS.map(v => step("billets", v)).join("") +
    "<tr><th colspan='3' style='text-align:left'>Pièces</th></tr>" + PIECES.map(v => step("pieces", v)).join("") + "</table></div>" +
    liste("cb", "Cartes bancaires", "CB") + liste("cheques", "Chèques", "Chèque") + stock +
    "<div class='card cai' id='crecap'></div>" +
    (ro ? (role() === "admin" ? "<button class='big' id='creopen' style='background:var(--warn)'>Rouvrir la journée</button>" : "")
        : "<button class='big' id='cvalid'>Valider la journée</button>") +
    "<button class='big' id='cexp' style='background:var(--card);color:var(--acc);border:1px solid var(--acc)'>Exporter le journal (.xlsx)</button>";
  caiTotals();
}
function caiTotals() {
  if (!CD) return; const d = CD.d, k = caiCalc(d, CAI.produits, CD.iso), el = $("caisse");
  const set = (sel, t) => { const n = el.querySelector(sel); if (n) n.textContent = t; };
  set("[data-tot='esp']", eur(k.esp)); set("[data-tot='cb']", eur(k.cb)); set("[data-tot='cheques']", eur(k.ch)); set("[data-tot='btl']", k.btl + " btl vendues"); set("[data-tot='val']", eur(k.valStock));
  for (const g of ["billets", "pieces"]) for (const v of (g === "billets" ? BILLETS : PIECES)) set("[data-sub='" + g + "|" + v + "']", eur(v * (+d[g][v] || 0)));
  for (const p of CAI.produits) { const l = k.lignes[p.id]; set("[data-v='" + p.id + "']", l.vendu == null ? "—" : l.vendu); set("[data-m='" + p.id + "']", l.val == null ? "" : eur(l.val));
    const c = el.querySelector("[data-c='" + p.id + "']"); if (c) { c.textContent = l.cpt ? fmtEq(l.cpt) : "—"; c.style.color = l.vendu != null && l.cpt && Math.abs(l.vendu - l.cpt) >= 1 ? "var(--warn)" : ""; } }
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
function caiSave(cloture) {
  clearTimeout(caiTimer); setSync("loading", "Enregistrement…");
  caiTimer = setTimeout(async () => {
    const C = CD; if (!C) return;
    try {
      await rpc("ptg_caisse_save", { p_evt: EVT, p_iso: C.iso, p_data: C.d, p_cloture: !!cloture });
      CAI.jours[C.iso] = { iso: C.iso, data: JSON.parse(JSON.stringify(C.d)), cloture: !!cloture, par: WHO.nom, maj: new Date().toISOString() };
      setSync("ok", "Caisse enregistrée");
      const n = $("cnote"); if (n && !cloture) n.textContent = "Brouillon enregistré à " + hm(new Date()) + " — enregistrement automatique.";
      if (cloture !== undefined) { CD = null; renderCaisse(); if (cloture) infoBox("Journée du " + rowByIso(C.iso).label + " validée."); }
    } catch (e) { setSync("local", "Caisse non enregistrée"); infoBox(escH(explain(e)), true); }
  }, cloture === undefined ? 800 : 0);
}
function caiInit() {
  const el = $("caisse");
  el.addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.tarif) return;
    if (!CD || CD.cloture) return; const d = CD.d;
    if (t.dataset.cnt) { const [g, v] = t.dataset.cnt.split("|"); d[g][v] = Math.max(0, parseInt(t.value) || 0); }
    else if (t.dataset.stk) { const [pid, f] = t.dataset.stk.split("|"); d.stock[pid][f] = t.value === "" ? "" : Math.max(0, parseInt(t.value) || 0); }
    else if (t.hasAttribute("data-fond")) d.fond = parseEur(t.value);
    else return;
    caiTotals(); caiSave();
  });
  el.addEventListener("toggle", e => { if (e.target.id) VOPEN[e.target.id] = e.target.open; }, true);
  el.addEventListener("change", e => { if (e.target.id === "cday") { CDAY = e.target.value; CD = null; renderCaisse(); } });
  el.addEventListener("click", e => {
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
    ["Date", "Fond", "Espèces comptées", "Espèces du jour", "CB", "Chèques", "dont verres non rendus (esp.)", "dont verres non rendus (CB)", "CA caisse", "CA compteur", "Écart / compteur", "Validée"].map(H)];
  const rk = [[{ v: "Compteur de ventes — " + PER().libelle, s: "title" }], [], ["Date", "Cuvée / article", "Coupes (bar)", "Bar (btl ou unités)", "À emporter (btl ou unités)", "Équivalent btl", "Montant"].map(H)];
  const totK = { cB: 0, bB: 0, bE: 0, eq: 0, m: 0 };
  const rq = [[{ v: "Cautions verres — " + PER().libelle + (CAI.caution ? " (" + eur(CAI.caution) + " par verre)" : ""), s: "title" }], [],
    ["Date", "Cautions prises", "Cautions rendues", "Verres non rendus (esp.)", "Verres non rendus (CB)", "Verres non rendus (total, dans le CA)", "Verres non revenus (cumul)"].map(H)];
  const totQ = { nP: 0, nR: 0, E: 0, C: 0 };
  const rv = [[{ v: "Bouteilles vendues d'après le stock — " + PER().libelle, s: "title" }], [], ["Date"].concat(P2.map(p => p.nom + (isArt(p) ? " (unités)" : "")), ["Total btl (cuvées)"]).map(H)];
  const rs = [[{ v: "Stock restant compté — " + PER().libelle, s: "title" }], [], ["Date"].concat(P2.map(p => p.nom), ["Valeur (prix à emporter)"]).map(H)];
  const tot = { fond: 0, esp: 0, nettes: 0, cb: 0, ch: 0, ca: 0, caVen: 0, ecartVen: 0, cauE: 0, cauC: 0 }, totV = {}, totB = { b: 0, m: 0 };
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
    rc.push([T(lab), { v: (d.fond || 0) / 100, s: "eur" }, { v: k.esp / 100, s: "eur" }, { v: k.nettes / 100, s: "eur" }, { v: k.cb / 100, s: "eur" }, { v: k.ch / 100, s: "eur" }, { v: k.cau.E / 100, s: "eur" }, { v: k.cau.C / 100, s: "eur" }, { v: k.ca / 100, s: "eur" }, { v: k.caVen / 100, s: "eur" }, { v: k.ecartVen / 100, s: "eur" }, T(j.cloture ? "oui (" + (j.par || "") + ")" : "non")]);
    rv.push([T(lab)].concat(P2.map(p => { const x = k.lignes[p.id].vendu; if (x != null) totV[p.id] = (totV[p.id] || 0) + x; return x == null ? T("") : { v: x, s: "int" }; }), [{ v: k.btl, s: "int" }]));
    totB.b += k.btl;
    rs.push([T(lab)].concat(P2.map(p => { const st = (d.stock || {})[p.id] || {}; return st.restant === "" || st.restant == null ? T("") : { v: +st.restant, s: "int" }; }), [{ v: k.valStock / 100, s: "eur" }]));
  }
  rc.push([{ v: "TOTAL", s: "tot" }, { v: "", s: "tot" }, { v: tot.esp / 100, s: "totEur" }, { v: tot.nettes / 100, s: "totEur" }, { v: tot.cb / 100, s: "totEur" }, { v: tot.ch / 100, s: "totEur" }, { v: tot.cauE / 100, s: "totEur" }, { v: tot.cauC / 100, s: "totEur" }, { v: tot.ca / 100, s: "totEur" }, { v: tot.caVen / 100, s: "totEur" }, { v: tot.ecartVen / 100, s: "totEur" }, { v: "", s: "tot" }]);
  rv.push([{ v: "TOTAL", s: "tot" }].concat(P2.map(p => ({ v: totV[p.id] || 0, s: "totInt" })), [{ v: totB.b, s: "totInt" }]));
  const sheets = ([
    { name: "Caisse", widths: [28, 11, 16, 15, 12, 12, 16, 13, 13, 13, 14, 18], rows: rc },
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
  const va = venAgg(iso), adm = role() === "admin", dis = ro ? " disabled" : "";
  const tiles = [];
  for (const p of CAI.produits) for (const fmt of VLIEU === "B" && !isArt(p) ? ["C", "B"] : ["B"]) {
    const pr = venPrix(p, fmt, VLIEU), x = va.p[p.id] || {}, n = fmt === "C" ? x.cB : VLIEU === "B" ? x.bB : x.bE;
    tiles.push("<button class='vt' data-vt='" + p.id + "|" + fmt + "'" + dis + (pr ? "" : " style='opacity:.5'") + ">" + (n ? "<span class='vn'>" + n + "</span>" : "") +
      "<b>" + escH(p.nom) + "</b><small>" + (fmt === "C" ? "Coupe" : isArt(p) ? "À l'unité" : "Bouteille 75 cl") + "</small>" +
      "<span class='vp'>" + (pr ? eur(pr) : "Prix à définir") + "</span></button>");
  }
  const mine = (CAI.ventes || []).filter(v => v[1] === iso && (v[8] || adm));
  const last = mine[mine.length - 1], P = id => CAI.produits.find(p => p.id === id) || { nom: "?" };
  const lbl = v => isCau(v) ? v[5] + " caution" + (v[5] > 1 ? "s" : "") + " " + (v[3] === "P" ? "prise" : "rendue") + (v[5] > 1 ? "s" : "") + " · " + (v[10] === "C" ? "CB" : "espèces")
    : artById(v[2]) ? v[5] + " × " + escH(P(v[2]).nom) + (v[4] === "B" ? " · bar" : " · à emporter")
    : v[5] + " " + (v[3] === "C" ? "coupe" : "btl") + (v[5] > 1 ? "s" : "") + " " + escH(P(v[2]).nom) + (v[3] === "B" ? (v[4] === "B" ? " · bar" : " · à emporter") : "");
  const sgn = v => v[3] === "R" ? "−" : "+", c = va.cau, cpr = CAI.caution;
  const cauCard = "<div class='card cai'><div class='ch'><b>Caution verres</b><small style='color:var(--mut)'>" + (cpr ? eur(cpr) + " par verre" : "montant à définir") + "</small></div>" +
    "<div class='vgrid' style='margin-top:4px'>" + [["P", "Caution prise", c.nP], ["R", "Caution rendue", c.nR]].map(([k, t, n]) =>
      "<button class='vt' data-vc='" + k + "'" + dis + (cpr ? "" : " style='opacity:.5'") + ">" + (n ? "<span class='vn'>" + n + "</span>" : "") + "<b>" + t + "</b><small>espèces ou CB</small><span class='vp'>" + (k === "R" ? "−" : "+") + (cpr ? eur(cpr) : "?") + "</span></button>").join("") + "</div>" +
    "<div class='li' style='margin-top:8px'><span>Verres en circulation (cumul)</span><b>" + c.circ + "</b></div></div>";
  const rows = CAI.produits.filter(p => va.p[p.id]).map(p => { const x = va.p[p.id];
    return "<tr><td>" + escH(p.nom) + "</td><td>" + (x.cB || "") + "</td><td>" + (x.bB || "") + "</td><td>" + (x.bE || "") + "</td><td>" + eur(x.m) + "</td></tr>"; }).join("");
  return (ro ? "<div class='note'>Journée validée : ventes verrouillées." + (adm ? " Rouvre-la depuis « Comptage du soir »." : "") + "</div>" : "") +
    "<div class='card cai'><div class='sg'><button data-vl='B' class='" + (VLIEU === "B" ? "on" : "") + "'>Bar</button><button data-vl='E' class='" + (VLIEU === "E" ? "on" : "") + "'>À emporter</button></div>" +
    "<div class='vgrid'>" + tiles.join("") + "</div></div>" + cauCard +
    "<div class='card cai'><div class='li' style='border:0'><span id='vlast'>" + (last ? "<b>" + sgn(last) + lbl(last) + "</b> · " + eur(last[5] * last[6]) : "<span style='color:var(--mut)'>Touche un article, saisis la quantité, valide.</span>") + "</span>" +
      (last && !ro ? "<button class='lnk' data-vun='" + last[0] + "'>Annuler</button>" : "") + "</div></div>" +
    "<div class='card cai'><div class='ch'><b>Ventes du jour</b><b>" + eur(va.m + c.P - c.R) + "</b></div>" +
      "<div class='li'><span>Bar</span><b>" + eur(va.mB) + "</b></div><div class='li'><span>À emporter</span><b>" + eur(va.mE) + "</b></div>" +
      (c.nP || c.nR ? "<div class='li'><span>Verres non rendus <small style='color:var(--mut)'>(" + c.nP + " cautions prises, " + c.nR + " rendues)</small></span><b>" + eur(c.P - c.R) + "</b></div>" : "") +
      (rows ? "<div style='overflow-x:auto;margin-top:6px'><table class='stk'><tr><th></th><th>Coupes</th><th>Bar</th><th>Emp.</th><th>Montant</th></tr>" + rows + "</table></div>" : "") + "</div>" +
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
      "<button class='lnk' data-tsave style='margin-top:8px'>Enregistrer les tarifs</button></details>" : "");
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
    vBusy = true; o.tuile.classList.add("pend");
    o.envoi(n, mode)
      .then(v => { CAI.ventes.push(v); setSync("ok", "Enregistré"); })
      .catch(e => infoBox("Saisie <b>non enregistrée</b> : " + escH(explain(e)), true))
      .finally(() => { vBusy = false; renderCaisse(); });
  };
  show();
}
function venClick(b) {
  const d = b.dataset, iso = CDAY;
  if (d.vl) { VLIEU = d.vl; renderCaisse(); return true; }
  if (d.vt) {
    const [pid, fmt] = d.vt.split("|"), p = CAI.produits.find(x => x.id === +pid);
    if (!venPrix(p, fmt, VLIEU)) { infoBox("Prix " + (fmt === "C" ? "de la coupe" : "de la bouteille") + " non défini pour « " + escH(p.nom) + " ».<br><span style='font-size:15px;color:var(--mut)'>" + (role() === "admin" ? "Renseigne-le dans « Tarifs de cet événement », en bas." : "Demande à l'administrateur de le renseigner.") + "</span>", true); return true; }
    const lieu = fmt === "C" ? "B" : VLIEU;
    venPad({ titre: (fmt === "C" ? "Coupe" : isArt(p) ? "Article" : "Bouteille") + " · " + escH(p.nom) + (fmt === "B" ? (lieu === "B" ? " · bar" : " · à emporter") : ""), prix: venPrix(p, fmt, lieu), tuile: b,
      envoi: n => rpc("ptg_vente_add", { p_evt: EVT, p_iso: iso, p_pid: p.id, p_fmt: fmt, p_lieu: lieu, p_qte: n }) });
    return true;
  }
  if (d.vc) {
    if (!CAI.caution) { infoBox("Montant de la caution non défini.<br><span style='font-size:15px;color:var(--mut)'>" + (role() === "admin" ? "Renseigne-le dans « Tarifs de cet événement », en bas." : "Demande à l'administrateur de le renseigner.") + "</span>", true); return true; }
    venPad({ titre: d.vc === "P" ? "Caution prise" : "Caution rendue", prix: CAI.caution, signe: d.vc === "R" ? "−" : "", modes: true, tuile: b,
      envoi: (n, mode) => rpc("ptg_caution_add", { p_evt: EVT, p_iso: iso, p_sens: d.vc, p_mode: mode, p_qte: n }) });
    return true;
  }
  if (d.vun || d.vdel) {
    const id = +(d.vun || d.vdel), v = CAI.ventes.find(x => x[0] === id); if (!v) return true;
    const go = () => rpc("ptg_vente_annuler", { p_evt: EVT, p_id: id })
      .then(() => { CAI.ventes = CAI.ventes.filter(x => x[0] !== id); setSync("ok", "Vente annulée"); renderCaisse(); })
      .catch(e => infoBox(escH(explain(e)), true));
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
