# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 11

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Login Brute-Force Protection | `server.ts` | 163 | Admin login, setup, password change, gateway API, and webhook routes had no request rate limiting, allowing automated credential guessing. | High | Fixed | Added `SlidingRateLimiter` throttling per client IP and username on `/api/admin/login`, `/api/admin/setup`, `/api/admin/change-password`, `/api/nexus/v1/*`, and `/api/webhook/pterodactyl/*`. |
| Session Revocation & Token Lifetime Control | `server/adminAuth.ts` | 35 | Signed session tokens could remain valid until expiration even after a password change or explicit sign-out. | High | Fixed | Embedded an `iat` timestamp in session payloads, tracked `sessionsRevokedBefore` across disk and memory, rotated tokens on password changes, and added `POST /api/admin/logout`. |
| Weak Password & Login Identity Matching | `server/adminAuth.ts` | 196 | Admin setup/password change allowed short or trivial passwords, and login accepted display labels as an alternative username match. | Medium | Fixed | Added `validateStrongPassword` rejecting trivial/username-matching passwords and enforced strict normalized `username` verification on login. |
| Pre-Authentication Identity Disclosure | `server/adminAuth.ts` | 260 | Unauthenticated `GET /api/admin/status` exposed the configured admin username, display label, and account creation timestamp. | Medium | Fixed | Masked account metadata (`username: ''`, generic label, `createdAt: undefined`) when no valid session token is presented. |
| HTTP Redirect & WebSocket Network Bypass | `server/security.ts` | 361 | External downloads (`fetch` with `redirect: 'follow'`) and Wings WebSocket connections could follow redirects or resolve into private/loopback/metadata IP addresses. | High | Fixed | Replaced automatic redirect following with `safeFetchVerifiedExternalUrl` (re-validating every redirect hop) and validated Wings socket URLs with `validatePteroWebSocketUrl`. |
| Archive Extraction Safety (Path & Size Caps) | `server/fivemResourcesZip.ts` | 29 | Downloaded GitHub resource archives were unzipped without validating nested inner paths or limiting entry count and uncompressed byte totals. | High | Fixed | Added `sanitizeSafeInnerEntryPath` rejecting traversal/backslashes/null bytes and enforced strict caps (`600` entries, `25 MB`/entry, `120 MB` total). |
| Per-Admin Panel Connection Isolation | `server/pterodactyl.ts` | 48 | Live Pterodactyl connections stored in memory were not verified against the active administrator username before use or disconnection. | Medium | Fixed | Scoped `LiveCredentials` with `ownerUsername` and verified ownership in `resolveLiveCredentials` and `disconnectPterodactylConnection`. |
| API Gateway Origin Binding | `server.ts` | 438 | Domain-scoped `/api/nexus/v1/*` keys checked the key permissions and echoed CORS headers without rejecting mismatched `Origin` headers. | Medium | Fixed | Added `enforceIntegrationOriginBinding` to reject requests whose `Origin` header does not match the key's allowed domain with `403`. |
| Sensitive Local File Permissions | `server/adminAuth.ts` | 74 | Local JSON state, sandboxes, and `.session-secret` were written with default process permissions (`umask`). | Low | Fixed | Applied `0o700` on `.data` directories and `0o600` on secrets, auth state, sandboxes, blueprints, VPS jobs, and API keys. |
| Browser HTTP Security Headers & ID Validation | `server.ts` | 181 | Responses lacked hardening headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`), and `:id` route params were not pre-validated against separator/traversal chars. | Medium | Fixed | Added `securityHeadersMiddleware` (preserving preview iframe compatibility) and `app.param('id', ...)` with `isValidResourceId`. |
| External Link URI Scheme Safety | `src/utils/safeUrl.ts` | 5 | External resource/source links were rendered directly into `<a href>` attributes without verifying `http:`/`https:` schemes. | Medium | Fixed | Added `safeExternalHref` filtering out non-HTTP(S) schemes across `ArchitectView`, `FiveMArchitectView`, `FiveMCatalogView`, `AiAssistantView`, and `PterodactylConsoleView`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/security.ts` | Master panel and VPS secrets are encrypted with AES-256-GCM at rest and never returned in plaintext to the browser. |
| Command & Shell Execution | `server/vpsProvisioner.ts` | SSH installers and provisioning commands pass arguments explicitly via structured quoting and strict host/port validation without raw user shell concatenation. |
| Virtual Filesystem Paths | `server/security.ts` | Server configuration paths are normalized and checked by `sanitizeVirtualPath` against `..`, null bytes, and backslashes before reading or writing. |
| AI JSON & Error Boundaries | `server.ts` | Added an `/api` 404/error JSON handler before Vite middleware and resilient AI JSON extraction in `server/fivemArchitect.ts` so client requests never receive HTML fallbacks when calling API endpoints. |

---

## PoC Verification

### 1. Admin Login Brute-Force Throttling
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Rate Limiting on Authentication Endpoint |
| Impact | High |
| Affected File | `server.ts:163` |
| Test Scenario | Send repeated `POST /api/admin/login` attempts with invalid passwords from the same client IP until the sliding window threshold is exceeded. |

