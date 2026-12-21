/* MedCase Studio — local case builder. Plain JS, no dependencies. */
(function () {
  "use strict";

  var VERSION = window.MedCaseSchema.CURRENT_VERSION;
  var MAX_FILE_BYTES = 1.5 * 1024 * 1024;
  var MAX_TOTAL_BYTES = 3 * 1024 * 1024;
  var currentId = "";
  var model = blankCase();
  var rowSeq = 0;

  function $ (selector) { return document.querySelector(selector); }
  function $$ (selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function uid() { rowSeq += 1; return "row-" + Date.now().toString(36) + "-" + rowSeq; }
  function val(selector) { var el = $(selector); return el ? el.value : ""; }
  function setVal(selector, value) { var el = $(selector); if (el) el.value = value == null ? "" : value; }
  function trim(s) { return String(s == null ? "" : s).trim(); }
  function numberOr(text, fallback) { if (!trim(text)) return fallback; var n = Number(text); return isFinite(n) ? n : fallback; }
  function parseCsv(text) { return String(text || "").split(",").map(trim).filter(Boolean); }
  function parseLines(text) { return String(text || "").split(/\r?\n/).map(trim).filter(Boolean); }
  function parsePairs(text) {
    return parseLines(text).map(function (line) {
      var i = line.indexOf("|");
      if (i === -1) return { value: line, label: line };
      return { value: trim(line.slice(0, i)), label: trim(line.slice(i + 1)) };
    }).filter(function (pair) { return !!pair.value; });
  }
  function slug(text, fallback) {
    var value = trim(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    return value || fallback;
  }

  function blankCase() {
    return {
      schemaVersion: VERSION,
      id: "", caseCode: "DRAFT", title: "", specialty: "", secondarySpecialty: "",
      difficulty: "Foundation", estimatedMinutes: 15, description: "", learningObjectives: [],
      patientSnapshot: { ageSex: "", setting: "", arrival: "", triage: "" },
      chiefComplaint: { quote: "", meta: [] },
      disclaimer: "Fictional case. Educational use only — not clinical advice.",
      info: {}, investigations: [], dds: [], provisionalOptions: [], questions: [], treatments: [], attachments: [],
      scoring: {
        correctDiagnosis: "", requiredInfo: [], keyDds: [], minWorkedDd: 2,
        normalization: { offset: 75, divisor: 182 },
        clamps: { inv: [-20, 30], dd: [-10, 20], tx: [-30, 30] },
        infoPoints: { core: 3, pmh: 2, other: 1 },
        missedHighValuePenalty: { default: 4 },
        requiredTreatments: []
      },
      teachingNote: ""
    };
  }

  var toastEl = $("#toast"), toastTimer = null;
  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-visible"); }, 2500);
  }

  function showMessage(type, lines) {
    var el = $("#builder-message");
    el.hidden = false;
    el.className = "validation-panel is-" + type;
    el.innerHTML = "<strong>" + (type === "ok" ? "Ready" : "Please fix the following") + "</strong><ul>" +
      lines.map(function (line) { return "<li>" + esc(line) + "</li>"; }).join("") + "</ul>";
  }

  function clearMessage() {
    var el = $("#builder-message");
    el.hidden = true;
    el.textContent = "";
  }

  function switchPanel(name) {
    $$("#builder-nav button").forEach(function (btn) { btn.classList.toggle("is-active", btn.getAttribute("data-panel") === name); });
    $$(".builder-panel").forEach(function (panel) { panel.hidden = panel.getAttribute("data-panel") !== name; });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------- Dynamic editor rows ---------- */
  function fieldInput(cls, label, value, options) {
    options = options || {};
    var tag = options.textarea ? "textarea" : "input";
    var type = !options.textarea ? ' type="' + (options.type || "text") + '"' : "";
    var rows = options.textarea ? ' rows="' + (options.rows || 3) + '"' : "";
    var clsName = "editor-input" + (options.mono ? " mono" : "");
    var attrs = ' placeholder="' + esc(options.placeholder || "") + '"';
    if (options.type === "number") attrs += ' min="' + (options.min == null ? -999 : options.min) + '" max="' + (options.max == null ? 999 : options.max) + '" step="' + (options.step || 1) + '"';
    var safeValue = esc(value == null ? "" : value);
    var control = options.textarea
      ? "<" + tag + ' class="' + cls + " " + clsName + '"' + rows + attrs + ">" + safeValue + "</" + tag + ">"
      : "<" + tag + ' class="' + cls + " " + clsName + '"' + type + attrs + ' value="' + safeValue + '">';
    return '<div class="field' + (options.full ? " full" : "") + '"><label>' + esc(label) + "</label>" + control + "</div>";
  }

  function verdictSelect(cls, current) {
    var values = ["High value", "Appropriate", "Reasonable", "Low yield", "Problematic", "Unsafe", "Unnecessary"];
    if (current && values.indexOf(current) === -1) values.unshift(current);
    return '<div class="field"><label>Value verdict</label><select class="' + cls + ' editor-input">' +
      values.map(function (v) { return '<option value="' + esc(v) + '"' + (v === current ? " selected" : "") + ">" + esc(v) + "</option>"; }).join("") +
      "</select></div>";
  }

  function rowShell(label, body) {
    return '<div class="editor-row" data-row><div class="editor-row-head"><strong>' + esc(label) +
      '</strong><button class="btn btn-ghost btn-sm" type="button" data-remove-row>Remove</button></div>' + body + "</div>";
  }

  function addInfoRow(data) {
    data = data || {};
    var body = '<div class="editor-grid three">' +
      fieldInput("info-key", "Key", data.key, { placeholder: "hpi" }) +
      fieldInput("info-label", "Label", data.label, { placeholder: "History of present illness" }) +
      fieldInput("info-hint", "Request hint", data.hint, { placeholder: "Ask about the current episode" }) +
      fieldInput("info-html", "Revealed content (HTML allowed)", data.html, { full: true, textarea: true, rows: 5, placeholder: "<p>Content shown after the learner requests this section.</p>" }) +
      "</div>";
    $("#info-rows").insertAdjacentHTML("beforeend", rowShell("Information section", body));
  }

  function addInvRow(data) {
    data = data || {};
    var body = '<div class="editor-grid three">' +
      fieldInput("inv-id", "Id", data.id, { placeholder: "cxr" }) +
      fieldInput("inv-name", "Name", data.name, { placeholder: "Chest X-ray" }) +
      fieldInput("inv-cat", "Category", data.cat, { placeholder: "Imaging" }) +
      fieldInput("inv-points", "Points", data.points == null ? 0 : data.points, { type: "number" }) +
      verdictSelect("inv-value", data.value || "Reasonable") +
      fieldInput("inv-result", "Result", data.result, { textarea: true, rows: 2, placeholder: "The result shown after ordering." }) +
      fieldInput("inv-interpretation", "Interpretation", data.interpretation, { textarea: true, rows: 2 }) +
      fieldInput("inv-teaching", "Review teaching", data.teaching, { full: true, textarea: true, rows: 2 }) +
      "</div>";
    $("#inv-rows").insertAdjacentHTML("beforeend", rowShell("Investigation", body));
  }

  function addDdRow(data) {
    data = data || {};
    var options = (data.options || []).map(function (o) { return o.value + "|" + o.label; }).join("\n");
    var support = data.support || {};
    var supportOptions = (support.options || []).map(function (o) { return o.value + "|" + o.label; }).join("\n");
    var body = '<div class="editor-grid">' +
      fieldInput("dd-id", "Id", data.id, { placeholder: "pneumonia" }) +
      fieldInput("dd-name", "Diagnosis", data.name, { placeholder: "Community-acquired pneumonia" }) +
      fieldInput("dd-prompt", "Guiding question (argues against)", data.prompt, { full: true, placeholder: "What argues against community-acquired pneumonia?" }) +
      fieldInput("dd-correct", "Correct option value", data.correct, { placeholder: "no-consolidation" }) +
      fieldInput("dd-requires", "Required investigation ids", (data.requires || []).join(", "), { placeholder: "cxr, ecg" }) +
      fieldInput("dd-options", "Options · value|label per line", options, { full: true, textarea: true, rows: 4, mono: true, placeholder: "no-consolidation|No consolidation on CXR\nfever|She is febrile" }) +
      fieldInput("dd-support-prompt", "Provisional support question (argues for)", support.prompt, { full: true, placeholder: "What argues for community-acquired pneumonia?" }) +
      fieldInput("dd-support-correct", "Provisional correct option value", support.correct) +
      fieldInput("dd-support-requires", "Provisional required investigation ids", (support.requires || []).join(", "), { placeholder: "cxr" }) +
      fieldInput("dd-support-options", "Provisional options · value|label per line", supportOptions, { full: true, textarea: true, rows: 4, mono: true }) +
      "</div>";
    $("#dd-rows").insertAdjacentHTML("beforeend", rowShell("Differential", body));
  }

  function addQuestionRow(data) {
    data = data || {};
    var options = (data.options || []).map(function (o) { return o.value + "|" + o.label; }).join("\n");
    var body = '<div class="editor-grid">' +
      fieldInput("q-id", "Id", data.id, { placeholder: "q1" }) +
      fieldInput("q-points", "Points", data.points == null ? 2 : data.points, { type: "number" }) +
      fieldInput("q-prompt", "Prompt", data.prompt, { full: true, placeholder: "Which test confirms the diagnosis?" }) +
      fieldInput("q-options", "Options · value|label per line", options, { full: true, textarea: true, rows: 4, mono: true }) +
      fieldInput("q-correct", "Correct option value", data.correct) +
      fieldInput("q-explanation", "Explanation", data.explanation, { full: true, textarea: true, rows: 3 }) +
      "</div>";
    $("#question-rows").insertAdjacentHTML("beforeend", rowShell("Checkpoint", body));
  }

  function addTxRow(data) {
    data = data || {};
    var body = '<div class="editor-grid three">' +
      fieldInput("tx-id", "Id", data.id, { placeholder: "oxygen" }) +
      fieldInput("tx-name", "Name", data.name, { placeholder: "Oxygen" }) +
      fieldInput("tx-cat", "Category", data.cat, { placeholder: "Supportive" }) +
      fieldInput("tx-points", "Points", data.points == null ? 0 : data.points, { type: "number" }) +
      verdictSelect("tx-value", data.value || "Reasonable") +
      fieldInput("tx-teaching", "Review teaching", data.teaching, { full: true, textarea: true, rows: 2 }) +
      "</div>";
    $("#tx-rows").insertAdjacentHTML("beforeend", rowShell("Treatment", body));
  }

  function renderRows() {
    $("#info-rows").innerHTML = "";
    var infoKeys = Object.keys(model.info || {});
    if (!infoKeys.length) addInfoRow();
    else infoKeys.forEach(function (key) {
      var section = model.info[key] || {};
      addInfoRow({ key: key, label: section.label, hint: section.hint, html: section.html });
    });

    $("#inv-rows").innerHTML = "";
    if (!(model.investigations || []).length) addInvRow();
    else model.investigations.forEach(addInvRow);

    $("#dd-rows").innerHTML = "";
    if (!(model.dds || []).length) { addDdRow(); addDdRow(); }
    else model.dds.forEach(addDdRow);

    $("#question-rows").innerHTML = "";
    (model.questions || []).forEach(addQuestionRow);

    $("#tx-rows").innerHTML = "";
    if (!(model.treatments || []).length) addTxRow();
    else model.treatments.forEach(addTxRow);

    renderAttachments();
  }

  function renderAttachments() {
    var list = $("#attachment-list");
    if (!(model.attachments || []).length) {
      list.innerHTML = '<div class="empty-state"><span aria-hidden="true">◌</span><p>No attachments added yet.</p></div>';
      return;
    }
    list.innerHTML = model.attachments.map(function (a) {
      var rowId = a._rowId || (a._rowId = uid());
      var isImage = /^data:image\//i.test(a.url || "") || /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(a.url || "");
      return '<div class="attachment-item" data-attachment-id="' + esc(rowId) + '">' +
        (isImage ? '<img src="' + esc(a.url) + '" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px" />' : '<span aria-hidden="true">📎</span>') +
        "<span>" + esc(a.name) + ' <small class="muted">' + esc(a.type || "") + "</small></span>" +
        '<input class="attachment-caption editor-input" value="' + esc(a.caption || "") + '" placeholder="Caption" style="max-width:260px" />' +
        '<button class="remove-btn" type="button" data-remove-attachment aria-label="Remove attachment">×</button></div>';
    }).join("");
  }

  /* ---------- Form <-> case data ---------- */
  function fillForm(caseData) {
    model = window.MedCaseSchema.normalize(caseData || blankCase());
    setVal("#case-id", model.id);
    setVal("#case-code", model.caseCode);
    setVal("#case-title", model.title);
    setVal("#case-specialty", model.specialty);
    setVal("#case-secondary", model.secondarySpecialty);
    var difficulty = $("#case-difficulty");
    var hasDifficulty = Array.prototype.some.call(difficulty.options, function (o) { return o.value === model.difficulty; });
    if (model.difficulty && !hasDifficulty) {
      difficulty.insertAdjacentHTML("beforeend", '<option value="' + esc(model.difficulty) + '">' + esc(model.difficulty) + "</option>");
    }
    difficulty.value = model.difficulty || "Foundation";
    setVal("#case-minutes", model.estimatedMinutes);
    setVal("#case-description", model.description);
    setVal("#case-objectives", (model.learningObjectives || []).join("\n"));
    setVal("#snapshot-age", (model.patientSnapshot || {}).ageSex);
    setVal("#snapshot-setting", (model.patientSnapshot || {}).setting);
    setVal("#snapshot-arrival", (model.patientSnapshot || {}).arrival);
    setVal("#snapshot-triage", (model.patientSnapshot || {}).triage);
    setVal("#complaint-quote", (model.chiefComplaint || {}).quote);
    setVal("#complaint-meta", ((model.chiefComplaint || {}).meta || []).join(", "));
    setVal("#case-disclaimer", model.disclaimer);
    setVal("#case-teaching", model.teachingNote);
    setVal("#score-correct", (model.scoring || {}).correctDiagnosis);
    setVal("#score-min-dd", (model.scoring || {}).minWorkedDd);
    setVal("#score-required-info", ((model.scoring || {}).requiredInfo || []).join(", "));
    setVal("#score-key-dds", ((model.scoring || {}).keyDds || []).join(", "));
    setVal("#score-provisional", (model.provisionalOptions || []).map(function (o) { return o.id + "|" + o.name; }).join("\n"));
    setVal("#score-required-tx", (model.scoring.requiredTreatments || []).map(function (r) {
      var ids = r.anyOf || [r.id];
      return ids.join(",") + "|" + r.points + "|" + (r.message || "");
    }).join("\n"));
    var advanced = {
      normalization: model.scoring.normalization,
      clamps: model.scoring.clamps,
      infoPoints: model.scoring.infoPoints,
      missedHighValuePenalty: model.scoring.missedHighValuePenalty
    };
    setVal("#score-advanced", JSON.stringify(advanced, null, 2));
    renderRows();
  }

  function cleanAttachments() {
    return (model.attachments || []).map(function (a) {
      var copy = {};
      Object.keys(a).forEach(function (key) { if (key.charAt(0) !== "_") copy[key] = a[key]; });
      return copy;
    });
  }

  function parseRequiredTreatments(text) {
    return parseLines(text).map(function (line) {
      var parts = line.split("|");
      var ids = parseCsv(parts[0]);
      if (!ids.length) return null;
      var req = { id: ids[0], points: numberOr(parts[1], -4), message: trim(parts.slice(2).join("|")) || "Required treatment not chosen." };
      if (ids.length > 1) req.anyOf = ids;
      return req;
    }).filter(Boolean);
  }

  function buildCaseData() {
    var errors = [];
    var d = { schemaVersion: VERSION };
    d.id = trim(val("#case-id"));
    d.caseCode = trim(val("#case-code"));
    d.title = trim(val("#case-title"));
    d.specialty = trim(val("#case-specialty"));
    d.secondarySpecialty = trim(val("#case-secondary"));
    d.difficulty = trim(val("#case-difficulty"));
    d.estimatedMinutes = numberOr(val("#case-minutes"), 15);
    d.description = trim(val("#case-description"));
    d.learningObjectives = parseLines(val("#case-objectives"));
    d.patientSnapshot = {
      ageSex: trim(val("#snapshot-age")), setting: trim(val("#snapshot-setting")),
      arrival: trim(val("#snapshot-arrival")), triage: trim(val("#snapshot-triage"))
    };
    d.chiefComplaint = { quote: trim(val("#complaint-quote")), meta: parseCsv(val("#complaint-meta")) };
    d.disclaimer = trim(val("#case-disclaimer"));
    d.teachingNote = val("#case-teaching");

    d.info = {};
    $$("#info-rows [data-row]").forEach(function (row, i) {
      var key = trim(row.querySelector(".info-key").value) || slug(row.querySelector(".info-label").value, "info-" + (i + 1));
      if (Object.prototype.hasOwnProperty.call(d.info, key)) errors.push("Duplicate information key: " + key + ".");
      d.info[key] = {
        label: trim(row.querySelector(".info-label").value),
        hint: trim(row.querySelector(".info-hint").value),
        html: row.querySelector(".info-html").value
      };
    });

    d.investigations = $$("#inv-rows [data-row]").map(function (row, i) {
      return {
        id: trim(row.querySelector(".inv-id").value) || slug(row.querySelector(".inv-name").value, "test-" + (i + 1)),
        name: trim(row.querySelector(".inv-name").value),
        cat: trim(row.querySelector(".inv-cat").value),
        points: numberOr(row.querySelector(".inv-points").value, 0),
        value: row.querySelector(".inv-value").value,
        result: row.querySelector(".inv-result").value,
        interpretation: row.querySelector(".inv-interpretation").value,
        teaching: row.querySelector(".inv-teaching").value
      };
    });

    d.dds = $$("#dd-rows [data-row]").map(function (row, i) {
      var dd = {
        id: trim(row.querySelector(".dd-id").value) || slug(row.querySelector(".dd-name").value, "dd-" + (i + 1)),
        name: trim(row.querySelector(".dd-name").value),
        correct: trim(row.querySelector(".dd-correct").value),
        requires: parseCsv(row.querySelector(".dd-requires").value),
        options: parsePairs(row.querySelector(".dd-options").value)
      };
      var prompt = trim(row.querySelector(".dd-prompt").value);
      if (prompt) dd.prompt = prompt;
      var supportOptions = parsePairs(row.querySelector(".dd-support-options").value);
      if (supportOptions.length) {
        dd.support = {
          correct: trim(row.querySelector(".dd-support-correct").value),
          requires: parseCsv(row.querySelector(".dd-support-requires").value),
          options: supportOptions
        };
        var supportPrompt = trim(row.querySelector(".dd-support-prompt").value);
        if (supportPrompt) dd.support.prompt = supportPrompt;
      }
      return dd;
    });

    d.questions = $$("#question-rows [data-row]").map(function (row, i) {
      return {
        id: trim(row.querySelector(".q-id").value) || "q-" + (i + 1),
        prompt: trim(row.querySelector(".q-prompt").value),
        options: parsePairs(row.querySelector(".q-options").value),
        correct: trim(row.querySelector(".q-correct").value),
        explanation: row.querySelector(".q-explanation").value,
        points: numberOr(row.querySelector(".q-points").value, 2)
      };
    });

    d.treatments = $$("#tx-rows [data-row]").map(function (row, i) {
      return {
        id: trim(row.querySelector(".tx-id").value) || slug(row.querySelector(".tx-name").value, "tx-" + (i + 1)),
        name: trim(row.querySelector(".tx-name").value),
        cat: trim(row.querySelector(".tx-cat").value),
        points: numberOr(row.querySelector(".tx-points").value, 0),
        value: row.querySelector(".tx-value").value,
        teaching: row.querySelector(".tx-teaching").value
      };
    });

    d.provisionalOptions = parsePairs(val("#score-provisional")).map(function (pair) { return { id: pair.value, name: pair.label }; });
    var advancedText = trim(val("#score-advanced"));
    var advanced = {};
    if (advancedText) {
      try { advanced = JSON.parse(advancedText); }
      catch (e) { errors.push("Advanced scoring JSON is invalid: " + e.message); }
    }
    var defaults = blankCase().scoring;
    d.scoring = {
      correctDiagnosis: trim(val("#score-correct")),
      requiredInfo: parseCsv(val("#score-required-info")),
      keyDds: parseCsv(val("#score-key-dds")),
      minWorkedDd: numberOr(val("#score-min-dd"), 2),
      normalization: advanced.normalization || defaults.normalization,
      clamps: advanced.clamps || defaults.clamps,
      infoPoints: advanced.infoPoints || defaults.infoPoints,
      missedHighValuePenalty: advanced.missedHighValuePenalty || defaults.missedHighValuePenalty,
      requiredTreatments: parseRequiredTreatments(val("#score-required-tx"))
    };
    d.attachments = cleanAttachments();
    return { caseData: d, errors: errors };
  }

  function validateCurrent() {
    var built = buildCaseData();
    var result = window.MedCaseSchema.validate(built.caseData);
    result.errors = built.errors.concat(result.errors);
    if (built.caseData.id && window.MedCaseStore.hasId(built.caseData.id, currentId || undefined)) {
      result.errors.push("A case with id \"" + built.caseData.id + "\" already exists. Change the id or open that draft.");
    }
    result.valid = result.errors.length === 0;
    return { caseData: window.MedCaseSchema.normalize(built.caseData), result: result, raw: built.caseData };
  }

  /* ---------- Persistence ---------- */
  function refreshDraftSelect() {
    var select = $("#draft-select");
    var drafts = window.MedCaseStore.listDrafts().sort(function (a, b) {
      return String(b._updatedAt || "").localeCompare(String(a._updatedAt || ""));
    });
    select.innerHTML = '<option value="">New case</option>' + drafts.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.title || c.id) + " · " + esc(c.id) + "</option>";
    }).join("");
    select.value = currentId || "";
  }

  function updateStatus() {
    $("#builder-status").textContent = currentId ? "Editing local draft: " + currentId : "New case · not saved";
    $("#delete-btn").disabled = !currentId;
    $("#draft-select").value = currentId || "";
  }

  function saveCurrent() {
    var built = buildCaseData();
    if (!built.caseData.id) {
      showMessage("error", ["Case id is required. Add one in Case details before saving."]);
      switchPanel("details");
      $("#case-id").focus();
      return;
    }
    var saved = window.MedCaseStore.saveDraft(built.caseData);
    if (!saved.ok) { showMessage("error", [saved.error]); return; }
    currentId = saved.case.id;
    model = saved.case;
    refreshDraftSelect();
    updateStatus();
    clearMessage();
    showMessage("ok", ["Saved local draft \"" + saved.case.id + "\". It will survive a refresh in this browser."]);
    toast("Draft saved.");
  }

  function deleteCurrent() {
    if (!currentId) { showMessage("error", ["Open a saved draft before deleting."]); return; }
    if (!window.confirm("Delete local draft \"" + currentId + "\"? This cannot be undone.")) return;
    var result = window.MedCaseStore.deleteDraft(currentId);
    if (!result.ok) { showMessage("error", [result.error]); return; }
    currentId = "";
    fillForm(blankCase());
    refreshDraftSelect();
    updateStatus();
    showMessage("ok", ["Draft deleted."]);
    toast("Draft deleted.");
  }

  function loadDraft(id) {
    var record = window.MedCaseStore.getDraft(id);
    if (!record) { showMessage("error", ["Local draft \"" + id + "\" was not found."]); return; }
    currentId = id;
    fillForm(record.case);
    refreshDraftSelect();
    updateStatus();
    clearMessage();
    switchPanel("details");
    toast("Draft loaded.");
  }

  /* ---------- Preview & export ---------- */
  function verdictText(value) { return value ? '<span class="tag-pill tag-warn">' + esc(value) + "</span>" : ""; }

  function renderPreview(c) {
    function list(items, empty) {
      return items.length ? "<ul>" + items.map(function (item) { return "<li>" + item + "</li>"; }).join("") + "</ul>" : '<p class="muted">' + empty + "</p>";
    }
    var infoHtml = Object.keys(c.info).map(function (key) {
      return '<div class="preview-block"><h4>' + esc((c.info[key] || {}).label || key) + "</h4>" +
        window.MedCaseSchema.sanitizeHtml((c.info[key] || {}).html) + "</div>";
    }).join("");
    var invHtml = list(c.investigations.map(function (t) {
      return "<strong>" + esc(t.name) + "</strong> · " + esc(t.cat) + " · " + esc(t.points) + " pts " + verdictText(t.value) + "<br><span class=\"muted\">" + esc(t.result) + "</span>";
    }), "No investigations authored.");
    var ddHtml = list(c.dds.map(function (d) {
      var correct = (d.options || []).filter(function (o) { return o.value === d.correct; })[0];
      var supportCorrect = d.support ? (d.support.options || []).filter(function (o) { return o.value === d.support.correct; })[0] : null;
      return "<strong>" + esc(d.name) + "</strong> — " + esc(correct ? correct.label : d.correct) +
        (d.requires.length ? " <span class=\"muted\">(requires: " + esc(d.requires.join(", ")) + ")</span>" : "") +
        (d.support ? '<br><span class="muted">If provisional: ' + esc(supportCorrect ? supportCorrect.label : d.support.correct) + "</span>" : "");
    }), "No differentials authored.");
    var qHtml = list(c.questions.map(function (q) {
      var correct = (q.options || []).filter(function (o) { return o.value === q.correct; })[0];
      return "<strong>" + esc(q.prompt) + "</strong> — " + esc(correct ? correct.label : q.correct) +
        '<br><span class="muted">' + esc(q.explanation) + "</span>";
    }), "No decision checkpoints authored.");
    var txHtml = list(c.treatments.map(function (t) {
      return "<strong>" + esc(t.name) + "</strong> · " + esc(t.cat) + " · " + esc(t.points) + " pts " + verdictText(t.value);
    }), "No treatments authored.");
    var attachmentsHtml = (c.attachments || []).map(function (a) {
      if (/^data:image\//i.test(a.url || "")) {
        return '<figure style="margin:0"><img src="' + esc(a.url) + '" alt="' + esc(a.caption || a.name) + '" /><figcaption class="muted">' + esc(a.caption || a.name) + "</figcaption></figure>";
      }
      return '<p><a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a> <span class=\"muted\">" + esc(a.caption || "") + "</span></p>";
    }).join("");
    var snapshot = Object.keys(c.patientSnapshot || {}).map(function (key) {
      return "<li>" + esc(key.replace(/([A-Z])/g, " $1")) + ": " + esc(c.patientSnapshot[key]) + "</li>";
    }).join("");

    $("#preview-content").innerHTML = '<div class="preview-sheet">' +
      '<div class="pill-row"><span class="pill pill-accent">' + esc(c.caseCode || "CASE") + " / " + esc((c.specialty || "").toUpperCase()) + "</span>" +
      '<span class="pill">' + esc(c.difficulty) + '</span><span class="pill pill-warn">Draft preview</span></div>' +
      "<h3>" + esc(c.title) + "</h3><p>" + esc(c.description) + "</p>" +
      '<div class="preview-block"><h4>Learning objectives</h4>' + list((c.learningObjectives || []).map(esc), "None authored.") + "</div>" +
      '<div class="preview-block"><h4>Patient snapshot</h4>' + (snapshot ? "<ul>" + snapshot + "</ul>" : '<p class="muted">None authored.</p>') + "</div>" +
      '<div class="preview-block"><h4>Presenting complaint</h4><p>“' + esc((c.chiefComplaint || {}).quote) + "”</p><p class=\"muted\">" + esc(((c.chiefComplaint || {}).meta || []).join(" · ")) + "</p></div>" +
      infoHtml +
      '<div class="preview-block"><h4>Investigations</h4>' + invHtml + "</div>" +
      '<div class="preview-block"><h4>Differentials</h4>' + ddHtml + "</div>" +
      '<div class="preview-block"><h4>Decision checkpoints</h4>' + qHtml + "</div>" +
      '<div class="preview-block"><h4>Treatments</h4>' + txHtml + "</div>" +
      '<div class="preview-block"><h4>Scoring</h4><p>Correct diagnosis: <strong>' + esc(c.scoring.correctDiagnosis) + "</strong> · Minimum worked differentials: " + esc(c.scoring.minWorkedDd) + "</p>" +
      '<p class="muted">Required info: ' + esc(c.scoring.requiredInfo.join(", ")) + " · Key differentials: " + esc(c.scoring.keyDds.join(", ")) + "</p></div>" +
      (attachmentsHtml ? '<div class="preview-block"><h4>Attachments</h4><div class="preview-images">' + attachmentsHtml + "</div></div>" : "") +
      '<div class="preview-block"><h4>Debrief teaching note</h4><p>' + esc(c.teachingNote) + "</p></div>" +
      '<div class="action-row"><button class="btn btn-primary" id="preview-play" type="button">Save &amp; open in simulation</button></div></div>';
  }

  function populateExport(c) {
    $("#export-json").textContent = window.MedCaseStore.exportCase(c);
    var entry = {
      id: c.id, file: c.id + ".json", title: c.title, specialty: c.specialty,
      difficulty: c.difficulty, description: c.description, estimatedMinutes: c.estimatedMinutes
    };
    $("#manifest-json").textContent = JSON.stringify(entry, null, 2);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Copied to clipboard."); }, function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try { document.execCommand("copy"); toast("Copied to clipboard."); }
    catch (e) { toast("Copy failed — select and copy the text manually."); }
    area.remove();
  }

  /* ---------- Events ---------- */
  $$("#builder-nav button").forEach(function (btn) {
    btn.addEventListener("click", function () { switchPanel(btn.getAttribute("data-panel")); });
  });

  [["#info-rows", addInfoRow], ["#inv-rows", addInvRow], ["#dd-rows", addDdRow], ["#question-rows", addQuestionRow], ["#tx-rows", addTxRow]].forEach(function (pair) {
    $(pair[0]).addEventListener("click", function (e) {
      if (e.target.closest("[data-remove-row]")) e.target.closest("[data-row]").remove();
    });
  });
  $("#add-info").addEventListener("click", function () { addInfoRow(); });
  $("#add-inv").addEventListener("click", function () { addInvRow(); });
  $("#add-dd").addEventListener("click", function () { addDdRow(); });
  $("#add-question").addEventListener("click", function () { addQuestionRow(); });
  $("#add-tx").addEventListener("click", function () { addTxRow(); });

  $("#attachment-list").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-remove-attachment]");
    if (!btn) return;
    var item = e.target.closest("[data-attachment-id]");
    var id = item && item.getAttribute("data-attachment-id");
    model.attachments = (model.attachments || []).filter(function (a) { return a._rowId !== id; });
    renderAttachments();
  });
  $("#attachment-list").addEventListener("input", function (e) {
    if (!e.target.classList.contains("attachment-caption")) return;
    var item = e.target.closest("[data-attachment-id]");
    var id = item && item.getAttribute("data-attachment-id");
    (model.attachments || []).forEach(function (a) { if (a._rowId === id) a.caption = e.target.value; });
  });
  $("#add-files").addEventListener("click", function () { $("#attachment-files").click(); });
  $("#attachment-files").addEventListener("change", function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    var errors = [];
    var accepted = [];
    var total = (model.attachments || []).reduce(function (sum, a) { return sum + String(a.url || "").length; }, 0);
    files.forEach(function (file) {
      if (file.size > MAX_FILE_BYTES) { errors.push(file.name + " is larger than 1.5 MB."); return; }
      if (total + file.size > MAX_TOTAL_BYTES) { errors.push(file.name + " would exceed the 3 MB draft attachment budget."); return; }
      total += file.size;
      accepted.push(file);
    });
    var index = 0;
    function next() {
      if (index >= accepted.length) {
        renderAttachments();
        if (errors.length) showMessage("error", errors);
        else showMessage("ok", [accepted.length + " attachment" + (accepted.length === 1 ? "" : "s") + " added."]);
        return;
      }
      var file = accepted[index++];
      var reader = new FileReader();
      reader.onload = function () {
        model.attachments.push({
          _rowId: uid(), name: file.name, type: file.type || "application/octet-stream",
          url: String(reader.result || ""), caption: ""
        });
        next();
      };
      reader.onerror = function () { errors.push("Could not read " + file.name + "."); next(); };
      reader.readAsDataURL(file);
    }
    next();
  });

  $("#new-btn").addEventListener("click", function () {
    if (currentId && !window.confirm("Leave this draft and start a new case?")) return;
    currentId = "";
    fillForm(blankCase());
    refreshDraftSelect();
    updateStatus();
    clearMessage();
    switchPanel("details");
  });
  $("#draft-select").addEventListener("change", function () {
    if (!this.value) {
      if (currentId && !window.confirm("Leave this draft and start a new case?")) { this.value = currentId; return; }
      currentId = "";
      fillForm(blankCase());
      updateStatus();
      clearMessage();
      switchPanel("details");
    } else loadDraft(this.value);
  });
  $("#save-btn").addEventListener("click", saveCurrent);
  $("#delete-btn").addEventListener("click", deleteCurrent);

  $("#validate-btn").addEventListener("click", function () {
    var checked = validateCurrent();
    if (checked.result.valid) showMessage("ok", ["Case is valid and ready to preview, export, or publish."]);
    else showMessage("error", checked.result.errors);
  });

  $("#preview-btn").addEventListener("click", function () {
    var checked = validateCurrent();
    if (!checked.result.valid) { showMessage("error", checked.result.errors); return; }
    renderPreview(checked.caseData);
    clearMessage();
    switchPanel("preview");
  });

  $("#preview-content").addEventListener("click", function (e) {
    if (!e.target.closest("#preview-play")) return;
    var built = buildCaseData();
    if (!built.caseData.id) { showMessage("error", ["Case id is required."]); return; }
    var saved = window.MedCaseStore.saveDraft(built.caseData);
    if (!saved.ok) { showMessage("error", [saved.error]); return; }
    currentId = saved.case.id;
    window.location.href = "simulation.html?case=" + encodeURIComponent(currentId);
  });

  $("#export-btn").addEventListener("click", function () {
    var checked = validateCurrent();
    if (!checked.result.valid) { showMessage("error", checked.result.errors); return; }
    populateExport(checked.caseData);
    clearMessage();
    switchPanel("export");
  });
  $("#copy-json").addEventListener("click", function () { copyText($("#export-json").textContent); });
  $("#copy-manifest").addEventListener("click", function () { copyText($("#manifest-json").textContent); });

  $("#import-btn").addEventListener("click", function () { $("#import-file").click(); });
  $("#import-file").addEventListener("change", function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var result = window.MedCaseStore.importCase(String(reader.result || ""), { ignoreId: currentId || undefined });
      if (!result.ok) { showMessage("error", result.errors.concat(result.warnings || [])); return; }
      currentId = result.case.id;
      fillForm(result.case);
      refreshDraftSelect();
      updateStatus();
      showMessage("ok", ["Imported \"" + result.case.title + "\". Review it, then save as a draft or export it."].concat(result.warnings || []));
      switchPanel("details");
    };
    reader.onerror = function () { showMessage("error", ["The file could not be read."]); };
    reader.readAsText(file);
  });

  /* ---------- Init ---------- */
  refreshDraftSelect();
  fillForm(blankCase());
  updateStatus();
  var requested = new URLSearchParams(window.location.search).get("case");
  if (requested) {
    if (window.MedCaseStore.isPublishedId(requested)) {
      showMessage("error", ["\"" + requested + "\" is a published case and is read-only here. Copy it to a draft from the Case Library to edit it."]);
    } else loadDraft(requested);
  }
})();
