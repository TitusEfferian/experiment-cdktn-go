import * as fs from "fs";
import * as path from "path";
import { Construct } from "constructs";
import { Fn, TerraformOutput, TerraformStack, Token } from "cdktn";
import { AwsProvider } from "@cdktn/provider-aws/lib/provider";
import { DataAwsAvailabilityZones } from "@cdktn/provider-aws/lib/data-aws-availability-zones";
import { Vpc } from "./.gen/modules/terraform-aws-modules/aws/vpc";
import { Ec2Instance } from "./.gen/modules/terraform-aws-modules/aws/ec2-instance";

export const APP_PORT = 3000;

export const REPO_URL = "https://github.com/TitusEfferian/experiment-cdktn-go.git";

export const GO_VERSION = "1.27.5";

export const GO_SHA256 = "6646f0fca41f88090aef3ebbfc2b93a80b33c329f16f8a140302809eea0ebbdb";

export const DEFAULT_REGION = "ap-northeast-1";

const NAME = "hello-world-go";

export function escapeTerraformTemplate(text: string): string {
  return text.replace(/\$\{/g, () => "$${").replace(/%\{/g, () => "%%{");
}

export function renderUserData(): string {
  return fs
    .readFileSync(path.join(__dirname, "user-data.sh"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/__APP_PORT__/g, String(APP_PORT))
    .replace(/__REPO_URL__/g, REPO_URL)
    .replace(/__GO_VERSION__/g, GO_VERSION)
    .replace(/__GO_SHA256__/g, GO_SHA256);
}

export class HelloWorldStack extends TerraformStack {
  constructor(scope: Construct, id: string) {
    super(scope, id);

    new AwsProvider(this, "aws", {
      region:
        process.env.AWS_REGION ??
        process.env.AWS_DEFAULT_REGION ??
        DEFAULT_REGION,
    });

    const azs = new DataAwsAvailabilityZones(this, "azs", {
      state: "available",
    });

    const vpc = new Vpc(this, "vpc", {
      name: NAME,
      cidr: "10.0.0.0/16",
      azs: [Fn.element(azs.names, 0)],
      publicSubnets: ["10.0.1.0/24"],
      mapPublicIpOnLaunch: true,
      enableDnsHostnames: true,
      enableDnsSupport: true,
    });

    const instance = new Ec2Instance(this, "instance", {
      name: NAME,
      instanceType: "t4g.micro",
      amiSsmParameter:
        "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64",
      subnetId: Fn.element(Token.asList(vpc.publicSubnetsOutput), 0),
      associatePublicIpAddress: true,
      cpuCredits: "unlimited",

      userData: escapeTerraformTemplate(renderUserData()),
      userDataReplaceOnChange: true,

      securityGroupVpcId: vpc.vpcIdOutput,
      securityGroupIngressRules: {
        api: {
          description: "Hello World API from anywhere",
          ip_protocol: "tcp",
          from_port: APP_PORT,
          to_port: APP_PORT,
          cidr_ipv4: "0.0.0.0/0",
        },
      },

      createIamInstanceProfile: true,
      iamRolePolicies: {
        SSM: "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore",
      },
    });

    new TerraformOutput(this, "instance_id", {
      value: instance.idOutput,
      description: "EC2 instance ID (use it with `aws ssm start-session`)",
    });
    new TerraformOutput(this, "public_ip", {
      value: instance.publicIpOutput,
      description: "Public IPv4 address (changes when the instance is stopped and started)",
    });
    new TerraformOutput(this, "public_dns", {
      value: instance.publicDnsOutput,
      description: "Public DNS name of the instance",
    });
    new TerraformOutput(this, "url", {
      value: `http://${instance.publicIpOutput}:${APP_PORT}/`,
      description: "URL of the hello-world API",
    });
  }
}
