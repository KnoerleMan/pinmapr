# 0015 – Data packs from the extension

## Context

M12: create boards and upgrade data packs from VS Code, also for users without a local copy of the
packs, and for repositories hosted on GitHub (possibly private) or Azure Repos.

## Decision

- **Sources, in order**: `pinmapr.dataPath` (folder, zip or folder of either); then `pinmapr.dataRepo`:
  - `owner/repo` or a GitHub URL: the pack zips (`pinmapr-data-<pack>-<version>.zip`) of the newest
    published release (drafts and pre-releases are skipped). Anonymous first; on 401/403/404 the VS Code
    GitHub session (`repo` scope) is requested, so private repositories work without tokens in settings.
    `pinmapr.githubApiUrl` supports GitHub Enterprise Server.
  - any other git URL (Azure Repos), and GitHub when the API fails: `git ls-remote --tags` picks the
    newest version tag (`v2026.12.0`), then a shallow sparse clone of `data/` at that tag
    (`--filter=blob:none` with a fallback without it). The user's own git credentials apply.
  - Downloads are cached in the extension's global storage, per asset name or per URL + tag.
- **New Board** is a three-step wizard: vendor family (= data pack name), device (the part number
  encodes the package; the package is shown next to it), board name. Vendored devices of the project
  are offered as well. Remote sources are only contacted if the device is not available locally or the
  user browses.
- **Upgrade Pack** finds, for each board, the newest version of its pack family that contains its part,
  computes the impact with `core.upgradeImpact` (new and resolved findings, changed pins the board uses,
  number of changed pins overall), shows it as a Markdown report and asks before writing (modal). On
  confirmation the device file is replaced and `device.pack`/`device.integrity` are updated with
  targeted edits and saved.
- Tests use a local HTTP server as the GitHub API and a local git repository with a tag as the git
  remote; no network access is needed.

## Consequences

The release workflow's asset names are now a contract with the extension (`PACK_ASSET`). A pack is
only picked up from GitHub after the owner publishes the draft release.
