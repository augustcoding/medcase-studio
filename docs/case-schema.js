/* MedCase Studio — versioned case schema and validator. Plain JS, no dependencies. */
(function () {
  "use strict";

  var CURRENT_VERSION = "1.0.0";
  var ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

  function deepCopy(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function isString(value) {
    return typeof value === "string" && !!value.trim();
  }

  function isNumber(value) {
    return typeof value === "number" && isFinite(value);
  }

  function requireField(errors, condition, message) {
    if (!condition) errors.push(message);
  }

  function checkUnique(errors, items, label) {
    var seen = {};
    (items || []).forEach(function (item, i) {
      var id = item && item.id;
      if (!isString(id)) { errors.push(label + " #" + (i + 1) + " is missing an id."); return; }
      if (seen[id]) errors.push("Duplicate " + label.toLowerCase() + " id: " + id + ".");
      seen[id] = true;
    });
  }

  /* A small, dependency-free scrubber for authored HTML. It is not a full
     sanitizer, but it removes script/style/frame content and event handlers. */
  function sanitizeHtml(html) {
    var text = String(html == null ? "" : html);
    text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
    text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
    text = text.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "");
    text = text.replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, "");
    text = text.replace(/<embed\b[^>]*>/gi, "");
    text = text.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    text = text.replace(/\s(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "");
    return text;
  }

  function validate(caseData) {
    var errors = [];
    var warnings = [];
    if (!isObject(caseData)) return { valid: false, errors: ["Case must be a JSON object."], warnings: warnings };

    requireField(errors, caseData.schemaVersion === CURRENT_VERSION,
      "schemaVersion must be \"" + CURRENT_VERSION + "\" (found: " + String(caseData.schemaVersion || "missing") + ").");
    requireField(errors, isString(caseData.id), "Case id is required.");
    if (isString(caseData.id)) {
      requireField(errors, ID_PATTERN.test(caseData.id),
        "Case id may only contain letters, numbers, hyphens and underscores, and must not start with a punctuation character.");
    }
    ["title", "specialty", "difficulty", "description"].forEach(function (field) {
      requireField(errors, isString(caseData[field]), field + " is required.");
    });
    if (caseData.estimatedMinutes !== undefined) {
      requireField(errors, isNumber(caseData.estimatedMinutes) && caseData.estimatedMinutes > 0,
        "estimatedMinutes must be a positive number.");
    }
    if (caseData.learningObjectives !== undefined) {
      requireField(errors, Array.isArray(caseData.learningObjectives), "learningObjectives must be an array.");
      (caseData.learningObjectives || []).forEach(function (o, i) {
        requireField(errors, isString(o), "learning objective #" + (i + 1) + " must be a non-empty string.");
      });
      if (!(caseData.learningObjectives || []).length) warnings.push("No learning objectives were authored.");
    }
    if (caseData.chiefComplaint !== undefined) {
      requireField(errors, isObject(caseData.chiefComplaint), "chiefComplaint must be an object.");
      if (isObject(caseData.chiefComplaint)) {
        requireField(errors, isString(caseData.chiefComplaint.quote), "chiefComplaint.quote is required.");
        if (caseData.chiefComplaint.meta !== undefined) {
          requireField(errors, Array.isArray(caseData.chiefComplaint.meta), "chiefComplaint.meta must be an array.");
          (caseData.chiefComplaint.meta || []).forEach(function (m, i) {
            requireField(errors, isString(m), "chiefComplaint.meta #" + (i + 1) + " must be a non-empty string.");
          });
        }
      }
    } else {
      errors.push("chiefComplaint is required.");
    }

    var info = caseData.info;
    requireField(errors, isObject(info) && Object.keys(info).length > 0, "At least one information section is required.");
    if (isObject(info)) {
      Object.keys(info).forEach(function (key) {
        requireField(errors, ID_PATTERN.test(key), "info key \"" + key + "\" may only contain letters, numbers, hyphens and underscores.");
        requireField(errors, isString((info[key] || {}).label), "info." + key + " needs a label.");
        requireField(errors, typeof (info[key] || {}).html === "string", "info." + key + " needs html content.");
      });
    }

    var investigationIds = {};
    var investigations = caseData.investigations;
    requireField(errors, Array.isArray(investigations) && investigations.length > 0, "At least one investigation is required.");
    if (Array.isArray(investigations)) {
      checkUnique(errors, investigations, "Investigation");
      investigations.forEach(function (item, i) {
        var where = "investigations #" + (i + 1);
        if (isString(item.id)) investigationIds[item.id] = true;
        requireField(errors, isString(item.id), where + " needs an id.");
        requireField(errors, isString(item.name), where + " needs a name.");
        requireField(errors, isString(item.cat), where + " needs a category.");
        requireField(errors, isNumber(item.points), where + " needs numeric points.");
        requireField(errors, isString(item.value), where + " needs a value verdict.");
        ["result", "interpretation", "teaching"].forEach(function (field) {
          requireField(errors, typeof item[field] === "string", where + " needs a " + field + " string.");
        });
      });
    }

    var ddIds = {};
    var dds = caseData.dds;
    requireField(errors, Array.isArray(dds) && dds.length >= 2, "At least 2 differentials are required (the simulation gate needs 2).");
    if (Array.isArray(dds)) {
      checkUnique(errors, dds, "Differential");
      dds.forEach(function (d, i) {
        ddIds[d.id] = true;
        var where = "dds #" + (i + 1);
        requireField(errors, isString(d.id), where + " needs an id.");
        requireField(errors, isString(d.name), where + " needs a name.");
        requireField(errors, d.prompt === undefined || isString(d.prompt), where + ".prompt must be a non-empty string when provided.");
        requireField(errors, Array.isArray(d.options) && d.options.length >= 2, where + " needs at least 2 exclusion options.");
        var values = {};
        (d.options || []).forEach(function (o, j) {
          requireField(errors, isString(o.value), where + " option #" + (j + 1) + " needs a value.");
          requireField(errors, isString(o.label), where + " option #" + (j + 1) + " needs a label.");
          if (isString(o.value)) {
            if (values[o.value]) errors.push(where + " has duplicate option value: " + o.value + ".");
            values[o.value] = true;
          }
        });
        requireField(errors, isString(d.correct) && !!values[d.correct], where + ".correct must match one of its option values.");
        requireField(errors, Array.isArray(d.requires), where + ".requires must be an array of investigation ids.");
        (d.requires || []).forEach(function (r) {
          requireField(errors, !!investigationIds[r], where + ".requires references unknown investigation: " + r + ".");
        });
        if (d.support !== undefined) {
          var supportWhere = where + ".support";
          requireField(errors, isObject(d.support), supportWhere + " must be an object.");
          if (isObject(d.support)) {
            requireField(errors, d.support.prompt === undefined || isString(d.support.prompt), supportWhere + ".prompt must be a non-empty string when provided.");
            requireField(errors, Array.isArray(d.support.options) && d.support.options.length >= 2, supportWhere + " needs at least 2 options.");
            var supportValues = {};
            (d.support.options || []).forEach(function (o, j) {
              requireField(errors, isString(o.value), supportWhere + " option #" + (j + 1) + " needs a value.");
              requireField(errors, isString(o.label), supportWhere + " option #" + (j + 1) + " needs a label.");
              if (isString(o.value)) {
                if (supportValues[o.value]) errors.push(supportWhere + " has duplicate option value: " + o.value + ".");
                supportValues[o.value] = true;
              }
            });
            requireField(errors, isString(d.support.correct) && !!supportValues[d.support.correct], supportWhere + ".correct must match one of its option values.");
            requireField(errors, Array.isArray(d.support.requires), supportWhere + ".requires must be an array of investigation ids.");
            (d.support.requires || []).forEach(function (r) {
              requireField(errors, !!investigationIds[r], supportWhere + ".requires references unknown investigation: " + r + ".");
            });
          }
        }
      });
    }

    var treatmentIds = {};
    var treatments = caseData.treatments;
    requireField(errors, Array.isArray(treatments) && treatments.length > 0, "At least one treatment is required.");
    if (Array.isArray(treatments)) {
      checkUnique(errors, treatments, "Treatment");
      treatments.forEach(function (t, i) {
        var where = "treatments #" + (i + 1);
        if (isString(t.id)) treatmentIds[t.id] = true;
        requireField(errors, isString(t.id), where + " needs an id.");
        requireField(errors, isString(t.name), where + " needs a name.");
        requireField(errors, isString(t.cat), where + " needs a category.");
        requireField(errors, isNumber(t.points), where + " needs numeric points.");
        requireField(errors, isString(t.value), where + " needs a value verdict.");
        requireField(errors, typeof t.teaching === "string", where + " needs a teaching string.");
      });
    }

    var provisional = caseData.provisionalOptions;
    var provisionalIds = {};
    requireField(errors, Array.isArray(provisional) && provisional.length > 0, "At least one provisional option is required.");
    if (Array.isArray(provisional)) {
      checkUnique(errors, provisional, "Provisional option");
      provisional.forEach(function (o, i) {
        provisionalIds[o && o.id] = true;
        var where = "provisionalOptions #" + (i + 1);
        requireField(errors, isString(o.id), where + " needs an id.");
        requireField(errors, isString(o.name), where + " needs a name.");
      });
    }

    if (caseData.questions !== undefined) {
      requireField(errors, Array.isArray(caseData.questions), "questions must be an array.");
      checkUnique(errors, caseData.questions, "Question");
      (caseData.questions || []).forEach(function (q, i) {
        var where = "questions #" + (i + 1);
        requireField(errors, isString(q.id), where + " needs an id.");
        requireField(errors, isString(q.prompt), where + " needs a prompt.");
        requireField(errors, Array.isArray(q.options) && q.options.length >= 2, where + " needs at least 2 options.");
        var values = {};
        (q.options || []).forEach(function (o, j) {
          requireField(errors, isString(o.value), where + " option #" + (j + 1) + " needs a value.");
          requireField(errors, isString(o.label), where + " option #" + (j + 1) + " needs a label.");
          if (isString(o.value)) {
            if (values[o.value]) errors.push(where + " has duplicate option value: " + o.value + ".");
            values[o.value] = true;
          }
        });
        requireField(errors, isString(q.correct) && !!values[q.correct], where + ".correct must match one of its option values.");
        requireField(errors, typeof q.explanation === "string", where + " needs an explanation.");
        requireField(errors, q.points === undefined || isNumber(q.points), where + ".points must be numeric.");
      });
    }

    var scoring = caseData.scoring;
    requireField(errors, isObject(scoring), "scoring is required.");
    if (isObject(scoring)) {
      requireField(errors, isString(scoring.correctDiagnosis), "scoring.correctDiagnosis is required.");
      requireField(errors, !!provisionalIds[scoring.correctDiagnosis] || !!ddIds[scoring.correctDiagnosis],
        "scoring.correctDiagnosis must appear in provisionalOptions or dds.");
      if (isString(scoring.correctDiagnosis) && Array.isArray(dds) && !ddIds[scoring.correctDiagnosis]) {
        warnings.push("scoring.correctDiagnosis \"" + scoring.correctDiagnosis + "\" is not listed in dds. It will only appear in provisionalOptions, which can give away the answer.");
      }
      requireField(errors, Array.isArray(scoring.requiredInfo), "scoring.requiredInfo must be an array.");
      (scoring.requiredInfo || []).forEach(function (id) {
        requireField(errors, isObject(info) && !!info[id], "scoring.requiredInfo references unknown info section: " + id + ".");
      });
      requireField(errors, Array.isArray(scoring.keyDds), "scoring.keyDds must be an array.");
      (scoring.keyDds || []).forEach(function (id) {
        requireField(errors, !!ddIds[id], "scoring.keyDds references unknown differential: " + id + ".");
      });
      requireField(errors, isNumber(scoring.minWorkedDd) && scoring.minWorkedDd >= 1,
        "scoring.minWorkedDd must be a number of at least 1.");
      if (isNumber(scoring.minWorkedDd) && Array.isArray(dds)) {
        requireField(errors, scoring.minWorkedDd <= dds.length, "scoring.minWorkedDd cannot exceed the number of differentials.");
      }
      if (scoring.normalization !== undefined) {
        requireField(errors, isObject(scoring.normalization) && isNumber(scoring.normalization.offset) &&
          isNumber(scoring.normalization.divisor) && scoring.normalization.divisor > 0,
          "scoring.normalization needs numeric offset and a positive divisor.");
      }
      if (scoring.clamps !== undefined) {
        requireField(errors, isObject(scoring.clamps), "scoring.clamps must be an object.");
        ["inv", "dd", "tx"].forEach(function (key) {
          var pair = (scoring.clamps || {})[key];
          requireField(errors, Array.isArray(pair) && pair.length === 2 && isNumber(pair[0]) && isNumber(pair[1]) && pair[0] <= pair[1],
            "scoring.clamps." + key + " must be [minimum, maximum] numbers.");
        });
      }
      if (scoring.requiredTreatments !== undefined) {
        requireField(errors, Array.isArray(scoring.requiredTreatments), "scoring.requiredTreatments must be an array.");
        (scoring.requiredTreatments || []).forEach(function (req, i) {
          var where = "scoring.requiredTreatments #" + (i + 1);
          requireField(errors, isString(req.id), where + " needs an id.");
          if (req.anyOf !== undefined) {
            requireField(errors, Array.isArray(req.anyOf), where + ".anyOf must be an array.");
            (req.anyOf || []).forEach(function (id) {
              requireField(errors, !!treatmentIds[id], where + ".anyOf references unknown treatment: " + id + ".");
            });
          } else {
            requireField(errors, !!treatmentIds[req.id], where + " references unknown treatment: " + req.id + ".");
          }
          requireField(errors, req.points === undefined || isNumber(req.points), where + ".points must be numeric.");
        });
      }
    }

    if (caseData.attachments !== undefined) {
      requireField(errors, Array.isArray(caseData.attachments), "attachments must be an array.");
      (caseData.attachments || []).forEach(function (a, i) {
        var where = "attachments #" + (i + 1);
        requireField(errors, isString(a.name), where + " needs a name.");
        requireField(errors, isString(a.url), where + " needs a url or data URL.");
        if (isString(a.url) && /^https?:/i.test(a.url)) {
          warnings.push("Attachment \"" + a.name + "\" uses an external URL and will not work offline.");
        }
        if (isString(a.url) && !/^(data:(image|application\/pdf|text)\/|https?:\/\/|\.{0,2}\/|\/)/i.test(a.url)) {
          warnings.push("Attachment \"" + a.name + "\" has an unusual URL; check it after publishing.");
        }
      });
      if ((caseData.attachments || []).length > 8 && (window.location.protocol || "").indexOf("file") === 0) {
        warnings.push("Many large attachments may exceed browser localStorage limits when saved as a draft.");
      }
    }

    if (caseData.teachingNote !== undefined) {
      requireField(errors, typeof caseData.teachingNote === "string", "teachingNote must be a string.");
    }

    return { valid: errors.length === 0, errors: errors, warnings: warnings };
  }

  function normalize(caseData) {
    var c = deepCopy(caseData);
    c.schemaVersion = c.schemaVersion || CURRENT_VERSION;
    c.info = c.info || {};
    Object.keys(c.info).forEach(function (key) {
      c.info[key] = c.info[key] || {};
      if (!c.info[key].hint) c.info[key].hint = "";
      c.info[key].html = sanitizeHtml(c.info[key].html);
    });
    c.investigations = c.investigations || [];
    c.dds = c.dds || [];
    c.dds.forEach(function (d) {
      if (!d) return;
      d.requires = Array.isArray(d.requires) ? d.requires : [];
      if (d.support && typeof d.support === "object") {
        d.support.requires = Array.isArray(d.support.requires) ? d.support.requires : [];
      }
    });
    c.treatments = c.treatments || [];
    c.questions = c.questions || [];
    c.attachments = c.attachments || [];
    c.learningObjectives = c.learningObjectives || [];
    c.provisionalOptions = c.provisionalOptions || [];
    c.chiefComplaint = c.chiefComplaint || { quote: "", meta: [] };
    c.chiefComplaint.meta = c.chiefComplaint.meta || [];
    c.patientSnapshot = c.patientSnapshot || {};
    c.disclaimer = c.disclaimer || "Fictional case. Educational use only — not clinical advice.";
    c.teachingNote = c.teachingNote || "Review the decision points above and replay the case to try a different route.";

    c.scoring = c.scoring || {};
    var correct = c.scoring.correctDiagnosis || (c.provisionalOptions[0] && c.provisionalOptions[0].id) || (c.dds[0] && c.dds[0].id) || "other";
    c.scoring.correctDiagnosis = correct;
    c.scoring.requiredInfo = c.scoring.requiredInfo || Object.keys(c.info);
    c.scoring.keyDds = c.scoring.keyDds || c.dds.map(function (d) { return d.id; });
    c.scoring.minWorkedDd = typeof c.scoring.minWorkedDd === "number" ? c.scoring.minWorkedDd : Math.min(2, c.dds.length);
    c.scoring.normalization = c.scoring.normalization || { offset: 75, divisor: 182 };
    c.scoring.clamps = c.scoring.clamps || { inv: [-20, 30], dd: [-10, 20], tx: [-30, 30] };
    c.scoring.infoPoints = c.scoring.infoPoints || { core: 3, pmh: 2, other: 1 };
    c.scoring.missedHighValuePenalty = c.scoring.missedHighValuePenalty || { default: 4 };
    c.scoring.requiredTreatments = c.scoring.requiredTreatments || [];

    if (!c.provisionalOptions.length) {
      c.provisionalOptions = [{ id: correct, name: c.title || correct }]
        .concat(c.dds.map(function (d) { return { id: d.id, name: d.name }; }));
    }
    var hasCorrect = c.provisionalOptions.some(function (o) { return o.id === correct; });
    if (!hasCorrect) {
      var correctDd = c.dds.filter(function (d) { return d.id === correct; })[0];
      c.provisionalOptions.unshift({ id: correct, name: correctDd ? correctDd.name : correct });
    }
    if (!c.provisionalOptions.some(function (o) { return o.id === "other"; })) {
      c.provisionalOptions.push({ id: "other", name: "Other / uncertain" });
    }
    return c;
  }

  window.MedCaseSchema = {
    CURRENT_VERSION: CURRENT_VERSION,
    validate: validate,
    normalize: normalize,
    sanitizeHtml: sanitizeHtml,
    deepCopy: deepCopy
  };
})();
