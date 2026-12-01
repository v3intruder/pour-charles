import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AiAssistantTaskMode,
  FiveMBlueprint,
  FiveMFramework,
  FiveMResource,
  FiveMResourceCategory,
  InstallRole,
  MinecraftLoader,
  ProjectCategory,
  ServerBlueprint,
} from './src/types/craftpilot.ts';
import {
  AiUnavailableFallbackError,
  analyzeServerPrompt,
  buildBlueprintFromModpackFallback,
  buildServerBlueprintStream,
  buildServerFiles,
  modifyBlueprintWithAi,
  runGeneralAiAssistant,
} from './server/geminiArchitect.ts';
import {
  resolveSingleModrinthPackage,
  searchModrinthProjects,
} from './server/modrinth.ts';
import {
  autoHealServer,
  connectPterodactylPanel,
  deployBlueprintStream,
  deployFiveMBlueprintStream,
  disconnectPterodactylConnection,
  getInitialConnectionState,
  invalidateAdminSandboxCache,
  listPterodactylFiles,
  listSandboxFiles,
  readFiveMServerFilesSnapshot,
  readLivePterodactylConsole,
  sendPterodactylPower,
  verifyAndRepairServer,
  verifyBootAndHealStream,
  verifyFiveMBootAndHealStream,
} from './server/pterodactyl.ts';
import {
  deleteLearnedSolution,
  listLearnedSolutions,
} from './server/errorMemory.ts';
import { resolveOfficialServerJar } from './server/serverJar.ts';
import { inspectAndRepairBlueprintFiles } from './server/fileInspector.ts';
import { buildClientModsZipArchive } from './server/clientModsZip.ts';
import {
  deleteBlueprint,
  listBlueprints,
  saveBlueprint,
} from './server/storage.ts';
import {
  deleteFiveMBlueprint,
  listFiveMBlueprints,
  saveFiveMBlueprint,
} from './server/fivemStorage.ts';
import {
  generateFiveMServerFiles,
  resolveFiveMResourceWithDependencies,
  searchFiveMResources,
  sortFiveMResourcesForBoot,
} from './server/fivemCatalog.ts';
import {
  inspectAndRepairFiveMFiles,
  verifyFiveMBlueprintIntegrity,
} from './server/fivemInspector.ts';
import { buildFiveMResourcesZipBuffer } from './server/fivemResourcesZip.ts';
import {
  analyzeFiveMPrompt,
  buildFiveMBlueprintFromPreset,
  buildFiveMServerStream,
  diagnoseAndHealFiveMServer,
  modifyFiveMBlueprintWithAi,
} from './server/fivemArchitect.ts';
import {
  addManualMachine,
  buildFullMachineInventory,
  deleteManualMachine,
  deleteProjectPteroSecret,
  getProjectPteroSecret,
  loadAdminSandbox,
  resetAdminSandbox,
  saveProjectPteroSecret,
  summarizeSandbox,
} from './server/workspacePersistence.ts';
import {
  cancelVpsProvisioning,
  deleteProvisionJob,
  getWebhookKeyStatus,
  listProvisionJobs,
  runVpsProvisioning,
  verifyWebhookAuthorization,
} from './server/vpsProvisioner.ts';
import {
  changeAdminPassword,
  claimInitialAdminPassword,
  getAdminAuthStatus,
  loginAdminWithPassword,
  requireAdminAuth,
  revokeAllAdminSessions,
  updateAdminProfile,
  type AuthenticatedAdminRequest,
} from './server/adminAuth.ts';
import {
  isValidResourceId,
  securityHeadersMiddleware,
  SlidingRateLimiter,
} from './server/security.ts';
import {
  appendAuditLog,
  clearAuditLogs,
  getRawAuditLogText,
  listAuditLogs,
} from './server/auditLog.ts';
import {
  clearGatewayEvents,
  createIntegration,
  handleGatewayHelpRequest,
  listGatewayEvents,
  listIntegrations,
  recordGatewayEvent,
  resolveAllowedCorsOrigin,
  revokeIntegration,
  verifyGatewayAuthorization,
} from './server/nexusGateway.ts';
import {
  buildEnterpriseStatsOverview,
  clearEnterpriseTelemetry,
  upsertEnterpriseTelemetry,
} from './server/enterpriseStats.ts';
import {
  deleteStackJob,
  listStackJobs,
  runStackInstallation,
  STACK_CATALOG,
} from './server/stackInstaller.ts';
import {
  applyCompletenessAutoFix,
  runEnterpriseCompletenessAudit,
} from './server/infoCompleteness.ts';
import {
  addTicketReply,
  createSupportTicket,
  deleteSupportTicket,
  listSupportTickets,
  triageTicketWithNexusAi,
  updateSupportTicketMeta,
} from './server/customerSupport.ts';

function getAdminActorName(req: express.Request): string {
  const session = (req as AuthenticatedAdminRequest).adminSession;
  if (!session) return 'admin';
  return `${session.sub} (@${session.username})`;
}

function getAdminUsername(req: express.Request): string {
  return (req as AuthenticatedAdminRequest).adminSession?.username || 'admin';
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

const authLoginLimiter = new SlidingRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxAttempts: 12,
});

const authSetupLimiter = new SlidingRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxAttempts: 12,
});

const gatewayRateLimiter = new SlidingRateLimiter({
  windowMs: 60 * 1000,
  maxAttempts: 120,
});

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(express.json({ limit: '4mb' }));

app.param('id', (_req, res, next, idValue) => {
  if (!isValidResourceId(idValue)) {
    res.status(400).json({ error: 'Identifiant de ressource invalide.' });
    return;
  }
  next();
});

function sendSse(res: express.Response, data: unknown): void {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Nexus' });
});

app.get('/api/admin/status', async (req, res) => {
  try {
    const status = await getAdminAuthStatus(req.headers.authorization);
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture statut administrateur.',
    });
  }
});

app.post('/api/admin/setup', async (req, res) => {
  const clientIp = getClientIp(req);
  const limit = authSetupLimiter.consume(`setup:${clientIp}`);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: `Trop de tentatives. Réessayez dans ${limit.retryAfterSec}s.`,
    });
    return;
  }
  try {
    const password = String(req.body?.password ?? '');
    const username = String(req.body?.username ?? '').trim();
    const adminLabel = String(req.body?.adminLabel ?? '').trim();
    const result = await claimInitialAdminPassword({
      password,
      username,
      adminLabel,
    });
    await appendAuditLog({
      actorType: 'admin',
      actorName: `${result.status.adminLabel} (@${result.status.username})`,
      category: 'auth',
      action: 'Configuration initiale du compte administrateur Nexus',
      status: 'success',
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de configurer le mot de passe administrateur.',
    });
  }
});

app.post('/api/admin/login', async (req, res) => {
  const clientIp = getClientIp(req);
  const username = String(req.body?.username ?? '').trim();
  const ipLimit = authLoginLimiter.consume(`login-ip:${clientIp}`);
  const userKey = `login-user:${clientIp}:${username.toLowerCase() || '_'}`;
  const userLimit = authLoginLimiter.consume(userKey);
  if (!ipLimit.allowed || !userLimit.allowed) {
    const retryAfter = Math.max(ipLimit.retryAfterSec, userLimit.retryAfterSec);
    res.setHeader('Retry-After', String(retryAfter));
    res.status(429).json({
      error: `Trop de tentatives de connexion. Patientez ${retryAfter}s avant de réessayer.`,
    });
    return;
  }

  try {
    const password = String(req.body?.password ?? '');
    const result = await loginAdminWithPassword(password, username);
    authLoginLimiter.reset(`login-ip:${clientIp}`);
    authLoginLimiter.reset(userKey);
    await appendAuditLog({
      actorType: 'admin',
      actorName: `${result.status.adminLabel} (@${result.status.username})`,
      category: 'auth',
      action: 'Connexion au panel administrateur Nexus',
      status: 'success',
    });
    res.json(result);
  } catch (err) {
    await appendAuditLog({
      actorType: 'admin',
      actorName: username || 'Inconnu',
      category: 'auth',
      action: 'Tentative de connexion administrateur refusée',
      status: 'error',
      details: err instanceof Error ? err.message : 'Mot de passe incorrect.',
    });
    res.status(401).json({
      error:
        err instanceof Error
          ? err.message
          : 'Mot de passe administrateur incorrect.',
    });
  }
});

app.get('/api/admin/account', requireAdminAuth, async (req, res) => {
  try {
    const status = await getAdminAuthStatus(req.headers.authorization);
    res.json(status);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Erreur lecture compte admin.',
    });
  }
});

app.patch('/api/admin/account', requireAdminAuth, async (req, res) => {
  try {
    const username =
      typeof req.body?.username === 'string' ? req.body.username : undefined;
    const adminLabel =
      typeof req.body?.adminLabel === 'string'
        ? req.body.adminLabel
        : undefined;
    const result = await updateAdminProfile({ username, adminLabel });
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'auth',
      action: 'Mise à jour du profil administrateur',
      target: `@${result.status.username}`,
      status: 'success',
      details: `Nom affiché : ${result.status.adminLabel}`,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de mettre à jour le profil.',
    });
  }
});

app.post('/api/admin/change-password', requireAdminAuth, async (req, res) => {
  const clientIp = getClientIp(req);
  const limit = authLoginLimiter.consume(`pwd:${clientIp}`);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: `Trop de tentatives. Réessayez dans ${limit.retryAfterSec}s.`,
    });
    return;
  }
  try {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const rotated = await changeAdminPassword({ currentPassword, newPassword });
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'auth',
      action: 'Modification du mot de passe administrateur (sessions précédentes révoquées)',
      status: 'success',
    });
    res.json({ ok: true, token: rotated.token, status: rotated.status });
  } catch (err) {
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'auth',
      action: 'Échec de modification du mot de passe administrateur',
      status: 'error',
      details: err instanceof Error ? err.message : undefined,
    });
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de modifier le mot de passe.',
    });
  }
});

app.post('/api/admin/logout', requireAdminAuth, async (req, res) => {
  try {
    await revokeAllAdminSessions();
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'auth',
      action: 'Déconnexion et révocation globale des sessions administrateur',
      status: 'success',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de révoquer la session.',
    });
  }
});

async function nexusCorsMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const limit = gatewayRateLimiter.consume(`gw:${getClientIp(req)}`);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: `Limite de requêtes atteinte. Réessayez dans ${limit.retryAfterSec}s.`,
    });
    return;
  }
  const originHeader = req.headers.origin;
  if (originHeader) {
    const allowedOrigin = await resolveAllowedCorsOrigin(originHeader);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization'
      );
    } else if (req.method === 'OPTIONS') {
      res.status(403).json({
        error:
          'Origine non autorisée. Enregistrez ce domaine dans la passerelle Nexus.',
      });
      return;
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function enforceIntegrationOriginBinding(
  req: express.Request,
  res: express.Response,
  allowedOrigin: string
): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader || !allowedOrigin || allowedOrigin === 'env') {
    return true;
  }
  try {
    const normalized = new URL(originHeader).origin;
    if (normalized !== allowedOrigin) {
      res.status(403).json({
        error:
          'Cette clé API Nexus est strictement liée à un autre domaine autorisé.',
      });
      return false;
    }
  } catch {
    res.status(403).json({ error: 'En-tête Origin invalide.' });
    return false;
  }
  return true;
}

app.use('/api/nexus/v1', nexusCorsMiddleware);
app.use('/api/webhook/pterodactyl', nexusCorsMiddleware);

