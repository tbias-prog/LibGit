# Security Specification: LibGate-QR

## Data Invariants
- `logs`: A log must have a valid `studentId`, `sectionId`, and `checkInAt` (server timestamp).
- `sections`: Only admins can modify capacity or metadata.
- `logs`: Status can transition from `active` to `completed` but not backwards.
- `logs`: Once `status` is `completed`, the document is locked (immutable).

## The Dirty Dozen (Payloads to Block)
1. **Identity Spoof**: Authenticated user 'A' tries to create a log with `studentId: 'B'`.
2. **Time Warp**: Client sends a hardcoded `checkInAt` string instead of server timestamp.
3. **Ghost Update**: Non-admin tries to increment/decrement `currentOccupancy` in `sections` directly.
4. **State Jump**: Creating a log directly with `status: 'completed'`.
5. **Admin Theft**: Non-admin tries to create a new `Section`.
6. **Data Injection**: Sending a 1MB string into the `purpose` field.
7. **Cross-Log Edit**: User trying to update someone else's log.
8. **Checkout Forgery**: Updating `checkInAt` during the checkout operation.
9. **Role Escalation**: Regular user trying to write to the `admins` collection (if it existed) or spoofing admin status.
10. **Terminal Edit**: Modifying a log after it has been marked as `completed`.
11. **Section Bypass**: Logging into a non-existent `sectionId`.
12. **Double Login**: Creating a new `active` log while one already exists (enforced by app logic, but rules should prevent unauthorized writes).

## Master Helpers
```js
function isValidId(id) { return id is string && id.size() <= 128 && id.matches('^[a-zA-Z0-9_\\-]+$'); }
function isAdmin() { return request.auth != null && exists(/databases/$(database)/documents/admins/$(request.auth.uid)); }
function isOwner(data) { return request.auth != null && data.studentId == request.auth.uid; }
```
