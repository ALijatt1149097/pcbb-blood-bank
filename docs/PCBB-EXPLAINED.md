# PCBB explained: the whole project in three levels

*Written 26 December 2026 for Ali Jatt. Checked against the code, the SRS and the public pages of both live sites on that day.*

## How to read this document

This document teaches the whole PCBB project to someone who has never built a web application. It is written in three levels. Each level describes the same system again, in more detail.

| Level | What you get | When you are done you can |
| --- | --- | --- |
| 1. Basics | What PCBB is, and every technology explained as an idea first, then where PCBB uses it | Explain the project to a teacher in plain words |
| 2. Advanced | The architecture, the data, the roles, the security rules, the cloud design, and why each decision was made | Answer "why did you build it this way?" in a viva |
| 3. Do it yourself | Real code from the repository explained line by line, plus every command to run, deploy and change it | Rebuild or change any part with your own hands |

Read Level 1 from start to finish once. In Levels 2 and 3 you can jump to the part you need.

Two conventions are used throughout:

- `text like this` is something real: a file path, a command or a piece of code. You can search the repository for it.
- A path such as `app/api/src/lib/pii.ts` always starts from the top folder of the repository.

**An honest note about "every single line".** The project holds about 26,000 lines of API code and a similar amount of web code. Printing and explaining each line would fill a book of roughly a thousand pages, and you would not be able to find anything in it. So Level 3 does this instead: it explains every line of the files that everything else is built on (the server start, the security chain, sign-in, encryption, the database design, the deploy scripts), then shows the pattern that all the other files follow, with one complete example of each kind. Once you can read those, you can read any file in the project, because the code itself is commented in plain English from top to bottom.

### There are two copies of PCBB

This is the first thing to understand, because it explains many differences you will see.

| | The university project | The live service |
| --- | --- | --- |
| Repository | `ALijatt1149097/pcbb-blood-bank` (public) | `ALijatt1149097/pcbb-live` (private) |
| Address | `https://13-238-138-219.sslip.io` | `https://pakistanblood.com` |
| Runs on | One AWS server in Sydney, five Docker containers | Vercel (the website) and Railway (the API and the database) |
| Data | Fake. 322 demo donors, 789 donations, 8 hospitals | Real people. 2 donors, 0 donations, 0 hospitals on 26 December |
| Sign-up | Open sign-up (the fake NADRA check is still in the code, switched off) | Email or Google plus your CNIC details. There is no NADRA service at all |
| Features | Everything, including the simulated parts (rides, gifts, payment, fake NADRA) | The real parts only. Rides, gifts and payment are removed. Blood bank and hospitals say "Coming soon" |
| Used for | The four courses: Cloud, Software Engineering, Network Security, HCI | Real donors |

The live service was copied from the university project on 22 December 2026 and then changed for real use. About 80 percent of the code is the same. This document explains the university project in full, because it is the complete one, and has a section on exactly what the live copy changes.

---

# Level 1: the basics

## 1. What PCBB is

PCBB stands for **Pakistan Central Blood Bank**. It is a made-up organisation. The software is a **blood bank management system**: one website (and an Android app that shows the same website) used by three groups of people.

- **Donors** create an account, see when they may give blood again, book a visit, carry a digital donor card, and answer people who need their blood group.
- **The blood bank** records every donation, tests every bag in the lab, watches the stock of each blood group, and answers hospitals.
- **Hospitals** ask for blood for a patient and follow the request until the bags arrive at the ward.

### The problem it solves

Without a system like this, three things go wrong in a blood bank.

1. **Nobody knows what is in the fridge.** Blood expires after 35 days. If stock is on paper, bags expire unused while another hospital has none.
2. **A family in an emergency has to find donors by phone and WhatsApp.** They post a phone number in public, strangers call, and nobody can check that the request is real.
3. **Personal data leaks.** A donor list holds national ID numbers, phone numbers, addresses and lab test results. A spreadsheet protects none of it.

PCBB answers each one.

1. Every donation becomes a numbered bag with an expiry date. Stock is counted per blood group, the oldest bag is used first, and a forecast warns before a group runs low.
2. A public board of **appeals** shows what blood is needed and where, without any name or phone number. A donor presses "I can donate", and only then do the two people see each other's number.
3. National ID numbers, phone numbers, addresses and lab results are encrypted in the database. Staff lists show a masked number such as `35202-*******-1`. Every sensitive action is written to a log.

### One project, four courses

The same system is the subject of four course reports. Each course looks at a different side of it.

| Course | What it looks at in PCBB |
| --- | --- |
| Software Engineering | Requirements (the SRS), the design, the code, about 1,000 automated tests, the pull request history |
| Cloud Computing | The AWS deployment: infrastructure as code, containers, HTTPS, the automatic deploy pipeline, backups, monitoring |
| Network Security | Encryption of personal data, sign-in protection, roles, the audit log, and a lab of seven virtual machines with a firewall and monitoring |
| HCI | The design of the screens: few words, keyboard and screen reader support, Urdu with right-to-left layout, dark mode, phone layouts |

### The big pieces, in plain words

Think of a restaurant.

- The **website** (also called the front end, or the web app) is the dining room and the menu. It is what people see and touch.
- The **API** (the back end) is the waiter and the kitchen rules. It decides what you are allowed to order.
- The **database** is the store room where everything is kept.
- The **side services** are outside suppliers the kitchen phones: a simulated national ID office (fake NADRA) and a simulated payment company (fake-pay).

One rule holds the whole design together: **the browser never talks to the database. It always goes through the API, and the API checks who you are first.** Hiding a button on a screen is never the protection. The check on the server is.

## 2. Every technology: the idea first, then where PCBB uses it

Each entry has two parts. **The idea** explains the thing as if you had never heard of it. **In PCBB** says where it is and what it does there.

### 2.1 The web itself

**The idea: client and server.** A *server* is a program that waits for questions. A *client* is a program that asks them. Your browser is a client. When you open a page, the browser sends a *request* and the server sends back a *response*. The language they speak is called **HTTP**. A request has a *method* (`GET` means "give me something", `POST` means "here is something new", `PUT` and `PATCH` mean "change this", `DELETE` means "remove this"), an *address* (such as `/api/donors`), and sometimes a *body* (the data being sent). A response has a *status code* (200 = fine, 201 = created, 400 = your input is wrong, 401 = sign in first, 403 = you are not allowed, 404 = not found, 409 = it changed while you were looking, 422 = a rule forbids it, 429 = too many tries, 500 = the server broke) and a body.

**The idea: HTML, CSS and JavaScript.** A web page is built from three languages. **HTML** says what is on the page (a heading, a button, a form). **CSS** says how it looks (colour, size, position). **JavaScript** makes it do things (react to a click, fetch data).

**The idea: JSON.** JSON is a simple text format for data, for example `{"fullName": "Sana Malik", "bloodGroup": "O+"}`. APIs send and receive JSON.

**The idea: API.** An *API* is a set of addresses that return data instead of pages. A *REST API* organises those addresses around things (`/api/donors`, `/api/requests/123`) and uses the HTTP methods to say what to do with them.

**In PCBB.** The browser loads the React app once. After that, every screen asks the API for JSON at addresses that start with `/api/`. The API has about 25 groups of addresses, listed in `app/api/src/app.ts`.

### 2.2 TypeScript

**The idea.** JavaScript lets you write `user.nmae` by mistake and only fails when a person clicks that button. **TypeScript** is JavaScript plus *types*: you declare that a `User` has an `email` and a `role`, and the editor underlines every mistake before you run anything. Before the code runs, TypeScript is *compiled* (translated) into plain JavaScript.

**In PCBB.** Both the web app and the API are written in TypeScript. Files end in `.ts` (logic) or `.tsx` (logic plus screen layout). The command `npm run build` runs the TypeScript compiler, `tsc`.

### 2.3 React

**The idea.** React is a JavaScript library for building screens out of small reusable pieces called **components**. A button is a component. A form field is a component. A whole page is a component made of smaller ones. Each component is a function that returns what should be on screen. When data changes, React redraws only the parts that changed. Three ideas cover most of what you will read:

- **Props** are the inputs you give a component, like `<Button variant="secondary">`.
- **State** (`useState`) is data a component remembers, like what is typed in a box.
- **Effects** (`useEffect`) run code when something changes, like loading donors when the page opens.

The layout is written in **JSX**, which looks like HTML inside JavaScript: `<Button type="submit">Sign in</Button>`.

**In PCBB.** The folder `app/web`. Each screen is one file in `app/web/src/pages/` (about 60 screens). Shared pieces are in `app/web/src/components/`. React version 18.

### 2.4 React Router

**The idea.** A normal website loads a new page from the server for every address. A React app is a *single-page application*: it loads once, and a *router* decides which component to show for the address in the browser's bar, without reloading.

**In PCBB.** `app/web/src/App.tsx` is the map: `/login` shows the `Login` screen, `/stock` shows `Stock`, and so on. A small wrapper called `Protected` sends a visitor who is not signed in to `/login`, and sends a signed-in person without the right role back to `/dashboard`.

### 2.5 Vite and Tailwind CSS

**The idea: Vite.** Browsers cannot run TypeScript or JSX directly. A *build tool* turns the source into plain HTML, CSS and JavaScript files. **Vite** does that, and while you develop it runs a local server that refreshes the page the moment you save a file.

**The idea: Tailwind.** Instead of writing a separate style sheet, you put short class names on the element: `rounded-lg` (round corners), `bg-white` (white background), `p-4` (padding).

**In PCBB.** `app/web/vite.config.ts` and `npm run dev` (development) or `npm run build` (final files into `app/web/dist`). Tailwind version 4.

### 2.6 Node.js and Express

**The idea: Node.js.** JavaScript was invented to run inside browsers. **Node.js** lets it run on a server instead, so the same language is used on both sides.

**The idea: Express.** Express is a small library for Node.js that makes it easy to say "when a `POST` arrives at `/api/auth/login`, run this function". Each such pair is a **route**. A request passes through a chain of small functions called **middleware** before it reaches its route. Each one does one job (read the cookie, check the role) and then either passes the request on or stops it with an error.

**In PCBB.** The folder `app/api`. Node.js version 22, Express version 4. Routes are in `app/api/src/routes/`, one file per topic. Shared logic is in `app/api/src/lib/`. The middleware that checks sign-in and roles is `app/api/src/middleware/auth.ts`.

### 2.7 zod (checking input)

**The idea.** Never trust what a browser sends. Before using any input, check its shape: is the email an email, is the number between 1 and 10? A *validation library* lets you describe the expected shape once and reject everything else with a clear message.

**In PCBB.** Every route that accepts input starts with a `zod` schema, for example `z.object({ email: emailField, password: passwordField })`. The shared field rules are in `app/api/src/lib/validation.ts`.

### 2.8 PostgreSQL

**The idea.** A **database** stores data so that it survives a restart and can be searched quickly. **PostgreSQL** is a *relational* database: data lives in **tables**, like spreadsheets with strict rules. Each *row* is one record (one donor), each *column* is one fact (blood group). Tables point at each other: a `Donation` row holds the id of its `Donor`. The language for asking questions is **SQL**. A **transaction** is a group of changes that happen all together or not at all. A **unique** rule on a column makes the database itself refuse a duplicate.

**In PCBB.** PostgreSQL version 16, with about 30 tables. The transaction and the unique rule do real work: "approve a request and reserve its bags" is one transaction, and "one account per CNIC" is a unique column.

### 2.9 Prisma

**The idea.** Writing SQL by hand inside code is slow and easy to get wrong. An **ORM** (object-relational mapper) lets code talk to the database with ordinary function calls. You describe the tables in one file, and the ORM creates the tables and gives you typed functions like `prisma.donor.findMany(...)`.

**In PCBB.** `app/api/prisma/schema.prisma` describes every table. `npx prisma db push` makes the real database match that file. Prisma also blocks an attack called **SQL injection**: whatever a person types is always sent to the database as data, never as a command.

### 2.10 Cookies, sessions and JWT

**The idea: the problem.** HTTP has no memory. Each request arrives alone. So how does the server know that this request comes from the person who signed in a minute ago?

**The idea: cookie.** A cookie is a small piece of text the server gives the browser. The browser sends it back with every later request to the same site. Three flags make it safer: `httpOnly` (page scripts cannot read it), `secure` (only sent over HTTPS), `sameSite` (not sent when another website submits a form to yours).

**The idea: JWT.** A **JSON Web Token** is a small signed note, for example "this is user X, valid for 8 hours". The server signs it with a secret only it knows. Anyone can read the note, but nobody can change it or forge one without the secret.

**In PCBB.** After a correct sign-in the API puts a JWT into a cookie named `pcbb_session`. On every request `requireAuth` reads the cookie, checks the signature, and then also looks the user up in the database: the account must still exist, must not be turned off, and its password must not have changed since the token was made. That last check is why changing a password signs out every other device.

### 2.11 bcrypt (storing passwords)

**The idea.** A **hash** is a one-way scramble. From a password you can compute the hash, but from the hash you cannot get the password back. A server stores only the hash. At sign-in it hashes what you typed and compares. **bcrypt** is a hash made for passwords: it is slow on purpose, so an attacker who steals the database can try only a few guesses per second.

**In PCBB.** `app/api/src/lib/credentials.ts`. Twelve rounds of bcrypt. Rules for a new password: at least 10 characters, at least one letter and one number, not on a list of common passwords, and not containing your name, email or CNIC.

### 2.12 AES-256-GCM (encryption)

**The idea.** **Encryption** scrambles data with a **key**. With the key you can unscramble it. Without the key it is meaningless. **AES** is the standard encryption method used worldwide. **256** is the key length in bits. **GCM** is the mode of use, and it adds a second benefit: if anyone changes even one character of the stored text, decryption fails instead of producing wrong data. That is called *authenticated* encryption.

**In PCBB.** `app/api/src/lib/pii.ts`. CNIC, phone, address, father's name, date of birth and lab results are encrypted before they are saved. In the database these columns end in `Enc` and look like `v1.vQRy_H-CcJ…`. The key is in an environment variable (`PII_ENCRYPTION_KEY`), never in the database. So a stolen copy of the database, or of a backup, shows no personal data.

### 2.13 HMAC (fingerprints)

**The idea.** Encrypted text is different every time, so the database cannot search it or refuse duplicates. A **keyed hash** (HMAC) solves that: the same input and the same secret key always give the same fixed code, and nobody can compute that code without the key.

**In PCBB.** Next to the encrypted CNIC, PCBB stores a *fingerprint* of it (`cnicHash`), made with a second key (`PII_INDEX_KEY`). That is how the API finds a person by CNIC and how the database enforces "one account per CNIC", without ever storing the CNIC in readable form.

### 2.14 Rate limiting

**The idea.** An attacker guesses passwords by trying thousands. A **rate limit** allows only a few tries per period from one internet address, then answers 429 "too many".

**In PCBB.** Ten sign-in attempts per 15 minutes per address. Failed identity checks are also counted per CNIC (five per hour), which still works when the attacker spreads the guesses over many addresses.

### 2.15 Security headers and CSP

