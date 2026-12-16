// Coulisses — « Piloter » : des boutons pour Cocon, sans IA (plan validé le 18/10/2026).
// État en direct, relancer, pause, reprendre, journal d'un flux, alertes sur l'appareil, et « Mettre à jour Cocon maintenant » (29/10 :
// demande à Cocon de prendre tout de suite la dernière version de main, sans toucher à aucun flux). Aucune commande d'activation :
// un flux jamais lancé s'active dans l'éditeur de Cocon. Adresse et clé sont saisies sur l'appareil et y restent ;
// aucune adresse ni donnée dans ce code. Tout texte reçu est affiché avec textContent.
(function () {
  "use strict";
  var CLE = "coulisses-pilote", $ = function (id) { return document.getElementById(id); };
  var MOT = { actif: "actif", pause: "en pause", desactive: "désactivé" }, FORME = { actif: "ok", pause: "veille", desactive: "jamais" };
  var dernierEtat = null, enCours = false;

  function lire() { try { return JSON.parse(localStorage.getItem(CLE)); } catch (e) { return null; } }
  function ecrire(v) { try { localStorage.setItem(CLE, JSON.stringify(v)); } catch (e) {} }
  function el(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function msg(id, t, erreur) { $(id).textContent = t || ""; $(id).className = "msg" + (erreur ? " erreur" : ""); }

  // Règle de sécurité resserrée : une fois l'adresse connue, la page ne peut plus parler qu'à GitHub et à Cocon.
  function serrer(origine) {
    if (!origine || document.querySelector("meta[data-serre]")) return;
    try { origine = new URL(origine).origin; } catch (e) { return; }
    if (!/^https:/.test(origine)) return;
    var m = document.createElement("meta");
    m.httpEquiv = "Content-Security-Policy"; m.content = "connect-src https://api.github.com " + origine; m.setAttribute("data-serre", "1");
    document.head.appendChild(m);
  }

  // ─── Vues : sur téléphone, un onglet à la fois ; sur ordinateur, les deux colonnes (style.css) ───
  function vue(v) {
    document.body.classList.toggle("v-piloter", v === "piloter");
    $("vueEtat").setAttribute("aria-pressed", String(v !== "piloter"));
    $("vuePiloter").setAttribute("aria-pressed", String(v === "piloter"));
    if (v === "piloter" && !dernierEtat) charger();
  }
  $("vueEtat").addEventListener("click", function () { vue("etat"); history.replaceState(null, "", "#etat"); });
  $("vuePiloter").addEventListener("click", function () { vue("piloter"); history.replaceState(null, "", "#piloter"); });

  // ─── Appel à Cocon ───
  function appeler(corps) {
    var c = lire();
    if (!c) return Promise.reject(new Error(Connexion.ERREUR));
    return fetch(c.adresse + "/crochets/pilote", { method: "POST", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "content-type": "application/json", "x-cle-pilote": c.cle }, body: JSON.stringify(corps) })
      .catch(function () { throw new Error("Cocon injoignable (réseau, ou serveur arrêté)."); })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 403) throw Object.assign(new Error(Connexion.ERREUR), { cle: true });
          if (r.status === 429) throw new Error("Trop d'essais : réessaie dans quelques minutes.");
          if (r.status === 404 && !j.reponse) throw new Error("Le pilotage n'est pas activé sur Cocon (onglet « Pilotage » désactivé).");
          if (!r.ok || j.ok === false) throw new Error(j.reponse || ("Cocon a répondu " + r.status + "."));
          return j;
        });
      });
  }

  // ─── Affichage ───
  function heure(v) {
    if (!v) return "jamais passé";
    var d = new Date(String(v).replace(" ", "T"));
    if (isNaN(d)) return String(v);
    var hm = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === new Date().toDateString()) return hm;
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " " + hm;
  }

  function bouton(txt, cls, f) { var b = el("button", "bouton " + (cls || ""), txt); b.type = "button"; b.addEventListener("click", f); return b; }

  function geste(x, commande, question, d) {
    if (enCours) return;
    if (question && !window.confirm(question)) return;
    enCours = true; d.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    msg("msgP", "…");
    appeler({ commande: commande, onglet: x.id }).then(function (j) { msg("msgP", x.nom + " : " + (j.reponse || "fait")); })
      .catch(function (e) { msg("msgP", x.nom + " : " + e.message, true); })
      .then(function () { enCours = false; charger(true, x.id); });
  }

  function journal(x, boite, b) {
    b.disabled = true; boite.textContent = ""; boite.append(el("p", "vide", "Lecture du journal…"));
    appeler({ commande: "journal", onglet: x.id }).then(function (j) {
      boite.textContent = "";
      if (!j.lignes || !j.lignes.length) { boite.append(el("p", "vide", "Aucun passage au journal.")); return; }
      var l = el("ol", "journal");
      j.lignes.forEach(function (y) {
        var li = el("li", /^(ÉCHEC|REFUS)/.test(y.message) || y.niveau === "erreur" ? "ko" : "");
        li.append(el("span", "t", heure(y.t)), el("span", null, y.message)); l.append(li);
      });
      boite.append(l);
    }).catch(function (e) { boite.textContent = ""; boite.append(el("p", "msg erreur", e.message)); })
      .then(function () { b.disabled = false; });
  }

  // Diagnostic sans IA : Cocon lit le flux, le journal et les erreurs et rend une cause lisible ; Réparer n'exécute que l'action retenue
  // (relancer un flux actif, reprendre une pause posée d'ici, libérer un verrou). Aucune activation. Tout texte reçu en textContent.
  var VIEUX = "Commande inconnue.";
  function montrer(boite, j) {
    boite.textContent = "";
    boite.append(el("p", j.categorie === "ok" ? "msg" : "msg erreur", String(j.cause || "")));
    (j.indices || []).forEach(function (t) { boite.append(el("p", "vide", String(t))); });
    if (j.conseil) boite.append(el("p", "vide", "Que faire : " + j.conseil));
  }
  function reparation(x, j, boite) {
    var b = bouton("Réparer : " + j.action_libelle, "plein", function () {
      if (enCours || !window.confirm("Réparer « " + x.nom + " » : " + j.action_libelle.toLowerCase() + " ?")) return;
      enCours = true; b.disabled = true; boite.append(el("p", "vide", "Réparation en cours…"));
      appeler({ commande: "reparer", onglet: x.id }).then(function (r) {
        var v = r.verification;
        boite.append(el("p", v && v.statut === "ÉCHEC" ? "msg erreur" : "msg", x.nom + " : " + (r.reponse || "fait")));
        if (v) boite.append(el("p", v.statut === "ÉCHEC" ? "msg erreur" : "vide", v.statut + " — " + v.message));
      }).catch(function (e) { boite.append(el("p", "msg erreur", e.message)); })
        .then(function () { enCours = false; });
    });
    return b;
  }
  // Réparer = relire le diagnostic, puis proposer (avec confirmation) la seule action qu'il retient.
  function reparerFlux(x, boite, b) {
    boite.textContent = ""; b.disabled = true;
    return appeler({ commande: "diagnostiquer", onglet: x.id }).then(function (j) {
      montrer(boite, j);
      if (!j.action || j.action === "aucune") { boite.append(el("p", "vide", "Aucune réparation possible d'ici.")); return; }
      boite.append(reparation(x, j, boite));
    }).catch(function (e) {
      boite.append(el("p", "msg erreur", e.message === VIEUX ? "Cocon n'a pas encore le diagnostic complet : mets à jour le code du serveur." : e.message));
    }).then(function () { b.disabled = false; });
  }
  function diagnostic(x, boite, b) {
    boite.textContent = ""; b.disabled = true;
    appeler({ commande: "diagnostiquer", onglet: x.id }).then(function (j) {
      montrer(boite, j);
      if (j.action && j.action !== "aucune") boite.append(reparation(x, j, boite));
    }).catch(function (e) {
      if (e.message !== VIEUX) { boite.append(el("p", "msg erreur", e.message)); return; }
      // Cocon n'a pas encore la mise à jour : diagnostic de repli, journal seulement.
      boite.append(el("p", "vide", "Cocon n'a pas encore le diagnostic complet (code du serveur à mettre à jour). Dernière exécution : " + heure(x.dernier) + "."));
      (x.erreurs || []).forEach(function (e2) { boite.append(el("p", "msg erreur", "Erreur " + heure(e2.t) + " : " + e2.message)); });
      var jb = el("div"); boite.append(jb); journal(x, jb, b);
    }).then(function () { b.disabled = false; });
  }

  function flux(x, ouvert, panne) {
    var d = el("details", "flux"); d.dataset.id = x.id; if (ouvert || panne) d.open = true;
    var s = el("summary"), pt = el("i", "pt " + (x.erreurs && x.erreurs.length && x.etat === "actif" ? "panne" : FORME[x.etat]));
    pt.setAttribute("aria-hidden", "true");
    var q = el("span", "quand");
    q.append(el("span", "mot " + FORME[x.etat], MOT[x.etat] || x.etat), el("span", null, heure(x.dernier)));
    s.append(pt, el("span", "nom", x.nom), q);
    var box = el("div", "detail");
    (x.erreurs || []).forEach(function (e) { box.append(el("p", "msg erreur", "Erreur " + heure(e.t) + " : " + e.message)); });
    var actions = el("div", "ligne-actions");
    var diag = el("div", "boite-journal");
    if (panne && x.etat === "actif") {
      var bd = bouton("Diagnostiquer", "", function () { diagnostic(x, diag, bd); }); actions.append(bd);
      var br = bouton("Réparer", "plein", function () { reparerFlux(x, diag, br); }); actions.append(br);
    } else if (x.peut.relancer) actions.append(bouton("Relancer maintenant", "plein", function () { geste(x, "relancer", "Relancer « " + x.nom + " » maintenant ?", d); }));
    if (x.peut.pause) actions.append(bouton("Mettre en pause", "", function () { geste(x, "pause", "Mettre « " + x.nom + " » en pause ? Il ne tournera plus jusqu'à ce que tu le reprennes.", d); }));
    if (x.peut.reprendre) actions.append(bouton("Reprendre", "plein", function () { geste(x, "reprendre", null, d); }));
    var boite = el("div", "boite-journal"), bj = bouton("Journal", "discret", function () { journal(x, boite, bj); });
    actions.append(bj);
    if (x.etat === "desactive") box.append(el("p", "vide", "Jamais activé ou arrêté dans l'éditeur : il s'active dans l'éditeur de Cocon, pas d'ici."));
    else if (!x.peut.pause && x.etat === "actif") box.append(el("p", "vide", "Flux protégé : il ne se met pas en pause d'ici."));
    box.append(actions, diag, boite);
    d.append(s, box);
    return d;
  }

  function groupe(cible, titre, items, ouvertId, replie, panne) {
    if (!items.length) return;
    if (replie) {
      var d = el("details", "groupe-replie"), s = el("summary"), pt = el("i", "pt jamais"); pt.setAttribute("aria-hidden", "true");
      var q = el("span", "quand"); q.append(el("span", "mot jamais", items.length + " onglets"));
      s.append(pt, el("span", "nom", titre), q); d.append(s);
      var box = el("div", "detail"); items.forEach(function (x) { box.append(flux(x, x.id === ouvertId)); }); d.append(box);
      if (items.some(function (x) { return x.id === ouvertId; })) d.open = true;
      cible.append(d); return;
    }
    var tt = el("p", "groupe", titre); if (panne) tt.id = "pPannes"; cible.append(tt);
    items.forEach(function (x) { cible.append(flux(x, x.id === ouvertId, panne)); });
  }

  // Compteur du relais d'IA (16/12) : lecture seule, nombres seulement (textContent).
  function afficherIA(ia) {
    var c = $("cIA");
    if (!ia || ia.indisponible) { c.hidden = true; return; }
    c.hidden = false; $("iaQuand").textContent = ia.jour || "";
    var sig = $("iaSignal");
    sig.className = "msg" + (ia.openai_a_sec || ia.echec ? " erreur" : "");
    sig.textContent = ia.echec ? "Les trois IA ont échoué " + ia.echec + " fois aujourd'hui : des tâches seront reprises au passage suivant."
      : ia.openai_a_sec ? "OpenAI est à sec (crédit à recharger) : le secours a pris le relais."
      : ia.secours_actif ? "Le secours a pris le relais aujourd'hui (OpenAI a échoué par moments)." : "OpenAI répond : le secours n'a pas servi aujourd'hui.";
    $("iaCompte").textContent = "OpenAI " + (ia.openai || 0) + " · Gemini " + (ia.gemini || 0) + " · Haiku " + (ia.haiku || 0) + " · échecs " + (ia.echec || 0);
    $("iaHaiku").textContent = "Haiku : " + String(ia.haiku_euros || 0).replace(".", ",") + " € sur " + String(ia.plafond_haiku).replace(".", ",") + " € par jour.";
    // Pourquoi Haiku n'a pas répondu, et les dernières raisons d'échec (16/12) : tout en textContent.
    var r = ia.haiku_dernier_refus;
    $("iaRefus").textContent = r ? "Dernier refus de Haiku (" + heure(r.heure) + ") : " + (r.motif || "motif inconnu")
      : ia.haiku_cle === false ? "Haiku : la clé Anthropic n'est pas posée sur Cocon : il ne peut pas répondre."
      : "Haiku : aucun refus noté (clé posée" + (ia.haiku_appels ? ", " + ia.haiku_appels + " réponse(s) aujourd'hui" : ", pas encore sollicité") + ").";
    var det = $("iaPourquoi"), box = $("iaEchecs"), liste = Array.isArray(ia.echecs) ? ia.echecs : [];
    box.textContent = ""; det.hidden = !liste.length;
    det.querySelector(".nom").textContent = "Pourquoi les échecs : " + liste.length + " dernier" + (liste.length > 1 ? "s" : "");
    liste.forEach(function (x) {
      var b = el("div", "echec-ia");
      b.append(el("p", "", heure(x.heure) + " · " + (x.workflow || "?") + " · « " + (x.noeud || "?") + " »"));
      var ul = el("ul", ""); (x.motifs || []).forEach(function (m) { ul.append(el("li", "", m)); }); b.append(ul); box.append(b);
    });
  }

  function afficher(e, ouvertId) {
    dernierEtat = e; if (!majEnCours) chargerMaj();
    $("pRelier").hidden = true; $("pContenu").hidden = false;
    $("pQuand").textContent = "EN DIRECT · " + heure(e.maj); afficherIA(e.ia);
    var l = $("pListe"); l.textContent = "";
    if (!e.journal_lu) l.append(el("p", "msg erreur", "Journal illisible pour l'instant : les derniers passages ne s'affichent pas."));
    var o = e.onglets || [], par = function (f) { return o.filter(f).sort(function (a, b) { return a.nom.localeCompare(b.nom, "fr"); }); };
    var souci = par(function (x) { return x.etat === "actif" && x.erreurs && x.erreurs.length; });
    groupe(l, "En panne", souci, ouvertId, false, true);
    groupe(l, "En pause", par(function (x) { return x.etat === "pause"; }), ouvertId);
    var actifs = par(function (x) { return x.etat === "actif" && !(x.erreurs && x.erreurs.length); }), fam = {};
    actifs.forEach(function (x) { (fam[x.famille] = fam[x.famille] || []).push(x); });
    Object.keys(fam).sort().forEach(function (f) { groupe(l, f + " · " + fam[f].length + " actifs", fam[f], ouvertId); });
    groupe(l, "Désactivés", par(function (x) { return x.etat === "desactive"; }), ouvertId, true);
    if (!o.length) l.append(el("p", "vide", "Aucun onglet lu."));
  }

  function charger(silencieux, ouvertId) {
    var c = lire();
    if (!c) { $("pRelier").hidden = false; $("pContenu").hidden = true; return Promise.resolve(); }
    if (!silencieux) msg("msgP", "Lecture de l'état…");
    return appeler({ commande: "etat" }).then(function (e) { if (!silencieux) msg("msgP", ""); afficher(e, ouvertId); })
      .catch(function (err) {
        if (err.cle || !dernierEtat) { $("pRelier").hidden = false; $("pContenu").hidden = !dernierEtat; msg("msgPRelier", err.message, true); }
        msg("msgP", err.message, true);
      });
  }

  // ─── Pannes de la colonne État : Diagnostiquer et Réparer (les boutons sont dans app.js, le travail ici) ───
  // `relier` ouvre l'écran Connexion ; sans pilotage connecté, chaque bouton le propose au lieu de ne rien faire.
  function sansPilotage(boite, relier) {
    boite.textContent = "";
    boite.append(el("p", "msg erreur", "Le pilotage n'est pas connecté sur cet appareil : ouvre Connexion pour saisir l'adresse et la clé."));
    boite.append(bouton("Ouvrir Connexion", "plein", relier));
  }
  function trouver(e, nom) {
    var n = String(nom || "").trim().toLowerCase();
    return (e.onglets || []).filter(function (o) { return String(o.nom || "").trim().toLowerCase() === n; })[0] || null;
  }
  // Lit l'état en direct puis rend le flux qui porte ce nom (null si la panne n'est pas un flux de Cocon : sauvegarde, routine, app).
  function fluxDe(p) { return appeler({ commande: "etat" }).then(function (e) { afficher(e); return trouver(e, p.nom); }); }
  // Pannes qui ne sont pas un flux de Cocon (app, sauvegarde, routine) : pas de réparation d'ici, mais où regarder.
  var AILLEURS = {
    app: "C'est un contrôle de l'app : ouvre les exécutions du dépôt de l'app sur GitHub, lis l'étape en échec, corrige le code ; ne publie rien avant que le contrôle soit vert.",
    sauvegarde: "C'est une sauvegarde : relance son script de sauvegarde sur ton ordinateur et lis la dernière ligne ajoutée au journal des sauvegardes.",
    routine: "Ce n'est pas un flux de Cocon connu d'ici : lis la ligne du journal de cette routine.",
    assistant: "Cet assistant n'est pas reconnu parmi les flux de Cocon : il est peut-être arrêté ou renommé."
  };
  function pasUnFlux(boite, p) {
    boite.append(el("p", "msg erreur", "Ce n'est pas un flux de Cocon : rien à relancer d'ici."));
    boite.append(el("p", "vide", "Que faire : " + (AILLEURS[p && p.source] || AILLEURS.routine)));
  }

  function diagnostiquer(p, boite, b, relier) {
    if (!lire()) { sansPilotage(boite, relier); return; }
    boite.textContent = ""; boite.append(el("p", "vide", "Dernière exécution : " + (p.depuis || heure(p.dernier)) + "."));
    b.disabled = true;
    fluxDe(p).then(function (x) {
      if (!x) { if (p.detail) boite.append(el("p", "msg erreur", p.detail)); pasUnFlux(boite, p); return; }
      var z = el("div"); boite.append(z); diagnostic(x, z, b);
    }).catch(function (e) { boite.append(el("p", "msg erreur", e.message)); })
      .then(function () { b.disabled = false; });
  }

  // « Réparer » = diagnostiquer, puis exécuter seulement l'action que le diagnostic retient (avec confirmation).
  function reparer(p, boite, b, relier) {
    if (!lire()) { sansPilotage(boite, relier); return; }
    boite.textContent = ""; b.disabled = true;
    fluxDe(p).then(function (x) {
      if (!x) { pasUnFlux(boite, p); return; }
      return reparerFlux(x, boite, b);
    }).catch(function (e) { boite.append(el("p", "msg erreur", e.message)); })
      .then(function () { b.disabled = false; });
  }
  window.Pilotage = { diagnostiquer: diagnostiquer, reparer: reparer };

  // ─── Code de Cocon : « Mettre à jour Cocon maintenant » ───
  var majEnCours = false;
  var MOT_MAJ = { succes: "à jour", a_jour: "à jour", echec: "échec (ancien code remis en place)", en_cours: "en cours" };
  function etatMaj(r) {
    var m = r && r.maj_code;
    if (r && r.en_attente) return "Demande envoyée : Cocon la prend dans la minute.";
    if (!m || !m.t) return "Aucune mise à jour enregistrée pour l'instant.";
    return "Dernière : " + heure(m.t) + " · " + (MOT_MAJ[m.etat] || m.etat) + (m.sha ? " · version " + String(m.sha).slice(0, 7) : "") + ". " + String(m.message || "");
  }
  function chargerMaj() {
    return appeler({ commande: "maj_code" }).then(function (r) { $("majEtat").textContent = etatMaj(r); return r; })
      .catch(function (e) {
        $("majEtat").textContent = e.message === "Commande inconnue." ? "Cocon n'a pas encore cette commande : le code du serveur doit d'abord être mis à jour (automatique, 15 min)." : e.message;
        return null;
      });
  }
  function attendreMaj(avant, essais) {
    return new Promise(function (ok) { setTimeout(ok, 5000); }).then(chargerMaj).then(function (r) {
      var m = r && r.maj_code;
      if (m && m.t !== avant && m.etat !== "en_cours") { msg("msgMaj", m.etat === "echec" ? "La mise à jour a échoué : l'ancien code est remis en place." : "Cocon est à jour.", m.etat === "echec"); return; }
      if (essais <= 1) { msg("msgMaj", "Pas de réponse du serveur après 3 minutes : regarde la ligne ci-dessus, ou réessaie.", true); return; }
      return attendreMaj(avant, essais - 1);
    });
  }
  $("btnMajCode").addEventListener("click", function () {
    if (majEnCours) return;
    if (!window.confirm("Mettre à jour Cocon avec la dernière version de main ? Aucun flux ne sera activé ni arrêté ; si les tests échouent, l'ancien code est remis en place.")) return;
    majEnCours = true; $("btnMajCode").disabled = true; msg("msgMaj", "Envoi de la demande…");
    var avant = null;
    chargerMaj().then(function (r) { avant = r && r.maj_code ? r.maj_code.t : null; return appeler({ commande: "maj_code", lancer: true }); })
      .then(function (j) { msg("msgMaj", j.reponse || "Demande envoyée."); return attendreMaj(avant, 36); })
      .catch(function (e) { msg("msgMaj", e.message, true); })
      .then(function () { majEnCours = false; $("btnMajCode").disabled = false; });
  });

  // ─── Relier, oublier ───
  $("btnPMaj").addEventListener("click", function () { charger(); });
  // Même chemin que « Oublier » de l'écran État (app.js) : la clé de pilotage est dans la connexion commune, qui se réadopte sinon.
  $("btnPOublier").addEventListener("click", function () {
    if (!window.confirm("Oublier la connexion sur cet appareil ? La carte de vie et LIFE, sur cet appareil, perdent aussi leur connexion.")) return;
    window.Coulisses.oublier();
    location.reload();
  });

  // ─── Alertes (Web Push envoyé par Cocon) ───
  function cleOctets(b64) { var s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)), o = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; }
  $("btnAlertes").addEventListener("click", function () {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { msg("msgAlertes", "Cet appareil ne reçoit pas les alertes des apps web. Sur iPhone : ajoute d'abord Coulisses à l'écran d'accueil.", true); return; }
    msg("msgAlertes", "…");
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error("Notifications refusées : autorise-les dans les réglages du navigateur.");
      return Promise.all([appeler({ action: "push_cle" }), navigator.serviceWorker.ready]);
    }).then(function (r) {
      return r[1].pushManager.getSubscription().then(function (a) { return a || r[1].pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleOctets(r[0].cle) }); });
    }).then(function (ab) {
      return appeler({ action: "push_abonne", app: "coulisses", abonnement: ab.toJSON(), appareil: matchMedia("(min-width:900px) and (pointer:fine)").matches ? "ordinateur" : "telephone" });
    }).then(function () { msg("msgAlertes", "Alertes activées sur cet appareil."); })
      .catch(function (e) { msg("msgAlertes", e.message, true); });
  });

  // ─── Départ ───
  if (location.hash === "#piloter") vue("piloter"); else vue("etat");
  document.addEventListener("visibilitychange", function () { if (!document.hidden && dernierEtat) charger(true); });
  if (matchMedia("(min-width:900px) and (pointer:fine)").matches) charger();
})();
