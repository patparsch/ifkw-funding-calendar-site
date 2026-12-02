# Data schema

`calls.json` lists funding calls. Each entry in `calls` has only these fields:

| Field | Type | Example |
|---|---|---|
| `id` | string | `"dfg-sachbeihilfe-2027"` |
| `funder` | string (name only) | `"DFG"` |
| `programme` | string (official name only) | `"Sachbeihilfe"` |
| `deadline` | ISO date or `null` (rolling) | `"2027-03-15"` |
| `opens` | ISO date or `null` | `"2027-01-10"` |
| `max_amount_eur` | number or `null` | `300000` |
| `max_duration_months` | number or `null` | `36` |
| `categories` | list of short tags | `["early-career"]` |
| `source_url` | URL to the official call | `"https://..."` |

## What is not allowed in this repo

No scraped or copied text: no call descriptions, eligibility text, PDFs or page snapshots. Only names, dates, numbers, tags and links to the original sources.