**The idea.** A server can send instructions to the browser along with a page. The most important is the **Content Security Policy** (CSP): a list of where the page may load scripts, styles and pictures from. If an attacker manages to put a script tag on a page, the browser refuses to run it because it is not from an allowed place.

**In PCBB.** The API adds standard headers with a library called `helmet`. The web server sends `default-src 'self'`, which means "load code only from this site". That is why PCBB hosts its own fonts and draws its own map: nothing is loaded from another website (the one exception is OpenStreetMap map pictures on the live map screen).

### 2.16 Docker

**The idea.** A program needs the right version of Node.js, the right libraries, the right settings. "It works on my machine" is the classic problem. **Docker** packages a program together with everything it needs into an **image**. Running an image gives a **container**: a sealed box that behaves the same on any computer. A `Dockerfile` is the recipe for building an image.

**In PCBB.** Three images are built: `pcbb-api`, `pcbb-web` and `pcbb-fake-nadra`. The recipes are `app/api/Dockerfile`, `app/web/Dockerfile` and `services/fake-nadra/Dockerfile`. The database uses the ready-made image `postgres:16-alpine`.

### 2.17 Docker Compose

**The idea.** A real system is several containers that must find each other. **Docker Compose** reads one file that lists the containers, their settings and their networks, and starts them all with one command.

**In PCBB.** Two files. `docker-compose.yml` at the top of the repository builds the images from source and is for your laptop. `infra/prod/docker-compose.yml` downloads images that were already built and tested, and is for the live server.

### 2.18 nginx

**The idea.** **nginx** is a fast web server. It can hand out files (the built React app) and it can act as a **reverse proxy**: receive a request and pass it on to another program behind it.

**In PCBB.** nginx runs inside the `web` container (`app/web/nginx.conf`). It serves the React files, passes everything under `/api/` to the API container, and adds the security headers. It also has a second private door on port 8081 that leads only to two Google addresses, which is explained under Google sign-in.

### 2.19 HTTPS, certificates and Caddy

**The idea: HTTPS.** Plain HTTP can be read by anyone between you and the server (the café Wi-Fi, for example). **HTTPS** encrypts the conversation with a protocol called **TLS**. To prove it really is the site you asked for, the server shows a **certificate**, issued by a trusted authority. **Let's Encrypt** is an authority that issues certificates for free.

**The idea: Caddy.** **Caddy** is a web server that gets a Let's Encrypt certificate by itself, renews it before it expires, and redirects `http://` to `https://`.

**In PCBB.** On the AWS server, Caddy is the front door (`infra/prod/Caddyfile`). It is the only container the internet can reach. It passes requests to nginx.

### 2.20 AWS and its pieces

**The idea: cloud.** Instead of buying a server, you rent one by the hour from a company that owns data centres. **AWS** (Amazon Web Services) is the largest such company.

| AWS piece | The idea | In PCBB |
| --- | --- | --- |
| **EC2** | A rented virtual computer | One Ubuntu 24.04 server, size `t3.micro`, in Sydney. It runs Docker |
| **VPC and subnet** | Your own private network inside AWS | One network with one public subnet |
| **Security group** | A firewall around the server | Lets in ports 80 and 443 only. There is no SSH port |
| **Elastic IP** | A fixed public address | The site keeps its address after a restart |
| **S3** | File storage | Keeps the daily database backups off the server |
| **CloudWatch** | Logs and alarms | Container logs, a "server down" alarm, a "very busy" alarm |
| **Systems Manager (SSM)** | Tools to manage a server without logging in | *Parameter Store* holds secrets encrypted. *Session Manager* gives a terminal in the browser. *Run Command* runs the deploy script |
| **IAM** | Who may do what inside AWS | Two roles: one for the server, one for GitHub |
| **CloudFormation** | Builds all of the above from one text file | `infra/aws/pcbb.yaml`. This is called **infrastructure as code** |
| **Budget** | A spending alert | Emails before the bill surprises you |

### 2.21 Git, GitHub and pull requests

**The idea.** **Git** records every change to the code as a **commit**, so you can see history and go back. A **branch** is a separate line of work. **GitHub** stores the repository online. A **pull request** (PR) proposes to merge a branch into the main branch, shows exactly what changed, and runs the tests first.

**In PCBB.** The main branch is `main`. Every feature arrived as a pull request (48 so far). Merging into `main` is what triggers a deploy.

### 2.22 GitHub Actions, CI and CD

**The idea.** **CI** (continuous integration) means a robot runs all the tests on every change. **CD** (continuous deployment) means that when the tests pass, the robot also puts the new version live. **GitHub Actions** is GitHub's robot. You describe the steps in a *workflow* file.

**In PCBB.** `.github/workflows/ci.yml` runs on every pull request: API tests, web tests, build the Docker images, start the whole system twice and check it. `.github/workflows/deploy.yml` runs on every push to `main`: the same tests, then publish the images to GitHub's image store (`ghcr.io`), then tell the AWS server to switch to the new version, then check the live site.

### 2.23 OAuth, OpenID Connect and "Continue with Google"

**The idea.** You want to let people sign in with their Google account, but your site must never see their Google password. **OAuth 2.0** is the standard for that, and **OpenID Connect** (OIDC) is the part of it that answers "who is this person?". The flow: your site sends the person to Google's own page. They sign in there. Google sends them back to your site with a one-time *code*. Your server exchanges that code (plus a secret only your server has) for a signed statement called an **ID token**, which says "this is Google account number 1234". **PKCE** is an extra lock that stops a stolen code from being used by someone else.

**In PCBB.** `app/api/src/routes/google.ts` and `app/api/src/lib/google.ts`. Google replaces the password only. A new person still has to give their CNIC details once. PCBB matches a Google account by its permanent number (`sub`), never by email address, because an email address can change hands.

The same OIDC idea is used a second time, in the other direction: GitHub Actions proves to AWS which repository it is with a short-lived OIDC token, so no AWS password is stored in GitHub.

### 2.24 Vercel and Railway (the live service only)

**The idea.** These are *platforms* that run your code without you managing a server. You connect a GitHub repository, and every push is built and put live. **Vercel** is made for websites. **Railway** runs back-end programs and databases.

**In PCBB.** `pakistanblood.com` is served by Vercel, which builds `app/web` from the `pcbb-live` repository. Vercel passes everything under `/api` to the API on Railway (in Amsterdam), together with a secret header. Railway also runs the PostgreSQL database.

### 2.25 The Android app

**The idea.** A **WebView** is a browser window inside an app, without the address bar. An app built this way shows the website, so the two can never disagree.

**In PCBB.** `app/android`, written in Kotlin. It shows the live site. Details are in `docs/ANDROID-APP.md`.

### 2.26 Urdu, right-to-left and dark mode

**The idea.** **Internationalisation** (i18n) means the words on screen are not fixed in the code. Each sentence passes through a function that returns it in the chosen language. Urdu is written right to left (**RTL**), so the whole layout mirrors.

**In PCBB.** Every sentence on screen is wrapped as `t('Sign in')`. The Urdu words are in `app/web/src/lib/i18n-ur.ts`. The typeface is Noto Nastaliq Urdu, hosted by the site itself. Dark mode is one extra style sheet, `app/web/src/theme-dark.css`.

### 2.27 Automated tests

**The idea.** A **test** is a small program that uses your code and checks the answer. Running hundreds of them after every change tells you at once if you broke something.

**In PCBB.** The test tool is **Vitest**. The API tests (files ending `.test.ts` in `app/api/src`) call the real routes against a real test database. The web tests draw screens in a pretend browser and include accessibility checks with a tool called `axe`. The repository's README counts 649 API tests and 423 web tests.

### 2.28 The network security lab tools

These are not part of the app. They are the tools around it in the lab on your laptop.

| Tool | The idea | In the PCBB lab |
| --- | --- | --- |
| **VMware Workstation** | Runs several *virtual machines* (pretend computers) on one laptop | Seven VMs on four private networks |
| **pfSense** | A firewall and router that runs as its own machine | The only door between the four networks. It decides who may reach what |
| **Segmentation** | Splitting a network into rooms, so a break-in in one room cannot walk into the next | SERVERS, STAFF, MGMT (management) and OUTSIDE |
| **Snort** and **Suricata** | *Intrusion detection systems*. They read network traffic and raise an alert when it matches a known attack pattern | Snort on the PCBB server with six custom rules, Suricata on the firewall |
| **Wazuh** | A *SIEM*: it collects logs from every machine in one place and raises alerts | The MONITOR machine. Three custom rules alert on refused sign-ins |

---

# Level 2: how it is built, and why

## 3. The architecture

### 3.1 The picture

![The university project on AWS: browser, Caddy, web, API, database, side services, GitHub and the AWS services around the server](images/pcbb-architecture-aws.png)

Read the picture from left to right.

1. The **browser** (or the Android app, which is a browser in a frame) talks HTTPS to the server. Nothing else on the server can be reached from the internet.
2. **Caddy** unwraps HTTPS and passes the request to the `web` container.
3. **web** is nginx. If the address is a file of the React app, nginx answers itself. If it starts with `/api/`, nginx passes it to the `api` container.
4. **api** is the Node.js program. It checks who is asking, applies the rules, and reads or writes the database.
5. **db** is PostgreSQL. Only the API can reach it.
6. **fake-nadra** and **fake-pay** are the two simulated outside services.

The three red boxes are **Docker networks**. A container can only talk to containers on a network it shares. `edge` holds Caddy and web. `app` holds web, api and fake-pay. `data` holds api, db and fake-nadra. The last two are marked `internal`, which means containers on them cannot open a connection to the internet at all. So even if someone broke into the API, it could not send the database out.

### 3.2 One request, step by step

A blood bank worker opens the stock screen. This is everything that happens.

```
Browser                Caddy            web (nginx)         api (Express)            db
   |  GET /stock         |                  |                    |                    |
   |-------------------->|----------------->|  no such file,     |                    |
   |<------- index.html (the React app) ----|  send index.html   |                    |
   |  React Router sees "/stock", draws the Stock screen         |                    |
   |  GET /api/stock/summary  (cookie pcbb_session attached)     |                    |
   |-------------------->|----------------->|------------------->|                    |
   |                     |                  |   helmet: add security headers          |
   |                     |                  |   express.json, cookieParser            |
   |                     |                  |   requireAuth: verify the token,        |
   |                     |                  |      look the user up  ---------------->|
   |                     |                  |   requireRole: is this role allowed?    |
   |                     |                  |   route: count bags per group --------->|
   |<------------------- JSON: {"groups":[{"bloodGroup":"O+","available":14},...]} ---|
   |  React puts the numbers on the screen                       |                    |
```

Two things to notice. The cookie travels by itself: the screen's code never touches it. And the role check happens on the server, after the screen has already been drawn. If a hospital user typed `/stock` by hand, the web app would send them back to the dashboard, but even if they got past that, the API would answer 403.

### 3.3 The sign-in flow

1. The person types email and password. The web app sends `POST /api/auth/login`.
2. A rate limiter counts this attempt (10 per 15 minutes per address).
3. The API finds the user by email and compares the password with the stored bcrypt hash. When no such user exists, it still runs a comparison against a dummy hash, so the answer takes the same time either way. An attacker cannot tell from the timing which emails exist.
4. Wrong: the answer is 401 "Wrong email or password" and a `LOGIN_FAILED` line goes into the audit log.
5. Right, but the account was turned off by an admin: 403, and a `LOGIN_REFUSED` line.
6. Right: the API signs a JWT that holds the user's id and their `tokenVersion`, and puts it in the `pcbb_session` cookie (`httpOnly`, `sameSite=lax`, `secure` on the live site, valid 8 hours). A `LOGIN` line goes into the audit log.
7. From now on every request carries the cookie, and `requireAuth` checks it as described in section 2.10.

### 3.4 The "Continue with Google" flow

```
Browser                     PCBB API                              Google
   | click "Continue with Google"                                    |
   |--- GET /api/auth/google/start -->|                              |
   |<-- redirect + short-lived cookie-|  (state, nonce, PKCE secret) |
   |--------------- the person signs in on Google's own page ------->|
   |<-------------- sent back with a one-time code + state ----------|
   |--- GET /api/auth/google/callback?code&state -->|                |
   |                                  |-- code + client secret + PKCE verifier -->|
   |                                  |<-- ID token (a signed statement) ---------|
   |                                  |  check signature, audience, nonce         |
   |<-- signed in, or "One more step" |                              |
```

- **state** is a random value PCBB makes and expects back. It stops another website from pushing a sign-in into your browser.
- **nonce** is a second random value that must appear inside the ID token. It stops an old token from being replayed.
- **PKCE** means PCBB sends Google a hash of a secret at the start and the secret itself at the end. A stolen code is useless without it.
- If the Google account is already connected to a PCBB account, the person is signed in. If not, they see "One more step" and give their CNIC details once. PCBB never links by email address.

On the AWS server the API has no internet access, so its two calls to Google leave through nginx's private port 8081, which leads to exactly two Google addresses and nowhere else. The automatic checks prove this on every pull request.

## 4. The data model

The database design is one file, `app/api/prisma/schema.prisma` (about 1,150 lines, 32 tables, all commented). These are the tables, grouped by what they are for.

| Group | Tables | What they hold |
| --- | --- | --- |
| People | `User`, `Hospital`, `PartnerShop` | Every login (staff and public), the hospitals, the partner fruit shops |
| Donors and donations | `Donor`, `Donation`, `DonorPreference` | The donor register, each donation, each donor's alert choices |
| Stock | `BloodUnit` | One row per bag: number, group, expiry date, status, encrypted lab result |
| Hospital requests | `BloodRequest`, `RequestEvent`, `Payment` | A request, every step it went through, the simulated fee |
| Public appeals | `Appeal`, `AppealOffer`, `AppealReport`, `AppealCheck`, `LivePosition` | Appeals, donors' offers, reports of bad appeals, the "checked by the blood bank" mark, live map positions |
| Rides and gifts | `Ride`, `RideEvent`, `GiftVoucher` | A donor's ride and its steps, thank-you gift codes |
| Alerts and care | `DonorAlert`, `AlertDelivery`, `FamilyMember`, `CarePlan`, `CarePlanDonor` | Emergency alerts and who received them, the family circle, thalassaemia care plans and their regular donors |
| Visits | `Appointment`, `DonorCard` | Booked visits and the QR donor card |
| Drives and community | `BloodDrive`, `DriveSignup`, `CommunityProfile`, `Referral` | Blood drives and sign-ups, university and invites |
| System | `AuditLog`, `Setting`, `FailedIdentityCheck` | The activity log, site settings, failed identity checks per CNIC |

### The two most important tables

**`User`** is a login. Key columns: `email` (unique), `passwordHash`, `role`, `hospitalId` (for hospital staff), `cnicHash` (unique fingerprint, the reason one CNIC holds one account), `cnicEnc` (the CNIC, encrypted), `recoveryCodeHash`, `googleSub` (unique), `tokenVersion`, `disabledAt`.

**`Donor`** is a person's blood record. Key columns: `cnicHash` (unique), `cnicEnc`, `fullName`, `fatherNameEnc`, `dateOfBirthEnc`, `phoneEnc`, `addressEnc`, `bloodGroup`, `city`, `lastDonationAt`, `userId` (the person's own login, if they have one).

