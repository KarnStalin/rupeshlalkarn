# Research Document Library

Public catalog: https://rlk.com.np/documents.html

Owner dashboard: https://rlk.com.np/document-admin.html

The portfolio stays on GitHub Pages. Original PDFs stay in the private
`research-documents` bucket in Supabase project `zfsksanbgtsqwghutkcy`.
The public repository must never contain document PDFs, admin credentials,
Resend keys, Vault values or actual reader links.

## Using the library

1. A visitor selects **Request access** and supplies a name, email and purpose.
   Affiliation is optional. No reader account or email verification is required.
2. A notification email is sent to the owner at `rlkarn300@gmail.com`.
3. The owner signs into the dashboard using an email verification code, chooses
   1 hour, 24 hours, 7 days or 30 days, and selects **Approve & email**.
4. The reader receives a private link that opens the custom reading room until
   the chosen expiry. No extra code is needed. **Extend & email** creates a new
   access period; **Send new link** preserves the current expiry and replaces
   the old link. **Revoke access** blocks subsequent content requests.
5. The dashboard can upload private PDFs (50 MiB maximum) and add public catalog
   entries. A PDF must exist before approval. Public descriptions should contain
   scope and methods, keeping unpublished numerical results in the private PDF.

Historical requests from the account-based flow are preserved. They can be
approved from the new dashboard. Historical approvals need a new emailed link.

## Deployment

Apply migrations once, in order:

- `202612140001_document_library.sql`: original catalog, owner and private storage.
- `202612140002_document_file_limit.sql`: 50 MiB file limit.
- `202612140003_guest_reading.sql`: guest requests, grants and encrypted mail queue;
  imports existing requests without sending historical emails and retires old RPCs.
- `202612140004_reading_mail_schedule.sql`: two-minute queue retry using pg_cron,
  pg_net and a worker credential in Supabase Vault.

Do not rerun creation migrations on an existing project or delete its tables to
resolve an “already exists” error. Use targeted migrations and retain private files.

Deploy both Edge Functions with platform JWT verification disabled. Each function
performs its own authorization, supporting newer Auth signing keys:

```sh
supabase functions deploy library-workflow --remote=zfsksanbgtsqwghutkcy --no-verify-jwt --use-api --yes
supabase functions deploy document-access --remote=zfsksanbgtsqwghutkcy --no-verify-jwt --use-api --yes
```

Save server settings through **Edge Functions → Secrets**, never in the client:

| Name | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Resend sending key restricted to the verified domain |
| `LIBRARY_OWNER_EMAIL` | Owner request-notification address |
| `LIBRARY_LINK_KEY` | Random 32-byte AES key, encoded as 64 lowercase hex characters |
| `LIBRARY_RATE_SALT` | Random server-only value for hashing request IPs |
| `LIBRARY_MAIL_WORKER_TOKEN` | Random credential for the scheduled delivery worker |

Store the same worker token in Vault with the name
`rlk_library_mail_worker_token` before enabling the scheduled job. The cron SQL
contains only the Vault secret name. Never commit its value. Preserve the link
encryption key while queued messages exist, or reissue affected approvals.

Supabase supplies its own project URL and service-role key to Edge Functions.
Only the URL and **publishable** key belong in `document-library-config.js`.

Owner email-code sign-in uses Supabase Auth with the separate Resend SMTP key;
see [SMTP setup](SMTP_SETUP.md). Only a verified owner user registered in
`library_owners` receives owner rights. Requesters never receive those rights.

## Email delivery

Request submissions and approvals queue an encrypted message transactionally.
Delivery is attempted immediately, then retried by the scheduled worker up to
five times with backoff. Each message has a stable Resend idempotency key.
Successful delivery clears the encrypted payload; the owner dashboard records
when the provider accepted an approval email. **Retry email** resets failed
approval jobs. Provider acceptance is not proof of inbox delivery; use Resend’s
email logs to investigate delivery or a recipient’s spam folder.

Duplicate pending or active requests do not send another owner email. Anonymous
requests are limited per hashed IP and globally; only owners can read request
records. The submitted email is unverified: confirm it independently if a
particular recipient’s identity matters.

## Reading boundaries

- Requests, administration and reading stay in English on `rlk.com.np`, without
  passing private forms or links through Google Translate.
- Reading links contain a random 256-bit capability in the URL fragment. The
  reader removes the fragment from the address bar and keeps the capability in
  tab session storage. The database stores only its SHA-256 hash; an unsent
  email’s link is encrypted at rest in the queue.
- Every manifest and PDF range request checks approval, expiry and revocation.
  Browser responses use `no-store`. The open reader checks again every 30
  seconds and clears its canvas and accessible text on expiry or revocation.
- PDF.js and its workers, fonts and decoders are self-hosted. Documents are
  rendered as continuously scrolling canvas pages with zoom and a full-screen
  option. Only nearby pages keep rendered canvases in memory. There is no native PDF
  toolbar, print button or download button. Printed website output hides pages.
- The reader’s search icon (or Ctrl/Cmd+F) finds words and phrases across the
  document, highlights matches and navigates between them. Search text and its
  index stay in tab memory, are never sent to an external search service, and
  are cleared when access expires or is revoked. Search requires PDF text;
  image-only scans need OCR before upload to make their contents searchable.
- This is access control, **not DRM**. Valid links can be forwarded; an authorized
  reader can use browser tools, screenshots or other means to retain a copy.
  Removing buttons cannot prevent all downloading or copying. Already received
  bytes or saved copies cannot be recalled.
- The legacy `document-access` raw-file endpoint is now owner-only. No private
  storage path or signed storage URL is exposed by the reader manifest.

## Checks

Run Node tests in `tests/*.test.cjs`, the isolated PostgreSQL security test, and
browser tests `document-library-ui.py` and `document-reader-ui.py`. Use a disposable
Postgres container for SQL tests, never a production database. Browser tests use
mock API responses and generated test PDFs. Live checks should use temporary,
revocable grants and only authorized test recipient addresses.
