/* MedCase Studio — learner progress storage, separate from case content. */
(function () {
  "use strict";

  var KEY = "medcase-progress-v1";
  var LEGACY_KEY = "medcase-simulation-v2";

  function readAll() {
    try {
      var value = JSON.parse(localStorage.getItem(KEY) || "{}");
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch (e) { return {}; }
  }

  function writeAll(all) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); return true; }
    catch (e) { return false; }
  }

  function load(caseId, fallback) {
    if (!caseId) return fallback;
    var all = readAll();
    if (!all[caseId] && caseId === window.MedCaseStore.getDefaultId()) {
      // One-time migration of the original single-case progress key.
      try {
        var legacy = localStorage.getItem(LEGACY_KEY);
        if (legacy) {
          all[caseId] = JSON.parse(legacy);
          writeAll(all);
        }
      } catch (e) { /* ignore malformed legacy progress */ }
    }
    return all[caseId] || fallback;
  }

  function save(caseId, state) {
    if (!caseId) return false;
    var all = readAll();
    all[caseId] = state;
    return writeAll(all);
  }

  function clear(caseId) {
    if (!caseId) return false;
    var all = readAll();
    delete all[caseId];
    return writeAll(all);
  }

  function all() { return readAll(); }

  window.MedCaseProgress = { KEY: KEY, load: load, save: save, clear: clear, all: all };
})();
