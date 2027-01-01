import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pino } from 'pino';
import { pinoHttp } from 'pino-http';
import { apiDocsRouter } from './lib/api-docs';
import { config } from './config';
import { AppError } from './lib/errors';
import { pingDb, TenantIsolationError } from './db/client';
import { authenticate } from './middleware/auth';
import { apiLimiter, authLimiter, registerLimiter } from './middleware/security';
import { adminRouter } from './modules/core/admin.routes';
import { accountRouter } from './modules/core/account.routes';
import { authRouter } from './modules/core/auth.routes';
import { orgRouter } from './modules/core/org.routes';
import { usersRouter } from './modules/core/users.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { accountingRouter } from './modules/accounting/accounting.routes';
import { gstCreditRouter } from './modules/accounting/gst-credit.routes';
import { openingRouter } from './modules/opening/opening.routes';
import { catalogRouter } from './modules/catalog/catalog.routes';
import { crmRouter } from './modules/crm/crm.routes';
import { hrmRouter } from './modules/hrm/hrm.routes';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { manufacturingRouter } from './modules/manufacturing/manufacturing.routes';
import { payrollRouter } from './modules/payroll/payroll.routes';
import { printingRouter } from './modules/printing/printing.routes';
import { purchasingRouter } from './modules/purchasing/purchasing.routes';
import { receiptFilesRouter } from './modules/purchasing/receipt-files.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { restaurantRouter } from './modules/restaurant/restaurant.routes';
import { retailRouter } from './modules/retail/retail.routes';
import { electronicsRouter } from './modules/electronics/electronics.routes';
import { salesRouter } from './modules/sales/sales.routes';
import { packsRouter } from './modules/catalog/packs.routes';
import { priceListsRouter } from './modules/crm/price-lists.routes';
import { dealersRouter } from './modules/crm/dealers.routes';
import { expiryNoticesRouter } from './modules/inventory/expiry-notices';
import { holdsRouter } from './modules/inventory/holds.routes';
import { gridRouter } from './modules/catalog/grid.routes';
import { hideCosts } from './modules/catalog/costs';
import { photoFilesRouter, photoRouter } from './modules/catalog/photo';
import { promotionsRouter } from './modules/sales/promotions.routes';
import { servicesRouter } from './modules/services/services.routes';
import { hotelRouter } from './modules/hotel/hotel.routes';
import { healthcareRouter } from './modules/healthcare/healthcare.routes';
import { salonRouter } from './modules/salon/salon.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import { constructionRouter } from './modules/construction/construction.routes';
import { agricultureRouter } from './modules/agriculture/agriculture.routes';
import { customizationRouter } from './modules/customization/customization.routes';
import { automobileRouter } from './modules/automobile/automobile.routes';
import { logisticsRouter } from './modules/logistics/logistics.routes';
import { educationRouter } from './modules/education/education.routes';
import { realEstateRouter } from './modules/realestate/realestate.routes';
import { documentFilesRouter, documentsRouter } from './modules/documents/documents.routes';
import { ecommerceRouter } from './modules/ecommerce/ecommerce.routes';
import { storefrontRouter } from './modules/ecommerce/storefront.routes';
// --- background jobs, exports & health (jobs package) ---
import { jobFilesRouter, jobsRouter } from './modules/jobs/jobs.routes';
import { jobsMode } from './lib/jobs/queue';
import { noteRequest } from './lib/jobs/idle';
import { loggedRequest } from './lib/logged-request';
import { redisStatus } from './lib/redis';
// ---- SaaS billing, marketplace & support access (platform work package) ----
import { gatewayWebhookRouter } from './modules/platform/gateway-webhook.routes';
import { tenantBillingRouter } from './modules/platform/tenant-billing.routes';
import { publicRouter } from './modules/platform/public.routes';
import { integrationsRouter } from './modules/integrations/integrations.routes';
import { publicApiRouter } from './modules/integrations/public-api.routes';
// ---- customer support ----
import { supportRouter } from './modules/support/support.routes';
import { publicSupportRouter } from './modules/support/public-support.routes';

