# Python-HomeHub

English | [日本語](README.ja.md)

A home hub you control from your TV's web browser and your phone.
The lights, air conditioner, curtain and doorbell are simulated, so no real appliances move.
The user interface is in Japanese.

**Demo:** <https://python-homehub-demo.onrender.com/tv/>. The demo is currently suspended and may not respond. Screenshots are below. When it runs, anyone can use it, and it resets every hour. It is on a free plan, so the first load can take about 30 seconds.

- **TV screen:** a 10-foot UI you drive with only the remote control (arrow keys, OK, Back and the four colour buttons).
- **Phone screen:** appliance controls with detail panels. You can add it to the home screen (PWA).
- **Server:** Python (FastAPI), with a REST API and Server-Sent Events that push every change to the screens at once.
- **Cloud mode:** when the hub is on the internet, only devices the owner approves can use it. The TV shows a 6-digit code, and the owner approves it on their phone.

## Screenshots

| TV: home | TV: appliance control |
| --- | --- |
| ![TV home screen with the clock, weather, room tabs, appliance cards and scenes](docs/images/tv-home.png) | ![TV control screen for the air conditioner, showing power, mode and set temperature](docs/images/tv-device.png) |

| Phone: remote | Phone: detail panel | Phone: approving a device |
| --- | --- | --- |
| <img src="docs/images/phone-remote.png" width="240" alt="Phone remote with appliance cards and scene buttons fixed at the bottom"> | <img src="docs/images/phone-sheet.png" width="240" alt="Air conditioner panel with set temperature and mode"> | <img src="docs/images/phone-approve.png" width="240" alt="Screen where the owner enters the code shown on the TV and approves it"> |

| TV: connection code (cloud mode) |
| --- |
| ![TV that is not connected yet, showing a 6-digit code and the URL to open on the phone](docs/images/tv-connect.png) |

## Modes

| Mode | Where it runs | Who can operate it | Database |
| --- | --- | --- | --- |
| `local` | A PC at home | Phones paired with the PIN shown on the TV (same Wi-Fi) | SQLite |
| `demo` | Public demo | Anyone (resets every hour) | SQLite (inside the container) |
| `cloud` | On the internet, for your own use | Only the TVs and phones the owner approves | Oracle Cloud (Autonomous AI Database) |

## Architecture

```mermaid
flowchart TB
  tv["TV browser<br>/tv/ · web/tv/js"]
  phone["Phone<br>/remote/ · web/remote/js"]
  shared["web/shared/js<br>api.js (REST, SSE) · store.js (state)"]
  tv --> shared
  phone --> shared
  subgraph server["FastAPI (app/main.py)"]
    security["security.py<br>client checks · tokens · rate limits"] --> routers["routers/<br>API-01 to API-25"]
    routers --> services["services/<br>state · storage · history"]
    services --> drivers["drivers/<br>appliance simulator"]
    services --> db["db/<br>SQLAlchemy"]
    services --> clients["clients/<br>weather"]
  end
  shared -- "REST /api/v1" --> security
  services -. "SSE (live updates)" .-> shared
  db --> sqlite[("SQLite<br>local · demo")]
  db --> oracle[("Oracle<br>cloud")]
  clients --> meteo["Open-Meteo"]
```

| Part | Role |
| --- | --- |
| security.py | Checks where requests come from, device tokens, rate limits, CSP and Origin |
| routers/ | API-01 to API-25 (/api/v1/...) and the SSE stream |
| services/ | Changes state, saves it, keeps history and sends changes over SSE |
| drivers/ | Calculates each appliance's state (the simulator) |
| db/ | SQLAlchemy models and migrations. Types are Oracle-compatible |
| clients/ | Weather from Open-Meteo |

| Path | Contents |
| --- | --- |
| app/ | Server (Python 3.12, FastAPI, SQLAlchemy 2, Alembic) |
| web/tv/ | TV screen. Plain ES2017 with ES modules and no build step. Focus handling is in js/focus.js |
| web/remote/ | Phone screen (remote, pairing, login, device management). Has a manifest and icons for the home screen |
| web/shared/js/ | API calls, state and DOM helpers shared by the TV and the phone |
| tests/ | pytest (server), Vitest (screens, tests/web/), Playwright (integration tests in tests/e2e/, system tests in tests/system/) |
| Dockerfile, docker-compose.yml, render.yaml | Container, demo + Oracle setup for checks, and the Render settings (demo and cloud) |
| docs/ | Design document, open questions, a guide to reading the code, and test specifications and reports (in Japanese) |

## Getting started