app.use(
  [
    '/api/blueprints',
    '/api/fivem',
    '/api/ai',
    '/api/modrinth',
    '/api/blueprint',
    '/api/pterodactyl',
    '/api/gateway',
    '/api/audit-logs',
    '/api/inventory',
    '/api/machines',
    '/api/sandbox',
    '/api/stats',
    '/api/stacks',
    '/api/completeness',
    '/api/support',
    '/api/error-memory',
  ],
  requireAdminAuth
);

app.get('/api/stats', async (_req, res) => {
  try {
    const overview = await buildEnterpriseStatsOverview();
    res.json(overview);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de charger les statistiques entreprise.',
    });
  }
});

app.post('/api/stats/telemetry', async (req, res) => {
  try {
    const actorName = getAdminActorName(req);
    const store = await upsertEnterpriseTelemetry({
      rawPayload: (req.body ?? {}) as Record<string, unknown>,
      sourceName: `Admin @${actorName}`,
    });
    await appendAuditLog({
      actorType: 'admin',
      actorName,
      category: 'system',
      action: 'Mise à jour manuelle des statistiques / télémétrie entreprise',
      status: 'success',
      details: `${store.nodes.length} nœuds suivis`,
    });
    const overview = await buildEnterpriseStatsOverview();
    res.json({ ok: true, overview });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Données de télémétrie invalides.',
    });
  }
});

app.delete('/api/stats/telemetry', async (req, res) => {
  try {
    const actorName = getAdminActorName(req);
    await clearEnterpriseTelemetry();
    await appendAuditLog({
      actorType: 'admin',
      actorName,
      category: 'system',
      action: 'Réinitialisation des métriques externes de télémétrie',
      status: 'warning',
    });
    const overview = await buildEnterpriseStatsOverview();
    res.json({ ok: true, overview });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de réinitialiser la télémétrie.',
    });
  }
});

// Multi-Stack VPS Auto-Installer Admin Routes
app.get('/api/stacks/catalog', (_req, res) => {
  res.json({ catalog: STACK_CATALOG });
});

app.get('/api/stacks/jobs', async (_req, res) => {
  try {
    const jobs = await listStackJobs();
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de charger les déploiements de stacks.',
    });
  }
});

app.post('/api/stacks/install', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    const job = await runStackInstallation({
      rawRequest: (req.body ?? {}) as Record<string, unknown>,
      onStep: (step) => sendEvent({ type: 'step', step }),
      onLog: (logLine) => sendEvent({ type: 'log', logLine }),
    });
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'vps',
      action: `Auto-installation multi-stacks sur ${job.ipAddress} (${job.stacks.join(', ')})`,
      target: job.vpsLabel,
      status: job.status === 'completed' ? 'success' : 'error',
      details: job.summaryNote,
    });
    sendEvent({ type: 'complete', job });
  } catch (err) {
    sendEvent({
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de l’installation des stacks VPS.',
    });
  } finally {
    res.end();
  }
});

app.delete('/api/stacks/jobs/:id', async (req, res) => {
  try {
    await deleteStackJob(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de supprimer cet historique.',
    });
  }
});

// Enterprise Missing Info & Completeness Audit Routes
app.get('/api/completeness', async (req, res) => {
  try {
    const report = await runEnterpriseCompletenessAudit({
      authHeader: req.headers.authorization,
    });
    res.json(report);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’analyser la complétude entreprise.',
    });
  }
});

app.post('/api/completeness/autofix', async (req, res) => {
  try {
    const blueprintId = String(req.body?.blueprintId ?? '').trim();
    const autoFixKey = String(req.body?.autoFixKey ?? '').trim();
    if (
      !blueprintId ||
      (autoFixKey !== 'blueprint_files' &&
        autoFixKey !== 'blueprint_jar' &&
        autoFixKey !== 'fivem_files')
    ) {
      res.status(400).json({ error: 'Paramètres d’auto-correction invalides.' });
      return;
    }
    const updated = await applyCompletenessAutoFix({
      blueprintId,
      autoFixKey,
    });
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus IA',
      category: 'server',
      action: `Correction automatique des prérequis sur "${updated.name}"`,
      target: updated.name,
      status: 'success',
      details: `Demandé par ${getAdminActorName(req)}`,
    });
    const report = await runEnterpriseCompletenessAudit({
      authHeader: req.headers.authorization,
    });
    res.json({
      ok: true,
      blueprint: updated,
      isFiveM: autoFixKey === 'fivem_files',
      report,
    });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’appliquer la correction automatique.',
    });
  }
});

// Customer Support / SAV Helpdesk Routes
app.get('/api/support/tickets', async (_req, res) => {
  try {
    const tickets = await listSupportTickets();
    res.json({ tickets });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de charger les tickets service client.',
    });
  }
});

app.post('/api/support/tickets', async (req, res) => {
  try {
    const ticket = await createSupportTicket({
      clientName: String(req.body?.clientName ?? ''),
      clientEmail: String(req.body?.clientEmail ?? ''),
      domainSource: String(req.body?.domainSource ?? 'Panel Interne'),
      serviceRef: req.body?.serviceRef ? String(req.body.serviceRef) : undefined,
      subject: String(req.body?.subject ?? ''),
      message: String(req.body?.message ?? ''),
      category: req.body?.category ? String(req.body.category) : undefined,
      priority: req.body?.priority ? String(req.body.priority) : undefined,
    });
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'system',
      action: `Création ticket SAV ${ticket.ticketNumber} (${ticket.clientName})`,
      target: ticket.ticketNumber,
      status: 'success',
    });
    res.json({ ok: true, ticket });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error ? err.message : 'Impossible de créer le ticket.',
    });
  }
});

app.post('/api/support/tickets/:id/reply', async (req, res) => {
  try {
    const actor = getAdminActorName(req);
    const ticket = await addTicketReply({
      ticketId: req.params.id,
      senderType: 'admin',
      senderName: actor,
      content: String(req.body?.content ?? ''),
      nextStatus: req.body?.nextStatus,
    });
    await appendAuditLog({
      actorType: 'admin',
      actorName: actor,
      category: 'system',
      action: `Réponse envoyée sur ticket SAV ${ticket.ticketNumber}`,
      target: ticket.ticketNumber,
      status: 'success',
    });
    res.json({ ok: true, ticket });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error ? err.message : 'Impossible d’envoyer la réponse.',
    });
  }
});

app.post('/api/support/tickets/:id/ai-triage', async (req, res) => {
  try {
    const ticket = await triageTicketWithNexusAi(req.params.id);
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus IA',
      category: 'ai',
      action: `Analyse & préparation de réponse SAV pour ${ticket.ticketNumber}`,
      target: ticket.ticketNumber,
      status: ticket.aiTriage?.aiUnavailable ? 'warning' : 'success',
      details: ticket.aiTriage?.detectedCause.slice(0, 140),
    });
    res.json({ ok: true, ticket });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’analyser ce ticket avec Nexus IA.',
    });
  }
});

app.patch('/api/support/tickets/:id', async (req, res) => {
  try {
    const ticket = await updateSupportTicketMeta({
      ticketId: req.params.id,
      status: req.body?.status,
      priority: req.body?.priority,
    });
    res.json({ ok: true, ticket });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de mettre à jour le ticket.',
    });
  }
});

app.delete('/api/support/tickets/:id', async (req, res) => {
  try {
    await deleteSupportTicket(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de supprimer le ticket.',
    });
  }
});

app.get('/api/audit-logs', async (req, res) => {
  try {
    const actorTypeRaw = String(req.query.actorType ?? '').trim();
    const categoryRaw = String(req.query.category ?? '').trim();
    const actorType = (
      ['admin', 'nexus', 'api'].includes(actorTypeRaw)
        ? actorTypeRaw
        : undefined
    ) as 'admin' | 'nexus' | 'api' | undefined;
    const category = (
      [
        'auth',
        'server',
        'pterodactyl',
        'vps',
        'gateway',
        'ai',
        'system',
      ].includes(categoryRaw)
        ? categoryRaw
        : undefined
    ) as
      | 'auth'
      | 'server'
      | 'pterodactyl'
      | 'vps'
      | 'gateway'
      | 'ai'
      | 'system'
      | undefined;

    const [logs, rawText] = await Promise.all([
      listAuditLogs({ actorType, category }),
      getRawAuditLogText(),
    ]);
    res.json({
      logs,
      rawText,
      logFileName: 'nexus-audit.log',
    });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture du journal d’audit.',
    });
  }
});

app.get('/api/audit-logs/download', async (_req, res) => {
  try {
    const rawText = await getRawAuditLogText();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="nexus-audit.log"'
    );
    res.send(rawText);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur téléchargement du fichier log.',
    });
  }
});

app.delete('/api/audit-logs', async (req, res) => {
  try {
    await clearAuditLogs(getAdminActorName(req));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de réinitialiser le journal d’audit.',
    });
  }
});

app.get('/api/blueprints', async (_req, res) => {
  try {
    const items = await listBlueprints();
    res.json({ blueprints: items });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur lecture projets.',
    });
  }
});

app.put('/api/blueprints/:id', async (req, res) => {
  try {
    const blueprint = req.body as ServerBlueprint;
    if (!blueprint || blueprint.id !== req.params.id) {
      res.status(400).json({ error: 'Blueprint invalide.' });
      return;
    }
    const saved = await saveBlueprint(blueprint);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'server',
      action: 'Sauvegarde / modification du serveur Minecraft',
      target: saved.name,
      status: 'success',
      details: `${saved.loader} ${saved.mcVersion} · ${saved.packages.length} paquets`,
    });
    res.json({ blueprint: saved });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur sauvegarde projet.',
    });
  }
});

app.delete('/api/blueprints/:id', async (req, res) => {
  try {
    await deleteBlueprint(req.params.id);
    await deleteProjectPteroSecret(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'server',
      action: 'Suppression d’un projet serveur Minecraft',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Erreur suppression projet.',
    });
  }
});

app.post('/api/ai/analyze', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (prompt.length < 3) {
      res.status(400).json({
        error: 'Décrivez votre idée de serveur Minecraft en quelques mots.',
      });
      return;
    }
    const preferredLoaderRaw = String(req.body?.preferredLoader ?? '').trim();
    const preferredLoader = (
      ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'vanilla'].includes(
        preferredLoaderRaw
      )
        ? preferredLoaderRaw
        : undefined
    ) as MinecraftLoader | undefined;
    const preferredMcVersion =
      String(req.body?.preferredMcVersion ?? '').trim() || undefined;
    const analysis = await analyzeServerPrompt(
      prompt,
      preferredLoader,
      preferredMcVersion
    );
    res.json(analysis);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : "Impossible d'analyser votre demande avec Gemini.",
    });
  }
});

app.post('/api/ai/build', async (req, res) => {
  const prompt = String(req.body?.prompt ?? '').trim();
  if (prompt.length < 3) {
    res.status(400).json({ error: 'Prompt serveur requis.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const blueprint = await buildServerBlueprintStream({
      prompt,
      answers: req.body?.answers as Record<string, string> | undefined,
      preferredMcVersion: req.body?.preferredMcVersion as string | undefined,
      preferredLoader: req.body?.preferredLoader as MinecraftLoader | undefined,
      onEvent: (ev) => sendSse(res, ev),
    });
    await saveBlueprint(blueprint);
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus IA',
      category: 'server',
      action: `Conception complète du serveur "${blueprint.name}"`,
      target: `${blueprint.loader} ${blueprint.mcVersion}`,
      status: 'success',
      details: `Demandé par ${getAdminActorName(req)} · ${blueprint.packages.length} paquets résolus.`,
    });
    sendSse(res, {
      type: 'complete',
      phase: 'done',
      message: 'Architecture serveur prête.',
      blueprint,
    });
  } catch (err) {
    if (err instanceof AiUnavailableFallbackError) {
      await appendAuditLog({
        actorType: 'nexus',
        actorName: 'Nexus IA',
        category: 'ai',
        action: 'Modèle IA saturé — bascule automatique vers catalogue Modrinth',
        status: 'warning',
        details: `${err.fallbackModpacks.length} modpack(s) proposés pour "${prompt.slice(0, 100)}".`,
      });
      sendSse(res, {
        type: 'ai_fallback',
        message: err.fallbackMessage,
        fallbackModpacks: err.fallbackModpacks,
      });
    } else {
      await appendAuditLog({
        actorType: 'nexus',
        actorName: 'Nexus IA',
        category: 'ai',
        action: 'Échec conception serveur Minecraft',
        status: 'error',
        details: err instanceof Error ? err.message : 'Erreur inconnue',
      });
      sendSse(res, {
        type: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la génération du serveur.',
      });
    }
  } finally {
    res.end();
  }
});

