# Activate the Research Document Library

The website interface is ready. Protected document access requires your own
Supabase project and the setup below. Until connected, the public catalog's
Request access links open an email request; the owner dashboard accepts no uploads.

## Your project

- Dashboard: https://supabase.com/dashboard/project/zfsksanbgtsqwghutkcy
- Project URL: `https://zfsksanbgtsqwghutkcy.supabase.co`
- Project reference: `zfsksanbgtsqwghutkcy`

The URL and publishable key are saved in the website configuration. The key has
been verified against the project's public Auth settings. Both seeded catalog
entries and the owner-check function are present, confirming the database setup
has been applied. The `document-access` function is deployed, its missing/invalid
sign-in checks return 401, and live checks confirm that the bucket is private and
readers cannot approve themselves. The site URL is `https://rlk.com.np` and OTP
expiry is 10 minutes. Custom Resend SMTP and both email-code templates are
configured, the selected owner email is verified and registered, and the original
master’s thesis is held in private storage. The website is enabled with
`enabled: true`. Public catalog descriptions remain separate from private PDFs.

The official Supabase CLI has been authorized for this setup. Its administrative
credential is stored outside the repository and must never be committed. The
CLI is being used only for project `zfsksanbgtsqwghutkcy`.

## 1. Create the project

1. Create an account at https://supabase.com/dashboard and create a project.
2. Choose a region and a strong database password. Save that password privately.
3. Open the project's Connect dialog or Settings → Data API for its Project URL.
4. Open Settings → API Keys and copy the **publishable** key. The legacy `anon`
   key also works. These two public client settings can be shared to configure
   `document-library-config.js`.

**Never share a database password, personal access token, secret key, or
service-role key in chat or put one in the GitHub repository.** Do not upload
the thesis/report PDFs into this repository, including old branches or commits.

## 2. Create the database and private bucket

In the Supabase SQL Editor, run the complete contents of:

`supabase/migrations/202612140001_document_library.sql`

Then run `supabase/migrations/202612140002_document_file_limit.sql` to apply the
50 MiB private-file allowance used by this library.

Your SQL Editor: https://supabase.com/dashboard/project/zfsksanbgtsqwghutkcy/sql/new

Prepared SQL: https://github.com/KarnStalin/rupeshlalkarn/blob/main/supabase/migrations/202612140001_document_library.sql

Run it **once on a new project**. It creates the catalog, request permissions,
private file records and a **private** `research-documents` Storage bucket.
It does not create an owner automatically. Public catalog descriptions contain
scope and methods, without unpublished numerical results.

If a second run reports `relation "library_owners" already exists`, stop rerunning
the migration. It normally means the first run already created the tables. Do
not delete the existing tables; check the catalog and functions before proceeding.

## 3. Configure email verification

In Authentication:

- Enable the Email provider and email confirmation. Keep anonymous sign-ins off.
- Set the Site URL to `https://rlk.com.np`.
- Configure **custom SMTP first**. On this project's free plan, Supabase
  explicitly blocks changing verification-email templates while using its
  default email provider. The built-in provider also restricts recipients and
  is not a production email service. Follow [Resend setup](SMTP_SETUP.md).
- After SMTP is connected, set both the **Magic Link** and **Confirm signup**
  templates to include `{{ .Token }}`. The first sign-in can use the signup
  template. For example: “Your Research Document Library verification code is
  {{ .Token }}. If you did not request this, ignore this email.” The code expires
  in 10 minutes; the site's code field accepts 6–10 digits.
- Review email rate limits before opening requests to the public. Supabase
  projects and your chosen mail provider have their own limits and pricing;
  a free Supabase project alone does not guarantee public email delivery.

Supabase documentation:
https://supabase.com/docs/guides/auth/auth-email-templates
https://supabase.com/docs/guides/auth/auth-smtp

## 4. Deploy the document access function

Deploy `supabase/functions/document-access/index.ts` as an Edge Function named
**document-access**. In the dashboard:

1. Open Edge Functions → Deploy a new function → Via Editor.
2. Name it `document-access` and replace the template with the entire prepared
   `supabase/functions/document-access/index.ts` file.
