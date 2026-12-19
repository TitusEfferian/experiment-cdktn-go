#!/bin/bash
set -euxo pipefail

APP_PORT="__APP_PORT__"
REPO_URL="__REPO_URL__"
GO_VERSION="__GO_VERSION__"
GO_SHA256="__GO_SHA256__"
APP_DIR="/opt/app"

export HOME=/root
export GOPATH=/root/go
export GOMODCACHE=/root/go/pkg/mod
export GOCACHE=/root/.cache/go-build
export GOTOOLCHAIN=local
export CGO_ENABLED=0
export PATH="/usr/local/go/bin:${PATH}"

dnf install -y git tar gzip

curl -fsSLo /tmp/go.tgz "https://go.dev/dl/go${GO_VERSION}.linux-arm64.tar.gz"
echo "${GO_SHA256}  /tmp/go.tgz" | sha256sum -c -
rm -rf /usr/local/go && tar -C /usr/local -xzf /tmp/go.tgz
rm -f /tmp/go.tgz
go version

git clone "${REPO_URL}" "${APP_DIR}"
cd "${APP_DIR}"
go build -trimpath -buildvcs=false -ldflags "-s -w" -o /usr/local/bin/hello-world .

cat > /etc/systemd/system/hello-world.service <<UNIT
[Unit]
Description=Hello World Go API
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=ec2-user
ExecStart=/usr/local/bin/hello-world
Environment=PORT=${APP_PORT}
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now hello-world

for attempt in $(seq 1 30); do
  if curl -fsS "http://localhost:${APP_PORT}/"; then
    echo
    echo "hello-world is up (attempt ${attempt})"
    exit 0
  fi
  sleep 2
done

echo "hello-world did not answer on port ${APP_PORT}" >&2
systemctl status hello-world --no-pager || true
journalctl -u hello-world --no-pager -n 50 || true
exit 1
