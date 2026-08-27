# Publishing template releases

Keep the default branch usable and release-ready because GitHub creates new repositories from that branch.

## Before the first public release

1. Choose and add an open-source `LICENSE`. Do not publish the reusable template without explicit license terms.
2. Make the repository public so generated websites can read release tags without an additional access token.
3. Confirm the repository is marked as a GitHub template.
4. Confirm `.template/version` and the npm package version are both `0.1.0`.
5. Run `npm ci`, `npm run validate:release`, `npm test`, `npm run build`, and `go test ./...`.
6. Commit and push all release files to `main`.

## Prepare a later release

1. Develop the change on a branch.
2. Add every new template-owned file to `.template/managed-files.json`.
3. If website-owned configuration must change, add a migration following `.template/MIGRATIONS.md`.
4. Keep new modules disabled by default in migrations for existing websites.
5. Set `.template/version` to the new version.
6. Update the npm version and lockfile with `npm version X.Y.Z --no-git-tag-version`.
7. Update the changelog or release notes.
8. Run `npm run validate:release` and the complete test and build suite.
9. Merge the release-ready change into `main`.

Use semantic versions:

- Patch, such as `v0.1.1`: compatible fixes.
- Minor, such as `v0.2.0`: compatible features or optional modules.
- Major, such as `v1.0.0`: an update that needs special migration or user attention.

## Publish on GitHub

1. Open **Releases > Draft a new release**.
2. Create a tag exactly matching `.template/version`, including the `v` prefix.
3. Target the release-ready commit on `main`.
4. Use the matching file in `docs/releases/` as the starting release description.
5. Optionally select **Generate release notes** and incorporate the relevant entries.
6. Publish the release.

Do not move or replace a published release tag. Generated websites request that exact tag and verify the version stored inside it.
