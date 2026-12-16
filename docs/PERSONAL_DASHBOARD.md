# Personal dashboard

`personal.html` is the owner's calendar, task list, journal and photo space. Its
footer link is **Personal login**. It uses the existing Supabase owner account
and email code delivery; it does not create public accounts. Personal sign-in
sessions use session storage separately from the document administration page.

The owner creates a separate journal passphrase in the browser on first use.
The deployed journal is left empty; no developer-chosen key or passphrase is
created. Losing this passphrase loses access to encrypted content. There is no
journal passphrase recovery or rotation screen in this first version.

`personal-crypto.js` uses Web Crypto AES-256-GCM with random 96-bit nonces and
additional authenticated data binding each encrypted record/file to its owner,
vault and entry ID. A random master key is wrapped with a key derived using
PBKDF2-SHA256 (600,000 iterations, random 128-bit salt). The imported master key
is nonextractable and kept in memory. Passphrases are never sent to Supabase.
Titles, text, dates, moods, task status, original photo names and photo digests
are encrypted. The provider still sees account IDs, random IDs, timestamps,
file sizes, and network metadata. This does not promise absolute privacy or
protection from a compromised device or malicious site code.

Apply `supabase/migrations/202612150001_personal_vault.sql`. The three tables
and private `personal-vault` bucket require both the existing owner role and
matching `auth.uid()`. The key wrapper cannot be replaced through the client.
Entry updates use a timestamp condition to avoid overwriting another window's
edit. Durable cleanup records cover deletions and abandoned photo uploads.

A journal locks after 15 minutes without interaction, on page navigation, or
when another personal-dashboard tab locks/signs out. Lock clears the decrypted
entry list, form fields, image blobs, and in-memory key. Requests aborted by
locking cannot restore private UI afterward. The page stays on the canonical
origin, does not use the Google translation proxy, and has a restrictive CSP.

Free Supabase currently includes 500 MB database storage, 1 GB file storage
shared with the document library, and 5 GB egress. Inactive free projects may be
paused. There is no Google Drive integration or automatic backup/export in
this version. Keep original photos and independent copies of important work.
A private Drive storage integration would require OAuth, not a public share
link; it should retain encryption before uploading.

Verify with:

- `node --test tests/personal-crypto.test.cjs tests/language-switch.test.cjs`
- `TEST_POSTGRES_CONTAINER=your_disposable_postgres python tests/personal-security.py`
- `python tests/personal-ui.py` against the local static server at port 8768
- `python tests/site-ui.py`

Never target production with the disposable-database test and never put
journal exports, credentials, tokens or personal files in the public repository.

## Writing modes and formatting

The entry editor has Task, Lab notebook, Thoughts (the existing `journal` type),
and Photo memory modes. Lab records add encrypted reference/sample, objective,
and results/next-step fields. The same encrypted payload stores optional rich
text as a versioned, bounded document containing only paragraphs, text marks,
and ordered/bulleted lists. No HTML is stored or rendered from entry data.
Plain `body` text remains available for search and old notes open without a
conversion until the owner saves an edit. No database or key migration is needed.

`personal-editor.js` uses native browser editing for list continuation and
indentation. Its toolbar supports bold/italic, decimal/alphabetic/Roman
numbering, starting numbers and nested lists. Paste accepts plain text. Rendering
uses text nodes and a small tag whitelist. Closing or locking replaces the
editing host and clears selection references, preventing native undo from
restoring the previous entry into a new editor. Tests cover real key presses,
encrypted round trips, legacy notes, paste safety, mode changes and lock/undo.

Run `node --test tests/personal-editor.test.cjs` and
`python tests/personal-notebook-ui.py` for the writing-mode checks.
