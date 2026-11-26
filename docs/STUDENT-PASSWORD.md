# Student password and account recovery

After deployment, newly created Hotmart student accounts start with the owner-requested temporary
password `loja1234`. The account and its salted password hash are created in the purchase transaction.
Students must choose a different personal password at `/primeiro-acesso` before opening any member
area. The shared password is less secure than an individual password: anyone who knows the purchase
email and the shared password can try to claim an account before the student does.

The worker also sends the existing one-time password-creation link to the purchase email. It remains
an alternative to the temporary login and expires after 24 hours for new invitations. The login
page still issues one-hour recovery links. Choosing a personal password removes default-password eligibility. Completing the
temporary-login flow also revokes outstanding password reset links and other sessions.

Migration `0088_new-student-default-password` adds a server-only eligibility flag defaulting to false.
It does not reset or opt in any existing account. Repeated purchases preserve existing credentials
and access. Historical imports retain the passwordless self-service flow and can receive an invitation when a
new purchase unlocks access for the same email. Manually created accounts retain the administrator's
chosen access method. Staff never qualify for the shared login.

The administrative student recovery action disables the current password and revokes sessions and
existing recovery links. Ask the student to request a fresh link from the login page. Admin promotion
similarly requires a fresh recovery link, including when the previous password was personal. Save any
email correction before promoting the account. Existing admins who keep their role keep their
personal credentials.

When a student with an active account and a verified email cannot receive the recovery email,
an administrator can generate a random temporary password on the account page. Issuing it replaces
the previous credential and revokes all sessions and outstanding password reset links. The
administrator can copy it from the confirmation result and share it privately after confirming the
student's identity. The student must choose a personal password before opening the member area.

## Rollout

Deploy the new application and worker together. The normal startup applies migration `0088` before
serving traffic. Confirm a real new purchase requires a password change, the email alternative still
works, and existing accounts keep their credentials. Do not run a bulk password reset.

### Historical shared-password retirement

The retirement of old shared credentials remains in place; only explicitly opted-in new students
qualify for the temporary exception above.

1. Verify that the authentication email sender is configured and that students receive recovery
   emails. After the first-access migration, verify that the worker sends the invitation for a new
   test purchase. Point students to the login page's recovery link if their invitation expires.
2. Stop old web and worker instances before switching traffic to the new release. Old versions can
   still accept or create the shared credential.
3. Run the normal production startup. Migration `0077_credential-security-and-delivery-review`
   marks pre-existing accounts for review, and the migrator checks the actual salted password hashes
   before the web server starts. It invalidates matching credentials, sessions and reset links,
   including for accounts already promoted to staff. It keeps unrelated credentials, active sessions,
   purchases and roles. Reviewed accounts are checkpointed so restarts can resume a partial run.

The optional maintenance command previews only counts and applies the same operation with `--apply`.
Run it after the schema migration if previewing or applying manually in a coordinated rollout.

```bash
bun --env-file=.env.local scripts/set-student-password.ts
bun --env-file=.env.local scripts/set-student-password.ts --apply
```

The standalone runtime includes the equivalent `node set-student-password.mjs` command. The scan
can identify accounts whose stored password still matches the retired credential. A password already
replaced before the rollout carries no evidence of who changed it. Review any suspected prior account
takeover separately.
