const { createApp } = require('./app.js');
const { connectDatabase } = require('./configs/database.js');
const { createJwtVerifier } = require('./auth/jwt-verifier.js');
const { createCareReadClient } = require('./auth/care-read.client.js');
async function main() {
  const connection = await connectDatabase(process.env.MONGODB_URI);
  const app = createApp({
    connection,
    verifyBearerToken: createJwtVerifier(),
    verifyAuthorizationLease: createJwtVerifier(),
    authorizeCareRead: createCareReadClient({
      clinicalUrl: process.env.CARE_CLINICAL_BASE_URL,
      diagnosticUrl: process.env.CARE_DIAGNOSTIC_BASE_URL,
      pharmacyUrl: process.env.CARE_PHARMACY_BASE_URL,
    }),
  });
  const server = app.listen(Number(process.env.PORT || 8001), '0.0.0.0');
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(signal + ': shutting down patient-service');
    server.close(async (error) => {
      await connection.close();
      process.exitCode = error ? 1 : 0;
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
main().catch((error) => {
  console.error('patient-service startup failed:', error.message);
  process.exitCode = 1;
});
