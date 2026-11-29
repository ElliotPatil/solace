# Solace AI Companion foundation

The Companion UI is local-first. Conversation records are stored in the active account-scoped IndexedDB database. The browser sends a message to `POST /api/companion/chat` only after the user signs in with Firebase.

## Required Vercel environment variable

Set `FIREBASE_SERVICE_ACCOUNT_JSON` in the Vercel project environment (Production and Preview as appropriate) to the complete Firebase service-account JSON for the same Firebase project used by the app. Keep it server-only: do not prefix it with `VITE_`, commit it, or paste it into chat. Redeploy after setting it.

The API uses Firebase Admin to verify the Firebase ID token. Without this variable, it returns a clear 503 configuration response.

## Privacy behavior

- Context sharing is off by default in the UI.
- When enabled, the browser selects at most 8 entries whose privacy is exactly `ai-readable`.
- Only title, text body, kind, date, and tags are included. Photos, audio, drafts, private entries, and shareable entries are excluded.
- The API validates the context shape and requires the explicit `ai-readable` marker.
- The API does not log or persist message content or journal context.
- Conversations remain in account-scoped IndexedDB and can be deleted from the Companion UI.

Because journal data lives only in the browser's IndexedDB, the server cannot independently query or prove the privacy setting of a supplied record. The browser's filter is the source of the selection; the server validates the marker and payload shape. Do not describe this as tamper-proof enforcement against a modified client.

## Current provider status

The secure endpoint currently verifies identity, validates input, applies a best-effort per-instance rate limit, and returns a provider-not-configured response. It deliberately does not call an AI provider yet. The in-memory rate limiter is per serverless instance, not a global quota.

## Local development

Vercel API functions are not served by the plain Vite dev server. Use the Vercel development runtime to exercise `/api/companion/chat`, after configuring the server-only Firebase service account variable.