They are separate on purpose. Staff can register a donor who has no login. Later, if that person creates an account with the same CNIC, the existing donor record is attached to the new login instead of making a second one. The fingerprint `cnicHash` is what joins them.

### How the rows connect

```
Hospital 1---* User *---1 PartnerShop
User 1---0..1 Donor 1---* Donation 1---0..1 BloodUnit *---0..1 BloodRequest *---1 Hospital
                 |                                              BloodRequest 1---* RequestEvent
                 |---* AppealOffer *---1 Appeal 0..1---1 BloodRequest (when a hospital posts one)
                 |---* Appointment, DonorCard, Ride, GiftVoucher, AlertDelivery, CarePlanDonor
```

Read `1---*` as "one has many". One donor has many donations. Each donation makes at most one bag. A bag belongs to at most one hospital request.

### The life of a bag and of a request

A bag (`UnitStatus`): `QUARANTINE` (collected, waiting for the lab) then `AVAILABLE` (five tests clear) then `RESERVED` (set aside for a request) then `ISSUED` (sent). From any point it can become `DISCARDED` (a test reacted, damaged, removed). "Expired" is not a stored status. It is worked out from the expiry date each time stock is counted, so there is no nightly job that could be forgotten.

A request (`RequestStatus`): `PENDING` then `APPROVED` then `DISPATCHED` then `DELIVERED`. Side exits are `REJECTED` (by the blood bank) and `CANCELLED` (by the hospital).

### Changing the database

There are no migration files. The command `prisma db push` compares the schema file with the real database and applies the difference. A small program, `app/api/src/prepare-db.ts`, runs first on every start and handles the few changes `db push` cannot do by itself (for example, encrypting columns left by an older version, or adding a new unique column to a table that already has rows).

## 5. Roles, permissions and rules

### 5.1 The seven roles

| Role | Who | What they can do |
| --- | --- | --- |
| `SUPER_ADMIN` | The system administrator | Everything bank staff can, plus the admin control panel: staff accounts, hospitals, site settings, the activity log, system health |
| `BANK_STAFF` | Blood bank staff | Register donors, record donations, see full donor details, remove bags, approve and send hospital requests, work the donation desk, send emergency alerts, approve drives, take down bad appeals |
| `LAB_TECH` | Lab technician | See bags and record the five screening tests. Sees donors with CNIC and phone masked |
| `HOSPITAL_STAFF` | A hospital's staff | Ask for blood, cancel, confirm delivery, pay the simulated fee, post appeals for their hospital. Sees only their own hospital's requests and only stock totals |
| `DONOR` | The public | Their own record only: appointments, donor card, rewards, rides, gifts, family circle, appeals and offers, community |
| `AUDITOR` | An inspector | Read almost everything, change nothing. Sees donors masked. Reads the activity log |
| `PARTNER_SHOP` | A partner fruit shop | Check and redeem thank-you gift codes at the till. Nothing else |

A person who creates their own account always gets `DONOR`. Staff accounts are made by a super admin in the control panel. The admin never sets or sees a staff password: the system prints a one-time code, valid for 24 hours and for five wrong tries, and the member of staff chooses their own password with it at `/set-password`.

### 5.2 How a permission is enforced

Every route names the roles it allows, right where it is defined:

```ts
const bankOnly = requireRole('SUPER_ADMIN', 'BANK_STAFF');
requestsRouter.post('/:id/approve', bankOnly, handle(async (req, res) => { ... }));
```

For "own records only" the route adds a condition to the database query using the signed-in user's own id or hospital, never a value the browser sent. A hospital asking for another hospital's request gets "not found", the same answer as for a request that does not exist, so it learns nothing.

The web app has matching helpers in `app/web/src/auth.tsx` (`canSeeStock`, `canRequestBlood` and so on). They only decide what to show. They are not the protection.

### 5.3 The business rules

All in one file, `app/api/src/lib/rules.ts`, so a rule is changed in one place.

| Rule | Value |
| --- | --- |
| Donor age | 18 to 65 |
| Days between donations | 84 (12 weeks) |
| Minimum haemoglobin | 12.5 g/dL |
| Donation volume | 350 to 500 ml, usually 450 |
| Shelf life of a bag | 35 days |
| "Use first" warning | 7 days or fewer left |
| A group is "running low" | fewer than 5 usable bags |
| Screening tests on every bag | HIV, hepatitis B, hepatitis C, syphilis, malaria |
| Bags per hospital request | at most 10, needed within 30 days |
| Bags per public appeal | at most 10, needed within 14 days |
| Open appeals at once | 2 per person, 20 per hospital |
| Open offers per donor | 3 |
| Offers an appeal accepts | 3 per bag still needed |
| Direct requests | 5 donors per bag |

Other rules live next to their feature: four chairs per half-hour appointment slot, 100 points for a donation and 20 more for a kept appointment, and so on.

### 5.4 Rules that changed during the project

- **Identity check at sign-up.** First: a new person had to match a record at the (fake) NADRA service. Since 23 December 2026 (pull request 47): open sign-up. The person types name, gender and city, and the account is marked "Not verified". One CNIC still holds one account. The strict check is still in the code, behind one setting: `SIGNUP_ID_CHECK=nadra`. You can show both modes in the Network Security viva.
- **Who books a ride.** First the donor booked their own ride. Then you asked that the person who needs the blood can send a ride to the donor, picked up from the donor's phone location, with a live map (pull request 29).
- **Donations for an appeal.** At first a donation given at a hospital for a public appeal was not recorded. Now both the donor and the person who asked confirm it, and it counts for the 84-day rule (pull request 32).
- **Network Security lab.** The first plan had a deliberately weak copy of the app. That was dropped. The lab runs the normal PCBB behind a firewall and monitoring.

## 6. Security and personal data

### 6.1 What counts as personal data

CNIC, phone number, address, father's name, date of birth, the card's issue date, lab test results, and live map positions. These are **PII** (personally identifiable information).

### 6.2 The layers of protection

| Threat | What answers it | Where |
| --- | --- | --- |
| Someone copies the database or a backup | PII columns are encrypted with AES-256-GCM. The key is not in the database | `lib/pii.ts`, columns ending `Enc` |
| Someone moves an encrypted value into another column | Each encryption is bound to a label such as `donor.phone`. It will not decrypt anywhere else | `cipher.setAAD(label)` in `lib/pii.ts` |
| Password guessing from one computer | 10 tries per 15 minutes per address | `limiter()` in `lib/http.ts` |
| Guessing someone's card details from many computers | 5 failed checks per CNIC per hour, counted in the database | `lib/throttle.ts` |
| Stolen database, passwords | Only bcrypt hashes are stored | `lib/credentials.ts` |
| Finding out who has an account | Every failed sign-in, sign-up or recovery gets one general message, and takes the same time | `routes/auth.ts` |
| A stolen session cookie | `httpOnly`, `secure`, `sameSite`, 8 hours. Changing the password or turning the account off ends it at once | `middleware/auth.ts` |
| A staff member looks at data they do not need | Masked lists. Lab and auditor see masked CNIC and phone. Hospitals see no donor names | `maskCnic`, `maskPhone`, the routes |
| A hospital reads another hospital's requests | The hospital id comes from the session, and is added to every query | `routes/requests.ts` |
| SQL injection | Prisma sends input as data | every query |
| A script injected into a page | CSP `default-src 'self'`, React escapes text by default | `nginx.conf`, `vercel.json` |
| Traffic read on the network | HTTPS everywhere, HSTS for a year | `Caddyfile` |
| A break-in at one container | Three networks, no internet for app and data, containers with all Linux capabilities dropped, read-only where possible | `infra/prod/docker-compose.yml` |
| A forged donor card or gift code | The QR code holds a random number and a server signature, no name or CNIC. A gift code works once | `lib/donorCard.ts`, `lib/gifts.ts` |
| A forged "payment succeeded" message | The gateway signs each message with a shared secret, and the API checks it | `lib/payments-signature.ts` |
| An admin misusing power | Re-enter your password to give or remove super admin. The last working super admin cannot be removed. Every admin action is logged | `routes/admin.ts` |
| "Who did this?" | The audit log: who, what, when, from which address. It never holds a full CNIC, a password or a code | `lib/audit.ts`, table `AuditLog` |

### 6.3 Getting back into an account without email

PCBB sends no email or SMS, so it cannot send a reset link. Instead the person proves who they are twice: the three card details (CNIC, date of birth, issue date), and a secret. The secret is the **recovery code** shown once at sign-up (about 99 bits of randomness, stored only as a fingerprint), or a 15-minute one-time code that blood bank staff issue at the counter. After a reset, a new recovery code replaces the old one and every signed-in device is signed out.

## 7. The cloud deployment on AWS

### 7.1 The design in one paragraph

One CloudFormation template (`infra/aws/pcbb.yaml`) creates everything: a small network, a firewall, one Ubuntu server with a fixed address, a backup bucket, a log group, two alarms, a budget, and the two roles. The server sets itself up on first boot (`infra/prod/setup-server.sh`): it installs Docker, makes random secrets, downloads the images and starts them with Docker Compose. After that, every push to `main` is tested, built and deployed by GitHub Actions without anyone logging in to the server.

### 7.2 The facts of your stack

| Item | Value |
| --- | --- |
| AWS region | Sydney (`ap-southeast-2`). Fixed by AWS for accounts made in Pakistan with the new sign-up |
| Stack name | `pcbb` |
| Server | `t3.micro`, Ubuntu 24.04 |
| Site address | `https://13-238-138-219.sslip.io` (sslip.io is a free service that turns that name into the IP address 13.238.138.219, so you get HTTPS without buying a domain) |
| Secrets | In Parameter Store under `/pcbb/prod/`, encrypted: the database password, the JWT secret, the two PII keys, the demo password, the payment keys, the two Google values |
| Running since | 22 December 2026 |
| Cost | About 0.50 US dollars a day, 15 a month. A stopped server still costs about 5 a month, so deleting the stack is the way to pause |

No secret is printed in this document. To read one, open Parameter Store in the AWS console.

### 7.3 The deploy pipeline

```
You merge a pull request into main
        |
        v
GitHub Actions, job "Test"      API tests, web tests, build images, run the whole
        |                       system twice (laptop setup and live setup), smoke test
        v
job "Publish" (three in parallel)   build pcbb-api, pcbb-web, pcbb-fake-nadra and
        |                           upload to ghcr.io, tagged with the commit id
        v
job "Deploy to AWS"             1. GitHub gives the job a short-lived OIDC token
        |                       2. AWS swaps it for 1-hour credentials for one role
        |                       3. that role may do one thing: run the deploy command
        v                          on the PCBB server (SSM Run Command)
The server runs infra/prod/deploy.sh <commit id>
        |                       git checkout that commit, add any missing secret,
        |                       docker compose pull, up, wait until healthy,
        v                       load demo data if its version number went up
job step "Check the live site"  infra/prod/smoke-test.sh against the public address
```

Why it is built this way:

- **No stored AWS password.** GitHub proves which repository it is with a token that lasts minutes. There is nothing in GitHub to steal.
- **The image that was tested is the image that runs.** The server never builds anything. It downloads the exact images made from that commit.
- **Rollback is one click.** Run the Deploy workflow by hand and paste the id of an older commit. Its images still exist.
- **Only `main` can go live.** The deploy script refuses a commit that is not on `main`.

### 7.4 Backups, logs and alarms

- `infra/prod/backup.sh` runs once a day. It dumps the whole database with `pg_dump`, compresses it, keeps the newest seven on the server and uploads each to the S3 bucket.
- Container logs go to CloudWatch, so they survive if the server is lost.
- Two alarms: the server failed its health checks for three minutes, or it was very busy for fifteen minutes.

## 8. The live service: pakistanblood.com

![pakistanblood.com: browser, Vercel, Railway API, Railway Postgres](images/pcbb-architecture-live.png)

This is the copy for real donors. It comes from the private repository `ALijatt1149097/pcbb-live` (last change 23 December 2026, commit `906ae14`).

### 8.1 How it is deployed

| Part | Where | Details |
| --- | --- | --- |
| Website | Vercel, project `pcbb-live` | Builds `app/web` with Vite. Domains: `pakistanblood.com`, `www.pakistanblood.com` (redirects to the first), `pcbb-live.vercel.app` (redirects to the first) |
| API | Railway, project `pcbb-live`, service `api`, region Amsterdam | Builds `app/api`. Start command `npm run start:live`. Health check `/api/health` |
| Database | Railway Postgres | Reached only by the API through `DATABASE_URL` |
| Deploys | Automatic | A push to `main` of `pcbb-live` rebuilds both |

`npm run start:live` runs four programs in order: `prepare-db` (data fixes), `prisma db push` (update the tables), `first-admin` (make the first administrator if there is none, and print a one-time code in the log), then the server.

### 8.2 The front door

Visitors only ever talk to Vercel. The file `app/web/vercel.json` does the job that Caddy and nginx do on AWS: it sets the security headers and passes `/api/...` to Railway. Railway's own address is public too, so someone could try to skip Vercel and invent a fake "visitor address" to dodge the rate limits. To stop that, Vercel adds a secret header (`x-pcbb-edge-key`) to every request it forwards, and the API refuses any request without it (`app/api/src/middleware/frontDoor.ts`). The secret is the variable `EDGE_KEY`, set to the same value on both sides.

### 8.3 What the live copy changed

| Area | University project | Live service |
| --- | --- | --- |
| Identity | Fake NADRA service (now switched off) | No NADRA at all. The person types their own details. Recovery asks for the same card details again plus the recovery code or password |
| First admin | Created by the demo data | Created from `FIRST_ADMIN_EMAIL` with a one-time code |
| Demo data | 322 donors and so on | None. No seed scripts |
| Removed | | Rides, gifts, partner shops, simulated payment, fake-nadra, fake-pay |
| Added | | Delete my account (removes everything that identifies the person, keeps the anonymous blood record), an Android app page at `/app`, donation centres set from a `CENTRES` variable, open to search engines |
| Home page | "Blood bank" and "Hospitals" are live sides | Both say "Coming soon" |
| Google sign-in | Its own Google client, for the sslip.io address | A separate Google client, redirect to `pakistanblood.com` |
| Checks on GitHub | API tests, web tests, containers, library report | API tests, web tests, library report (there are no containers) |

### 8.4 What the public pages show today (26 December 2026)

- `https://pakistanblood.com/` loads the home page: "Every drop accounted for", live totals of 2 donors, 0 donations and 0 hospitals, "Sign up with Google or an email, and your CNIC details".
- `/api/health` answers `{"status":"ok"}`. `/api/appeals` answers an empty board. `/api/map` answers the list of cities. `/privacy` loads. "Continue with Google" redirects to Google with the redirect address `https://pakistanblood.com/api/auth/google/callback`.
- `https://13-238-138-219.sslip.io/` loads the same home page design with the demo totals: 322 donors, 789 donations, 8 hospitals.

Only public pages were opened. Nobody was signed in and no form was submitted.

## 9. The key decisions, and the changes over time

### 9.1 Decisions and their reasons