export const logger = pino({
  level: config.isTest ? 'silent' : config.LOG_LEVEL,
  redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.passwordHash'], censor: '[redacted]' },
});

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.use((req, _res, next) => {
    noteRequest(req.path);
    next();
  });

  app.use(helmet({ contentSecurityPolicy: { useDefaults: true }, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) || randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      serializers: { req: loggedRequest },
      autoLogging: { ignore: (req) => req.url === '/healthz' || req.url === '/api/healthz' },
    }),
  );
  app.use(cors({ origin: config.corsOrigins, credentials: true, allowedHeaders: ['content-type', 'authorization', 'x-gdf-client', 'idempotency-key', 'x-request-id', 'x-file-name'], exposedHeaders: ['content-disposition', 'x-request-id'] }));
  // Razorpay signs the body as it was sent, so this comes before the JSON parser.
  app.use(gatewayWebhookRouter);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Under /api as well: the website and the phone app ask it whether a server that was idle has started, also where a
  // web host passes on only /api. It touches nothing else.
  app.get(['/healthz', '/api/healthz'], (_req, res) => res.set('Cache-Control', 'no-store').json({ status: 'ok' }));
  app.get('/readyz', async (_req, res) => {
    const ok = await pingDb();
    res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'unavailable' });
  });

  // --- jobs package: dependency health for load balancers and monitoring ---
  app.get('/health', async (_req, res) => {
    const database = (await pingDb()) ? 'up' : 'down';
    const redis = await redisStatus();
    const ok = database === 'up' && redis !== 'down';
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', database, redis, jobs: jobsMode() });
  });

  // Swagger UI for the API (on outside production unless API_DOCS=false; see lib/api-docs.ts).
  if (config.apiDocs) app.use(apiDocsRouter());

  // Answers belong to one person. Without this, a host between the browser and the API may keep a copy. Routes with public or lasting content say so themselves.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-cache');
    next();
  });

  const v1 = express.Router();
  v1.use(apiLimiter);
  v1.use('/platform', platformRouter);
  v1.use('/auth/login', authLimiter);
  v1.use('/auth/register', authLimiter, registerLimiter);
  v1.use(['/auth/forgot-password', '/auth/reset-password', '/auth/verify-email'], authLimiter);
  v1.use('/auth', authRouter);
  // Session-less routes with their own tenant resolution: public storefront (by slug) and signed document links.
  v1.use(storefrontRouter, documentFilesRouter, photoFilesRouter);
  // Public homepage: plans and modules on sale (read-only, no session).
  v1.use(publicRouter);
  // How to reach support, and enquiries from the website (no session).
  v1.use(publicSupportRouter);
  // --- jobs package: signed export downloads (session-less, before `authenticate`) ---
  v1.use(jobFilesRouter);
  // Every route below requires a tenant session; tenant context is bound for the rest of the request.
  v1.use(authenticate);
  v1.use(['/products', '/stock', '/serials', '/sales', '/sales-orders', '/quotations'], hideCosts);
  v1.use(
    accountRouter, orgRouter, usersRouter, adminRouter,
    catalogRouter, crmRouter, inventoryRouter, salesRouter, purchasingRouter, accountingRouter, gstCreditRouter, openingRouter, printingRouter, reportsRouter,
    receiptFilesRouter, packsRouter, gridRouter, expiryNoticesRouter, holdsRouter, priceListsRouter, dealersRouter, photoRouter, promotionsRouter, restaurantRouter, retailRouter, electronicsRouter, manufacturingRouter, servicesRouter, hrmRouter, payrollRouter,
    hotelRouter,
    healthcareRouter, salonRouter,
    projectsRouter, constructionRouter, agricultureRouter,
    automobileRouter, logisticsRouter,
    educationRouter, realEstateRouter,
    ecommerceRouter, documentsRouter,
  );
  v1.use(customizationRouter);
  // --- jobs package: background exports and job runs (after `authenticate`) ---
  v1.use(jobsRouter);
  // ---- SaaS billing, marketplace & support access (platform work package): tenant side, after authenticate ----
  v1.use(tenantBillingRouter);
  // API keys and webhooks of the business; the API they are for is mounted separately below.
  v1.use(integrationsRouter);
  // Help & support: for every signed-in person, whatever the plan or its state.
  v1.use(supportRouter);
  app.use('/api/v1', v1);
  app.use('/api/public/v1', publicApiRouter);

  app.use((_req, _res, next) => next(new AppError('NOT_FOUND', 'Route not found')));

   
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const requestId = req.id as string | undefined;
    if (err instanceof AppError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details, requestId } });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'Malformed JSON body', requestId } });
      return;
    }
    if (err instanceof TenantIsolationError) req.log.fatal({ err }, 'tenant isolation violation');
    else req.log.error({ err }, 'unhandled error');
    if (process.env.DEBUG_ERRORS) console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Quote this request id to support.', requestId } });
  });

  return app;
}
