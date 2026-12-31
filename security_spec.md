# Security Specification — RelayDesk

## Data Invariants
1. **Strict Owner Isolation**: All documents live under `/users/{userId}/accounts`, `/users/{userId}/queue`, and `/users/{userId}/logs`. Only the authenticated, email-verified user where `request.auth.uid == userId` may read, list, create, update, or delete their own records.
2. **No Duplicate Uploads per Account**: Each queue document uses deterministic ID `${accountId}_${driveFileId}`. Once `status` becomes `'uploaded'`, terminal-state locking prevents re-uploading or reverting status back to `'pending'`/`'ready'`/`'uploading'` via client updates.
3. **Referential Integrity**: Creating a `QueueItem` requires the parent `Account` document at `/users/{userId}/accounts/{incoming().accountId}` to exist and belong to `request.auth.uid`.
4. **Immutable Identity & Timestamps**: `ownerId`, `createdAt`, `accountId`, and `driveFileId` cannot be mutated after creation. `createdAt` and `updatedAt` must equal `request.time`.
5. **Bounded Schemas & Anti-Poisoning**: Every ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string enforces `.size()` limits matching `firebase-blueprint.json`, and arrays (`publishTimes` <= 24, `hashtags` <= 25) validate size and first-element type.
6. **Append-Only Audit Logs**: `ActivityLog` documents cannot be updated after creation; only owner creation and cleanup deletion are permitted.
7. **Zero Stored OAuth Secrets**: OAuth tokens and Gemini API keys are never stored in Firestore or exposed in schemas.

## Dirty Dozen Adversarial Payloads
1. **Identity Spoofing on Account Create**: User A writes `/users/userA/accounts/acc1` with `ownerId: "userB"` → `PERMISSION_DENIED`.
2. **Cross-Tenant Read**: User A reads `/users/userB/accounts/acc1` → `PERMISSION_DENIED`.
3. **Unverified Email Write**: User with `email_verified: false` creates an account → `PERMISSION_DENIED`.
4. **Shadow/Ghost Field Injection**: Creating account with extra field `isAdmin: true` → `PERMISSION_DENIED`.
5. **ID Poisoning**: Creating account with 200-char ID or slashes/dots → `PERMISSION_DENIED`.
6. **Orphaned Queue Item**: Creating queue item pointing to non-existent `accountId` → `PERMISSION_DENIED`.
7. **Duplicate-Upload Bypass (Terminal State Unlock)**: Updating a `QueueItem` whose existing `status == 'uploaded'` back to `status: 'pending'` → `PERMISSION_DENIED`.
8. **Value Poisoning on Update**: Updating `title` to a 500-char string (exceeding 100-char YouTube limit) or a boolean → `PERMISSION_DENIED`.
9. **Immutable Field Swap**: Updating a `QueueItem` to change `driveFileId` or `accountId` → `PERMISSION_DENIED`.
10. **Client Timestamp Forgery**: Creating/updating a record with a backdated `createdAt`/`updatedAt` instead of `request.time` → `PERMISSION_DENIED`.
11. **Unbounded Array Exhaustion**: Creating an account with 100 items in `publishTimes` → `PERMISSION_DENIED`.
12. **Log Tampering**: Updating an existing `ActivityLog` message to hide an error or failed upload → `PERMISSION_DENIED`.
