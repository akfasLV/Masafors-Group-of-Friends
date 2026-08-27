# Template migrations

Add one migration when a release needs to change a website-owned file such as `site.config.json`.

1. Create `.template/migrations/vX.Y.Z.mjs`.
2. Export an async `migrate(context)` function.
3. Add the file to `.template/managed-files.json`.
4. Register the version and file in `.template/migrations.json`.

The context provides `targetRoot`, `readJson(relativePath)`, and `writeJson(relativePath, value)`. Migrations must preserve existing values and only add or transform fields required by the new release. They run in ascending version order after managed files are synchronized and before validation and tests.

