"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var helpers = require("./helpers");

var PROGRESS_KEY = "medcase-progress-v1";
var LEGACY_KEY = "medcase-simulation-v2";

test("save() writes progress under the case id and load() reads it back", function () {
  var store = helpers.loadProgressStore();
  var saved = { step: 2, ddSelected: ["pe"], finalDx: "pe" };

  assert.equal(store.progress.KEY, PROGRESS_KEY);
  assert.equal(store.progress.save("case-a", saved), true);

  var raw = JSON.parse(store.storage.getItem(PROGRESS_KEY));
  assert.deepEqual(raw, { "case-a": saved });
  assert.deepEqual(store.progress.load("case-a", { step: 0 }), saved);
});

test("load() returns the fallback for unknown or missing case ids", function () {
  var store = helpers.loadProgressStore();
  var fallback = { step: 0 };

  assert.equal(store.progress.load("missing", fallback), fallback);
  assert.equal(store.progress.load("", fallback), fallback);
  assert.equal(store.progress.load(null, fallback), fallback);
});

test("save() and clear() reject missing case ids", function () {
  var store = helpers.loadProgressStore();

  assert.equal(store.progress.save("", { step: 1 }), false);
  assert.equal(store.progress.save(null, { step: 1 }), false);
  assert.equal(store.progress.clear(""), false);
  assert.equal(store.storage.getItem(PROGRESS_KEY), null);
});

test("clear() removes only the requested case", function () {
  var store = helpers.loadProgressStore();
  store.progress.save("case-a", { step: 1 });
  store.progress.save("case-b", { step: 2 });

  assert.equal(store.progress.clear("case-a"), true);

  var fallback = { step: 0 };
  assert.equal(store.progress.load("case-a", fallback), fallback);
  assert.deepEqual(store.progress.load("case-b", fallback), { step: 2 });
  assert.deepEqual(store.progress.all(), { "case-b": { step: 2 } });
});

test("corrupted or non-object progress data is ignored", function () {
  var store = helpers.loadProgressStore();
  var fallback = { step: 0 };

  store.storage.setItem(PROGRESS_KEY, "{not valid json");
  assert.deepEqual(store.progress.all(), {});
  assert.equal(store.progress.load("case-a", fallback), fallback);

  store.storage.setItem(PROGRESS_KEY, JSON.stringify(["not", "an", "object"]));
  assert.deepEqual(store.progress.all(), {});
  assert.equal(store.progress.load("case-a", fallback), fallback);
});

test("load() migrates legacy progress for the default case", function () {
  var legacyState = { step: 3, finalDx: "pe" };
  var store = helpers.loadProgressStore({
    defaultId: "pe-post-op-dyspnea",
    initial: { "medcase-simulation-v2": JSON.stringify(legacyState) }
  });

  assert.deepEqual(store.progress.load("pe-post-op-dyspnea", { step: 0 }), legacyState);

  var migrated = JSON.parse(store.storage.getItem(PROGRESS_KEY));
  assert.deepEqual(migrated["pe-post-op-dyspnea"], legacyState);

  // Existing progress must win over legacy progress.
  store.progress.save("pe-post-op-dyspnea", { step: 4 });
  assert.deepEqual(store.progress.load("pe-post-op-dyspnea", { step: 0 }), { step: 4 });
});

test("load() ignores malformed legacy progress", function () {
  var store = helpers.loadProgressStore({
    defaultId: "pe-post-op-dyspnea",
    initial: { "medcase-simulation-v2": "{not valid json" }
  });
  var fallback = { step: 0 };

  assert.equal(store.progress.load("pe-post-op-dyspnea", fallback), fallback);
  assert.equal(store.storage.getItem(PROGRESS_KEY), null);
});

test("storage write failures are reported as false", function () {
  var store = helpers.loadProgressStore();
  store.storage.setItem = function () { throw new Error("QuotaExceeded"); };

  assert.equal(store.progress.save("case-a", { step: 1 }), false);
  assert.equal(store.progress.clear("case-a"), false);
});
