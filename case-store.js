/* MedCase Studio — case data access layer. Static bundle today, swappable backend later. */
(function () {
  "use strict";

  var DRAFTS_KEY = "medcase-drafts-v1";
  var bundle = window.MEDCASE_CASE_BUNDLE || { schemaVersion: null, manifest: { cases: [] }, cases: [] };

  function safeParse(raw, fallback) {
    try { return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }

  function readDrafts() {
    try {
      var value = safeParse(localStorage.getItem(DRAFTS_KEY), []);
      return Array.isArray(value) ? value : [];
    } catch (e) { return []; }
  }

  function writeDrafts(drafts) {
    try {
      localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: "Browser storage is unavailable or full. Export the case as JSON instead." };
    }
  }

  function publishedCases() {
    return (bundle.cases || []).map(function (c) { return window.MedCaseSchema.normalize(c); });
  }

  function draftCases() {
    return readDrafts().map(function (c) { return window.MedCaseSchema.normalize(c); });
  }

  function decorate(caseData, source, updatedAt) {
    var copy = window.MedCaseSchema.normalize(caseData);
    copy._source = source;
    if (updatedAt) copy._updatedAt = updatedAt;
    return copy;
  }

  function listAll() {
    var published = publishedCases().map(function (c) { return decorate(c, "published"); });
    var drafts = readDrafts().map(function (entry) { return decorate(entry.case || entry, "draft", entry.updatedAt); });
    return published.concat(drafts);
  }

  function getCase(id) {
    if (!id) return null;
    var found = null;
    publishedCases().some(function (c) { if (c.id === id) { found = decorate(c, "published"); return true; } return false; });
    if (found) return found;
    readDrafts().some(function (entry) {
      var c = entry.case || entry;
      if (c.id === id) { found = decorate(c, "draft", entry.updatedAt); return true; }
      return false;
    });
    return found;
  }

  function getDefaultId() {
    return ((bundle.manifest || {}).cases || [])[0] ? bundle.manifest.cases[0].id : null;
  }

  function hasId(id, ignoreId) {
    return listAll().some(function (c) { return c.id === id && c.id !== ignoreId; });
  }

  function isPublishedId(id) {
    return publishedCases().some(function (c) { return c.id === id; });
  }

  function saveDraft(caseData) {
    var drafts = readDrafts();
    var id = caseData && caseData.id;
    if (!id) return { ok: false, error: "A case id is required before saving." };
    if (isPublishedId(id)) return { ok: false, error: "That id belongs to a published case. Choose a different case id for your draft." };
    var payload = window.MedCaseSchema.deepCopy(caseData);
    delete payload._source;
    delete payload._updatedAt;
    var record = { case: payload, updatedAt: new Date().toISOString() };
    var index = -1;
    drafts.forEach(function (entry, i) { if ((entry.case || entry).id === id) index = i; });
    if (index === -1) drafts.push(record); else drafts[index] = record;
    var result = writeDrafts(drafts);
    if (!result.ok) return result;
    return { ok: true, case: decorate(payload, "draft", record.updatedAt) };
  }

  function deleteDraft(id) {
    var drafts = readDrafts().filter(function (entry) { return (entry.case || entry).id !== id; });
    return writeDrafts(drafts);
  }

  function getDraft(id) {
    var found = null;
    readDrafts().some(function (entry) {
      var c = entry.case || entry;
      if (c.id === id) { found = entry; return true; }
      return false;
    });
    return found;
  }

  function importCase(jsonText, options) {
    options = options || {};
    var parsed;
    try { parsed = JSON.parse(jsonText); }
    catch (e) { return { ok: false, errors: ["Invalid JSON: " + e.message] }; }
    var result = window.MedCaseSchema.validate(parsed);
    if (!result.valid) return { ok: false, errors: result.errors, warnings: result.warnings };
    if (hasId(parsed.id, options.ignoreId)) {
      return { ok: false, errors: ["A case with id \"" + parsed.id + "\" already exists. Change the id or edit the existing case."] };
    }
    return { ok: true, case: window.MedCaseSchema.normalize(parsed), warnings: result.warnings };
  }

  function exportCase(caseData) {
    var copy = window.MedCaseSchema.deepCopy(caseData);
    Object.keys(copy).forEach(function (key) { if (key.charAt(0) === "_") delete copy[key]; });
    copy.schemaVersion = window.MedCaseSchema.CURRENT_VERSION;
    return JSON.stringify(copy, null, 2) + "\n";
  }

  function manifest() {
    return bundle.manifest || { schemaVersion: window.MedCaseSchema.CURRENT_VERSION, cases: [] };
  }

  /* Public adapter — a future backend can replace these implementations. */
  window.MedCaseStore = {
    CURRENT_VERSION: window.MedCaseSchema.CURRENT_VERSION,
    manifest: manifest,
    listAll: listAll,
    listPublished: function () { return publishedCases().map(function (c) { return decorate(c, "published"); }); },
    listDrafts: function () { return readDrafts().map(function (e) { return decorate(e.case || e, "draft", e.updatedAt); }); },
    getCase: getCase,
    getDraft: getDraft,
    getDefaultId: getDefaultId,
    hasId: hasId,
    isPublishedId: isPublishedId,
    saveDraft: saveDraft,
    deleteDraft: deleteDraft,
    importCase: importCase,
    exportCase: exportCase,
    validate: function (c) { return window.MedCaseSchema.validate(c); }
  };
})();