You need [uv](https://docs.astral.sh/uv/), which also installs Python 3.12, and Node.js, which is only used for the screen tests.

```sh
cp .env.example .env
uv sync                                   # install dependencies
uv run alembic upgrade head               # create the database (homehub.db) and initial data
uv run uvicorn app.main:app --reload      # start the server
```

- **TV screen:** <http://localhost:8000/tv/>. On a keyboard, the arrow keys, Enter and Backspace (or Esc) stand in for the remote, and R, G, Y and B are the colour buttons.
- **API reference:** <http://localhost:8000/docs>

### Connecting a phone (local mode)

1. Start the server so that it can be reached from your LAN: `uv run uvicorn app.main:app --host 0.0.0.0`
2. On the TV screen, open Settings (yellow button) and choose 「スマホを接続」 (Connect a phone). A 6-digit PIN and a URL appear. They expire in 5 minutes.
3. On a phone on the same Wi-Fi, open the URL, enter the PIN and tap 「接続」 (Connect).
4. In Safari, tap Share, then Add to Home Screen, to open it like an app.

Connected phones are listed on the TV's Settings screen, where you can remove them. A removed phone returns to the PIN screen on its next action.

### Development APIs (not available in demo or cloud mode)

```sh
curl -X POST localhost:8000/api/v1/dev/doorbell/ring                       # ring the doorbell (alert on the TV)
curl -X PUT localhost:8000/api/v1/dev/devices/ac-living/online \
     -H 'Content-Type: application/json' -d '{"online": false}'           # take an appliance offline
curl -X POST localhost:8000/api/v1/dev/reset                               # reset everything
```

## Demo mode, Docker and Oracle

`APP_MODE=demo` is for the public demo. Anyone can use it without pairing.
It hides the development APIs and /docs, resets appliances, scenes and notifications every hour, and sends HSTS.

```sh
docker compose up --build -d        # demo + Oracle AI Database 26ai Free (Oracle takes 1 to 2 minutes the first time)
open http://localhost:8080/tv/
docker compose down -v              # stop, and delete the Oracle data
```

Local mode does not run in a container, because it accepts PIN requests only from the PC running the server.

### Cloud mode (approved devices only)

`APP_MODE=cloud` is for running the hub on the internet for your own use. The owner signs in on their phone with a passphrase. Any other TV or phone shows a 6-digit code, and the owner approves it on their phone. A device can stay connected for 4 hours, for 24 hours, or until it is removed.

```sh
uv run python -m app.passphrase     # make a hash from the owner's passphrase (16 characters or more)
APP_MODE=cloud OWNER_PASSPHRASE_HASH='scrypt:…' uv run uvicorn app.main:app
```

To try it locally, open <http://localhost:8000/tv/>. Over plain HTTP, the browser can keep the connection only on `localhost`.

### Connecting to Oracle Cloud (cloud mode)

Cloud mode stores its data in Oracle Cloud's Autonomous AI Database (Always Free).
Keep the wallet and the passwords outside the project, for example in `~/homehub-wallet/`.

```sh
# ~/homehub-wallet/homehub.env (never commit this file)
DATABASE_URL=oracle+oracledb://HOMEHUB_APP@<name>_tp     # <name> is in the wallet's tnsnames.ora
ORACLE_WALLET_DIR=/Users/<you>/homehub-wallet
DATABASE_PASSWORD='…'
ORACLE_WALLET_PASSWORD='…'
```

```sh
set -a; . ~/homehub-wallet/homehub.env; set +a
uv run alembic upgrade head          # create the tables and initial data
```

Use a dedicated database user, not ADMIN. It needs only CREATE SESSION, CREATE TABLE, CREATE SEQUENCE and a quota on the DATA tablespace.

### Deploying (Render)

render.yaml defines two services. In Render, choose New, then Blueprint, then this repository. Render builds both services from the Dockerfile and handles HTTPS.

- **python-homehub-demo:** demo mode. The database is SQLite inside the container.
- **python-homehub:** cloud mode. Enter the passphrase hash, database URL, database password and wallet password in the Render dashboard. Upload the wallet's `tnsnames.ora` and `ewallet.pem` as Secret Files. None of these go into the repository.

## Security

Local mode is built for use inside your home. Do not put it on the internet, and do not open ports on your router for it. Only demo and cloud modes are meant to be public.

- **local:** connections from outside the LAN (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) and localhost are refused with 403.
- **local:** API calls from anywhere other than localhost (the PC running the server) need the token received when pairing.
- **local:** traffic is plain HTTP, so anyone on the same Wi-Fi can see the token. Use it only on a home Wi-Fi network you trust.
- **cloud:** the token of an approved device is kept in a cookie that page scripts cannot read. The passphrase must be 16 characters or more, and the server stores only its hash.
- **Rate limits:** PIN entry is limited to 5 times a minute. Passphrase entry is limited to 5 times a minute, and 30 times an hour in total. Actions that change state are limited to 120 times a minute.

See chapter 10 of the design document (SEC-01 to SEC-20) for details.

## Tests

```sh
uv run pytest                                          # server (with branch coverage)
uv run ruff check . && uv run ruff format --check .    # lint and format
npm install && npm test                                # screens (Vitest and jsdom, including an ES2017 syntax check)
npx playwright install chromium                        # browser for the integration tests (first time only)
npx playwright test                                    # integration tests (start the servers automatically)
npx playwright test -c playwright.system.config.js     # system tests (run docker compose up first)
uvx pip-audit -r <(uv export --frozen --no-hashes)     # known vulnerabilities in dependencies
```

To run the server tests against Oracle, start Oracle with docker compose, then run:

```sh
TEST_DATABASE_URL='oracle+oracledb://homehub:homehub-dev@localhost:1521/?service_name=FREEPDB1' uv run pytest --no-cov
```

Checks on real phones are done by hand (docs/test/device-checklist.md). Results are in docs/test/report.md.

## Documentation

The specification is [docs/design.md](docs/design.md), the detailed design document. It is in Japanese and takes precedence over the code. To read the code, start with [docs/code-reading-guide.md](docs/code-reading-guide.md).

## License

The source code is released under the [MIT License](LICENSE).
The bundled fonts (Saira Extra Condensed and Zen Kaku Gothic New) are under the SIL Open Font License 1.1. Their license files sit next to the fonts in web/shared/fonts/ and web/tv/fonts/.
