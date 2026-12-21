"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var helpers = require("./helpers");

var schema = helpers.loadSchema();
var scoring = helpers.loadScoring();
var caseData = schema.normalize(helpers.readPublishedCase());

function ddById(id) {
  return caseData.dds.filter(function (d) { return d.id === id; })[0];
}

test("computeReview() gives an optimal run 100 and grade Excellent", function () {
  var highValueIds = caseData.investigations
    .filter(function (t) { return t.value === "High value"; })
    .map(function (t) { return t.id; });
  var allInfo = Object.keys(caseData.info);
  var ddSelected = caseData.scoring.keyDds.concat([caseData.scoring.correctDiagnosis]);
  var ddAnswers = {};
  ddSelected.forEach(function (id) {
    ddAnswers[id] = scoring.questionFor(ddById(id), id === caseData.scoring.correctDiagnosis).correct;
  });
  var appropriateTreatments = caseData.treatments
    .filter(function (t) { return t.points > 0; })
    .map(function (t) { return t.id; });

  var review = scoring.computeReview(caseData, helpers.baseState({
    requestedInfo: allInfo,
    ordered: highValueIds,
    ddSelected: ddSelected,
    ddAnswers: ddAnswers,
    finalDx: caseData.scoring.correctDiagnosis,
    treatments: appropriateTreatments
  }));

  assert.equal(review.score, 100);
  assert.equal(review.grade, "Excellent");
  assert.equal(review.infoScore, 12);
  assert.equal(review.invScore, 30);
  assert.equal(review.ddScore, 20);
  assert.equal(review.dxScore, 15);
  assert.equal(review.txScore, 30);
  assert.equal(review.questionScore, 0);
});

test("computeReview() gives a poor/unsafe run a low score and grade High-risk gaps", function () {
  var review = scoring.computeReview(caseData, helpers.baseState({
    requestedInfo: ["hpi", "vitals", "exam"],
    ordered: ["headct", "cultures", "lipase", "crp"],
    ddSelected: ["gerd", "migraine"],
    ddAnswers: { gerd: "pain", migraine: "tachy" },
    finalDx: "gerd",
    treatments: ["aspirin", "thrombolysis", "discharge"]
  }));

  assert.ok(review.score < 50, "Expected a low score, got " + review.score);
  assert.equal(review.score, 5);
  assert.equal(review.grade, "High-risk gaps");
  assert.equal(review.infoScore, 9);
  assert.equal(review.invScore, -20);
  assert.equal(review.ddScore, -10);
  assert.equal(review.dxScore, -15);
  assert.equal(review.txScore, -30);
});

test("computeReview() does not penalize correctDiagnosis in the DD bucket as low-yield", function () {
  var withoutCorrect = scoring.computeReview(caseData, helpers.baseState({
    ordered: ["ctpa"],
    ddSelected: ["gerd"],
    ddAnswers: { gerd: "pain" },
    finalDx: "pe"
  }));
  var withCorrect = scoring.computeReview(caseData, helpers.baseState({
    ordered: ["ctpa"],
    ddSelected: ["gerd", "pe"],
    ddAnswers: { gerd: "pain", pe: "ctpa-filling-defect" },
    finalDx: "pe"
  }));

  assert.equal(withCorrect.ddScore, withoutCorrect.ddScore + 5);
  assert.ok(withCorrect.good.indexOf("Considered the correct diagnosis in the differential: Acute pulmonary embolism.") !== -1);
  assert.ok(withCorrect.good.indexOf("Correctly confirmed Acute pulmonary embolism using a discriminating finding.") !== -1);
  assert.ok(!withCorrect.wrong.some(function (line) {
    return line.indexOf("Acute pulmonary embolism") !== -1 && line.indexOf("low-yield differential") !== -1;
  }));

  var peWithoutSupport = scoring.computeReview(caseData, helpers.baseState({
    ordered: [],
    ddSelected: ["pe"],
    ddAnswers: { pe: "ctpa-filling-defect" },
    finalDx: "pe"
  }));
  assert.equal(peWithoutSupport.ddScore, -3);
  assert.ok(peWithoutSupport.wrong.indexOf("You evaluated Acute pulmonary embolism without the supporting test: CT pulmonary angiography.") !== -1);
  assert.ok(!peWithoutSupport.wrong.some(function (line) {
    return line.indexOf("Acute pulmonary embolism") !== -1 && line.indexOf("low-yield differential") !== -1;
  }));
});

