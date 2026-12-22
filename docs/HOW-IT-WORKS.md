# How PCBB works: a beginner's guide

This guide explains every piece of the project in plain language. No earlier knowledge of React, Node.js or databases is assumed.

## The big picture

PCBB is made of four small programs that talk to each other.

```
 Your browser                Server                      Storage
┌───────────────┐  asks   ┌──────────────┐  asks    ┌──────────────┐
│  Web (React)  │ ──────▶ │ API (Node.js)│ ───────▶ │  PostgreSQL  │
│  the screens  │ ◀────── │  the rules   │ ◀─────── │  the data    │
└───────────────┘ answers └──────┬───────┘ answers  └──────────────┘
                                 │ "is this CNIC real?"
                                 ▼
                          ┌──────────────┐
                          │  Fake NADRA  │
                          │  ID service  │
                          └──────────────┘
```

Think of a restaurant. The **web app** is the dining room and the menu: it is what people see and touch. The **API** is the waiter and the kitchen rules: it decides what you are allowed to order. The **database** is the store room where everything is kept. The **fake NADRA service** is an outside supplier the kitchen phones when it needs to check something.

The browser never talks to the database directly. It always goes through the API, and the API checks who you are first. That one rule is the base of the system's security.

## The three main technologies

### React (folder `app/web`)

React is a JavaScript library for building screens out of small reusable pieces called **components**. A button is a component. A form field is a component. A whole page is a component made of smaller ones.

Each component is a function that returns what should appear on screen. When data changes (for example the list of donors arrives), React redraws only the parts that changed.

Three ideas cover most of what you will read in the code:

- **Props** are the inputs you give a component, like `<Button variant="secondary">`.
- **State** (`useState`) is data a component remembers, like what is typed in a box.
- **Effects** (`useEffect`) run code when something changes, like loading donors when the page opens.

We write React in **TypeScript**, which is JavaScript plus types. Types let the editor warn you about mistakes (such as a misspelled field name) before you run anything.

**Vite** is the tool that runs the web app while you develop and builds the final files. **Tailwind CSS** is how we style things: instead of writing a separate style sheet you put short class names such as `rounded-lg` or `bg-white` on the element.

### Node.js and Express (folder `app/api`)

Node.js lets JavaScript run on a server instead of in a browser. **Express** is a small library on top of it for building an **API**: a set of web addresses that return data instead of pages.

For example:

| Request | What it does |
| --- | --- |
| `GET /api/public/summary` | Totals and donation rules for the home page. Open to everyone |
| `POST /api/auth/login` | Check email and password, start a session |
| `POST /api/auth/register` | Create your own account, after the ID service confirms who you are |
| `GET /api/donors?search=khan` | Return donors matching "khan" |
| `POST /api/donors` | Register a new donor |
| `POST /api/donors/<id>/donations` | Record a blood donation for one donor |
| `GET /api/stock/summary` | How many usable bags there are of each blood group |
| `POST /api/requests` | A hospital asks for blood for one patient |
| `POST /api/requests/<id>/approve` | The blood bank approves a request and reserves bags for it |
| `GET /api/appeals` | The public board of appeals for donors. Needs no login |
| `POST /api/appeals/<id>/offers` | A donor offers to give blood for an appeal |

`GET` means "give me something". `POST` means "here is something new". The API answers in **JSON**, a simple text format for data: `{"fullName": "Sana Malik", "bloodGroup": "O+"}`.

A request passes through a chain of small functions called **middleware** before reaching its route. Ours are: add security headers, read the JSON body, read cookies, check you are signed in (`requireAuth`), check your role (`requireRole`).

### PostgreSQL and Prisma

PostgreSQL is the database. It stores data in **tables**, like spreadsheets with strict rules: a `Donor` table, a `User` table and so on. Each row is one record.

**Prisma** is a library that lets the API talk to PostgreSQL using TypeScript instead of hand-written SQL. The file `app/api/prisma/schema.prisma` describes all the tables. `npm run db:push` makes the real database match that file.

Prisma also protects us: when someone types into a search box, Prisma sends that text to the database as data, never as a command. This blocks an attack called SQL injection, which we will demonstrate in the Network Security lab using a deliberately unsafe version.

## Follow one action from start to finish

Here is everything that happens when blood bank staff register a donor.

