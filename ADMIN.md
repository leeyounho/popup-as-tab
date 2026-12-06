# Popup as Tab deployment guide

Build the release on Windows with PowerShell, Node.js 24, and npm. Run the commands below from the repository root. Store publication requires access to the publisher account for the target store.

## 1. Set the release version

For an update, choose a version higher than the one already published in each target store. Set `version` in [manifest.json](manifest.json) to that number. Then use the manifest version to update [package.json](package.json) and the lockfile together.

```powershell
$releaseVersion = (Get-Content -Raw manifest.json | ConvertFrom-Json).version
npm version $releaseVersion --no-git-tag-version --allow-same-version
```

## 2. Build and package

```powershell
npm ci
npm run package
```

The packaging command checks TypeScript, rebuilds `dist/`, runs the automated tests, and validates the deployment files. It then creates the ZIP and checks its contents against the file list in the [packaging script](scripts/package-extension.ps1). The final `Created` line gives the path to **`release/popup-as-tab-<version>.zip`**. Running the command again with the same version replaces that archive.

If a check fails, fix the reported error and rerun the packaging command. An archive from an earlier build may still be present in `release/`.
