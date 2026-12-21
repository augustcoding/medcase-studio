"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var helpers = require("./helpers");

var schema = helpers.loadSchema();

function hasError(errors, fragment) {
  assert.ok(
    errors.some(function (message) { return message.indexOf(fragment) !== -1; }),
    "Expected an error containing " + JSON.stringify(fragment) + "\nActual errors:\n" + errors.join("\n")
  );
}

function hasWarning(warnings, fragment) {
  assert.ok(
    warnings.some(function (message) { return message.indexOf(fragment) !== -1; }),
    "Expected a warning containing " + JSON.stringify(fragment) + "\nActual warnings:\n" + warnings.join("\n")
  );
}

test("validate() accepts the minimal valid fixture", function () {
  var result = schema.validate(helpers.minimalValidCase());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("validate() catches missing required fields", function () {
  var nonObject = schema.validate(null);
  assert.equal(nonObject.valid, false);
  assert.deepEqual(nonObject.errors, ["Case must be a JSON object."]);

  var requiredTopLevel = [
    "schemaVersion", "id", "title", "specialty", "difficulty", "description",
    "chiefComplaint", "info", "investigations", "dds", "treatments",
    "provisionalOptions", "scoring"
  ];
  requiredTopLevel.forEach(function (field) {
    var caseData = helpers.minimalValidCase();
    delete caseData[field];
    var result = schema.validate(caseData);
    assert.equal(result.valid, false, "Removing " + field + " should make the case invalid.");
    assert.ok(result.errors.length > 0, "Removing " + field + " should produce an error.");
  });

  var missingTopLevel = helpers.minimalValidCase();
  delete missingTopLevel.title;
  delete missingTopLevel.chiefComplaint;
  delete missingTopLevel.scoring;
  var topLevelResult = schema.validate(missingTopLevel);
  hasError(topLevelResult.errors, "title is required.");
  hasError(topLevelResult.errors, "chiefComplaint is required.");
  hasError(topLevelResult.errors, "scoring is required.");

  var missingVersionAndId = helpers.minimalValidCase();
  delete missingVersionAndId.schemaVersion;
  delete missingVersionAndId.id;
  var versionResult = schema.validate(missingVersionAndId);
  hasError(versionResult.errors, 'schemaVersion must be "1.0.0"');
  hasError(versionResult.errors, "Case id is required.");

  var missingNested = helpers.minimalValidCase();
  delete missingNested.investigations[0].name;
  delete missingNested.dds[0].correct;
  delete missingNested.scoring.correctDiagnosis;
  delete missingNested.scoring.requiredInfo;
  var nestedResult = schema.validate(missingNested);
  hasError(nestedResult.errors, "investigations #1 needs a name.");
  hasError(nestedResult.errors, "dds #1.correct must match one of its option values.");
  hasError(nestedResult.errors, "scoring.correctDiagnosis is required.");
  hasError(nestedResult.errors, "scoring.requiredInfo must be an array.");
});

test("validate() catches duplicate ids", function () {
  var duplicateInvestigation = helpers.minimalValidCase();
  duplicateInvestigation.investigations.push(helpers.clone(duplicateInvestigation.investigations[0]));
  hasError(schema.validate(duplicateInvestigation).errors, "Duplicate investigation id: ctpa.");

  var duplicateDd = helpers.minimalValidCase();
  duplicateDd.dds.push(helpers.clone(duplicateDd.dds[1]));
  hasError(schema.validate(duplicateDd).errors, "Duplicate differential id: pneumonia.");

  var duplicateTreatment = helpers.minimalValidCase();
  duplicateTreatment.treatments.push(helpers.clone(duplicateTreatment.treatments[0]));
  hasError(schema.validate(duplicateTreatment).errors, "Duplicate treatment id: lmwh.");

  var duplicateProvisional = helpers.minimalValidCase();
  duplicateProvisional.provisionalOptions.push({ id: "pe", name: "Duplicate PE" });
  hasError(schema.validate(duplicateProvisional).errors, "Duplicate provisional option id: pe.");

  var duplicateQuestion = helpers.minimalValidCase();
  duplicateQuestion.questions.push(helpers.clone(duplicateQuestion.questions[0]));
  hasError(schema.validate(duplicateQuestion).errors, "Duplicate question id: q1.");

  var duplicateDdOption = helpers.minimalValidCase();
  duplicateDdOption.dds[0].options[1].value = "ctpa-positive";
  hasError(schema.validate(duplicateDdOption).errors, "dds #1 has duplicate option value: ctpa-positive.");
});

test("validate() catches broken references", function () {
  var badRequires = helpers.minimalValidCase();
  badRequires.dds[0].requires.push("unknown-test");
  hasError(schema.validate(badRequires).errors, "dds #1.requires references unknown investigation: unknown-test.");

  var badKeyDd = helpers.minimalValidCase();
  badKeyDd.scoring.keyDds.push("ghost");
  hasError(schema.validate(badKeyDd).errors, "scoring.keyDds references unknown differential: ghost.");

  var badRequiredInfo = helpers.minimalValidCase();
  badRequiredInfo.scoring.requiredInfo.push("ghost-info");
  hasError(schema.validate(badRequiredInfo).errors, "scoring.requiredInfo references unknown info section: ghost-info.");

  var badCorrectDiagnosis = helpers.minimalValidCase();
  badCorrectDiagnosis.scoring.correctDiagnosis = "ghost-dx";
  var correctResult = schema.validate(badCorrectDiagnosis);
  assert.equal(correctResult.valid, false);
  hasError(correctResult.errors, "scoring.correctDiagnosis must appear in provisionalOptions or dds.");

  var badRequiredTreatment = helpers.minimalValidCase();
  badRequiredTreatment.scoring.requiredTreatments.push({ id: "ghost-tx", points: -2 });
  hasError(schema.validate(badRequiredTreatment).errors, "scoring.requiredTreatments #2 references unknown treatment: ghost-tx.");

  var badAnyOf = helpers.minimalValidCase();
  badAnyOf.scoring.requiredTreatments.push({ id: "lmwh", anyOf: ["lmwh", "ghost-any"], points: -2 });
  hasError(schema.validate(badAnyOf).errors, "scoring.requiredTreatments #2.anyOf references unknown treatment: ghost-any.");

  var badSupportRequires = helpers.minimalValidCase();
  badSupportRequires.dds[0].support = {
    options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
    correct: "yes",
    requires: ["ghost-test"]
  };
  hasError(schema.validate(badSupportRequires).errors, "dds #1.support.requires references unknown investigation: ghost-test.");
});

test("validate() accepts and checks provisional support questions", function () {
  var valid = helpers.minimalValidCase();
  valid.dds[0].support = {
    prompt: "What argues for pulmonary embolism?",
    options: [{ value: "ctpa", label: "CTPA filling defect" }, { value: "ddimer", label: "D-dimer" }],
    correct: "ctpa",
    requires: ["ctpa"]
  };
  var accepted = schema.validate(valid);
  assert.equal(accepted.valid, true);
  assert.deepEqual(accepted.errors, []);

  var badCorrect = helpers.clone(valid);
  badCorrect.dds[0].support.correct = "missing";
  hasError(schema.validate(badCorrect).errors, "dds #1.support.correct must match one of its option values.");

  var duplicate = helpers.clone(valid);
  duplicate.dds[0].support.options[1].value = "ctpa";
  hasError(schema.validate(duplicate).errors, "dds #1.support has duplicate option value: ctpa.");
});

test("validate() warns when correctDiagnosis is missing from dds", function () {
  var caseData = helpers.minimalValidCase();
  caseData.dds = [caseData.dds[1]];
  var extraDd = helpers.clone(caseData.dds[0]);
  extraDd.id = "acs";
  extraDd.name = "Acute coronary syndrome";
  extraDd.requires = ["cxr"];
  caseData.dds.push(extraDd);
  caseData.scoring.keyDds = ["pneumonia", "acs"];
  caseData.scoring.correctDiagnosis = "pe";

  var result = schema.validate(caseData);
  assert.deepEqual(result.errors, []);
  assert.equal(result.valid, true);
  hasWarning(result.warnings, 'scoring.correctDiagnosis "pe" is not listed in dds');
});

test("normalize() fills defaults for missing sections", function () {
  var input = {
    title: "Draft case",
    info: { hpi: { label: "History", html: "<p>Hello</p>" } },
    dds: [
      { id: "pe", name: "Pulmonary embolism" },
      { id: "pneumonia", name: "Pneumonia" }
    ]
  };
  var normalized = schema.normalize(input);

  assert.equal(normalized.schemaVersion, schema.CURRENT_VERSION);
  assert.equal(input.schemaVersion, undefined, "normalize() must not mutate its input.");
  assert.deepEqual(normalized.investigations, []);
  assert.deepEqual(normalized.treatments, []);
  assert.deepEqual(normalized.questions, []);
  assert.deepEqual(normalized.attachments, []);
  assert.deepEqual(normalized.learningObjectives, []);
  assert.deepEqual(normalized.chiefComplaint, { quote: "", meta: [] });
  assert.deepEqual(normalized.patientSnapshot, {});
  assert.match(normalized.disclaimer, /Fictional case\. Educational use only/);
  assert.match(normalized.teachingNote, /Review the decision points/);
  assert.equal(normalized.info.hpi.hint, "");
  assert.equal(normalized.info.hpi.html, "<p>Hello</p>");

  assert.equal(normalized.scoring.correctDiagnosis, "pe");
  assert.deepEqual(normalized.scoring.requiredInfo, ["hpi"]);
  assert.deepEqual(normalized.scoring.keyDds, ["pe", "pneumonia"]);
  assert.equal(normalized.scoring.minWorkedDd, 2);
  assert.deepEqual(normalized.scoring.normalization, { offset: 75, divisor: 182 });
  assert.deepEqual(normalized.scoring.clamps, { inv: [-20, 30], dd: [-10, 20], tx: [-30, 30] });
  assert.deepEqual(normalized.scoring.infoPoints, { core: 3, pmh: 2, other: 1 });
  assert.deepEqual(normalized.scoring.missedHighValuePenalty, { default: 4 });
  assert.deepEqual(normalized.scoring.requiredTreatments, []);

  assert.ok(normalized.provisionalOptions.some(function (o) { return o.id === "pe"; }));
  assert.ok(normalized.provisionalOptions.some(function (o) { return o.id === "pneumonia"; }));
  assert.ok(normalized.provisionalOptions.some(function (o) { return o.id === "other" && o.name === "Other / uncertain"; }));
});

test("normalize() strips script tags and on* handlers via sanitizeHtml()", function () {
  var dirty = '<p onclick="steal()">Hello</p><script>alert(1)</script>' +
    '<img src="x.png" onerror=alert(2)><a href="javascript:alert(3)">link</a>' +
    '<style>body{}</style><iframe src="x"></iframe>';

  var normalized = schema.normalize({ info: { hpi: { label: "History", html: dirty } } });
  var clean = normalized.info.hpi.html;

  assert.doesNotMatch(clean, /<script/i);
  assert.doesNotMatch(clean, /<style/i);
  assert.doesNotMatch(clean, /<iframe/i);
  assert.doesNotMatch(clean, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(clean, /javascript:/i);
  assert.match(clean, /<p>Hello<\/p>/);
  assert.match(clean, /<img src="x\.png">/);

  assert.equal(schema.sanitizeHtml("<div>safe</div>"), "<div>safe</div>");
  assert.equal(schema.sanitizeHtml('<object data="x"></object><embed src="y">'), "");
});
