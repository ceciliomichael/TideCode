# TideCode

A desktop AI workspace for chat, code and projects. The redesigned application starts a fresh release line at version 1.0.0.

## Download

[Windows x64 installer](https://github.com/ceciliomichael/TideCode/releases/latest)

This release line currently targets Windows. If you installed the previous TideCode 1.x application, download and run the new installer manually; the new version number is lower than some legacy releases. Existing legacy application settings and history are not migrated into the redesigned app.

## Development

The desktop application lives in [`apps/desktop`](apps/desktop). From that directory, run `pnpm install --frozen-lockfile` and `pnpm dev`. To create an unsigned Windows x64 installer locally, run `pnpm run build --win --x64`.

See the [desktop README](apps/desktop/README.md) and [project documentation](docs/index.md). The former application is preserved in the `legacy-v1` branch and Git history.
