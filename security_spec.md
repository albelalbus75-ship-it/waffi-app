# Waffi Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. **Master Source of Truth**: Every user workspace is anchored at `/users/{userId}`. No subcollection document (`accounts`, `transactions`, `cashAccounts`, `promises`, `reminders`) may be created unless the parent `/users/{userId}` document exists and belongs to the authenticated, email-verified user (`request.auth.uid == userId`).
2. **PII Isolation**: User profile data (`email`, `phone`) and customer accounts (`phone`, `notes`) are strictly private to the owning user (`isOwner(userId)`) or verified admin (`isAdmin()`). No blanket `isSignedIn()` reads exist anywhere.
3. **No Self-Assigned Admin Privileges**: Creating a `/users/{userId}` document must strictly enforce `role == 'owner'`. Updating `role` is forbidden for regular owners.
4. **Immutable Ownership & Timestamps**: `uid`, `id`, `ownerId`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
5. **Strict Key & Size Enforcement**: Every collection enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` limits on every string and array.
6. **Terminal State Locking**: Once a `PaymentPromise` reaches terminal status (`PAID` or `CANCELLED`), non-admin updates are rejected.

## 2. The "Dirty Dozen" Payloads (Must All Return PERMISSION_DENIED)
1. **Self-Assigned Admin**: `POST /users/uid1` with `{ "role": "admin", ... }` -> DENIED
2. **Cross-User Read (PII Leak)**: `GET /users/uid2` authenticated as `uid1` -> DENIED
3. **Ghost Shadow Field**: `POST /users/uid1/accounts/acc1` with extra field `"isVerified": true` -> DENIED
4. **Identity Spoofing**: `POST /users/uid1/accounts/acc1` with `"ownerId": "uid2"` -> DENIED
5. **Orphan Subcollection Write**: `POST /users/uid1/accounts/acc1` when `/users/uid1` does not exist -> DENIED
6. **Path ID Poisoning**: `POST /users/uid1/accounts/bad$id..with..spaces` -> DENIED
7. **Oversized String (Denial of Wallet)**: `POST /users/uid1/accounts/acc1` with 2000-char `notes` -> DENIED
8. **Invalid Currency**: `POST /users/uid1/transactions/tx1` with `"currency": "EUR"` -> DENIED
9. **Negative Amount**: `POST /users/uid1/transactions/tx1` with `"amountMinor": -500` -> DENIED
10. **Client-Spoofed Timestamp**: `POST /users/uid1/accounts/acc1` with client-supplied `createdAt != request.time` -> DENIED
11. **Terminal State Violation**: `PATCH /users/uid1/promises/p1` changing status from `PAID` back to `PROMISED` -> DENIED
12. **Unverified Email Admin Spoof**: `GET /users/uid2` with `email == "albahri7755@gmail.com"` and `email_verified == false` -> DENIED
