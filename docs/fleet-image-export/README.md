# Fleet Ledger image export
Exported: 2026-12-23T14:25:33.807Z — read-only queries against Turso `kami-cpm-fleet`.

## Contents
- `records.json` — 1054 image records: `image_id`, `account_id`, relative `url_path`, cover/sort flags, upload time, plus the analysis label (`game_label` = `fleet_image_analysis.vehicle_name`, e.g. "VOLKSWAGEN GOLF"), description and status. **No emails, passwords or account names** (no join to `accounts`).
- `images/` — 1054 files named `<image_id>.<ext>`: 1051 decoded from `fleet_uploads.data_base64` (145.8 MB total), 3 fetched from the live site (no stored row).

## Key facts
- Source tables: `fleet_account_images` (1054 rows) + `fleet_image_analysis` (1054 rows) + `fleet_uploads` (1051 rows read).
- Link: `basename(fleet_account_images.image_url)` = `fleet_uploads.filename`.
- The game label lives in `fleet_image_analysis.vehicle_name` (filled on 1054/1054 rows). `brand_name`, `model_name`, `subject_type` and `selected_vehicle_*` exist in the schema but are **empty in every row** — `vehicle_name` is the label to use.
- `fleet_image_analyses` (plural) is a legacy duplicate — not exported.
- `fleet_uploads` is read in 50-row chunks: one full-table select of `data_base64` exceeds Turso's response memory cap.
- Failures: 0. Live-site fetches: 3. Missing files: none.
