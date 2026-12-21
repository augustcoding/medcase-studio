/* MedCase Studio — case library with search, filters, drafts and JSON import/export. */
(function () {
  "use strict";

  // Old simulation links used index.html?case=<id>; keep them working now that the library is the home page.
  var legacyCaseId = new URLSearchParams(window.location.search).get("case");
  if (legacyCaseId) {
    window.location.replace("simulation.html?case=" + encodeURIComponent(legacyCaseId));
    return;
  }

  var cases = [];

  function $ (selector) { return document.querySelector(selector); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  var toastEl = $("#toast"), toastTimer = null;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-visible"); }, 2500);
  }

  function showMessage(type, lines) {
    var el = $("#library-message");
    el.hidden = false;
    el.className = "validation-panel is-" + type;
    el.innerHTML = "<strong>" + (type === "ok" ? "Done" : "Please fix the following") + "</strong><ul>" +
      lines.map(function (line) { return "<li>" + esc(line) + "</li>"; }).join("") + "</ul>";
  }

  function clearMessage() {
    var el = $("#library-message");
    el.hidden = true;
    el.textContent = "";
  }

  // The builder is local-only and is not deployed to the public site.
  function builderAvailable() {
    var loc = window.location;
    return loc.protocol === "file:" || loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.hostname === "[::1]";
  }

  function uniqueSorted(values) {
    var seen = {}, out = [];
    values.forEach(function (v) { if (v && !seen[v]) { seen[v] = true; out.push(v); } });
    return out.sort(function (a, b) { return String(a).localeCompare(String(b)); });
  }

  function buildFilters() {
    var specialty = $("#specialty-filter").value || "all";
    var difficulty = $("#difficulty-filter").value || "all";
    $("#specialty-filter").innerHTML = '<option value="all">All specialties</option>' +
      uniqueSorted(cases.map(function (c) { return c.specialty; })).map(function (v) {
        return '<option value="' + esc(v) + '">' + esc(v) + "</option>";
      }).join("");
    $("#difficulty-filter").innerHTML = '<option value="all">All difficulties</option>' +
      uniqueSorted(cases.map(function (c) { return c.difficulty; })).map(function (v) {
        return '<option value="' + esc(v) + '">' + esc(v) + "</option>";
      }).join("");
    function hasOption(select, value) {
      return Array.prototype.some.call(select.options, function (o) { return o.value === value; });
    }
    if (hasOption($("#specialty-filter"), specialty)) $("#specialty-filter").value = specialty;
    if (hasOption($("#difficulty-filter"), difficulty)) $("#difficulty-filter").value = difficulty;
  }

  function progressStatus(id) {
    var state = window.MedCaseProgress.all()[id];
    if (!state) return { text: "Not started", started: false };
    if (state.reviewSeen) return { text: "Review completed", started: true };
    var step = typeof state.step === "number" ? Math.max(0, Math.min(4, state.step)) : 0;
    return { text: "Step " + (step + 1) + " of 5", started: true };
  }

  function render() {
    var q = ($("#library-search").value || "").trim().toLowerCase();
    var specialty = $("#specialty-filter").value || "all";
    var difficulty = $("#difficulty-filter").value || "all";
    var source = $("#source-filter").value || "all";
    var filtered = cases.filter(function (c) {
      if (specialty !== "all" && c.specialty !== specialty) return false;
      if (difficulty !== "all" && c.difficulty !== difficulty) return false;
      if (source !== "all" && c._source !== source) return false;
      var haystack = [c.id, c.title, c.description, c.specialty, c.difficulty, c.caseCode].join(" ").toLowerCase();
      return !q || haystack.indexOf(q) !== -1;
    });

    $("#library-summary").textContent = filtered.length + " of " + cases.length + " case" + (cases.length === 1 ? "" : "s") + " shown · " +
      cases.filter(function (c) { return c._source === "published"; }).length + " published · " +
      cases.filter(function (c) { return c._source === "draft"; }).length + " local draft" + (cases.filter(function (c) { return c._source === "draft"; }).length === 1 ? "" : "s");

    if (!filtered.length) {
      $("#case-grid").innerHTML = '<div class="empty-state"><span aria-hidden="true">⌕</span><p>No cases match these filters. Try a different search or clear the filters.</p></div>';
      return;
    }

    $("#case-grid").innerHTML = filtered.map(function (c) {
      var progress = progressStatus(c.id);
      var enc = encodeURIComponent(c.id);
      var objectives = (c.learningObjectives || []).slice(0, 4).map(function (o) { return "<li>" + esc(o) + "</li>"; }).join("");
      var pills = '<span class="pill pill-accent">' + esc(c.caseCode || "CASE") + " / " + esc((c.specialty || "").toUpperCase()) + "</span>" +
        '<span class="pill">' + esc(c.difficulty) + "</span>" +
        (c._source === "draft" ? '<span class="pill pill-warn">Local draft</span>' : '<span class="pill">Published</span>');
      var actions = '<a class="btn btn-primary btn-sm" href="simulation.html?case=' + enc + '">' + (progress.started ? "Continue case" : "Start case") + "</a>";
      if (c._source === "draft") {
        if (builderAvailable()) actions += '<a class="btn btn-outline btn-sm" href="builder.html?case=' + enc + '">Edit</a>';
        actions += '<button class="btn btn-ghost btn-sm" type="button" data-export>Export</button>';
        actions += '<button class="btn btn-ghost btn-sm btn-danger" type="button" data-delete>Delete</button>';
      } else {
        actions += '<button class="btn btn-outline btn-sm" type="button" data-copy>Copy to draft</button>';
        actions += '<button class="btn btn-ghost btn-sm" type="button" data-export>Export</button>';
      }
      return '<article class="case-card" data-case-id="' + esc(c.id) + '">' +
        '<div class="case-card-head"><h2>' + esc(c.title) + '</h2><div class="pill-row">' + pills + "</div></div>" +
        "<p>" + esc(c.description) + "</p>" +
        (objectives ? '<ul class="case-objectives">' + objectives + "</ul>" : "") +
        '<div class="case-card-meta">' + esc(progress.text) + (c.estimatedMinutes ? " · ≈ " + esc(c.estimatedMinutes) + " min" : "") +
        (c._updatedAt ? " · saved " + esc(String(c._updatedAt).slice(0, 10)) : "") + "</div>" +
        '<div class="case-card-actions">' + actions + "</div></article>";
    }).join("");
  }

  function refreshAll() {
    cases = window.MedCaseStore.listAll();
    buildFilters();
    render();
  }

  function downloadJson(caseData) {
    var json = window.MedCaseStore.exportCase(caseData);
    var blob = new Blob([json], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (caseData.id || "case") + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast("Exported " + (caseData.id || "case") + ".json");
  }

  function copyToDraft(id) {
    var source = window.MedCaseStore.getCase(id);
    if (!source) return;
    var suggestion = /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id + "-copy") ? id + "-copy" : "case-copy";
    var newId = window.prompt("Id for the new local draft:", suggestion);
    if (!newId) return;
    newId = newId.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(newId)) {
      showMessage("error", ["Case ids may only contain letters, numbers, hyphens and underscores."]);
      return;
    }
    if (window.MedCaseStore.hasId(newId)) {
      showMessage("error", ["A case with id \"" + newId + "\" already exists."]);
      return;
    }
    var copy = window.MedCaseSchema.deepCopy(source);
    Object.keys(copy).forEach(function (key) { if (key.charAt(0) === "_") delete copy[key]; });
    copy.id = newId;
    copy.title = (copy.title || "Untitled case") + " (copy)";
    copy.caseCode = "DRAFT";
    var saved = window.MedCaseStore.saveDraft(copy);
    if (!saved.ok) { showMessage("error", [saved.error]); return; }
    clearMessage();
    refreshAll();
    toast("Copied to local draft \"" + newId + "\".");
  }

  $("#library-search").addEventListener("input", render);
  $("#specialty-filter").addEventListener("change", render);
  $("#difficulty-filter").addEventListener("change", render);
  $("#source-filter").addEventListener("change", render);

  $("#case-grid").addEventListener("click", function (e) {
    var card = e.target.closest("[data-case-id]");
    if (!card) return;
    var id = card.getAttribute("data-case-id");
    var btn = e.target.closest("button[data-export], button[data-delete], button[data-copy]");
    if (!btn) {
      if (e.target.closest("a, button, .case-card-actions")) return;
      window.location.href = "simulation.html?case=" + encodeURIComponent(id);
      return;
    }
    var c = window.MedCaseStore.getCase(id);
    if (!c) return;
    if (btn.hasAttribute("data-export")) { downloadJson(c); return; }
    if (btn.hasAttribute("data-copy")) { copyToDraft(id); return; }
    if (btn.hasAttribute("data-delete")) {
      if (!window.confirm("Delete local draft \"" + c.title + "\"? This cannot be undone.")) return;
      var result = window.MedCaseStore.deleteDraft(id);
      if (!result.ok) { showMessage("error", [result.error]); return; }
      clearMessage();
      refreshAll();
      toast("Draft deleted.");
    }
  });

  $("#import-btn").addEventListener("click", function () { $("#import-file").click(); });
  $("#import-file").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var result = window.MedCaseStore.importCase(String(reader.result || ""));
      if (!result.ok) { showMessage("error", result.errors.concat(result.warnings || [])); return; }
      var saved = window.MedCaseStore.saveDraft(result.case);
      if (!saved.ok) { showMessage("error", [saved.error]); return; }
      clearMessage();
      refreshAll();
      showMessage("ok", ["Imported \"" + result.case.title + "\" as a local draft."]);
      toast("Case imported.");
    };
    reader.onerror = function () { showMessage("error", ["The file could not be read."]); };
    reader.readAsText(file);
  });

  refreshAll();
})();
