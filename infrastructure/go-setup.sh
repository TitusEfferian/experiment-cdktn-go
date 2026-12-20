GO_VERSION="__GO_VERSION__"
GO_SHA256="__GO_SHA256__"

export HOME=/root
export GOPATH=/root/go
export GOMODCACHE=/root/go/pkg/mod
export GOCACHE=/root/.cache/go-build
export GOTOOLCHAIN=local
export CGO_ENABLED=0
export PATH="/usr/local/go/bin:${PATH}"

dnf install -y tar gzip

curl -fsSLo /tmp/go.tgz "https://go.dev/dl/go${GO_VERSION}.linux-arm64.tar.gz"
echo "${GO_SHA256}  /tmp/go.tgz" | sha256sum -c -
rm -rf /usr/local/go && tar -C /usr/local -xzf /tmp/go.tgz
rm -f /tmp/go.tgz
go version

cd "${APP_DIR}"
go build -trimpath -buildvcs=false -ldflags "-s -w" -o /usr/local/bin/hello-world .
