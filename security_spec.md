# Security Specification (`Scan Resi Sheets`)

## 1. Owner & Roles
- **Owner Email (verified Google Sign-In only):** `pakubumi2279@gmail.com` (`request.auth.token.email_verified == true`).
- **Staff / Scanner Devices (no login required):** Can read `/courierRules` and `/scans` (non-PII operational routing codes and tracking numbers) and `create` new unique `/scans/{scanId}` documents matching strict validation. Cannot modify or delete `/courierRules` or `/scans`.

## 2. Data Invariants
1. `/courierRules/{ruleId}`: Only verified owner `pakubumi2279@gmail.com` may create, update, or delete. `ruleId` must equal uppercase alphanumeric/underscore/hyphen (`1..32`). No extra shadow fields allowed.
2. `/scans/{scanId}`: Deterministic safe `scanId` prevents duplicate resi creation (`create` fails if doc exists). Only verified owner `pakubumi2279@gmail.com` may update (`ekspedisi`, `sheetRowNumber`, `updatedAt`) or delete.
3. Temporal integrity: `createdAt == request.time` on create and immutable on update; `updatedAt == request.time` on create and update.
4. Zero PII is stored in either `/courierRules` or `/scans` (no email, phone, or home address).
5. Default deny catch-all at top of rules blocks every other path including `/users`, `/admins`, `/test`, and nested subcollections.

## 3. Dirty Dozen Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. Non-owner creates `/courierRules/C1` (`{ prefix: "C1", name: "FAKE", createdAt: serverTimestamp, updatedAt: serverTimestamp }`).
2. Spoofed owner email (`email: "pakubumi2279@gmail.com"`, `email_verified: false`) updates `/courierRules/C1`.
3. Non-owner deletes `/courierRules/SPX`.
4. Non-owner deletes `/scans/SPX12345`.
5. Non-owner updates `/scans/SPX12345` with `{ ekspedisi: "FAKE", updatedAt: serverTimestamp }`.
6. Shadow field injection on `/courierRules/C1` create (`{ ..., isAdmin: true }`).
7. Shadow field injection on `/scans/RESI1` create (`{ ..., ownerEmail: "x@y.com" }`).
8. Invalid date format on `/scans/RESI2` create (`dateIso: "18/12/2026"` instead of `YYYY-MM-DD`).
9. Oversized string poisoning on `/scans/RESI3` create (`resi: "A".repeat(200)`).
10. Client-forged timestamp on `/scans/RESI4` create (`createdAt: new Date("2020-01-01")`).
11. Poisoned document ID on `/courierRules/bad id with spaces!`.
12. Owner mutating immutable `createdAt` or `resi` during `/scans/RESI1` update.