test("computeReview() applies missing requiredTreatment penalties and supports anyOf", function () {
  var missing = scoring.computeReview(caseData, helpers.baseState({
    treatments: ["ivaccess"]
  }));

  assert.equal(missing.txScore, -16);
  [
    "No therapeutic anticoagulation was chosen.",
    "Oxygen for hypoxemia was not chosen.",
    "No appropriate admission/disposition plan was chosen.",
    "No explicit monitoring plan was chosen."
  ].forEach(function (message) {
    assert.ok(missing.missed.indexOf(message) !== -1, "Expected missed message: " + message);
  });

  var metByAnyOf = scoring.computeReview(caseData, helpers.baseState({
    treatments: ["doac", "oxygen", "admit", "icu"]
  }));
  assert.equal(metByAnyOf.txScore, 16);
  assert.ok(!metByAnyOf.missed.some(function (message) {
    return /No therapeutic anticoagulation|Oxygen for hypoxemia|No appropriate admission|No explicit monitoring/.test(message);
  }));
});

test("DKA case gives an optimal run 100 and an unsafe run 0", function () {
  var dka = schema.normalize(helpers.readCase("dka-new-onset-diabetes"));
  function ddFor(id) {
    return dka.dds.filter(function (d) { return d.id === id; })[0];
  }
  var ddSelected = dka.scoring.keyDds.concat([dka.scoring.correctDiagnosis]);
  var ddAnswers = {};
  var supportingTests = {};
  ddSelected.forEach(function (id) {
    var dd = ddFor(id);
    var active = scoring.questionFor(dd, id === dka.scoring.correctDiagnosis);
    ddAnswers[id] = active.correct;
    active.requires.forEach(function (testId) { supportingTests[testId] = true; });
  });
  var orderedIds = dka.investigations
    .filter(function (t) { return t.value === "High value" || supportingTests[t.id]; })
    .map(function (t) { return t.id; });
  var questionAnswers = {};
  dka.questions.forEach(function (q) { questionAnswers[q.id] = q.correct; });
  var appropriateTreatments = dka.treatments
    .filter(function (t) { return t.points > 0; })
    .map(function (t) { return t.id; });

  var optimal = scoring.computeReview(dka, helpers.baseState({
    requestedInfo: Object.keys(dka.info),
    ordered: orderedIds,
    ddSelected: ddSelected,
    ddAnswers: ddAnswers,
    finalDx: dka.scoring.correctDiagnosis,
    treatments: appropriateTreatments,
    questionAnswers: questionAnswers
  }));
  assert.equal(optimal.score, 100);
  assert.equal(optimal.grade, "Excellent");
  assert.equal(optimal.infoScore, 12);
  assert.equal(optimal.invScore, 30);
  assert.equal(optimal.ddScore, 20);
  assert.equal(optimal.dxScore, 15);
  assert.equal(optimal.txScore, 30);
  assert.equal(optimal.questionScore, 4);
  assert.deepEqual(optimal.wrong, []);
  assert.deepEqual(optimal.missed, []);

  var unsafe = scoring.computeReview(dka, helpers.baseState({
    requestedInfo: ["hpi"],
    ordered: ["ctabdomen", "cthead", "bloodcultures", "preg"],
    ddSelected: ["anxiety", "toxic"],
    ddAnswers: { anxiety: "anxious", toxic: "acidosis" },
    finalDx: "anxiety",
    treatments: ["bicarb", "subq", "discharge", "stopinsulin"],
    questionAnswers: { "fluid-choice": "dextrose", "potassium-choice": "start" }
  }));
  assert.equal(unsafe.score, 0);
  assert.equal(unsafe.grade, "High-risk gaps");
});

test("questionFor() asks what argues against a DD, and what argues for it only when provisional", function () {
  var dka = schema.normalize(helpers.readCase("dka-new-onset-diabetes"));
  var dkaDd = dka.dds.filter(function (d) { return d.id === "dka"; })[0];

  var against = scoring.questionFor(dkaDd, false);
  var support = scoring.questionFor(dkaDd, true);
  assert.equal(against.prompt, "What argues against diabetic ketoacidosis?");
  assert.equal(against.correct, "no-against");
  assert.equal(support.prompt, "What argues for diabetic ketoacidosis?");
  assert.equal(support.correct, "triad");
  assert.notDeepEqual(against.options, support.options);
});

test("computeReview() scores the active provisional or non-provisional DD question", function () {
  var dka = schema.normalize(helpers.readCase("dka-new-onset-diabetes"));
  var against = scoring.computeReview(dka, helpers.baseState({
    ordered: ["bmp", "vbg", "bhb"],
    ddSelected: ["dka"],
    ddAnswers: { dka: "no-against" },
    finalDx: "gastro"
  }));
  var wrongMode = scoring.computeReview(dka, helpers.baseState({
    ordered: ["bmp", "vbg", "bhb"],
    ddSelected: ["dka"],
    ddAnswers: { dka: "triad" },
    finalDx: "gastro"
  }));
  assert.equal(against.ddScore, wrongMode.ddScore + 4);
  assert.ok(against.good.indexOf("Correctly reasoned about Diabetic ketoacidosis using a discriminating finding.") !== -1);
});
