# Deployment auf den Hetzner-Server

Gleiches Schema wie teamtafel und schul-ag-portal: Der gemeinsame Traefik (aus dem schul-ag-portal-Repo, Netz `proxy`, Resolver `letsencrypt`) findet den Container über seine Labels und holt das Zertifikat.

- **Push auf `main`** → Image-Tag `staging` → `tt-turnier-staging` (hinter der BasicAuth `auth` des Traefik)
- **release-please-PR mergen** → Release `vX.Y.Z` → Image-Tags `X.Y.Z` + `latest` → `tt-turnier` (Produktion)

Der Workflow kopiert `compose.yaml` und `compose.staging.yaml` nach `~/tt-turnier/` und startet per SSH `docker compose pull` + `up -d --wait`. Die `.env.<umgebung>` schreibt er bei jedem Deploy neu aus den Secrets.

## Einmalige Einrichtung

1. **DNS:** A-Records für die Subdomain und `staging.`-Subdomain auf den Server.
2. **Repo-Secrets** (Werte wie in teamtafel): `HETZNER_HOST`, `HETZNER_USER`, `HETZNER_SSH_KEY`.
3. **Environments** `staging` und `production` (Settings → Environments), jeweils mit den Secrets:
   - `APP_HOST`, Produktion `turniere.schwarzpost.de`, Staging z. B. `staging.turniere.schwarzpost.de`
   - `TT_ADMIN_PIN`: lange, zufällige PIN ohne Anführungszeichen. Gilt für alle Turniere statt `admin123`; ein Wechsel meldet verbundene MCP-Clients ab.
4. **release-please:** Secret `RELEASE_PLEASE_TOKEN` (Fine-grained PAT nur für dieses Repo, *Contents* + *Pull requests* read/write). Ohne ihn startet CI auf dem Release-PR nicht und `main` lässt ihn wegen der Pflicht-Checks nicht mergen. Außerdem unter Settings → Actions → General *Allow GitHub Actions to create and approve pull requests* aktivieren.

## Adresse ändern

Der Hostname steht nur im Secret `APP_HOST` des Environments; Traefik-Router, Zertifikat und `TT_PUBLIC_URL` (OAuth-Issuer des MCP-Servers) hängen daran. QR-Codes und WebSocket nehmen die Adresse aus dem Browser. Eine Weiterleitung von der alten Adresse gibt es nicht.

1. **DNS:** A-Record (und ggf. AAAA) für den neuen Namen auf den Server. Erst warten, bis `dig +short <neu>` die Server-IP liefert, sonst scheitert die HTTP-Challenge von Let's Encrypt.
2. **Secret:** `APP_HOST` im Environment ändern (nur den Namen, ohne `https://`).
3. **Deployen:** ein Secret-Wechsel allein startet nichts. Produktion: im letzten Release-Lauf von *Deploy* den Job `deploy` neu starten (*Re-run jobs*), der schreibt `.env.production` mit dem neuen Namen. Staging: *Run workflow* auf `main`.
4. **Prüfen:** neue Adresse im Browser (Zertifikat, Versionsfußzeile), Hallen-Monitor-QR zeigt die neue Adresse.
5. **MCP-Clients** neu verbinden: in claude.ai den Connector mit `https://<neu>/mcp` neu anlegen, bei Claude Code `claude mcp remove` + `add`. Die alte URL antwortet nicht mehr.
6. Ausgedruckte QR-Codes/Links mit der alten Adresse ersetzen; den alten DNS-Eintrag danach löschen.

## Daten
Die SQLite-DB liegt im Docker-Volume `tt-turnier_data` (Staging: `tt-turnier-staging_data`). Sichern:
```bash
docker run --rm -v tt-turnier_data:/d alpine cat /d/turnier.db > turnier.db
```