app.get('/api/modrinth/search', async (req, res) => {
  try {
    const query = String(req.query.query ?? '').trim();
    const projectTypeRaw = String(req.query.projectType ?? '').trim();
    const loaderRaw = String(req.query.loader ?? '').trim();
    const mcVersion = String(req.query.mcVersion ?? '').trim() || undefined;
    const limit = Number.parseInt(String(req.query.limit ?? '18'), 10);

    const projectType = (
      ['mod', 'modpack', 'plugin', 'datapack'].includes(projectTypeRaw)
        ? projectTypeRaw
        : undefined
    ) as ProjectCategory | undefined;

    const loader = (
      ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'vanilla'].includes(
        loaderRaw
      )
        ? loaderRaw
        : undefined
    ) as MinecraftLoader | undefined;

    const hits = await searchModrinthProjects({
      query,
      projectType,
      loader,
      mcVersion,
      limit: Number.isNaN(limit) ? 18 : limit,
    });
    res.json({ hits });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur de communication avec Modrinth.',
    });
  }
});

app.post('/api/modrinth/resolve-add', async (req, res) => {
  try {
    const projectIdOrSlug = String(req.body?.projectIdOrSlug ?? '').trim();
    const loader = String(req.body?.loader ?? 'fabric') as MinecraftLoader;
    const mcVersion = String(req.body?.mcVersion ?? '1.21.1').trim();
    const installRole = (req.body?.installRole ?? 'primary') as InstallRole;

    if (!projectIdOrSlug) {
      res.status(400).json({ error: 'Identifiant Modrinth manquant.' });
      return;
    }

    const result = await resolveSingleModrinthPackage(
      projectIdOrSlug,
      loader,
      mcVersion,
      installRole
    );
    res.json(result);
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de résoudre ce projet Modrinth.',
    });
  }
});

app.post('/api/modrinth/blueprint-from-modpack', async (req, res) => {
  try {
    const projectIdOrSlug = String(req.body?.projectIdOrSlug ?? '').trim();
    if (!projectIdOrSlug) {
      res.status(400).json({ error: 'Identifiant du modpack manquant.' });
      return;
    }
    const loaderRaw = String(req.body?.loader ?? '').trim();
    const loader = (
      ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'vanilla'].includes(
        loaderRaw
      )
        ? loaderRaw
        : undefined
    ) as MinecraftLoader | undefined;
    const mcVersion = String(req.body?.mcVersion ?? '').trim() || undefined;
    const title = String(req.body?.title ?? '').trim() || undefined;
    const originalPrompt =
      String(req.body?.originalPrompt ?? '').trim() || undefined;

    const blueprint = await buildBlueprintFromModpackFallback({
      projectIdOrSlug,
      title,
      loader,
      mcVersion,
      originalPrompt,
    });
    await saveBlueprint(blueprint);
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus Système',
      category: 'server',
      action: `Préparation modpack Modrinth "${blueprint.name}"`,
      target: `${blueprint.loader} ${blueprint.mcVersion}`,
      status: 'success',
      details: `Initié par ${getAdminActorName(req)}`,
    });
    res.json({ blueprint });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de préparer ce modpack pour Pterodactyl.',
    });
  }
});

app.post('/api/ai/modify', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as ServerBlueprint | undefined;
    const instruction = String(req.body?.instruction ?? '').trim();
    if (!blueprint) {
      res.status(400).json({ error: 'Aucun plan serveur actif à modifier.' });
      return;
    }
    if (instruction.length < 2) {
      res.status(400).json({
        error: 'Précisez la modification à appliquer au serveur.',
      });
      return;
    }
    const result = await modifyBlueprintWithAi({ blueprint, instruction });
    await saveBlueprint(result.blueprint);
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus IA',
      category: 'ai',
      action: `Modification assistée du serveur "${result.blueprint.name}"`,
      target: result.blueprint.name,
      status: 'success',
      details: `${getAdminActorName(req)} : "${instruction.slice(0, 120)}" -> ${result.summary}`,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : "Impossible d'appliquer les modifications via l'IA.",
    });
  }
});

app.post('/api/ai/assistant', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    const modeRaw = String(req.body?.mode ?? 'custom').trim();
    const mode = (
      ['config', 'diagnostic', 'commands', 'custom'].includes(modeRaw)
        ? modeRaw
        : 'custom'
    ) as AiAssistantTaskMode;
    const activeBlueprint = req.body?.activeBlueprint as
      | ServerBlueprint
      | undefined;
    const includeEnterpriseContext = req.body?.includeEnterpriseContext !== false;
    const history = Array.isArray(req.body?.history)
      ? (req.body.history as { role: 'user' | 'assistant'; text: string }[]).slice(-6)
      : undefined;

    if (prompt.length < 3) {
      res.status(400).json({
        error: 'Décrivez la tâche ou question à envoyer à l’assistant IA.',
      });
      return;
    }

    let enterpriseContextSummary: string | undefined;
    if (includeEnterpriseContext) {
      const [stats, audit, tickets, fivemList] = await Promise.all([
        buildEnterpriseStatsOverview(),
        runEnterpriseCompletenessAudit({ authHeader: req.headers.authorization }),
        listSupportTickets(),
        listFiveMBlueprints(),
      ]);
      const openTickets = tickets.filter((t) => t.status !== 'resolu');
      enterpriseContextSummary = [
        `- Parc total : ${stats.kpis.totalManagedServers} serveurs/machines (${stats.kpis.onlineOrReadyCount} en ligne/prêts, ${stats.kpis.offlineOrErrorCount} arrêtés/alertes)`,
        `- Projets Jeux : ${stats.kpis.totalBlueprints} total dont ${fivemList.length} serveur(s) FiveM GTA V (${stats.kpis.linkedPteroProjects} liés à un panel Pterodactyl), RAM totale allouée : ${Math.round(stats.kpis.totalAllocatedRamMb / 1024)} Go`,
        `- VPS provisionnés : ${stats.kpis.totalVpsCompleted}/${stats.kpis.totalVpsProvisioned} réussis · Domaines API connectés : ${stats.kpis.connectedDomains}`,
        `- Score de complétude entreprise : ${audit.scorePct}% (${audit.criticalCount} critique(s), ${audit.warningCount} avertissement(s))`,
        audit.items.length > 0
          ? `- Points manquants prioritaires : ${audit.items
              .slice(0, 5)
              .map((i) => `${i.title} [${i.missingFields.join(', ')}]`)
              .join(' ; ')}`
          : '- Aucun point critique manquant détecté.',
        `- Service Client SAV : ${openTickets.length} ticket(s) ouvert(s)${
          openTickets.length > 0
            ? ` (${openTickets
                .slice(0, 4)
                .map((t) => `${t.ticketNumber}: ${t.subject} [${t.priority}]`)
                .join(' | ')})`
            : ''
        }`,
      ].join('\n');
    }

    const retryAttempt = Math.max(1, Number(req.body?.retryAttempt ?? 1) || 1);
    const result = await runGeneralAiAssistant({
      prompt,
      mode,
      activeBlueprint,
      enterpriseContextSummary,
      history,
    });
    if (!result.aiUnavailable || retryAttempt <= 1) {
      await appendAuditLog({
        actorType: 'nexus',
        actorName: 'Nexus IA',
        category: 'ai',
        action: result.aiUnavailable
          ? `Bot Contrôle Nexus (${mode}) en attente de reprise pour ${getAdminActorName(req)}`
          : `Bot Contrôle Nexus (${mode}) exécuté pour ${getAdminActorName(req)}`,
        status: result.aiUnavailable ? 'warning' : 'success',
        details: prompt.slice(0, 140),
      });
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : "Erreur lors de l'exécution de l'assistant IA.",
    });
  }
});

app.post('/api/blueprint/rebuild-files', async (req, res) => {
  try {
    const bp = req.body?.blueprint as ServerBlueprint | undefined;
    if (!bp) {
      res.status(400).json({ error: 'Blueprint manquant.' });
      return;
    }
    const needsStarterUpgrade =
      (bp.loader === 'forge' || bp.loader === 'neoforge') &&
      !bp.serverJar?.installerUrl;
    const serverJar =
      !bp.serverJar || needsStarterUpgrade
        ? await resolveOfficialServerJar(bp.loader, bp.mcVersion)
        : bp.serverJar;
    const rebuiltFiles = buildServerFiles({
      name: bp.name,
      mcVersion: bp.mcVersion,
      loader: bp.loader,
      javaVersion: bp.javaVersion,
      recommendedRamMb: bp.recommendedRamMb,
      maxPlayers: bp.maxPlayers,
      startupVariables: bp.startupVariables,
      serverJar,
      packages: bp.packages,
      clientOnlyPackages: bp.clientOnlyPackages,
      clientChecklist: bp.clientChecklist,
      preserveFiles: bp.files,
    });
    const updated: ServerBlueprint = {
      ...bp,
      serverJar,
      files: rebuiltFiles,
    };
    await saveBlueprint(updated);
    res.json({ blueprint: updated });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la régénération des fichiers.',
    });
  }
});

app.post('/api/blueprint/inspect-files', async (req, res) => {
  try {
    const bp = req.body?.blueprint as ServerBlueprint | undefined;
    if (!bp) {
      res.status(400).json({ error: 'Blueprint manquant.' });
      return;
    }
    const result = await inspectAndRepairBlueprintFiles(bp);
    if (result.renamedCount > 0) {
      await saveBlueprint(result.blueprint);
    }
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus Analyseur',
      category: 'server',
      action:
        result.renamedCount > 0
          ? `Analyse & correction de ${result.renamedCount} faute(s) sur "${bp.name}"`
          : `Analyse complète des fichiers de "${bp.name}"`,
      target: `${bp.loader} ${bp.mcVersion}`,
      status: 'success',
      details: `Initié par ${getAdminActorName(req)} · ${result.items.length} entrée(s) inspectée(s)`,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : "Erreur lors de l'analyse des fichiers du serveur.",
    });
  }
});

app.post('/api/blueprint/client-mods-zip', async (req, res) => {
  try {
    const bp = req.body?.blueprint as ServerBlueprint | undefined;
    const includeClientOnly = req.body?.includeClientOnly !== false;
    if (!bp) {
      res.status(400).json({ error: 'Blueprint manquant.' });
      return;
    }

    const result = await buildClientModsZipArchive({
      blueprint: bp,
      includeClientOnly,
    });

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'server',
      action: `Génération du pack .zip client pour "${bp.name}"`,
      target: `${result.included.length} mod(s)`,
      status: result.skipped.length > 0 ? 'warning' : 'success',
      details:
        result.skipped.length > 0
          ? `${result.included.length} inclus · ${result.skipped.length} ignoré(s)`
          : `${result.included.length} mod(s) empaqueté(s) dans ${result.filename}`,
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${result.filename}"`
    );
    res.setHeader('X-Nexus-Included-Count', String(result.included.length));
    res.setHeader('X-Nexus-Skipped-Count', String(result.skipped.length));
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Disposition, X-Nexus-Included-Count, X-Nexus-Skipped-Count'
    );
    res.send(result.buffer);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de créer le pack .zip des mods client.',
    });
  }
});

