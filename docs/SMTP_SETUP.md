# Send library verification emails with Resend

The sending domain, custom SMTP, both email-code templates and verified owner
registration are configured for this project. The steps below are retained as
a reference. No paid GitHub plan is required. Resend offers a free plan; review
its current limits when signing up.

## First: create the sender

1. Create your own Resend account at https://resend.com/signup.
2. Open **Domains → Add domain** and enter `rlk.com.np`.
3. Resend shows DNS records for sending verification. This domain currently uses
   Cloudflare nameservers (`clarissa.ns.cloudflare.com` and
   `agustin.ns.cloudflare.com`). Open your Cloudflare account, select
   `rlk.com.np`, and add **only the records Resend supplies** in DNS → Records.
   Copy the record type, name, value and priority exactly; don't invent DKIM or
   SPF values and don't delete existing records. Mail-related CNAME records
   should be DNS only. If any existing record conflicts, review it before
   changing it. Resend's sending subdomain records should not replace unrelated
   incoming-mail records or the website's CNAME/A records.
4. Choose **Verify** in Resend and wait for the sending domain to be verified.
   These DNS record values are public and can be shared for help. Passwords
   and API keys must remain private.

## Then: connect SMTP in Supabase

Create a Resend API key with sending permission for the verified domain. Enter
it directly in your Supabase dashboard's SMTP password field, not in chat or
GitHub:

https://supabase.com/dashboard/project/zfsksanbgtsqwghutkcy/auth/smtp

Enable custom SMTP and use:

| Setting | Value |
| --- | --- |
| Sender email | `library@rlk.com.np` (after the domain is verified) |
| Sender name | `Rupesh Lal Karn` |
| SMTP host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | Your Resend API key, entered privately in Supabase |

Save the settings. These credentials belong on Supabase's server, not in
`document-library-config.js`. Only the publishable key belongs in that file.

## Final activation

After SMTP is connected, the authorized Supabase connection can finish the
email-code templates, verify the selected owner email, register that account
as the owner, and check access before enabling the website's sign-in flow.
The templates need `{{ .Token }}` in both Magic Link and Confirm signup.
Never grant owner access to an unverified address.

For any future deployment, keep sign-in disabled until these steps are complete.
This project has completed owner verification and now uses its live sign-in flow.

Official instructions: https://resend.com/docs/send-with-supabase-smtp

## Automatic request and approval emails

These emails use the Resend API separately from Supabase Auth SMTP. In
[Resend API Keys](https://resend.com/api-keys), create **Library Notifications**
with **Sending access** restricted to `rlk.com.np`. Copy the full key when it is
created and save it directly as `RESEND_API_KEY` in Supabase → Edge Functions →
Secrets. The full key cannot be revealed later; create a replacement if lost.
If a key is exposed, delete it in Resend and replace the saved Supabase secret.
Keep the separate **Supabase Document Library** SMTP key active.

The automated sender is `Rupesh Lal Karn <library@rlk.com.np>`.
