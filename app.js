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

  var TESS_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script"); s.src = TESS_URL; s.async = true;
      s.onload = function () { window.Tesseract ? resolve(window.Tesseract) : reject(new Error("OCR unavailable")); };
      s.onerror = function () { reject(new Error("Could not load the text reader (offline?)")); };
      document.head.appendChild(s);
      setTimeout(function () { if (!window.Tesseract) reject(new Error("Text reader took too long to load")); }, 20000);
    });
  }
  function lev(a, b) {
    var m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) { cur[0] = i; for (j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); var t = prev; prev = cur; cur = t; }
    return prev[n];
  }
  function sim(a, b) { var L = Math.max(a.length, b.length); return L ? 1 - lev(a, b) / L : 0; }
  var STOP = { the: 1, of: 1, and: 1, year: 1, years: 1, old: 1, whiskey: 1, whisky: 1, straight: 1, kentucky: 1, "750": 1, ml: 1, alc: 1, vol: 1, proof: 1 };
  function matchText(text) {
    var t = norm(text), words = t.split(" ").filter(Boolean), padded = " " + t + " ";
    var res = allBottles().map(function (b) {
      var names = [[b.name, 1]].concat((b.aliases || []).map(function (a) { return [a, 0.9]; })).concat(b.brand && b.brand !== b.name ? [[b.brand, 0.7]] : []);
      var best = 0;
      names.forEach(function (pair) {
        var n = norm(pair[0]); if (!n) return;
        if (padded.indexOf(" " + n + " ") >= 0) { best = Math.max(best, pair[1]); return; }
        var toks = n.split(" ").filter(function (w) { return !STOP[w] && w.length > 1; });
        if (!toks.length) return;
        var hit = 0;
        toks.forEach(function (w) { var s = 0; words.forEach(function (x) { s = Math.max(s, x === w ? 1 : (w.length >= 4 ? sim(x, w) : 0)); }); if (s >= 0.75) hit += s; });
        best = Math.max(best, hit / toks.length * pair[1] * 0.9);
      });
      return { bottle: b, score: best };
    }).filter(function (r) { return r.score >= 0.45; }).sort(function (a, b) { return b.score - a.score; });
    return res.slice(0, 5);
  }
  window.PourShelf = { dealVerdict: dealVerdict, state: function () { return state; }, catalog: function () { return catalog; }, matchText: matchText };

  function prepImage(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 1400, sc = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        var ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0, c.width, c.height);
        try { var d = ctx.getImageData(0, 0, c.width, c.height), p = d.data; for (var i = 0; i < p.length; i += 4) { var g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; g = (g - 128) * 1.25 + 128; p[i] = p[i + 1] = p[i + 2] = g; } ctx.putImageData(d, 0, 0); } catch (e) {}
        resolve({ url: url, canvas: c });
      };
      img.onerror = function () { resolve({ url: url, canvas: null }); };
      img.src = url;
    });
  }
  async function handlePhoto(file) {
    if (!file) return;
    var pv = $("scanPreview"), st = $("scanStatus"), mt = $("scanMatches");
    mt.innerHTML = ""; st.textContent = "Preparing photo…";
    var pre = await prepImage(file);
    pv.src = pre.url; pv.hidden = false;
    st.textContent = "Loading label reader…";
    var text = "";
    try {
      var T = await loadTesseract();
      st.textContent = "Reading the label…";
      var timeout = new Promise(function (_, rej) { setTimeout(function () { rej(new Error("Reading the label timed out")); }, 60000); });
      var r = await Promise.race([T.recognize(pre.canvas || file, "eng"), timeout]);
      text = (r && r.data && r.data.text) || "";
    } catch (e) {
      st.innerHTML = esc(e.message || "Could not read the photo") + ". You can type the bottle name in search, add it manually, or send the photo to Grok Bot.";
      mt.innerHTML = '<button class="btn" type="button" id="scanToSearch">🔎 Type the name in search</button>';
      $("scanToSearch").onclick = function () { closeSheets(); $("search").focus(); };
      return;
    }
    var matches = matchText(text);
    var clean = text.replace(/\s+/g, " ").trim();
    if (matches.length) {
      st.textContent = "Best matches from the label:";
      mt.innerHTML = matches.map(function (m) { return '<button type="button" class="match" data-open="' + esc(m.bottle.id) + '"><span><b>' + esc(m.bottle.name) + '</b><br><span class="cmeta">' + esc(m.bottle.category) + (m.bottle.avg_price_usd != null ? " · avg " + money(m.bottle.avg_price_usd) : "") + (m.bottle.community_rating != null ? " · ★ " + Number(m.bottle.community_rating).toFixed(1) : "") + '</span></span><span class="pct">' + Math.round(Math.min(1, m.score) * 100) + "% match</span></button>"; }).join("") +
        '<button class="btn" type="button" id="scanAddNew">＋ Not these? Add as a new bottle</button>';
    } else {
      st.textContent = clean ? "Couldn't match this label to the catalog." : "No readable text found on the label.";
      mt.innerHTML = '<button class="btn primary" type="button" id="scanAddNew">＋ Add this bottle by name</button>';
    }
    if (clean) mt.innerHTML += '<div class="ocr">Label text read: ' + esc(clean.slice(0, 300)) + "</div>";
    var an = $("scanAddNew");
    if (an) an.onclick = function () { var guess = clean.split(/\s+/).slice(0, 5).join(" "); openAdd({ name: guess }); };
  }
  function openScan() { $("scanPreview").hidden = true; $("scanStatus").textContent = ""; $("scanMatches").innerHTML = ""; openSheet("scanSheet"); }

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