app.get('/api/pterodactyl/status', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const connection = await getInitialConnectionState(ownerUsername);
    const files = await listPterodactylFiles(
      connection.connectionId,
      '/',
      ownerUsername
    ).catch(() => listSandboxFiles(ownerUsername));
    res.json({ connection, files });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error ? err.message : 'Erreur statut Pterodactyl.',
    });
  }
});

app.post('/api/pterodactyl/connect', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const panelUrl = String(req.body?.panelUrl ?? '').trim();
    const serverId = String(req.body?.serverId ?? '').trim();
    const apiKey = String(req.body?.apiKey ?? '').trim();
    const blueprintId =
      typeof req.body?.blueprintId === 'string'
        ? req.body.blueprintId.trim()
        : '';
    const saveToProject = req.body?.saveToProject !== false;

    const connection = await connectPterodactylPanel({
      panelUrl,
      serverId,
      apiKey,
      ownerUsername,
    });
    const files = await listPterodactylFiles(
      connection.connectionId,
      '/',
      ownerUsername
    ).catch(() => []);

    let updatedBlueprint: ServerBlueprint | undefined;
    if (blueprintId && saveToProject) {
      const all = await listBlueprints();
      const target = all.find((b) => b.id === blueprintId);
      if (target) {
        const binding = await saveProjectPteroSecret({
          blueprintId: target.id,
          panelUrl,
          serverId,
          apiKey,
          serverName: connection.serverName,
        });
        updatedBlueprint = await saveBlueprint({
          ...target,
          pterodactylBinding: binding,
        });
      }
    }

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: updatedBlueprint
        ? `Connexion & liaison Pterodactyl au projet "${updatedBlueprint.name}"`
        : 'Connexion à un panel Pterodactyl réel',
      target: `${panelUrl} (${serverId})`,
      status: 'success',
    });
    res.json({ connection, files, blueprint: updatedBlueprint });
  } catch (err) {
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: 'Échec de connexion à un panel Pterodactyl',
      target: String(req.body?.panelUrl ?? ''),
      status: 'error',
      details: err instanceof Error ? err.message : undefined,
    });
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Échec de connexion au panel Pterodactyl.',
    });
  }
});

app.post('/api/pterodactyl/disconnect', async (req, res) => {
  const ownerUsername = getAdminUsername(req);
  const connectionId =
    typeof req.body?.connectionId === 'string' ? req.body.connectionId : undefined;
  disconnectPterodactylConnection(connectionId, ownerUsername);
  const personal = await loadAdminSandbox(ownerUsername);
  const files = await listSandboxFiles(ownerUsername);
  await appendAuditLog({
    actorType: 'admin',
    actorName: getAdminActorName(req),
    category: 'pterodactyl',
    action: `Bascule vers le panel de test personnel (@${ownerUsername})`,
    status: 'success',
  });
  res.json({
    connection: personal.connection,
    files,
  });
});

app.post('/api/pterodactyl/deploy', async (req, res) => {
  const ownerUsername = getAdminUsername(req);
  const blueprint = req.body?.blueprint as ServerBlueprint | undefined;
  const connectionId = req.body?.connectionId as string | undefined;
  const autoStart = Boolean(req.body?.autoStart ?? true);

  if (!blueprint) {
    res.status(400).json({ error: 'Aucun plan serveur fourni.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  await appendAuditLog({
    actorType: 'admin',
    actorName: getAdminActorName(req),
    category: 'pterodactyl',
    action: `Lancement déploiement Pterodactyl de "${blueprint.name}"`,
    target: `${blueprint.loader} ${blueprint.mcVersion}`,
    status: 'success',
  });

  await deployBlueprintStream({
    blueprint,
    connectionId,
    autoStart,
    ownerUsername,
    onEvent: (ev) => {
      if (ev.type === 'blueprint' && ev.blueprint) {
        void saveBlueprint(ev.blueprint).catch(() => undefined);
      }
      if (ev.type === 'complete') {
        if (blueprint.pterodactylBinding?.targetType === 'linked_panel') {
          void saveBlueprint({
            ...blueprint,
            pterodactylBinding: {
              ...blueprint.pterodactylBinding,
              lastDeployedAt: new Date().toISOString(),
            },
          }).catch(() => undefined);
        }
        void appendAuditLog({
          actorType: 'nexus',
          actorName: 'Nexus Déploiement',
          category: 'pterodactyl',
          action: `Déploiement terminé pour "${blueprint.name}"`,
          status: 'success',
        });
      } else if (ev.type === 'error') {
        void appendAuditLog({
          actorType: 'nexus',
          actorName: 'Nexus Déploiement',
          category: 'pterodactyl',
          action: `Erreur déploiement "${blueprint.name}"`,
          status: 'error',
          details: ev.error,
        });
      }
      sendSse(res, ev);
    },
  });

  res.end();
});

app.post('/api/pterodactyl/boot-verify', async (req, res) => {
  req.setTimeout(0);
  res.setTimeout(0);
  const ownerUsername = getAdminUsername(req);
  const blueprint = req.body?.blueprint as ServerBlueprint | undefined;
  const connectionId = req.body?.connectionId as string | undefined;

  if (!blueprint) {
    res.status(400).json({ error: 'Aucun plan serveur fourni.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  await verifyBootAndHealStream({
    blueprint,
    connectionId,
    ownerUsername,
    onEvent: (ev) => {
      if (ev.type === 'blueprint' && ev.blueprint) {
        void saveBlueprint(ev.blueprint).catch(() => undefined);
      }
      if (ev.type === 'complete') {
        void appendAuditLog({
          actorType: 'nexus',
          actorName: 'Nexus Auto-Réparation',
          category: 'pterodactyl',
          action: `Vérification démarrage console réussie pour "${blueprint.name}"`,
          status: 'success',
        });
      } else if (ev.type === 'error') {
        void appendAuditLog({
          actorType: 'nexus',
          actorName: 'Nexus Auto-Réparation',
          category: 'pterodactyl',
          action: `Vérification démarrage en échec pour "${blueprint.name}"`,
          status: 'error',
          details: ev.error,
        });
      }
      sendSse(res, ev);
    },
  });

  res.end();
});

app.post('/api/pterodactyl/verify', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const blueprint = req.body?.blueprint as ServerBlueprint | undefined;
    const connectionId = req.body?.connectionId as string | undefined;
    const repairMissing = Boolean(req.body?.repairMissing ?? false);
    if (!blueprint) {
      res.status(400).json({ error: 'Aucun plan serveur actif à vérifier.' });
      return;
    }
    const result = await verifyAndRepairServer({
      blueprint,
      connectionId,
      repairMissing,
      ownerUsername,
    });
    const typoRepaired = result.report.items.filter(
      (i) => i.category === 'typo' && i.status === 'repaired'
    ).length;
    const typoWarnings = result.report.items.filter(
      (i) => i.category === 'typo' && i.status === 'warning'
    ).length;
    const typoSummary =
      typoRepaired > 0
        ? ` · ${typoRepaired} faute(s) renommée(s)`
        : typoWarnings > 0
          ? ` · ${typoWarnings} faute(s) détectée(s)`
          : '';
    await appendAuditLog({
      actorType: repairMissing ? 'nexus' : 'admin',
      actorName: repairMissing
        ? 'Nexus Intégrité'
        : getAdminActorName(req),
      category: 'pterodactyl',
      action: repairMissing
        ? `Réparation manquants & fautes sur "${blueprint.name}"`
        : `Contrôle d’intégrité & analyse fichiers sur "${blueprint.name}"`,
      status: result.report.healthy ? 'success' : 'warning',
      details: `${result.report.okCount} OK · ${result.report.repairedCount} réparé(s) · ${result.report.missingCount} manquant(s)${typoSummary}`,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : "Erreur lors de la vérification d'intégrité.",
    });
  }
});

app.post('/api/pterodactyl/auto-heal', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const blueprint = req.body?.blueprint as ServerBlueprint | undefined;
    const connectionId = req.body?.connectionId as string | undefined;
    const errorLogs = String(req.body?.errorLogs ?? '');
    const autoRestart = Boolean(req.body?.autoRestart ?? false);

    if (!blueprint) {
      res.status(400).json({ error: 'Aucun plan serveur actif à réparer.' });
      return;
    }

    const result = await autoHealServer({
      blueprint,
      connectionId,
      errorLogs,
      autoRestart,
      ownerUsername,
    });
    await saveBlueprint(result.blueprint);
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus Auto-Réparation IA',
      category: 'pterodactyl',
      action: `Diagnostic & correction automatique sur "${blueprint.name}"`,
      target: result.rootCauseCategory,
      status: result.resolved ? 'success' : 'warning',
      details: result.diagnosis,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors du diagnostic et de la réparation automatique.',
    });
  }
});

app.post('/api/pterodactyl/power', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const connectionId = req.body?.connectionId as string | undefined;
    const signal = req.body?.signal as
      | 'start'
      | 'stop'
      | 'restart'
      | 'kill'
      | 'reinstall';
    if (!['start', 'stop', 'restart', 'kill', 'reinstall'].includes(signal)) {
      res.status(400).json({ error: 'Signal alimentation invalide.' });
      return;
    }
    const connection = await sendPterodactylPower(
      connectionId,
      signal,
      ownerUsername
    );
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Commande alimentation Pterodactyl : ${signal}`,
      target: connection.serverName,
      status: 'success',
    });
    res.json({ connection });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la commande Pterodactyl.',
    });
  }
});

app.get('/api/pterodactyl/files', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const connectionId = req.query.connectionId as string | undefined;
    const directory = String(req.query.directory ?? '/');
    const files = await listPterodactylFiles(
      connectionId,
      directory,
      ownerUsername
    );
    res.json({ files });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture des fichiers Pterodactyl.',
    });
  }
});

app.get('/api/pterodactyl/console/read', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const connectionId = req.query.connectionId
      ? String(req.query.connectionId)
      : 'sandbox';
    const result = await readLivePterodactylConsole({
      connectionId,
      ownerUsername,
      maxWaitMs: 3000,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de lire la console Pterodactyl en direct.',
    });
  }
});

app.get('/api/inventory', async (req, res) => {
  try {
    const currentUsername = getAdminUsername(req);
    const [projects, fivemProjects, provisionJobs] = await Promise.all([
      listBlueprints(),
      listFiveMBlueprints(),
      listProvisionJobs(),
    ]);
    const inventory = await buildFullMachineInventory({
      currentUsername,
      projects,
      fivemProjects,
      provisionJobs,
    });
    res.json({
      ...inventory,
      projects,
      fivemProjects,
    });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur chargement inventaire projets & machines.',
    });
  }
});

app.post('/api/machines', async (req, res) => {
  try {
    const machine = await addManualMachine({
      label: String(req.body?.label ?? ''),
      kind: req.body?.kind === 'vps_ssh' || req.body?.kind === 'pterodactyl_panel' || req.body?.kind === 'pterodactyl_server'
        ? req.body.kind
        : 'vps_ssh',
      hostOrUrl: String(req.body?.hostOrUrl ?? ''),
      osOrRuntime: req.body?.osOrRuntime ? String(req.body.osOrRuntime) : undefined,
      sshUser: req.body?.sshUser ? String(req.body.sshUser) : undefined,
      sshPort: req.body?.sshPort ? Number(req.body.sshPort) : undefined,
      serverId: req.body?.serverId ? String(req.body.serverId) : undefined,
      notes: req.body?.notes ? String(req.body.notes) : undefined,
    });
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'vps',
      action: `Ajout machine accessible : "${machine.label}"`,
      target: machine.hostOrUrl,
      status: 'success',
    });
    res.json({ machine });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : "Impossible d'ajouter cette machine.",
    });
  }
});

app.delete('/api/machines/:id', async (req, res) => {
  try {
    await deleteManualMachine(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'vps',
      action: 'Suppression d’une machine accessible manuelle',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de supprimer cette machine.',
    });
  }
});

app.get('/api/sandbox/personal', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const sb = await loadAdminSandbox(ownerUsername);
    const files = await listSandboxFiles(ownerUsername);
    res.json({
      summary: summarizeSandbox(sb),
      connection: sb.connection,
      files,
    });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture du panel de test personnel.',
    });
  }
});

app.post('/api/sandbox/personal/reset', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const fresh = await resetAdminSandbox(ownerUsername);
    invalidateAdminSandboxCache(ownerUsername);
    const files = await listSandboxFiles(ownerUsername);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Réinitialisation du panel de test personnel (@${fresh.username})`,
      status: 'warning',
    });
    res.json({
      summary: summarizeSandbox(fresh),
      connection: fresh.connection,
      files,
    });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de réinitialiser le panel de test personnel.',
    });
  }
});

