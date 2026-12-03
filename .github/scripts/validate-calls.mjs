#!/usr/bin/env node
// Validates data/calls.json (schema v3) and data/jobs.json (jobs schema v1)
// against the public schema in data/SCHEMA.md.
// Fails on unknown fields, wrong types or values, and any long or multi-line
// text, so scraped descriptions can never be published by accident.
//
//   node validate-calls.mjs path/to/calls.json      check the data file
//   node validate-calls.mjs path/to/jobs.json       check the job postings file (detected by its "jobs" list)
//   node validate-calls.mjs --tree path/to/site      check which files the site folder contains
//
// No dependencies; runs on Node 18+. This file lives in the public site repo
// (.github/scripts/) and is used by both repos' GitHub Actions and the
// private repo's pre-commit hook.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

// ---- limits -----------------------------------------------------------------
const MAX_TEXT = { id: 100, funder: 120, programme: 160 };
const MAX_URL = 500;
const MAX_ANY_STRING = 200; // any non-URL string anywhere
const MAX_FILE_BYTES = 2 * 1024 * 1024;

// ---- enums (from SCHEMA.md) -------------------------------------------------
const E = {
  level: ["LMU", "Bavaria", "DE-federal", "DE-foundation", "EU", "international"],
  status: ["active", "paused", "closed"],
  deadline_kind: ["always_open", "annual", "one_off"],
  deadline_entry_kind: ["opens", "submission", "outline", "full_proposal", "nomination", "internal", "decision"],
  stage: ["phd", "postdoc", "independent_pi", "professor"],
  professorship: ["required", "eligible", "excluded"],
  gender: ["women"],
  applicant_type: ["individual", "consortium", "institution", "nominee", "host", "unclear"],
  phd_status: ["yes", "submitted", "by_start", "candidate", "no", "unclear"],
  phd_window_status: ["limit", "no_limit", "not_applicable", "unknown"],
  age_limit_status: ["limit", "no_limit", "unknown"],
  habilitation: ["required", "required_or_equivalent", "excluded", "optional_track", "irrelevant", "unclear"],
  berufbarkeit: ["required", "required_or_holds_professorship", "excluded", "irrelevant", "unclear"],
  holds_professorship: ["required", "allowed", "excluded", "unclear"],
  permanent_position: ["required", "allowed", "excluded", "unclear"],
  citizenship_rule: ["any", "german_only", "non_german_only", "non_eu_only", "integrated_in_germany", "based_abroad", "unclear"],
  host_region: ["germany", "bavaria", "lmu", "eu_associated", "abroad", "germany_or_abroad", "bavaria_or_france", "any", "unclear"],
  verified3: ["yes", "partial", "no"],
  job_stage: ["phd", "postdoc", "junior_professor", "professor", "other"],
  position_type: ["phd_position", "research_associate", "postdoc", "group_leader", "lecturer", "w1", "w2", "w3",
    "assistant_professor", "associate_professor", "full_professor", "other"],
  job_deadline_kind: ["fixed", "until_filled", "unknown"],
  relevance: ["core", "adjacent"],
};

// ---- small checkers ---------------------------------------------------------
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const URL_RE = /^https?:\/\/[^\s<>"]+$/;

function exactKeys(where, obj, allowed) {
  if (!isObj(obj)) return err(where, "must be an object");
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(where, `unknown field "${k}" (not in the public schema)`);
  for (const k of allowed) if (!(k in obj)) err(where, `missing field "${k}"`);
}
function str(where, v, max, { nullable = false, pattern } = {}) {
  if (v === null && nullable) return;
  if (typeof v !== "string") return err(where, `must be a string${nullable ? " or null" : ""}`);
  if (v.length === 0) err(where, "must not be empty");
  if (v.length > max) err(where, `text is ${v.length} characters, limit is ${max}`);
  if (pattern && !pattern.test(v)) err(where, `"${v.slice(0, 60)}" has the wrong format`);
}
function oneOf(where, v, list, nullable = false) {
  if (v === null && nullable) return;
  if (!list.includes(v)) err(where, `"${String(v).slice(0, 60)}" is not one of: ${list.join(", ")}${nullable ? ", null" : ""}`);
}
function num(where, v) {
  if (v === null) return;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) err(where, "must be a non-negative number or null");
}
function bool(where, v, nullable = false) {
  if (v === null && nullable) return;
  if (typeof v !== "boolean") err(where, `must be true/false${nullable ? " or null" : ""}`);
}
function url(where, v, nullable = false) {
  if (v === "" && nullable) return; // "" = URL not known yet (some calls in the data)
  str(where, v, MAX_URL, { nullable, pattern: URL_RE });
}
function list(where, v, each) {
  if (!Array.isArray(v)) return err(where, "must be a list");
  v.forEach((x, i) => each(`${where}[${i}]`, x));
}