#### How It Was Fixed
Added an in-memory `SlidingRateLimiter` (`authLoginLimiter`) keyed by client IP and normalized username that rejects further requests with HTTP `429` once the allowed window count is reached, and resets upon valid sign-in.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/admin/login` arrives in `server.ts` | Enters login handler |
| 2 | Reaches `authLoginLimiter.consume(...)` at `server.ts:163` | Increments IP/username attempt counters |
| 3 | Attempt > threshold triggers `429 Too Many Requests` JSON error | **Handled Safely** |

#### Conclusion
**Fix Verified** - Repeated credential-guessing attempts are throttled with HTTP `429` before password hashing is repeatedly triggered.

---

### 2. Session Revocation on Password Change and Global Sign-Out
#### Summary
| Field | Value |
|---|---|
| Issue Type | Non-Revocable Session Tokens |
| Impact | High |
| Affected File | `server/adminAuth.ts:35` |
| Test Scenario | Capture an active Bearer token `T1`, invoke `POST /api/admin/logout` (or `POST /api/admin/change-password`), then replay `Authorization: Bearer T1` against `GET /api/blueprints`. |

#### How It Was Fixed
Included an `iat` issued-at timestamp in every HMAC-signed token and enforced `parsed.iat >= getEffectiveRevokedBefore()` inside `verifyAdminSessionToken`. Calling logout or changing the password sets `sessionsRevokedBefore = Date.now()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Stolen/prior token `T1` is sent on `GET /api/blueprints` | Enters `requireAdminAuth` middleware |
| 2 | `verifyAdminSessionToken` compares `T1.iat` with `sessionsRevokedBefore` in `server/adminAuth.ts` | `T1.iat < sessionsRevokedBefore` fails check |
| 3 | Request returns `401 Unauthorized` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Prior Bearer tokens become immediately invalid after a password update or global session revocation.

---

### 3. External URL Redirect & WebSocket Network Confinement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery via Redirects & WebSockets |
| Impact | High |
| Affected File | `server/security.ts:376` |
| Test Scenario | Pass `http://169.254.169.254/latest/meta-data/`, loopback targets (`http://127.0.0.1:8080/`), or an allowed URL redirecting to an internal host into download/WebSocket helpers. |

#### How It Was Fixed
Replaced `fetch(..., { redirect: 'follow' })` with `safeFetchVerifiedExternalUrl` using `redirect: 'manual'` and re-validating every `Location` target against the domain/IP validator, plus checking Wings WebSocket URLs via `validatePteroWebSocketUrl`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Target URL reaches `safeFetchVerifiedExternalUrl` or `validatePteroWebSocketUrl` | Enters URL & DNS resolution validation |
| 2 | Private IP / loopback / metadata address or unsafe redirect hop is inspected in `server/security.ts:376` | Blocked before reading body or opening socket |
| 3 | Throws validation error without touching internal host | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither direct internal targets nor chained HTTP redirects can reach private, loopback, or cloud metadata networks.

---

### 4. GitHub Resource Archive Extraction Limits (Zip Slip & Zip Bomb)
#### Summary
| Field | Value |
|---|---|
| Issue Type | Archive Path Traversal & Unbounded Decompression |
| Impact | High |
| Affected File | `server/fivemResourcesZip.ts:29` |
| Test Scenario | Inspect an archive containing entries such as `repo-main/../../etc/passwd` or exceeding `600` files / `120 MB` decompressed content. |

#### How It Was Fixed
Validated every relative entry path inside `sanitizeSafeInnerEntryPath` (rejecting `..`, backslashes, and null bytes) and stopped extraction if entry counts or cumulative decompressed byte limits are exceeded.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Archive entry arrives in `server/fivemResourcesZip.ts:88` | Checked against `MAX_ENTRIES_PER_RESOURCE` & size cap |
| 2 | Relative path reaches `sanitizeSafeInnerEntryPath` (`server/fivemResourcesZip.ts:29`) | Entry with `..` or `\` returns `null` and is skipped |
| 3 | Safe normalized path stays inside `/resources/...` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Archive imports cannot escape the resource target folder or exhaust server memory/disk.

---

### 5. Gateway Key Origin-to-Domain Enforcement & Safe External Hrefs
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Key Abuse & Scriptable URI Injection |
| Impact | Medium |
| Affected File | `server.ts:438` and `src/utils/safeUrl.ts:5` |
| Test Scenario | Send a request to `/api/nexus/v1/stats` using a key bound to `https://client.example` with header `Origin: https://evil.example`, and pass `javascript:alert(1)` to `safeExternalHref`. |

#### How It Was Fixed
Added `enforceIntegrationOriginBinding` in `server.ts` to verify that any supplied `Origin` matches the key's `allowedOrigin`, and introduced `safeExternalHref` on frontend components so non-HTTP(S) links are omitted.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `Origin: https://evil.example` arrives at `/api/nexus/v1/stats` | `enforceIntegrationOriginBinding` compares origin to `auth.allowedOrigin` -> `403 Forbidden` |
| 2 | `javascript:alert(1)` is passed to `safeExternalHref` (`src/utils/safeUrl.ts:5`) | Protocol check rejects `javascript:` and returns `undefined` |
| 3 | Unauthorized origin is denied and unsafe anchor is never rendered | **Handled Safely** |

#### Conclusion
**Fix Verified** - Domain-scoped API keys reject cross-origin spoofing and external anchors only permit safe `http:`/`https:` targets.