1. Staff type a CNIC in the form (`app/web/src/pages/DonorNew.tsx`) and press **Check CNIC**.
2. The web app sends `GET /api/donors/verify-cnic/35202-1234567-1`. The browser attaches the session cookie automatically.
3. In the API, `requireAuth` reads the cookie and confirms the session. `requireRole` confirms the user is bank staff or admin. Anyone else gets "403 Forbidden".
4. The route (`app/api/src/routes/donors.ts`) checks the CNIC is not already registered, then calls the fake NADRA service with a secret API key.
5. NADRA answers with the citizen's name, father's name, date of birth and address. The API passes this to the web app, which shows it for confirmation.
6. Staff pick a blood group, type a phone number and press **Register donor**. The web app sends `POST /api/donors` with only three things: CNIC, blood group, phone.
7. The API checks those three values, asks NADRA again for the identity details (so nobody can send a made-up name), checks the age is 18 to 65, and saves the donor with Prisma.
8. The API writes a line in the audit log: who created which donor, when, from which address.
9. The web app shows "Donor registered".

## The home page

The first screen anyone sees, at the address `/`, is the home page (`app/web/src/pages/Home.tsx`). It needs no login. It is an overview of the platform, the way a product's own website is: its three sides (donors, blood bank, hospitals), how it works, how it protects data and how it is run, with the ways in (sign in, create an account, get back into an account) always close by. It says each of these in a heading and a few words, and it shows no records. Anything about a person is behind the sign-in.

A second public page, the donor guide at `/donate` (`app/web/src/pages/DonorGuide.tsx`), holds the donation rules and two small tools: a check of whether you can donate today, and a chart of which blood groups can give to which. Both pages share one frame (`components/home/PublicShell.tsx`): the demo notice, the top bar and the footer.

Three things about them are worth understanding.

**It asks the API for two things, and both are safe to give a stranger.** `GET /api/public/summary` returns three totals (donors, donations, hospitals) and the donation rules. It never returns a name, a CNIC or anything about one person, and a test fails if someone adds such a field later. `GET /api/auth/session` answers "is somebody signed in on this browser?", so the page can show **Open dashboard** instead of **Sign in**.

**The totals are counted once a minute, not once per visitor.** Anyone on the internet can open the home page, so the API keeps the answer for 60 seconds (`app/api/src/lib/remember.ts`) and also limits how often one address may ask. A flood of visitors cannot turn into a flood of database queries.

**The rules have one home.** The age limits and the 84 days between donations live in `app/api/src/lib/rules.ts`. The two public pages receive them from the API instead of keeping their own copy, so what they tell visitors always matches what the server enforces. The "can I donate?" check itself runs in the browser: what you type there is never sent anywhere.

The name of the system is written once too, in `app/web/src/lib/brand.ts` (short name PCBB, full name Pakistan Central Blood Bank).

Why the pages look and behave the way they do (layout, wording, colours, keyboard and screen reader support, and how each was tested) is written up in [`docs/hci/HOME-PAGE.md`](hci/HOME-PAGE.md).

## Creating your own account

Anyone can open **Create an account** on the sign-in page. Staff are not involved, so the system itself has to be sure the person is real.

1. **Step 1 of the form** asks for three things printed on a CNIC card: the number, the date of birth and the card's date of issue. **Step 2** asks for an email (this becomes the login ID), a password, a mobile number and, if known, a blood group. Nothing is sent to the server until the end (`app/web/src/pages/Register.tsx`).
2. The web app sends everything to `POST /api/auth/register`.
3. The API checks the shapes of the values and the password rules. Then it asks the fake NADRA service one question: "do this CNIC, date of birth and issue date belong together, and is the record active?" (`POST /verify` in `services/fake-nadra/src/server.js`).
4. If NADRA says no, the API answers with one general message. It does not say which part was wrong. A made-up person stops here.
5. If NADRA says yes, the API checks that this CNIC has no account yet. **One CNIC, one account**: the database itself refuses a second one.
6. The API saves the account, with the name taken from NADRA, and a donor record for the same CNIC. If staff had already registered this person as a donor, the existing record is attached instead of making a second one.
7. The API shows a **recovery code** once. The person must save it. It is the key to setting a new password later.

The people NADRA knows are in `services/fake-nadra/data/citizens.csv`. Open it in Excel to pick someone to register as.

## Getting back into an account

The sign-in page has **Forgot password or login ID?** (`app/web/src/pages/Recover.tsx`).

