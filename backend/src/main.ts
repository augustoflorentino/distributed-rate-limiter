import dotenv from 'dotenv';
import { app, redisClient } from './app';
import { logger } from './common/logger';

dotenv.config();

const PORT = process.env.PORT || 3001;
const INSTANCE_ID = process.env.INSTANCE_ID || 'instance-1';

const server = app.listen(PORT, () => {
  logger.info(`Server started on port ${PORT}`, { instanceId: INSTANCE_ID });
});

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down');
  server.close(() => logger.info('HTTP server closed'));
  await redisClient.quit();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down');
  server.close(() => logger.info('HTTP server closed'));
  await redisClient.quit();
  process.exit(0);
});
