# Repository hygiene

- Local runtime snapshots, auth/session records, contact details, application records, user test results, and promo records must never be committed. Use synthetic local test accounts and private, access-controlled operational backups.
- Local stores start empty when their ignored runtime JSON files are missing. The local Posts API uses an empty memory store when D1 is unavailable; production requires its D1 binding.
- `data/public-posts-seo.json` contains only the metadata and already-published text needed for static public Commons SEO. It deliberately contains no structured author identities, comments, private records, or attachment links. Refresh this file only from an explicitly public, sanitized export. Never copy a raw D1 export into it.
- The build uses `scripts/prerender.mjs`; the superseded TypeScript script and exported design mockups were removed.
- Run `npm run audit:unused` to identify unused locals and parameters. This is an opt-in diagnostic until the existing warnings have been resolved. Keep active migrations, tests, and compatibility assets until reference and build checks prove removal safe.
- This cleanup removes data from the branch tip, not Git history. Assess historical exposure, invalidate affected sessions and rotate affected secrets as appropriate. Coordinate history rewriting and private backups separately; do not force-push automatically.
- Before merge: run npm ci, npm run typecheck, npm run build, relevant tests and preview smoke checks. Production data must remain in D1/Firebase, not the checkout.

The generated Commons SQL import also contains internal author identifiers and must remain outside Git. Generate it locally for authorized migrations only.