// Generic guard: no multi-line or long text anywhere, whatever the field.
function scanStrings(where, v, key = "") {
  if (typeof v === "string") {
    if (/[\r\n\t]/.test(v)) err(where, "text must be a single line");
    if (!/url$/.test(key) && v.length > MAX_ANY_STRING) err(where, `text is ${v.length} characters, limit is ${MAX_ANY_STRING}`);
  } else if (Array.isArray(v)) v.forEach((x, i) => scanStrings(`${where}[${i}]`, x, key));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) scanStrings(`${where}.${k}`, x, k);
}

// ---- schema ----------------------------------------------------------------
const CALL_KEYS = [
  "id", "funder", "level", "programme", "status", "deadline_kind", "deadline_kind_inferred",
  "next_deadline", "deadlines", "max_amount_eur", "max_duration_months", "career_stages",
  "career_stages_unclear", "eligibility", "tags", "source_url", "verified",
];
const ELIG_KEYS = [
  "phd_required", "years_since_phd_min", "years_since_phd_max", "age_max", "professorship", "gender",
  "citizenship", "applicant_type", "phd_status", "phd_window_status", "age_limit_status",
  "years_since_habilitation_max", "extension_max_years", "habilitation", "berufbarkeit",
  "holds_professorship", "permanent_position", "citizenship_rule", "host_region", "nomination_only",
  "verified", "source_url",
];

function checkCall(c, i) {
  const w = `calls[${i}]${isObj(c) && typeof c.id === "string" ? ` (${c.id.slice(0, 60)})` : ""}`;
  exactKeys(w, c, CALL_KEYS);
  if (!isObj(c)) return;
  str(`${w}.id`, c.id, MAX_TEXT.id, { pattern: SLUG });
  str(`${w}.funder`, c.funder, MAX_TEXT.funder);
  str(`${w}.programme`, c.programme, MAX_TEXT.programme);
  oneOf(`${w}.level`, c.level, E.level);
  oneOf(`${w}.status`, c.status, E.status);
  oneOf(`${w}.deadline_kind`, c.deadline_kind, E.deadline_kind);
  bool(`${w}.deadline_kind_inferred`, c.deadline_kind_inferred);
  str(`${w}.next_deadline`, c.next_deadline, 10, { nullable: true, pattern: DATE });
  list(`${w}.deadlines`, c.deadlines, (dw, d) => {
    exactKeys(dw, d, ["date", "kind", "estimated"]);
    if (!isObj(d)) return;
    str(`${dw}.date`, d.date, 10, { pattern: DATE });
    oneOf(`${dw}.kind`, d.kind, E.deadline_entry_kind);
    bool(`${dw}.estimated`, d.estimated);
  });
  num(`${w}.max_amount_eur`, c.max_amount_eur);
  num(`${w}.max_duration_months`, c.max_duration_months);
  list(`${w}.career_stages`, c.career_stages, (sw, s) => oneOf(sw, s, E.stage));
  list(`${w}.career_stages_unclear`, c.career_stages_unclear, (sw, s) => oneOf(sw, s, E.stage));
  list(`${w}.tags`, c.tags, (tw, t) => str(tw, t, 30, { pattern: SLUG }));
  url(`${w}.source_url`, c.source_url, true);
  bool(`${w}.verified`, c.verified);

  const e = c.eligibility, ew = `${w}.eligibility`;
  exactKeys(ew, e, ELIG_KEYS);
  if (!isObj(e)) return;
  bool(`${ew}.phd_required`, e.phd_required, true);
  bool(`${ew}.nomination_only`, e.nomination_only, true);
  for (const k of ["years_since_phd_min", "years_since_phd_max", "age_max", "years_since_habilitation_max", "extension_max_years"]) num(`${ew}.${k}`, e[k]);
  oneOf(`${ew}.professorship`, e.professorship, E.professorship, true);
  oneOf(`${ew}.gender`, e.gender, E.gender, true);
  for (const k of ["applicant_type", "phd_status", "phd_window_status", "age_limit_status", "habilitation", "berufbarkeit",
    "holds_professorship", "permanent_position", "citizenship_rule", "host_region"]) oneOf(`${ew}.${k}`, e[k], E[k], true);
  oneOf(`${ew}.verified`, e.verified, E.verified3, true);
  url(`${ew}.source_url`, e.source_url, true);
  if (e.citizenship !== null) {
    exactKeys(`${ew}.citizenship`, e.citizenship, ["include", "exclude"]);
    if (isObj(e.citizenship)) for (const k of ["include", "exclude"])
      list(`${ew}.citizenship.${k}`, e.citizenship[k], (cw, code) => str(cw, code, 2, { pattern: /^([A-Z]{2}|EU)$/ }));
  }
}

