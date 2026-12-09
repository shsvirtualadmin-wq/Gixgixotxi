# Boardly Intelligence private beta

Entry: `/intelligence`. Administration: `/admin/intelligence`. Existing AI Mentors stays separate at `/dashboard/ai`.

The default is **private testing off**. Students and guests see Coming Soon even when an administrator enables the master switch. No configuration allows public release or automatic student data collection. Only a verified superadmin can save changes. Private testing configuration and approved references are isolated by deployment origin in D1, even though the Pages environments may share a D1 binding.

## Production prerequisites and checks

- Use a valid Firebase administrator and a valid Boardly session. Test a distinct superadmin (writer), limited administrator (reader/tester), ordinary student, and signed-out guest.
- Provide `BOARDLY_INTELLIGENCE_ASSET_SECRET` as a Cloudflare secret, or use the existing `OTP_HMAC_SECRET` if configured. Do not put a secret into source or client settings. Without a signing secret, the workspace refuses to load. The admin endpoint issues a short-lived, host-bound, HttpOnly cookie for the private lab and Workers when testing is enabled. Cloudflare denies private asset delivery without the grant. Downloaded code or openly licensed weights cannot be remotely retrieved or revoked.
- Open the exact preview, verify anonymous and student access remains Coming Soon, check authorized access and protected asset delivery, and do one actual streamed inference on a supported device. Do not activate the production beta merely to test a preview.
- Publish through the normal GitHub-to-Cloudflare pipeline only once the positive and negative checks pass. To stop new sessions, turn off the master switch. The lab rechecks permission while open; new private asset grants stop being issued. To roll back the code, revert the release commit or select the previously verified Pages production deployment. The production switch remains separate from preview switches.

## What runs where

- The model runs in a dedicated Worker in the browser. Qwen compact/balanced model builds are explicitly selected and loaded; no model begins downloading on normal site startup. WebGPU availability, a working HTTPS session and browser storage are required. Model distribution downloads public weights and does not receive chat prompts. See the pinned model references and integrity metadata in `engineModels.ts`.
- Chats, document excerpts and optional shared-reference matches are session memory only. Learning preferences are stored on this device only after an explicit save and can be deleted. Admins submit vetted reference or correction notes separately, with source links. Only superadmins can approve/revoke or roll back references. Duplicate checking is exact after normalization and does not decide factual accuracy. This is retrieval, not training.
- Ayesha has validated bounded educational SVG tools; arbitrary SVG from a model is not injected. Noor parses selectable PDF text and small text documents locally; no OCR. Rayyan highlights and explains code without executing it. Zara uses installed local speech recognition and local voices when exposed by the browser; uses turn-taking, not a cloud API or a full-duplex call. Arham can point to supported Boardly routes and use reviewed notes but cannot edit a student account or schedule.
- Model download failures are errors, not simulated answers. Because the models are small, citations, calculations and diagram choices need verification. Do not use the beta as an authoritative source.

- Independent of model loading, Zain can solve integer-coefficient linear equations with exact fractions and a substitution check. Arham can search and open reviewed Boardly shortcuts without reading account data. These are local tools, not generated model responses.
