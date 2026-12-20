# AGENTS.md

This is a [CDK Terrain](https://cdktn.io) (CDKTN) project written in TypeScript. CDKTN is the
community-maintained successor to CDK for Terraform (CDKTF): the library and CLI are both named `cdktn`.
Packages, imports and some behavior differ from CDKTF, so check the CDKTN docs instead of relying on
prior CDKTF knowledge.

It lives inside a Go repository: the repo root is a Go module (the hello-world server this project
deploys) and `infrastructure/` is a standalone npm package. Run npm and `cdktn` commands from
`infrastructure/`, and Go commands from the repo root.

## Docs

- Docs MCP server: https://cdktn.io/docs/mcp (streamable HTTP, no auth). `.mcp.json` registers it for
  Claude Code; for other clients add it as a remote MCP server, or run
  `claude mcp add --transport http cdktn https://cdktn.io/docs/mcp`
- Agent skill: https://cdktn.io/docs/skill.md
- LLM index: https://cdktn.io/llms.txt
- Migrating from CDKTF: https://cdktn.io/docs/release/upgrade-guide-v0-22

## Layout

- `main.ts`: the app entry point; it instantiates the stack
- `hello-world-stack.ts`: the stack (AWS provider plus one `Ec2AppHost` from the shared package) and
  the constants for the port, repository URL and pinned Go toolchain; define resources here
- `go-setup.sh`: the Go-specific middle of the first-boot script (installs Go, builds the server),
  read and templated at synth time; no shebang or `set` line, keep LF endings
- `.npmrc`: points the `@titusefferian` scope at GitHub Packages; the token comes from
  `NODE_AUTH_TOKEN`
- `.env.example`: committed template for `.env`; one line, `NODE_AUTH_TOKEN=` and a placeholder
- `.env`: git-ignored, holds only `NODE_AUTH_TOKEN`; never commit, print or log it
- `npm-env.mjs`: runs npm with `NODE_AUTH_TOKEN` taken from `.env`
  (`node npm-env.mjs <npm arguments>`); no dependencies, must work before `node_modules` exists;
  called by the `setup`, `deps`, `upgrade` and `upgrade:next` npm scripts
- `cdktf.json`: project config (language, app command, providers; `terraformModules` stays empty)
- `cdktf.out/`: Terraform JSON written by `cdktn synth`; do not edit

## Shared package

- The VPC and EC2 modules, security group, IAM profile, outputs and the common part of the
  first-boot script come from `@titusefferian/experiment-cdktn-package`
  (https://github.com/TitusEfferian/experiment-cdktn-package); change them there.
- Installs need `NODE_AUTH_TOKEN`, a classic personal access token with `read:packages`. It lives
  in the git-ignored `.env`; run `npm run setup` (exact install) or `npm run deps [-- package]`.
  Plain `npm ci` and `npm install` work only when the variable is exported in the shell, and an
  exported value wins over `.env`. Other npm commands do not need the token.
- npm does not read `.env`, and a `preinstall` script runs too late to set the token.
- Never write a token into `.npmrc`, `.env.example` or any other tracked file.
- Pass the raw script as `userData`; `Ec2AppHost` escapes it for Terraform. Do not escape it again.
- Do not declare the `instance_id`, `public_ip`, `public_dns` or `url` outputs in the stack;
  `Ec2AppHost` creates them.
- Module keys in the synthesized JSON carry a hash; tests find modules by `source`.

## Conventions

- No code comments in the TypeScript, shell, test or config files; explanations go in `README.md`.
- Use the project-local CLI (`npx cdktn ...` or the npm scripts), not a global `cdktn`.
- When bumping `GO_VERSION`, update `GO_SHA256` from https://go.dev/dl/?mode=json (the
  `linux-arm64` archive) and keep it at or above the `go` line in the root `go.mod`.

## Commands

- `cdktn provider add <provider>`: add a provider (uses a prebuilt package when one exists)
- `cdktn synth`: synthesize Terraform JSON into `cdktf.out/`
- `cdktn diff [stack]`: plan changes for a stack
- `cdktn deploy [stack]` / `cdktn destroy [stack]`: change real infrastructure; ask before running
- `npm run test` (tests live in `__tests__/`): run unit tests

The `help` file lists every command for this project.
