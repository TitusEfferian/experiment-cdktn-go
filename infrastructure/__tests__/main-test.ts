import "cdktn/lib/testing/adapters/jest";
import { Testing } from "cdktn";
import {
  APP_PORT,
  GO_SHA256,
  GO_VERSION,
  HelloWorldStack,
  REPO_URL,
  renderUserData,
} from "../hello-world-stack";

const VPC_SOURCE = "terraform-aws-modules/vpc/aws";
const INSTANCE_SOURCE = "terraform-aws-modules/ec2-instance/aws";

describe("HelloWorldStack", () => {
  const synth = () =>
    JSON.parse(Testing.synth(new HelloWorldStack(Testing.app(), "test")));

  const moduleKey = (config: any, source: string): string => {
    const keys = Object.keys(config.module).filter(
      (key) => config.module[key].source === source,
    );
    expect(keys).toHaveLength(1);
    return keys[0];
  };

  const modules = () => {
    const config = synth();
    const vpcKey = moduleKey(config, VPC_SOURCE);
    const instanceKey = moduleKey(config, INSTANCE_SOURCE);
    return {
      config,
      vpcKey,
      instanceKey,
      vpc: config.module[vpcKey],
      instance: config.module[instanceKey],
    };
  };

  const unitFile = (script: string): string => {
    const match = script.match(
      /cat > \/etc\/systemd\/system\/hello-world\.service <<'UNIT'\n([\s\S]*?\n)UNIT\n/,
    );
    expect(match).not.toBeNull();
    return match![1];
  };

  it("pins both terraform-aws-modules", () => {
    const { config, vpc, instance } = modules();

    expect(Object.keys(config.module)).toHaveLength(2);
    expect(vpc).toMatchObject({
      source: VPC_SOURCE,
      version: "6.9.0",
      cidr: "10.0.0.0/16",
      public_subnets: ["10.0.1.0/24"],
      map_public_ip_on_launch: true,
    });
    expect(instance).toMatchObject({
      source: INSTANCE_SOURCE,
      version: "6.4.1",
      instance_type: "t4g.micro",
      associate_public_ip_address: true,
      user_data_replace_on_change: true,
      create_iam_instance_profile: true,
      iam_role_policies: {
        SSM: "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore",
      },
    });
  });

  it("declares a single aws provider in the stack", () => {
    const { provider } = synth();

    expect(Object.keys(provider)).toEqual(["aws"]);
    expect(provider.aws).toHaveLength(1);
  });

  it("uses an arm64 AMI for the Graviton instance type", () => {
    expect(modules().instance.ami_ssm_parameter).toMatch(/arm64$/);
  });

  it("runs the burstable instance with unlimited cpu credits", () => {
    expect(modules().instance.cpu_credits).toBe("unlimited");
  });

  it("names the resources so they differ from the Node stack", () => {
    const { vpc, instance } = modules();

    expect(vpc.name).toBe("hello-world-go");
    expect(instance.name).toBe("hello-world-go");
  });

  it("opens only the API port to the internet", () => {
    expect(modules().instance.security_group_ingress_rules).toEqual({
      api: expect.objectContaining({
        ip_protocol: "tcp",
        from_port: APP_PORT,
        to_port: APP_PORT,
        cidr_ipv4: "0.0.0.0/0",
      }),
    });
  });

  it("makes the instance module wait for the whole VPC module", () => {
    const { vpcKey, instance } = modules();

    expect(instance.depends_on).toEqual([`module.${vpcKey}`]);
  });

  it("looks up availability zones that need no opt-in", () => {
    const lookups: any[] = Object.values(
      synth().data.aws_availability_zones,
    );

    expect(lookups).toHaveLength(1);
    expect(lookups[0].state).toBe("available");
    expect(lookups[0].filter).toEqual([
      { name: "opt-in-status", values: ["opt-in-not-required"] },
    ]);
  });

  it("leaves the root volume and AMI change handling at the module defaults", () => {
    const { instance } = modules();

    expect(instance).not.toHaveProperty("root_block_device");
    expect(instance).not.toHaveProperty("ignore_ami_changes");
  });

  it("exposes the instance id, address and URL as outputs", () => {
    const { output } = synth();

    expect(Object.keys(output).sort()).toEqual([
      "instance_id",
      "public_dns",
      "public_ip",
      "url",
    ]);
    expect(output.url.value).toMatch(new RegExp(`:${APP_PORT}/$`));
  });

  it("renders user data with LF endings and no leftover placeholders", () => {
    const script = renderUserData();

    expect(script.startsWith("#!/bin/bash\nset -euxo pipefail\n")).toBe(true);
    expect(script.endsWith("\n")).toBe(true);
    expect(script).not.toContain("\r");
    expect(script).not.toMatch(/__[A-Z0-9_]+__/);
    expect(script).toContain(`APP_PORT="${APP_PORT}"`);
    expect(Buffer.byteLength(script, "utf8")).toBeLessThanOrEqual(16384);
  });

  it("installs the pinned Go toolchain and verifies its checksum", () => {
    const script = renderUserData();

    expect(GO_VERSION).toBe("1.27.5");
    expect(GO_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(script).toContain(`GO_VERSION="${GO_VERSION}"`);
    expect(script).toContain(`GO_SHA256="${GO_SHA256}"`);
    expect(script).toContain(
      'https://go.dev/dl/go${GO_VERSION}.linux-arm64.tar.gz',
    );
    expect(script).toContain("sha256sum -c -");
    expect(script).toContain("export GOTOOLCHAIN=local");
    expect(script).toContain("export CGO_ENABLED=0");
    expect(script).not.toMatch(/dnf install[^\n]*golang/);
  });

  it("clones the Go repository and builds the server binary", () => {
    const script = renderUserData();

    expect(REPO_URL).toBe(
      "https://github.com/TitusEfferian/experiment-cdktn-go.git",
    );
    expect(script).toContain(`REPO_URL="${REPO_URL}"`);
    expect(script).toContain('git clone "${REPO_URL}" "${APP_DIR}"');
    expect(script).toContain('cd "${APP_DIR}"');
    expect(script).toContain(
      'go build -trimpath -buildvcs=false -ldflags "-s -w" -o /usr/local/bin/hello-world .',
    );
    expect(script).toContain("ExecStart=/usr/local/bin/hello-world");
  });

  it("clones the repository before it downloads the Go toolchain", () => {
    const script = renderUserData();
    const gitInstall = script.indexOf("dnf install -y git\n");
    const clone = script.indexOf('git clone "${REPO_URL}" "${APP_DIR}"');
    const chown = script.indexOf('chown -R ec2-user:ec2-user "${APP_DIR}"');
    const download = script.indexOf("curl -fsSLo /tmp/go.tgz");
    const build = script.indexOf("go build ");
    const unit = script.indexOf("cat > /etc/systemd/system/hello-world.service");

    expect(gitInstall).toBeGreaterThan(-1);
    expect(clone).toBeGreaterThan(gitInstall);
    expect(chown).toBeGreaterThan(clone);
    expect(download).toBeGreaterThan(chown);
    expect(build).toBeGreaterThan(download);
    expect(unit).toBeGreaterThan(build);
  });

  it("writes the systemd unit for the Go binary", () => {
    const unit = unitFile(renderUserData());

    expect(unit).toContain("Description=Hello World Go API\n");
    expect(unit).toContain("User=ec2-user\n");
    expect(unit).toContain("ExecStart=/usr/local/bin/hello-world\n");
    expect(unit).toContain(`Environment=PORT=${APP_PORT}\n`);
    expect(unit).toContain("Environment=PORT=3000\n");
    expect(unit.match(/^Environment=/gm)).toHaveLength(1);
    expect(unit).not.toContain("WorkingDirectory");
    expect(unit).not.toContain("$");
  });

  it("escapes bash ${...} so Terraform does not interpolate the script", () => {
    const userData: string = modules().instance.user_data;

    expect(userData).toContain("$${APP_DIR}");
    expect(userData).not.toMatch(/(^|[^$])\$\{/);
    expect(userData).not.toContain("$$$");
    expect(userData).not.toContain("\\n");
    expect(userData).not.toContain('\\"');
    expect(userData.replace(/\$\$\{/g, "${")).toBe(renderUserData());
  });
});
