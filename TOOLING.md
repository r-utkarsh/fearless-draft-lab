# Tooling

- **IntelliJ IDEA and JetBrains Air** provided the IDE workspace, planning and coding-agent environment. Junie's plan documents the initial analysis, and its manual draft types and tests formed the starting point for upcoming-series entry. Codex extended the browser, archive, and verification workflows in Air. [AI showcase](AI_SHOWCASE.md)
- **Node.js 24 and TypeScript** handle the offline feed import and the validation commands. The same draft engine runs in the local server and fictional browser build. [CLI usage](cli/README.md)
- **React and Vite** produce a local dataset-driven workspace and a static Pages build. The static build generates fictional history in a temporary directory. [Pages build source](cli/fearless/fictional-pages.ts)
- **Node test, Playwright and GitHub Actions** check parsing, rules, the local server, desktop and mobile flows, the blind reveal boundary, failed-load recovery, and the prep-sheet PDF. [Checks workflow](.github/workflows/checks.yml)
- **Kiro CLI** ran the final pre-submission audit outside the IDE. Its fixes keep map side separate from draft order, remove build-machine paths from the published demo data, and clear stale preparation after a failed load. Each fix has a regression test in the same suites.

## Release checks

```powershell
npm.cmd run build:pages
node cli/release-gate.ts --dist dist-pages --history
```

The scanner checks tracked and unignored source files and the Pages build. With the dataset configured, it also flags matching series IDs and names. Name matches can include champion names or ordinary words and require review. The history flag checks restricted paths and exact series IDs in reachable local Git refs. Keep derived archives and validation reports in the ignored local directory. See the [starter data license](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter/blob/main/LICENSE.md).

## GitHub Pages

The public submission uses the `/fearless-draft-lab/` Pages base path and the clean `master` history. The Actions workflow builds and verifies the fictional artifact in its test job before packaging it. To enable automated releases, set the Pages source to **GitHub Actions** and the repository variable `ENABLE_PAGES_DEPLOY` to `true`. A successful check on `master` then publishes `dist-pages`, and a separate job runs the desktop and mobile tests against the deployed URL. Pull requests run checks with read-only permissions. [Public source repository](https://github.com/r-utkarsh/fearless-draft-lab)

To run the published checks locally, set `FEARLESS_PAGES_URL` to the deployed URL before calling `npm.cmd run test:browser`. The local-server test is skipped for that run. [GitHub Pages publishing sources](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
