"""One-off migration: wrap the legacy app.js data extract into the v1 case schema.

Usage (from project root):
  python tools\\migrate-existing-case.py

Input:  cases\\_extracted.json  (generated from the legacy app.js constants)
Output: cases\\pe-post-op-dyspnea.json
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
src = ROOT / "cases" / "_extracted.json"
dst = ROOT / "cases" / "pe-post-op-dyspnea.json"

data = json.loads(src.read_text(encoding="utf-8"))

HINTS = {
    "hpi": "Ask about the current episode",
    "vitals": "Request the nursing observations",
    "exam": "Perform and document the exam",
    "pmh": "Ask about prior illness and operations",
    "meds": "Check the drug chart and allergies",
}

info = {}
for key, value in data["INFO"].items():
    info[key] = {
        "label": value["label"],
        "hint": HINTS.get(key, ""),
        "html": value["html"].replace("noorthopnea", "no orthopnea"),
    }

case = {
    "schemaVersion": "1.0.0",
    "id": "pe-post-op-dyspnea",
    "caseCode": "CASE 014",
    "title": "Sudden shortness of breath",
    "specialty": "Pulmonology",
    "secondarySpecialty": "Emergency medicine",
    "difficulty": "Intermediate",
    "estimatedMinutes": 15,
    "description": (
        "A 62-year-old woman presents with abrupt breathlessness and pleuritic chest pain "
        "five days after knee arthroplasty. Request only the information you need, choose "
        "your own investigations, work through a differential, and build a risk-stratified "
        "treatment plan."
    ),
    "learningObjectives": [
        "Ask for only useful information",
        "Investigate deliberately",
        "Exclude the differential",
        "Treat by risk stratification",
    ],
    "patientSnapshot": {
        "ageSex": "62 · Female",
        "setting": "Emergency dept.",
        "arrival": "Brought in by daughter",
        "triage": "6 hours of breathlessness",
    },
    "chiefComplaint": {
        "quote": "I can't catch my breath.",
        "meta": ["62-year-old woman", "Sudden onset, 6 hours ago", "Brought in by daughter"],
    },
    "disclaimer": "Fictional case. Educational use only — not clinical advice.",
    "info": info,
    "investigations": data["INVESTIGATIONS"],
    "dds": data["DDS"],
    "treatments": data["TREATMENTS"],
    "provisionalOptions": data["PROVISIONAL_OPTIONS"],
    "questions": [],
    "attachments": [],
    "scoring": {
        "correctDiagnosis": "pe",
        "requiredInfo": data["REQUIRED_INFO"],
        "keyDds": data["KEY_DDS"],
        "minWorkedDd": 3,
        "normalization": {"offset": 75, "divisor": 182},
        "clamps": {"inv": [-20, 30], "dd": [-10, 20], "tx": [-30, 30]},
        "infoPoints": {"core": 3, "pmh": 2, "other": 1},
        "missedHighValuePenalty": {"default": 4, "ctpa": 10},
    },
    "teachingNote": (
        "In high-probability PE, the efficient route is: core clinical information → ECG, "
        "blood gas, troponin and chest X-ray → CTPA for confirmation → risk-stratify and "
        "anticoagulate. Thrombolysis is reserved for hemodynamic instability."
    ),
}

dst.write_text(json.dumps(case, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"Wrote {dst.relative_to(ROOT)} ({dst.stat().st_size} bytes)")
