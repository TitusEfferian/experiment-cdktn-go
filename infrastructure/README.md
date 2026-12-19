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
npm ci             # exact install from package-lock.json
npm run get        # generate the module bindings into .gen/ (needed before synth, tsc and tests)
npm run synth      # writes Terraform JSON to cdktf.out/
npm test           # jest unit tests in __tests__/
npx tsc --noEmit   # type check only
```

`cdktn-cli` is a devDependency, so the `cdktn` binary used by the npm scripts comes from
`infrastructure/node_modules/.bin`; no global install is needed. Other CLI commands run through
`npx`, for example `npx cdktn diff`. `npx cdktn deploy` and `npx cdktn destroy` change real
infrastructure.

`npm run build` and `npm run compile` emit `.js` and `.d.ts` files next to the sources. They are
ignored by `.gitignore`, as are `node_modules/`, `cdktf.out/`, `.gen/` and local state files.

Always run npm commands for this project from inside `infrastructure/`.

## What it defines

`hello-world-stack.ts` holds the single stack (id `infrastructure`); `main.ts` only instantiates it.
Experiment only: nothing here is private or hardened.

| Piece         | How                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| Network       | `terraform-aws-modules/vpc/aws` 6.9.0: VPC `10.0.0.0/16`, one AZ, one public subnet `10.0.1.0/24`, no NAT |
| Instance      | `terraform-aws-modules/ec2-instance/aws` 6.4.1: `t4g.micro`, Amazon Linux 2023 arm64, public IP, unlimited CPU credits |
| Firewall      | Security group created by the instance module: TCP 3000 from `0.0.0.0/0`, all egress                      |
| Debug access  | IAM instance profile with `AmazonSSMManagedInstanceCore` (no SSH, no key pair)                            |
| Provisioning  | `user-data.sh`: installs git and the official Go toolchain, clones this repository, builds the server, runs it as a systemd service |
| AWS provider  | prebuilt `@cdktn/provider-aws` (a large npm package; nothing to generate)                                 |

AWS resources are named `hello-world-go`.

### Constants

These live in `hello-world-stack.ts` and are substituted into `user-data.sh` at synth time through
the `__APP_PORT__`, `__REPO_URL__`, `__GO_VERSION__` and `__GO_SHA256__` placeholders.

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

cloud-init runs `user-data.sh` once, as root:

1. `dnf install -y git tar gzip`. The Amazon Linux 2023 `golang` package is not used: it is older
   than the `go 1.27.0` line in `go.mod`.
2. Downloads `go<version>.linux-arm64.tar.gz` from `go.dev`, checks its SHA-256 and unpacks it to
   `/usr/local/go`.
3. Clones the default branch of the public repository to `/opt/app`, so the instance runs whatever
   is on `main` at that moment.
4. Builds a static binary (`CGO_ENABLED=0`) to `/usr/local/bin/hello-world`.
5. Writes and starts `hello-world.service` (runs as `ec2-user`, `PORT=3000`, restarts on failure).
6. Polls `http://localhost:3000/` for up to a minute and exits non-zero, with the service status
   and journal in the log, if the server does not answer.

The script sets `HOME`, `GOPATH`, `GOMODCACHE`, `GOCACHE`, `GOTOOLCHAIN=local` and `PATH` itself
because cloud-init gives it a minimal environment in which `go build` would otherwise fail.

The instance uses unlimited CPU credits. A T4g instance in standard mode starts with no launch
credits, so the first-boot build would be throttled to the baseline; unlimited mode is the AWS
default for T4g, and the surplus charge for one short build is a fraction of a cent.

Three details in the stack exist for real reasons and should stay:

- `escapeTerraformTemplate` turns `${` into `$${` and `%{` into `%%{` so Terraform passes the bash
  script through unchanged. `Fn.rawString` is not usable for a module input: it also
  backslash-escapes newlines and quotes, and Terraform's JSON syntax would keep those backslashes.
- `renderUserData` forces LF line endings, and the root `.gitattributes` keeps `*.sh` files LF on
  every platform. A CRLF shebang makes cloud-init fail to run the script.
- The instance module defaults to an x86_64 image; `amiSsmParameter` selects the arm64 image that
  the Graviton `t4g` family needs.

## Deploy

Nothing is deployed automatically; there is no CI. Run these yourself, from `infrastructure/`.

Prerequisites:

- Working AWS credentials in the shell (`aws sts get-caller-identity` must succeed) that may create
  VPC, EC2, security group and IAM role/instance profile resources.
- A region. The stack uses `AWS_REGION`, then `AWS_DEFAULT_REGION`, then falls back to
  `ap-northeast-1`. The region in `~/.aws/config` is not read, so set the variable to deploy elsewhere.

```sh
cd infrastructure
npm ci                               # exact install from package-lock.json
npx cdktn get                        # generate module bindings into .gen/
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
sudo tail -n 100 /var/log/cloud-init-output.log   # output of user-data.sh, including its smoke check
sudo journalctl -u hello-world -e                 # application logs
systemctl status hello-world
curl -i http://localhost:3000/
/usr/local/go/bin/go version
```

### Updating the running server

User data runs on first boot only. Two ways to pick up new commits from `main`:

- Replace the instance: `npx cdktn destroy infrastructure` and `npx cdktn deploy infrastructure`.
  Changing `user-data.sh` or any of the constants above also replaces it on the next deploy
  (`user_data_replace_on_change`).
- Rebuild in place, in a Session Manager shell:

  ```sh
  sudo git -C /opt/app pull
  sudo systemctl stop hello-world
  cd /opt/app && sudo env HOME=/root GOTOOLCHAIN=local CGO_ENABLED=0 \
    /usr/local/go/bin/go build -trimpath -buildvcs=false -ldflags "-s -w" \
    -o /usr/local/bin/hello-world .
  sudo systemctl start hello-world
  ```

### Caveats

- Nothing in this folder has been deployed by its author: the stack is verified by unit tests,
  `cdktn synth` and `terraform validate` only, and `user-data.sh` has not run on a real instance
  yet. If the first deploy does not answer, start with `/var/log/cloud-init-output.log`.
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
