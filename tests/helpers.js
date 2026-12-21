/* Shared Node test helpers: load browser classic-script modules into a vm sandbox. */
"use strict";

var fs = require("node:fs");
var path = require("node:path");

var ROOT = path.resolve(__dirname, "..");

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadScript(filename, globals) {
  var source = fs.readFileSync(path.join(ROOT, filename), "utf8");
  var names = Object.keys(globals || {});
  var values = names.map(function (name) { return globals[name]; });
  Function.apply(null, names.concat([source])).apply(null, values);
}

function loadSchema() {
  var window = { location: { protocol: "file:" } };
  loadScript("case-schema.js", { window: window });
  return window.MedCaseSchema;
}

function loadScoring() {
  var window = {};
  loadScript("scoring.js", { window: window });
  return window.MedCaseScoring;
}

function createStorage(initial) {
  var data = {};
  Object.keys(initial || {}).forEach(function (key) { data[key] = String(initial[key]); });
  return {
    getItem: function (key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem: function (key, value) { data[key] = String(value); },
    removeItem: function (key) { delete data[key]; },
    clear: function () { data = {}; }
  };
}

function loadProgressStore(options) {
  options = options || {};
  var storage = options.storage || createStorage(options.initial);
  var defaultId = options.defaultId === undefined ? "pe-post-op-dyspnea" : options.defaultId;
  var window = {
    MedCaseStore: {
      getDefaultId: function () { return defaultId; }
    }
  };
  loadScript("progress-store.js", { window: window, localStorage: storage });
  return { progress: window.MedCaseProgress, storage: storage, window: window };
}

function readCase(id) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "cases", id + ".json"), "utf8"));
}

function readPublishedCase() {
  return readCase("pe-post-op-dyspnea");
}

function minimalValidCase() {
  return {
    schemaVersion: "1.0.0",
    id: "test-case",
    caseCode: "TEST 1",
    title: "Test case",
    specialty: "Test medicine",
    difficulty: "Foundation",
    estimatedMinutes: 10,
    description: "A minimal valid case used by the tests.",
    learningObjectives: ["Recognise the test case"],
    patientSnapshot: { ageSex: "40 · Female", setting: "Clinic", arrival: "Walk-in", triage: "Test" },
    chiefComplaint: { quote: "I feel unwell.", meta: ["40-year-old woman"] },
    disclaimer: "Fictional case. Educational use only.",
    teachingNote: "Review the decisions.",
    info: {
      hpi: { label: "History", hint: "Ask about the history", html: "<p>Several days of symptoms.</p>" }
    },
    investigations: [
      {
        id: "ctpa", name: "CT pulmonary angiography", cat: "Imaging", points: 10, value: "High value",
        result: "Filling defect.", interpretation: "Confirms PE.", teaching: "Definitive test."
      },
      {
        id: "cxr", name: "Chest X-ray", cat: "Imaging", points: 5, value: "High value",
        result: "Clear.", interpretation: "No consolidation.", teaching: "Excludes mimics."
      }
    ],
    dds: [
      {
        id: "pe", name: "Pulmonary embolism", prompt: "Which test confirms this?",
        options: [
          { value: "ctpa-positive", label: "CTPA shows a filling defect" },
          { value: "ddimer", label: "D-dimer is raised" }
        ],
        correct: "ctpa-positive", requires: ["ctpa"]
      },
      {
        id: "pneumonia", name: "Pneumonia",
        options: [
          { value: "no-consolidation", label: "No consolidation on CXR" },
          { value: "fever", label: "She is febrile" }
        ],
        correct: "no-consolidation", requires: ["cxr"]
      }
    ],
    provisionalOptions: [
      { id: "pe", name: "Pulmonary embolism" },
      { id: "pneumonia", name: "Pneumonia" },
      { id: "other", name: "Other / uncertain" }
    ],
    questions: [
      {
        id: "q1", prompt: "Which test confirms PE?",
        options: [{ value: "ctpa", label: "CTPA" }, { value: "cxr", label: "CXR" }],
        correct: "ctpa", explanation: "CTPA is definitive.", points: 2
      }
    ],
    treatments: [
      {
        id: "lmwh", name: "Therapeutic LMWH", cat: "Anticoagulation", points: 8,
        value: "Appropriate", teaching: "Anticoagulate confirmed PE."
      }
    ],
    scoring: {
      correctDiagnosis: "pe",
      requiredInfo: ["hpi"],
      keyDds: ["pe", "pneumonia"],
      minWorkedDd: 2,
      normalization: { offset: 75, divisor: 182 },
      clamps: { inv: [-20, 30], dd: [-10, 20], tx: [-30, 30] },
      infoPoints: { core: 3, pmh: 2, other: 1 },
      missedHighValuePenalty: { default: 4 },
      requiredTreatments: [{ id: "lmwh", points: -6, message: "Missing anticoagulation." }]
    },
    attachments: []
  };
}

function baseState(overrides) {
  var state = {
    step: 4,
    requestedInfo: [],
    ordered: [],
    ddSelected: [],
    ddAnswers: {},
    finalDx: null,
    walkIndex: 0,
    reasoning: "",
    treatments: [],
    customActions: [],
    questionAnswers: {},
    reviewSeen: true
  };
  Object.keys(overrides || {}).forEach(function (key) { state[key] = overrides[key]; });
  return state;
}

module.exports = {
  ROOT: ROOT,
  clone: clone,
  loadSchema: loadSchema,
  loadScoring: loadScoring,
  createStorage: createStorage,
  loadProgressStore: loadProgressStore,
  readCase: readCase,
  readPublishedCase: readPublishedCase,
  minimalValidCase: minimalValidCase,
  baseState: baseState
};
