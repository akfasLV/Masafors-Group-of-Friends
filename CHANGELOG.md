# Changelog

All notable template changes are documented here. Website owners choose an exact release through the **Update template** workflow; releases are never installed automatically.

## v0.1.2

- Fixed generated-website validation after release notes became template-maintainer-only files.
- Added an explicit release-metadata validation command for template maintainers.

## v0.1.1

- Configured websites now remove template-maintainer README sections and release-authoring files.
- Added backward-compatible cleanup for websites created from `v0.1.0`.

## v0.1.0

- Added configurable branding and site text.
- Added the owned-games module with search and pagination.
- Added the Steam owned-games data generator and scheduled refresh workflow.
- Added a separate manual workflow for SteamGifts group-member discovery from the configured public group URL.
- Added optional local SteamGifts browser-cookie authentication through `STEAMGIFTS_COOKIE`.
- Added a one-time website configuration workflow that customizes site metadata and the README title.
- Added static builds and GitHub Pages deployment.
- Added explicit-version template updates with protected website files and versioned migrations.
