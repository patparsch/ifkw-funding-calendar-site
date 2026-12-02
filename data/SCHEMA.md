# Data schema (version 2)

`calls.json` is generated from the private SQLite database by `scripts/export_public.py`.
Do not edit it by hand. It has `schema_version`, `updated`, `count` and a `calls` list.
Each call has only these fields:

| Field | Type | Example |
|---|---|---|
| `id` | string slug, stable | `"dfg-emmy-noether-programm"` |
| `funder` | string (name only) | `"DFG"` |
| `level` | `LMU` \| `Bavaria` \| `DE-federal` \| `DE-foundation` \| `EU` \| `international` | `"DE-federal"` |
| `programme` | string (official name only) | `"Emmy Noether-Programm"` |
| `status` | `active` \| `paused` \| `closed` | `"active"` |
| `deadline_kind` | `always_open` \| `annual` \| `one_off` | `"annual"` |
| `deadline_kind_inferred` | bool, `true` if the kind was guessed | `false` |
| `next_deadline` | ISO date or `null`, next upcoming at export time | `"2027-01-12"` |
| `deadlines` | list of `{date, kind, estimated}`; `kind` is `opens`, `submission`, `outline`, `full_proposal`, `nomination`, `internal` or `decision`; `estimated: true` means projected, not confirmed | `[{"date": "2027-01-12", "kind": "submission", "estimated": false}]` |
| `max_amount_eur` | number or `null` (largest award figure stated) | `1500000` |
| `max_duration_months` | number or `null` | `60` |
| `career_stages` | list of `phd`, `postdoc`, `independent_pi`, `professor` that may apply | `["postdoc", "independent_pi"]` |
| `career_stages_unclear` | stages whose eligibility is not yet known | `["professor"]` |
| `eligibility.phd_required` | bool or `null` | `true` |
| `eligibility.years_since_phd_min` / `_max` | number or `null` (no limit) | `0`, `10` |
| `eligibility.age_max` | number or `null`, inclusive | `35` |
| `eligibility.professorship` | `required` \| `eligible` \| `excluded` \| `null` | `"eligible"` |
| `eligibility.gender` | `women` \| `null` (open to all) | `null` |
| `eligibility.citizenship` | `{include: [...], exclude: [...]}` with ISO codes or `EU`, or `null` (any) | `{"include": ["DE"], "exclude": []}` |
| `tags` | list of short tags (`prize`, `fellowship`, `travel`, `nomination-only`) | `["fellowship"]` |
| `source_url` | URL to the official call | `"https://..."` |
| `verified` | bool, `true` if checked against a 2025–2026 source | `true` |

`next_deadline` is a convenience snapshot. The UI should compute "next" from `deadlines`
at view time, because the static file is only refreshed when it is re-exported.

## What is not allowed in this repo

No scraped or copied text: no call descriptions, eligibility text, PDFs or page snapshots. Only names, dates, numbers, tags and links to the original sources.