- **Forgot password:** type the three card details again, the recovery code and a new password. The API checks the card with NADRA again, checks the code, and only then changes the password. The code is used up and a new one is shown.
- **Lost the recovery code too:** blood bank staff open the donor's record, check the person's CNIC card, and press **Issue a one-time reset code**. That code works once, for 15 minutes, in the same form.
- **Forgot login ID:** type the three card details and the password. The login email is shown.
- **Change them while signed in:** **My account** (`app/web/src/pages/Account.tsx`) changes the password, the login ID, the recovery code and the mobile number.

## Donation records

Every donation is one row in the `Donation` table, tied to one donor, and each donor is one CNIC. Staff open a donor from the list and fill in **Record a donation**. The API refuses it when the donor is younger than 18 or older than 65, when the last donation was less than 12 weeks ago, or when haemoglobin is under 12.5 g/dL. Those numbers are in one file, `app/api/src/lib/rules.ts`. A donor who signs in sees their own history and the date they may donate again.

## Blood stock

Recording a donation also creates one row in the `BloodUnit` table: one bag of blood, with a number and an expiry date 35 days later. A bag starts in **quarantine**. It cannot be used until a lab technician has recorded five screening tests on the bag's page. If all five are clear the bag moves to stock. If one is not, the bag is removed for good.

The **Stock** screen (`app/web/src/pages/Stock.tsx`) counts usable bags per blood group, warns when a group is running low, and lists the bags with the one closest to its expiry date on top, because that one should be used first.

A bag is never *marked* as expired. Whenever stock is counted, the API compares each expiry date with today's date in Pakistan. A bag past its date simply stops counting, on the day, with no nightly job that could be forgotten.

## Hospital requests

Hospital staff fill in **Request blood** (`app/web/src/pages/RequestNew.tsx`): the hospital's own number for the patient, the blood group, how many bags, how urgent. No patient name is asked for, because the blood bank does not need it.

Blood bank staff see every hospital's requests, most urgent first. Approving one reserves bags for it: the patient's own group first, the oldest bags first. The request then moves one step at a time: **asked, approved, on its way, delivered**. The blood bank records that the bags left. The hospital confirms that they arrived. Neither side can do the other's step.

Each step changes the request "only if it is still in the state I saw". When two people press a button at the same moment, the second is told that the request has moved on, and nothing is done twice.

A hospital sees only its own requests. The API adds "and the hospital is yours" to every database query it runs for hospital staff, using the hospital of the signed-in account, never something the browser sent.

The rules, the security decisions and the tests are in [`docs/software-engineering/STOCK-AND-REQUESTS.md`](software-engineering/STOCK-AND-REQUESTS.md).

## Public appeals

A hospital request is private. An **appeal** is public: a call for donors that anyone can read at `/appeals` without an account. A hospital can post one, and so can a person whose identity was checked. No patient name is asked for.

The public sees which blood is needed, how much, where and by when. It never sees who posted an appeal or a phone number. One function, `publicAppeal()` in `app/api/src/lib/appeals.ts`, lists by name every field a stranger gets, so a new column stays private until someone adds it there on purpose.

A signed-in donor presses **I can donate** and agrees to share their name and number. Only then do the donor and the person who posted the appeal see each other's number, and only until the appeal ends. The person who posted it can also **ask a matching donor directly**. Those donors are listed by blood group and city only, and only if they switched this on.

The rules, the security decisions and the tests are in [`docs/software-engineering/PUBLIC-APPEALS.md`](software-engineering/PUBLIC-APPEALS.md).

## Rides and gifts

A donor can book a free ride to the donation centre and home, and gets a thank-you gift after donating, which a partner fruit shop hands over against a one-time code. The ride companies and the shops are simulated inside the app. See [`docs/software-engineering/RIDES-AND-GIFTS.md`](software-engineering/RIDES-AND-GIFTS.md).

## Appointments, the donor card and rewards

A donor books a visit under **Appointments**: a centre, a day and a half-hour time (`app/web/src/pages/AppointmentNew.tsx`). The screen shows how many places are free before anything is chosen. Each time has four chairs, and the database itself refuses to give the same chair twice, so a time can never be overbooked, even when two people press "Book" in the same instant.

Under **My card** the donor has a QR code. Inside it is a random card number and a signature that only the server can make. There is no name and no CNIC in it. At the **Desk** screen staff scan it with a camera or a handheld scanner, see the donor's record and check them in. The code is drawn and read inside the browser, with no other website involved.

