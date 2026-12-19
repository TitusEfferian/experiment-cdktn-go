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

describe("HelloWorldStack", () => {
  const synth = () =>
    JSON.parse(Testing.synth(new HelloWorldStack(Testing.app(), "test")));

  it("pins both terraform-aws-modules", () => {
    const { module } = synth();

    expect(module.vpc).toMatchObject({
      source: "terraform-aws-modules/vpc/aws",
      version: "6.9.0",
      public_subnets: ["10.0.1.0/24"],
    });
    expect(module.instance).toMatchObject({
      source: "terraform-aws-modules/ec2-instance/aws",
      version: "6.4.1",
      instance_type: "t4g.micro",
      associate_public_ip_address: true,
    });
  });

  it("uses an arm64 AMI for the Graviton instance type", () => {
    expect(synth().module.instance.ami_ssm_parameter).toMatch(/arm64$/);
  });

  it("runs the burstable instance with unlimited cpu credits", () => {
    expect(synth().module.instance.cpu_credits).toBe("unlimited");
  });

  it("names the resources so they differ from the Node stack", () => {
    const { module } = synth();

    expect(module.vpc.name).toBe("hello-world-go");
    expect(module.instance.name).toBe("hello-world-go");
  });

  it("opens only the API port to the internet", () => {
    expect(synth().module.instance.security_group_ingress_rules).toEqual({
      api: expect.objectContaining({
        ip_protocol: "tcp",
        from_port: APP_PORT,
        to_port: APP_PORT,
        cidr_ipv4: "0.0.0.0/0",
      }),
    });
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

    expect(script.startsWith("#!/bin/bash\n")).toBe(true);
    expect(script).not.toContain("\r");
    expect(script).not.toMatch(/__[A-Z0-9_]+__/);
    expect(script).toContain(`APP_PORT="${APP_PORT}"`);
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
    expect(script).not.toMatch(/dnf install[^\n]*golang/);
  });

  it("clones the Go repository and builds the server binary", () => {
    const script = renderUserData();

    expect(REPO_URL).toBe(
      "https://github.com/TitusEfferian/experiment-cdktn-go.git",
    );
    expect(script).toContain(`REPO_URL="${REPO_URL}"`);
    expect(script).toContain('git clone "${REPO_URL}" "${APP_DIR}"');
    expect(script).toContain("-o /usr/local/bin/hello-world .");
    expect(script).toContain("ExecStart=/usr/local/bin/hello-world");
  });

  it("escapes bash ${...} so Terraform does not interpolate the script", () => {
    const userData: string = synth().module.instance.user_data;

    expect(userData).toContain("$${APP_DIR}");
    expect(userData).not.toMatch(/(^|[^$])\$\{/);
    expect(userData).not.toContain("\\n");
    expect(userData).not.toContain('\\"');
    expect(userData.replace(/\$\$\{/g, "${")).toBe(renderUserData());
  });
});
