# infrastructure

A [CDK Terrain](https://cdktn.io) (CDKTN) TypeScript project (cdktn-cli 0.25.2, local state, target
`terraform`) that runs this repository's hello-world Go server on one small, public EC2 instance.

## Repository layout: a Go module and a standalone npm package

The two halves of this repository know nothing about each other.

| Folder            | What it is                                              | Toolchain                                    |
| ----------------- | ------------------------------------------------------- | -------------------------------------------- |
| `/` (repo root)   | Go module `github.com/TitusEfferian/experiment-cdktn-go` | Go (stdlib only, no dependencies)            |
| `infrastructure/` | npm package `infrastructure` (CommonJS, TypeScript)      | Node.js, own `package-lock.json` and `node_modules` |

There is no `package.json` at the repo root, and there are no Go files in `infrastructure/`.

## Root application

```sh
go run .      # http://localhost:3000, or set PORT
go build ./...
go vet ./...
```

`GET /` and `HEAD /` answer `200 Hello, World!`; everything else is `404`.

## Infrastructure (this folder)

Requires Node.js >= 22 and the Terraform CLI (>= 1.5.7) on `PATH`.

```sh
cd infrastructure
npm run setup      # exact install from package-lock.json; reads the token from .env, see below
npm run synth      # writes Terraform JSON to cdktf.out/
npm test           # jest unit tests in __tests__/
npx tsc --noEmit   # type check only
```

`cdktn-cli` is a devDependency, so the `cdktn` binary used by the npm scripts comes from
`infrastructure/node_modules/.bin`; no global install is needed. Other CLI commands run through
`npx`, for example `npx cdktn diff`. `npx cdktn deploy` and `npx cdktn destroy` change real
infrastructure.

`npm run build` and `npm run compile` emit `.js` and `.d.ts` files next to the sources. They are
ignored by `.gitignore`, as are `node_modules/`, `cdktf.out/` and local state files.

There is no `cdktn get` step and no generated bindings folder: the bindings for the two Terraform
modules ship compiled inside the shared package, and `terraformModules` in `cdktf.json` is empty.
The registry modules themselves are downloaded by `terraform init`, which `cdktn diff` and
`cdktn deploy` run.

Always run npm commands for this project from inside `infrastructure/`.

### Installing the shared package

