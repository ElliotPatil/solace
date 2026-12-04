# Solace Cloud Sync

## Status

Cloud sync is not active yet. The app currently stores user content in account-scoped IndexedDB databases. Firebase Authentication identifies the user, and Firestore stores account profile metadata. Existing Firestore rules cover a subset of personal record types, but the app does not yet upload, download, or reconcile the local stores.

This document is the implementation contract for adding sync safely. Do not describe the product as cloud-synced until the client sync engine, migration flow, security rules, and cross-device tests are complete.

## Privacy and security requirements

1. Every cloud document lives below `users/{authenticatedUid}/...`.
2. Client access is authenticated and enforced by Firestore Security Rules. Rules must verify that the authenticated UID matches the path UID.
3. Default deny remains in place for every unrecognised path and field.
4. Never upload media binaries, audio, photos, local Blob records, Spotify credentials, or third-party connection secrets as part of ordinary record sync.
5. Private journal content is synced only as encrypted payloads once client-side encryption and recovery are implemented. Do not send plaintext private journal content to Firestore as an interim shortcut.
6. AI-readable is a separate user-controlled permission. Cloud sync must never imply AI permission or automatically send synced content to the Companion.
7. Do not log document bodies, titles, prompts, tokens, encryption keys, or media.
8. A user can read, create, update, and delete only their own documents. Admin SDK endpoints must independently enforce ownership because Admin SDK access bypasses Firestore Security Rules.
9. Account switching must stop old listeners before loading another UID's data.
10. Sync errors must not cause local data deletion or silent overwrite.

## Local data inventory

The current IndexedDB database includes these stores:

- `entries`: memories, reflections, experiences. Records may contain photo data URLs and audio data; these fields must be stripped from cloud metadata and media needs a separately designed encrypted storage flow.
- `collections`
- `drafts`: may also contain media data; media must be excluded.
- `mood-checkins`
- `quiet-moments`
- `skills` and `hobbies`: may reference media assets.
- `interest-connections`
- `entertainment-items`
- `songs`
- `music-playlists`
- `current-activities`
- `spotify-connections`: do not sync third-party credentials; review whether non-secret connection metadata is useful.
- `spotify-imports`
- `media-assets`: local Blob data; excluded from the initial sync scope.
- `companion-conversations`: local chat history; excluded from general content sync until the user has a clear, separate conversation-sync control.

The app also stores profile presentation fields in localStorage. These need a separate decision before sync.

## Rollout stages

### Stage 1 — Safe foundation
- Keep existing IndexedDB as the offline-first local store.
- Define explicit serializers and allowlists per record type; never upload arbitrary IndexedDB objects.
- Add per-record sync metadata and a durable outbox.
- Expand and test Firestore rules for each supported collection before enabling writes.
- Add account-scoped listeners with reliable unsubscribe on sign-out/account switch.

### Stage 2 — Explicit migration
- Show a review screen explaining what will sync and what is excluded.
- Show record counts and allow the user to confirm.
- Never overwrite remote records during first migration without a deterministic conflict decision.
- Keep local data intact until the user verifies the cloud copy.

### Stage 3 — Two-way sync
- Upload local outbox changes and apply remote changes.
- Use stable record IDs, server timestamps, version metadata, and tombstones for deletions.
- Resolve concurrent edits explicitly; do not rely on device clocks alone.
- Retry safely when offline and make retries idempotent.

### Stage 4 — Encryption and media
- Design client-side encryption and recovery before syncing sensitive journal text.
- Encrypt sensitive fields before they leave the device.
- Design encrypted media upload separately; no photo/audio upload in the initial release.
- Explain recovery-key consequences clearly to users.

### Stage 5 — Verification
- Test same-account sync across two devices.
- Test that two different accounts cannot read or mutate each other's data.
- Test offline edits, reconnect, concurrent edits, deletions, account switching, and interrupted migration.
- Run Firestore rules tests and a production build before release.

## Current release gate

Do not enable automatic cloud upload yet. The current rules and profile helper are not a complete sync implementation, and the current app save paths write to IndexedDB only. The first implementation must preserve existing local data and must not claim end-to-end encryption until that design is implemented and independently tested.
