# Accounts and personal data: how they are protected

This page explains, in plain language, how PCBB lets a member of the public create an account, how it makes sure the person is real, and how it protects the personal data (PII) it then holds. It is written so you can lift parts of it into the Network Security report.

All people in the system are fake. The protection is real, so it can be demonstrated and attacked in the lab.

## What counts as personal data here

| Data | Why it is sensitive | How PCBB stores it |
| --- | --- | --- |
| CNIC number | Identifies one person for life. Used for fraud if leaked | Encrypted, plus a keyed fingerprint for lookups |
| Phone, address, father's name, date of birth | Enough to impersonate or locate someone | Encrypted |
| Password | Opens the account | Never stored. Only a bcrypt hash |
| Recovery code, staff reset code | Opens the account | Never stored. Only a keyed fingerprint |
| Name, city, gender, blood group | Low risk on their own. Staff search and count by them | Readable |
| Donations, haemoglobin | Health data | Readable, but tied only to a record whose identifiers are encrypted |

Deciding this table first is called **data classification**. It is why not everything is encrypted: staff must be able to search by name and count donors by blood group, and encrypted text cannot be searched.

## Creating an account

```
Browser                    API                              Fake NADRA
   │  CNIC + date of birth  │                                    │
   │  + card issue date     │                                    │
   │  + email, password ──▶ │ 1. shape and password checks       │
   │                        │ 2. too many failed tries for       │
   │                        │    this CNIC?  yes ─▶ refuse (429) │
   │                        │ 3. "do these three belong          │
   │                        │     together?" ──────────────────▶ │
   │                        │ ◀──────── yes + name, or no ────── │
   │ ◀── one general "could │    no ─▶ count the failure         │
   │     not verify" (422)  │                                    │
   │                        │ 4. CNIC already has an account?    │
   │ ◀── "already exists"   │    yes ─▶ refuse (409)             │
   │                        │ 5. save account + donor record     │
   │ ◀── signed in, and the │    in one transaction              │
   │     recovery code once │ 6. write the audit log             │
```

The rules behind it:

1. **A fake person cannot register.** The account is only made when the ID service confirms the CNIC, the date of birth and the card's issue date together, and the record is `ACTIVE`. A CNIC that does not exist, a wrong date, a blocked card and a deceased person all end the same way.
2. **One person, one account.** The database has a *unique* rule on the CNIC fingerprint. Even two requests arriving in the same millisecond cannot both succeed. A test proves it (`gives one account when two requests for the same CNIC arrive together`).
3. **The form cannot choose the name or the role.** Name, father's name and address come from the ID service. The role is always `DONOR`. Extra fields sent by an attacker are ignored.
4. **The API gives nothing away.** A failed check gets one general message, so an attacker cannot learn which of the three details was wrong. "This CNIC already has an account" is only said after the card details were proven, so the form cannot be used to find out who is registered. The person's details are never sent back by this route.
5. **Knowing a CNIC number is not enough.** Numbers leak. The date of birth and issue date are a second and third thing the caller must know. This is called knowledge-based verification. It is weaker than a fingerprint scan or a code sent to a registered phone, which a real system would add. The limits below make up for part of that.

## Limits on guessing

| Limit | Value | Stops |
| --- | --- | --- |
| Sign-in attempts per internet address | 10 in 15 minutes | Password guessing from one computer |
| Registration and recovery attempts per internet address | 10 in 15 minutes each | Hammering the ID check from one computer |
| Failed identity checks per CNIC | 5 in one hour, counted in the database | Guessing one person's dates from many computers at once |

The per-CNIC limit has a price: someone could block a person for an hour on purpose by typing wrong details for their CNIC. Every lockout has this trade-off. An hour's delay is a small harm next to a stolen account. It is a good point to discuss in the report.

## Passwords

- At least 10 characters, with a letter and a number. Long beats complicated: NIST's advice (SP 800-63B) prefers length and a block list of known passwords over forced symbols. PCBB keeps one small extra rule, a letter and a number, because all-digit passwords such as phone numbers are common.
- Refused if it is a well-known password (`password123`, `pakistan123`...) or contains the person's name, email or CNIC.
- Stored as a **bcrypt** hash with cost 12. bcrypt is slow on purpose, so a stolen database cannot be cracked quickly. Each hash has its own random salt, so equal passwords give different hashes.
- Wrong email and wrong password give the same answer in the same time, so the sign-in form does not reveal which emails exist.

