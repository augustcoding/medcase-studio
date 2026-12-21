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
