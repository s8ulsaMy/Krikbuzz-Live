import { env } from './config/env.js';
import { createServer } from './server.js';

const server = createServer(env);

const registerSignalHandlers = () => {
  const handleSignal = async (signal) => {
    try {
      await server.shutdown(signal);
      process.exit(0);
    } catch {
      process.exit(1);
    }
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
};

registerSignalHandlers();

try {
  await server.start();
} catch (err) {
  server.logger.error('Failed to start server', { message: err.message });
  process.exit(1);
}
