/* MedCase Studio — decision-driven case simulation. Plain JS, no dependencies. */
(function () {
  "use strict";

  var TOTAL_STEPS = 5;
  var STEP_LABELS = ["Chief complaint", "Investigations", "Differential & provisional dx", "Treatment plan", "Review"];

  var params = new URLSearchParams(window.location.search);
  var requestedId = params.get("case");
  var caseId = requestedId || window.MedCaseStore.getDefaultId();
  var activeCase = window.MedCaseStore.getCase(caseId);
  if (!activeCase) {
    window.location.href = "library.html";
    return;
  }
  caseId = activeCase.id;

  var INFO = activeCase.info || {};
  var INVESTIGATIONS = activeCase.investigations || [];
  var DDS = activeCase.dds || [];
  var TREATMENTS = activeCase.treatments || [];
  var QUESTIONS = activeCase.questions || [];
  var ATTACHMENTS = activeCase.attachments || [];
  var SCORING = activeCase.scoring || {};
  var REQUIRED_INFO = SCORING.requiredInfo || [];
  var KEY_DDS = SCORING.keyDds || [];
  var MIN_WORKED_DD = typeof SCORING.minWorkedDd === "number" ? SCORING.minWorkedDd : 2;
  var AUTHORED_PROVISIONAL = activeCase.provisionalOptions || [];
  var CORRECT_DX = SCORING.correctDiagnosis || (AUTHORED_PROVISIONAL[0] && AUTHORED_PROVISIONAL[0].id) || "other";
  var PROVISIONAL_OPTIONS = (function () {
    var list = AUTHORED_PROVISIONAL.slice();
    function ensure(id, name) {
      if (!id) return;
      var exists = list.some(function (o) { return o.id === id; });
      if (!exists) list.push({ id: id, name: name || id });
    }
    DDS.forEach(function (d) { ensure(d.id, d.name); });
    ensure(CORRECT_DX, CORRECT_DX);
    ensure("other", "Other / uncertain");
    return list;
  })();

  var invById = {}, txById = {}, ddById = {};
  INVESTIGATIONS.forEach(function (t) { invById[t.id] = t; });
  TREATMENTS.forEach(function (t) { txById[t.id] = t; });
  DDS.forEach(function (d) { ddById[d.id] = d; });

  function diagnosisName(id) {
    var found = PROVISIONAL_OPTIONS.filter(function (o) { return o.id === id; })[0];
    if (found) return found.name;
    if (ddById[id]) return ddById[id].name;
    if (id === "other") return "Other / uncertain";
    return "None";
  }

  function defaultState() {
    return {
      step: 0, requestedInfo: [], ordered: [], ddSelected: [], ddAnswers: {},
      finalDx: null, walkIndex: 0, reasoning: "", treatments: [], customActions: [],
      questionAnswers: {}, reviewSeen: false, present: false
    };
  }

  function loadState() {
    var base = defaultState();
    try {
      var saved = window.MedCaseProgress.load(caseId, base);
      if (!saved || typeof saved !== "object") return base;
      Object.keys(base).forEach(function (k) { if (saved[k] !== undefined && saved[k] !== null) base[k] = saved[k]; });
      ["requestedInfo", "ordered", "ddSelected", "treatments", "customActions"].forEach(function (k) {
        if (!Array.isArray(base[k])) base[k] = [];
      });
      if (!base.ddAnswers || typeof base.ddAnswers !== "object") base.ddAnswers = {};
      if (!base.questionAnswers || typeof base.questionAnswers !== "object") base.questionAnswers = {};
      if (typeof base.step !== "number" || base.step < 0 || base.step >= TOTAL_STEPS) base.step = 0;
      if (typeof base.walkIndex !== "number" || base.walkIndex < 0) base.walkIndex = 0;
      return base;
    } catch (e) { return base; }
  }

  var state = loadState();
  var invFilter = "all", txFilter = "all";

  function saveState() {
    window.MedCaseProgress.save(caseId, state);
  }

  function $ (s, r) { return (r || document).querySelector(s); }
  function $$ (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  var toastEl = $("#toast"), toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-visible"); }, 2500);
  }
  function setFeedback(el, type, text) {
    el.className = "feedback" + (type ? " is-" + type : "");
    el.innerHTML = '<span class="feedback-icon" aria-hidden="true">' + (type === "good" ? "✓" : type === "bad" ? "!" : "◎") + "</span><span>" + text + "</span>";
  }

  /* ---------- gates + navigation ---------- */
  function workedCount() {
    return state.ddSelected.filter(function (id) { return !!state.ddAnswers[id]; }).length;
  }
  function gate(step) {
    if (step === 0) return REQUIRED_INFO.every(function (id) { return state.requestedInfo.indexOf(id) !== -1; });
    if (step === 1) return state.ordered.length > 0;
    if (step === 2) return !!state.finalDx && workedCount() >= MIN_WORKED_DD &&
      QUESTIONS.every(function (q) { return !!state.questionAnswers[q.id]; });
    if (step === 3) return state.treatments.length + state.customActions.length > 0;
    return true;
  }

  var stepList = $("#step-list"), sections = $$(".step");
  var prevBtn = $("#prev-btn"), nextBtn = $("#next-btn"), navStatus = $("#nav-status");
  var progressFill = $("#progress-fill"), progressLabel = $("#progress-label"), progressCaption = $("#progress-caption");

  function buildStepList() {
    stepList.innerHTML = STEP_LABELS.map(function (label, i) {
      return '<li class="step-item"><button class="step-link" type="button" data-step="' + i + '"><span class="step-num">' + (i + 1) + '</span><span class="step-label">' + label + "</span></button></li>";
    }).join("");
    $$(".step-link", stepList).forEach(function (btn) {
      btn.addEventListener("click", function () { showStep(Number(btn.getAttribute("data-step"))); });
    });
  }

  function completedCount() {
    var n = [0, 1, 2, 3].filter(gate).length;
    if (state.reviewSeen) n += 1;
    return n;
  }

  function updateProgress() {
    var pct = Math.round((completedCount() / TOTAL_STEPS) * 100);
    progressFill.style.width = pct + "%";
    progressLabel.textContent = pct + "%";
    progressCaption.textContent = "Step " + (state.step + 1) + " of " + TOTAL_STEPS + " · " + STEP_LABELS[state.step];
    $$(".step-link", stepList).forEach(function (btn, i) {
      btn.classList.toggle("is-active", i === state.step);
      btn.classList.toggle("is-complete", i < state.step && gate(i));
      btn.setAttribute("aria-current", i === state.step ? "step" : "false");
      $(".step-num", btn).textContent = i < state.step && gate(i) ? "✓" : String(i + 1);
    });
  }

  function showStep(index, scroll) {
    state.step = clamp(index, 0, TOTAL_STEPS - 1);
    if (state.step === 4) state.reviewSeen = true;
    sections.forEach(function (s, i) {
      var active = i === state.step;
      s.classList.toggle("is-active", active);
      s.hidden = !active;
    });
    if (state.step === 4) renderReview();
    renderNav();
    updateProgress();
    saveState();
    if (scroll !== false) {
      var layout = $(".layout");
      window.scrollTo({ top: layout.getBoundingClientRect().top + window.pageYOffset - 16, behavior: "smooth" });
    }
  }

  function renderNav() {
    prevBtn.disabled = state.step === 0;
    nextBtn.hidden = state.step === 4;
    nextBtn.disabled = !gate(state.step);
    nextBtn.textContent = state.step === 3 ? "Finish & review →" : "Continue →";
    navStatus.textContent = "Step " + (state.step + 1) + " of " + TOTAL_STEPS;
  }

  function refresh() { renderNav(); updateProgress(); saveState(); }

  prevBtn.addEventListener("click", function () { showStep(state.step - 1); });
  nextBtn.addEventListener("click", function () {
    if (!gate(state.step)) return;
    showStep(state.step + 1);
  });

  /* ---------- Case-driven shell ---------- */
  function applyCaseMeta() {
    document.title = "MedCase Studio — " + activeCase.title;
    var meta = [];
    if (activeCase.caseCode) meta.push('<span class="pill pill-accent">' + esc(activeCase.caseCode.toUpperCase()) + " / " + esc((activeCase.specialty || "").toUpperCase()) + "</span>");
    if (activeCase.secondarySpecialty) meta.push('<span class="pill">' + esc(activeCase.secondarySpecialty) + "</span>");
    if (activeCase.difficulty) meta.push('<span class="pill">' + esc(activeCase.difficulty) + " level</span>");
    if (activeCase.estimatedMinutes) meta.push('<span class="pill">≈ ' + esc(activeCase.estimatedMinutes) + " min</span>");
    if (activeCase._source === "draft") meta.push('<span class="pill pill-warn">Local draft</span>');
    $("#hero-meta").innerHTML = meta.join("");
    $("#hero-title").textContent = activeCase.title || "Untitled case";
    $("#hero-sub").textContent = activeCase.description || "";
    $("#hero-objectives").innerHTML = '<span class="objectives-label">Learning objectives</span>' +
      (activeCase.learningObjectives || []).map(function (o) { return "<span>" + esc(o) + "</span>"; }).join("");
    var snapshot = activeCase.patientSnapshot || {};
    $("#hero-snapshot").innerHTML = Object.keys(snapshot).map(function (key) {
      var label = key.replace(/([A-Z])/g, " $1").replace(/^./, function (c) { return c.toUpperCase(); });
      return "<div><dt>" + esc(label) + "</dt><dd>" + esc(snapshot[key]) + "</dd></div>";
    }).join("");
    $("#hero-disclaimer").textContent = activeCase.disclaimer || "Fictional case. Educational use only — not clinical advice.";
    $("#complaint-quote").textContent = "“" + (activeCase.chiefComplaint || {}).quote + "”";
    $("#complaint-meta").innerHTML = ((activeCase.chiefComplaint || {}).meta || []).map(function (m) { return "<span>" + esc(m) + "</span>"; }).join("");
    $("#info-prompt").textContent = "Choose what to ask or review. " +
      (REQUIRED_INFO.length ? "Required here: " + REQUIRED_INFO.map(function (id) { return (INFO[id] || {}).label || id; }).join(", ") + ". " : "") +
      "The rest are your clinical judgement.";
  }

  function buildRequestGrid() {
    $("#request-grid").innerHTML = Object.keys(INFO).map(function (key) {
      return '<button class="request-btn" type="button" data-info="' + key + '"><span class="request-icon" aria-hidden="true">＋</span>' +
        '<span class="request-text"><strong>' + esc(INFO[key].label || key) + "</strong><small>" + esc(INFO[key].hint || "") + "</small></span>" +
        '<span class="request-state">Request</span></button>';
    }).join("");
  }

  function buildFilters(selector, items) {
    var el = $(selector);
    if (!el) return;
    var categories = [];
    items.forEach(function (item) { if (item.cat && categories.indexOf(item.cat) === -1) categories.push(item.cat); });
    el.innerHTML = '<button class="filter-chip is-active" type="button" data-filter="all">All</button>' +
      categories.map(function (cat) { return '<button class="filter-chip" type="button" data-filter="' + esc(cat) + '">' + esc(cat) + "</button>"; }).join("");
  }

  /* ---------- Step 1: request-driven information ---------- */
  function renderInfo() {
    $("#info-count").textContent = state.requestedInfo.length + " of " + Object.keys(INFO).length + " available";
    $$(".request-btn").forEach(function (btn) {
      var done = state.requestedInfo.indexOf(btn.getAttribute("data-info")) !== -1;
      btn.classList.toggle("is-done", done);
      btn.disabled = done;
      $(".request-state", btn).textContent = done ? "Requested ✓" : "Request";
      $(".request-icon", btn).textContent = done ? "✓" : "＋";
    });

    var html = "";
    Object.keys(INFO).forEach(function (key) {
      if (state.requestedInfo.indexOf(key) !== -1) {
        html += '<article class="info-card revealed-card">' + window.MedCaseSchema.sanitizeHtml(INFO[key].html) + "</article>";
      }
    });
    $("#info-results").innerHTML = html || '<div class="empty-state"><span aria-hidden="true">◌</span><p>No information requested yet. Only the chief complaint is available.</p></div>';
    $$(".revealed-card", $("#info-results")).forEach(function (card, i) { card.style.animationDelay = (i * 60) + "ms"; });

    var missing = REQUIRED_INFO.filter(function (id) { return state.requestedInfo.indexOf(id) === -1; });
    if (!missing.length) {
      setFeedback($("#info-feedback"), "good", "Required information gathered. You can still request the optional sections — your call.");
    } else {
      setFeedback($("#info-feedback"), "", "Required before continuing: " + missing.map(function (id) { return ((INFO[id] || {}).label || id).toLowerCase(); }).join(", ") + ".");
    }
  }

  $("#request-grid").addEventListener("click", function (e) {
    var btn = e.target.closest(".request-btn");
    if (!btn || btn.disabled) return;
    var key = btn.getAttribute("data-info");
    if (state.requestedInfo.indexOf(key) === -1) {
      state.requestedInfo.push(key);
      toast((INFO[key] || {}).label + " added to your assessment.");
    }
    renderInfo();
    refresh();
  });

  /* ---------- Step 2: searchable investigations ---------- */
  function renderInvestigations() {
    var q = ($("#inv-search").value || "").trim().toLowerCase();
    var items = INVESTIGATIONS.filter(function (t) {
      return (invFilter === "all" || t.cat === invFilter) && (!q || (t.name + " " + t.cat).toLowerCase().indexOf(q) !== -1);
    });
    $("#inv-catalog").innerHTML = items.length ? items.map(function (t) {
      var done = state.ordered.indexOf(t.id) !== -1;
      return '<button class="order-item' + (done ? " is-ordered" : "") + '" type="button" data-inv="' + t.id + '"' + (done ? " disabled" : "") + ">" +
        '<span class="order-name">' + esc(t.name) + '</span><span class="order-cat">' + esc(t.cat) + "</span>" +
        '<span class="order-action">' + (done ? "Ordered ✓" : "Order +") + "</span></button>";
    }).join("") : '<div class="empty-state"><span aria-hidden="true">⌕</span><p>No investigations match that search.</p></div>';

    var results = state.ordered.map(function (id, i) {
      var t = invById[id];
      return '<article class="result-card"><div class="result-head"><span class="result-index">' + (i + 1) + "</span><div><h4>" + esc(t.name) + '</h4><span class="result-cat">' + esc(t.cat) + "</span></div></div>" +
        '<p class="result-value">' + esc(t.result) + '</p><p class="result-interp"><strong>Interpretation:</strong> ' + esc(t.interpretation) + "</p></article>";
    }).join("");
    $("#results-list").innerHTML = results || '<div class="empty-state"><span aria-hidden="true">◌</span><p>No investigations ordered yet. Search above and choose your tests.</p></div>';
    $("#inv-count").textContent = state.ordered.length + (state.ordered.length === 1 ? " test ordered" : " tests ordered");
    setFeedback($("#inv-feedback"), state.ordered.length ? "good" : "",
      state.ordered.length ? "Results are available below. You can keep ordering more tests before you move on." : "Order at least one investigation to continue.");
  }

  $("#inv-search").addEventListener("input", renderInvestigations);
  $("#inv-filters").addEventListener("click", function (e) {
    var btn = e.target.closest(".filter-chip");
    if (!btn) return;
    invFilter = btn.getAttribute("data-filter");
    $$(".filter-chip", $("#inv-filters")).forEach(function (b) { b.classList.toggle("is-active", b === btn); });
    renderInvestigations();
  });
  $("#inv-catalog").addEventListener("click", function (e) {
    var btn = e.target.closest(".order-item");
    if (!btn || btn.disabled) return;
    var id = btn.getAttribute("data-inv");
    if (state.ordered.indexOf(id) === -1) {
      state.ordered.push(id);
      toast(invById[id].name + " ordered — result available.");
    }
    renderInvestigations();
    refresh();
  });

  /* ---------- Case attachments (rendered only when the case has any) ---------- */
  function safeAttachmentUrl(url) {
    var u = String(url == null ? "" : url).trim();
    if (/^(https?:\/\/|\.{0,2}\/|\/)/i.test(u)) return u;
    if (/^data:(image\/|application\/pdf|text\/)/i.test(u)) return u;
    return "";
  }

  function isImageAttachment(a) {
    var url = String(a.url || "");
    if (/^image\//i.test(String(a.type || ""))) return true;
    if (/^data:image\//i.test(url)) return true;
    return /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(url);
  }

  function renderAttachments() {
    var panel = $("#case-attachments");
    if (!ATTACHMENTS.length) { panel.hidden = true; return; }
    panel.hidden = false;
    $("#attachment-count").textContent = ATTACHMENTS.length + (ATTACHMENTS.length === 1 ? " file" : " files");
    $("#case-attachment-list").innerHTML = ATTACHMENTS.map(function (a) {
      var name = esc(a.name || "Attachment");
      var caption = a.caption ? '<span class="case-attachment-caption">' + esc(a.caption) + "</span>" : "";
      var url = safeAttachmentUrl(a.url);
      if (!url) {
        return '<div class="case-attachment is-unavailable"><span class="case-attachment-icon" aria-hidden="true">!</span>' +
          '<span class="case-attachment-text"><strong>' + name + "</strong>" + caption +
          '<span class="case-attachment-note">Unavailable link — ask the case author to check it.</span></span></div>';
      }
      if (isImageAttachment(a)) {
        return '<figure class="case-attachment is-image"><img src="' + esc(url) + '" alt="' + esc(a.caption || a.name || "Case attachment") + '" loading="lazy" />' +
          "<figcaption><strong>" + name + "</strong>" + caption + "</figcaption></figure>";
      }
      var isData = /^data:/i.test(url);
      return '<a class="case-attachment is-link" href="' + esc(url) + '"' +
        (isData ? ' download="' + esc(a.name || "attachment") + '"' : ' target="_blank" rel="noopener"') +
        '><span class="case-attachment-icon" aria-hidden="true">&#8599;</span>' +
        '<span class="case-attachment-text"><strong>' + name + "</strong>" + caption + "</span></a>";
    }).join("");
  }

  /* ---------- Step 3: differential bucket, guided work-through, provisional diagnosis ---------- */
  function setProvisional(id) {
    state.finalDx = id || null;
    // If the chosen provisional is one of the differentials, show it in the bucket too.
    if (id && ddById[id] && state.ddSelected.indexOf(id) === -1) state.ddSelected.push(id);
    renderDD();
    refresh();
    toast("Provisional diagnosis set.");
  }

  function renderDD() {
    var bucketProvisional = state.finalDx
      ? '<button class="chip bucket-provisional is-provisional" type="button" data-bucket-provisional><span class="chip-check">&#9733;</span>' + esc(diagnosisName(state.finalDx)) + '<span class="chip-provisional">provisional</span></button>'
      : '<button class="chip bucket-provisional" type="button" data-bucket-provisional><span class="chip-check">&#9734;</span>No provisional diagnosis yet<span class="chip-provisional">tap to choose</span></button>';
    $("#dd-list").innerHTML = bucketProvisional + DDS.map(function (d) {
      var on = state.ddSelected.indexOf(d.id) !== -1;
      var provisional = state.finalDx === d.id;
      return '<button class="chip' + (on ? " is-selected" : "") + (provisional ? " is-provisional" : "") + '" type="button" data-dd="' + d.id + '" aria-pressed="' + on + '"><span class="chip-check">' + (provisional ? "&#9733;" : "&#10003;") + "</span>" + esc(d.name) + (provisional ? '<span class="chip-provisional">provisional</span>' : "") + "</button>";
    }).join("");
    $("#dd-count").textContent = state.ddSelected.length + " selected \u00b7 " + MIN_WORKED_DD + " need working through";

    var done = workedCount();
    $("#walk-count").textContent = done + " of " + state.ddSelected.length + " worked through" + (done >= MIN_WORKED_DD ? " \u00b7 minimum met" : " \u00b7 " + MIN_WORKED_DD + " needed to continue");

    if (!state.ddSelected.length) {
      state.walkIndex = 0;
      $("#walkthrough").innerHTML = '<div class="empty-state"><span aria-hidden="true">&#9678;</span><p>Add at least one diagnosis to the bucket to start working through it.</p></div>';
    } else {
      state.walkIndex = Math.max(0, Math.min(state.walkIndex, state.ddSelected.length - 1));
      var id = state.ddSelected[state.walkIndex];
      var d = ddById[id];
      var answer = state.ddAnswers[id] || "";
      var status = "";
      if (answer) {
        if (answer === d.correct) {
          var missing = d.requires.filter(function (r) { return state.ordered.indexOf(r) === -1; });
          status = missing.length
            ? '<span class="dd-status is-warn">Right idea, but no supporting data for: ' + missing.map(function (r) { return esc(invById[r].name); }).join(", ") + "</span>"
            : '<span class="dd-status is-good">&#10003; Supported by ordered data</span>';
        } else {
          status = '<span class="dd-status is-bad">Not convincing - reconsider</span>';
        }
      }
      var dots = state.ddSelected.map(function (sid, i) {
        var cls = "walk-dot" + (i === state.walkIndex ? " is-active" : "") + (state.ddAnswers[sid] ? " is-done" : "");
        return '<span class="' + cls + '" title="' + esc(ddById[sid].name) + '"></span>';
      }).join("");
      var options = d.options.map(function (o) {
        var picked = o.value === answer;
        return '<button class="walk-option' + (picked ? " is-picked" : "") + '" type="button" data-walk-option="' + o.value + '" aria-pressed="' + picked + '"><span class="walk-option-mark">' + (picked ? "&#9679;" : "&#9675;") + "</span>" + esc(o.label) + "</button>";
      }).join("");
      $("#walkthrough").innerHTML =
        '<div class="walk-card"><div class="walk-head"><div><span class="walk-step">WORKING THROUGH ' + (state.walkIndex + 1) + " OF " + state.ddSelected.length + '</span><h4>' + esc(d.name) + "</h4></div>" +
        '<button class="btn btn-outline btn-sm" type="button" data-walk-provisional="' + id + '">' + (state.finalDx === id ? "&#9733; Provisional" : "&#9734; Set as provisional") + "</button></div>" +
        '<div class="walk-dots">' + dots + "</div>" +
        '<p class="walk-question">' + esc(d.prompt || "What finding or test best supports or excludes this?") + '</p>' +
        '<div class="walk-options">' + options + "</div>" +
        (status ? '<div class="walk-status">' + status + "</div>" : "") +
        '<div class="walk-nav"><button class="btn btn-outline btn-sm" type="button" data-walk-prev' + (state.walkIndex === 0 ? " disabled" : "") + ">&larr; Previous</button>" +
        '<button class="btn btn-outline btn-sm" type="button" data-walk-next' + (state.walkIndex === state.ddSelected.length - 1 ? " disabled" : "") + ">Next &rarr;</button></div></div>";
    }

    $("#provisional-options").innerHTML = PROVISIONAL_OPTIONS.map(function (o) {
      var chosen = state.finalDx === o.id;
      var inBucket = state.ddSelected.indexOf(o.id) !== -1;
      return '<button class="provisional-option' + (chosen ? " is-chosen" : "") + '" type="button" data-provisional="' + o.id + '" aria-pressed="' + chosen + '"><span class="provisional-star">' + (chosen ? "&#9733;" : "&#9734;") + '</span><span class="provisional-name">' + esc(o.name) + '</span><span class="provisional-tag">' + (inBucket ? "in your bucket" : "not in bucket") + "</span></button>";
    }).join("");
    $("#provisional-status").textContent = state.finalDx ? "Provisional: " + diagnosisName(state.finalDx) : "Not chosen yet";
    var ready = done >= MIN_WORKED_DD;
    $("#dx-hint").textContent = state.finalDx
      ? (ready ? "Ready to continue - you can still change the provisional diagnosis." : "Work through at least " + MIN_WORKED_DD + " bucket diagnoses to continue; the rest can stay unworked.")
      : "Choose one provisional diagnosis. Work through at least " + MIN_WORKED_DD + " bucket diagnoses to continue; the rest can stay unworked.";
    $("#dx-reasoning").value = state.reasoning;
  }

  function renderQuestions() {
    var panel = $("#questions-panel");
    if (!QUESTIONS.length) { panel.hidden = true; return; }
    panel.hidden = false;
    var answered = QUESTIONS.filter(function (q) { return !!state.questionAnswers[q.id]; }).length;
    $("#question-count").textContent = answered + " of " + QUESTIONS.length + " answered";
    $("#questions-list").innerHTML = QUESTIONS.map(function (q, i) {
      var chosen = state.questionAnswers[q.id];
      var options = q.options.map(function (o) {
        var picked = o.value === chosen;
        return '<button class="walk-option' + (picked ? " is-picked" : "") + '" type="button" data-question="' + q.id + '" data-option="' + esc(o.value) + '" aria-pressed="' + picked + '"><span class="walk-option-mark">' + (picked ? "✓" : "○") + "</span>" + esc(o.label) + "</button>";
      }).join("");
      var feedback = "";
      if (chosen) {
        var correct = chosen === q.correct;
        feedback = '<div class="walk-status">' + (correct
          ? '<span class="dd-status is-good">✓ Correct</span>'
          : '<span class="dd-status is-bad">Not the best answer</span>') +
          '<p class="question-explanation">' + esc(q.explanation || "") + "</p></div>";
      }
      return '<article class="question-card"><h4>' + (i + 1) + " · " + esc(q.prompt) + "</h4>" +
        '<div class="walk-options">' + options + "</div>" + feedback + "</article>";
    }).join("");
  }

  $("#questions-list").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-question]");
    if (!btn) return;
    state.questionAnswers[btn.getAttribute("data-question")] = btn.getAttribute("data-option");
    renderQuestions();
    refresh();
  });

  $("#dd-list").addEventListener("click", function (e) {
    var bucketProvisional = e.target.closest("[data-bucket-provisional]");
    if (bucketProvisional) {
      var picker = $(".provisional-picker");
      picker.scrollIntoView({ behavior: "smooth", block: "center" });
      var firstOption = $(".provisional-option", picker);
      if (firstOption) firstOption.focus();
      return;
    }
    var btn = e.target.closest(".chip");
    if (!btn) return;
    var id = btn.getAttribute("data-dd");
    var idx = state.ddSelected.indexOf(id);
    if (idx === -1) state.ddSelected.push(id);
    else {
      state.ddSelected.splice(idx, 1);
      delete state.ddAnswers[id];
      if (state.finalDx === id) state.finalDx = null;
    }
    renderDD();
    refresh();
  });

  $("#walkthrough").addEventListener("click", function (e) {
    var opt = e.target.closest("[data-walk-option]");
    if (opt) {
      state.ddAnswers[state.ddSelected[state.walkIndex]] = opt.getAttribute("data-walk-option");
      renderDD();
      refresh();
      return;
    }
    var set = e.target.closest("[data-walk-provisional]");
    if (set) {
      setProvisional(set.getAttribute("data-walk-provisional"));
      return;
    }
    var prev = e.target.closest("[data-walk-prev]");
    if (prev && !prev.disabled) { state.walkIndex -= 1; renderDD(); saveState(); return; }
    var next = e.target.closest("[data-walk-next]");
    if (next && !next.disabled) { state.walkIndex += 1; renderDD(); saveState(); }
  });

  $("#provisional-options").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-provisional]");
    if (!btn) return;
    setProvisional(btn.getAttribute("data-provisional"));
  });

  $("#dx-reasoning").addEventListener("input", function () { state.reasoning = $("#dx-reasoning").value; saveState(); });

  /* ---------- Step 4: treatments ---------- */
  function renderTreatments() {
    var q = ($("#tx-search").value || "").trim().toLowerCase();
    var items = TREATMENTS.filter(function (t) {
      return (txFilter === "all" || t.cat === txFilter) && (!q || (t.name + " " + t.cat).toLowerCase().indexOf(q) !== -1);
    });
    $("#tx-catalog").innerHTML = items.length ? items.map(function (t) {
      var on = state.treatments.indexOf(t.id) !== -1;
      return '<button class="order-item' + (on ? " is-selected" : "") + '" type="button" data-tx="' + t.id + '" aria-pressed="' + on + '">' +
        '<span class="order-name">' + esc(t.name) + '</span><span class="order-cat">' + esc(t.cat) + "</span>" +
        '<span class="order-action">' + (on ? "In plan ✓" : "Add +") + "</span></button>";
    }).join("") : '<div class="empty-state"><span aria-hidden="true">⌕</span><p>No treatments match that search.</p></div>';

    var plan = state.treatments.map(function (id) {
      var t = txById[id];
      return '<div class="plan-item"><span class="plan-cat">' + esc(t.cat) + '</span><span class="plan-name">' + esc(t.name) + '</span><button class="remove-btn" type="button" data-remove-tx="' + id + '" aria-label="Remove ' + esc(t.name) + '">×</button></div>';
    }).join("");
    $("#tx-plan").innerHTML = plan || '<div class="empty-state"><span aria-hidden="true">◌</span><p>Select treatments above to build your plan.</p></div>';

    $("#custom-list").innerHTML = state.customActions.map(function (a, i) {
      return '<div class="plan-item custom"><span class="plan-cat">Custom</span><span class="plan-name">' + esc(a) + '</span><button class="remove-btn" type="button" data-remove-custom="' + i + '" aria-label="Remove custom action">×</button></div>';
    }).join("");

    var total = state.treatments.length + state.customActions.length;
    $("#tx-count").textContent = total + (total === 1 ? " intervention selected" : " interventions selected");
    setFeedback($("#tx-feedback"), total ? "good" : "",
      total ? "Your plan is recorded. You can still add or remove items before finishing." : "Select at least one intervention to finish the case.");
  }

  $("#tx-search").addEventListener("input", renderTreatments);
  $("#tx-filters").addEventListener("click", function (e) {
    var btn = e.target.closest(".filter-chip");
    if (!btn) return;
    txFilter = btn.getAttribute("data-filter");
    $$(".filter-chip", $("#tx-filters")).forEach(function (b) { b.classList.toggle("is-active", b === btn); });
    renderTreatments();
  });
  $("#tx-catalog").addEventListener("click", function (e) {
    var btn = e.target.closest(".order-item");
    if (!btn) return;
    var id = btn.getAttribute("data-tx");
    var idx = state.treatments.indexOf(id);
    if (idx === -1) state.treatments.push(id); else state.treatments.splice(idx, 1);
    renderTreatments();
    refresh();
  });
  $("#tx-plan").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-remove-tx]");
    if (!btn) return;
    var idx = state.treatments.indexOf(btn.getAttribute("data-remove-tx"));
    if (idx !== -1) state.treatments.splice(idx, 1);
    renderTreatments();
    refresh();
  });
  $("#custom-list").addEventListener("click", function (e) {
    var btn = e.target.closest("[data-remove-custom]");
    if (!btn) return;
    state.customActions.splice(Number(btn.getAttribute("data-remove-custom")), 1);
    renderTreatments();
    refresh();
  });
  $("#add-custom").addEventListener("click", function () {
    var input = $("#custom-tx");
    var val = (input.value || "").trim();
    if (!val) { toast("Type an action first."); return; }
    state.customActions.push(val);
    input.value = "";
    renderTreatments();
    refresh();
  });
  $("#custom-tx").addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); $("#add-custom").click(); }
  });

  /* ---------- Step 5: review ---------- */
  function computeReview() {
    var good = [], wrong = [], missed = [];
    var infoScore = 0;
    var weights = SCORING.infoWeights || {};
    var infoDefaults = SCORING.infoPoints || {};
    Object.keys(INFO).forEach(function (id) {
      var label = (INFO[id] || {}).label || id;
      var points = typeof weights[id] === "number" ? weights[id]
        : REQUIRED_INFO.indexOf(id) !== -1 ? (infoDefaults.core || 3)
        : id === "pmh" ? (infoDefaults.pmh || 2) : (infoDefaults.other || 1);
      if (state.requestedInfo.indexOf(id) !== -1) {
        infoScore += points;
        good.push("Requested " + label.toLowerCase() + ".");
      } else {
        missed.push("You did not request: " + label.toLowerCase() + ".");
      }
    });

    var invScore = 0;
    state.ordered.forEach(function (id) {
      var t = invById[id];
      invScore += t.points;
      if (t.points >= 5) good.push(t.name + " — " + t.teaching);
      else if (t.points > 0) good.push(t.name + " contributed useful information.");
      else wrong.push(t.name + " — " + t.teaching);
    });
    var missPenalty = SCORING.missedHighValuePenalty || {};
    INVESTIGATIONS.filter(function (t) { return t.value === "High value" && state.ordered.indexOf(t.id) === -1; }).forEach(function (t) {
      invScore -= typeof missPenalty[t.id] === "number" ? missPenalty[t.id] : (missPenalty.default || 4);
      missed.push("Key test not ordered: " + t.name + ".");
    });
    var clamps = SCORING.clamps || {};
    invScore = clamp(invScore, (clamps.inv || [-20, 30])[0], (clamps.inv || [-20, 30])[1]);

    var ddScore = 0;
    state.ddSelected.forEach(function (id) {
      var d = ddById[id];
      if (id === CORRECT_DX) {
        ddScore += 2;
        good.push("Considered the correct diagnosis in the differential: " + d.name + ".");
      } else if (KEY_DDS.indexOf(id) === -1) {
        ddScore -= 2;
        wrong.push(d.name + " was a low-yield differential in this presentation.");
      } else {
        ddScore += 2;
        good.push("Considered a relevant mimic: " + d.name + ".");
      }
      var answer = state.ddAnswers[id];
      if (answer === d.correct) {
        var missingTests = d.requires.filter(function (r) { return state.ordered.indexOf(r) === -1; });
        if (missingTests.length) {
          ddScore += 1;
          var missingNames = missingTests.map(function (r) { return (invById[r] || {}).name || r; }).join(", ");
          if (id === CORRECT_DX) {
            wrong.push("You evaluated " + d.name + " without the supporting test: " + missingNames + ".");
          } else {
            wrong.push("You excluded " + d.name + " without the supporting test: " + missingNames + ".");
          }
        } else {
          ddScore += 3;
          if (id === CORRECT_DX) {
            good.push("Correctly confirmed " + d.name + " using a discriminating finding.");
          } else {
            good.push("Correctly excluded " + d.name + " using a discriminating finding.");
          }
        }
      } else if (answer) {
        ddScore -= 1;
        if (id === CORRECT_DX) {
          wrong.push("The reason used to evaluate " + d.name + " was not discriminating.");
        } else {
          wrong.push("The reason used to exclude " + d.name + " was not discriminating.");
        }
      }
    });
    KEY_DDS.filter(function (id) { return id !== CORRECT_DX && state.ddSelected.indexOf(id) === -1; }).forEach(function (id) {
      ddScore -= 1;
      missed.push("Important mimic not considered: " + ((ddById[id] || {}).name || id) + ".");
    });
    ddScore = clamp(ddScore, (clamps.dd || [-10, 20])[0], (clamps.dd || [-10, 20])[1]);

    var isCorrect = state.finalDx === CORRECT_DX;
    var dxScore = isCorrect ? 15 : -15;
    if (isCorrect) good.push("Provisional diagnosis was correct: " + diagnosisName(CORRECT_DX) + ".");
    else wrong.push("Provisional diagnosis was incorrect — this was " + diagnosisName(CORRECT_DX) + ".");

    var txScore = 0;
    state.treatments.forEach(function (id) {
      var t = txById[id];
      txScore += t.points;
      if (t.points >= 4) good.push(t.name + " — " + t.teaching);
      else if (t.points > 0) good.push(t.name + " was a reasonable addition.");
      else wrong.push(t.name + " — " + t.teaching);
    });
    (SCORING.requiredTreatments || []).forEach(function (req) {
      var ids = req.anyOf || [req.id];
      if (!ids.some(function (id) { return state.treatments.indexOf(id) !== -1; })) {
        txScore += typeof req.points === "number" ? req.points : -4;
        missed.push(req.message || "Required treatment not chosen: " + req.id + ".");
      }
    });
    txScore = clamp(txScore, (clamps.tx || [-30, 30])[0], (clamps.tx || [-30, 30])[1]);

    var questionScore = 0;
    QUESTIONS.forEach(function (q) {
      var chosen = state.questionAnswers[q.id];
      if (!chosen) { missed.push("Decision checkpoint unanswered: " + q.prompt + "."); return; }
      var points = typeof q.points === "number" ? q.points : 2;
      if (chosen === q.correct) { questionScore += points; good.push("Answered checkpoint correctly: " + q.prompt + "."); }
      else { questionScore -= points; wrong.push("Answered checkpoint incorrectly: " + q.prompt + " " + (q.explanation || "")); }
    });

    var raw = infoScore + invScore + ddScore + dxScore + txScore + questionScore;
    var normalization = SCORING.normalization || { offset: 75, divisor: 182 };
    var score = clamp(Math.round((raw + (normalization.offset || 0)) / (normalization.divisor || 100) * 100), 0, 100);
    var grade = score >= 85 ? "Excellent" : score >= 70 ? "Good" : score >= 50 ? "Needs refinement" : "High-risk gaps";
    var summary = isCorrect
      ? "You reached the right diagnosis. The details below show where your reasoning was efficient and where it could be safer."
      : "The provisional diagnosis was wrong. Review the diagnostic thread carefully before replaying the case.";

    return { score: score, grade: grade, summary: summary, good: good, wrong: wrong, missed: missed,
      infoScore: infoScore, invScore: invScore, ddScore: ddScore, dxScore: dxScore, txScore: txScore,
      questionScore: questionScore };
  }

  function verdictTag(value) {
    var cls = /Unsafe|Problematic|Unnecessary|Low yield/.test(value) ? "tag-bad" : /High value|Appropriate/.test(value) ? "tag-good" : "tag-warn";
    return '<span class="tag-pill ' + cls + '">' + esc(value) + "</span>";
  }

  function renderReview() {
    var r = computeReview();
    function list(items, empty) {
      return items.length ? "<ul>" + items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : '<p class="muted">' + empty + "</p>";
    }

    var infoRows = Object.keys(INFO).map(function (id) {
      var on = state.requestedInfo.indexOf(id) !== -1;
      return "<tr><td>" + esc(INFO[id].label) + "</td><td class=\"" + (on ? "ok" : "bad") + "\">" + (on ? "Requested ✓" : "Not requested ✗") + "</td></tr>";
    }).join("");

    var invRows = state.ordered.length ? state.ordered.map(function (id) {
      var t = invById[id];
      return "<tr><td>" + esc(t.name) + "</td><td>" + esc(t.cat) + "</td><td>" + verdictTag(t.value) + "</td><td>" + esc(t.teaching) + "</td></tr>";
    }).join("") : '<tr><td colspan="4" class="muted">No investigations were ordered.</td></tr>';

    var ddRows = state.ddSelected.length ? state.ddSelected.map(function (id) {
      var d = ddById[id];
      var ans = state.ddAnswers[id];
      var chosen = ans ? (d.options.filter(function (o) { return o.value === ans; })[0] || {}).label : "No reason given";
      var supported = ans === d.correct && d.requires.every(function (x) { return state.ordered.indexOf(x) !== -1; });
      return "<tr><td>" + esc(d.name) + "</td><td>" + esc(chosen) + "</td><td>" + (supported ? '<span class="ok">Supported ✓</span>' : '<span class="bad">Unsupported / weak ✗</span>') + "</td></tr>";
    }).join("") : '<tr><td colspan="3" class="muted">No differentials were selected.</td></tr>';

    var txRows = state.treatments.length ? state.treatments.map(function (id) {
      var t = txById[id];
      return "<tr><td>" + esc(t.name) + "</td><td>" + esc(t.cat) + "</td><td>" + verdictTag(t.value) + "</td><td>" + esc(t.teaching) + "</td></tr>";
    }).join("") : '<tr><td colspan="4" class="muted">No treatments were selected.</td></tr>';

    var custom = state.customActions.length ? "<ul>" + state.customActions.map(function (a) { return "<li>" + esc(a) + "</li>"; }).join("") + "</ul>" : '<p class="muted">None added.</p>';

    $("#review-content").innerHTML =
      '<div class="score-card"><div class="score-main"><div class="score-number"><strong>' + r.score + '</strong><span>/ 100</span></div><div><span class="score-grade">' + esc(r.grade) + '</span><p>' + esc(r.summary) + "</p></div></div>" +
      '<div class="score-bar"><div class="score-fill" style="width:' + r.score + '%"></div></div>' +
      '<div class="score-breakdown"><span>Info ' + r.infoScore + '</span><span>Tests ' + r.invScore + '</span><span>Differential ' + r.ddScore + '</span><span>Diagnosis ' + r.dxScore + '</span><span>Treatment ' + r.txScore + '</span>' +
      (QUESTIONS.length ? "<span>Checkpoints " + r.questionScore + "</span>" : "") + "</div></div>" +
      '<div class="review-trio"><article class="info-card review-good"><h3>What you did well</h3>' + list(r.good, "Nothing to highlight yet.") + "</article>" +
      '<article class="info-card review-bad"><h3>Where you went wrong</h3>' + list(r.wrong, "No active errors recorded.") + "</article>" +
      '<article class="info-card review-missed"><h3>What you missed</h3>' + list(r.missed, "Nothing essential was missed.") + "</article></div>" +
      '<div class="review-details">' +
      '<article class="info-card"><h3>1 · Information gathering</h3><table class="review-table"><tbody>' + infoRows + "</tbody></table></article>" +
      '<article class="info-card"><h3>2 · Investigations ordered</h3><table class="review-table"><thead><tr><th>Test</th><th>Category</th><th>Value</th><th>Why</th></tr></thead><tbody>' + invRows + "</tbody></table></article>" +
      '<article class="info-card"><h3>3 · Differential reasoning</h3><table class="review-table"><thead><tr><th>Considered</th><th>Your reason</th><th>Status</th></tr></thead><tbody>' + ddRows + "</tbody></table></article>" +
      '<article class="info-card"><h3>4 · Provisional diagnosis</h3><p><strong>' + esc(diagnosisName(state.finalDx)) + "</strong></p>" +
      (state.reasoning.trim() ? "<blockquote>" + esc(state.reasoning) + "</blockquote>" : '<p class="muted">No written reasoning supplied.</p>') + "</article>" +
      '<article class="info-card"><h3>5 · Treatment plan</h3><table class="review-table"><thead><tr><th>Intervention</th><th>Category</th><th>Value</th><th>Why</th></tr></thead><tbody>' + txRows + "</tbody></table>" +
      '<h4 class="subhead">Additional actions you added</h4>' + custom + "</article>" +
      "</div>" +
      '<div class="callout callout-info"><strong>Teaching note</strong><p>' +
      esc(activeCase.teachingNote || "Review the decision points above and replay the case to try a different route.") +
      "</p></div>";
  }

  /* ---------- Global actions ---------- */
  var presentBtn = $("#present-btn");
  function applyPresent() {
    document.body.classList.toggle("present-mode", state.present);
    presentBtn.textContent = state.present ? "Exit present mode" : "Present mode";
    presentBtn.setAttribute("aria-pressed", state.present ? "true" : "false");
  }
  presentBtn.addEventListener("click", function () { state.present = !state.present; applyPresent(); saveState(); });

  function resetCase(confirmFirst) {
    if (confirmFirst && !window.confirm("Clear all your answers and start the case over?")) return;
    state = defaultState();
    invFilter = "all"; txFilter = "all";
    $("#inv-search").value = ""; $("#tx-search").value = "";
    $$("#inv-filters .filter-chip").forEach(function (b) { b.classList.toggle("is-active", b.getAttribute("data-filter") === "all"); });
    $$("#tx-filters .filter-chip").forEach(function (b) { b.classList.toggle("is-active", b.getAttribute("data-filter") === "all"); });
    saveState();
    renderInfo(); renderInvestigations(); renderDD(); renderQuestions(); renderTreatments(); applyPresent();
    showStep(0);
    toast("Case reset.");
  }
  $("#reset-btn").addEventListener("click", function () { resetCase(true); });
  $("#replay-btn").addEventListener("click", function () { resetCase(false); });
  $("#print-btn").addEventListener("click", function () { window.print(); });

  /* ---------- Init ---------- */
  buildStepList();
  applyCaseMeta();
  buildRequestGrid();
  buildFilters("#inv-filters", INVESTIGATIONS);
  buildFilters("#tx-filters", TREATMENTS);
  renderInfo();
  renderInvestigations();
  renderAttachments();
  renderDD();
  renderQuestions();
  renderTreatments();
  applyPresent();
  showStep(state.step, false);
})();