## Getting back in

There is no email or SMS in this system, so a reset link cannot be sent. Instead:

| Problem | The person must give | Result |
| --- | --- | --- |
| Forgot password | Card details (checked with the ID service again) **and** the recovery code | New password. All devices signed out. A new recovery code replaces the used one |
| Forgot password and lost the recovery code | Visit the blood bank. Staff check the CNIC card, then issue a one-time code (valid 15 minutes, one use). The person types it with their card details | Same as above. The audit log records which staff member issued the code |
| Forgot login ID | Card details **and** the password | The login email is shown |
| Wants a different login ID | Signed in, plus the current password | Login email changed |

Points worth noting for the report:

- **Something you know plus something you have.** Card details alone never reset a password. A second secret is always needed.
- **Codes are single use and never stored.** The database holds a keyed fingerprint of each code, tied to the account. A stolen database does not contain usable codes.
- **Old sessions die.** Each account has a counter (`tokenVersion`) that is copied into the login token. Changing the password raises the counter, so every older token stops working at once.
- **Staff never see or set a password.** They can only hand over a short-lived code, and only to someone whose card they checked.
- **Same message for every failure**, and failures count against the per-CNIC limit.

## Encryption of personal data in the database

Two tools, in `app/api/src/lib/pii.ts`:

**Encryption (AES-256-GCM)** for values that must be read back. Each value gets a fresh random start value (IV), so encrypting the same CNIC twice gives two different texts. GCM also detects tampering: change one character and decryption fails instead of returning something else. Each value is bound to its column name, so a value copied into another column will not decrypt.

**Keyed fingerprint (HMAC-SHA256)** for finding and comparing. Encrypted text cannot be searched, so the CNIC is stored a second time as a fingerprint. The same CNIC always gives the same fingerprint, which lets the database find a person and enforce "unique". A plain hash would not be safe here: there are few enough CNICs that an attacker could hash them all and match. With a secret key that is not possible.

What a stolen copy of the `Donor` table looks like:

```
fullName    | Sana Malik
city        | Lahore
bloodGroup  | O+
cnicHash    | 8cd0bb3fd2934949a1c5…          (cannot be reversed)
cnicEnc     | v1.vQRy_H-CcJZF3g2O.Y8zHvBb…   (needs the key)
phoneEnc    | v1.k2LmQ0aa1PpRt7xN.9fGh2…     (needs the key)
addressEnc  | v1.Zbayf8i8nhMTSMz-.25_87wQ…   (needs the key)
```

The two keys (`PII_ENCRYPTION_KEY`, `PII_INDEX_KEY`) live in environment variables on the server, with a copy in AWS Parameter Store. They are never in the database and never in GitHub. So an attacker who gets the database through SQL injection, a leaked backup or a stolen disk gets names and cities, not identities. An attacker who takes over the API process itself still gets everything, because the API must be able to decrypt. Encryption at rest protects stored data, not a compromised application.

Consequences you can show in a demo:

- Searching the donor list by a full CNIC works (fingerprint match). Searching by part of a CNIC finds nothing.
- The nightly backup file contains the same scrambled text. `zcat backup.sql.gz | grep 35202` finds no CNIC.
- Lose the keys and the encrypted columns are gone for good. That is why they are copied to Parameter Store.

## Showing less on screen (data minimisation)

| Who | List of donors | One donor's record |
| --- | --- | --- |
| Blood bank staff, admin | Name, group, city, masked CNIC `35202-*******-1` | Everything. Each view is written to the audit log |
| Lab technician, auditor | The same | Masked CNIC and phone, no address, father's name or date of birth |
| Donor | Not allowed | Only their own record |
| Hospital staff | Not allowed | Not allowed |

## The audit log

Every registration, refused registration, failed identity check, lockout, password reset, login ID change, staff-issued code and record view is logged with the time, the account and the visitor's address. The log never contains a full CNIC, a password or a code. Failed checks carry a masked CNIC and a short piece of the fingerprint, which is enough to see that many attempts hit the same person.

## Threats and what answers them

