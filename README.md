# SteamGifts Group website

<!-- website-description:start -->
A small, configurable Angular website for publishing the games owned by members of a Steam group. This starter intentionally contains one feature module: **Owned games**.
<!-- website-description:end -->

The checked-in `public/data/owned-games.json` contains fictional demonstration data, so the site works before a Steam API key is configured.

## Requirements

- Node.js 22
- npm 11
- Go 1.25, only when generating owned-games data locally
- A Steam Web API key, only when generating real data

<!-- template-setup:start -->
## Quick start

1. In **Actions**, run `Configure website`. Enter the SteamGifts group URL and, optionally, a group name and description. A blank group name is generated from the repository name.
2. Review the workflow's commit to `site.config.json` and this README title. You can edit either file manually at any time.
3. Replace `public/logo.svg` with your logo and update `site.logo` if its filename changes.

#### Local startup

1. Install and run the site:

   ```bash
   npm ci
   npm start
   ```

2. Open <http://localhost:4200>.

Configuration is checked before development and production builds. `site.config.schema.json` also gives JSON-aware editors field validation and autocomplete.
<!-- template-setup:end -->

## Generate real group data

The member updater reads a public SteamGifts group and creates `content/users.csv`. Run it after setting `steamGifts.groupUrl` in `site.config.json`:

```bash
npm run data:users
```

It waits a random 1.2 to 3 seconds between requests, follows every member page, and resolves each username to a SteamID64. If a member's Steam ID cannot be resolved after all retries, the updater writes `null` for that member and continues.

### Use a signed-in browser session locally

Public groups do not need a cookie. If SteamGifts requires your signed-in session to view the group, copy the `Cookie` request-header value from a logged-in browser session and expose it only for the local command.

Windows Command Prompt:

```bat
set "STEAMGIFTS_COOKIE=PHPSESSID=your-value"
npm run data:users
set "STEAMGIFTS_COOKIE="
```

Bash:

```bash
STEAMGIFTS_COOKIE='PHPSESSID=your-value' npm run data:users
unset STEAMGIFTS_COOKIE
```

To find the value, sign in to SteamGifts, open your browser's developer tools, select **Network**, reload the configured group page, open that document request, and copy the complete `Cookie` value under **Request headers**. Treat it like a password: never paste it into `site.config.json`, a committed file, an issue, or a workflow log. The updater sends it only to HTTPS requests for the exact `www.steamgifts.com` hostname.

To generate owned-games data locally, each member's Steam game details must be public. [Get a Steam Web API key from Steam](https://steamcommunity.com/dev/apikey), set it for the current shell, and run the generator.

Windows Command Prompt:

```bat
set "STEAM_API_KEY=your-key"
npm run data:owned
PowerShell
```

Bash:

```bash
STEAM_API_KEY='your-key' npm run data:owned
unset STEAM_API_KEY
```

The generator:

- Reads `minimumOwners` and `dataFile` from `site.config.json`.
- Reads members from `content/users.csv`.
- Retries transient Steam API failures and limits request frequency.
- Counts a game no more than once per member.
- Leaves the existing published file unchanged if no libraries can be read.

Never commit the API key. The generated JSON contains aggregate game counts, not Steam IDs or usernames.

## Group-member update

Group-member discovery is intentionally manual. Run it once after creating the repository, and run it again only when you want to synchronize membership changes.

1. Confirm that `steamGifts.groupUrl` in `site.config.json` points to your public SteamGifts group.
2. Before running it requires a signed-in SteamGifts session, open **Settings → Secrets and variables → Actions** and add the browser `Cookie` request-header value as a repository secret named `STEAMGIFTS_COOKIE`and provide this value based on your cookie `PHPSESSID`=`your-value`
3. In **Actions**, run `Update group members` and review its generated commit.

SteamGifts session cookies can expire; replace the secret if an authenticated update starts returning authorization errors. Never store the cookie as a repository variable or commit it to a file.

## Owned-games data updates

The separate `Update owned games` workflow reads the checked-in `content/users.csv`. It can run manually or every three days and does not change group membership.

1. Open **Settings → Secrets and variables → Actions**.
2. Add a repository secret named `STEAM_API_KEY`.
3. Add a repository variable named `DATA_UPDATES_ENABLED` with the value `true` to enable scheduled runs.
4. In **Actions**, run `Update owned games` once and review its generated commit.

Manual runs do not require `DATA_UPDATES_ENABLED`. If either workflow cannot push its generated commit, allow read/write workflow permissions under **Settings → Actions → General** or adjust your branch protection rules.

## Deploy to GitHub Pages

1. Open **Settings → Pages** and select **GitHub Actions** as the publishing source.
2. Add a repository variable named `PAGES_DEPLOYMENT_ENABLED` with the value `true`.
3. Run `Deploy website to GitHub Pages` from the **Actions** tab.

After that, pushes affecting the application, configuration, or generated data deploy automatically. The workflow uses GitHub Pages' reported base path, so project sites such as `https://owner.github.io/repository/` work without hard-coded repository names.

## Choose when to update the template

Template versions never install automatically. Each generated website records its installed release in `.template/version`.

To install a release, open **Actions > Update template**, run the workflow, and enter the exact version you want, such as `v0.2.0`. The workflow preserves website-owned files, applies versioned migrations, runs every test and the production build, and opens a pull request. The website changes only after its owner merges that pull request.

Because template releases can modify GitHub Actions workflows, first add a narrowly scoped fine-grained token as the `TEMPLATE_UPDATE_TOKEN` repository secret. It needs **Contents**, **Pull requests**, and **Workflows** read/write access to that repository. See [`docs/UPDATING.md`](docs/UPDATING.md) for the secure one-time setup and complete update process.

## Configuration

The first template version has one module:

```json
{
  "modules": {
    "ownedGames": {
      "enabled": true,
      "minimumOwners": 2,
      "pageSize": 50,
      "dataFile": "data/owned-games.json"
    }
  }
}
```

Set `enabled` to `false` to remove the page and its navigation entry. The site will show a configuration message until another module is introduced.

## Commands

| Command | Purpose |
| --- | --- |
| `npm start` | Validate configuration and start the development server |
| `npm test` | Run Angular unit tests once |
| `npm run build` | Validate and create the production website |
| `npm run validate` | Validate `site.config.json` without building |
| `npm run data:users` | Refresh `content/users.csv` from the configured SteamGifts group |
| `npm run data:owned` | Generate aggregate owned-games data |
| `go test ./...` | Test the Go data generators |

<!-- template-maintainer:start -->
## Publishing this starter as a template

This folder is designed to become its own repository. After moving or pushing it to GitHub, open **Settings** and enable **Template repository**. Users can then choose **Use this template → Create a new repository**.

Choose and add an open-source license before publishing. This initial version deliberately does not assume a license.

Maintainers should follow [`docs/RELEASING.md`](docs/RELEASING.md). Ready-to-paste notes for the first release are available at [`docs/releases/v0.1.0.md`](docs/releases/v0.1.0.md).
<!-- template-maintainer:end -->