function checkData(path) {
  let raw;
  try { raw = readFileSync(path); } catch (e) { return err(path, `cannot read: ${e.message}`); }
  if (raw.length > MAX_FILE_BYTES) err(path, `file is ${raw.length} bytes, limit is ${MAX_FILE_BYTES}`);
  let doc;
  try { doc = JSON.parse(raw.toString("utf8")); } catch (e) { return err(path, `not valid JSON: ${e.message}`); }
  if (!isObj(doc)) return err("top level", "must be an object");
  if ("jobs" in doc) return checkJobs(doc);
  exactKeys("top level", doc, ["schema_version", "updated", "count", "calls"]);
  if (doc.schema_version !== 3) err("schema_version", `must be 3 (this checker knows schema v3), got ${doc.schema_version}`);
  str("updated", doc.updated, 30, { nullable: true, pattern: /^\d{4}-\d{2}-\d{2}([ T][0-9:.+Z-]+)?$/ });
  if (!Array.isArray(doc.calls)) return err("calls", "must be a list");
  if (doc.count !== doc.calls.length) err("count", `is ${doc.count} but there are ${doc.calls.length} calls`);
  const ids = new Set();
  doc.calls.forEach((c, i) => {
    checkCall(c, i);
    if (isObj(c)) {
      if (ids.has(c.id)) err(`calls[${i}].id`, `duplicate id "${c.id}"`);
      ids.add(c.id);
    }
  });
  scanStrings("calls", doc.calls);
}

// ---- job postings (data/jobs.json, jobs schema v1) ----------------------------
const JOB_KEYS = [
  "id", "institution", "unit", "city", "country", "title", "career_stage", "position_type", "pay_grade",
  "fte_percent", "duration_months", "tenure_track", "deadline", "deadline_kind", "start_date", "relevance",
  "source_url", "verified", "first_seen",
];

