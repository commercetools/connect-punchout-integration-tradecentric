import { createApp } from '@/app.js';
import { buildServer } from '@/server.js';

const app = createApp();
const server = await buildServer(app);

process.on('SIGTERM', async () => {
  await server.close();
  process.exit(0);
});

await server.listen({ port: app.config.core.port, host: '0.0.0.0' });

app.logger.info({ port: app.config.core.port }, 'PunchOut connector listening');