3. Deploy it. In its settings, disable platform JWT verification for this
   function. The function itself verifies the supplied bearer token with Auth;
   this is required for the newer asymmetric signing keys as well.

Your Edge Functions: https://supabase.com/dashboard/project/zfsksanbgtsqwghutkcy/functions

Prepared function: https://github.com/KarnStalin/rupeshlalkarn/blob/main/supabase/functions/document-access/index.ts

Alternatively, use the CLI:

```sh
supabase login
supabase functions deploy document-access --remote=zfsksanbgtsqwghutkcy --use-api --no-verify-jwt --yes
```

The function deliberately performs its own token verification with Supabase
Auth. It does not trust decoded JWT claims or a caller-supplied email/user ID.
The project supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and
`SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically. Keep these values
on the server. The default allowed website origin is `https://rlk.com.np`.

## 5. Connect the website

Set only the following public settings in `document-library-config.js`:

```js
window.RLK_DOCUMENT_LIBRARY = Object.freeze({
  enabled: true,
  supabaseUrl: 'https://zfsksanbgtsqwghutkcy.supabase.co',
  publishableKey: 'YOUR_PUBLISHABLE_KEY'
});
```

After the database migration, access function and email verification/delivery
settings are ready, set `enabled: true` and publish that change. Then open
`https://rlk.com.np/document-admin.html` and verify the email you want to use as
owner. Before granting owner rights, the page
will correctly say that this account does not have owner access.

## 6. Grant your verified account owner rights

In the SQL Editor, replace `YOUR_OWNER_EMAIL` below with the email you just
verified, and run:

```sql
insert into public.library_owners(user_id)
select id from auth.users
where lower(email) = lower('YOUR_OWNER_EMAIL')
  and email_confirmed_at is not null
on conflict do nothing;
```

Check that exactly your intended account is an owner:

```sql
select u.email from public.library_owners o
join auth.users u on u.id = o.user_id;
```

Return to the owner page and choose Refresh access. Do not grant owner rights
to readers. Hiding the owner-page URL is not an access-control mechanism;
database policies protect it even if its address is known.

## 7. Upload and approve

1. Upload each PDF through **Upload privately** in the owner dashboard. PDF
   files are limited to 50 MB. A file must exist before access can be approved.
2. Visitors verify their email, choose a document, and submit name, affiliation
   and purpose. Only that reader and the owner can read the request.
3. Review requests in the owner dashboard. Choose 1 hour, 24 hours, 7 days or
   30 days, then Approve access. Decline or Revoke access are also available.
4. Readers return to the library with the same verified email to check access.
   There is **no automatic approval-notification email** in this version.
   The dashboard's Notify reader by email link opens your mail application
   with the public library link; send it only when you choose.
5. Add other reports through **Add a report**. Only the title, year, category
   and scope/methods description are public. Upload the PDF separately.

## Access boundaries

- Library and owner sign-in stay on the original `rlk.com.np` domain. These
  routes are not sent through Google Translate, even when the public portfolio
  is being read in Nepali or Spanish.

- Readers cannot approve requests, change expiry, list other readers, obtain
  private file records, upload files, or read the private Storage bucket.
- The server checks the authenticated reader, approval and expiry for every
  opening. Signed file links last at most **60 seconds**, capped by the
  remaining access period. A previously issued link may work for that small
  interval after revocation. Do not describe revocation as erasing a file
  already open, cached or saved.
- The browser retains the access token only in tab session storage, does not
  persist refresh tokens, and asks the reader to sign in again after expiry.
- Approved readers can save or photograph a document. This is access control,
  not DRM. Never share a document whose distribution is not authorized.
- PDFs uploaded to GitHub in the past are not made private by this system.

## Final activation checks

Use two separate verified reader accounts and the owner account. Confirm that
a reader sees only their own requests, cannot call owner RPCs, and cannot use
a direct Storage URL. Approve a short access period, open the document, revoke
it and check that further openings fail. Confirm that existing signed links
expire within 60 seconds and that the bucket remains marked Private.

The project-specific setup above has now been completed. For a new deployment,
keep the client disabled until its backend and owner verification are ready.
The public portfolio stays on GitHub Pages; PDFs remain in private Supabase Storage.