The stack is built on
[`@titusefferian/experiment-cdktn-package`](https://github.com/TitusEfferian/experiment-cdktn-package),
which is published to the GitHub Packages npm registry, not to npmjs.com. The committed `.npmrc`
in this folder points the `@titusefferian` scope at that registry and reads the token from an
environment variable:

```ini
@titusefferian:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

The token itself lives in `infrastructure/.env`, a git-ignored file that holds only
`NODE_AUTH_TOKEN`. The committed `.env.example` shows what goes in it. On a new clone, or on
another device:

```sh
cd infrastructure
cp .env.example .env       # PowerShell: Copy-Item .env.example .env
```

Open `.env` and replace the placeholder with a personal access token (classic) that has the
`read:packages` scope, so the file is the single line `NODE_AUTH_TOKEN=<your token>`. Save it as
UTF-8. Then install through the loader:

```sh
npm run setup                # exact install from package-lock.json
npm run deps                 # after changing package.json
npm run deps -- <package>    # add or update a dependency
```

These scripts, and `npm run upgrade` / `npm run upgrade:next`, call the loader `npm-env.mjs`:
`setup` is `node npm-env.mjs ci` and `deps` is `node npm-env.mjs install`. `npm run` itself needs
no token and no `node_modules`, so `npm run setup` works on a fresh clone. The loader can also be
called directly with any npm arguments, for example `node npm-env.mjs ci`.

npm does not read `.env` files; it only expands `${NODE_AUTH_TOKEN}` from the environment of its
own process, and it resolves registry credentials before any `preinstall` script runs.
`npm-env.mjs` closes that gap: it reads `NODE_AUTH_TOKEN` from the `.env` next to it, whatever the
current directory is, and runs `npm` with the arguments it was given, passing npm's exit code
through. It uses only Node built-ins, so it works before `node_modules` exists, and it behaves the
same in PowerShell, Git Bash and on Linux or macOS. It never prints the token. It stops with a
one-line error when `.env` is missing, when the value is empty or when it is still the placeholder
from `.env.example`.

- GitHub's npm registry requires a token even for public packages, and it does not support
  fine-grained tokens; without the token the install of the package fails with `401 Unauthorized`.
- Never commit the token. `.env` is ignored by the root `.gitignore`; `.env.example` and `.npmrc`
  are tracked, so `.env.example` keeps its placeholder and `.npmrc` keeps only the
  `${NODE_AUTH_TOKEN}` reference.
- Plain `npm ci` and `npm install` still work when `NODE_AUTH_TOKEN` is exported in the shell
  (`export NODE_AUTH_TOKEN=<your token>`, or `$env:NODE_AUTH_TOKEN = "<your token>"` in
  PowerShell). An exported variable wins over the file: the loader reads `.env` only when the
  variable is unset or empty, and then `.env` does not have to exist.
- Only installs need the token. `npm test`, `npm run synth`, `npx tsc --noEmit` and the other
  commands run without it.
- A project-level `_authToken` line overrides one in `~/.npmrc`, so a token stored there is not
  used for this folder; the `NODE_AUTH_TOKEN` environment variable, exported in the shell or set
  from `.env` by the loader, is the only source.

## What it defines

`hello-world-stack.ts` holds the single stack (id `infrastructure`); `main.ts` only instantiates it.
The stack declares the AWS provider and one `Ec2AppHost` from the
[shared package](https://github.com/TitusEfferian/experiment-cdktn-package), and passes it this
project's parameters: the name, the port, the first-boot script and unlimited CPU credits.
Experiment only: nothing here is private or hardened.

| Piece         | How                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Network       | `Ec2AppHost`: `terraform-aws-modules/vpc/aws` 6.9.0, VPC `10.0.0.0/16`, one AZ, one public subnet `10.0.1.0/24`, no NAT |
| Instance      | `Ec2AppHost`: `terraform-aws-modules/ec2-instance/aws` 6.4.1, `t4g.micro`, Amazon Linux 2023 arm64, public IP; this stack sets unlimited CPU credits |
| Firewall      | `Ec2AppHost`: security group created by the instance module, TCP 3000 from `0.0.0.0/0`, all egress        |
| Debug access  | `Ec2AppHost`: IAM instance profile with `AmazonSSMManagedInstanceCore` (no SSH, no key pair)              |
| Outputs       | `Ec2AppHost`: `instance_id`, `public_ip`, `public_dns`, `url`                                             |
| Provisioning  | `buildUserDataScript` from the shared package plus `go-setup.sh`: installs git, clones this repository, installs the official Go toolchain, builds the server, runs it as a systemd service |
| AWS provider  | declared in this stack; prebuilt `@cdktn/provider-aws` (a large npm package; nothing to generate)         |

AWS resources are named `hello-world-go`. The module versions, the network layout, the image and
the security group are defined in the shared package; change them there, not here.

Because the two modules now live inside a construct, their Terraform addresses carry the construct
id and a hash (`module.host_vpc_<hash>`, `module.host_instance_<hash>`). The instance module
`depends_on` the whole VPC module, so the instance cannot boot before the internet gateway route
exists, and the availability-zone lookup only returns zones that need no opt-in.

### Constants

These live in `hello-world-stack.ts`. `APP_PORT` and `REPO_URL` are passed to the shared package
as parameters. `GO_VERSION` and `GO_SHA256` are substituted into `go-setup.sh` at synth time through
the `__GO_VERSION__` and `__GO_SHA256__` placeholders, the only two that remain; the package's
`renderTemplate` fills them in and fails the synth if a placeholder is left without a value.

| Constant     | Value                                                      | Used for                                         |
| ------------ | ---------------------------------------------------------- | ------------------------------------------------ |
| `APP_PORT`   | `3000`                                                     | security group rule, `PORT` in the systemd unit  |
| `REPO_URL`   | `https://github.com/TitusEfferian/experiment-cdktn-go.git` | the public repository the instance clones        |
| `GO_VERSION` | `1.27.5`                                                   | the Go toolchain installed on the instance       |
| `GO_SHA256`  | SHA-256 of `go1.27.5.linux-arm64.tar.gz`                   | checksum verified before the archive is unpacked |

To move to another Go release, change `GO_VERSION` and copy the matching `linux-arm64` archive
checksum from <https://go.dev/dl/?mode=json> into `GO_SHA256`. Keep the version at or above the `go`
line in the root `go.mod`.

### What the first boot does

The script is assembled at synth time by `renderUserData`: `buildUserDataScript` from the shared
package writes the common beginning and end, and the contents of `go-setup.sh` are inlined in the
middle. cloud-init runs the result once, as root:

1. `dnf install -y git`.
2. Clones the default branch of the public repository to `/opt/app`, so the instance runs whatever
   is on `main` at that moment.
3. `chown -R ec2-user:ec2-user /opt/app`.
4. The Go setup from `go-setup.sh`: `dnf install -y tar gzip`; downloads
   `go<version>.linux-arm64.tar.gz` from `go.dev`, checks its SHA-256 and unpacks it to
   `/usr/local/go`; then builds a static binary (`CGO_ENABLED=0`) to `/usr/local/bin/hello-world`.
   The Amazon Linux 2023 `golang` package is not used: it is older than the `go 1.27.0` line in
   `go.mod`.
5. Writes and starts `hello-world.service` (runs as `ec2-user`, `PORT=3000`, restarts on failure).
6. Polls `http://localhost:3000/` for up to a minute and exits non-zero, with the service status
   and journal in the log, if the server does not answer.

The build still runs as root, in a directory that now belongs to `ec2-user`. It uses
`-buildvcs=false`, so Go does not ask git about the repository and git's ownership check is not
involved.

`go-setup.sh` has no shebang and no `set` line: it is not a script of its own, and the builder
provides both. It is inlined, not run in a subshell, so its `export` and `cd` lines stay in effect
and it can use the `APP_PORT`, `REPO_URL` and `APP_DIR` variables set above it.

The setup sets `HOME`, `GOPATH`, `GOMODCACHE`, `GOCACHE`, `GOTOOLCHAIN=local` and `PATH` itself
because cloud-init gives it a minimal environment in which `go build` would otherwise fail. Those
exports come after the clone, so `git clone` runs without `HOME` set.

The instance uses unlimited CPU credits. A T4g instance in standard mode starts with no launch
credits, so the first-boot build would be throttled to the baseline; unlimited mode is the AWS
default for T4g, and the surplus charge for one short build is a fraction of a cent.

Three details exist for real reasons and should stay. All three now live in the shared package:

- `Ec2AppHost` turns `${` into `$${` and `%{` into `%%{` in `userData` so Terraform passes the bash
  script through unchanged. The stack must hand it the raw script: escaping it here as well would
  double the `$` and corrupt the script. `Fn.rawString` is not usable for a module input: it also
  backslash-escapes newlines and quotes, and Terraform's JSON syntax would keep those backslashes.
- `renderTemplate`, `buildUserDataScript` and `Ec2AppHost` all force LF line endings, and the root
  `.gitattributes` keeps `*.sh` files LF on every platform. A CRLF shebang makes cloud-init fail to
  run the script.
- The instance module defaults to an x86_64 image; the package's default `amiSsmParameter` selects
  the arm64 image that the Graviton `t4g` family needs.

One detail stays in this stack: `cpuCredits: "unlimited"`. The package defaults to `standard`.

## Deploy

Nothing is deployed automatically; there is no CI. Run these yourself, from `infrastructure/`.

Prerequisites:

- Working AWS credentials in the shell (`aws sts get-caller-identity` must succeed) that may create
  VPC, EC2, security group and IAM role/instance profile resources.
- A region. The stack uses `AWS_REGION`, then `AWS_DEFAULT_REGION`, then falls back to
  `ap-northeast-1`. The region in `~/.aws/config` is not read, so set the variable to deploy elsewhere.

```sh
cd infrastructure
npm run setup                        # exact install from package-lock.json; reads the token from .env
npx cdktn diff infrastructure        # plan; creates nothing
npx cdktn deploy infrastructure      # asks for approval, then creates the resources
```

`npm run diff`, `npm run deploy` and `npm run destroy` are shortcuts for the same commands.

When the deploy finishes it prints the outputs `instance_id`, `public_ip`, `public_dns` and `url`.
Open `url` (`http://<public ip>:3000/`); it answers `Hello, World!`. The first boot takes a few
minutes: it installs packages, downloads the Go toolchain and compiles the server before the
service starts. Retry if the connection is refused at first.

```sh
curl http://<public ip>:3000/
```

Tear everything down when you are done:

```sh
npx cdktn destroy infrastructure
```

State is local: `terraform.infrastructure.tfstate` in this folder (gitignored). Keep that file
until you have destroyed the stack; without it Terraform no longer knows what it created.

### Debugging the instance

There is no SSH. Use Session Manager (needs the
[Session Manager plugin](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html)
for the AWS CLI), or "Connect > Session Manager" in the EC2 console:

```sh
aws ssm start-session --target <instance_id>
```

On the instance:

```sh
sudo tail -n 100 /var/log/cloud-init-output.log   # output of the first-boot script, including its smoke check
sudo journalctl -u hello-world -e                 # application logs
systemctl status hello-world
curl -i http://localhost:3000/
/usr/local/go/bin/go version
```

### Updating the running server

User data runs on first boot only. Two ways to pick up new commits from `main`:

- Replace the instance: `npx cdktn destroy infrastructure` and `npx cdktn deploy infrastructure`.
  Changing `go-setup.sh`, any of the constants above or the version of the shared package (when
  its part of the script changed) also replaces it on the next deploy
  (`user_data_replace_on_change`).
- Rebuild in place, in a Session Manager shell:

  ```sh
  sudo -u ec2-user git -C /opt/app pull
  sudo systemctl stop hello-world
  cd /opt/app && sudo env HOME=/root GOTOOLCHAIN=local CGO_ENABLED=0 \
    /usr/local/go/bin/go build -trimpath -buildvcs=false -ldflags "-s -w" \
    -o /usr/local/bin/hello-world .
  sudo systemctl start hello-world
  ```

  The pull runs as `ec2-user` because `/opt/app` belongs to that user; git refuses to work in a
  repository owned by someone else.

### Caveats

- Nothing in this folder has been deployed by its author: the stack is verified by unit tests,
  `cdktn synth` and `terraform validate` only, and the first-boot script has not run on a real
  instance yet. If the first deploy does not answer, start with `/var/log/cloud-init-output.log`.
- Port 3000 is open to the whole internet over plain HTTP.
- The public IP is not an Elastic IP: it changes whenever the instance is stopped and started, and
  the `url` output is stale until the next `npx cdktn deploy`.
- The AMI is resolved from the "latest Amazon Linux 2023" SSM parameter. After AWS publishes a new
  AMI release, a later plan can propose replacing the instance. That is harmless here (it boots
  from scratch again), but read the plan before approving.
- The first boot depends on `go.dev` and `github.com` being reachable from the instance.
- Rough cost if left running: about $10-12 per month (instance, 8 GiB root volume and the public
  IPv4 address charge). Unlimited CPU credits can add to that only if the instance stays above its
  10% CPU baseline for long periods, which an idle hello-world server does not. Destroy the stack
  when you are done.
