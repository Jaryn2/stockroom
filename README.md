# Stockroom

Java order picking, stock counts, and manager approvals.

[![Build and test](https://github.com/Jaryn2/stockroom/actions/workflows/check.yml/badge.svg)](https://github.com/Jaryn2/stockroom/actions/workflows/check.yml)

[Try Stockroom in your browser without an account](https://jaryn2.github.io/projects/stockroom/demo/)

[Project page and walkthrough](https://jaryn2.github.io/projects/stockroom/) · [Code guide](GUIDE.md) · [Learning guide](docs/LEARNING.md)

![Stockroom local screenshot](docs/screenshots/stockroom-orders.png)

## Run the local app

Install Python 3.12 or newer and Docker with Compose. Run these commands from this repo's root:

```sh
python scripts/setup.py
docker compose up --build -d
```

Open http://127.0.0.1:5401. It opens with sample orders and stock. Use **View as** to switch between worker and manager. Your changes stay in your browser.

+To use the Java service and PostgreSQL database, choose **Use the local database**. Sign in as `worker` or `manager` with the `DEMO_PASSWORD` in your `.env` file. The setup script creates random passwords and keeps existing settings when run again.

Four fictional products are added at startup. Create an order to try picking, shortages, and loading.

The ports bind to localhost. Stop the app with `docker compose stop`. Saved data stays in a Docker volume. Starting with `docker compose up -d` keeps those records. The screenshots show a workspace after following the sample tasks; a fresh database has less history.

## Check it

Tests use a separate database and ports. They do not edit the demo database.

```sh
python -m venv .venv
# Activate .venv using the command for your shell.
python -m pip install -r requirements-dev.txt
python scripts/setup.py --test
docker compose --env-file .env.test -f compose.test.yaml up --build -d
python scripts/wait_ready.py
python -m pytest integration -q
docker compose --env-file .env.test -f compose.test.yaml down
```

The Docker build runs TypeScript checks and builds the React frontend. It also compiles and packages the Java service. Integration tests send real HTTP requests and check PostgreSQL records. The workflow runs the same steps on GitHub. Open its badge for the result of the current commit.

## Structure

- `web/src`: React pages, TypeScript requests, and CSS.
- `src/main/java`: Java routes, sign-in rules, and stock transactions.
- `src/main/resources/schema.sql`: tables and database rules.
- `integration`: complete requests against the running API and test database.
- `docs`: screenshots, measured results, and explanations.

## Scope

This is a personal learning project with sample data. The app runs locally; the public project page links to a browser demo and walkthrough. It is not a production service or software used by a former employer.

The accounts are fixed demo roles. There is no registration, barcode hardware, or shipping integration.

LLMs helped with implementation, tests, documentation, and explanations of unfamiliar parts of the stack. The guides are included so I can study the code and explain its decisions. See [verification notes](docs/VERIFICATION.md) for the measured checks and remaining work.
