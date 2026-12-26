# WheresMyMoney

<img src="brand/wmm-logo-dark.svg" alt="WheresMyMoney" width="340">

A self-hosted balance sheet for a household: what you own, what you owe and where it's heading, every year side by
side. It runs on your own home server in Docker, keeps everything in a small SQLite database, and serves a web app for
desktop and phone. There's no bank connection: you type a handful of balances when they change.

## Alpha

WheresMyMoney is in **alpha**. It runs one household's money; expect rough edges, keep the backups it makes, and tell us
what goes wrong.

**Known limitations:**

- Served over plain HTTP with household sign-in. Keep it on your home network (use a VPN to reach it from outside);
  don't port-forward it.
- The years ahead are estimates from the growth and savings you type, for your own planning. They're general
  information, not advice.

**Backups.** Every update backs up the database to `data/backups/` first, and it's backed up each night at 3am. For a
copy that survives losing the machine, copy `data/` and `.env` somewhere else now and then.

## What it does

- **Balance sheet:** a chart over the whole table, a column a year. Hover over or choose a year and the figures follow;
  choose a row to see it alone. Past years are what you typed; the years ahead are worked out.
- **Update balances:** one figure a row for this year, a past year to correct it, or a year ahead to plan it.
- **Items:** add anything you own or owe. Something sold or paid off finishes from a year and keeps its past; something
  that shouldn't be there comes off every year, and can be put back.
- **What we assume:** each item's growth or interest, and what's added or repaid a year.
- **Mortgage offset:** when your savings cover the home loan, the interest they save each year, and what more savings,
  bigger repayments or another rate would change.
- **Goals:** where you want net worth, or any item, to be at the end of each year, and how you went against it. Goals stay
  put when the sheet changes, and show on it too. Balances are kept by date as you update them, so goals are judged by the pace you're
  really saving and repaying at.
- **What if:** a slider for each item's growth and savings, your loan's rate and repayments, and extra savings, with net
  worth moving across every year. Keep one by putting it on the sheet or making it your goals.
- **Early retirement:** the first year the sheet could pay for life without work, what you could spend a year by when you
  stop, and how long the money lasts.
- **Household:** everyone signs in as themselves.

Earlier versions tracked accounts, bills, spending, investments and retirement. Those pages are gone; their data is
still in the database and the API still answers, but nothing there is kept up to date.

## What you need

A computer on your home network that stays on, with Docker: a Linux box, a Proxmox LXC or VM, a Raspberry Pi (64-bit),
or a Mac with Docker Desktop.

## Install

On Linux, log in to the machine and run:

```bash
curl -fsSL https://raw.githubusercontent.com/KlemmyDev/WheresMyMoney/main/install.sh | bash
```

On a Mac, install [Docker Desktop](https://docs.docker.com/desktop/setup/install/mac-install/), open it once, then run
the same command from your home folder (`cd ~` first).

The installer:

1. downloads WheresMyMoney into `./wheresmymoney` (installing git and Docker first if they're missing, after asking);
2. asks your time zone and the port (8080 unless you choose another);
3. backs up the database if there is one, builds the image and starts it;
4. sets up updates from the app (a cron job that runs `updater.sh` every minute and only acts when you press Update now);
5. prints the address, and the **set-up code** for the first account.

Then open `http://<the machine's address>:8080`, enter the set-up code with a username and password, and add the
first thing you own. Add the rest of the household in
**Settings → Household**.

To try it first with a made-up household, set `DEMO=true` in `.env` before the first start (it only ever fills an
empty database).

### Settings

`.env` next to `docker-compose.yml` holds the few settings that live outside the app (everything else is set in it):

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | The port it's served on. |
| `TZ` | `Australia/Brisbane` | Your time zone: days roll over at midnight here. |
| `AUTH` | `true` | Sign-in. Only turn it off behind a reverse proxy that signs people in. |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1` | Behind a reverse proxy, its address, so sign-in sees each browser's own. |
| `DEMO` | `false` | Fill an empty database with a made-up household. |
| `API_DOCS` | `false` | Serve the API's documentation at `/api/docs` (behind sign-in). |

`bash install.sh --configure` changes the time zone and port and restarts it.

On a phone, add it to your Home Screen (Share → Add to Home Screen) for an app of its own.

## Updates

Choose a channel in **Settings → Updates and backups**:

- **Nightly:** every change as it's merged.
- **Beta:** each release and pre-release as it's tagged (a new install's).
- **Stable:** releases only.

**Update now** asks the updater on the machine to run `install.sh`, which backs up the database, builds the new version
and restarts it (the app can only ask; it never controls Docker itself). Or, from the `wheresmymoney` folder:

```bash
bash install.sh                     # update to the channel's newest
bash install.sh --channel stable    # move to another channel (going back if it's behind)
bash install.sh --rollback          # back to the version before the last update, with its database
```

`bash start.sh` starts it (and Docker) without updating; `bash install.sh --uninstall` removes the container and
images and leaves `data/` and `.env` alone.

## Backups and restoring

The database is `data/wheresmymoney.db`. Backups in `data/backups/` are made before every update (the newest 5 are
kept, and the newest from each of the last 5 versions), each night at 3am (the last 14), and whenever you choose
**Back up now**. To restore one: stop it (`docker compose stop`), copy the backup over `data/wheresmymoney.db` (and
delete `data/wheresmymoney.db-wal` if there is one), and start it (`bash start.sh`).

Forgotten every password? `docker compose exec wheresmymoney python -m app reset-account` removes the sign-ins (not the
money) and prints a new set-up code.

## How it fits together

One service in Docker Compose: a FastAPI app (`app/`, a folder per feature) with the React web app (`web/`) built into
it, and the household's SQLite database in `data/`. It runs as an ordinary user, not root, and its logs are kept to
30 MB. Nothing about your money leaves it: the only requests out are update checks to GitHub (which you can turn off).

[CONTRIBUTING.md](CONTRIBUTING.md) explains running it locally and the checks before a pull request;
[docs/plan.md](docs/plan.md) is the plan, phase by phase.

## Licence

MIT. See [LICENSE](LICENSE).