Under **Rewards** the donor sees points (100 for a donation, 20 more for a visit that was booked and kept), a level, badges and a certificate to print. None of that is stored: it is worked out from the donation records each time, so it can never disagree with them.

A visit closes by itself. When staff record a donation, the visit of that day becomes "gave blood". When the day passes without one, it becomes "missed". There is no nightly job.

The rules, the security decisions and the tests are in [`docs/software-engineering/APPOINTMENTS-CARD-REWARDS.md`](software-engineering/APPOINTMENTS-CARD-REWARDS.md).

## Blood drives, the map and the forecast

- **Blood drives.** Anyone with an account can propose a day at their university or company (`/drives/host`). The blood bank approves it, and then donors take a place on `/drives`. The server checks the donor's own record for that day before giving a place.
- **The map** (`/map`) is drawn by the app itself as an SVG picture, because the site may not load map tiles from another website. A visitor sees "enough, low or none" per blood group. Staff see numbers.
- **The shortage forecast** (`/forecast`) walks the stock forward day by day: take away what expires, add what is expected to arrive, take away what is expected to be sent. The function that does it (`project` in `app/api/src/lib/forecast.ts`) has no database in it, so its tests are plain sums.

More in [`software-engineering/DRIVES-MAP-FORECAST.md`](software-engineering/DRIVES-MAP-FORECAST.md).

## How personal data is protected

A CNIC, a phone number and an address are personal data. If the database were copied by an attacker, we do not want them readable. So before saving, the API **encrypts** them: it scrambles them with a secret key that is kept outside the database. In the tables these columns end in `Enc`, and they look like `v1.vQRy_H-CcJ…`.

Scrambled text cannot be searched, so next to the encrypted CNIC we keep a **fingerprint** of it: a fixed, one-way code made with a second secret key. The same CNIC always gives the same fingerprint. That is how the API finds a person by CNIC and how the database enforces "one account per CNIC", without the CNIC ever being stored in readable form.

Lists show a masked CNIC (`35202-*******-1`). Only blood bank staff and admins see the full details of one person, and each such view is written to the audit log.

The full explanation, with the threats each measure answers, is in [`docs/network-security/ACCOUNTS-AND-PII.md`](network-security/ACCOUNTS-AND-PII.md).

## How signing in works

1. You send your email and password to `POST /api/auth/login`.
2. The API finds your user and compares the password with the stored **hash**. A hash is a one-way scramble made by **bcrypt**. The real password is never stored, so even someone who steals the database cannot read passwords.
3. If it matches, the API creates a **JWT** (JSON Web Token): a small signed note saying "this is user X with role Y, valid for 8 hours". Only the server knows the signing secret, so nobody can forge one.
4. The token is placed in a **cookie** marked `httpOnly`, which means scripts on the page cannot read it. The browser sends it back with every request.
5. Sign-in attempts are limited to 10 per 15 minutes from one address, which slows down password guessing.
6. On every request the API also looks the user up in the database. If the password was changed since the token was made, the token is refused. That is how a password change signs out every other device.

## Roles and permissions

| Role | Can see donors | Can register donors and record donations | Blood stock | Hospital requests |
| --- | --- | --- | --- | --- |
| Super admin | Yes, full details | Yes | Everything | Sees all, decides and sends |
| Blood bank staff | Yes, full details | Yes | Sees bags, removes bags | Sees all, decides and sends |
| Lab technician | Yes, with CNIC and phone masked | No | Sees bags, records test results | No |
| Auditor | Yes, with CNIC and phone masked | No | Sees bags, changes nothing | Sees all, changes nothing |
| Hospital staff | No | No | Sees the totals per blood group only | Own hospital only: asks, cancels, confirms delivery |
| Donor | Only their own record | No | No | No |

A person who creates their own account always gets the Donor role. Staff accounts are made by the seed script.

The web app hides menu items you cannot use, but that is only for convenience. The real check always happens in the API. Hiding a button is not security.

## What Docker does

Each of the four programs needs its own setup. **Docker** packages each one into a **container**: a sealed box with the program and everything it needs. `docker-compose.yml` lists the four boxes and how they connect, so `docker compose up` starts the whole system on any computer, and later on the cloud, in the same way.

