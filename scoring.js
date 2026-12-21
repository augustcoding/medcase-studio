/* MedCase Studio — pure case scoring. Plain JS, no dependencies, classic script for file:// loading. */
(function () {
  "use strict";

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function questionFor(dd, isProvisional) {
    var active = isProvisional && dd.support ? dd.support : dd;
    var fallback = (isProvisional ? "What argues for " : "What argues against ") + dd.name + "?";
    return {
      prompt: active.prompt || fallback,
      options: active.options || [],
      correct: active.correct,
      requires: active.requires || []
    };
  }

  function buildProvisionalOptions(caseData, correctDx) {
    var list = (caseData.provisionalOptions || []).slice();
    function ensure(id, name) {
      if (!id) return;
      var exists = list.some(function (o) { return o.id === id; });
      if (!exists) list.push({ id: id, name: name || id });
    }
    (caseData.dds || []).forEach(function (d) { ensure(d.id, d.name); });
    ensure(correctDx, correctDx);
    ensure("other", "Other / uncertain");
    return list;
  }

  function computeReview(caseData, state) {
    var INFO = caseData.info || {};
    var INVESTIGATIONS = caseData.investigations || [];
    var DDS = caseData.dds || [];
    var TREATMENTS = caseData.treatments || [];
    var QUESTIONS = caseData.questions || [];
    var SCORING = caseData.scoring || {};
    var REQUIRED_INFO = SCORING.requiredInfo || [];
    var KEY_DDS = SCORING.keyDds || [];
    var authoredProvisional = caseData.provisionalOptions || [];
    var CORRECT_DX = SCORING.correctDiagnosis || (authoredProvisional[0] && authoredProvisional[0].id) || "other";
    var PROVISIONAL_OPTIONS = buildProvisionalOptions(caseData, CORRECT_DX);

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
      var isProvisional = state.finalDx === id;
      var ddQuestion = questionFor(d, isProvisional);
      var answer = state.ddAnswers[id];
      if (answer === ddQuestion.correct) {
        var missingTests = ddQuestion.requires.filter(function (r) { return state.ordered.indexOf(r) === -1; });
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
          if (id === CORRECT_DX && isProvisional) {
            good.push("Correctly confirmed " + d.name + " using a discriminating finding.");
          } else if (id === CORRECT_DX) {
            good.push("Correctly reasoned about " + d.name + " using a discriminating finding.");
          } else if (isProvisional) {
            good.push("Correctly argued for provisional diagnosis " + d.name + " using a discriminating finding.");
          } else {
            good.push("Correctly excluded " + d.name + " using a discriminating finding.");
          }
        }
      } else if (answer) {
        ddScore -= 1;
        if (id === CORRECT_DX) {
          wrong.push("The reason used to evaluate " + d.name + " was not discriminating.");
        } else if (isProvisional) {
          wrong.push("The reason used to support provisional diagnosis " + d.name + " was not discriminating.");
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

  window.MedCaseScoring = { computeReview: computeReview, questionFor: questionFor };
})();
