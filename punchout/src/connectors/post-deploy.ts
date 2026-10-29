/**
 * What the connector sets up in the project after Connect deploys it. Nothing yet.
 */
async function postDeploy(): Promise<void> {}

/**
 * Runs the post-deploy script and fails the deployment if it throws.
 */
async function run(): Promise<void> {
  try {
    await postDeploy();
  } catch (error) {
    if (error instanceof Error) {
      process.stderr.write(`Post-deploy failed: ${error.message}\n`);
    }

    process.exitCode = 1;
  }
}

await run();