app.post('/api/blueprints/:id/pterodactyl-link', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const projects = await listBlueprints();
    const target = projects.find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }

    const targetType =
      req.body?.targetType === 'personal_sandbox'
        ? 'personal_sandbox'
        : 'linked_panel';

    if (targetType === 'personal_sandbox') {
      await deleteProjectPteroSecret(target.id);
      const personal = await loadAdminSandbox(ownerUsername);
      const files = await listSandboxFiles(ownerUsername);
      const updated = await saveBlueprint({
        ...target,
        pterodactylBinding: {
          targetType: 'personal_sandbox',
          serverName: personal.connection.serverName,
          serverId: personal.connection.serverId,
          hasApiKey: false,
          linkedAt: new Date().toISOString(),
        },
      });
      await appendAuditLog({
        actorType: 'admin',
        actorName: getAdminActorName(req),
        category: 'pterodactyl',
        action: `Projet "${target.name}" lié au panel de test personnel`,
        target: `@${ownerUsername}`,
        status: 'success',
      });
      res.json({
        blueprint: updated,
        connection: personal.connection,
        files,
      });
      return;
    }

    const panelUrl = String(req.body?.panelUrl ?? '').trim();
    const serverId = String(req.body?.serverId ?? '').trim();
    const rawApiKey = String(req.body?.apiKey ?? '').trim();
    const existingSecret = rawApiKey
      ? null
      : await getProjectPteroSecret(target.id);
    const apiKeyToUse = rawApiKey || existingSecret?.apiKey || '';
    const urlToUse = panelUrl || existingSecret?.panelUrl || '';
    const serverIdToUse = serverId || existingSecret?.serverId || '';

    if (!urlToUse || !serverIdToUse || !apiKeyToUse) {
      res.status(400).json({
        error:
          'Renseignez l’URL du panel, l’ID serveur et la clé API Client Pterodactyl.',
      });
      return;
    }

    const connection = await connectPterodactylPanel({
      panelUrl: urlToUse,
      serverId: serverIdToUse,
      apiKey: apiKeyToUse,
    });
    const binding = await saveProjectPteroSecret({
      blueprintId: target.id,
      panelUrl: urlToUse,
      serverId: serverIdToUse,
      apiKey: apiKeyToUse,
      serverName: connection.serverName,
    });
    const updated = await saveBlueprint({
      ...target,
      pterodactylBinding: binding,
    });
    const files = await listPterodactylFiles(
      connection.connectionId,
      '/',
      ownerUsername
    ).catch(() => []);

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Liaison API Pterodactyl enregistrée sur "${target.name}"`,
      target: `${urlToUse} (${serverIdToUse})`,
      status: 'success',
    });

    res.json({ blueprint: updated, connection, files });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de lier ce panel Pterodactyl au projet.',
    });
  }
});

app.post('/api/blueprints/:id/connect-panel', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const projects = await listBlueprints();
    const target = projects.find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }

    if (
      !target.pterodactylBinding ||
      target.pterodactylBinding.targetType === 'personal_sandbox'
    ) {
      const personal = await loadAdminSandbox(ownerUsername);
      const files = await listSandboxFiles(ownerUsername);
      res.json({
        blueprint: target,
        connection: personal.connection,
        files,
      });
      return;
    }

    const creds = await getProjectPteroSecret(target.id);
    if (!creds) {
      res.status(404).json({
        error:
          'Aucune clé API Pterodactyl chiffrée trouvée pour ce projet. Enregistrez la liaison dans Projets & Machines.',
      });
      return;
    }

    const connection = await connectPterodactylPanel({
      panelUrl: creds.panelUrl,
      serverId: creds.serverId,
      apiKey: creds.apiKey,
    });
    const updated = await saveBlueprint({
      ...target,
      pterodactylBinding: {
        ...target.pterodactylBinding,
        serverName: connection.serverName,
      },
    });
    const files = await listPterodactylFiles(
      connection.connectionId,
      '/',
      ownerUsername
    ).catch(() => []);

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Connexion auto au panel lié du projet "${target.name}"`,
      target: `${creds.panelUrl} (${creds.serverId})`,
      status: 'success',
    });

    res.json({ blueprint: updated, connection, files });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de se connecter au panel Pterodactyl enregistré.',
    });
  }
});

// ==========================================
// FiveM Server Suite Routes (/api/fivem/*)
// ==========================================

app.get('/api/fivem/blueprints', async (_req, res) => {
  try {
    const blueprints = await listFiveMBlueprints();
    res.json({ blueprints });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de charger les serveurs FiveM sauvegardés.',
    });
  }
});

app.put('/api/fivem/blueprints/:id', async (req, res) => {
  try {
    const bp = req.body as FiveMBlueprint;
    if (!bp || bp.id !== req.params.id) {
      res.status(400).json({ error: 'Identifiant du projet FiveM invalide.' });
      return;
    }
    const saved = await saveFiveMBlueprint(bp);
    res.json({ blueprint: saved });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de sauvegarder le serveur FiveM.',
    });
  }
});

app.delete('/api/fivem/blueprints/:id', async (req, res) => {
  try {
    await deleteFiveMBlueprint(req.params.id);
    await deleteProjectPteroSecret(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'server',
      action: 'Suppression d’un projet serveur FiveM',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de supprimer ce serveur FiveM.',
    });
  }
});

app.post('/api/fivem/ai/analyze', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (prompt.length < 3) {
      res.status(400).json({
        error: 'Décrivez le serveur FiveM souhaité en quelques mots.',
      });
      return;
    }
    const preferredFramework = req.body?.preferredFramework as
      | FiveMFramework
      | undefined;
    const preferredGameBuild = req.body?.preferredGameBuild
      ? String(req.body.preferredGameBuild)
      : undefined;
    const result = await analyzeFiveMPrompt({
      prompt,
      preferredFramework,
      preferredGameBuild,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de l’analyse FiveM.',
    });
  }
});

app.post('/api/fivem/ai/build', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (prompt.length < 3) {
      sendSse(res, {
        type: 'error',
        error: 'Décrivez le serveur FiveM à générer.',
      });
      res.end();
      return;
    }
    const answers =
      req.body?.answers && typeof req.body.answers === 'object'
        ? (req.body.answers as Record<string, string>)
        : undefined;
    const preferredFramework = req.body?.preferredFramework as
      | FiveMFramework
      | undefined;
    const preferredGameBuild = req.body?.preferredGameBuild
      ? String(req.body.preferredGameBuild)
      : undefined;

    const blueprint = await buildFiveMServerStream({
      prompt,
      answers,
      preferredFramework,
      preferredGameBuild,
      onProgress: (ev) => sendSse(res, ev),
    });

    if (blueprint) {
      sendSse(res, { type: 'complete', blueprint });
      await appendAuditLog({
        actorType: 'nexus',
        actorName: 'Nexus IA',
        category: 'server',
        action: `Création serveur FiveM "${blueprint.name}" (${blueprint.framework.toUpperCase()} Build ${blueprint.gameBuild})`,
        target: blueprint.name,
        status: 'success',
        details: `${blueprint.resources.length} ressources · demandé par ${getAdminActorName(req)}`,
      });
    }
  } catch (err) {
    sendSse(res, {
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la génération du serveur FiveM.',
    });
  } finally {
    res.end();
  }
});

app.post('/api/fivem/ai/preset', async (req, res) => {
  try {
    const presetId = String(req.body?.presetId ?? '').trim();
    const blueprint = await buildFiveMBlueprintFromPreset({ presetId });
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus IA',
      category: 'server',
      action: `Création serveur FiveM depuis modèle "${blueprint.name}"`,
      target: blueprint.name,
      status: 'success',
      details: `${blueprint.framework.toUpperCase()} · ${blueprint.resources.length} ressources · ${getAdminActorName(req)}`,
    });
    res.json({ blueprint });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de générer ce modèle FiveM.',
    });
  }
});

app.post('/api/fivem/ai/modify', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    const instruction = String(req.body?.instruction ?? '').trim();
    if (!blueprint || !instruction) {
      res.status(400).json({
        error: 'Serveur FiveM et instruction requis.',
      });
      return;
    }
    const result = await modifyFiveMBlueprintWithAi({
      blueprint,
      instruction,
    });
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus IA',
      category: 'ai',
      action: `Modification IA sur serveur FiveM "${result.blueprint.name}"`,
      target: result.blueprint.name,
      status: 'success',
      details: result.summary,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la modification IA FiveM.',
    });
  }
});

app.get('/api/fivem/catalog/search', async (req, res) => {
  try {
    const query = String(req.query.query ?? '').trim();
    const category = req.query.category
      ? (String(req.query.category) as FiveMResourceCategory | 'all')
      : 'all';
    const framework = req.query.framework
      ? (String(req.query.framework) as FiveMFramework | 'all')
      : 'all';
    const includeGitHub = req.query.includeGitHub === 'true';

    const resources = await searchFiveMResources({
      query,
      category,
      framework,
      includeGitHub,
    });
    res.json({ resources });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de rechercher dans le catalogue FiveM.',
    });
  }
});

