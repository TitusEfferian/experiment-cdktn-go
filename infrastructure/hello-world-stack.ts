import * as fs from "fs";
import * as path from "path";
import { Construct } from "constructs";
import { TerraformStack } from "cdktn";
import { AwsProvider } from "@cdktn/provider-aws/lib/provider";
import {
  Ec2AppHost,
  buildUserDataScript,
  renderTemplate,
} from "@titusefferian/experiment-cdktn-package";

export const APP_PORT = 3000;

export const REPO_URL = "https://github.com/TitusEfferian/experiment-cdktn-go.git";

export const GO_VERSION = "1.27.5";

export const GO_SHA256 = "6646f0fca41f88090aef3ebbfc2b93a80b33c329f16f8a140302809eea0ebbdb";

export const DEFAULT_REGION = "ap-northeast-1";

const NAME = "hello-world-go";

export function renderUserData(): string {
  return buildUserDataScript({
    repoUrl: REPO_URL,
    appPort: APP_PORT,
    description: "Hello World Go API",
    setup: renderTemplate(
      fs.readFileSync(path.join(__dirname, "go-setup.sh"), "utf8"),
      { GO_VERSION, GO_SHA256 },
    ),
    execStart: "/usr/local/bin/hello-world",
  });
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

    new Ec2AppHost(this, "host", {
      name: NAME,
      appPort: APP_PORT,
      userData: renderUserData(),
      cpuCredits: "unlimited",
    });
  }
}