The live copy on AWS runs the same four boxes, plus a fifth one (Caddy) that adds HTTPS. GitHub builds the boxes once, tests them, and the server downloads exactly those. How that works, step by step, is in [`docs/cloud/DEPLOYMENT.md`](cloud/DEPLOYMENT.md).

## Where things are

| Path | What it is |
| --- | --- |
| `app/web/src/App.tsx` | The map of addresses: which one shows which screen, and who may open it |
| `app/web/src/pages/` | One file per screen |
| `app/web/src/pages/Home.tsx`, `DonorGuide.tsx`, `components/home/` | The two public pages (home and donor guide) and their parts |
| `app/web/src/components/` | Reusable pieces (buttons, fields, layout) |
| `app/web/src/lib/compatibility.ts`, `eligibility.ts` | The logic behind the two tools in the donor guide, each with its tests |
| `app/web/src/api.ts` | The one helper every screen uses to call the API |
| `app/web/src/auth.tsx` | Remembers who is signed in |
| `app/web/src/pages/Stock.tsx`, `UnitDetail.tsx` | The stock screen, and the page of one bag with the lab's form |
| `app/web/src/pages/Requests.tsx`, `RequestNew.tsx`, `RequestDetail.tsx` | The list of hospital requests, the form to ask for blood, and one request from asking to delivery |
| `app/api/src/routes/` | The API addresses, grouped by topic |
| `app/api/src/routes/stock.ts`, `requests.ts` | Blood stock and hospital requests |
| `app/web/src/pages/Appeals.tsx`, `AppealPage.tsx`, `AppealNew.tsx`, `MyAppeals.tsx`, `AppealsManage.tsx` | The public board of appeals, one appeal, the form to post one, a person's own appeals and offers, and the blood bank's overview |
| `app/api/src/routes/appeals.ts`, `lib/appeals.ts` | Public appeals: the board, offers, direct requests, reports |
| `app/api/src/lib/stock.ts`, `requests.ts`, `compatibility.ts` | Counting stock, choosing bags for a request, which group is safe for whom |
| `app/api/src/routes/public.ts` | Totals for the home page. With the board of appeals, the only data that needs no login |
| `app/api/src/middleware/auth.ts` | Session and role checks |
| `app/api/src/lib/pii.ts` | Encrypting and fingerprinting personal data |
| `app/api/src/lib/credentials.ts` | Password rules, recovery codes |
| `app/api/src/lib/rules.ts` | Who may donate and how often, how long a bag keeps, the limits on a request |
| `app/api/src/prepare-db.ts` | Runs before the API starts: encrypts data left by an older version |
| `app/api/src/routes/google.ts`, `lib/google.ts` | "Continue with Google": optional second way to sign in. See `docs/network-security/GOOGLE-SIGN-IN.md` |
| `app/api/prisma/schema.prisma` | The database design |
| `app/api/src/seed.ts`, `seed-supply.ts` | Create the demo data: accounts and donors, then stock and requests |
| `app/api/src/api.test.ts`, `accounts.test.ts`, `public.test.ts`, `stock.test.ts`, `requests.test.ts`, `rides.test.ts`, `gifts.test.ts` | Automated tests of the API |
| `app/web/src/**/*.test.ts(x)` | Automated tests of the web app, including accessibility checks of the home page, the donor guide and the stock and request screens |
| `services/fake-nadra/` | The simulated ID service and its data generator |
| `services/fake-nadra/data/citizens.csv` | The 500 fake people, to open in Excel |
| `.github/workflows/ci.yml` | Runs the tests on GitHub after every push |

## Words you will meet

- **Front end**: the part that runs in the browser (React).
- **Back end**: the part that runs on the server (API and database).
- **Endpoint / route**: one address of the API, such as `/api/donors`.
- **Environment variable**: a setting given to a program from outside its code, such as a password. They live in `.env` files, which are never uploaded to GitHub.
- **Dependency**: someone else's code we use. Listed in `package.json`, installed with `npm install`.
- **Migration / db push**: updating the database tables to match the design.
- **Seed**: filling the database with starting data.
- **PII**: personally identifiable information. Data that points to one real person, such as a CNIC.
- **Encryption**: scrambling data with a key so that only someone with the key can read it.
- **Hash / fingerprint**: a one-way code made from a value. You can check a value against it, but not get the value back.
- **CI (continuous integration)**: a robot that runs the tests on every change.
