# Hydrographer: A Day on the River

A hydrometric routine-visit game with reusable runtime models, procedural terrain and synthetic test fixtures.

Node 24 is required for the bundled node:sqlite score service. Development binds to 127.0.0.1:4193 and creates fresh local score state in ignored server/.data. Static hosting does not provide the score API. Use fictional player names. Runtime and test GLBs are included; native authoring masters and reference photographs are not required to build.

## Run locally

Verified tooling: Node 24.19.0 and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
pnpm dev
```

## Checks

```sh
pnpm test
```

## Reuse and contributions

Mallee HydroTech-owned code is MIT licensed (LICENSE). Original artwork and training assets are CC BY 4.0 (ASSET-LICENCES.md and LICENSE-ASSETS.txt); third-party exceptions and credits are retained.

Fork this repository, make a branch and open a pull request. You do not need collaborator write access. See CONTRIBUTING.md.

This is a training tool. Keep credentials, real learner/player records and operational data out of examples and contributions. Public links to the Mallee HydroTech website provide navigation; no account is required to run locally.
