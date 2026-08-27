# Group members

`users.csv` is normally generated from `steamGifts.groupUrl` in `site.config.json`:

```bash
npm run data:users
```

The group must be publicly readable. The updater leaves the existing file unchanged unless it can resolve every listed SteamGifts member to a SteamID64.

For a group that requires a signed-in session, set the local `STEAMGIFTS_COOKIE` environment variable before running the updater. See the root `README.md` for browser and cleanup instructions. Never commit the cookie.

You can also maintain the file manually, using one group member per row:

```csv
username,steam_id
ExampleMember,76561198000000000
```

Steam IDs must be 17-digit SteamID64 values or `null` when the ID could not be resolved. Members with `null` IDs are counted in the group total but skipped by the owned-games generator. Manual changes are replaced the next time the member updater runs. A member's game details must be public for the owned-games generator to read their library.
