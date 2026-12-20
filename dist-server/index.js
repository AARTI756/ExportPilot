import { config } from './config.js';
import { createApp } from './app.js';
import { getDb } from './db/index.js';
if (config.nodeEnv === 'production' && !config.jwtSecret) {
    console.error('FATAL: JWT_SECRET must be set in production.');
    process.exit(1);
}
// Initialize database connection/schema
getDb();
const app = createApp();
app.listen(config.port, () => {
    console.log(`ExportPilot API server listening on http://localhost:${config.port}`);
});