app.post('/api/fivem/catalog/resolve-add', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    const resource = req.body?.resource as FiveMResource | undefined;
    if (!blueprint || !resource) {
      res.status(400).json({ error: 'Blueprint FiveM et ressource requis.' });
      return;
    }

    const resolved = resolveFiveMResourceWithDependencies({
      resourceOrId: resource,
      framework: blueprint.framework,
    });
    const byKey = new Map<string, FiveMResource>();
    for (const r of blueprint.resources) {
      byKey.set(r.ensureName.toLowerCase(), r);
    }
    for (const r of resolved.addedResources) {
      byKey.set(r.ensureName.toLowerCase(), r);
    }
    const orderedResources = sortFiveMResourcesForBoot(
      Array.from(byKey.values())
    );
    const updatedFiles = generateFiveMServerFiles({
      name: blueprint.name,
      summary: blueprint.summary,
      framework: blueprint.framework,
      gameBuild: blueprint.gameBuild,
      maxPlayers: blueprint.maxPlayers,
      onesync: blueprint.onesync,
      locale: blueprint.locale,
      gamePort: blueprint.gamePort,
      txAdminPort: blueprint.txAdminPort,
      resources: orderedResources,
      artifact: blueprint.artifact,
    });

    // Preserve user custom files not regenerated automatically
    const regeneratedPaths = new Set(updatedFiles.map((f) => f.path.toLowerCase()));
    const extraFiles = blueprint.files.filter(
      (f) => !regeneratedPaths.has(f.path.toLowerCase())
    );

    const updatedBlueprint = await saveFiveMBlueprint({
      ...blueprint,
      resources: orderedResources,
      files: [...updatedFiles, ...extraFiles],
    });

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'server',
      action: `Ajout ressource FiveM "${resource.name}" (+ dépendances)`,
      target: updatedBlueprint.name,
      status: 'success',
      details: `${resolved.addedResources.map((r) => r.ensureName).join(', ')}`,
    });

    res.json({
      blueprint: updatedBlueprint,
      addedResources: resolved.addedResources,
      notes: resolved.compatibilityNotes,
    });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’ajouter cette ressource FiveM.',
    });
  }
});

app.post('/api/fivem/blueprint/rebuild-files', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    if (!blueprint) {
      res.status(400).json({ error: 'Blueprint FiveM manquant.' });
      return;
    }
    const orderedResources = sortFiveMResourcesForBoot(blueprint.resources);
    const generatedFiles = generateFiveMServerFiles({
      name: blueprint.name,
      summary: blueprint.summary,
      framework: blueprint.framework,
      gameBuild: blueprint.gameBuild,
      maxPlayers: blueprint.maxPlayers,
      onesync: blueprint.onesync,
      locale: blueprint.locale,
      gamePort: blueprint.gamePort,
      txAdminPort: blueprint.txAdminPort,
      resources: orderedResources,
      artifact: blueprint.artifact,
    });
    const regeneratedPaths = new Set(generatedFiles.map((f) => f.path.toLowerCase()));
    const customFiles = blueprint.files.filter(
      (f) => !regeneratedPaths.has(f.path.toLowerCase())
    );
    const saved = await saveFiveMBlueprint({
      ...blueprint,
      resources: orderedResources,
      files: [...generatedFiles, ...customFiles],
    });
    res.json({ blueprint: saved });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de reconstruire les fichiers FiveM.',
    });
  }
});

app.post('/api/fivem/blueprint/inspect-files', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    if (!blueprint) {
      res.status(400).json({ error: 'Blueprint FiveM manquant.' });
      return;
    }
    const result = await inspectAndRepairFiveMFiles(blueprint);
    if (result.renamedCount > 0) {
      await saveFiveMBlueprint(result.blueprint);
      await appendAuditLog({
        actorType: 'nexus',
        actorName: 'Inspecteur Nexus FiveM',
        category: 'server',
        action: `${result.renamedCount} faute(s)/fichier(s) FiveM corrigé(s) sur "${result.blueprint.name}"`,
        target: result.blueprint.name,
        status: 'success',
      });
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’inspecter les fichiers FiveM.',
    });
  }
});

app.post('/api/fivem/blueprint/resources-zip', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    if (!blueprint) {
      res.status(400).json({ error: 'Blueprint FiveM manquant.' });
      return;
    }
    const zipResult = await buildFiveMResourcesZipBuffer(blueprint);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${zipResult.filename}"`
    );
    res.setHeader(
      'X-Nexus-Included-Count',
      String(zipResult.includedCount)
    );
    res.setHeader(
      'X-Nexus-Skipped-Count',
      String(zipResult.skippedResources.length)
    );
    res.setHeader(
      'Access-Control-Expose-Headers',
      'X-Nexus-Included-Count, X-Nexus-Skipped-Count'
    );
    res.send(zipResult.buffer);
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’assembler le pack de ressources FiveM (.zip).',
    });
  }
});

app.post('/api/fivem/blueprints/:id/pterodactyl-link', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const projects = await listFiveMBlueprints();
    const target = projects.find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Serveur FiveM introuvable.' });
      return;
    }

    const targetType =
      req.body?.targetType === 'personal_sandbox'
        ? 'personal_sandbox'
        : 'linked_panel';

    if (targetType === 'personal_sandbox') {
      await deleteProjectPteroSecret(target.id);
      const personal = await loadAdminSandbox(ownerUsername);
      const files = await listSandboxFiles(ownerUsername);
      const updated = await saveFiveMBlueprint({
        ...target,
        pterodactylBinding: {
          targetType: 'personal_sandbox',
          serverName: personal.connection.serverName,
          serverId: personal.connection.serverId,
          hasApiKey: false,
          linkedAt: new Date().toISOString(),
        },
      });
      await appendAuditLog({
        actorType: 'admin',
        actorName: getAdminActorName(req),
        category: 'pterodactyl',
        action: `Projet FiveM "${target.name}" lié au panel de test personnel`,
        target: `@${ownerUsername}`,
        status: 'success',
      });
      res.json({
        blueprint: updated,
        connection: personal.connection,
        files,
      });
      return;
    }

    const panelUrl = String(req.body?.panelUrl ?? '').trim();
    const serverId = String(req.body?.serverId ?? '').trim();
    const rawApiKey = String(req.body?.apiKey ?? '').trim();
    const existingSecret = rawApiKey
      ? null
      : await getProjectPteroSecret(target.id);
    const apiKeyToUse = rawApiKey || existingSecret?.apiKey || '';
    const urlToUse = panelUrl || existingSecret?.panelUrl || '';
    const serverIdToUse = serverId || existingSecret?.serverId || '';

    if (!urlToUse || !serverIdToUse || !apiKeyToUse) {
      res.status(400).json({
        error:
          'Renseignez l’URL du panel, l’ID serveur et la clé API Client Pterodactyl.',
      });
      return;
    }

    const connection = await connectPterodactylPanel({
      panelUrl: urlToUse,
      serverId: serverIdToUse,
      apiKey: apiKeyToUse,
    });
    const binding = await saveProjectPteroSecret({
      blueprintId: target.id,
      panelUrl: urlToUse,
      serverId: serverIdToUse,
      apiKey: apiKeyToUse,
      serverName: connection.serverName,
    });
    const updated = await saveFiveMBlueprint({
      ...target,
      pterodactylBinding: binding,
    });
    const files = await listPterodactylFiles(
      connection.connectionId,
      '/',
      ownerUsername
    ).catch(() => []);

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Liaison API Pterodactyl enregistrée sur FiveM "${target.name}"`,
      target: `${urlToUse} (${serverIdToUse})`,
      status: 'success',
    });

    res.json({ blueprint: updated, connection, files });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de lier ce panel Pterodactyl au serveur FiveM.',
    });
  }
});

app.post('/api/fivem/blueprints/:id/connect-panel', async (req, res) => {
  try {
    const ownerUsername = getAdminUsername(req);
    const projects = await listFiveMBlueprints();
    const target = projects.find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Serveur FiveM introuvable.' });
      return;
    }

    if (
      !target.pterodactylBinding ||
      target.pterodactylBinding.targetType === 'personal_sandbox'
    ) {
      const personal = await loadAdminSandbox(ownerUsername);
      const files = await listSandboxFiles(ownerUsername);
      res.json({
        blueprint: target,
        connection: personal.connection,
        files,
      });
      return;
    }

    const creds = await getProjectPteroSecret(target.id);
    if (!creds) {
      res.status(404).json({
        error:
          'Aucune clé API Pterodactyl chiffrée trouvée pour ce projet FiveM.',
      });
      return;
    }

    const connection = await connectPterodactylPanel({
      panelUrl: creds.panelUrl,
      serverId: creds.serverId,
      apiKey: creds.apiKey,
    });
    const updated = await saveFiveMBlueprint({
      ...target,
      pterodactylBinding: {
        ...target.pterodactylBinding,
        serverName: connection.serverName,
      },
    });
    const files = await listPterodactylFiles(
      connection.connectionId,
      '/',
      ownerUsername
    ).catch(() => []);

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Connexion auto au panel lié du projet FiveM "${target.name}"`,
      target: `${creds.panelUrl} (${creds.serverId})`,
      status: 'success',
    });

    res.json({ blueprint: updated, connection, files });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de se connecter au panel Pterodactyl enregistré.',
    });
  }
});

app.post('/api/fivem/pterodactyl/deploy', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    if (!blueprint) {
      sendSse(res, { type: 'error', error: 'Blueprint FiveM manquant.' });
      res.end();
      return;
    }
    const connectionId = req.body?.connectionId
      ? String(req.body.connectionId)
      : 'sandbox';
    const autoStart = req.body?.autoStart !== false;
    const ownerUsername = getAdminUsername(req);

    await deployFiveMBlueprintStream({
      blueprint,
      connectionId,
      autoStart,
      ownerUsername,
      onEvent: (ev) => sendSse(res, ev),
    });

    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'pterodactyl',
      action: `Déploiement FiveM "${blueprint.name}" sur ${connectionId === 'sandbox' ? 'panel de test' : 'Pterodactyl'}`,
      target: blueprint.name,
      status: 'success',
    });
  } catch (err) {
    sendSse(res, {
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors du déploiement FiveM.',
    });
  } finally {
    res.end();
  }
});

app.post('/api/fivem/pterodactyl/verify', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    if (!blueprint) {
      res.status(400).json({ error: 'Blueprint FiveM manquant.' });
      return;
    }
    const connectionId = req.body?.connectionId
      ? String(req.body.connectionId)
      : 'sandbox';
    const repairMissing = Boolean(req.body?.repairMissing);
    const ownerUsername = getAdminUsername(req);

    let workingBlueprint = blueprint;
    if (repairMissing) {
      const inspected = await inspectAndRepairFiveMFiles(blueprint);
      workingBlueprint = inspected.blueprint;
      await saveFiveMBlueprint(workingBlueprint);
    }

    const report = verifyFiveMBlueprintIntegrity(workingBlueprint);
    const snapshot = await readFiveMServerFilesSnapshot(
      connectionId,
      ownerUsername
    );

    res.json({
      blueprint: workingBlueprint,
      report,
      files: snapshot.files,
      connection: snapshot.connection,
    });
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de vérifier l’intégrité du serveur FiveM.',
    });
  }
});

app.post('/api/fivem/pterodactyl/auto-heal', async (req, res) => {
  try {
    const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
    if (!blueprint) {
      res.status(400).json({ error: 'Blueprint FiveM manquant.' });
      return;
    }
    const rawErrorLogs = String(req.body?.errorLogs ?? '');
    const connectionId = req.body?.connectionId
      ? String(req.body.connectionId)
      : 'sandbox';
    const autoRestart = Boolean(req.body?.autoRestart);
    const ownerUsername = getAdminUsername(req);

    let effectiveErrorLogs = rawErrorLogs.trim();
    if (effectiveErrorLogs.length < 10) {
      const liveConsole = await readLivePterodactylConsole({
        connectionId,
        ownerUsername,
        maxWaitMs: 2600,
      }).catch(() => null);
      if (liveConsole && liveConsole.lines.length > 0) {
        effectiveErrorLogs = liveConsole.lines.slice(-80).join('\n');
      }
    }

    const snapshot = await readFiveMServerFilesSnapshot(
      connectionId,
      ownerUsername
    );
    const report = await diagnoseAndHealFiveMServer({
      blueprint,
      errorLog: effectiveErrorLogs,
      remoteFiles: snapshot.files,
      connection: snapshot.connection,
      autoRestart,
    });

    if (autoRestart && connectionId !== 'sandbox') {
      await sendPterodactylPower(connectionId, 'restart', ownerUsername).catch(
        () => undefined
      );
    }

    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus Auto-Heal FiveM',
      category: 'pterodactyl',
      action: `Diagnostic & auto-réparation FiveM "${report.blueprint.name}"`,
      target: report.blueprint.name,
      status: report.resolved ? 'success' : 'warning',
      details: report.diagnosis,
    });

    res.json(report);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de l’auto-réparation FiveM.',
    });
  }
});

