const express = require('express');
const { requestContext } = require('./utils/request-context.js');
const { healthRoutes } = require('./routes/health.routes.js');
const { errorHandler, notFound } = require('./core/errors.js');
const { pharmacyRoutes } = require('./routes/pharmacy.routes');
const {
  createAuthContext,
  requirePharmacy,
} = require('./auth/auth.middleware');
const { uuid } = require('./services/common');
function createApp({
  connection,
  verifyBearerToken,
  verifyAuthorizationLease,
  now,
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use(express.json({ limit: '64kb' }));
  app.use('/health', healthRoutes({ connection }));
  if (connection) {
    // Internal authorization evidence only; no clinical or administrative data.
    app.get(
      '/internal/patients/:patientId/care-access',
      createAuthContext({ connection, verifyBearerToken }),
      requirePharmacy(connection),
      async (req, res) => {
        const patientId = uuid(req.params.patientId, 'patientId');
        const [prescription, access] = await Promise.all([
          connection
            .collection('prescription_projection')
            .findOne(
              {
                patientId,
                $or: [
                  { state: 'FINAL' },
                  {
                    state: { $exists: false },
                    sourceEventId: { $exists: true },
                  },
                ],
              },
              { projection: { _id: 1 } },
            ),
          connection
            .collection('patient_access_projection')
            .findOne({ patientId, active: true }, { projection: { _id: 1 } }),
        ]);
        res
          .set('Cache-Control', 'no-store')
          .json({ data: { allowed: Boolean(prescription && access) } });
      },
    );
  }
  if (connection)
    app.use(
      '/api/v1/pharmacy',
      pharmacyRoutes({
        connection,
        verifyBearerToken,
        verifyAuthorizationLease,
        now,
      }),
    );
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
module.exports = { createApp };
