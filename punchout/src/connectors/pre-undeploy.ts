/**
 * What the connector removes from the project before Connect undeploys it. Nothing yet.
 */
async function preUndeploy(): Promise<void> {}

/**
 * Runs the pre-undeploy script and fails the undeployment if it throws.
 */
async function run(): Promise<void> {
  try {
    await preUndeploy();
  } catch (error) {
    if (error instanceof Error) {
      process.stderr.write(`Pre-undeploy failed: ${error.message}\n`);
    }

    process.exitCode = 1;
  }
}

await run();
