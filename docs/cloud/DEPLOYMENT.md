# Putting PCBB on the cloud: a beginner's guide

This guide explains how PCBB runs on AWS, why each piece is there, and how to set it up yourself step by step. No earlier cloud knowledge is assumed. New words are explained in [Words you will meet](#words-you-will-meet) at the end.

> All data is fake. The cloud copy is always the secure build. The deliberately weak build (`LAB_MODE=vulnerable`) is for the isolated VM lab only and must never be deployed here.

## The idea in one minute

On your laptop, `docker compose up` starts four containers: web, API, database and the fake ID service. The cloud runs **the same containers**, on a rented computer at AWS, with three additions:

1. **HTTPS.** A fifth container, Caddy, sits in front and encrypts all traffic.
2. **Automation.** When you push code to `main`, GitHub tests it, builds the images and tells the server to switch to the new version. You do not copy files or log in to the server.
3. **Safety nets.** A firewall, daily backups, logs kept off the server, and email alerts.

Why Docker instead of installing Node.js and PostgreSQL directly on the server? Because the image that was tested is byte for byte the image that runs live. "It worked on my machine" stops being a problem, and going back to an older version takes one click.

## The picture

```mermaid
flowchart TB
    you([You push code to main]) --> actions

    subgraph github [GitHub]
        actions[GitHub Actions<br/>1 test, 2 build images, 3 deploy]
        registry[(Container registry<br/>ghcr.io)]
        actions -->|uploads images| registry
    end

    visitor([Visitor's browser]) -->|HTTPS, port 443| caddy

    subgraph aws [AWS]
        subgraph server [EC2 server: Ubuntu + Docker]
            caddy[Caddy<br/>HTTPS certificate] --> web[Web<br/>Nginx + React]
            web --> api[API<br/>Node.js]
            api --> db[(PostgreSQL)]
            api --> nadra[Fake NADRA]
        end
        s3[(S3 bucket<br/>daily backups)]
        logs[CloudWatch<br/>logs and alarms]
        params[Parameter Store<br/>encrypted secrets]
    end

    actions -->|"deploy version X, using a one-hour login"| server
    server -->|downloads images| registry
    server --> s3
    server --> logs
    server --> params
```

### Detailed diagrams (editable in draw.io)

The same picture with every part drawn in, plus the second copy of PCBB (the live service on Vercel and Railway). Open the `.drawio` files at [app.diagrams.net](https://app.diagrams.net) to change them, then export a new PNG.

| Copy | Picture | Editable source |
| --- | --- | --- |
| University project on AWS | [pcbb-deployment-aws.png](../images/pcbb-deployment-aws.png) | [pcbb-deployment-aws.drawio](pcbb-deployment-aws.drawio) |
| Live service pakistanblood.com | [pcbb-deployment-live.png](../images/pcbb-deployment-live.png) | [pcbb-deployment-live.drawio](pcbb-deployment-live.drawio) |

![PCBB on AWS, detailed](../images/pcbb-deployment-aws.png)

![pakistanblood.com on Vercel and Railway, detailed](../images/pcbb-deployment-live.png)

## The pieces, and why each one exists

| Piece | What it is | Why we use it |
| --- | --- | --- |
| **EC2 instance** | A rented virtual computer. Ours runs Ubuntu 24.04. | The place where the containers run. |
| **Docker Compose** | One file that lists the containers and how they connect. | Same tool as on your laptop, so nothing new to learn. File: `infra/prod/docker-compose.yml`. |
| **Caddy** | A small web server. | Gets a free HTTPS certificate, renews it by itself, and redirects `http://` to `https://`. |
| **Security group** | AWS's firewall around the server. | Lets in ports 80 and 443 only. There is no SSH port to attack. |
| **Elastic IP** | A fixed public address. | The site keeps the same address when the server restarts. |
| **Session Manager** | A terminal on the server inside the AWS website. | You can administer the server without SSH keys or an open port. |
| **GitHub Container Registry** | Storage for Docker images, at `ghcr.io`. | The server downloads ready-made, tested images from here. |
| **OIDC role** | A way for GitHub to log in to AWS with a token that lasts one hour. | No AWS password is stored in GitHub, so there is nothing to steal. |
| **SSM deploy command** | One fixed command GitHub is allowed to run on the server. | GitHub can say "deploy version X" and nothing else. |
| **S3 bucket** | File storage. | Keeps 30 days of database backups away from the server. |
| **CloudWatch** | AWS's logging and monitoring service. | Container logs survive even if the server dies. Alarms email you. |
| **Parameter Store** | Encrypted storage for small secrets. | Holds a copy of the generated passwords and of the two keys that encrypt personal data. You read the demo password here. |
| **Budget** | A spending alert. | Emails you before the bill surprises you. |
| **CloudFormation** | A service that builds everything above from one text file. | The whole setup is written down in `infra/aws/pcbb.yaml`, can be reviewed, and can be rebuilt or deleted in one step. This is called infrastructure as code. |

## What it costs

These are estimates for the Sydney region, before tax, in December 2026. Prices differ a little between regions. Check the [AWS Pricing Calculator](https://calculator.aws/) before relying on them.

| Item | About, per month |
| --- | --- |
| Server, `t3.micro` (1 GB memory) | $10 |
| Disk, 20 GB | $2 |
| Fixed public address | $4 |
| Backups, logs, alerts | under $1 |
| **Total** | **about $15** (about $25 with the roomier `t3.small`) |

That is about 50 cents for a full day. AWS bills by the hour, so a server that exists for one test day costs well under a dollar.

### Is it free?

Only if your account has credits. AWS says a customer who is new to AWS gets $100 in credits at sign-up and can earn $100 more. Credits pay the bill first, so $100 runs this for about six months. Do not assume you have them. Look at the number yourself before you create anything:

- Account made with the new AWS sign-up (you manage it at [settings.aws.com](https://settings.aws.com)): **Billing**, then **Available credits**.
- Older style account: the **Billing and Cost Management** console, then **Credits**.

If it says $0, everything in the table is charged to the payment card on the account.

### Keeping the bill small

- **Run it only when you need it.** Create the stack for a demo or a lab day, then delete it. See [Stopping and deleting](#stopping-and-deleting). Creating it again takes about 10 minutes because everything is written down in the template.
- **Set a spend limit**, if your account has one (accounts made with the new AWS sign-up on the paid plan do). In [AWS Settings](https://settings.aws.com), **Billing**, **Set limit** on the project. The lowest limit is $20 a month. When the month's cost reaches it, AWS pauses the project and keeps the data, so the card cannot be charged more than that.
- **The budget email** this template creates only warns you. It does not stop anything.

## First-time setup

You need: an AWS account you can sign in to, and this pull request merged into `main`. Allow about 30 minutes. Take the screenshots as you go; the names follow the project's `SUBJECT-NN-description.png` rule.

### Step 1. Let GitHub build the images

1. Merge the pull request into `main`.
2. Open the repository on GitHub, then **Actions**, then the newest **Deploy** run.
3. Wait until **Test** and the three **Publish** jobs are green. The **Deploy to AWS** job is skipped for now. That is expected.

Screenshot: `CLOUD-01-pipeline-test-and-publish.png`

### Step 2. Make the three images public

GitHub keeps new images private. The server downloads them without a password, so they must be public. The repository is public already, so this reveals nothing new. Note that GitHub does not let you make a package private again.

For each of `pcbb-api`, `pcbb-web` and `pcbb-fake-nadra`:

1. On GitHub, open your profile, then **Packages**, then the package.
2. **Package settings** (right side), scroll to **Danger Zone**, **Change visibility**, choose **Public**, type the package name, confirm.

Screenshot: `CLOUD-02-container-images-on-ghcr.png`

### Step 3. Create everything on AWS

1. Sign in to the [AWS console](https://console.aws.amazon.com/) and check the region.
   - Account made with the new AWS sign-up: you cannot choose. AWS fixes the region from your country when the account is made. For Pakistan it is `Asia Pacific (Sydney)`. You can see it in [AWS Settings](https://settings.aws.com) under **Projects**, **Additional info**.
   - Older style account: pick a region at the top right. `Asia Pacific (Mumbai)` is the closest to Pakistan that every such account has.

   The template works in any region. From Pakistan, Sydney answers a little slower than Mumbai would, which does not matter for a demo.
2. Search for **CloudFormation** and open it. Choose **Create stack**, then **With new resources**.
3. Choose **Upload a template file** and upload `infra/aws/pcbb.yaml` from this repository. **Next**.
4. Stack name: `pcbb`. Fill in:
   - **GitHub repository**: leave as is.
   - **GitHub owner ID number** and **GitHub repository ID number** (under Advanced): leave as they are for this repository. They are how GitHub proves to AWS which repository is asking. If you use the template for another repository, open `https://api.github.com/repos/OWNER/NAME` in a browser. The first `"id"` is the repository's number and the `"id"` inside `"owner"` is the owner's number.
   - **Your email address**: your email. It receives alerts and the budget warning. You may leave it empty; then there are no alert emails and no budget.
   - **Server size**: `t3.micro` is the cheapest. Pick `t3.small` if the site feels slow.
   - Leave the rest as it is.
5. **Next**, **Next**. At the bottom, tick **I acknowledge that AWS CloudFormation might create IAM resources**. **Submit**.
6. Wait for the status `CREATE_COMPLETE`. It takes about 5 minutes.
7. Open the **Outputs** tab. You need these values in the next steps.

Screenshots: `CLOUD-03-cloudformation-parameters.png`, `CLOUD-04-cloudformation-create-complete.png`, `CLOUD-05-cloudformation-outputs.png`

AWS sends you an email named "AWS Notification - Subscription Confirmation". Click **Confirm subscription** in it, or the alarms cannot reach you.

Prefer typing to clicking? In AWS CloudShell (the `>_` icon at the top of the console) this does the same:

```bash
git clone https://github.com/ALijatt1149097/pcbb-blood-bank.git
aws cloudformation deploy --stack-name pcbb \
  --template-file pcbb-blood-bank/infra/aws/pcbb.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides AlertEmail=you@example.com
aws cloudformation describe-stacks --stack-name pcbb --query 'Stacks[0].Outputs' --output table
```

### Step 4. Open the live site

The server sets itself up the first time it starts: it installs Docker, makes random secrets, downloads the images, starts the containers and loads the demo data. Give it about 5 more minutes after `CREATE_COMPLETE`.

1. Open the **SiteUrl** from the Outputs tab. It looks like `https://13-234-5-6.sslip.io`. You should see the PCBB sign-in page with a padlock in the address bar.
2. Get the demo password: in the AWS console search for **Parameter Store**, open `/pcbb/prod/SEED_PASSWORD`, and switch on **Show decrypted value**.
3. Sign in as `bank@pcbb.test` with that password.

Screenshots: `CLOUD-06-live-site-https-padlock.png`, `CLOUD-07-parameter-store-secrets.png`, `CLOUD-08-ec2-instance-running.png`, `CLOUD-09-security-group-rules.png`

About the address: `sslip.io` is a free service that turns `13-234-5-6.sslip.io` into the IP address `13.234.5.6`. It lets you have HTTPS without buying a domain. For a nicer address, see [Using your own domain](#using-your-own-domain).

### Step 5. Connect GitHub to AWS

On GitHub open the repository, then **Settings**, **Secrets and variables**, **Actions**, and the **Variables** tab. Add five repository variables, copying each value from the CloudFormation **Outputs** tab:

| Variable name | Output to copy |
| --- | --- |
| `AWS_DEPLOY_ROLE_ARN` | `DeployRoleArn` |
| `AWS_REGION` | `AwsRegion` |
| `AWS_INSTANCE_ID` | `InstanceId` |
| `AWS_DEPLOY_COMMAND` | `DeployCommandName` |
| `SITE_URL` | `SiteUrl` |

None of these is a secret. They are names and addresses, and they are useless without the one-hour token that only your repository's `production` environment can get.

Then lock deploys to the `main` branch: **Settings**, **Environments**, **production** (it appears after the first deploy run; create it if it is not there), **Deployment branches and tags**, choose **Selected branches and tags**, add `main`.

Screenshot: `CLOUD-10-github-variables.png`

### Step 6. Try an automatic deploy

1. On GitHub: **Actions**, **Deploy**, **Run workflow**, **Run workflow**.
2. Watch the run. **Deploy to AWS** now runs. Its log shows what the server printed, then the checks against the live site.
3. From now on this happens on every push to `main`.

Screenshots: `CLOUD-11-pipeline-full-deploy.png`, `CLOUD-12-deploy-log-and-live-checks.png`, `CLOUD-13-github-deployments-history.png` (repository home page, **Deployments** on the right)

## Day to day

**Shipping a change.** Merge to `main`. About 5 minutes later it is live. If a test fails, nothing is published and the live site stays as it was.

**Rolling back.** **Actions**, **Deploy**, **Run workflow**, and paste the full 40-character id of an older commit on `main`. The server switches back to that commit's images. Screenshot idea: `CLOUD-14-rollback.png`.

**Getting a terminal on the server.** Open the `ConnectToServer` link from the Outputs tab. Useful commands:

```bash
sudo docker ps                                    # what is running, and is it healthy
sudo docker logs --tail 50 pcbb-api-1             # recent API log lines
sudo cat /var/log/pcbb-setup.log                  # what the first-time setup did
sudo /opt/pcbb/app/infra/prod/deploy.sh           # deploy the newest version by hand
sudo /opt/pcbb/app/infra/prod/backup.sh           # take a backup right now
```

**Reading logs without logging in.** Open the `LogsUrl` output. Each container has its own log stream. The `pcbb-caddy-1` stream has one line per request with the visitor's address. Screenshot: `CLOUD-15-cloudwatch-logs.png`.

**Backups.** A full database copy is taken every night at 02:30 Pakistan time, kept on the server (newest 7) and in the S3 bucket from the `BackupBucketName` output (30 days). To restore one, on the server:

```bash
gunzip -c /opt/pcbb/backups/<file>.sql.gz | sudo docker exec -i pcbb-db-1 psql -U pcbb -d pcbb
```

Screenshot: `CLOUD-16-s3-backups.png`.

**Checking the site yourself.** From any computer with this repository:

```bash
infra/prod/smoke-test.sh https://your-site-address "the demo password"
```

### Using your own domain

Students can get a free domain through the [GitHub Student Developer Pack](https://education.github.com/pack). Once you have one:

1. At your domain provider, create an **A record** that points to the `ServerPublicIp` output.
2. On the server: `sudo nano /opt/pcbb/.env`, change `SITE_ADDRESS` to your domain, save, then run `sudo docker compose --env-file /opt/pcbb/.env -f /opt/pcbb/app/infra/prod/docker-compose.yml up -d`.
3. Change the `SITE_URL` variable on GitHub.

Do it on the server as described, not by changing the **Your own domain name** setting of an existing stack. Changing that setting makes CloudFormation replace the server, and the database on it would be lost (you could restore last night's backup).

## How the live copy is protected

Useful for the Network Security report. Each line says where the measure is configured.

| Measure | Where |
| --- | --- |
| HTTPS everywhere, with HSTS | `infra/prod/Caddyfile` |
| Firewall allows ports 80 and 443 only, no SSH | `ServerFirewall` in `infra/aws/pcbb.yaml` |
| Database, API and ID service are not reachable from the internet | no `ports:` in `infra/prod/docker-compose.yml` |
| Three separate container networks. The API, ID service and database cannot open connections to the internet | `networks:` in `infra/prod/docker-compose.yml` |
| Containers run as non-root, with all Linux capabilities dropped, read-only where possible, and memory and process limits | `x-locked-down` in `infra/prod/docker-compose.yml` |
| Containers cannot read the server's AWS credentials | `HttpPutResponseHopLimit: 1` in `infra/aws/pcbb.yaml` |
| Secrets are generated on the server, never stored in GitHub | `infra/prod/setup-server.sh`, `ensure_secret` in `infra/prod/deploy.sh` |
| CNIC, phone, address, father's name and date of birth are encrypted inside the database, so the nightly backup files hold them encrypted too | `app/api/src/lib/pii.ts`, explained in [`docs/network-security/ACCOUNTS-AND-PII.md`](../network-security/ACCOUNTS-AND-PII.md) |
| GitHub logs in with a one-hour token and may run one command on one server | `GitHubDeployRole` and `DeployCommand` in `infra/aws/pcbb.yaml` |
| Only commits on `main` can be deployed | `infra/prod/deploy.sh` |
| The audit log and the sign-in limiter see the visitor's real address, which cannot be faked | `TRUST_PROXY_HOPS` in `app/api/src/config.ts` |
| Login cookie is HttpOnly and HTTPS-only | `app/api/src/middleware/auth.ts` |
| Disk and backups are encrypted, the backup bucket blocks public access | `Server` and `BackupBucket` in `infra/aws/pcbb.yaml` |
| Ubuntu installs security updates by itself | default on Ubuntu cloud images (unattended-upgrades) |
| Library and base image updates arrive as pull requests | `.github/dependabot.yml` |

## When something goes wrong

| What you see | Likely cause | What to do |
| --- | --- | --- |
| Stack fails on `GitHubOidcProvider`, "already exists" | Your account already has a GitHub login link | Delete the failed stack and create it again with **Create the GitHub login link** set to `no` |
| Stack fails on `MonthlyBudget` or an IAM resource | Your account type does not allow it | See [AWS Academy Learner Lab](#aws-academy-learner-lab) |
| Site does not open 10 minutes after `CREATE_COMPLETE` | Setup stopped part way | Connect with Session Manager and read `sudo cat /var/log/pcbb-setup.log`. The last lines say why |
| Setup log says it could not download the images | Images are still private, or the Deploy run has not finished | Do Step 2, then run `sudo /opt/pcbb/app/infra/prod/deploy.sh` on the server |
| Browser warns about the certificate | The certificate has not arrived yet, or the free `sslip.io` name hit the certificate authority's weekly limit | Wait a few minutes. Check `sudo docker logs pcbb-caddy-1`. If it mentions a rate limit, use your own domain |
| **Deploy to AWS** job says access denied | A variable has a typo, or the repository name in the stack does not match | Compare the five variables with the Outputs tab |
| **Deploy to AWS** job says `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The two GitHub ID numbers in the stack do not match the repository. Repositories made since 15 July 2026 sign in to AWS as `repo:OWNER@OWNER_ID/NAME@REPO_ID:...` | Update the stack with the right ID numbers (see Step 3). To see exactly what GitHub sent, run in CloudShell: `aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRoleWithWebIdentity --max-results 1` and look for `userName` |
| **Deploy to AWS** job fails with `required variable PII_ENCRYPTION_KEY is missing a value` | The server was set up before personal data was encrypted, and this is its first deploy since. The key is created on the next run | Open the failed run and choose **Re-run failed jobs**. It passes the second time. This happens once per old server, never on a new one |
| API container keeps restarting and its log says `PII_ENCRYPTION_KEY must be 64 hex characters` | Someone edited `/opt/pcbb/.env` by hand | Put the two keys back from Parameter Store (`/pcbb/prod/PII_ENCRYPTION_KEY` and `/pcbb/prod/PII_INDEX_KEY`). Do not make new ones: the data was encrypted with the old ones |
| Site is slow or containers restart on `t3.micro` | 1 GB of memory is tight | Update the stack and change **Server size** to `t3.small`. The data on the disk is kept |
| You wanted Mumbai but the console only offers Sydney | The account was made with the new AWS sign-up, which fixes the region | Use Sydney. Changing it needs "advanced features", which cannot be switched off again |

## Stopping and deleting

- **Pause for a while.** EC2 console, select the server, **Instance state**, **Stop instance**. You stop paying for the server but still pay about $6 a month for the disk and the fixed address. **Start instance** brings everything back, data included.
- **Delete everything.** CloudFormation, select the `pcbb` stack, **Delete**. The server, its disk and all data on it are removed. The backup bucket is kept on purpose. To remove that too, open S3, empty the bucket, then delete it. Also delete the parameters under `/pcbb/prod/` in Parameter Store. After that nothing is left that costs money. Careful: two of those parameters are the keys that encrypt personal data. A backup file is only readable with the keys it was made with, so delete them only when you no longer need any backup.
- **Bring it back later.** Do Step 3 again, then Step 5, because the new server gets a new address and a new ID. Steps 1 and 2 are done once and stay done.

## AWS Academy Learner Lab

A Learner Lab account from a university works differently from a normal AWS account. It cannot create IAM roles or budgets, and it stops your server whenever the lab session ends (about every 4 hours), so the site is only up while a session is running. This template has not been tested there. If you must use it, set these when creating the stack:

- **How new versions reach the server**: `poll`. The server checks GitHub every 5 minutes and updates itself, so GitHub needs no AWS login. Skip Step 5.
- **Existing instance profile**: `LabInstanceProfile`.
- **Your email address**: leave empty.

A normal AWS account is the better choice for a site that should stay online.

## What could come next

These are sensible upgrades if a course brief asks for them. None is needed for the app to work.

- **Managed database (Amazon RDS)** instead of the PostgreSQL container: automatic backups and patching, at about $15 a month more.
- **Two servers behind a load balancer** in two availability zones, so one can fail without the site going down.
- **A web application firewall** (AWS WAF) in front, to block common attacks before they reach the app.
- **Image scanning** in the pipeline, to catch known problems in operating system packages inside the images.
- **A VPN** from the hospital VM network to the server, so that staff and admin screens are reachable only from the hospital.

## Words you will meet

- **Container**: a running copy of an image. A small, isolated box with one program in it.
- **Image**: the packaged program plus everything it needs. Built once, run anywhere.
- **Registry**: a store for images. Ours is `ghcr.io`.
- **Reverse proxy**: a server that receives requests and passes them to another server. Caddy and Nginx both do this here.
- **Certificate**: the file that lets a browser trust the site and encrypt the connection. Let's Encrypt gives them out for free.
- **CI/CD**: continuous integration and continuous deployment. Tests and deploys that run automatically on every push.
- **Infrastructure as code**: describing servers and networks in a text file instead of clicking them together by hand.
- **IAM role**: a set of permissions in AWS that a person, server or program can use for a while.
- **OIDC**: a standard way for one service (GitHub) to prove its identity to another (AWS) without a shared password.
- **Stack**: everything CloudFormation created from one template.
- **Region**: a group of AWS data centres in one part of the world.