| Decision | Why |
| --- | --- |
| React + Node.js + PostgreSQL | Your choice on 21 December. One language (TypeScript) on both sides, and the most common stack to learn |
| AWS, not Azure | Your choice on 21 December |
| One server with Docker Compose, not Kubernetes or many services | Cheapest, simplest to explain, and the laptop and the cloud run the same file format |
| A cookie with a JWT, not a token kept by page scripts | A script injected into a page cannot read an `httpOnly` cookie |
| Check the user in the database on every request | A role change, a password change or "turn this account off" takes effect at the next click |
| Encrypt PII in the application, not only the disk | Disk encryption protects a stolen disk. It does not protect a database dump or a backup file. Column encryption does |
| A separate fingerprint key | If one key leaks, the other still protects |
| No patient names anywhere | The blood bank does not need them. Data that is not stored cannot leak |
| "Expired" and "missed" are calculated, not stored | No nightly job that could fail silently |
| Every state change is "only if it is still in the state I saw" | Two people pressing a button at the same moment cannot do something twice |
| All outside services are simulated | Your rule: all data fake, payment simulated. Also no public API exists for Bykea or inDrive |
| Self-hosted fonts, self-drawn map and QR code | The CSP can stay `default-src 'self'`, and no other company learns who visits |
| Staff set their own password with a one-time code | A password two people know proves nothing about who signed in |
| The live service is a separate repository | Real people's data must not share a database, keys or deploy with coursework and fake data |

### 9.2 The history, pull request by pull request

| When (December 2026) | Pull requests | What arrived |
| --- | --- | --- |
| 21 | first push, 1, 9 | Slice 1: sign-in, six roles, the donor register, fake NADRA, the React screens, Docker Compose. Then the AWS deployment |
| 22 morning | 10, 11 | Slice 2: create your own account with the NADRA check, account recovery, donation records, encrypted PII |
| 22 | 12, 13, 15 | The public home page and donor guide. Two redesigns after your feedback: far less text, no boxes |
| 22 | 14 | Blood stock, lab tests, hospital requests |
| 22 | 17, 19 | Community (invites, university leaderboard), public appeals and direct requests |
| 22 | 16, 20 to 25, combined as 26 | Rides and gifts, Google sign-in, alerts and family and thalassaemia, appointments and donor card and rewards, the admin panel, drives and map and forecast, share cards |
| 22 | 18 | The Android app |
| 22 | 29, 30, 32 | The live map, grouped menus, donations given for appeals |
| 22 to 23 | 31 | The Network Security lab guide |
| 22 to 23 | 33, 34, 36, 38 to 45 | Urdu, screen by screen, then the server's own sentences |
| 22 | 35, 37 | Light and dark mode, on the web and in the Android app |
| 23 | 46 | Simulated payment |
| 23 | 47 | Open sign-up: the NADRA check switched off |
| 23 | 48 | The privacy page, needed to open Google sign-in to everyone |
| 22 to 23 | separate repository | `pcbb-live` is copied, cut down to the real parts, and put on pakistanblood.com |

## 10. The SRS