| Threat | Answer |
| --- | --- |
| Registering as a person who does not exist | ID service check on three card details |
| Registering twice to get two identities | Unique CNIC fingerprint in the database |
| Registering as someone else using a leaked CNIC number | Date of birth and issue date also needed. Per-CNIC and per-address limits. A real system would add biometrics or a phone code |
| Finding out who is registered | General error messages. "Already registered" only after proof |
| Guessing passwords | bcrypt, rate limit, password rules |
| Taking over an account through "forgot password" | Two secrets needed, single-use codes, limits, sessions ended, everything logged |
| Staff misusing reset power | Staff cannot set passwords. Code issue is logged with their name |
| Stolen database or backup | Sensitive columns encrypted, passwords and codes hashed, keys kept elsewhere |
| SQL injection | Prisma sends user input as data, never as SQL. Tested |
| Stolen login cookie | HttpOnly, HTTPS-only, SameSite cookie. Password change ends it. Sensitive changes ask for the password again |
| Curious insider browsing records | Masked lists, role-based detail, every full view logged |
| Listening on the network | HTTPS with HSTS (Caddy). The database and ID service are on private networks |

## Where the code is

| Topic | File |
| --- | --- |
| Encryption, fingerprints, masking | `app/api/src/lib/pii.ts`, keys in `app/api/src/lib/keys.ts` |
| Password rules, recovery and reset codes | `app/api/src/lib/credentials.ts` |
| Identity check and per-CNIC limit | `app/api/src/lib/identity.ts`, `app/api/src/lib/throttle.ts` |
| Register, reset password, find login ID | `app/api/src/routes/auth.ts` |
| Change password, login ID, recovery code | `app/api/src/routes/account.ts` |
| Donor records, donations, staff reset code | `app/api/src/routes/donors.ts` |
| Sessions and `tokenVersion` | `app/api/src/middleware/auth.ts` |
| Encrypting data left by the older version | `app/api/src/prepare-db.ts` |
| The ID service and its 500 fake people | `services/fake-nadra/` |
| Tests for all of the above | `app/api/src/accounts.test.ts` |

## What a real system would add

Honest limits of this coursework version, useful for a "future work" section:

- A code sent to the phone number registered with NADRA, or a fingerprint check, instead of card dates alone.
- Email or SMS notices when the password or login ID changes.
- A key management service (AWS KMS) holding the keys, with key rotation.
- A second factor at sign-in for staff accounts.
- A written retention rule: how long records of people who stop donating are kept.

## Open sign-up (the live demo runs this way since 23 December 2026)

The owner asked that a new person is no longer checked with NADRA: anyone
who creates an account is simply added. The site has a setting for this,
`SIGNUP_ID_CHECK`, read by the API when it starts.

| Setting | What happens when someone creates an account |
|---|---|
| `nadra` (the default in the code and in the tests) | Everything above: the CNIC, date of birth and card issue date must match a record at the ID service. |
| `open` (the default of the live deployment, `infra/prod/docker-compose.yml`) | The ID service is not asked. The form also asks for full name, gender and city, and the account is made from what the person typed. |

What stays the same with `open`:

- One CNIC holds one account. The database enforces it.
- CNIC, date of birth, phone and the typed card issue date are stored encrypted.
- "Forgot password" asks for the same three card details. For these people they are compared with what they typed at sign-up, because NADRA has no record of them.
- A CNIC that already has a blood record at PCBB (made by staff, perhaps with donations on it) cannot be claimed by typing its number. For that CNIC the full check with the ID service still applies.
- Sign-up limits per internet address, the password rules and the audit log. The log line says `Open sign-up: details as typed, not checked with the ID service`.
- "Continue with Google" follows the same setting.

What is given up, and should be said in a report: PCBB can no longer say
that a person is who they claim to be. Such an account shows "Not verified"
in My account and in the staff's donor list. Anyone can sign up under any
name with any well-formed CNIC that is not in use yet, so a real person's
number could be taken before they arrive. With `open`, people who are not
verified may post appeals too, which the strict setting does not allow.

To go back to the strict way on the live server: add the line
`SIGNUP_ID_CHECK=nadra` to `/opt/pcbb/.env` on the server and run the deploy
again. Accounts made in the meantime keep working and stay "Not verified".

Code: `identityForSignUp` in `app/api/src/lib/identity.ts`, tests in
`app/api/src/openSignUp.test.ts`, form fields in
`app/web/src/components/TypedPerson.tsx`.