app.post('/api/fivem/pterodactyl/boot-verify', async (req, res) => {
  req.setTimeout(0);
  res.setTimeout(0);
  const ownerUsername = getAdminUsername(req);
  const blueprint = req.body?.blueprint as FiveMBlueprint | undefined;
  const connectionId = req.body?.connectionId
    ? String(req.body.connectionId)
    : 'sandbox';

  if (!blueprint) {
    res.status(400).json({ error: 'Blueprint FiveM manquant.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  await verifyFiveMBootAndHealStream({
    blueprint,
    connectionId,
    ownerUsername,
    onEvent: (ev) => {
      if (ev.type === 'blueprint' && ev.fivemBlueprint) {
        void saveFiveMBlueprint(ev.fivemBlueprint).catch(() => undefined);
      }
      if (ev.type === 'complete') {
        void appendAuditLog({
          actorType: 'nexus',
          actorName: 'Nexus Auto-Heal FiveM',
          category: 'pterodactyl',
          action: `Vérification & auto-réparation FXServer terminée pour "${blueprint.name}"`,
          status: 'success',
        });
      } else if (ev.type === 'error') {
        void appendAuditLog({
          actorType: 'nexus',
          actorName: 'Nexus Auto-Heal FiveM',
          category: 'pterodactyl',
          action: `Vérification FXServer en échec pour "${blueprint.name}"`,
          status: 'error',
          details: ev.error,
        });
      }
      sendSse(res, ev);
    },
  });

  res.end();
});

app.get('/api/error-memory', async (req, res) => {
  try {
    const domain = req.query.domain
      ? (String(req.query.domain) as 'vps_ptero' | 'minecraft' | 'fivem')
      : undefined;
    const solutions = await listLearnedSolutions(domain);
    res.json({ solutions });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture mémoire des erreurs apprises.',
    });
  }
});

app.delete('/api/error-memory/:id', async (req, res) => {
  try {
    await deleteLearnedSolution(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'system',
      action: 'Suppression d’une solution apprise de la mémoire Nexus',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur suppression solution mémoire.',
    });
  }
});

app.get('/api/pterodactyl/provision/jobs', async (_req, res) => {
  try {
    const jobs = await listProvisionJobs();
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture des installations VPS.',
    });
  }
});

app.delete('/api/pterodactyl/provision/jobs/:id', async (req, res) => {
  try {
    await deleteProvisionJob(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'vps',
      action: 'Suppression d’un historique d’installation VPS',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur suppression installation VPS.',
    });
  }
});

app.post('/api/pterodactyl/provision/jobs/:id/kill', async (req, res) => {
  try {
    const result = cancelVpsProvisioning(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'vps',
      action: result.cancelled
        ? 'Arrêt manuel (Kill) de l’installation VPS en cours'
        : 'Tentative d’arrêt (Kill) d’une installation VPS inactive',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: result.cancelled, message: result.message });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de l’arrêt de l’installation VPS.',
    });
  }
});

app.get('/api/pterodactyl/provision/webhook-info', (_req, res) => {
  res.json(getWebhookKeyStatus());
});

app.post('/api/pterodactyl/provision/run', async (req, res) => {
  req.setTimeout(0);
  res.setTimeout(0);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const job = await runVpsProvisioning({
      rawRequest: (req.body ?? {}) as Record<string, unknown>,
      onEvent: (ev) => sendSse(res, ev),
    });
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus Provisioning VPS',
      category: 'vps',
      action: `Provisioning Pterodactyl sur ${job.ipAddress} (${job.executionMode})`,
      target: job.vpsLabel,
      status: job.status === 'completed' ? 'success' : 'error',
      details: `Demandé par ${getAdminActorName(req)} · OS : ${job.machineType}`,
    });
  } catch (err) {
    await appendAuditLog({
      actorType: 'nexus',
      actorName: 'Nexus Provisioning VPS',
      category: 'vps',
      action: 'Échec provisioning VPS Pterodactyl',
      status: 'error',
      details: err instanceof Error ? err.message : undefined,
    });
    sendSse(res, {
      type: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors du provisioning VPS Pterodactyl.',
    });
  } finally {
    res.end();
  }
});

// Admin Gateway Management API (protected by requireAdminAuth)
app.get('/api/gateway/integrations', async (_req, res) => {
  try {
    const integrations = await listIntegrations();
    res.json({ integrations });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture des connexions API.',
    });
  }
});

app.post('/api/gateway/integrations', async (req, res) => {
  try {
    const name = String(req.body?.name ?? '');
    const allowedOrigin = String(req.body?.allowedOrigin ?? '');
    const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : [];
    const created = await createIntegration({ name, allowedOrigin, scopes });
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'gateway',
      action: `Création clé API domaine "${created.integration.name}"`,
      target: created.integration.allowedOrigin,
      status: 'success',
      details: `Permissions : ${created.integration.scopes.join(', ')}`,
    });
    res.json(created);
  } catch (err) {
    res.status(400).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de créer cette connexion API.',
    });
  }
});

app.delete('/api/gateway/integrations/:id', async (req, res) => {
  try {
    await revokeIntegration(req.params.id);
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'gateway',
      action: 'Révocation d’une clé API entreprise',
      target: req.params.id,
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de révoquer cette clé API.',
    });
  }
});

app.get('/api/gateway/events', async (_req, res) => {
  try {
    const events = await listGatewayEvents();
    res.json({ events });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lecture du journal des requêtes.',
    });
  }
});

app.delete('/api/gateway/events', async (req, res) => {
  try {
    await clearGatewayEvents();
    await appendAuditLog({
      actorType: 'admin',
      actorName: getAdminActorName(req),
      category: 'gateway',
      action: 'Effacement du journal de la passerelle API',
      status: 'warning',
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de vider le journal des requêtes.',
    });
  }
});

// Unified Enterprise Nexus API v1 for connected company websites, VPS nodes, and future services
app.get('/api/nexus/v1/capabilities', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
  });
  if (!auth.authorized) {
    res.status(401).json({ error: 'Clé API Nexus invalide ou manquante.' });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;
  res.json({
    ok: true,
    service: 'Nexus',
    integrationName: auth.integrationName,
    endpoints: [
      {
        method: 'POST',
        path: '/api/nexus/v1/help',
        scope: 'support:assist',
        description:
          'Envoyer un problème, log ou demande d’assistance à Nexus pour recevoir un diagnostic et des correctifs.',
      },
      {
        method: 'POST',
        path: '/api/nexus/v1/vps/install',
        scope: 'vps:provision',
        description:
          'Déclencher l’installation automatique de Pterodactyl sur un VPS client et recevoir ses accès.',
      },
      {
        method: 'POST',
        path: '/api/nexus/v1/servers/create',
        scope: 'servers:manage',
        description:
          'Concevoir automatiquement un serveur Minecraft compatible ou proposer un modpack Modrinth.',
      },
      {
        method: 'POST',
        path: '/api/nexus/v1/events',
        scope: 'events:write',
        description:
          'Transmettre un événement ou une télémétrie métier depuis le site ou un VPS vers Nexus.',
      },
      {
        method: 'POST',
        path: '/api/nexus/v1/telemetry',
        scope: 'events:write',
        description:
          'Envoyer les métriques commerciales (clients, revenus, tickets) et l’état temps réel des serveurs/VPS.',
      },
      {
        method: 'POST',
        path: '/api/nexus/v1/tickets',
        scope: 'support:assist',
        description:
          'Créer un ticket service client depuis votre site web et déclencher le triage IA Nexus.',
      },
      {
        method: 'POST',
        path: '/api/nexus/v1/stacks/install',
        scope: 'vps:provision',
        description:
          'Installer automatiquement Docker, Nginx+SSL, MariaDB, PostgreSQL, Firewall, Sonde Télémétrie, Node.js ou Java sur un VPS.',
      },
    ],
  });
});

app.post('/api/nexus/v1/help', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'support:assist',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error:
        'Clé API invalide ou permission support:assist manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;
  try {
    const sourceDomain =
      String(req.body?.sourceDomain ?? '').trim() ||
      (req.headers.origin as string | undefined) ||
      auth.allowedOrigin ||
      'externe';
    const result = await handleGatewayHelpRequest({
      integrationName: auth.integrationName,
      sourceDomain,
      summary: String(req.body?.summary ?? ''),
      errorLogs: req.body?.errorLogs ? String(req.body.errorLogs) : undefined,
      context:
        req.body?.context && typeof req.body.context === 'object'
          ? (req.body.context as Record<string, unknown>)
          : undefined,
    });
    await appendAuditLog({
      actorType: 'api',
      actorName: auth.integrationName,
      category: 'gateway',
      action: `Demande d’aide API traitée depuis ${sourceDomain}`,
      target: sourceDomain,
      status: result.aiUnavailable ? 'warning' : 'success',
      details: String(req.body?.summary ?? '').slice(0, 140),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors du traitement de la demande d’aide Nexus.',
    });
  }
});

app.post('/api/nexus/v1/vps/install', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'vps:provision',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error: 'Clé API invalide ou permission vps:provision manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;

  const sourceDomain =
    String(req.body?.sourceDomain ?? '').trim() ||
    (req.headers.origin as string | undefined) ||
    auth.allowedOrigin ||
    'externe';

  try {
    const job = await runVpsProvisioning({
      rawRequest: (req.body ?? {}) as Record<string, unknown>,
    });
    await recordGatewayEvent({
      integrationName: auth.integrationName,
      sourceDomain,
      eventType: 'vps_install',
      summary: `Provisioning Pterodactyl sur ${job.ipAddress} (${job.machineType})`,
      status: job.status === 'completed' ? 'resolved' : 'failed',
      responseSummary: job.clientCredentials
        ? `Panel prêt sur ${job.clientCredentials.panelUrl} pour ${job.clientCredentials.username}.`
        : job.errorMessage,
    });
    await appendAuditLog({
      actorType: 'api',
      actorName: auth.integrationName,
      category: 'vps',
      action: `Installation VPS Pterodactyl via API (${job.ipAddress})`,
      target: sourceDomain,
      status: job.status === 'completed' ? 'success' : 'error',
      details: `OS : ${job.machineType} · Scope : ${job.installScope}`,
    });
    res.json({
      ok: job.status === 'completed',
      jobId: job.id,
      status: job.status,
      vpsLabel: job.vpsLabel,
      ipAddress: job.ipAddress,
      machineType: job.machineType,
      clientCredentials: job.clientCredentials,
      installScript: job.installScript,
    });
  } catch (err) {
    await recordGatewayEvent({
      integrationName: auth.integrationName,
      sourceDomain,
      eventType: 'vps_install',
      summary: 'Échec provisioning VPS Pterodactyl',
      status: 'failed',
      responseSummary:
        err instanceof Error ? err.message : 'Erreur inconnue',
    }).catch(() => undefined);
    res.status(400).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Échec de l’installation automatique Pterodactyl.',
    });
  }
});

