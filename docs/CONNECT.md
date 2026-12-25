# Connect Souqak to other services

**First draft, 25 December 2026. Every section is "draft: check against the code at C5".** C5 is the last check of the build plan.

This page is for the person who brings the keys. For each service it says what it does, where the key comes from, which settings to fill, how to test it and which costs to look up. No account was opened and no real service was called to write it.

## How to read this page

- **Facts with a link** were read on that official page on 25 December 2026. Prices and menus change, so open the link again before you decide.
- **Not tried** means nobody has run it with Souqak yet, even when a page or the code says it works.
- **Source not found** means no official page could be opened that says it.
- Company names are candidates. Nothing here is a decision to buy.

## The rules for all settings

1. **Unset means off.** Without a block of settings, that service is off and the app says so. An empty value counts as unset.
2. **All or nothing.** A half-filled block stops the app at the start. The error names the missing setting, never its value.
3. **Server only.** Settings never go to the browser. The map address is the one exception, see [Maps](#10-maps).
4. **Never in chat, code or Git.** Type a key straight into the server's secret store. If a key was ever shown somewhere, make a new one.
5. **Separate keys for test and live.** Start with test keys.

The full list of names is in [`deploy/production/env.example`](../deploy/production/env.example).

## What to bring

| # | Service | Needed to open? | You bring | Ready to use a real company? |
|---|---|---|---|---|
| 1 | [Database](#1-database) | Yes | Owner's address, CA file | Yes, by settings |
| 2 | [Storage](#2-storage) | For pictures and files | Bucket, key, secret | Yes, by settings |
| 3 | [Virus scanner](#3-virus-scanner) | For pictures and files | Nothing to buy, but a place with 3 to 4 GiB of memory | Yes, by settings |
| 4 | [Mail](#4-mail) | For new accounts | SMTP login, own domain | Yes, by settings |
| 5 | [SMS](#5-sms) | No | Company, sender name | No, adapter comes later |
| 6 | [Payment](#6-payment) | For selling | Merchant account, test keys | No, adapter comes later |
| 7 | [Delivery](#7-delivery) | For real parcels | Company account | No, adapter comes later |
| 8 | [Google sign-in](#8-google-sign-in) | No | Client ID and secret | Yes, by settings |
| 9 | [Apple sign-in](#9-apple-sign-in) | No | Paid Apple account, key file | Yes, but the secret expires |
| 10 | [Maps](#10-maps) | No | Tile address with key | Yes, by settings |

"By settings" describes the design. The adapters are being written now, so none was tried with a real company.

"Adapter comes later" means: a developer adds a small piece of code for that company once its test keys exist. No page of the app changes.

## The app itself

*Draft: check against the code at C5.*

| Setting | What goes in |
|---|---|
| `SOUQAK_ORIGIN` | The address people use, such as `https://www.example.com`. It must start with `https://`, except on this computer. No slash at the end |
| `SOUQAK_ADDRESS_HEADER` | The name of the header in which our own proxy writes the visitor's network address. Required with an `https` address. The header must hold exactly one address |
| `SOUQAK_TWO_STEP_KEY` | 64 hexadecimal characters, made by us. It opens the saved two-step sign-in secrets |
| `SOUQAK_CODES_KEY` | 32 random bytes in base64, made by us. It closes the codes that digital products sell. Without it such codes are off |
| `SOUQAK_CODE_DIGITS` | Length of the code in a mail, 8 to 12. Set `8`. Without it a code has 64 characters |
| `SOUQAK_PASSWORD_LENGTH` | Shortest new password, 8 to 64. Without it 12 |

Make the two keys on your own computer, and put them straight into the secret store. The first line is for the two-step key, the second for the codes key:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Keep a safe copy of both, apart from the copies of the database. With another two-step key, people who use two-step sign-in can no longer get in with it. Without the codes key every saved code is lost.

**Test:** open `/api/health`. It answers 200 when the app and its database work, and 503 when they do not.

### Switches that wait for the owner's yes

A key alone does not open everything. These stay closed on every server until the owner decides, each one separately. `1` opens, anything else is closed.

| Setting | What it opens |
|---|---|
| `SOUQAK_REGISTRATION` | New accounts and new passwords. It also needs [mail](#4-mail) |
| `SOUQAK_PUBLIC_STORES` | Store pages with rating, followers, reviews and buyers' photos |
| `SOUQAK_PUBLIC_SALES` | The number sold, and counting visits |
| `SOUQAK_CUSTOMER_LISTS` | A store sees and exports the names and cities of its customers |
| `SOUQAK_INVESTOR_FIGURES` | Investors see the figures of stores that agreed |
| `SOUQAK_RETURN_PHOTOS` | A store sees the buyer's photos of returned goods |
| `SOUQAK_SUPPLIER_PICTURES` | Stores that may ask for quotes see the supplier's pictures |
| `SOUQAK_MESSAGES` | Messages between people and businesses |
| `SOUQAK_SERVICES` | Vendors see marketing companies, models and influencers |
| `SOUQAK_AFFILIATES` | Vendors offer marketers a commission. Nothing is counted or paid yet |
| `SOUQAK_BOOKING` | Vendors ask a model for a time. Nobody confirms it or is told yet |

---

## 1. Database

*Draft: check against the code at C5.*

**What for.** Everything Souqak knows: accounts, stores, products, orders. Without it the app has nothing real to show.

**Where to get it.** Any PostgreSQL 17 server with encryption. See [Supabase](#supabase) or [Google Cloud](#google-cloud) below.

**Settings**

| Setting | Who uses it |
|---|---|
| `SOUQAK_DATABASE_URL` | The website. A limited login, never the owner's |
| `SOUQAK_WORKER_DATABASE_URL` | The background worker |
| `SOUQAK_PAYMENTS_DATABASE_URL` | Payments and refunds only |
| `SOUQAK_OWNER_DATABASE_URL` | Only the command that prepares the database. Never give it to the app or the worker |

The form is:

```text
postgresql://<login>:<password>@<host>:5432/<database>?sslmode=verify-full&sslrootcert=<path of the CA file>
```

- Only parameters that start with `ssl` are allowed after the `?`.
- `sslrootcert` is a path that the running app can read. The CA file must be there before the app starts.
- Signs such as `@`, `/`, `#` or `%` in a password must be URL-encoded. A long password of letters and digits avoids this.

You only bring the owner's address. For the other three you choose the logins and long passwords yourself. The command makes these logins:

```sh
node tools/migrate.mjs --dry-run
node tools/migrate.mjs
```

The first line tries everything and takes it back. The second does it. Tables it changes wait meanwhile, so run it at a quiet time.

**The order at every release.** An old program must not meet the new database, and no program an unfinished one: a migration can also take back a right that an earlier one gave.

1. Stop the app and the worker.
2. Run `node tools/migrate.mjs` to its end.
3. Only when it ended with exit code 0, start the new app and the new worker.

All migrations are one transaction. When its error starts with `Nothing has changed`, the old app and worker may start again. When it says that the work may be saved or not, run it again before anything starts. On your own computer `node tools/start.mjs up` keeps this order by itself.

The owner's login needs the right to create roles and must own the database. It does not need to be a superuser.

**One database server for each system.** Never put the test system and the real one on the same server, not even in two databases. Logins and their rights belong to the [whole server](https://www.postgresql.org/docs/17/database-roles.html), so the test website's login would have all rights of the real website in the real database. With the same login name, preparing one system also changes the password that the other one uses. At Supabase take one project for each system, because [every project has its own server](https://supabase.com/docs/guides/platform/compute-and-disk). In Cloud SQL take one instance for each.

**The first staff member.** In an empty database nobody can approve a store. Register your own account on the site first, which needs mail and the switch `SOUQAK_REGISTRATION`. Then give it the staff rights, from the command line, with the owner's address set:

```sh
node tools/make-staff.mjs <your email> --all
```

**Test**
1. The dry run ends without an error.
2. `/api/health` answers 200.
3. Give it the CA file of another company. The app must refuse to connect. Change it back.

**Costs to look up.** Monthly price of the plan, storage, backups, traffic going out, and a second database server for testing.

---

## 2. Storage

*Draft: check against the code at C5.*

**What for.** Product pictures, documents and files in messages. Storage alone opens nothing: uploads open only when **both** storage and the virus scanner are set, because a file that nobody scanned must not be opened.

**Where to get it.** Any storage that speaks S3 with signature version 4. The two planned ones:

| | Supabase Storage | Google Cloud Storage |
|---|---|---|
| Address | `https://<project-ref>.storage.supabase.co/storage/v1/s3` ([source](https://supabase.com/docs/guides/storage/s3/authentication)) | `https://storage.googleapis.com` ([source](https://docs.cloud.google.com/storage/docs/interoperability)) |
| Region | The project's region | Any value is accepted, the bucket's location is recommended ([source](https://docs.cloud.google.com/storage/docs/authentication/signatures)) |
| Key | Made in the Storage S3 settings ([source](https://supabase.com/docs/guides/storage/s3/authentication)) | An HMAC key of a service account: Cloud Storage, Settings, Interoperability ([source](https://docs.cloud.google.com/storage/docs/authentication/managing-hmackeys)) |
| Watch out | The key opens every bucket of the project and passes all row rules, so it stays on the server ([source](https://supabase.com/docs/guides/storage/s3/authentication)) | Give the service account rights on this one bucket only. It keeps deleted files for 7 days, see below |

**Settings**

| Setting | What goes in |
|---|---|
| `SOUQAK_S3_ENDPOINT` | The address from the table |
| `SOUQAK_S3_REGION` | The region |
| `SOUQAK_S3_BUCKET` | The bucket's name |
| `SOUQAK_S3_KEY` | The access key's ID |
| `SOUQAK_S3_SECRET` | The access key's secret |

**The bucket must be private.** Supabase buckets are [private by default](https://supabase.com/docs/guides/storage/buckets/fundamentals). On Google, switch on [public access prevention](https://docs.cloud.google.com/storage/docs/public-access-prevention). Souqak cannot see whether a bucket is private. Only the test below shows it.

**Deleted files can stay in the bucket.** When a file is deleted, for example an identity paper, Souqak deletes the current copy and nothing else. A storage that keeps older copies still has the paper, and whoever manages the bucket can bring it back. Set this before the first real file:

| Storage | What it keeps | What to set |
|---|---|---|
| Google | Every deleted file for 7 days. This is [on by default](https://docs.cloud.google.com/storage/docs/soft-delete), and an organisation can have another number. With [Object Versioning](https://docs.cloud.google.com/storage/docs/object-versioning) every deleted file stays until somebody removes it | Soft delete to 0. Files deleted before that [stay until their old time ends](https://docs.cloud.google.com/storage/docs/disable-soft-delete). Object Versioning off |
| Supabase | Nothing, a delete is [permanent](https://supabase.com/docs/guides/storage/management/delete-objects). Only a bucket with object versioning keeps earlier versions | Object versioning off |
| Amazon | Nothing, versioning is [off by default](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html). Once it was on, it can only be paused, and deleted files [are not erased](https://docs.aws.amazon.com/AmazonS3/latest/userguide/DeletingObjectVersions.html) | A bucket that never had versioning, or a rule that [removes old versions](https://docs.aws.amazon.com/AmazonS3/latest/userguide/DeletingObjectVersions.html) |

The other side: a file deleted by mistake is then gone for good. If you keep the 7 days, do not promise people that a deleted paper is gone at once.

**On Amazon S3** the key also needs the right `s3:ListBucket`. Without it a missing file answers [403 instead of 404](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html), and Souqak takes that for a fault of the storage.

**Moving to another bucket.** The settings do not move files. Stop the app and the worker, copy everything, change the settings and start again. Empty the old bucket last. With an empty new bucket every file counts as missing, files that wait for the scan are passed over without a message, and Souqak forgets which files it still had to delete in the old one. Not tried.

**Test**, before the first real file. Not tried: the code ran only against an S3 server in Docker, never against Supabase, Google or Amazon.
1. Upload a product picture, wait until it is scanned and open it in the shop. That is one upload and two downloads. Souqak refuses a download that does not say its length. Then the picture waits for its scan without end, and the worker writes `The worker could not scan files: StorageError` again and again: this storage cannot be used as it is.
2. Open the file's storage address without signing in. It must be refused.
3. Delete the picture in Souqak, wait two minutes and look into the bucket, with deleted files and old versions shown. Nothing may be left.

**Costs to look up.** Stored GB, traffic going out, number of requests, and the largest file allowed. On Supabase's free plan a file may be [at most 50 MB](https://supabase.com/docs/guides/storage/uploads/file-limits).

---

## 3. Virus scanner

*Draft: check against the code at C5.*

**What for.** Every uploaded file is checked before anybody can open it.

**Where to get it.** No key and no account. ClamAV is free software that we run ourselves, from the [official image `clamav/clamav`](https://docs.clamav.net/manual/Installing/Docker.html), port 3310. It needs [at least 3 GiB of memory, better 4](https://docs.clamav.net/manual/Installing/Docker.html). With less, its daily update can stop it, and files wait.

**Setting:** `SOUQAK_CLAMAV` as `host:port`, such as `127.0.0.1:3310`.

**Keep it private.** The connection has [no encryption and no password](https://docs.clamav.net/manual/Usage/ClamdProtocol.html). It must never be reachable from the internet.

**Password-protected documents are refused**, because nobody can look inside them. So are files that unpack past the scanner's limits. ClamAV does neither [by itself](https://github.com/Cisco-Talos/clamav/blob/main/etc/clamd.conf.sample). It needs three settings of its own: `AlertEncryptedDoc yes`, `AlertEncryptedArchive yes` and `AlertExceedsMax yes`. `deploy/production/compose.yaml` sets them. A scanner that runs elsewhere, such as on Cloud Run, needs them too. Not tried.

**Test.** Stop the scanner and upload a picture: it must stay closed. Start the scanner: the picture becomes visible. That a virus is refused is the job of our own test `tests/storage-docker.mjs`, which is being written. It uses the [EICAR text](https://www.eicar.org/download-anti-malware-testfile/), harmless but treated as a virus. Uploading that text by hand proves nothing, because Souqak already refuses everything that is no picture or PDF.

**Costs to look up.** The memory, all day. It may cost more than the app itself. The scanner takes files up to [100 MB unless changed](https://github.com/Cisco-Talos/clamav/blob/main/etc/clamd.conf.sample). Souqak's largest file is 32 MB, so this limit can stay.

---

## 4. Mail

*Draft: check against the code at C5.*

**What for.** Codes for new accounts and new passwords, and notices about orders. Without mail nobody can register.

**Where to get it.** Any company that offers SMTP. Two candidates:

| | Resend | Amazon SES |
|---|---|---|
| Server | [`smtp.resend.com`, user `resend`, the API key is the password](https://resend.com/docs/send-with-smtp) | Own [SMTP login, not the same as AWS access keys](https://docs.aws.amazon.com/ses/latest/dg/smtp-credentials.html) |
| Before real use | [Confirm your domain](https://resend.com/docs/add-a-domain) | [Ask to leave the sandbox](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html): until then 200 mails a day, only to confirmed addresses |
| Free or price | [Free: 100 a day, 3,000 a month](https://resend.com/pricing) | [From 0.16 US dollars for 1,000 mails](https://aws.amazon.com/ses/pricing/) |

**Settings**

| Setting | What goes in |
|---|---|
| `SOUQAK_SMTP_URL` | `smtps://<user>:<password>@<host>:465` |
| `SOUQAK_MAIL_FROM` | The sender, an address of your confirmed domain |

- `smtps://` with port 465 [encrypts from the start](https://nodemailer.com/smtp). Port 587 encrypts after the first contact. Prefer 465.
- URL-encode special signs in the user and password. The mail library's page does not say this: not tried.
- A server name without a dot, such as `mailpit`, or an address that starts with `127.` counts as the test mailbox. The app then shows "test".
- Google Cloud [blocks port 25 to the outside](https://docs.cloud.google.com/compute/docs/tutorials/sending-mail). Ports 465 and 587 are open by default. That page is about its virtual machines. From Cloud Run: not tried.

**You also need your domain's DNS.** The mail company gives you records for SPF and DKIM. [Google](https://support.google.com/a/answer/81126) and [Yahoo](https://senders.yahooinc.com/best-practices/) ask every sender for at least one of the two. Large senders also need DMARC. Set all three from the start.

**Test.** Open the switch `SOUQAK_REGISTRATION` first. Then register with an address of your own. The code must arrive, also at a Gmail address, and not in spam. Resend has [test addresses](https://resend.com/docs/dashboard/emails/send-test-emails) for a delivered and a returned mail.

**Costs to look up.** Mails per day and month, price above that, number of domains.

---

## 5. SMS

*Draft: check against the code at C5. Today only the test version exists.*

**What for.** A code that confirms a phone number, and short notices. Souqak works without it.

**Where to get it.** Candidates for Saudi Arabia:

| Company | Login it uses | What we read |
|---|---|---|
| Taqnyat | [Bearer token](https://dev.taqnyat.sa/en/doc/sms) | [Sender name 230 SAR a year, tax included](https://taqnyat.sa/ar/offers/packages/). No test mode documented |
| Msegat | [`userName`, `apiKey`, `userSender`](https://www.msegat.com/api/docs) | No separate test system. A trial with fixed texts |
| Unifonic | Source not found | [Sender name 299 SAR a year, tax included](https://docs.unifonic.com/articles/products-documentation/sms-06-sender-id-registration), with a delegation letter and commercial registration |
| Twilio | [Account SID and token, with free test credentials](https://www.twilio.com/docs/iam/test-credentials) | Probably no fit: its page says it [cannot register sender names for Saudi brands](https://www.twilio.com/en-us/guidelines/sa/sms) |

**Start early.** The name that people see as the sender must be registered first. [Unifonic](https://docs.unifonic.com/articles/products-documentation/sms-06-sender-id-registration) and [Twilio](https://www.twilio.com/en-us/guidelines/sa/sms) both ask for it. The regulator's own page (cst.gov.sa) did not open: source not found.

**Settings**

| Setting | What goes in |
|---|---|
| `SOUQAK_SMS` | The company's name. Today only `test` |
| `SOUQAK_SMS_URL` | Only for `test`: the page address of the test mailbox |

A real company brings its own `SOUQAK_SMS_...` names together with its adapter.

**Test.** With `test`, the message appears in the test mailbox. With a real company: your own phone, on more than one Saudi network.

**Costs to look up.** Price per message part to Saudi numbers (a part holds only [70 letters](https://www.twilio.com/docs/glossary/what-is-ucs-2-character-encoding) when the text is Arabic), sender name per year, smallest package, whether unused credit expires.

---

## 6. Payment

*Draft: check against the code at C5. Today only the test company exists, and it works only on this computer.*

**What for.** Shoppers pay for orders, and stores for their plan. The card page belongs to the payment company. Souqak never sees a card number.

**Where to get it.** Tap is the first candidate.

| | What we read |
|---|---|
| Licence | Tap says it is [licensed by the Saudi Central Bank](https://www.tap.company/en-sa/regulatory-licenses). Check this yourself on [SAMA's list](https://www.sama.gov.sa/en-US/Supervision/LicenseEntities/Pages/Licensed_Payment_Service_Providers_companies.aspx). We could not read the list: the page stayed empty or did not answer |
| Keys | [Tap dashboard: Accounts, the ID in Operators, Merchant](https://developers.tap.company/docs/get-started). Test keys start with `sk_test_`, live keys with `sk_live_` |
| Ways to pay | [mada and STC Pay](https://developers.tap.company/reference/charges), [Apple Pay after Tap switches it on](https://developers.tap.company/docs/apple-pay) |
| Many stores | Tap can [split a payment between businesses](https://developers.tap.company/docs/marketplace-getting-started) after it approves you. Ask about this first: Souqak has many sellers |
| Papers | A complete list: source not found. mada needs a [Saudi business licence and a business bank account](https://support.tap.company/en/support/solutions/articles/153000140243-what-is-mada-how-can-i-accept-mada-payments-on-my-website-or-mobile-app-) |

Other candidates: [Moyasar](https://docs.moyasar.com/api/authentication) and [HyperPay](https://www.hyperpay.com/integration-guide/).

**Settings**

| Setting | What goes in |
|---|---|
| `SOUQAK_PAYMENT` | The company's name. Today only `test` |
| `SOUQAK_PAYMENT_URL` | Only for `test`: the address of the test company |
| `SOUQAK_PAYMENT_KEY` | For `test`: its key |
| `SOUQAK_PAYMENT_NOTICE_SECRET` | For `test`: signs its notices |

A real company may need fewer or other `SOUQAK_PAYMENT_...` names. They come with its adapter.

**For the developer of the Tap adapter**
- Souqak counts in halalas. Tap wants [riyals with decimals](https://developers.tap.company/reference/create-a-charge): 10050 halalas are `100.50`.
- Tap signs notices in the header [`hashstring`, with the secret key itself](https://developers.tap.company/docs/webhook). It covers chosen fields, not the raw body.
- Tap sends no notices to `localhost`, so this needs a server with an `https` address.
- Tap's protection against paying twice [lasts 24 hours](https://developers.tap.company/docs/idempotency). Ours must last longer.
- For [refunds](https://developers.tap.company/reference/create-a-refund), the page is unclear about decimals. Test a part refund with halalas.

**Test.** With the test company: paid, failed, given up, late, sent twice, wrong signature. With Tap's test key and [test cards](https://developers.tap.company/reference/testing-cards): the same, plus a full and a part refund. The order may become "paid" only through the signed notice or our own question to the company, never because the shopper came back.

**Costs to look up.** Fee per payment for mada, credit cards and Apple Pay, monthly fee, refund fee, fee for paying out to stores, days until the money arrives. Tap's price page: source not found, it says to talk to sales.

---

## 7. Delivery

*Draft: check against the code at C5. Today only the test company exists.*

**What for.** A tracking number, a label, and news about the parcel. While it is off or on test, the app uses an invented company and no parcel is collected.

**Where to get it**

| Company | What we read |
|---|---|
| OTO (many carriers through one account) | [Token from Settings, API Integrations, Connect](https://docs.tryoto.com/get-started/quickstart), with a separate test system and notices. The clearest documents of this list |
| SMSA Express | An older [SOAP service with a pass key](http://track.smsaexpress.com/SECOM/SMSAwebService.asmx). Test system and notices: source not found |
| Aramex | Source not found, the site refused to open |
| Saudi Post (SPL) shipping | Source not found |
| Torod | Source not found, its [documents](https://docs.torod.co/) opened without text |

**Settings:** `SOUQAK_DELIVERY`, the company's name. Today only `test`, which also needs `SOUQAK_DELIVERY_NOTICE_SECRET`: at least 32 characters, made by us, that sign its notices. Without it `/api/health` answers 503 and the worker ends at once. A real company brings its own `SOUQAK_DELIVERY_...` names with its adapter.

**National Address: a rule that is already in force.** Since 1 January 2026 every parcel company must put the National Address on each shipment, says the [Saudi Press Agency](https://www.spa.gov.sa/en/N2300857). People find theirs in Absher, Tawakkalna, Sehhaty or SPL. The transport authority's own text: source not found.

Souqak's address form asks for region, city, district, building and postal code. A field for the [short address](https://splonline.com.sa/en/national-address-1/), 4 letters and 4 digits, is being added. Souqak checks only its form, and gives it to the label and the delivery company. It may stay empty until the setting `SOUQAK_NATIONAL_ADDRESS_REQUIRED` makes it required. Ask the delivery company exactly which parts it needs, before its adapter is written. SPL offers an official [address service](https://splonline.com.sa/en/national-address-api/).

**Test.** In the company's test system: make a label, cancel it, and follow a parcel until "delivered".

**Costs to look up.** Price per parcel by weight and city, cash on delivery, returns, monthly minimum, collection.

---

## 8. Google sign-in

*Draft: check against the code at C5.*

**What for.** The button "Continue with Google". Without the settings the button is hidden.

**Where to get it.** In Google Cloud, on the [Clients page](https://developers.google.com/identity/openid-connect/openid-connect). Choose the type "Web application".

1. Enter this return address, exactly, letter by letter:
   `<SOUQAK_ORIGIN>/api/account/openid/google/callback`
2. Copy the client ID and the secret. The full secret is shown [only once](https://support.google.com/cloud/answer/15549257).
3. While the app is in "Testing", [at most 100 named people](https://support.google.com/cloud/answer/15549945) can use it. Publish it before opening.
4. Without [brand verification](https://support.google.com/cloud/answer/15549049) people see only your domain, not your name.

**Settings:** `SOUQAK_OIDC_GOOGLE_CLIENT_ID` and `SOUQAK_OIDC_GOOGLE_CLIENT_SECRET`. Leave `SOUQAK_OIDC_GOOGLE_ISSUER` empty: it is only for the test company.

**Test.** Sign in with a new Google account. Then try one whose email already has a Souqak account: the app must ask for the Souqak password first.

**Costs to look up.** Source not found: no official page that says it is free.

---

## 9. Apple sign-in

*Draft: check against the code at C5.*

**What for.** The button "Continue with Apple". Without the settings the button is hidden.

**Where to get it.** In the Apple Developer account. It costs [99 US dollars a year](https://developer.apple.com/programs/).

1. Make an App ID with "Sign in with Apple", then a [Services ID for the web](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web). The Services ID is the [client ID](https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple).
2. Enter this return address: `<SOUQAK_ORIGIN>/api/account/openid/apple/callback`. It must be `https` with a real domain, [not localhost and not an IP address](https://developer.apple.com/documentation/signinwithapplerestapi/request-an-authorization-to-the-sign-in-with-apple-server.).
3. Make a [private key](https://developer.apple.com/help/account/keys/create-a-private-key), a `.p8` file. It can be downloaded only once. Keep it in the secret store.
4. Register your mail domain with Apple's [private relay](https://developer.apple.com/help/account/capabilities/configure-private-email-relay-service). Otherwise mails to people who hide their address do not arrive.

**Settings:** `SOUQAK_OIDC_APPLE_CLIENT_ID` (the Services ID) and `SOUQAK_OIDC_APPLE_CLIENT_SECRET`. Leave `SOUQAK_OIDC_APPLE_ISSUER` empty: it is only for the test company.

**Apple's client secret expires.** It is not the `.p8` file. It is a text signed with that file, and it lives [six months at most](https://developer.apple.com/documentation/accountorganizationaldatasharing/creating-a-client-secret). After that, Apple sign-in stops until you put in a new one. Set a reminder for month five.

**Make the client secret** on your own computer, and put it straight into the secret store:

```sh
node tools/apple-client-secret.mjs --file <path of the .p8 file> --team-id <Team ID> --key-id <Key ID> --client-id <Services ID>
```

You find the Team ID under ["Membership details"](https://developer.apple.com/help/glossary/team-id) and the Key ID [below the name of the key](https://developer.apple.com/help/account/keys/get-a-key-identifier). The secret works for 180 days, and the command names the last day. `--days` takes another number, but never more than Apple's six months. In Windows PowerShell copy the secret from the screen, because a pipe (`|`) adds a line end to it. The command does not show or save the key. Keep the `.p8` file outside the project folder, so that it never gets into Git. Not tried with a real Apple account.

**Test.** Only on a server with a real `https` address. Try once with "Hide my email", and send a mail to that person. Apple gives the name [only the first time](https://developer.apple.com/documentation/signinwithapple/configuring-your-webpage-for-sign-in-with-apple), so check that it was saved.

**Costs to look up.** The yearly fee in your country.

---

## 10. Maps

*Draft: check against the code at C5.*

**What for.** Two separate things:
- **The way there:** a link that opens Google Maps. It [needs no key](https://developers.google.com/maps/documentation/urls/get-started) and works without any setting.
- **A map picture on our page:** only when the settings are filled. Without them people see the link only.

**Where to get it.** A company that sells map tiles, such as MapTiler. It gives an address of [this form](https://docs.maptiler.com/cloud/api/maps/): `https://api.maptiler.com/maps/streets-v4/256/{z}/{x}/{y}.png?key=<key>`

**Settings**

| Setting | What goes in |
|---|---|
| `SOUQAK_MAP_TILES_URL` | The tile address, with `https` |
| `SOUQAK_MAP_ATTRIBUTION` | The line that names the map's owners. The company tells you the text |

**This key is public.** The visitor's browser loads the pictures, so everybody can read the key. [Limit it to your own domain](https://docs.maptiler.com/guides/maps-apis/maps-platform/how-to-protect-your-map-key/) at the company, and never use a key here that can do more.

**Do not build the shop on OpenStreetMap's free tiles.** Its [rules](https://operations.osmfoundation.org/policies/tiles/) say that access for commercial services may end at any time. Google's own tiles need a [session token in every request](https://developers.google.com/maps/documentation/tile/session_tokens), which a plain address cannot give.

**Test.** Open a page with a place, on phone and desktop. The map shows, the owners' line is readable, and the link opens the right place. Use the key from another domain: it must be refused.

**Costs to look up.** Map views per month. MapTiler's free plan is [not for commercial use](https://www.maptiler.com/cloud/pricing/). Its first paid plan showed 30 US dollars a month.

---

# Where it runs

Souqak is **two programs from one image**, and both must run all the time:

| Program | What it does | Settings it gets |
|---|---|---|
| **App** | Pages and addresses. Answers visitors | All, except the worker's and the owner's database address |
| **Worker** | Scans files, sends mail and SMS, ends unpaid orders, asks about waiting payments. No visitor reaches it | All of the app's, plus `SOUQAK_WORKER_DATABASE_URL` |

Without the worker the shop looks fine, but no picture gets scanned and no notice goes out.

## Supabase

*Draft: check against the code at C5.*

Supabase can give the database and the storage. The app and the worker run somewhere else, such as Google Cloud Run.

### Which address

Open your project and click [**Connect**](https://supabase.com/docs/guides/database/connecting-to-postgres).

| Way | Address | Use it? |
|---|---|---|
| Direct | `db.<project-ref>.supabase.co:5432` | Yes, when the server has IPv6 or you buy the IPv4 add-on |
| Session pooler | `aws-<n>-<region>.pooler.supabase.com:5432` | Yes, but read "Time limits" below. Works with IPv4 |
| Transaction pooler | Port **6543** | **No.** It [loses session settings](https://supabase.com/docs/guides/database/connecting-to-postgres) between transactions, and Souqak needs them |

With the pooler, the login has the project behind a dot: `<login>.<project-ref>`. This also holds for our own logins. The database is called `postgres`. So the owner's address looks like this:

```text
postgresql://postgres.<project-ref>:<password>@aws-<n>-<region>.pooler.supabase.com:5432/postgres?sslmode=verify-full&sslrootcert=<path of the CA file>
```

### Time limits through the pooler

Souqak asks the database to stop slow questions, and sends this wish while it connects. **The session pooler drops the wish.** Of our settings its [code](https://github.com/supabase/supavisor/blob/main/lib/supavisor/protocol/startup_options.ex) passes on only `search_path`, and its [developers say this is intended](https://github.com/supabase/supavisor/issues/1272). The app still works, but a slow question can then hold a connection for a long time, and some pages get slower. The direct address does not have this problem.

So give the limits to the logins themselves, once, as the owner, after `tools/migrate.mjs`. Use the login names you chose in the addresses:

```sql
-- The website's login
ALTER ROLE <app login> SET statement_timeout = '5s';
ALTER ROLE <app login> SET lock_timeout = '3s';
ALTER ROLE <app login> SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE <app login> SET jit = off;

-- The worker's login. Then the same three lines for the payments login
ALTER ROLE <worker login> SET statement_timeout = '15s';
ALTER ROLE <worker login> SET lock_timeout = '3s';
ALTER ROLE <worker login> SET jit = off;
```

An owner who made these logins [may do this](https://www.postgresql.org/docs/17/sql-alterrole.html). Then connect with each login through the pooler and ask `SHOW statement_timeout;`. It must say `5s` or `15s`. Not tried. The numbers are those of today's code: compare them again at C5.

### Encryption

1. Download the CA file: [Database Settings, SSL Configuration](https://supabase.com/docs/guides/platform/ssl-enforcement).
2. Switch on "Enforce SSL on incoming connections" there.
3. Use `sslmode=verify-full` and the file's path in every address. Whether the same file fits the pooler's name: not tried.

### Rights

- Supabase's `postgres` login is [not a superuser, but may create roles](https://supabase.com/docs/guides/database/postgres/roles). `tools/migrate.mjs` is written for that. That `postgres` also owns the database, which our command needs: not tried.
- Use `postgres` only in `SOUQAK_OWNER_DATABASE_URL`. The app refuses such a strong login.
- Souqak does not use Supabase's Data API. [Turn it off](https://supabase.com/docs/guides/database/hardening-data-api). Our tables are not in the `public` schema, so this is a second lock.

### Connections

- One running app opens up to 10 connections with the website's login, and up to 4 with the payments login. The worker opens up to 4 with each of its own.
- On the sizes up to Medium the pooler gives [15 connections](https://supabase.com/docs/guides/platform/compute-and-disk) [to each login](https://supabase.com/kb/troubleshooting/supavisor-faq-YyP5tI). In session mode a connection stays taken until the app gives it back.
- So **two running apps already need more than the default.** Raise the "Pool Size" in Supabase, or let only one app run. See the [numbers for Cloud Run](#numbers-to-change-on-cloud-run).
- The two smallest sizes allow 60 connections in all, and Supabase's own services use some of them.

### Choices and costs

- **Version:** choose PostgreSQL 17. Supabase's news says [new projects get 15 or 17](https://supabase.com/changelog/postgres-15-19-17-11-breaking-changes).
- **Place:** the [list of regions](https://supabase.com/docs/guides/platform/regions) has none in the Middle East. You cannot change it later, only move to a new project. Ask a lawyer whether customers' data may be kept outside Saudi Arabia. Measure the speed from Riyadh. **Not tried: the owner decides the region when the servers are chosen.**
- **Price:** the [price page](https://supabase.com/pricing) showed Free 0, Pro from 25 US dollars a month. Free has no backups and **stops after one week without use**, so it is for trials only. Pro keeps backups for 7 days.

## Google Cloud

*Draft: check against the code at C5.*

### Before you start

**A Saudi billing address must buy through CNTXT**, Google's reseller, [for every region](https://docs.cloud.google.com/docs/dammam-region-access). The Dammam region (`me-central2`) has extra conditions on the same page. Doha is `me-central1`. Cloud Run is offered [in both](https://docs.cloud.google.com/run/docs/locations). **Buying through CNTXT is not tried: the owner decides when the servers are chosen.**

**Ask CNTXT one question first:** "Are HMAC keys for Cloud Storage allowed in our project?" In its Saudi Data Boundary package they are [blocked by default](https://docs.cloud.google.com/sovereign-controls-by-partners/docs/data-boundaries/ksa-data-boundary-cntxt-foundation). Souqak's storage needs them. If they are blocked, a developer must write another way to sign in to storage.

### The parts

| Part | Google service | Notes |
|---|---|---|
| App | Cloud Run **service** | It listens on the port [Google names in `PORT`](https://docs.cloud.google.com/run/docs/container-contract), and gets 10 seconds to stop cleanly. So does the worker |
| Worker | Cloud Run **worker pool** | Made for [work without visitors](https://docs.cloud.google.com/run/docs/deploy-worker-pools). An ordinary service would need [CPU all the time](https://docs.cloud.google.com/run/docs/configuring/billing-settings) and at least one running copy |
| Scanner | Second container beside the worker | A worker pool [can hold several containers](https://docs.cloud.google.com/run/docs/deploy-worker-pools) that reach each other on this address: `127.0.0.1:3310`. Not tried |
| Files | Cloud Storage | See [Storage](#2-storage) |
| Database | Supabase, or Cloud SQL | See below |
| Keys | Secret Manager | As settings, or as a file for the CA certificate. The service account needs the role [Secret Manager Secret Accessor](https://docs.cloud.google.com/run/docs/configuring/services/secrets) |
| Address | External Application Load Balancer | For your own domain and for `SOUQAK_ADDRESS_HEADER` |

The app itself also needs `SOUQAK_CLAMAV`, because uploads open only when storage and scanner are set. In today's design only the worker talks to the scanner, so the app gets the same value. Check at C5.

### Numbers to change on Cloud Run

| What | Google's default | For Souqak |
|---|---|---|
| Largest number of running apps | [100](https://docs.cloud.google.com/run/docs/configuring/max-instances) | Always set it. 100 apps would ask for 1,000 database connections |
| Memory of the app | [512 MiB](https://docs.cloud.google.com/run/docs/configuring/services/memory-limits) | At least 1 GiB. Uploads and sign-ins alone may take 384 MiB. Not measured |
| Largest request | [32 MiB](https://docs.cloud.google.com/run/quotas) for ordinary requests | Souqak allows documents of exactly 32 MiB, so the very largest may fail here. Not tried |

### The visitor's address

Google's own header `X-Forwarded-For` holds [several addresses, and visitors can invent the first ones](https://docs.cloud.google.com/load-balancing/docs/https). Souqak accepts only a header with one address. With a list, all visitors would share one limit and block each other.

1. In the load balancer, add a [custom request header](https://docs.cloud.google.com/load-balancing/docs/https/custom-headers) `X-Souqak-Address` with the value `{client_ip_address}`.
2. Set `SOUQAK_ADDRESS_HEADER=X-Souqak-Address`.
3. Let Cloud Run accept visits only from the load balancer, with its [ingress setting](https://docs.cloud.google.com/run/docs/securing/ingress). Otherwise people can go around it and invent this header. Through the load balancer they cannot: it [overwrites](https://docs.cloud.google.com/load-balancing/docs/https/custom-headers) a header of the same name.

Not tried.

Cloud Run can also take a domain without a load balancer, but this is a [preview, and not offered in Doha or Dammam](https://docs.cloud.google.com/run/docs/mapping-custom-domains).

### Reaching Supabase from Cloud Run

Take the session pooler: it uses IPv4. The direct address is IPv6. Cloud Run can send IPv6 through a [network with both kinds](https://docs.cloud.google.com/run/docs/configuring/vpc-dual-stack-subnet), which is more work. Whether it can without such a network: source not found.

### Cloud SQL instead of Supabase

- Choose PostgreSQL 17 yourself. The [default is now 18](https://docs.cloud.google.com/sql/docs/postgres/db-versions).
- Its `postgres` login is [no superuser](https://docs.cloud.google.com/sql/docs/postgres/users) either.
- **Choose the certificate mode when you make it.** In the default mode the certificate [does not carry the server's name](https://docs.cloud.google.com/sql/docs/postgres/authorize-ssl), so `verify-full` probably fails. Take the shared CA mode and connect by DNS name. Not tried.

### Costs to look up

| What | Page |
|---|---|
| App and worker | [Cloud Run prices](https://cloud.google.com/run/pricing). Some use is free each month. A worker with 4 GiB for the scanner runs all day, so work that out first |
| Files | [Cloud Storage prices](https://cloud.google.com/storage/pricing). The Doha and Dammam prices were not readable for us |
| Database | [Cloud SQL prices](https://cloud.google.com/sql/pricing) |
| Keys | [Secret Manager prices](https://cloud.google.com/secret-manager/pricing) |
| Load balancer | [Load balancer prices](https://cloud.google.com/load-balancing/pricing): 0.025 US dollars an hour for the first five rules, about 18 a month, plus traffic |

Prices through CNTXT may differ. Ask for them in writing. Set a budget alert on the first day.

---

# The order that saves time

1. **Start the slow papers now:** the payment company, the SMS sender name, the Apple account, and CNTXT if you want Google Cloud. How long each takes: source not found.
2. Domain and DNS.
3. A **test** set first: database, storage, scanner, mail. Register, make yourself staff, approve a store, upload a picture and fill a basket. Paying stops there: the test payment company works only on this computer, so a server needs a real company's test key.
4. Google sign-in, then Apple, because they need the final address.
5. Real payment and delivery with test keys.
6. A second, separate set for live, with [its own database server](#1-database). Never reuse a test key there.

Before opening to the public, the owner's yes is needed for each release and for all spending. See [Code approval](CODE-APPROVAL.md) and [Deployment](DEPLOYMENT.md).

# What is still open

**Not tried**

| # | Fact |
|---|---|
| 1 | Every connection to a real company. No key existed when this was written |
| 2 | Our own logins, their time limits, the number of connections and the CA file through Supabase's session pooler. The pooler's code was read, but which version Supabase runs is not known |
| 3 | That Supabase's `postgres` owns the database, as `tools/migrate.mjs` needs |
| 4 | Speed from Riyadh to any region |
| 5 | The scanner as a second container beside the worker on Cloud Run, and worker pools in Doha or Dammam |
| 6 | The load balancer's header `X-Souqak-Address` |
| 7 | Mail through ports 465 and 587 from Cloud Run, and URL-encoded mail passwords |
| 8 | Cloud SQL with `verify-full` |
| 9 | The app's memory on Cloud Run, and documents close to 32 MiB there |
| 10 | Buying Google Cloud through CNTXT, and any region at Supabase. The owner decides when the servers are chosen |
| 11 | Moving the files to another bucket |
| 12 | That Supabase and Google refuse a file that does not fit the checksum (SHA-256) we send with it |

**Source not found**

| # | Fact |
|---|---|
| 1 | The Saudi regulator's own rule on SMS sender names |
| 2 | Unifonic's login for its API, and its test mode |
| 3 | Prices per SMS at Taqnyat, Msegat and Unifonic |
| 4 | Tap's price page and its full list of papers. SAMA's list opened empty |
| 5 | HyperPay's test keys and amount format |
| 6 | Aramex, Saudi Post shipping and Torod: login, test system, notices. SMSA: test system, notices |
| 7 | The transport authority's own text of the National Address rule |
| 8 | That Google sign-in is free |
| 9 | Whether Apple sign-in for the web supports PKCE, an extra protection |
| 10 | Whether Cloud Run reaches IPv6 addresses without its own network |
| 11 | Storage prices in Doha and Dammam |
| 12 | How long approvals take at any company |
