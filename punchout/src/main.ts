import { getConfig } from '@core/config/config.js';
import { getLogger } from '@core/libs/logger/get-logger.js';
import { registerProcessHandlers } from '@core/libs/process/process-handlers.js';
import { createApp } from '@/app.js';
import { createServer } from '@/server.js';

const app = createApp();
const server = await createServer(app);

registerProcessHandlers({ close: () => server.close(), logger: getLogger() });

const { port } = getConfig();

await server.listen({ port, host: '0.0.0.0' });

getLogger().info({ port }, 'PunchOut connector listening');
