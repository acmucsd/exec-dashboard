# Exec Dashboard

## Quick Start

Requires Node.js, Make, and Docker with Compose.

1. Configure Compose:

   ```sh
   cp .env.compose.example .env.compose
   # Edit as needed
   ```

2. Configure backend env:

   ```sh
   cp backend/.env.example backend/.env
   # Edit as needed
   # Make sure Postgres credentials match up with .env.compose
   ```

3. Configure `../kartana/.env` and `../membership-portal/.env` using the [Kartana](https://github.com/acmucsd/kartana#readme) and [Membership Portal](https://github.com/acmucsd/membership-portal#readme) setup instructions. Alternatively, put the files elseware (e.g. at the root of this repo) and set `KARTANA_ENV_FILE` and `MEMBERSHIP_PORTAL_ENV_FILE` in `.env.compose`.
4. Install and start:

   ```sh
   make install
   make dev
   ```

   To build Kartana and Membership Portal from local checkouts instead, use:

   ```sh
   make dev-local
   ```

5. Ctrl-C to stop Nest and Vite; `make down` to stop the containers.
