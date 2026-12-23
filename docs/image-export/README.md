# VANTA store image export
Exported: 2026-12-23T11:44:54.186Z (read-only queries against Turso `kami-cpm-fleet`)

## Contents
- `records.json` — full `vanta_product_media` (83 rows, with product names), `vanta_uploads` metadata, promotion/category `image_url` refs, and failure lists. No base64 payloads (those are the decoded files).
- `images/` — 237 photo files: 154 decoded from `vanta_uploads.data_base64` (70.3 MB), 83 downloaded from `vanta_product_media.public_url`.

## Key facts for review
- Product photos are NOT on `vanta_products`; they live in `vanta_product_media` (public_url + provider) with raw bytes in `vanta_uploads` (base64 in-DB).
- `vanta_promotions.image_url` (1 row) and `vanta_categories.image_url` (14 rows) are plain URL references.
- Download failures: 0; decode failures: 0 (see records.json for details).
