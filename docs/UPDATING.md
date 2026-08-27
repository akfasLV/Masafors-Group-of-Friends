# Updating a generated website

Template updates are explicit. This website never installs a new template release automatically.

## One-time GitHub setup

Template releases can add, change, or remove files under `.github/workflows/`. GitHub does not allow the built-in `GITHUB_TOKEN` to push those changes, even when the workflow requests `contents: write`. Configure a narrowly scoped fine-grained personal access token so the updater can create its branch and pull request:

1. Open your GitHub **Settings > Developer settings > Personal access tokens > Fine-grained tokens** and select **Generate new token**.
2. Choose an expiration date and select only the generated website repository under **Repository access**.
3. Under **Repository permissions**, grant **Contents: Read and write**, **Pull requests: Read and write**, and **Workflows: Read and write**.
4. Generate the token and copy it immediately.
5. Open the website repository's **Settings > Secrets and variables > Actions**.
6. Create a repository secret named `TEMPLATE_UPDATE_TOKEN` and paste the token as its value.
7. Open **Settings > Actions > General**. Under **Workflow permissions**, enable **Allow GitHub Actions to create and approve pull requests**, then save the setting.

Treat the token like a password. Replace the secret when the token expires or is revoked. Organization policy can restrict token creation, repository access, or workflow permissions; in that case, ask an organization administrator to provide an equivalent GitHub App token.

For releases that do not change workflow files, the updater can fall back to the repository's built-in `GITHUB_TOKEN`. Configuring `TEMPLATE_UPDATE_TOKEN` once prevents updates from unexpectedly failing when a later release includes workflow changes.

## Install a chosen version

1. Read the desired version's release notes in the template repository.
2. Confirm that the `TEMPLATE_UPDATE_TOKEN` repository secret is configured and has not expired.
3. Open **Actions > Update template** in your website repository.
4. Select **Run workflow**.
5. Enter the complete release number, such as `v0.2.0`.
6. Select **Run workflow** again.
7. Open the pull request linked in the completed workflow summary.
8. Review and merge the pull request.

The deployment configured for the website runs after the merge.

## What the updater protects

Updates do not replace:

- `site.config.json` values; release migrations may add required defaults while preserving existing values.
- `content/`, including the member list.
- `public/logo.svg`.
- `public/data/`, including generated owned-games data.
- `README.md`.
- Repository secrets, variables, domains, and provider settings.

The updater synchronizes only files declared in `.template/managed-files.json`, removes managed files retired by a release, runs migrations in version order, and writes `.template/version` only after synchronization and migrations succeed.

Downgrades are intentionally blocked. Restore an earlier website commit if a merged update must be rolled back.