app.post('/api/nexus/v1/servers/create', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'servers:manage',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error: 'Clé API invalide ou permission servers:manage manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;

  const prompt = String(req.body?.prompt ?? '').trim();
  if (prompt.length < 3) {
    res.status(400).json({
      error: 'Indiquez une description de serveur (prompt) valide.',
    });
    return;
  }
  const sourceDomain =
    String(req.body?.sourceDomain ?? '').trim() ||
    (req.headers.origin as string | undefined) ||
    auth.allowedOrigin ||
    'externe';

  const preferredLoaderRaw = String(req.body?.preferredLoader ?? '').trim();
  const preferredLoader = (
    ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'vanilla'].includes(
      preferredLoaderRaw
    )
      ? preferredLoaderRaw
      : undefined
  ) as MinecraftLoader | undefined;
  const preferredMcVersion =
    String(req.body?.preferredMcVersion ?? '').trim() || undefined;

  try {
    const blueprint = await buildServerBlueprintStream({
      prompt,
      preferredLoader,
      preferredMcVersion,
      onEvent: () => undefined,
    });
    await saveBlueprint(blueprint);
    await recordGatewayEvent({
      integrationName: auth.integrationName,
      sourceDomain,
      eventType: 'server_create',
      summary: `Création serveur "${blueprint.name}" (${blueprint.loader} ${blueprint.mcVersion})`,
      status: 'resolved',
      responseSummary: `${blueprint.packages.length} paquets et ${blueprint.files.length} fichiers prêts.`,
    });
    await appendAuditLog({
      actorType: 'api',
      actorName: auth.integrationName,
      category: 'server',
      action: `Création serveur Minecraft via API : "${blueprint.name}"`,
      target: sourceDomain,
      status: 'success',
    });
    res.json({ ok: true, blueprint });
  } catch (err) {
    if (err instanceof AiUnavailableFallbackError) {
      await recordGatewayEvent({
        integrationName: auth.integrationName,
        sourceDomain,
        eventType: 'server_create',
        summary: `Demande serveur "${prompt.slice(0, 80)}" (bascule Modrinth)`,
        status: 'pending',
        responseSummary: err.fallbackMessage,
      }).catch(() => undefined);
      res.json({
        ok: true,
        aiUnavailable: true,
        message: err.fallbackMessage,
        fallbackModpacks: err.fallbackModpacks,
      });
      return;
    }
    res.status(500).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Erreur lors de la création du serveur.',
    });
  }
});

app.post('/api/nexus/v1/events', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'events:write',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error: 'Clé API invalide ou permission events:write manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;

  const summary = String(req.body?.summary ?? '').trim();
  if (summary.length < 2) {
    res.status(400).json({ error: 'Champ summary requis.' });
    return;
  }
  const sourceDomain =
    String(req.body?.sourceDomain ?? '').trim() ||
    (req.headers.origin as string | undefined) ||
    auth.allowedOrigin ||
    'externe';

  const statusRaw = String(req.body?.status ?? 'resolved');
  const status = (
    ['resolved', 'pending', 'failed'].includes(statusRaw)
      ? statusRaw
      : 'resolved'
  ) as 'resolved' | 'pending' | 'failed';

  const event = await recordGatewayEvent({
    integrationName: auth.integrationName,
    sourceDomain,
    eventType: 'telemetry',
    summary: summary.slice(0, 200),
    status,
    responseSummary: req.body?.details
      ? String(req.body.details).slice(0, 1000)
      : undefined,
  });
  await appendAuditLog({
    actorType: 'api',
    actorName: auth.integrationName,
    category: 'gateway',
    action: `Événement reçu depuis ${sourceDomain}`,
    target: sourceDomain,
    status: status === 'failed' ? 'error' : status === 'pending' ? 'warning' : 'success',
    details: summary.slice(0, 160),
  });
  res.json({ ok: true, event });
});

app.post('/api/nexus/v1/telemetry', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'events:write',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error: 'Clé API invalide ou permission events:write manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;

  const sourceDomain =
    String(req.body?.sourceDomain ?? '').trim() ||
    (req.headers.origin as string | undefined) ||
    auth.allowedOrigin ||
    'externe';

  try {
    const store = await upsertEnterpriseTelemetry({
      rawPayload: (req.body ?? {}) as Record<string, unknown>,
      sourceName: auth.integrationName || sourceDomain,
    });
    await recordGatewayEvent({
      integrationName: auth.integrationName,
      sourceDomain,
      eventType: 'telemetry',
      summary: `Télémétrie entreprise reçue (${store.nodes.length} nœuds actifs)`,
      status: 'resolved',
      responseSummary: store.business.monthlyRevenue !== undefined
        ? `Clients : ${store.business.activeClients ?? '-'} · Revenus : ${store.business.monthlyRevenue} ${store.business.currency}`
        : `${store.nodes.length} nœuds mis à jour`,
    });
    await appendAuditLog({
      actorType: 'api',
      actorName: auth.integrationName,
      category: 'gateway',
      action: `Télémétrie entreprise ingérée depuis ${sourceDomain}`,
      target: sourceDomain,
      status: 'success',
      details: `${store.nodes.length} nœuds suivis`,
    });
    res.json({
      ok: true,
      ingestCount: store.ingestCount,
      nodesCount: store.nodes.length,
      lastIngestedAt: store.lastIngestedAt,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer la télémétrie entreprise.',
    });
  }
});

app.post('/api/nexus/v1/tickets', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'support:assist',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error: 'Clé API invalide ou permission support:assist manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;

  const sourceDomain =
    String(req.body?.sourceDomain ?? '').trim() ||
    (req.headers.origin as string | undefined) ||
    auth.allowedOrigin ||
    'externe';

  try {
    let ticket = await createSupportTicket({
      clientName: String(req.body?.clientName ?? ''),
      clientEmail: String(req.body?.clientEmail ?? ''),
      domainSource: sourceDomain,
      serviceRef: req.body?.serviceRef ? String(req.body.serviceRef) : undefined,
      subject: String(req.body?.subject ?? ''),
      message: String(req.body?.message ?? ''),
      category: req.body?.category ? String(req.body.category) : undefined,
      priority: req.body?.priority ? String(req.body.priority) : undefined,
    });

    if (req.body?.autoTriage !== false) {
      ticket = await triageTicketWithNexusAi(ticket.id);
    }

    await recordGatewayEvent({
      integrationName: auth.integrationName,
      sourceDomain,
      eventType: 'help_request',
      summary: `Ticket SAV ${ticket.ticketNumber} reçu (${ticket.subject})`,
      status: 'resolved',
      responseSummary: ticket.aiTriage?.detectedCause || 'Ticket enregistré dans Nexus SAV.',
    });
    await appendAuditLog({
      actorType: 'api',
      actorName: auth.integrationName,
      category: 'gateway',
      action: `Ticket SAV ${ticket.ticketNumber} créé depuis ${sourceDomain}`,
      target: ticket.ticketNumber,
      status: 'success',
    });

    res.json({ ok: true, ticket });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de créer le ticket client.',
    });
  }
});

app.post('/api/nexus/v1/stacks/install', async (req, res) => {
  const auth = await verifyGatewayAuthorization({
    authHeader: req.headers.authorization,
    requiredScope: 'vps:provision',
  });
  if (!auth.authorized) {
    res.status(401).json({
      error: 'Clé API invalide ou permission vps:provision manquante.',
    });
    return;
  }
  if (!enforceIntegrationOriginBinding(req, res, auth.allowedOrigin)) return;

  const sourceDomain =
    String(req.body?.sourceDomain ?? '').trim() ||
    (req.headers.origin as string | undefined) ||
    auth.allowedOrigin ||
    'externe';

  try {
    const job = await runStackInstallation({
      rawRequest: (req.body ?? {}) as Record<string, unknown>,
    });
    await recordGatewayEvent({
      integrationName: auth.integrationName,
      sourceDomain,
      eventType: 'vps_install',
      summary: `Auto-Install Stacks sur ${job.ipAddress} (${job.stacks.join(', ')})`,
      status: job.status === 'completed' ? 'resolved' : 'failed',
      responseSummary: job.summaryNote,
    });
    await appendAuditLog({
      actorType: 'api',
      actorName: auth.integrationName,
      category: 'vps',
      action: `Auto-installation multi-stacks via API (${job.ipAddress})`,
      target: sourceDomain,
      status: job.status === 'completed' ? 'success' : 'error',
      details: job.summaryNote,
    });
    res.json({ ok: true, job });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Échec du déploiement multi-stacks.',
    });
  }
});

// Authenticated API endpoint for external VPS stores / billing panels
app.post('/api/webhook/pterodactyl/install', async (req, res) => {
  const envOk = verifyWebhookAuthorization(req.headers.authorization);
  const gatewayAuth = envOk
    ? {
        authorized: true,
        integrationName: 'Webhook Billing VPS',
        allowedOrigin: (req.headers.origin as string | undefined) || 'webhook',
      }
    : await verifyGatewayAuthorization({
        authHeader: req.headers.authorization,
        requiredScope: 'vps:provision',
      });

  if (!gatewayAuth.authorized) {
    res.status(401).json({
      error:
        'Non autorisé. Fournissez une clé API Nexus valide (permission vps:provision) ou NEXUS_PROVISION_API_KEY.',
    });
    return;
  }

  try {
    const job = await runVpsProvisioning({
      rawRequest: (req.body ?? {}) as Record<string, unknown>,
    });
    await recordGatewayEvent({
      integrationName: gatewayAuth.integrationName,
      sourceDomain:
        (req.headers.origin as string | undefined) ||
        gatewayAuth.allowedOrigin ||
        'webhook',
      eventType: 'vps_install',
      summary: `Webhook VPS ${job.ipAddress} (${job.machineType})`,
      status: job.status === 'completed' ? 'resolved' : 'failed',
      responseSummary: job.clientCredentials
        ? `Accès générés pour ${job.clientCredentials.username} sur ${job.clientCredentials.panelUrl}`
        : job.errorMessage,
    }).catch(() => undefined);
    await appendAuditLog({
      actorType: 'api',
      actorName: gatewayAuth.integrationName,
      category: 'vps',
      action: `Webhook installation VPS (${job.ipAddress})`,
      target: job.vpsLabel,
      status: job.status === 'completed' ? 'success' : 'error',
    });

    res.json({
      ok: true,
      jobId: job.id,
      status: job.status,
      vpsLabel: job.vpsLabel,
      ipAddress: job.ipAddress,
      machineType: job.machineType,
      clientCredentials: job.clientCredentials,
      installScript: job.installScript,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Échec de la requête d’installation automatique Pterodactyl.',
    });
  }
});

app.get('/api/webhook/pterodactyl/install/:id', async (req, res) => {
  const envOk = verifyWebhookAuthorization(req.headers.authorization);
  const gatewayAuth = envOk
    ? { authorized: true }
    : await verifyGatewayAuthorization({
        authHeader: req.headers.authorization,
        requiredScope: 'vps:provision',
      });

  if (!gatewayAuth.authorized) {
    res.status(401).json({ error: 'Non autorisé.' });
    return;
  }
  const jobs = await listProvisionJobs();
  const job = jobs.find((j) => j.id === req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Installation VPS introuvable.' });
    return;
  }
  res.json({
    ok: job.status === 'completed',
    jobId: job.id,
    status: job.status,
    clientCredentials: job.clientCredentials,
    errorMessage: job.errorMessage,
  });
});

async function startServer(): Promise<void> {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Point d’accès API Nexus introuvable.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (req.path.startsWith('/api')) {
        if (err instanceof SyntaxError && 'body' in err) {
          res.status(400).json({ error: 'Corps JSON de requête invalide.' });
          return;
        }
        res.status(500).json({ error: 'Erreur interne sécurisée du serveur Nexus.' });
        return;
      }
      next(err);
    }
  );

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Nexus prêt sur http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Erreur démarrage serveur:', err);
  process.exit(1);
});
