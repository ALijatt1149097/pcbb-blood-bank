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
| `POST /api/auth/login` | Check email and password, start a session |
| `GET /api/donors?search=khan` | Return donors matching "khan" |
| `POST /api/donors` | Register a new donor |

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

## How signing in works

1. You send your email and password to `POST /api/auth/login`.
2. The API finds your user and compares the password with the stored **hash**. A hash is a one-way scramble made by **bcrypt**. The real password is never stored, so even someone who steals the database cannot read passwords.
3. If it matches, the API creates a **JWT** (JSON Web Token): a small signed note saying "this is user X with role Y, valid for 8 hours". Only the server knows the signing secret, so nobody can forge one.
4. The token is placed in a **cookie** marked `httpOnly`, which means scripts on the page cannot read it. The browser sends it back with every request.
5. Sign-in attempts are limited to 10 per 15 minutes from one address, which slows down password guessing.

## Roles and permissions

| Role | Can see donors | Can register donors |
| --- | --- | --- |
| Super admin | Yes | Yes |
| Blood bank staff | Yes | Yes |
| Lab technician | Yes | No |
| Auditor | Yes | No |
| Hospital staff | No | No |
| Donor | No | No |

The web app hides menu items you cannot use, but that is only for convenience. The real check always happens in the API. Hiding a button is not security.

## What Docker does

Each of the four programs needs its own setup. **Docker** packages each one into a **container**: a sealed box with the program and everything it needs. `docker-compose.yml` lists the four boxes and how they connect, so `docker compose up` starts the whole system on any computer, and later on the cloud, in the same way.

The live copy on AWS runs the same four boxes, plus a fifth one (Caddy) that adds HTTPS. GitHub builds the boxes once, tests them, and the server downloads exactly those. How that works, step by step, is in [`docs/cloud/DEPLOYMENT.md`](cloud/DEPLOYMENT.md).

## Where things are

| Path | What it is |
| --- | --- |
| `app/web/src/pages/` | One file per screen |
| `app/web/src/components/` | Reusable pieces (buttons, fields, layout) |
| `app/web/src/api.ts` | The one helper every screen uses to call the API |
| `app/web/src/auth.tsx` | Remembers who is signed in |
| `app/api/src/routes/` | The API addresses, grouped by topic |
| `app/api/src/middleware/auth.ts` | Session and role checks |
| `app/api/prisma/schema.prisma` | The database design |
| `app/api/src/seed.ts` | Creates the demo data |
| `app/api/src/api.test.ts` | Automated tests |
| `services/fake-nadra/` | The simulated ID service and its data generator |
| `.github/workflows/ci.yml` | Runs the tests on GitHub after every push |

## Words you will meet

- **Front end**: the part that runs in the browser (React).
- **Back end**: the part that runs on the server (API and database).
- **Endpoint / route**: one address of the API, such as `/api/donors`.
- **Environment variable**: a setting given to a program from outside its code, such as a password. They live in `.env` files, which are never uploaded to GitHub.
- **Dependency**: someone else's code we use. Listed in `package.json`, installed with `npm install`.
- **Migration / db push**: updating the database tables to match the design.
- **Seed**: filling the database with starting data.
- **CI (continuous integration)**: a robot that runs the tests on every change.
