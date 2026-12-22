# Running PCBB day to day

PCBB is live. This page says where each job is done. There are three places:

| Place | What it is for | Costs extra? |
| --- | --- | --- |
| **Admin control panel** (`/admin` on the live site, super admin) | Everything inside the app: accounts, hospitals, the announcement, pausing sign-up, the activity log, a health check | No |
| **GitHub** (the Actions tab of the repository) | Putting a new version live, going back to an older one | No |
| **AWS console** | The server itself: logs, backups, alarms, the bill | No more than the server already costs |

The setup itself is explained in [`DEPLOYMENT.md`](DEPLOYMENT.md). The admin panel is explained in [`../software-engineering/ADMIN-PANEL.md`](../software-engineering/ADMIN-PANEL.md).

## Which place for which job

| I want to... | Where |
| --- | --- |
| Give a new colleague an account, or reset their password | Admin, Accounts |
| Stop somebody's access right now | Admin, Accounts, open the account, **Turn account off** |
| Add a hospital | Admin, Hospitals |
| Tell every visitor something | Admin, Site settings, Announcement |
| Stop new sign-ups for a while | Admin, Site settings, New accounts, Paused |
| See who did something | Admin, Activity log |
| See whether the site is healthy | Admin, Overview, System health |
| See which version is live | Admin, Overview (the version is a link to the commit) |
| Put a new version live | Merge a pull request into `main`. GitHub does the rest in about five minutes |
| Go back to an older version | GitHub, Actions, **Deploy**, **Run workflow**, paste the full id of an older commit |
| Read the server's own logs | AWS, the `LogsUrl` output of the `pcbb` stack |
| Find or restore a backup | See "Backups" in [`DEPLOYMENT.md`](DEPLOYMENT.md#day-to-day) |
| Stop paying | See "Stopping and deleting" in [`DEPLOYMENT.md`](DEPLOYMENT.md#stopping-and-deleting) |

## A two-minute daily check

1. Open Admin, Overview. All three parts should say **Working**.
2. Look at **The last 24 hours**. Many refused sign-ins with few successful ones can mean somebody is guessing passwords. Click the number to see the lines.
3. Look at **Latest admin changes**. Every line should be something you or a fellow admin meant to do.

## When a part is not answering

| The overview says | Likely cause | What to do |
| --- | --- | --- |
| The page does not open at all | The server or the web container is down | AWS console: is the instance running? Then the logs. A fresh deploy (GitHub, Actions, Deploy, Run workflow) restarts every container |
| Database: Not answering | The database container stopped or the disk is full | Read the `pcbb-db-1` log stream. Run the Deploy workflow again to restart it. If data is damaged, restore last night's backup |
| ID service: Not answering | The `fake-nadra` container stopped | Sign-up and donor registration fail until it is back, everything else works. Run the Deploy workflow again |
| Everything works but a change is missing | The deploy failed, so the old version is still live | GitHub, Actions, open the failed run. The version on the overview tells you what is really live |

## Good habits

- Keep at least two super admin accounts, each for one person. PCBB will not let the last one be removed, but a second one saves you if a password is lost.
- Turn an account off the day somebody leaves. Do not share accounts.
- Take the announcement down when it is no longer true.
- Never regenerate the two encryption keys (`PII_ENCRYPTION_KEY`, `PII_INDEX_KEY`). The database and every backup become unreadable.