function checkJob(j, i) {
  const w = `jobs[${i}]${isObj(j) && typeof j.id === "string" ? ` (${j.id.slice(0, 60)})` : ""}`;
  exactKeys(w, j, JOB_KEYS);
  if (!isObj(j)) return;
  str(`${w}.id`, j.id, MAX_TEXT.id, { pattern: SLUG });
  str(`${w}.institution`, j.institution, MAX_TEXT.funder);
  str(`${w}.unit`, j.unit, MAX_TEXT.funder, { nullable: true });
  str(`${w}.city`, j.city, 60, { nullable: true });
  str(`${w}.country`, j.country, 2, { nullable: true, pattern: /^[A-Z]{2}$/ });
  str(`${w}.title`, j.title, MAX_TEXT.programme);
  oneOf(`${w}.career_stage`, j.career_stage, E.job_stage);
  oneOf(`${w}.position_type`, j.position_type, E.position_type, true);
  str(`${w}.pay_grade`, j.pay_grade, 20, { nullable: true });
  num(`${w}.fte_percent`, j.fte_percent);
  num(`${w}.duration_months`, j.duration_months);
  bool(`${w}.tenure_track`, j.tenure_track, true);
  str(`${w}.deadline`, j.deadline, 10, { nullable: true, pattern: DATE });
  oneOf(`${w}.deadline_kind`, j.deadline_kind, E.job_deadline_kind);
  str(`${w}.start_date`, j.start_date, 10, { nullable: true, pattern: DATE });
  oneOf(`${w}.relevance`, j.relevance, E.relevance);
  url(`${w}.source_url`, j.source_url);
  bool(`${w}.verified`, j.verified);
  str(`${w}.first_seen`, j.first_seen, 10, { pattern: DATE });
}

function checkJobs(doc) {
  exactKeys("top level", doc, ["schema_version", "updated", "count", "jobs"]);
  if (doc.schema_version !== 1) err("schema_version", `must be 1 for jobs.json, got ${doc.schema_version}`);
  str("updated", doc.updated, 30, { nullable: true, pattern: /^\d{4}-\d{2}-\d{2}([ T][0-9:.+Z-]+)?$/ });
  if (!Array.isArray(doc.jobs)) return err("jobs", "must be a list");
  if (doc.count !== doc.jobs.length) err("count", `is ${doc.count} but there are ${doc.jobs.length} jobs`);
  const ids = new Set();
  doc.jobs.forEach((j, i) => {
    checkJob(j, i);
    if (isObj(j)) {
      if (ids.has(j.id)) err(`jobs[${i}].id`, `duplicate id "${j.id}"`);
      ids.add(j.id);
    }
  });
  scanStrings("jobs", doc.jobs);
}

// ---- site folder allowlist (public repo) ------------------------------------
const TREE_ALLOWED = [
  /^\.gitignore$/, /^\.github\/.+\.(ya?ml|mjs)$/, /^index\.html$/, /^README\.md$/, /^LICENSE-ai-deadlines\.txt$/,
  /^data\/calls\.json$/, /^data\/jobs\.json$/, /^data\/SCHEMA\.md$/,
  /^assets\/[^/]+\.(js|css|svg|png|jpg|jpeg|webp|ico|woff2?)$/,
];
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === ".git") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p)); else out.push(p);
  }
  return out;
}
function checkTree(root) {
  for (const p of walk(root)) {
    const rel = relative(root, p).split(sep).join("/");
    if (!TREE_ALLOWED.some((re) => re.test(rel))) err(rel, "file is not allowed in the public site (allowlist in validate-calls.mjs)");
    else if (statSync(p).size > MAX_FILE_BYTES) err(rel, `file is larger than ${MAX_FILE_BYTES} bytes`);
  }
}

// ---- main -------------------------------------------------------------------
const args = process.argv.slice(2);
if (args[0] === "--tree" && args[1]) checkTree(args[1]);
else if (args[0] && !args[0].startsWith("--")) checkData(args[0]);
else { console.error("usage: validate-calls.mjs <calls.json> | --tree <site folder>"); process.exit(2); }

if (errors.length) {
  console.error(`${args[0] === "--tree" ? "Site folder" : args[0]} check FAILED with ${errors.length} problem(s):`);
  for (const e of errors.slice(0, 50)) console.error(`  - ${e}`);
  if (errors.length > 50) console.error(`  ... and ${errors.length - 50} more`);
  process.exit(1);
}
console.log(args[0] === "--tree" ? `Site folder OK: only allowed files.` : `${args[0].split(/[\\/]/).pop()} OK.`);
