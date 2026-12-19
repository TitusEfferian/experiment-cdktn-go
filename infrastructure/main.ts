import { App } from "cdktn";
import { HelloWorldStack } from "./hello-world-stack";

const app = new App();
new HelloWorldStack(app, "infrastructure");
app.synth();
