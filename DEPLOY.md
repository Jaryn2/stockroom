# Staging a private demo

The Dockerfile packages the React app into the Spring Boot jar. Run the included Compose file on a host with Docker Compose, create credentials with python scripts/setup.py, and use docker compose up -d --build. The app binds to host loopback on port 5401. Keep the database and Redis on their internal network. Use fictional data only. Both sample roles use the same demo password.

For a managed container, set DB_URL to the private JDBC URL, DB_USER, DB_PASSWORD and DEMO_PASSWORD through the host secret manager. Leave BOARD_CACHE off unless SPRING_DATA_REDIS_URL points at the dedicated private Redis instance. Use the host's persistent PostgreSQL service. A single web replica uses in-memory sessions. Route HTTPS to port 8080 and allow WebSocket upgrades at /api/live. Restrict access to invited testers. Enable secure session cookies when served over HTTPS. Do not commit passwords.

Use /api/health for database readiness. Schedule python scripts/monitor.py https://YOUR-HOST every minute and alert on repeated nonzero exits. The JSON output includes elapsed milliseconds. A passing probe checks the application and database. Check cache behavior and a second signed-in browser separately. Review host logs for restart loops and test a fresh sign-in after deploys.

Take a database backup before schema changes. Deploy the previous container image to roll back application changes. Keep the additive revision table until the rollback window ends. Run the integration suite against an isolated test database before exposing a new build.
