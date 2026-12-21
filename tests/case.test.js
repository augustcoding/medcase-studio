"use strict";

var test = require("node:test");
var assert = require("node:assert/strict");
var helpers = require("./helpers");

var schema = helpers.loadSchema();

test("cases/pe-post-op-dyspnea.json passes validation with zero errors and zero warnings", function () {
  var result = schema.validate(helpers.readPublishedCase());
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("cases/dka-new-onset-diabetes.json passes validation with zero errors and zero warnings", function () {
  var result = schema.validate(helpers.readCase("dka-new-onset-diabetes"));
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("published cases provide a separate provisional support question for every differential", function () {
  ["pe-post-op-dyspnea", "dka-new-onset-diabetes"].forEach(function (id) {
    var caseData = helpers.readCase(id);
    caseData.dds.forEach(function (dd) {
      assert.ok(dd.prompt, id + " " + dd.id + " has a non-provisional prompt");
      assert.ok(/argues against/i.test(dd.prompt), id + " " + dd.id + " non-provisional prompt asks what argues against");
      assert.ok(dd.support && dd.support.prompt, id + " " + dd.id + " has a provisional support prompt");
      assert.ok(/argues for/i.test(dd.support.prompt), id + " " + dd.id + " provisional prompt asks what argues for");
      assert.ok(dd.support.options.length >= 2, id + " " + dd.id + " has provisional options");
    });
  });
});
