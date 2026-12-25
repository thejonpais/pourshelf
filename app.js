/* PourShelf - static, offline-friendly bottle rating & price tracker. No keys, no accounts. */
(function () {
  "use strict";
  var KEY = "pourshelf-v1";
  var CATS = ["Bourbon & Rye", "Whiskey & Scotch", "Tequila & Mezcal", "Rum", "Gin", "Vodka & Aperitifs"];
  var PILLS = [["all", "All"], ["Bourbon & Rye", "Bourbon & Rye"], ["Whiskey & Scotch", "Whiskey & Scotch"], ["Tequila & Mezcal", "Tequila & Mezcal"], ["Rum", "Rum"], ["Gin", "Gin"], ["Vodka & Aperitifs", "Other"], ["mine", "My Rated"]];
  var ICON = { "Bourbon & Rye": "🥃", "Whiskey & Scotch": "🥃", "Tequila & Mezcal": "🌵", "Rum": "🏴‍☠️", "Gin": "🍸", "Vodka & Aperitifs": "🍸" };

  var catalog = { bottles: [] };
  var state = load();
  var ui = { q: "", cat: "all", sort: "community" };
  var detailId = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { return n == null || isNaN(n) ? "—" : "$" + Number(n).toFixed(2); }
  function num(v) { if (v === "" || v == null) return null; var n = parseFloat(String(v).replace(/[^0-9.\-]/g, "")); return isFinite(n) && n >= 0 ? n : null; }
  function norm(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }

  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s && typeof s === "object") { s.ratings = s.ratings || {}; s.custom = Array.isArray(s.custom) ? s.custom : []; return s; } } catch (e) {}
    return { version: 1, ratings: {}, custom: [] };
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast("Could not save on this device"); } }

  var toastT;
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 2200); }

  function allBottles() {
    return catalog.bottles.concat(state.custom.map(function (c) { return Object.assign({ custom: true }, c); }));
  }
  function findBottle(id) { return allBottles().filter(function (b) { return b.id === id; })[0] || null; }
  function myEntry(b) { return b.custom ? { rating: b.my_rating, notes: b.notes || "", price_paid: b.price_paid } : (state.ratings[b.id] || {}); }
  function myRating(b) { var r = myEntry(b).rating; return r == null ? null : r; }

  // Deal checker.
  // Great Deal: >=10% below average OR at/below the typical low.
  // Overpriced: >10% above average OR above the typical high.
  // Otherwise Good / Fair Price.
  function dealVerdict(price, b) {
    var avg = b.avg_price_usd;
    if (price == null || avg == null || !(avg > 0)) return null;
    var diff = price - avg, pct = diff / avg * 100;
    var lo = b.price_low_usd, hi = b.price_high_usd;
    var v;
    if (price <= avg * 0.9 + 1e-9 || (lo != null && price <= lo + 1e-9)) v = "great";
    else if (price > avg * 1.1 + 1e-9 || (hi != null && price > hi + 1e-9)) v = "over";
    else v = "fair";
    var label = v === "great" ? "Great Deal" : v === "over" ? "Overpriced" : "Good / Fair Price";
    var dir = Math.abs(diff) < 0.005 ? "right at the average" : (money(Math.abs(diff)) + " (" + Math.abs(pct).toFixed(1) + "%) " + (diff < 0 ? "below" : "above") + " average");
    return { verdict: v, label: label, diff: diff, pct: pct, text: money(price) + " is " + dir + " of " + money(avg) };
  }

  function stars(v, mine) {
    var pct = v == null ? 0 : Math.max(0, Math.min(100, v / 5 * 100));
    return '<span class="stars' + (mine ? " mine" : "") + '" aria-label="' + (v == null ? "not rated" : v + " out of 5") + '"><span class="bg">★★★★★</span><span class="fg" style="width:' + pct + '%">★★★★★</span></span>';
  }

  function renderPills() {
    $("pills").innerHTML = PILLS.map(function (p) { return '<button type="button" class="pill' + (ui.cat === p[0] ? " on" : "") + '" data-cat="' + esc(p[0]) + '">' + esc(p[1]) + "</button>"; }).join("");
  }
  function filtered() {
    var q = norm(ui.q), terms = q ? q.split(" ") : [];
    var arr = allBottles().filter(function (b) {
      if (ui.cat === "mine") { if (myRating(b) == null && !(myEntry(b).notes)) return false; }
      else if (ui.cat !== "all" && b.category !== ui.cat) return false;
      if (!terms.length) return true;
      var hay = norm([b.name, b.brand, b.substyle, b.category, b.region, (b.tasting_notes || []).join(" "), (b.aliases || []).join(" "), myEntry(b).notes].join(" "));
      return terms.every(function (t) { return hay.indexOf(t) >= 0; });
    });
    var byName = function (a, b) { return a.name.localeCompare(b.name); };
    arr.sort(function (a, b) {
      if (ui.sort === "az") return byName(a, b);
      if (ui.sort === "priceAsc" || ui.sort === "priceDesc") {
        var pa = a.avg_price_usd, pb = b.avg_price_usd;
        if (pa == null && pb == null) return byName(a, b); if (pa == null) return 1; if (pb == null) return -1;
        return (ui.sort === "priceAsc" ? pa - pb : pb - pa) || byName(a, b);
      }
      if (ui.sort === "mine") {
        var ma = myRating(a), mb = myRating(b);
        if (ma == null && mb == null) return (b.community_rating || 0) - (a.community_rating || 0) || byName(a, b);
        if (ma == null) return 1; if (mb == null) return -1;
        return mb - ma || byName(a, b);
      }
      var ca = a.community_rating, cb = b.community_rating;
      if (ca == null && cb == null) return byName(a, b); if (ca == null) return 1; if (cb == null) return -1;
      return cb - ca || byName(a, b);
    });
    return arr;
  }
  function cardHTML(b) {
    var mr = myRating(b);
    var priceHTML = b.avg_price_usd != null ? '<div class="price">' + money(b.avg_price_usd) + '</div><div class="range">' + (b.price_low_usd != null ? money(b.price_low_usd) + "–" + money(b.price_high_usd) : "avg") + "</div>" : '<div class="range">no avg price</div>';
    return '<div class="card" data-id="' + esc(b.id) + '" role="button" tabindex="0">' +
      '<div class="crow"><div class="thumb" aria-hidden="true">' + (ICON[b.category] || "🍾") + '</div>' +
      '<div class="cmain"><div class="cname">' + esc(b.name) + (b.custom ? '<span class="badge-custom">mine</span>' : "") + '</div>' +
      '<div class="cmeta">' + esc(b.category) + (b.substyle ? " · " + esc(b.substyle) : "") + (b.abv ? " · " + b.abv + "%" : "") + (b.size_ml && b.size_ml !== 750 ? " · " + b.size_ml + " mL" : "") + "</div></div>" +
      '<div class="cright">' + priceHTML + "</div></div>" +
      '<div class="ratings"><div class="rate"><span class="lbl">Community</span>' + stars(b.community_rating) + '<span class="num">' + (b.community_rating != null ? Number(b.community_rating).toFixed(1) : "—") + "</span></div>" +
      '<div class="rate"><span class="lbl">Me</span>' + (mr != null ? stars(mr, true) + '<span class="num">' + mr.toFixed(1) + "</span>" : '<span class="lbl">not rated</span>') + "</div></div>" +
      ((b.tasting_notes && b.tasting_notes.length) ? '<div class="tags">' + b.tasting_notes.slice(0, 4).map(function (t) { return '<span class="tag2">' + esc(t) + "</span>"; }).join("") + "</div>" : "") +
      (b.avg_price_usd != null ? '<div class="quick"><input type="number" inputmode="decimal" step="0.01" min="0" placeholder="Shelf price $" data-quick="' + esc(b.id) + '" aria-label="Shelf price for ' + esc(b.name) + '"><span class="verdict" data-qv="' + esc(b.id) + '"></span></div>' : "") +
      "</div>";
  }
  function render() {
    var arr = filtered();
    $("list").innerHTML = arr.map(cardHTML).join("");
    $("count").textContent = arr.length + (arr.length === 1 ? " bottle" : " bottles") + (ui.cat === "mine" ? " you've rated" : "") + " · " + catalog.bottles.length + " in catalog" + (state.custom.length ? " + " + state.custom.length + " added by you" : "");
    var e = $("empty");
    e.hidden = arr.length > 0;
    if (!arr.length) e.innerHTML = ui.cat === "mine" ? "You haven't rated any bottles yet. Tap a bottle to add your score." : 'No matches. Try another search, or <button class="btn small" type="button" id="emptyAdd">＋ Add this bottle</button>.';
    var ea = $("emptyAdd"); if (ea) ea.onclick = function () { openAdd({ name: ui.q }); };
  }

  function pickerHTML(val) {
    var h = '<div class="picker" role="radiogroup" aria-label="Rating, half-point steps">';
    for (var i = 1; i <= 5; i++) {
      var lo = i - 0.5, hi = i;
      var fill = val == null ? 0 : val >= hi ? 100 : val >= lo ? 50 : 0;
      h += '<div class="pk"><div class="fill" style="width:' + fill + '%"></div><span class="st' + (fill ? " on" : "") + '">★</span>' +
        '<button type="button" class="halfzone l" data-v="' + lo + '" aria-label="' + lo.toFixed(1) + ' stars"></button>' +
        '<button type="button" class="halfzone r" data-v="' + hi + '" aria-label="' + hi.toFixed(1) + ' stars"></button></div>';
    }
    h += '</div><div class="pkvals"><span>0.5 · 1</span><span>1.5 · 2</span><span>2.5 · 3</span><span>3.5 · 4</span><span>4.5 · 5</span></div>';
    return h;
  }
  function mountPicker(el, initial, onChange) {
    var val = initial == null ? null : initial;
    function draw() { el.innerHTML = pickerHTML(val) + '<div class="pickline"><span>' + (val == null ? "Tap a star: left half = .5, right half = full" : "Your rating") + '</span><span class="val" data-pickval>' + (val == null ? "—" : val.toFixed(1) + " / 5") + "</span></div>"; }
    el.onclick = function (ev) { var b = ev.target.closest("[data-v]"); if (!b) return; val = parseFloat(b.getAttribute("data-v")); draw(); onChange(val); };
    el._set = function (v) { val = v; draw(); };
    el._get = function () { return val; };
    draw();
  }

  function openSheet(id) { $(id).hidden = false; document.body.style.overflow = "hidden"; document.body.classList.add("sheetopen"); }
  function closeSheets() { ["detail", "addSheet", "scanSheet"].forEach(function (id) { $(id).hidden = true; }); document.body.style.overflow = ""; document.body.classList.remove("sheetopen"); detailId = null; render(); }
  document.addEventListener("click", function (e) {
    if (e.target.matches("[data-close]") || (e.target.classList && e.target.classList.contains("sheet"))) closeSheets();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheets(); });

  function openDetail(id) {
    var b = findBottle(id); if (!b) return;
    detailId = id;
    var me = myEntry(b);
    var hasPrice = b.avg_price_usd != null;
    var html = '<div class="sheethead"><h2 id="dName">' + esc(b.name) + (b.custom ? '<span class="badge-custom">added by you</span>' : "") + '</h2><button class="x" data-close type="button" aria-label="Close">✕</button></div>' +
      '<p class="sub2">' + esc([b.brand, b.category, b.substyle, b.region, b.abv ? b.abv + "% ABV" : "", (b.size_ml || 750) + " mL"].filter(Boolean).join(" · ")) + "</p>" +
      '<div class="ratings"><div class="rate"><span class="lbl">Community</span>' + stars(b.community_rating) + '<span class="num">' + (b.community_rating != null ? Number(b.community_rating).toFixed(1) : "—") + "</span></div></div>" +
      (b.rating_source ? '<div class="src">Source: ' + esc(b.rating_source) + "</div>" : "") +
      ((b.tasting_notes && b.tasting_notes.length) ? '<div class="tags">' + b.tasting_notes.map(function (t) { return '<span class="tag2">' + esc(t) + "</span>"; }).join("") + "</div>" : "") +
      '<div class="panel"><h3>Average US retail price</h3>' +
      (hasPrice ? '<div class="priceline"><span class="big">' + money(b.avg_price_usd) + '</span><span class="range">typical range ' + money(b.price_low_usd) + " – " + money(b.price_high_usd) + "</span></div>" +
        (b.price_source ? '<div class="src">' + esc(b.price_source) + "</div>" : "") : '<div class="range">No average price saved for this bottle yet. Send the name to Grok Bot and it can look one up.</div>') +
      '<div class="dealrow"><input type="number" id="dealInput" inputmode="decimal" step="0.01" min="0" placeholder="Shelf price you see $" aria-label="Shelf price"></div><div class="verdict" id="dealOut" aria-live="polite"></div>' +
      (hasPrice ? '<div class="bar" id="dealBar"><span class="avg" style="left:50%"></span></div><div class="barlbl"><span>low ' + money(b.price_low_usd) + '</span><span>avg</span><span>high ' + money(b.price_high_usd) + "</span></div>" : "") +
      "</div>" +
      '<div class="panel"><h3>My rating</h3><div id="dPicker"></div>' +
      '<label class="field" style="margin-top:10px">My tasting notes<textarea id="dNotes" maxlength="1000" placeholder="Nose, palate, finish, would I buy again?">' + esc(me.notes || "") + "</textarea></label>" +
      '<label class="field">Price I paid <span class="opt">(optional)</span><input type="number" id="dPaid" inputmode="decimal" step="0.01" min="0" placeholder="$" value="' + (me.price_paid != null ? esc(me.price_paid) : "") + '"></label>' +
      '<div class="row"><button class="btn primary" id="dSave" type="button">Save my rating</button><button class="btn" id="dClear" type="button">Clear</button>' + (b.custom ? '<button class="btn danger" id="dDelete" type="button">Delete bottle</button>' : "") + "</div></div>";
    $("detailCard").innerHTML = html;
    openSheet("detail");

    var pending = me.rating == null ? null : me.rating;
    mountPicker($("dPicker"), pending, function (v) { pending = v; });

    var di = $("dealInput");
    di.addEventListener("input", function () { showDeal(di.value, b, $("dealOut"), $("dealBar")); });
    if (me.price_paid != null) { di.value = me.price_paid; showDeal(di.value, b, $("dealOut"), $("dealBar")); }

    $("dSave").onclick = function () {
      var notes = $("dNotes").value.trim(), paid = num($("dPaid").value);
      if (b.custom) {
        var c = state.custom.filter(function (x) { return x.id === b.id; })[0];
        c.my_rating = pending; c.notes = notes; c.price_paid = paid;
      } else {
        if (pending == null && !notes && paid == null) delete state.ratings[b.id];
        else state.ratings[b.id] = { rating: pending, notes: notes, price_paid: paid, updated_at: new Date().toISOString() };
      }
      save(); toast("Saved"); closeSheets();
    };
    $("dClear").onclick = function () {
      if (b.custom) { var c = state.custom.filter(function (x) { return x.id === b.id; })[0]; c.my_rating = null; c.notes = ""; c.price_paid = null; }
      else delete state.ratings[b.id];
      save(); toast("Cleared"); openDetail(b.id);
    };
    var dd = $("dDelete");
    if (dd) dd.onclick = function () { if (confirm("Delete " + b.name + " from your bottles?")) { state.custom = state.custom.filter(function (x) { return x.id !== b.id; }); save(); toast("Deleted"); closeSheets(); } };
  }

  function showDeal(raw, b, out, bar) {
    var p = num(raw);
    if (!out) return;
    var m0 = bar ? bar.querySelector(".me") : null;
    if (p == null || b.avg_price_usd == null) {
      out.className = "verdict" + (p != null ? " show fair" : "");
      out.removeAttribute("data-verdict");
      out.innerHTML = p != null ? "Add an average price to this bottle to check deals." : "";
      if (m0) m0.remove();
      return;
    }
    var r = dealVerdict(p, b);
    out.className = "verdict show " + r.verdict;
    out.setAttribute("data-verdict", r.verdict);
    out.innerHTML = "<b>" + (r.verdict === "great" ? "✅ " : r.verdict === "over" ? "⚠️ " : "👍 ") + esc(r.label) + "</b><br>" + esc(r.text) +
      (b.price_low_usd != null ? '<br><span class="range">Typical range ' + money(b.price_low_usd) + " – " + money(b.price_high_usd) + "</span>" : "");
    if (bar) {
      var lo = b.price_low_usd != null ? b.price_low_usd : b.avg_price_usd * 0.8, hi = b.price_high_usd != null ? b.price_high_usd : b.avg_price_usd * 1.2;
      var span = Math.max(hi - lo, b.avg_price_usd * 0.1, 1);
      var min = lo - span * 0.25, max = hi + span * 0.25;
      var pos = function (x) { return Math.max(0, Math.min(100, (x - min) / (max - min) * 100)); };
      bar.querySelector(".avg").style.left = pos(b.avg_price_usd) + "%";
      var m = bar.querySelector(".me"); if (!m) { m = document.createElement("span"); m.className = "me"; bar.appendChild(m); }
      m.style.left = pos(p) + "%";
    }
  }

  var addMounted = false;
  function openAdd(prefill) {
    prefill = prefill || {};
    $("aCat").innerHTML = CATS.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c === "Vodka & Aperitifs" ? "Vodka & Aperitifs / Other" : c) + "</option>"; }).join("");
    $("aName").value = prefill.name || ""; $("aBrand").value = prefill.brand || "";
    $("aCat").value = prefill.category && CATS.indexOf(prefill.category) >= 0 ? prefill.category : CATS[0];
    $("aAvg").value = prefill.avg != null ? prefill.avg : ""; $("aPaid").value = ""; $("aNotes").value = prefill.notes || "";
    mountPicker($("aRating"), null, function () {});
    addMounted = true;
    $("scanSheet").hidden = true;
    openSheet("addSheet");
    setTimeout(function () { $("aName").focus(); }, 50);
  }
  $("addForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("aName").value.trim(); if (!name) return;
    var id = "custom-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var rating = addMounted && $("aRating")._get ? $("aRating")._get() : null;
    state.custom.push({ id: id, name: name, brand: $("aBrand").value.trim(), category: $("aCat").value, substyle: "", abv: null, size_ml: 750,
      community_rating: null, rating_source: "", avg_price_usd: num($("aAvg").value), price_low_usd: null, price_high_usd: null,
      tasting_notes: [], my_rating: rating, notes: $("aNotes").value.trim(), price_paid: num($("aPaid").value), added_at: new Date().toISOString() });
    save(); toast("Added " + name); closeSheets();
    ui.q = ""; $("search").value = ""; render();
    openDetail(id);
  });

  // ---------- Label scanning (OCR + fuzzy catalog matching) ----------
  var TESS_URLS = [
    "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    "https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js",
    "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"
  ];
  function loadScript(src, ms) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script"); s.src = src; s.async = true;
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; reject(new Error("timeout")); } }, ms);
      s.onload = function () { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      s.onerror = function () { if (!done) { done = true; clearTimeout(timer); s.remove(); reject(new Error("load failed")); } };
      document.head.appendChild(s);
    });
  }
  var tessLoad = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tessLoad) return tessLoad;
    tessLoad = (async function () {
      for (var i = 0; i < TESS_URLS.length; i++) {
        try { await loadScript(TESS_URLS[i], 20000); if (window.Tesseract) return window.Tesseract; } catch (e) {}
      }
      throw new Error("Could not load the label reader. Check your internet connection and try again");
    })();
    tessLoad.catch(function () { tessLoad = null; });
    return tessLoad;
  }
  var workerPromise = null;
  function getWorker() {
    if (workerPromise) return workerPromise;
    workerPromise = loadTesseract().then(function (T) { return T.createWorker("eng"); });
    workerPromise.catch(function () { workerPromise = null; });
    return workerPromise;
  }
  function withTimeout(p, ms, msg) {
    var t;
    return Promise.race([p, new Promise(function (_, rej) { t = setTimeout(function () { rej(new Error(msg)); }, ms); })]).then(function (v) { clearTimeout(t); return v; }, function (e) { clearTimeout(t); throw e; });
  }

  function lev(a, b) {
    var m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) { cur[0] = i; for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); var t = prev; prev = cur; cur = t; }
    return prev[n];
  }
  // Similarity of the best-matching substring of hay to needle (edit distance with free ends).
  function subsim(hay, needle) {
    var m = needle.length, n = hay.length, i, j;
    if (!m || !n) return 0;
    var prev = new Array(n + 1).fill(0), cur = new Array(n + 1);
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (needle[i - 1] === hay[j - 1] ? 0 : 1));
      var t = prev; prev = cur; cur = t;
    }
    var best = m;
    for (j = 0; j <= n; j++) best = Math.min(best, prev[j]);
    return 1 - best / m;
  }
  // Words that appear on almost every liquor label and should not identify a bottle by themselves.
  var GENERIC = {};
  "the of and year years old yr yrs whiskey whisky straight kentucky bourbon rye tennessee irish scotch single malt barrel small batch bottled bond bib proof alc vol ml liter litre distilled distillery product usa america american handmade original reserve label anejo reposado blanco plata silver gold tequila mezcal rum gin vodka liqueur cream london dry est established aged age desde imported".split(" ").forEach(function (w) { GENERIC[w] = 1; });
  function distinctive(toks) { return toks.filter(function (w) { return !GENERIC[w] && (w.length > 2 || /^\d+$/.test(w)); }); }

  // Scores every catalog bottle (plus user-added bottles) against OCR text.
  // Handles multi-word brands, words glued together by OCR, common OCR typos, and variant names.
  function matchText(text, limit) {
    var t = norm(text), words = t.split(" ").filter(Boolean), compact = t.replace(/ /g, "");
    var padded = " " + t + " ";
    if (!compact) return [];
    var res = allBottles().map(function (b) {
      var names = [[b.name, 1]].concat((b.aliases || []).map(function (a) { return [a, 0.92]; })).concat(b.brand && norm(b.brand) !== norm(b.name) ? [[b.brand, 0.72]] : []);
      var best = 0;
      names.forEach(function (pair) {
        var n = norm(pair[0]); if (!n) return;
        var toks = n.split(" ").filter(Boolean);
        var dist = distinctive(toks);
        var nc = n.replace(/ /g, "");
        var dc = dist.join("");
        var s = 0;
        if (padded.indexOf(" " + n + " ") >= 0) s = 1;
        else if (dc.length >= 4 && compact.indexOf(dc) >= 0) s = dist.length === toks.length ? 0.97 : 0.93;
        else if (nc.length >= 5 && compact.indexOf(nc) >= 0) s = 0.95;
        else {
          var use = dist.length ? dist : toks;
          var hit = 0;
          use.forEach(function (w) {
            var bs = 0;
            words.forEach(function (x) {
              if (x === w) bs = 1;
              else if (w.length >= 4) bs = Math.max(bs, 1 - lev(x, w) / Math.max(x.length, w.length));
            });
            if (bs < 0.8 && w.length >= 5) { var ss = subsim(compact, w); if (ss >= 0.8) bs = Math.max(bs, ss * 0.95); }
            if (bs >= 0.7) hit += bs;
          });
          var cov = hit / use.length;
          if (dc.length >= 6) cov = Math.max(cov, subsim(compact, dc) * 0.96);
          if (!dist.length) cov = Math.max(cov * 0.6, subsim(compact, nc) * 0.8);
          s = cov;
        }
        // Variant disambiguation: reward the other distinctive words of the full name
        // (e.g. "double oaked", "reposado", "1942", "sherry") when they appear in the text.
        var full = distinctive(norm(b.name).split(" ").filter(Boolean));
        var extra = 0, extraN = 0;
        full.forEach(function (w) {
          if (pair[1] >= 0.9 && norm(pair[0]) === norm(b.name)) return;
          if (dist.indexOf(w) >= 0) return;
          extraN++;
          var bs = 0;
          if (/^\d+$/.test(w)) bs = words.indexOf(w) >= 0 ? 1 : 0;
          else words.forEach(function (x) { bs = Math.max(bs, x === w ? 1 : (w.length >= 4 ? 1 - lev(x, w) / Math.max(x.length, w.length) : 0)); });
          if (bs >= 0.75) extra += bs;
        });
        var score = s * pair[1];
        if (extraN && s >= 0.6) score += 0.12 * (extra / extraN);
        // Prefer the more specific bottle when scores tie: count distinctive full-name tokens found.
        var found = 0;
        full.forEach(function (w) { if (words.indexOf(w) >= 0 || (w.length >= 5 && compact.indexOf(w) >= 0)) found++; });
        best = Math.max(best, score + Math.min(found, 4) * 0.004);
      });
      return { bottle: b, score: Math.min(1, best) };
    }).filter(function (r) { return r.score >= 0.5; }).sort(function (a, b) { return b.score - a.score; });
    return res.slice(0, limit || 5);
  }
  window.PourShelf = { dealVerdict: dealVerdict, state: function () { return state; }, catalog: function () { return catalog; }, matchText: matchText };

  // Decode a photo safely: honor EXIF orientation, fall back from createImageBitmap to <img>,
  // and downscale large phone photos (12-48 MP) so canvas work stays within iOS memory limits.
  function decodePhoto(file) {
    function viaImg() {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () { resolve({ src: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, url: url }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
        img.src = url;
      });
    }
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bmp) {
        return { src: bmp, width: bmp.width, height: bmp.height, url: null };
      }).catch(function () { return viaImg(); });
    }
    return viaImg();
  }
  function makeCanvas(src, sw, sh, maxDim, rotate) {
    var sc = Math.min(1, maxDim / Math.max(sw, sh));
    if (Math.max(sw, sh) < 900) sc = Math.min(2, 900 / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * sc)), h = Math.max(1, Math.round(sh * sc));
    var c = document.createElement("canvas");
    var turn = rotate === 90 || rotate === 270;
    c.width = turn ? h : w; c.height = turn ? w : h;
    var ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    if (rotate) {
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(rotate * Math.PI / 180);
      ctx.drawImage(src, -w / 2, -h / 2, w, h);
    } else ctx.drawImage(src, 0, 0, w, h);
    return c;
  }
  function grayOf(c) {
    var ctx = c.getContext("2d"), d = ctx.getImageData(0, 0, c.width, c.height), p = d.data;
    var g = new Uint8Array(p.length / 4);
    for (var i = 0, j = 0; i < p.length; i += 4, j++) g[j] = Math.round(0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]);
    return g;
  }
  function grayCanvas(c, mode) {
    var g = grayOf(c), W = c.width, H = c.height;
    var out = document.createElement("canvas"); out.width = W; out.height = H;
    var ctx = out.getContext("2d"), d = ctx.createImageData(W, H);
    var lo = 0, hi = 255;
    if (mode !== "gray") {
      var hist = new Uint32Array(256), k;
      for (k = 0; k < g.length; k++) hist[g[k]]++;
      var cut = g.length * 0.005, acc = 0;
      for (k = 0; k < 256; k++) { acc += hist[k]; if (acc >= cut) { lo = k; break; } }
      acc = 0;
      for (k = 255; k >= 0; k--) { acc += hist[k]; if (acc >= cut) { hi = k; break; } }
      if (hi - lo < 16) { lo = 0; hi = 255; }
    }
    var range = Math.max(1, hi - lo);
    for (var j = 0; j < g.length; j++) {
      var v = mode === "gray" ? g[j] : Math.max(0, Math.min(255, (g[j] - lo) * 255 / range));
      if (mode === "invert") v = 255 - v;
      d.data[j * 4] = d.data[j * 4 + 1] = d.data[j * 4 + 2] = v; d.data[j * 4 + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
    return out;
  }
  function release(c) { if (c) { c.width = 1; c.height = 1; } }

  var scanSeq = 0;
  function renderScanResults(text, note) {
    var st = $("scanStatus"), mt = $("scanMatches");
    var matches = matchText(text, 3);
    var seen = {}, clean = String(text || "").split(/\n+/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(function (l) { var k = l.toLowerCase(); if (!l || seen[k]) return false; seen[k] = 1; return true; }).join(" ");
    var strong = matches.length && matches[0].score >= 0.8;
    if (matches.length) st.textContent = strong ? "Best matches from the label:" : "Possible matches. Tap the right bottle:";
    else st.textContent = clean ? "Couldn't match this label to the catalog. Edit the text below or add it by name." : "No readable text found. Try a closer, well-lit photo of the front label, or type the name below.";
    var html = matches.map(function (m) {
      return '<button type="button" class="match" data-open="' + esc(m.bottle.id) + '"><span><b>' + esc(m.bottle.name) + '</b><br><span class="cmeta">' + esc(m.bottle.category) + (m.bottle.avg_price_usd != null ? " · avg " + money(m.bottle.avg_price_usd) : "") + (m.bottle.community_rating != null ? " · ★ " + Number(m.bottle.community_rating).toFixed(1) : "") + '</span></span><span class="pct">' + Math.round(Math.min(1, m.score) * 100) + "% match</span></button>";
    }).join("");
    html += '<div class="ocrfix"><label for="scanText">Text read from the label <span class="opt">(edit and match again)</span></label>' +
      '<textarea id="scanText" rows="2" maxlength="400" placeholder="e.g. Buffalo Trace">' + esc(clean.slice(0, 400)) + '</textarea>' +
      '<div class="row"><button class="btn small" type="button" id="scanRematch">🔎 Match this text</button>' +
      '<button class="btn small" type="button" id="scanAddNew">＋ ' + (matches.length ? "Not these? Add as new" : "Add this bottle by name") + "</button></div></div>";
    if (note) html += '<div class="ocr">' + esc(note) + "</div>";
    mt.innerHTML = html;
    $("scanRematch").onclick = function () { renderScanResults($("scanText").value, ""); };
    $("scanText").addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); renderScanResults(this.value, ""); } });
    $("scanAddNew").onclick = function () {
      var guess = $("scanText") ? $("scanText").value.replace(/\s+/g, " ").trim().split(" ").slice(0, 6).join(" ") : "";
      openAdd({ name: guess });
    };
    return matches;
  }
  function scanError(msg) {
    $("scanStatus").textContent = msg;
    $("scanMatches").innerHTML = '<div class="ocrfix"><label for="scanText">Type the bottle name</label><textarea id="scanText" rows="2" maxlength="400" placeholder="e.g. Eagle Rare 10"></textarea>' +
      '<div class="row"><button class="btn small" type="button" id="scanRematch">🔎 Match this text</button><button class="btn small" type="button" id="scanToSearch">Search the list</button></div></div>';
    $("scanRematch").onclick = function () { renderScanResults($("scanText").value, ""); };
    $("scanToSearch").onclick = function () { closeSheets(); $("search").focus(); };
  }

  async function handlePhoto(file) {
    if (!file) return;
    var seq = ++scanSeq;
    var pv = $("scanPreview"), st = $("scanStatus"), mt = $("scanMatches");
    mt.innerHTML = ""; st.textContent = "Preparing photo…";
    if (pv._url) { URL.revokeObjectURL(pv._url); pv._url = null; }
    var purl = URL.createObjectURL(file);
    pv._url = purl; pv.src = purl; pv.hidden = false;
    pv.onerror = function () { pv.hidden = true; };

    var photo;
    try { photo = await decodePhoto(file); }
    catch (e) {
      if (seq !== scanSeq) return;
      scanError("This photo couldn't be opened" + (/\.hei[cf]$/i.test(file.name || "") || /hei[cf]/i.test(file.type || "") ? " (HEIC format)" : "") + ". Try taking a new photo with the camera button, or type the bottle name.");
      return;
    }
    if (seq !== scanSeq) return;
    if (photo.url) { // show the decoded image (works for formats the <img> preview can't show)
      pv.src = photo.url; pv.hidden = false;
    }
    var base;
    try { base = makeCanvas(photo.src, photo.width, photo.height, 1600, 0); }
    catch (e) { scanError("This photo is too large to process on this device. Try a smaller photo or type the bottle name."); return; }
    if (photo.src.close) photo.src.close();

    st.textContent = "Loading label reader…";
    var worker;
    try { worker = await withTimeout(getWorker(), 45000, "The label reader took too long to load. Check your connection and try again"); }
    catch (e) {
      if (seq !== scanSeq) return;
      workerPromise = null;
      scanError((e && e.message) || "Could not start the label reader");
      return;
    }
    if (seq !== scanSeq) return;

    var texts = [], bestScore = 0, deadline = Date.now() + 75000;
    async function ocr(canvas, label) {
      if (Date.now() > deadline) return;
      st.textContent = "Reading the label" + (label ? " (" + label + ")" : "") + "…";
      try {
        var r = await withTimeout(worker.recognize(canvas), Math.max(5000, deadline - Date.now()), "Reading the label timed out");
        var txt = (r && r.data && r.data.text) || "";
        if (txt.trim()) texts.push(txt);
        var m = matchText(texts.join("\n"), 1);
        bestScore = m.length ? m[0].score : 0;
      } catch (e) {
        if (/timed out/.test(e && e.message)) throw e;
      }
    }
    try {
      // Pass 1: the plain color photo. Grayscale conversion can erase light text on red/dark labels.
      await ocr(base, "");
      // Pass 2: grayscale (helps small or faint text).
      if (bestScore < 0.9) { var g = grayCanvas(base, "gray"); await ocr(g, "enhancing"); release(g); }
      // Pass 3: contrast-stretched grayscale.
      if (bestScore < 0.8) { var s = grayCanvas(base, "stretch"); await ocr(s, "contrast"); release(s); }
      // Pass 4: inverted, for light text on dark labels.
      if (bestScore < 0.8) { var iv = grayCanvas(base, "invert"); await ocr(iv, "inverted"); release(iv); }
      // Passes 5-7: rotated, for sideways or upside-down photos.
      var rots = [90, 270, 180];
      for (var i = 0; i < rots.length && bestScore < 0.7; i++) {
        var rc = makeCanvas(base, base.width, base.height, 1600, rots[i]);
        await ocr(rc, "rotated");
        if (bestScore < 0.7) { var ri = grayCanvas(rc, "invert"); await ocr(ri, "rotated"); release(ri); }
        release(rc);
      }
    } catch (e) {
      if (seq !== scanSeq) return;
      if (!texts.length) { release(base); scanError((e && e.message) || "Could not read the photo"); return; }
    }
    release(base);
    if (seq !== scanSeq) return;
    renderScanResults(texts.join("\n"), "");
  }
  function openScan() { scanSeq++; $("scanPreview").hidden = true; $("scanStatus").textContent = ""; $("scanMatches").innerHTML = ""; openSheet("scanSheet"); }

  function exportData() {
    var blob = new Blob([JSON.stringify({ app: "PourShelf", version: 1, exported_at: new Date().toISOString(), ratings: state.ratings, custom: state.custom }, null, 2)], { type: "application/json" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "pourshelf-backup-" + new Date().toISOString().slice(0, 10) + ".json"; document.body.appendChild(a); a.click(); a.remove();
    toast("Backup downloaded");
  }
  function importData(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var d = JSON.parse(fr.result);
        if (!d || typeof d !== "object" || (!d.ratings && !d.custom)) throw new Error("bad");
        var merge = confirm("OK = merge with your current ratings. Cancel = replace everything with the backup.");
        var ratings = d.ratings && typeof d.ratings === "object" ? d.ratings : {};
        var custom = Array.isArray(d.custom) ? d.custom.filter(function (c) { return c && c.id && c.name; }) : [];
        if (merge) {
          Object.keys(ratings).forEach(function (k) { state.ratings[k] = ratings[k]; });
          var have = {}; state.custom.forEach(function (c) { have[c.id] = 1; });
          custom.forEach(function (c) { if (!have[c.id]) state.custom.push(c); });
        } else { state.ratings = ratings; state.custom = custom; }
        save(); render(); toast("Imported");
      } catch (e) { toast("That file isn't a PourShelf backup"); }
    };
    fr.readAsText(file);
  }

  function init() {
    renderPills();
    $("search").addEventListener("input", function () { ui.q = this.value; render(); });
    $("sort").addEventListener("change", function () { ui.sort = this.value; render(); });
    $("pills").addEventListener("click", function (e) { var b = e.target.closest("[data-cat]"); if (!b) return; ui.cat = b.getAttribute("data-cat"); renderPills(); render(); });
    $("list").addEventListener("click", function (e) {
      if (e.target.closest(".quick")) return;
      var c = e.target.closest(".card"); if (c) openDetail(c.getAttribute("data-id"));
    });
    $("list").addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("card")) { e.preventDefault(); openDetail(e.target.getAttribute("data-id")); } });
    $("list").addEventListener("input", function (e) {
      var q = e.target.closest("[data-quick]"); if (!q) return;
      var id = q.getAttribute("data-quick"), b = findBottle(id), out = document.querySelector('[data-qv="' + CSS.escape(id) + '"]');
      var p = num(q.value), r = p != null && b ? dealVerdict(p, b) : null;
      if (!r) { out.textContent = ""; out.removeAttribute("data-verdict"); return; }
      out.setAttribute("data-verdict", r.verdict);
      out.innerHTML = '<b style="color:' + (r.verdict === "great" ? "var(--good)" : r.verdict === "over" ? "var(--bad)" : "var(--fair)") + '">' + esc(r.label) + "</b> " + (r.diff < 0 ? "−" : "+") + Math.abs(r.pct).toFixed(0) + "%";
    });
    $("scanMatches").addEventListener("click", function (e) { var m = e.target.closest("[data-open]"); if (m) { var id = m.getAttribute("data-open"); closeSheets(); openDetail(id); } });
    $("btnAdd").onclick = function () { openAdd(); };
    $("btnScan").onclick = openScan;
    $("scanFile").addEventListener("change", function () { handlePhoto(this.files[0]); this.value = ""; });
    $("scanLib").addEventListener("change", function () { handlePhoto(this.files[0]); this.value = ""; });
    $("btnLibrary").onclick = function () { $("scanLib").click(); };
    $("scanManual").onclick = function () { openAdd(); };
    $("btnExport").onclick = exportData;
    $("btnImport").onclick = function () { $("importFile").click(); };
    $("importFile").addEventListener("change", function () { if (this.files[0]) importData(this.files[0]); this.value = ""; });

    fetch("data/bottles.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (d) {
      catalog = d; catalog.bottles = d.bottles || [];
      var g = d.generated_at ? new Date(d.generated_at) : null;
      $("freshness").textContent = "Catalog: " + catalog.bottles.length + " bottles · data updated " + (g && !isNaN(g) ? g.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : (d.generated_at || "unknown")) + " · refreshes weekly";
      render();
    }).catch(function (e) { $("freshness").textContent = "Could not load the bottle catalog (" + e.message + ")."; render(); });
  }
  init();
})();