The Software Requirements Specification is a living document: [PCBB Software Requirements Specification](https://claude.ai/artifact/JpWGR9LRRHNyiCrVxZ3A7D). It follows the usual IEEE 830 layout.

| Section | Content |
| --- | --- |
| 1 Introduction | Purpose, scope, how to read a requirement, words used |
| 2 Overall description | A context diagram (8 kinds of user, 4 simulated services), users, constraints, the rules |
| 3 Functional requirements | 14 groups, each requirement with an ID, a priority and a status |
| 4 Outside connections | Screens and services |
| 5 Quality requirements | Security, privacy, speed, staying up, ease of use, keeping it maintainable |
| 6 Data | Records and the sensitive fields |
| 7 Use cases | Three main journeys |
| 8 What is missing | Counts, an ordered gap list, PCBB beside blood.pk, decisions waiting for you |
| 9 The four courses | Which part serves which course |

Requirement IDs start with a group code: ACC accounts, DON donors, STK stock, REQ hospital requests, PUB public pages, APL appeals, DIR direct requests, RID rides, GFT gifts, NTF notifications, PAY payment, RPT reports, LAB security lab, EXT more features, ADM control panel.

**Its state.** The SRS was last counted on 22 December 2026 at 8 PM Pakistan time: 148 functional requirements, of which 108 built, 3 being built, 28 not started and 9 ideas not chosen, plus 29 quality requirements.

**The SRS is now behind the code in four places.** These were merged after that count, so the SRS still lists them as missing:

1. Urdu (PUB-07) is built on every screen.
2. Simulated payment (PAY-01 to PAY-06) is built (pull request 46).
3. The security lab (LAB-01 to LAB-03) is built and was run on your laptop.
4. Sign-up no longer uses NADRA (ACC requirements about the NADRA check describe the strict mode, which is now optional).

Still not built, according to the SRS gap list and the code: donor deferral after a reactive test and health questions (DON-08, DON-09), reports with CSV and PDF download (RPT-05 to RPT-07), a notification inbox and message outbox (NTF-01 to NTF-05), a second sign-in step for staff (ACC-15, ACC-16), and smaller items (blood components, cross-match, transport record).

## 11. The Network Security lab

![The lab network: seven virtual machines on four private networks behind a pfSense firewall](images/pcbb-ns-lab-network.png)

The lab is a small private network on your own laptop in VMware. It runs the normal, unchanged PCBB behind a firewall. The guide is `lab/README.md` and the installer for the PCBB machine is `lab/install-pcbb.sh`.

| Machine | Job | Address |
| --- | --- | --- |
| FW | pfSense firewall, the only door between networks | `.1` on every network |
| PCBB | The app, as `https://pcbb.lab` | 10.10.10.10 (SERVERS) |
| STAFF-1, STAFF-2 | Hospital and blood bank PCs | 10.10.20.x (STAFF) |
| MONITOR | Wazuh, collects logs and raises alerts | 10.10.40.10 (MGMT) |
| ADMIN | The administrator's PC | 10.10.40.20 (MGMT) |
| TESTER | Stands for a stranger on the internet | 10.10.30.x (OUTSIDE) |

The firewall rules in one sentence each: staff may reach the site on ports 80 and 443 and nothing else, an outsider gets the web page and nothing else, a server never starts a connection into the other rooms, and only the management network may reach everything.

How the tools you were asked about fit together:

- **pfSense** enforces the rules above and logs every blocked attempt.
- **Suricata** runs on the firewall and **Snort** runs on the PCBB server. Both read traffic and raise alerts on known attack patterns. Neither can see inside HTTPS, so they see connection patterns (scans, floods, brute force on SSH), not page contents.
- **Wazuh** has an agent on the PCBB server and the staff PCs. It reads their logs, including Caddy's access log, and three custom rules raise an alert when sign-ins are refused repeatedly.

According to the lab notes, 14 of the 15 checks in the guide passed on your laptop and the full write-up is the separate NS CEP report. One rule matters more than any tool: **tests are run only against the lab machines, never against the AWS site or pakistanblood.com.**

# Level 3: do it yourself, line by line

Level 1 gave you the ideas. Level 2 showed how the pieces fit. This level puts the keyboard in your hands. Every code block below is copied from the repository as it stood on the `main` branch at commit `94bb020` (the merge of pull request 48), so you can open the same file and follow along. Where a file is long, the important part is shown and the path tells you where the rest is.

A good way to use this level: open the repository in VS Code on one side, this document on the other, and read each file as it is explained.

## 12. What to install first

| Tool | Why you need it | Check it works |
| --- | --- | --- |
| Git | Downloads the code and records your changes | `git --version` |
| Docker Desktop | Runs the whole system in containers with one command | `docker --version` and `docker compose version` |
| Node.js 22 | Runs the API and builds the web app when you work without Docker | `node --version` (should start with v22) |
| VS Code | Editor. Any editor works | Opens |
| PostgreSQL 16 | Only for the "without Docker" route | `psql --version` |

On Windows, type the commands in **Git Bash** (it is installed with Git) or in WSL. Commands such as `cp` and `openssl` exist there. In plain PowerShell some of them have other names.

## 13. Run PCBB on your own laptop

### 13.1 The easy route: Docker

```bash
# 1. Download the code
git clone https://github.com/ALijatt1149097/pcbb-blood-bank.git
cd pcbb-blood-bank

# 2. Make your own settings file from the example
cp .env.example .env
```

Now open `.env` in the editor. It is a list of `NAME=value` lines. Replace every value. These are the names and what each is for:

| Name | What to put | What it is for |
| --- | --- | --- |
| `DB_PASSWORD` | Any long random text | The database password |
| `JWT_SECRET` | At least 32 characters | Signs the sign-in tokens (section 2.10) |
| `NADRA_API_KEY` | Any long random text | The API shows this to the fake ID service |
| `PAY_API_KEY`, `PAY_WEBHOOK_SECRET` | Two different random texts | The simulated payment gateway |
| `PII_ENCRYPTION_KEY` | Exactly 64 hex characters | Encrypts CNIC, phone, address (section 2.12) |
| `PII_INDEX_KEY` | Exactly 64 hex characters, different from the one above | Makes the CNIC fingerprint (section 2.13) |
| `SEED_PASSWORD` | A password you will remember | The password of all demo accounts |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Leave empty | Only needed for "Continue with Google" |

This command prints a fresh random value each time you run it. Run it once per secret:

```bash
openssl rand -hex 32
```

Then start everything:

```bash
# 3. Build the images and start the containers (first time takes a few minutes)
docker compose up --build

# 4. In a second terminal, once only: load the demo data
docker compose run --rm seed
```

Open `http://localhost:8080`. Sign in as `bank@pcbb.test` with your `SEED_PASSWORD`. The other demo accounts are `admin@`, `lab@`, `hospital@`, `hospital2@`, `hospital3@`, `donor@`, `auditor@pcbb.test` and `person1@` to `person30@pcbb.test`.

Useful commands while it runs:

```bash
docker compose ps                 # which containers run, and are they healthy
docker compose logs -f api        # watch the API's log lines
docker compose down               # stop everything, keep the data
docker compose down -v            # stop and delete the database too (fresh start)
```

What happened when you typed `docker compose up --build`? Docker read `docker-compose.yml` (explained in section 17.2), built three images from the three Dockerfiles, started the database, waited until it was healthy, started the fake ID service and the fake payment gateway, started the API (which first creates the tables), and last started the web container on port 8080.

### 13.2 The developer route: four terminals, no Docker

Use this when you are changing code, because a saved file reloads at once.

```bash
# Terminal 1: the simulated ID service
cd services/fake-nadra
npm install
PORT=4100 NADRA_API_KEY=<same key as in app/api/.env> npm start

# Terminal 2: the API
cd app/api
cp .env.example .env    # then edit it (DATABASE_URL must point at your PostgreSQL)
npm install
npm run db:push         # creates the tables from prisma/schema.prisma
npm run db:seed         # demo accounts and donors
npm run dev             # starts the API on port 4000 and restarts on every save

# Terminal 3: the simulated payment gateway (same two keys as in app/api/.env)
cd app/api
PAY_API_KEY=<key> PAY_WEBHOOK_SECRET=<key> PAY_WEBHOOK_URL=http://localhost:4000/api/payments/webhook npx tsx src/gateway/server.ts

# Terminal 4: the web app
cd app/web
npm install
npm run dev             # open http://localhost:5173
```

Each `npm run ...` name is a shortcut defined in that folder's `package.json`. In `app/api/package.json`:

```json
"scripts": {
  "dev": "tsx watch src/server.ts",
  "build": "tsc",
  "start": "node dist/server.js",
  "db:push": "prisma db push",
  "db:seed": "tsx src/seed.ts",
  "test": "vitest run"
}
```

- `dev` runs the TypeScript directly with `tsx` and watches for changes.
- `build` compiles TypeScript into plain JavaScript in the `dist` folder. `start` runs that. This pair is what the Docker image uses.
- `db:push` makes the database match the schema file. `db:seed` fills it with demo data.
- `test` runs every `*.test.ts` file once.

In the developer route the web app runs on port 5173 and the API on 4000. `app/web/vite.config.ts` tells Vite to forward every address that starts with `/api` to `localhost:4000`. That is why the web code can always call `/api/...` and never needs to know where the API lives.

### 13.3 Run the tests

```bash
cd app/api && npm test     # API tests. They need a database and DELETE ALL ROWS in it.
cd app/web && npm test     # Web tests. No database needed.
```

Point `DATABASE_URL` at a throwaway database before the API tests. Never run them against a database you care about.

## 14. The API, file by file

All paths in this section start at `app/api/src/`.

### 14.1 `server.ts`: the start button

```ts
// Entry point: start listening for requests.
import { config } from './config.js';
import { createApp } from './app.js';

createApp().listen(config.port, () => {
  console.log(`PCBB API listening on port ${config.port}`);
});
```

Line by line:

- `import { config } from './config.js'` brings in the settings object. Importing it also runs `config.ts`, which checks the settings and stops the program if one is missing.
- `import { createApp } from './app.js'` brings in the function that builds the application.
- `createApp().listen(config.port, ...)` builds the app and tells it to wait for requests on the port (4000 unless set otherwise). The function in the second position runs once, when listening has started, and prints a line.

Why is the app built in another file? So the tests can call `createApp()` and send it pretend requests without opening a real port.

### 14.2 `config.ts`: read the settings once, fail early

```ts
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters long.');
```

- `process.env` is how a Node program reads environment variables: the `NAME=value` settings given to it from outside (your `.env` file, or the `environment:` block in Docker Compose).
- `required` returns the value or stops the program with a clear message. A server that starts with a missing secret is dangerous, so PCBB refuses to start.
- The secret that signs sign-in tokens must be at least 32 characters. A short one could be guessed.

```ts
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 5) {
  throw new Error('TRUST_PROXY_HOPS must be a whole number from 0 to 5.');
}
```

- `??` means "use the right side if the left side is missing". So the default is 1.
- This number says how many proxies stand in front of the API: 1 on a laptop (nginx), 2 on AWS (Caddy, then nginx). Express needs it to find the visitor's real internet address, which the rate limiter and the activity log use.

```ts
const idCheck: 'nadra' | 'open' = process.env.SIGNUP_ID_CHECK === 'open' ? 'open' : 'nadra';
```

- `'nadra' | 'open'` is a TypeScript type that allows exactly these two words.
- `condition ? a : b` means "if the condition is true use `a`, otherwise `b`".
- This is the switch behind the decision of 22 December: with `open`, sign-up no longer asks the fake ID service. The strict way is still in the code.

At the end the file exports one object, `config`, that every other file reads. Nothing else in the API touches `process.env` for these values, so there is one place to look.

### 14.3 `app.ts`: build the application

```ts
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);

  app.use(helmet());
  app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '10kb' }), paymentWebhook);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/public', publicRouter);
  app.use('/api/auth/google', googleRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/donors', donorsRouter);
  // ... about twenty more lines of the same shape, one per feature ...

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  return app;
}
```

Read it as a pipeline. A request enters at the top and falls through until something answers it.

- `express()` makes an empty application.
- `app.disable('x-powered-by')` removes the header that would tell strangers "this is Express".
- `app.use(helmet())` adds safe security headers to every answer.
- The webhook line comes **before** `express.json()` on purpose. The payment gateway signs the exact bytes it sends. `express.raw` keeps those bytes untouched so the signature can be checked. If JSON parsing ran first, the bytes would be gone.
- `express.json({ limit: '100kb' })` turns the JSON text of a request into a JavaScript object at `req.body`, and refuses bodies larger than 100 KB.
- `cookieParser()` reads the `Cookie` header into `req.cookies`.
- `app.get('/api/health', ...)` is the simplest route in the project. Docker, the deploy check and the uptime check all call it.
- Each `app.use('/api/something', someRouter)` hands every address that starts with that text to a router: a small group of routes kept in its own file under `routes/`. The Google line comes before the general auth line because the more exact address must be tried first.
- The line after all the routers answers 404 for any address nobody claimed.
- The last block is the error handler. Express knows it is one because it takes four inputs. It prints the real error in the server's log and tells the visitor only "Something went wrong". Details of an error can help an attacker, so they stay inside.

### 14.4 `lib/http.ts`: three small helpers every route uses

```ts
export class Refusal extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
```

A `Refusal` is a polite "no" with an HTTP status number, for example 409 (something changed in the meantime) or 422 (a rule forbids it). Code deep inside a database transaction can `throw new Refusal(409, '...')`. Throwing also cancels the transaction, so nothing half-done is left behind.

```ts
export function handle(route: (req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    route(req, res, next).catch((error: unknown) => {
      if (error instanceof Refusal) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}
```

Every route in PCBB is wrapped in `handle(...)`. It runs the route and catches anything that goes wrong. A `Refusal` becomes the answer. Anything else is passed to `next(error)`, which lands in the error handler from section 14.3. Without this wrapper a crashed route would leave the browser waiting for ever.

```ts
export function limiter(limit: number, minutes: number, message: string, onlyWhen?: (req: Request) => boolean) {
  return rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
    ...(onlyWhen ? { skip: (req: Request) => !onlyWhen(req) } : {}),
  });
}
```

`limiter(10, 15, '...')` builds a guard that allows 10 requests per 15 minutes from one internet address and then answers 429 with your message. `windowMs` is the window in milliseconds, which is why the minutes are multiplied by 60 and by 1000.

### 14.5 `middleware/auth.ts`: who is calling, and may they?

This file is the heart of sign-in. First, starting a session:

```ts
export const COOKIE_NAME = 'pcbb_session';
const TOKEN_LIFETIME_SECONDS = 60 * 60 * 8; // one working shift

export function setSessionCookie(res: Response, user: SessionUser & { tokenVersion: number }): void {
  const token = jwt.sign({ v: user.tokenVersion }, config.jwtSecret, {
    subject: user.id,
    algorithm: 'HS256',
    expiresIn: TOKEN_LIFETIME_SECONDS,
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, // page scripts cannot read it, which blunts cookie theft
    sameSite: 'lax', // not sent on cross-site form posts
    secure: config.isProduction, // HTTPS only when deployed
    maxAge: TOKEN_LIFETIME_SECONDS * 1000,
    path: '/',
  });
}
```

- `jwt.sign(...)` makes the token. Inside it are three facts: `v` (the account's token version), the subject (the user's id) and the expiry (8 hours). It is signed with `JWT_SECRET` using HS256, so nobody without the secret can make or change one.
- Notice what is **not** inside: no role, no name, no email. Those are read fresh from the database on every request.
- `res.cookie(...)` sends the token to the browser as a cookie with three protections. `httpOnly`: JavaScript on the page cannot read it. `sameSite: 'lax'`: another website cannot make the browser send it with a form post. `secure`: on the live site it travels over HTTPS only.

Then, reading the session on every later request:

```ts
async function readSession(req: Request, res: Response): Promise<SessionCheck> {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return { user: null, message: 'Please sign in' };

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    return { user: null, message: 'Your session has expired. Please sign in again' };
  }
  const user = await prisma.user.findUnique({
    where: { id: String(payload.sub) },
    select: { id: true, role: true, hospitalId: true, tokenVersion: true, disabledAt: true },
  });
  if (!user || user.disabledAt || user.tokenVersion !== payload.v) {
    clearSessionCookie(res);
    return { user: null, message: 'Your session has ended. Please sign in again' };
  }
  return { user: { id: user.id, role: user.role, hospitalId: user.hospitalId } };
}
```

- No cookie means nobody is signed in.
- `jwt.verify` checks the signature and the expiry. A forged or expired token throws, and the `catch` turns that into "session expired". `algorithms: ['HS256']` refuses tokens that claim a different signing method, which closes a well-known trick.
- Then the database has the last word. The account must still exist, must not be turned off (`disabledAt`), and its `tokenVersion` must equal the number in the token. Changing a password or pressing "sign out everywhere" raises that number by one, so every older token dies at once.

Last, the two guards that routes use:

```ts
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await readSession(req, res);
    if (!session.user) {
      res.status(401).json({ error: session.message });
      return;
    }
    req.user = session.user;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to do this' });
      return;
    }
    next();
  };
}
```

- `requireAuth` answers 401 ("who are you?") when nobody is signed in. Otherwise it stores the user on `req.user` and calls `next()`, which means "carry on to the next step".
- `requireRole('SUPER_ADMIN', 'BANK_STAFF')` returns a guard that answers 403 ("I know you, and the answer is no") unless the role is in the list.
- A route file then says, for example, `const canWrite = requireRole('SUPER_ADMIN', 'BANK_STAFF');` and puts `canWrite` in front of a route. You will see this in section 16.

### 14.6 `lib/pii.ts`: encrypt, fingerprint, mask

```ts
export function encrypt(plain: string, label: string): string {
  const iv = randomBytes(12); // a fresh random start value for every single encryption
  const cipher = createCipheriv('aes-256-gcm', piiKeys.encryption, iv);
  cipher.setAAD(Buffer.from(label));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}
```

- `randomBytes(12)` makes the IV: 12 random bytes, new for every value. Because of it, encrypting the same CNIC twice gives two different results, so nobody can spot equal values in the database.
- `createCipheriv('aes-256-gcm', key, iv)` prepares the AES-256-GCM machine with the secret key.
- `setAAD(label)` binds a label such as `user.cnic` to the value. If someone copies an encrypted phone number into the CNIC column, it will not decrypt there.
- `update` and `final` do the encrypting. `getAuthTag()` returns the seal that detects tampering.
- The result is four parts joined with dots: `v1.<iv>.<tag>.<data>`. The `v1` at the front leaves room to change the method one day and still read old values.

```ts
export function decrypt(stored: string, label: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== VERSION || !iv || !tag || data === undefined) throw new Error('Unreadable encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', piiKeys.encryption, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
```

The reverse. It splits the four parts, rebuilds the machine with the same key, IV and label, hands it the seal, and decrypts. If one character of the stored value was changed, `final()` throws instead of returning wrong text.

```ts
export function fingerprint(value: string, purpose: string): string {
  return createHmac('sha256', piiKeys.index).update(`${purpose}:${value}`).digest('hex');
}
export const cnicFingerprint = (cnic: string): string => fingerprint(cnic, 'cnic');

export function maskCnic(cnic: string): string {
  return `${cnic.slice(0, 5)}-*******-${cnic.slice(-1)}`;
}
```

- `fingerprint` is HMAC-SHA256 with the **second** key. The same CNIC always gives the same fingerprint, so the database can search by it and can enforce "unique". Nobody can turn the fingerprint back into the CNIC, and nobody without the key can compute the fingerprint of a guessed CNIC.
- `maskCnic` is for the screen: `35202-1234567-1` becomes `35202-*******-1`. `slice(0, 5)` takes the first five characters and `slice(-1)` the last one.

### 14.7 `lib/credentials.ts`: passwords

```ts
export const hashPassword = (password: string): Promise<string> => bcrypt.hash(password, BCRYPT_ROUNDS);

const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), BCRYPT_ROUNDS);

export const checkPassword = (password: string, hash: string | null | undefined): Promise<boolean> =>
  bcrypt.compare(password, hash || DUMMY_HASH).then((ok) => ok && Boolean(hash));
```

- `hashPassword` turns a password into a bcrypt hash (12 rounds). Only the hash is stored.
- `checkPassword` compares a typed password with a stored hash. The clever part is `hash || DUMMY_HASH`. When no account exists for the email, it still does a full bcrypt comparison against a dummy hash. The answer then takes the same time whether the account exists or not, so an attacker cannot learn which emails are registered by timing the answers. `&& Boolean(hash)` makes sure the dummy can never count as a success.

### 14.8 `lib/rules.ts`: the blood bank's rules in one place

```ts
export const DONOR_MIN_AGE = 18;
export const DONOR_MAX_AGE = 65;
export const MIN_DAYS_BETWEEN_DONATIONS = 84;
export const MIN_HEMOGLOBIN = 12.5;

export function eligibility(dateOfBirth: string, lastDonationAt: Date | null, on: Date = new Date()): { eligible: boolean; reason: string } {
  const age = ageOn(dateOfBirth, on);
  if (age < DONOR_MIN_AGE) return { eligible: false, reason: `Donors must be at least ${DONOR_MIN_AGE} years old` };
  if (age > DONOR_MAX_AGE) return { eligible: false, reason: `Donors must be ${DONOR_MAX_AGE} or younger` };
  const next = nextEligibleDate(lastDonationAt);
  if (next && next.getTime() > on.getTime()) {
    return { eligible: false, reason: `Too soon after the last donation. Eligible again on ${next.toISOString().slice(0, 10)}` };
  }
  return { eligible: true, reason: 'Eligible to donate' };
}
```

Every rule is a named constant at the top of the file. The function below them answers one question, "may this person donate on this day?", and gives the reason in words. Because every screen and every route calls this one function, the rule cannot differ between two places. To change a rule you change one number here (section 21.1).

### 14.9 `prisma/schema.prisma`: the shape of the data

This file is at `app/api/prisma/schema.prisma`. One `model` is one table. Part of `User`:

```prisma
model User {
  id           String       @id @default(cuid())
  email        String       @unique
  passwordHash String?
  fullName     String
  role         Role
  hospital     Hospital?    @relation(fields: [hospitalId], references: [id])
  hospitalId   String?

  cnicHash        String?   @unique
  cnicEnc         String?
  nadraVerifiedAt DateTime?

  googleSub      String?   @unique

  tokenVersion      Int       @default(0)
  // ... more columns ...
}
```

How to read one line: name, type, then extras.

- `String`, `Int`, `DateTime` are types. A `?` after the type means "may be empty".
- `@id` marks the primary key. `@default(cuid())` fills it with a random unique id when a row is created.
- `@unique` makes the database refuse a second row with the same value. `email`, `cnicHash` and `googleSub` are unique. The `@unique` on `cnicHash` is the real guarantee of "one account per CNIC": even two sign-ups arriving in the same millisecond cannot both succeed.
- `Role` is an `enum` defined in the same file: a fixed list of allowed words.
- `hospital Hospital? @relation(...)` together with `hospitalId` links a user to a row of the `Hospital` table. That is a foreign key.
- `cnicEnc` holds the encrypted CNIC (`v1.iv.tag.data`). The plain CNIC is in no column at all.

And the bag of blood:

```prisma
model BloodUnit {
  id          String     @id @default(cuid())
  donation    Donation   @relation(fields: [donationId], references: [id])
  donationId  String     @unique
  bagNumber   String     @unique
  bloodGroup  String
  collectedOn DateTime   @db.Date
  expiresOn   DateTime   @db.Date
  status      UnitStatus @default(QUARANTINE)
  screeningEnc String?
  request   BloodRequest? @relation(fields: [requestId], references: [id])
  requestId String?

  @@index([status, bloodGroup, expiresOn])
}
```

- `donationId @unique`: one donation gives exactly one bag.
- `status UnitStatus @default(QUARANTINE)`: a new bag always starts in quarantine. Nobody has to remember to set it.
- `screeningEnc`: the five test results are health data, so they are stored encrypted.
- `@@index([status, bloodGroup, expiresOn])` asks the database to keep a sorted lookup for exactly the question the stock screen asks all day: "available bags of this group, oldest first".

After changing this file, `npm run db:push` makes the real database match it.

## 15. The web app, file by file

All paths in this section start at `app/web/src/`.

### 15.1 `main.tsx`: the first code the browser runs

```tsx
startTheme();

void startLanguage().then(() =>
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
  ),
);
```

- `startTheme()` applies light or dark mode before anything is drawn.
- `startLanguage()` brings back the language chosen last time. Only when that is ready (`.then`) is the page drawn, so an Urdu reader never sees a flash of English.
- `document.getElementById('root')` finds the empty `<div id="root">` in `index.html`. `createRoot(...).render(...)` tells React to draw the app inside it.
- The app is wrapped in layers, like an onion. `BrowserRouter` gives every screen the current address. `AuthProvider` gives every screen "who is signed in". `App` is the list of screens.

### 15.2 `api.ts`: one helper for every call to the server

The top of the file is a long list of TypeScript types that describe what the API sends (`User`, `DonorSummary`, `RequestDetail` and so on). The working part is at the bottom:

```ts
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin', // send the session cookie
    });
  } catch {
    throw new ApiError(0, msg('Cannot reach the server. Check your connection and try again'));
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong', data);
  return data as T;
}
```

- `api<T>` is a generic function: the caller says what type of answer it expects, for example `api<User>('/auth/login', ...)`.
- `fetch` is the browser's built-in way to make an HTTP request. The address is always `/api` plus the path, on the same site.
- If there is a body it is turned into JSON text and the header says so.
- `credentials: 'same-origin'` tells the browser to send the session cookie along.
- If the network is down, `fetch` throws. That becomes a friendly `ApiError`.
- Status 204 means "done, nothing to send back".
- Otherwise the JSON is read. If the status is not a success, an `ApiError` carrying the server's message is thrown. The screens catch it and show it.

Every screen calls this helper and never calls `fetch` itself. So errors look the same everywhere, and there is one place to change if the API ever moves.

### 15.3 `auth.tsx`: who is signed in, shared with every screen

```tsx
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    await api<{ user: User | null }>('/auth/session')
      .then((session) => setUser(session.user))
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  async function signIn(email: string, password: string) {
    setUser(await api<User>('/auth/login', { method: 'POST', body: { email, password } }));
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
  }

  return <AuthContext.Provider value={{ user, loading, signIn, signOut, refresh }}>{children}</AuthContext.Provider>;
}
```

- `useState` gives the component a memory. `user` is the signed-in person or `null`. `loading` is true until the first answer arrives.
- `useEffect(..., [refresh])` runs once when the app opens. It asks the API "is somebody signed in on this browser?" by calling `/auth/session`. The page cannot look inside the cookie itself (it is `httpOnly`), so it has to ask.
- `signIn` posts the email and password. If the API accepts them it answers with the user, and `setUser` stores it. React then redraws every screen that shows the user.
- `signOut` tells the API to clear the cookie and forgets the user.
- The `Provider` line shares all of this. Any screen can write `const { user, signIn } = useAuth();` to get it.

Below that, the file has small helpers such as:

```ts
// The server enforces permissions. These helpers only decide what to show.
export const canReadDonors = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR'].includes(role);
```

Read the comment twice. These helpers hide menu items and screens that a role cannot use. They are for tidiness. The real protection is `requireRole` on the server. A person who edits the page in their browser gains nothing, because the API still says 403.

### 15.4 `App.tsx`: the list of screens and the guard

```tsx
function Protected({ allow }: { allow?: (role: Role) => boolean }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (allow && !allow(user.role)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
```

- While the first "who am I?" question is in the air, show "Loading".
- Nobody signed in: send them to `/login`, and remember where they were going (`from`) so sign-in can bring them back.
- Signed in but the wrong role: send them to their dashboard.
- Otherwise `<Outlet />` draws the screen they asked for.

It is used like this:

```tsx
<Route element={<Protected />}>
  <Route element={<Layout />}>
    <Route path="/dashboard" element={<Dashboard />} />
    <Route element={<Protected allow={canReadDonors} />}>
      <Route path="/donors" element={<Donors />} />
      <Route path="/donors/:id" element={<DonorDetail />} />
    </Route>
  </Route>
</Route>
```

Routes nest. Everything inside the outer `Protected` needs a sign-in. Everything inside `Protected allow={canReadDonors}` also needs the right role. `:id` in a path is a placeholder: `/donors/abc123` opens `DonorDetail` with `id` equal to `abc123`.

### 15.5 `pages/Login.tsx`: one complete screen

```tsx
export function Login() {
  const { user, signIn } = useAuth();
  const arrived = (useLocation().state ?? {}) as { email?: string; notice?: string; from?: string };
  const [email, setEmail] = useState(arrived.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const next = arrived.from?.startsWith('/') && !arrived.from.startsWith('//') ? arrived.from : '/dashboard';
  if (user) return <Navigate to={next} replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  // ... then the form itself ...
}
```

- Four pieces of memory: what is typed in each box, the error to show, and whether a request is running.
- `next` is where to go after sign-in. The check `startsWith('/') && !startsWith('//')` accepts only an address inside this app. Without it, a crafted link could send a person to another website after signing in (an "open redirect").
- `if (user) return <Navigate ...>` means: the moment somebody is signed in, leave this page.
- `onSubmit` runs when the form is sent. `event.preventDefault()` stops the browser's old habit of reloading the page. Then: clear the old error, mark busy, try to sign in, show the error if it fails, and in every case stop being busy.

The form part uses the project's own small components:

```tsx
<Field id="email" label={t('Login ID (your email)')} type="email" autoComplete="username" required
  value={email} onChange={(e) => setEmail(e.target.value)} />
<Button type="submit" disabled={busy} className="w-full">
  {busy ? t('Signing in…') : t('Sign in')}
</Button>
```

- `value={email}` and `onChange={... setEmail(...)}` tie the box to the memory: typing updates the memory, and the memory decides what the box shows.
- `t('...')` returns the Urdu text when Urdu is chosen, otherwise the English. Every visible word in the app goes through `t`.
- `disabled={busy}` stops a double click from sending two requests.

Every other screen in `pages/` follows the same pattern: some `useState` memory, a call to `api(...)`, and JSX that draws the result.

## 16. The main flows from click to database

For each flow: what the person does, which files take part, and the key code.

### 16.1 Create an account

Files: `app/web/src/pages/Register.tsx` (the form), `app/api/src/routes/auth.ts` (the route), `lib/identity.ts` (the identity step), `lib/accounts.ts` (the saving).

The route begins by checking the shape of what was sent:

```ts
const registerSchema = z.object({
  ...identityFields,
  ...typedPersonFields,
  email: emailField,
  password: passwordField,
  phone: phoneField,
  bloodGroup: bloodGroupField.nullish(),
});

authRouter.post('/register', registerLimiter, handle(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
```

- `z.object({...})` is a zod schema: a description of a valid request. `safeParse` checks the body against it and never throws.
- `registerLimiter` in front is the 10-per-15-minutes guard.
- A bad body gets 400 with the first problem in plain words.

Then, in order, the route:

1. Asks the site settings whether sign-up is paused by the administrator. If so it answers 403.
2. Checks the password strength (`passwordProblem`).
3. Calls `identityForSignUp(...)`. In `nadra` mode this asks the fake ID service whether CNIC, date of birth and card issue date match. In `open` mode it takes the typed name, gender and city. Either way it returns the CNIC fingerprint (`cnicHash`).
4. Refuses if an account with that `cnicHash` or that email exists (409).
5. Creates the account:

```ts
const { user, recoveryCode } = await createDonorAccount({
  citizen, verified, cnic, cnicHash, email, passwordHash: await hashPassword(password), phone, bloodGroup: bloodGroup ?? null,
});
```

Inside `createDonorAccount` (in `lib/accounts.ts`):

```ts
const user = await prisma.$transaction(async (tx) => {
  const created = await tx.user.create({
    data: {
      email,
      passwordHash,
      fullName: citizen.fullName,
      role: 'DONOR',
      cnicHash,
      cnicEnc: encrypt(cnic, 'user.cnic'),
      nadraVerifiedAt: verified ? now : null,
      recoveryCodeHash: codeFingerprint(recoveryCode, cnicHash),
      // ...
    },
    include: { hospital: true },
  });
  const donor = await tx.donor.findUnique({ where: { cnicHash } });
  if (donor) {
    await tx.donor.update({ where: { id: donor.id }, data: { userId: created.id, phoneEnc: encrypt(phone, 'donor.phone'), /* ... */ } });
  } else {
    await tx.donor.create({ data: { ...newDonorData(citizen, phone, bloodGroup, verified), userId: created.id } });
  }
  return created;
});
```

- `prisma.$transaction(async (tx) => { ... })` runs everything inside as one unit. Either the user row **and** the donor row are saved, or neither is.
- The role is the fixed word `'DONOR'`. A person can never choose their own role at sign-up. Staff accounts are made by the super admin only.
- The CNIC is stored twice in protected form: the fingerprint for searching and the encrypted text for reading back.
- If the blood bank's staff had already recorded this person as a donor, the existing record is attached to the new account. Otherwise a new donor record starts.
- If two requests race and the database's unique rule fires (Prisma error `P2002`), the code turns it into a polite 409.

6. Back in the route: `setSessionCookie(res, user)` signs the person in, an audit line is written, and the answer includes the recovery code. It is shown once. Only its fingerprint is kept.

### 16.2 Sign in with email and password

The person types into `Login.tsx` (section 15.5), which calls `signIn`, which posts to this route:

```ts
authRouter.post('/login', loginLimiter, handle(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password' });
    return;
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email }, include: { hospital: true } });
  const passwordOk = await checkPassword(password, user?.passwordHash);
  if (!user || !passwordOk) {
    await audit(req, 'LOGIN_FAILED', 'User', user?.id, email);
    res.status(401).json({ error: 'Wrong email or password' });
    return;
  }

  if (user.disabledAt) {
    await audit(req, 'LOGIN_REFUSED', 'User', user.id, 'account is turned off');
    res.status(403).json({ error: 'This account has been turned off. Ask an administrator to turn it back on' });
    return;
  }

  setSessionCookie(res, user);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(req, 'LOGIN', 'User', user.id);
  res.json(publicUser(user));
}));
```

- Find the account by email. `user?.passwordHash` means "the hash if there is a user, otherwise nothing".
- One message for both failures: "Wrong email or password". Saying "no such email" would tell an attacker which emails are registered.
- "Turned off" is said only after the right password, for the same reason.
- On success: cookie, last-login time, an audit line, and `publicUser(user)`, a function that copies only the safe fields (id, email, name, role, hospital name, verified or not). The password hash never leaves the server.

### 16.3 Continue with Google

Files: `app/web/src/components/GoogleButton.tsx`, `app/api/src/routes/google.ts`, `lib/google.ts`.

1. The button is a plain link to `/api/auth/google/start`.
2. `GET /start` makes three random secrets for this one attempt: `state`, `nonce` and a PKCE verifier. It remembers them in a short-lived cookie and redirects the browser to Google with the client ID, the redirect address, the scope `openid email`, the `state`, the `nonce` and the PKCE challenge.
3. The person signs in **at Google**. PCBB never sees their Google password.
4. Google sends the browser back to `GET /callback?code=...&state=...`. The route first compares the `state` with the one it remembered. If they differ, the attempt is refused and logged (`GOOGLE_SIGN_IN_FAILED`).
5. The API exchanges the `code` for an ID token by calling Google's token address with the client secret and the PKCE verifier. It checks the token's signature against Google's public keys, and checks the issuer, the audience (our client ID), the expiry and the `nonce`.
6. The token contains `sub`, Google's permanent number for that Google account. PCBB looks for a user whose `googleSub` equals it. Found: sign in. Not found: the browser goes to `/register/google` to finish an account (CNIC and the other details), which ends in the same `createDonorAccount` as section 16.1.

Matching is by `sub` and never by email address, because an email address can be given to someone else later. On AWS the API container has no internet access, so steps 5's two calls leave through the narrow door on port 8081 of the web container (section 17.5).

### 16.4 Record a donation

Who: blood bank staff or the super admin, on a donor's page (`pages/DonorDetail.tsx`). Route: `POST /api/donors/:id/donations` in `routes/donors.ts`.

```ts
donorsRouter.post('/:id/donations', canWrite, handle(async (req, res) => {
  const parsed = donationSchema.safeParse(req.body);
  // ... 400 if the body is wrong ...
  const donor = await prisma.donor.findUnique({ where: { id: req.params.id } });
  // ... 404 if there is no such donor ...
  const check = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, day);
  if (!check.eligible) {
    res.status(422).json({ error: check.reason });
    return;
  }
  if (hemoglobin != null && hemoglobin < MIN_HEMOGLOBIN) {
    res.status(422).json({ error: `Haemoglobin is below ${MIN_HEMOGLOBIN} g/dL. This person should not donate today` });
    return;
  }

  const bagGroup = donor.bloodGroup ?? bloodGroup!;
  const donation = await prisma.$transaction(async (tx) => {
    const created = await tx.donation.create({
      data: { donorId: donor.id, donatedAt: day, volumeMl, hemoglobin: hemoglobin ?? null, location, notes: notes || null, recordedById: req.user!.id },
    });
    await tx.donor.update({ where: { id: donor.id }, data: { lastDonationAt: day, bloodGroup: bagGroup } });
    const inStock = !isPastShelfLife(day);
    if (inStock) await tx.bloodUnit.create({ data: newUnitData(created, bagGroup) });
    const gift = await issueGift(tx, created);
    return { ...created, inStock, gift };
  });
  await audit(req, 'CREATE', 'Donation', donation.id, `donor ${donor.id}`);
```

- `canWrite` is `requireRole('SUPER_ADMIN', 'BANK_STAFF')`. The line `donorsRouter.use(requireAuth)` near the top of the file already makes every route in it need a sign-in.
- `req.params.id` is the `:id` part of the address.
- The rules from `rules.ts` are applied on the server: age, the 84 days, haemoglobin. A refusal is 422 with the reason.
- One transaction then writes four things together: the donation, the donor's new "last donation" date, a new bag in quarantine, and a thank-you gift voucher. The comment in the file gives the reason: the donor's last date can never disagree with the list of donations, and a donation can never exist without its bag.
- `recordedById: req.user!.id` stores who typed it in. The audit line records the action.

### 16.5 Test a bag in the lab

Who: the lab technician or the super admin, on a bag's page. Route: `POST /api/stock/units/:id/test` in `routes/stock.ts`.

The route refuses a bag that is not in quarantine (409) or is past its expiry date (409). Then:

```ts
const reactive = SCREENING_TESTS.filter((test) => results[test] === 'REACTIVE');
const safe = reactive.length === 0;
await prisma.$transaction(async (tx) => {
  // "Only if it is still in quarantine": two people saving at once cannot both win.
  const changed = await tx.bloodUnit.updateMany({
    where: { id: unit.id, status: 'QUARANTINE' },
    data: { bloodGroup, status: safe ? 'AVAILABLE' : 'DISCARDED', /* ... */ },
  });
```

- All five tests (HIV, hepatitis B, hepatitis C, syphilis, malaria) must have a result. If none is reactive the bag becomes `AVAILABLE`. If any is reactive it becomes `DISCARDED`.
- The `where` clause includes `status: 'QUARANTINE'`. This is a pattern you will see again: "change it only if it is still in the state I saw". If two technicians save at the same moment, the second finds nothing to change.

### 16.6 A hospital asks for blood, and the bank approves

Hospital staff fill `pages/RequestNew.tsx`, which posts to `POST /api/requests`. The request starts as `PENDING`. Blood bank staff open it and press Approve, which calls `POST /api/requests/:id/approve` in `routes/requests.ts`:

```ts
const picked = await prisma.$transaction(async (tx) => {
  await move(tx, request.id, ['PENDING'], { status: 'APPROVED', unitsApproved: units, decisionNote: note || null });
  const bags = await pickUnits(tx, request, units, allowCompatible);
  if (bags.length < units) {
    throw new Refusal(409, /* "Only N bags ... are in stock. Approve that many, or fewer" */);
  }
  const reserved = await tx.bloodUnit.updateMany({
    where: { id: { in: bags.map((bag) => bag.id) }, status: 'AVAILABLE' },
    data: { status: 'RESERVED', requestId: request.id },
  });
  if (reserved.count !== units) throw new Refusal(409, 'The stock changed while you were deciding. Try again');
  await tx.requestEvent.create({ data: { requestId: request.id, kind: 'APPROVED', byId: req.user!.id, note: /* ... */ } });
  return bags;
});
```

- `move(tx, id, ['PENDING'], {...})` changes the status only if it is still `PENDING`. Two staff approving at once cannot both succeed.
- `pickUnits` chooses the bags. Its core, in `lib/requests.ts`:

```ts
for (const bloodGroup of allowCompatible ? groups : groups.slice(0, 1)) {
  if (picked.length >= count) break;
  picked.push(
    ...(await db.bloodUnit.findMany({
      where: { ...usableFor(request, today), bloodGroup },
      orderBy: [{ expiresOn: 'asc' }, { bagNumber: 'asc' }],
      take: count - picked.length,
      select: { id: true, bloodGroup: true },
    })),
  );
}
```

  It takes the patient's own group first. Other safe groups are used only if staff ticked "allow compatible", and O negative is kept for last. Within a group it orders by `expiresOn` ascending: the bag that expires first goes out first (FEFO). `usableFor` keeps only available bags that will still be in date on the day they are needed.
- The `updateMany` reserves the chosen bags, again "only if still `AVAILABLE`". If the count is short, someone else took a bag a moment ago. The `Refusal` cancels the whole transaction, so the request goes back to `PENDING` as if nothing happened.
- A `RequestEvent` row records the step for the timeline on the request's page.

After that the same file has `dispatch` (bags become `ISSUED`, request `DISPATCHED`) and `deliver` (the hospital confirms, request `DELIVERED`), each built the same way.

### 16.7 Public appeals

Anyone can read the appeals board at `/appeals` without an account. So the code must be very careful about what it shows. `lib/appeals.ts`:

```ts
export function publicAppeal(row: AppealRow, today: Date = bankToday()) {
  const progress = progressOf(row, today);
  return {
    id: row.id,
    number: appealNumberOf(row),
    bloodGroup: row.bloodGroup,
    unitsNeeded: row.unitsNeeded,
    unitsStillNeeded: progress.stillNeeded,
    urgency: row.urgency,
    reason: row.reason,
    neededBy: dayString(row.neededBy)!,
    hospitalName: row.hospitalName,
    city: row.city,
    postedBy: row.hospitalId ? ('HOSPITAL' as const) : ('PERSON' as const),
    checkedByBank: Boolean(row.check),
    donorsOffered: progress.offered,
    state: stateOf(row, today),
    postedAt: row.createdAt,
    // ...
  };
}
```

This is a **whitelist**: the function builds a new object and copies in only the fields that are safe. No name, no phone number, no account id. It does not start from the database row and delete the private parts, because then a new private column added next year would leak by default. With a whitelist a new column stays hidden until somebody adds it here on purpose.

The rest of the flow in `routes/appeals.ts`: a signed-in person posts an appeal (`POST /api/appeals`, with limits on how many). A donor offers to help (`POST /:id/offers`). Contact details are shared only between the poster and a donor who offered. After the donation, both sides confirm (`/offers/gave` and `/offers/:offerId/mark`), and the donation goes on the donor's record so the 84-day rule counts it. Anyone signed in can report an appeal, and the blood bank can remove or restore it.

### 16.8 Rides

A donor opens **Rides**, picks a motorbike or car, and books (`POST /api/rides` in `routes/rides.ts`). No real ride company is called. PCBB simulates one. A ride moves through fixed states:

`BOOKED` → `DRIVER_ASSIGNED` → `ARRIVED` → `ON_TRIP` → `COMPLETED`, with `CANCELLED` possible before the trip starts.

Each step is also saved as a `RideEvent` row with its time, so the ride's page can show when each thing happened. A finished ride to the centre opens the ride home. This feature exists in the university project only. The live service does not have it.

### 16.9 The admin panel

Super admin only. The routes are in `routes/admin.ts` and `routes/audit.ts`:

| Call | What it does |
| --- | --- |
| `GET /api/admin/overview` | System health, counts, the last 24 hours |
| `GET, POST /api/admin/users` | List accounts, create a staff account |
| `PATCH /api/admin/users/:id` | Change name, role, hospital |
| `POST /api/admin/users/:id/disable`, `enable`, `sign-out`, `reset-password` | Control access |
| `GET, POST, PATCH, DELETE /api/admin/hospitals` | Manage hospitals |
| `PUT /api/admin/settings/announcement`, `registration` | The banner, and pausing sign-up |
| `GET /api/audit` | The activity log (super admin and auditor) |

Three design points worth saying in a presentation:

- The admin never sets a password for someone else. A new staff account gets a **one-time code**. The owner uses it at `/set-password` to choose their own password (`POST /api/auth/set-password`).
- "Turn off" sets `disabledAt`. Because `readSession` checks it on every request (section 14.5), the person is locked out at once, not in 8 hours.
- "Sign out everywhere" raises `tokenVersion`, which kills every token that account holds.

## 17. The container files

### 17.1 `app/api/Dockerfile`

```dockerfile
# Stage 1: install everything and compile TypeScript to JavaScript.
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Stage 2: a small image with only what is needed to run.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY package*.json ./
RUN npm ci --omit=dev
COPY prisma ./prisma
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/dist ./dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "dist/server.js"]
```

- `FROM node:22-alpine AS build` starts from a small Linux image that already has Node 22, and names this stage `build`.
- `WORKDIR /app` means "work in this folder from now on".
- `COPY package*.json ./` then `RUN npm ci` copies only the list of libraries and installs exactly those versions. Doing this before copying the source lets Docker reuse the installed libraries when only your code changed, which makes builds fast.
- `npx prisma generate` builds the Prisma client from the schema. `npm run build` compiles TypeScript to `dist/`.
- The second `FROM` starts a fresh, empty image. Only the things needed to run are copied in: production libraries (`--omit=dev`), the Prisma client and `dist`. The compiler, the tests and the TypeScript source are left behind. A smaller image is faster to ship and gives an attacker less to work with.
- `USER node` makes the program run as an ordinary user, not as root.
- `HEALTHCHECK` asks `/api/health` every 10 seconds. Docker marks the container "healthy" only when it answers. Other containers wait for that.
- `CMD` is the command that runs when the container starts.

`app/web/Dockerfile` has the same two-stage idea: stage 1 builds the React app into plain files, stage 2 is `nginxinc/nginx-unprivileged` (nginx that does not run as root) holding only those files and `nginx.conf`.

### 17.2 `docker-compose.yml` (your laptop)

The file describes six services. One of them in full:

```yaml
api:
  image: ${IMAGE_PREFIX:-pcbb}/pcbb-api:${IMAGE_TAG:-dev}
  build: ./app/api
  depends_on:
    db:
      condition: service_healthy
    fake-nadra:
      condition: service_healthy
  environment:
    DATABASE_URL: postgresql://pcbb:${DB_PASSWORD}@db:5432/pcbb
    JWT_SECRET: ${JWT_SECRET:?Set JWT_SECRET in .env}
    NADRA_URL: http://fake-nadra:4100
    PII_ENCRYPTION_KEY: ${PII_ENCRYPTION_KEY:?Set PII_ENCRYPTION_KEY in .env}
    # ...
  command: sh -c "node dist/prepare-db.js && npx prisma db push --skip-generate && node dist/server.js"
```

- `build: ./app/api` says where the Dockerfile is.
- `depends_on ... condition: service_healthy` makes the API wait until the database and the ID service pass their health checks.
- `environment:` hands settings to the program. `${JWT_SECRET:?Set JWT_SECRET in .env}` means "take it from `.env`, and stop with this message if it is missing". `${IMAGE_TAG:-dev}` means "use `dev` if it is not set".
- Look at `DATABASE_URL`: the host is `db`. Inside a Compose network every service can reach the others by service name. That is also why `NADRA_URL` is `http://fake-nadra:4100`.
- `command:` runs three steps in order: prepare the database, make the tables match the schema, start the server. `&&` means "only continue if the step before succeeded".

The other services: `db` (PostgreSQL 16 with a named volume `db-data`, so data survives a restart), `fake-nadra`, `fake-pay` (the same image as the API, started with a different command), `seed` (has `profiles: ["seed"]`, so it only runs when you ask with `docker compose run --rm seed`) and `web`. Only `web` has `ports: "8080:8080"`. It is the only door to your laptop. The database and the API are reachable only from inside.

### 17.3 `infra/prod/docker-compose.yml` (the AWS server)

The same services, with these differences:

| Laptop file | Live file | Why |
| --- | --- | --- |
| Builds images from source | Pulls ready images from `ghcr.io` by commit id | The server needs no compiler, and every deploy is an exact known version |
| `web` is the front door on 8080 | `caddy` is the front door on 80 and 443 | HTTPS with an automatic certificate |
| One default network | Three networks: `edge`, `app` (internal), `data` (internal) | The database can talk to the API only. The API has no route to the internet |
| Default container rights | `cap_drop: ALL`, `no-new-privileges`, read-only file systems where possible, memory limits | A broken-into container can do far less |
| `TRUST_PROXY_HOPS` 1 | 2 | Two proxies stand in front (Caddy and nginx) |
| No seed profile needed | `SIGNUP_ID_CHECK` defaults to `open` | The owner's decision of 22 December |

### 17.4 `infra/prod/Caddyfile`

```
{$SITE_ADDRESS} {
	{$CADDY_TLS_LINE}
	encode zstd gzip
	header {
		Strict-Transport-Security "max-age=31536000"
		-Server
		-Via
	}
	log
	reverse_proxy web:8080
}
```

- `{$SITE_ADDRESS}` is filled from the environment, for example `13-238-138-219.sslip.io`. For a real name, Caddy fetches a free certificate from Let's Encrypt by itself, renews it, and redirects `http://` to `https://`.
- `encode zstd gzip` compresses answers so pages load faster.
- The `Strict-Transport-Security` header tells browsers "use HTTPS for this site for the next year". `-Server` removes the header that names the server software.
- `log` writes one line per request with the visitor's address.
- `reverse_proxy web:8080` passes everything on to the web container.

Nine lines give you HTTPS. This is why Caddy was chosen.

### 17.5 `app/web/nginx.conf`

The main server block, shortened:

```nginx
server {
  listen 8080;
  root /usr/share/nginx/html;

  location /api/ {
    proxy_pass http://api:4000;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
  location = /api/payments/webhook {
    return 404;
  }
  location /assets/ {
    expires 1y;
    try_files $uri =404;
  }
  location / {
    try_files $uri /index.html;
  }
  add_header X-Frame-Options "DENY" always;
  add_header Content-Security-Policy "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; frame-ancestors 'none'" always;
}
```

- `location /api/` forwards API calls to the API container and passes the visitor's address along.
- The webhook address answers 404 from outside. Only the payment gateway, which is inside the private network, may call it.
- `/assets/` files have a unique name per build, so browsers may keep them for a year.
- `location /` with `try_files $uri /index.html` is what makes a single-page app work: any address that is not a real file gets `index.html`, and React Router then shows the right screen.
- The headers: no other site may put PCBB in a frame, and the Content Security Policy lets the page load scripts from PCBB only. Map pictures from OpenStreetMap are the one exception.

The second server block is the narrow door for Google:

```nginx
server {
  listen 8081;
  proxy_set_header Cookie "";
  location = /google/token {
    limit_except POST { deny all; }
    proxy_pass https://oauth2.googleapis.com/token;
  }
  location = /google/certs {
    limit_except GET { deny all; }
    proxy_pass https://www.googleapis.com/oauth2/v3/certs;
  }
  location / {
    return 404;
  }
}
```

Port 8081 is reachable only from inside the private network. It forwards exactly two addresses to Google, each with one allowed method, and answers 404 to everything else. So the API can finish a Google sign-in and still cannot reach any other place on the internet. (The real file sets the two Google addresses through variables and adds certificate checks. The idea is as shown.)

## 18. Put it on AWS yourself

The full guide with screenshots names is `docs/cloud/DEPLOYMENT.md`. This is the same path, short. Remember that this costs real money (about 15 US dollars a month in Sydney for a `t3.micro`, by the project's own notes) for as long as the stack exists.

### 18.1 What the template creates

`infra/aws/pcbb.yaml` is a CloudFormation template: a text file that lists the AWS things you want. AWS reads it and creates them all, in the right order. It creates:

| Resource | Job |
| --- | --- |
| VPC, subnet, internet gateway, route table | A private network for the server with a way out |
| Security group | The firewall: only ports 80 and 443 are open. No SSH port at all |
| Elastic IP | A fixed public address |
| EC2 instance (Ubuntu 24.04) | The server. Its start-up script installs Docker and runs `setup-server.sh` |
| IAM role for the server | Lets the server read its own secrets, write logs, upload backups, and be reached by Session Manager |
| S3 bucket | Nightly database backups (kept 30 days) |
| CloudWatch log group and two alarms | Logs of every container, and alerts |
| SSM document (deploy command) | The one command GitHub is allowed to run on the server |
| GitHub OIDC provider and deploy role | Lets GitHub Actions prove who it is without any stored password |
| SNS topic and a budget | Alert emails and a spending warning |

### 18.2 The six steps

**Step 1. Let GitHub build the images.** Merge to `main`. On GitHub open **Actions**, then the newest **Deploy** run. Wait until **Test** and the three **Publish** jobs are green. The **Deploy to AWS** job is skipped for now, which is expected.

**Step 2. Make the three images public.** On GitHub: your profile, **Packages**, then for each of `pcbb-api`, `pcbb-web`, `pcbb-fake-nadra`: **Package settings**, **Change visibility**, **Public**. The server downloads them without a password.

**Step 3. Create the stack.** In the AWS console open **CloudShell** (the `>_` icon) and type:

```bash
git clone https://github.com/ALijatt1149097/pcbb-blood-bank.git
aws cloudformation deploy --stack-name pcbb \
  --template-file pcbb-blood-bank/infra/aws/pcbb.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides AlertEmail=you@example.com
aws cloudformation describe-stacks --stack-name pcbb --query 'Stacks[0].Outputs' --output table
```

- The first command downloads the repository into CloudShell.
- The second creates everything in the template under the name `pcbb`. `--capabilities CAPABILITY_IAM` is you saying "yes, I know this creates permissions".
- The third prints the outputs: the site address, the instance id and so on. You need them in step 5.

(Or do the same by clicking: **CloudFormation**, **Create stack**, upload `infra/aws/pcbb.yaml`, name it `pcbb`, tick the IAM box, **Submit**.)

**Step 4. Open the site.** Wait about 5 minutes after `CREATE_COMPLETE`. The server installs Docker, makes its own random secrets, pulls the images, starts the containers and loads the demo data. Open the `SiteUrl` output. It looks like `https://13-238-138-219.sslip.io`. The demo password is in **Parameter Store** under `/pcbb/prod/SEED_PASSWORD`.

**Step 5. Connect GitHub to AWS.** On GitHub: **Settings**, **Secrets and variables**, **Actions**, **Variables**. Add five variables from the outputs:

| Variable | Output |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | `DeployRoleArn` |
| `AWS_REGION` | `AwsRegion` |
| `AWS_INSTANCE_ID` | `InstanceId` |
| `AWS_DEPLOY_COMMAND` | `DeployCommandName` |
| `SITE_URL` | `SiteUrl` |

None of these is a secret. They are names. Then under **Settings**, **Environments**, **production**, limit deployments to the `main` branch.

**Step 6. Try it.** **Actions**, **Deploy**, **Run workflow**. This time **Deploy to AWS** runs and the live check passes. From now on every merge to `main` goes live in about 5 minutes.

### 18.3 What the server does on each deploy: `infra/prod/deploy.sh`

The GitHub job sends one command to the server, and that command runs this script. In order, it:

1. Takes a lock (`flock`) so two deploys cannot run at once.
2. Runs `git fetch` and checks that the requested commit is on `main`. A commit from any other branch is refused.
3. Makes sure each secret exists (`ensure_secret`). If one is missing it is taken from Parameter Store, or made new with `openssl rand -hex` and saved there. The secrets are created on the server and never pass through GitHub.
4. Copies optional settings from Parameter Store (`sync_setting`), such as the two Google values. The value `off` removes a setting.
5. Runs `docker compose pull` and `docker compose up -d --wait` with the new image tag. `--wait` returns only when every container is healthy.
6. Loads the demo data if `DEMO_DATA_VERSION` (now 7) is higher than the version on the server.
7. Deletes old images to free disk space, and writes down which commit is now live.

### 18.4 Day to day

```bash
# On the server (open it with the ConnectToServer link in the stack outputs; there is no SSH)
sudo docker ps                                    # what is running, and is it healthy
sudo docker logs --tail 50 pcbb-api-1             # recent API log lines
sudo /opt/pcbb/app/infra/prod/deploy.sh           # deploy the newest version by hand
sudo /opt/pcbb/app/infra/prod/backup.sh           # take a backup right now

# Restore a backup
gunzip -c /opt/pcbb/backups/<file>.sql.gz | sudo docker exec -i pcbb-db-1 psql -U pcbb -d pcbb
```

- **Roll back:** **Actions**, **Deploy**, **Run workflow**, and paste the full 40-character id of an older commit on `main`.
- **Turn on Google sign-in:** save `/pcbb/prod/GOOGLE_CLIENT_ID` and `/pcbb/prod/GOOGLE_CLIENT_SECRET` in Parameter Store as SecureString values, then run the Deploy workflow. The redirect address at Google must be `https://<site>/api/auth/google/callback`.
- **Stop paying:** CloudFormation, select `pcbb`, **Delete**. Then empty and delete the backup bucket and delete the `/pcbb/prod/` parameters. A stopped (not deleted) server still costs a few dollars a month for its disk and address.
- **Bring it back:** step 3 again, then step 5 again, because a new server has a new address and new ids. The Google redirect address must be updated too.

## 19. GitHub Actions, line by line

Workflows are YAML files in `.github/workflows/`. GitHub runs them on its own computers.

### 19.1 `ci.yml`: the tests

It runs on every pull request. Its four jobs:

| Job | What it does |
| --- | --- |
| `api` | Starts a PostgreSQL service, installs, type-checks, and runs the API tests |
| `web` | Installs, type-checks, runs the web tests, and builds the app |
| `containers` | Builds the real images and starts the whole stack twice: the laptop setup and the live setup. It then checks from outside that sign-in works, that the activity log records the visitor's real address, that the database port is closed, and that the API cannot reach the internet except through port 8081 |
| `audit` | Runs `npm audit` to report libraries with known weaknesses |

The `containers` job is the important one for Network Security: the protections in section 17.3 are not just written down, they are tested on every change.

### 19.2 `deploy.yml`: test, publish, deploy

```yaml
on:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      commit:
        description: Roll back - full id of an older commit on main. Leave empty to deploy the newest.
```

`on:` says when it runs: on every push to `main`, and by hand (`workflow_dispatch`) with an optional commit id for rolling back.

```yaml
concurrency:
  group: deploy
  cancel-in-progress: false
```

Only one deploy at a time. A second one waits its turn.

```yaml
jobs:
  test:
    uses: ./.github/workflows/ci.yml
  publish:
    needs: test
    strategy:
      matrix:
        include:
          - { name: pcbb-api, context: app/api }
          - { name: pcbb-web, context: app/web }
          - { name: pcbb-fake-nadra, context: services/fake-nadra }
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: ${{ matrix.context }}
          push: true
          tags: |
            ${{ steps.image.outputs.name }}:${{ github.sha }}
            ${{ steps.image.outputs.name }}:latest
```

- `test` reuses the whole CI file. `needs: test` means `publish` runs only if the tests passed. A failing test stops everything, and the live site stays as it was.
- `matrix` runs the same steps three times, once per image.
- `GITHUB_TOKEN` is a short-lived token GitHub makes for each run. Nobody had to create or store it.
- Each image gets two tags: the commit id (`github.sha`) and `latest`. The commit id is what makes exact roll-back possible.

```yaml
  deploy:
    needs: [test, publish]
    environment:
      name: production
    permissions:
      id-token: write # lets this job prove to AWS that it is this repository
    steps:
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - name: Tell the server to switch to this version
        run: |
          id="$(aws ssm send-command \
            --document-name "$DEPLOY_COMMAND" \
            --instance-ids "$INSTANCE_ID" \
            --parameters "ImageTag=$VERSION" \
            --query Command.CommandId --output text)"
          # ... wait in a loop until the server reports Success or a failure ...
      - name: Check the live site
        run: infra/prod/smoke-test.sh "${{ vars.SITE_URL }}"
```

- `id-token: write` lets the job ask GitHub for a signed statement saying "I am the `production` environment of this repository". AWS trusts that statement (the OIDC provider from section 18.1) and hands back keys that last one hour. **No AWS password is stored in GitHub at all.**
- `aws ssm send-command` asks AWS Systems Manager to run the deploy command on the server with the commit id. There is no SSH and no open port for it. The role may run that one document on that one server and nothing else.
- The last step runs the smoke test against the live address. If the site does not answer correctly, the run turns red and you know within minutes.

## 20. The live service copy (pakistanblood.com)

The live service is built from a separate, private repository (`pcbb-live`). The code is the same family, cut down, and it is hosted differently. What I read in that repository and in the two hosting dashboards:

| Piece | Where | How it is set up |
| --- | --- | --- |
| Web app | Vercel, project `pcbb-live` | Built with Vite from `app/web`. Domains: `pakistanblood.com`, with `www` redirecting to it |
| API | Railway, service `api` | Root folder `/app/api`. Start command `npm run start:live`. Health check `/api/health` |
| Database | Railway, PostgreSQL | Reached by the API through `DATABASE_URL` |

Three things are different from AWS and worth understanding:

**1. `app/web/vercel.json` replaces nginx.** It sets the security headers, and it forwards every `/api/...` request (and the short `/s/...` share links) to the Railway address of the API. To the browser everything is still one site, so cookies and the `'self'` security policy keep working.

**2. The front door key.** When Vercel forwards a request it adds a secret header, `x-pcbb-edge-key`. On the API, `src/middleware/frontDoor.ts` refuses any request without the right value. The Railway address is public, so without this check a person could skip Vercel and talk to the API directly, faking their internet address to dodge the rate limits. With it, the only way in is through the real site.

**3. `npm run start:live`.** It runs four steps in order: prepare the database, `prisma db push` (make the tables match the schema), `first-admin` (if there is no super admin yet, create one from `FIRST_ADMIN_EMAIL` and `FIRST_ADMIN_NAME` with a one-time code), then start the server. There is no demo seed, because the data is real.

The API on Railway is given these settings (names only; the values are secrets and are not in this document): `DATABASE_URL`, `EDGE_KEY`, `FIRST_ADMIN_EMAIL`, `FIRST_ADMIN_NAME`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `JWT_SECRET`, `NODE_ENV`, `PII_ENCRYPTION_KEY`, `PII_INDEX_KEY`, `PORT`, `TRUST_PROXY_HOPS`, `WEB_ORIGIN`.

Deploying a change to the live service is simpler than AWS: push to the `main` branch of `pcbb-live`. Vercel rebuilds the web app and Railway rebuilds and restarts the API by themselves. The repository's CI (jobs `api`, `web`, `audit`) runs on GitHub as a check.

One warning that matters more here than anywhere else: `PII_ENCRYPTION_KEY` and `PII_INDEX_KEY` on Railway must never be changed or lost. Every stored CNIC and phone number was encrypted with them. A new key cannot read the old data.

## 21. Making changes yourself

The same loop every time:

```bash
git checkout main && git pull            # start from the newest code
git checkout -b my-change                # a branch for your change
# ... edit files, run the app, run the tests ...
git add -A
git commit -m "Say what changed and why"
git push -u origin my-change
```

Then open a pull request on GitHub. CI runs. When it is green, merge. On the university repository the merge deploys to AWS by itself.

### 21.1 Change a rule

Example: the gap between donations should be 90 days.

1. Open `app/api/src/lib/rules.ts` and change `export const MIN_DAYS_BETWEEN_DONATIONS = 84;` to `90`.
2. Run `npm test` in `app/api`. Tests that expected 84 will fail and name themselves. Update those expectations.
3. The home page reads the rules from `/api/public/summary`, so the number shown to visitors follows by itself. Search the web app for any text that says "84" in words and fix it: `grep -rn "84" app/web/src`.

That is the whole change. This is the benefit of keeping rules in one file.

### 21.2 Add a field to the database

Example (an exercise, not something in the project): let staff save a short "best time to call" note on a donor.

1. **Schema.** In `app/api/prisma/schema.prisma`, inside `model Donor`, add `bestTimeToCall String?`. The `?` matters: existing rows have no value.
2. **Database.** `npm run db:push` in `app/api`.
3. **Validation.** In `app/api/src/routes/donors.ts`, add the field to the zod schema of the route that edits a donor, for example `bestTimeToCall: z.string().trim().max(60).optional()`.
4. **Saving.** In the same route, include it in the `data: { ... }` given to `prisma.donor.update`.
5. **Sending back.** Find the function in that file that builds the donor answer for the screen, and add the field there. If it is personal, decide which roles may see it.
6. **Type.** In `app/web/src/api.ts`, add `bestTimeToCall: string | null;` to `DonorDetail`.
7. **Screen.** In `app/web/src/pages/DonorDetail.tsx`, show it and add an input, with `useState` for its value, as in section 15.5.
8. **Urdu.** Wrap the new label in `t('Best time to call')` and add its Urdu to `app/web/src/lib/i18n-ur.ts`. The web tests name any text that has no Urdu yet.
9. **Tests.** Add a test next to the others for donors, then run `npm test` in both folders.

Ask one question before any new column: is it personal data? If yes, store it with `encrypt(value, 'donor.someLabel')` in a column whose name ends in `Enc`, as phone and address are.

### 21.3 Add a new API route

The pattern, which you can copy from any file in `routes/`:

```ts
const noteSchema = z.object({ text: z.string().trim().min(1).max(200) });

donorsRouter.post('/:id/note', canWrite, handle(async (req, res) => {
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Write a short note') });
    return;
  }
  // ... read and write with prisma ...
  await audit(req, 'UPDATE', 'Donor', req.params.id, 'note added');
  res.status(201).json({ ok: true });
}));
```

Five things every route has, in this order: a zod schema, the guards (`requireAuth`, `requireRole`), `handle(...)` around the body, the work with Prisma (in a transaction if more than one write), and an `audit(...)` line. If you make a whole new router file, mount it in `app.ts` with one `app.use('/api/yourthing', yourRouter)` line.

### 21.4 Add a new screen

1. Make `app/web/src/pages/YourScreen.tsx` that exports a component.
2. In `app/web/src/App.tsx`, add `<Route path="/your-screen" element={<YourScreen />} />` inside the right `Protected` group.
3. Add a link to the menu in the layout component.
4. Wrap all text in `t(...)`, add the Urdu, and use `ms-`, `me-`, `ps-`, `pe-`, `text-start`, `text-end` in place of the left and right classes, so the screen mirrors properly in Urdu.
5. For dark mode, use the colour classes that other screens use. `docs/hci/` has the notes.

### 21.5 Add or change a role's permission

1. Server first: change the list in the `requireRole(...)` of the routes concerned.
2. Then the matching helper in `app/web/src/auth.tsx` (for example `canSeeStock`), so the menu shows or hides the screen.
3. Add a test that the role now gets 200 and that another role still gets 403.

Always in that order. If you change only the web helper, the menu shows a screen that the server refuses.

## 22. Presenting it

A short demo that touches every course, about eight minutes, on the university copy (it has the demo data):

1. **Home page** as a visitor. Switch to Urdu and to dark mode (HCI).
2. **Sign in as `bank@pcbb.test`.** Open a donor: the CNIC is masked. Record a donation: the rules are enforced (Software Engineering).
3. **Sign in as `lab@pcbb.test`.** Test the new bag: it moves from quarantine to available.
4. **Sign in as `hospital@pcbb.test`.** Request two bags. Back as bank staff, approve: the oldest bags are reserved.
5. **Sign in as `admin@pcbb.test`.** Open the activity log: every step you just did is there, with who and from which address (Network Security).
6. **GitHub Actions page.** Show a green Deploy run: test, publish, deploy, live check (Cloud Computing).
7. **The architecture picture** from section 3, and the lab network picture from section 11.

Questions you are likely to get, and where the answer is: "Where is the CNIC stored?" (section 14.6), "What if two people approve at once?" (section 16.6), "How does GitHub sign in to AWS without a password?" (section 19.2), "Why two copies?" (the table in "How to read this document").

## 23. What could not be verified

This document was written by reading the code and the public pages only. So that you never present a guess as a fact, here is what was not checked:

- **Signed-in screens on both live sites.** Only public pages were opened. Nobody's account was used, no form was submitted and no test was run against a live site. What the signed-in screens do is described from the code and from the automated tests.
- **Two Railway services.** The Railway project also holds services named `Postgres-s0E8` and `key-test`. Their purpose is not known to me. You may want to check whether they are still needed.
- **Test counts.** The README gives 649 API tests and 423 web tests. They were not run again for this document.
- **The lab.** The seven virtual machines, the firewall rules, Snort, Suricata, Wazuh and the 14 of 15 passing checks come from the project's lab report and notes. The lab runs on your laptop and was not inspected here.
- **AWS facts.** The instance, the bucket and the monthly cost come from the project's notes of 22 to 26 December. The site itself answered on 26 December.
- **The SRS counts** (148 functional requirements, 108 built) were last counted on 22 December and the SRS is behind the code in the four places listed in section 10.
- **One stale sentence on the AWS home page.** It still says "Your CNIC is checked with NADRA", although sign-up has been open (no check) since pull request 47. The text should be corrected.
- **Line by line.** The project has tens of thousands of lines. This document walks through the files every other file depends on, and one complete example of each kind of thing (route, screen, flow, container file, workflow). The remaining files follow the same patterns, and section 21 shows how to read and change them.

## 24. Glossary

| Word | Plain meaning |
| --- | --- |
| API | The part of the system that other programs talk to. Here: the Node program that answers `/api/...` |
| Audit log | The list of who did what and when. In PCBB: the `AuditLog` table, shown as the activity log |
| bcrypt | A deliberately slow way to scramble passwords so they cannot be read back |
| CI/CD | Automatic testing (CI) and automatic release (CD) on every change |
| CloudFormation | AWS's way to create many resources from one text file |
| Container | A program packed with everything it needs, run in isolation by Docker |
| Cookie | A small value the browser stores for a site and sends back with every request |
| CSP | Content Security Policy: a header that tells the browser which sources a page may load from |
| Enum | A fixed list of allowed words, such as the roles |
| Environment variable | A `NAME=value` setting given to a program from outside |
| FEFO | First expired, first out: use the bag that expires soonest |
| Foreign key | A column that points at a row in another table |
| HMAC | A fingerprint made with a secret key |
| Image | The packed, ready-to-run form of a program. A container is a running image |
| JWT | A signed token that says who is signed in |
| Middleware | A step that every request passes through before the route, such as `requireAuth` |
| OIDC | A standard way for one service to prove an identity to another. Used for Google sign-in and for GitHub to AWS |
| ORM | A library that lets code read and write database rows as objects. Here: Prisma |
| PII | Personally identifiable information: CNIC, phone, address |
| PKCE | An extra secret in the Google sign-in flow that makes a stolen code useless |
| Pull request | A proposed change on GitHub that is tested and reviewed before it joins `main` |
| Rate limit | A cap on how many requests one address may make in a period |
| Reverse proxy | A server that receives requests and passes them to another server. Caddy and nginx here |
| Route | One address the API answers, such as `POST /api/auth/login` |
| Schema | The description of the tables and columns |
| Seed | A script that fills the database with demo data |
| Transaction | A group of database changes that all happen or none do |
| Webhook | A message one server sends another when something happens. Here: the payment gateway telling PCBB a payment went through |
| zod | The library that checks that incoming data has the right shape |
