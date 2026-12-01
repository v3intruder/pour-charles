export type MinecraftLoader =
  | 'fabric'
  | 'neoforge'
  | 'forge'
  | 'paper'
  | 'purpur'
  | 'vanilla';

export type ProjectCategory = 'mod' | 'modpack' | 'plugin' | 'datapack';

export type PackageSide =
  | 'server_and_client'
  | 'server_only'
  | 'client_only'
  | 'unknown';

export type InstallRole = 'primary' | 'dependency' | 'optimization' | 'map' | 'modpack';

export interface ModrinthPackage {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  iconUrl: string | null;
  projectType: ProjectCategory;
  side: PackageSide;
  clientSide: string;
  serverSide: string;
  downloads: number;
  versionId: string;
  versionNumber: string;
  filename: string;
  downloadUrl: string;
  fileSizeBytes: number;
  sha1?: string;
  targetDirectory: string;
  installRole: InstallRole;
  reason: string;
  dependencies: string[];
  modrinthUrl: string;
}

export interface ServerInspiration {
  name: string;
  sourceType: 'modrinth_modpack' | 'community_server';
  url: string;
  summary: string;
  keyTakeaways: string[];
  iconUrl?: string | null;
}

export interface ClarifyingQuestion {
  id: string;
  question: string;
  options: { label: string; value: string }[];
}

export interface FallbackModpackSuggestion {
  projectId: string;
  slug: string;
  title: string;
  description: string;
  iconUrl: string | null;
  downloads: number;
  projectType: ProjectCategory;
  modrinthUrl: string;
  latestMcVersion: string;
  recommendedLoader: MinecraftLoader;
  loaders: string[];
}

export interface AnalyzePromptResponse {
  needsClarification: boolean;
  detectedIntent: string;
  suggestedMcVersion: string;
  suggestedLoader: MinecraftLoader;
  questions: ClarifyingQuestion[];
  aiUnavailable?: boolean;
  fallbackMessage?: string;
  fallbackModpacks?: FallbackModpackSuggestion[];
}

export interface ServerFileEntry {
  path: string;
  content: string;
  description: string;
  language: 'properties' | 'yaml' | 'json' | 'bash' | 'markdown' | 'text';
}

export interface ClientChecklistItem {
  title: string;
  detail: string;
  url?: string;
  required: boolean;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ServerJarInfo {
  loader: MinecraftLoader;
  mcVersion: string;
  filename: string;
  downloadUrl: string;
  installerUrl?: string;
  installerFilename?: string;
  sourceName: string;
  buildOrVersion: string;
  requiresInstallerStep: boolean;
  notes: string;
}

export interface ServerBlueprint {
  id: string;
  name: string;
  createdAt: string;
  prompt: string;
  summary: string;
  mcVersion: string;
  loader: MinecraftLoader;
  loaderVersion: string;
  javaVersion: number;
  recommendedRamMb: number;
  maxPlayers: number;
  pterodactylEggPreset: string;
  serverJar?: ServerJarInfo;
  inspirations: ServerInspiration[];
  packages: ModrinthPackage[];
  clientOnlyPackages: ModrinthPackage[];
  clientChecklist: ClientChecklistItem[];
  startupVariables: Record<string, string>;
  files: ServerFileEntry[];
  groundingSources: GroundingSource[];
  compatibilityNotes?: string[];
  pterodactylBinding?: ProjectPterodactylBinding;
}

export interface ProjectPterodactylBinding {
  targetType: 'personal_sandbox' | 'linked_panel';
  panelUrl?: string;
  serverId?: string;
  serverName?: string;
  keyHint?: string;
  hasApiKey: boolean;
  linkedAt?: string;
  lastDeployedAt?: string;
}

export interface IntegrityCheckItem {
  path: string;
  label: string;
  category: 'jar' | 'config' | 'package' | 'directory' | 'runtime' | 'typo';
  status: 'ok' | 'missing' | 'repaired' | 'warning';
  detail: string;
}

export interface IntegrityReport {
  checkedAt: string;
  healthy: boolean;
  totalChecked: number;
  okCount: number;
  missingCount: number;
  repairedCount: number;
  items: IntegrityCheckItem[];
}

export interface AiModifyResult {
  summary: string;
  changes: string[];
  blueprint: ServerBlueprint;
}

export interface PterodactylConnectionState {
  mode: 'sandbox' | 'live';
  connected: boolean;
  connectionId?: string;
  panelUrl?: string;
  serverId?: string;
  serverName: string;
  powerState: 'offline' | 'starting' | 'running' | 'stopping' | 'installing';
  allocation: string;
  memoryLimitMb: number;
  diskLimitMb: number;
  cpuLimitPct: number;
  dockerImage?: string;
  availableDockerImages?: string[];
  startupCommand?: string;
  eggJarFilename?: string;
  envConfigured?: boolean;
}

export interface DeployStepLog {
  id: string;
  step: string;
  status: 'pending' | 'running' | 'completed' | 'warning' | 'error';
  detail: string;
  timestamp: string;
}

export interface VirtualFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  isFile: boolean;
  modifiedAt: string;
  source?: string;
}

export interface ResearchProgressEvent {
  type: 'progress' | 'complete' | 'ai_fallback' | 'error';
  phase?:
    | 'intent'
    | 'inspirations'
    | 'modrinth'
    | 'dependencies'
    | 'files'
    | 'done';
  message?: string;
  detail?: string;
  blueprint?: ServerBlueprint;
  fallbackModpacks?: FallbackModpackSuggestion[];
  error?: string;
}

export interface DeployProgressEvent {
  type: 'step' | 'console' | 'state' | 'blueprint' | 'complete' | 'error';
  step?: DeployStepLog;
  consoleLine?: string;
  connectionState?: PterodactylConnectionState;
  blueprint?: ServerBlueprint;
  fivemBlueprint?: FiveMBlueprint;
  virtualFiles?: VirtualFileInfo[];
  error?: string;
}

export interface ServerHealReport {
  diagnosis: string;
  copiedError?: string;
  rootCauseCategory:
    | 'missing_jar'
    | 'java_version'
    | 'mod_dependency'
    | 'config_error'
    | 'eula_missing'
    | 'port_or_memory'
    | 'healthy'
    | 'other';
  actionsTaken: string[];
  internetSources?: GroundingSource[];
  learnedFromMemory?: boolean;
  learnedSolutionId?: string;
  resolved: boolean;
  restarted: boolean;
  blueprint: ServerBlueprint;
  integrityReport: IntegrityReport;
  files: VirtualFileInfo[];
  connection?: PterodactylConnectionState;
}

export type WorkspaceTab =
  | 'hub'
  | 'stats'
  | 'support'
  | 'completeness'
  | 'inventory'
  | 'architect'
  | 'catalog'
  | 'files'
  | 'console'
  | 'fivem-architect'
  | 'fivem-catalog'
  | 'fivem-files'
  | 'fivem-console'
  | 'assistant'
  | 'modules'
  | 'ptero-provision'
  | 'api-gateway'
  | 'account'
  | 'audit-logs'
  | 'capabilities';

export type ControlModuleCategory =
  | 'minecraft'
  | 'fivem'
  | 'infrastructure'
  | 'assistant'
  | 'system';

export type AiAssistantTaskMode =
  | 'config'
  | 'diagnostic'
  | 'commands'
  | 'custom';

export interface AiAssistantArtifact {
  title: string;
  language: string;
  content: string;
}

export interface BotActionProposal {
  label: string;
  description: string;
  actionType:
    | 'navigate'
    | 'audit_info'
    | 'install_stack'
    | 'triage_tickets'
    | 'open_connect_modal';
  targetTab: WorkspaceTab;
}

export interface AiAssistantResponse {
  answer: string;
  artifacts: AiAssistantArtifact[];
  sources: GroundingSource[];
  suggestedActions?: BotActionProposal[];
  missingInfoDetected?: string[];
  aiUnavailable?: boolean;
  retryable?: boolean;
  retryAfterMs?: number;
  retryAttempts?: number;
  fallbackMessage?: string;
}

export type VpsMachineType =
  | 'ubuntu_24_04'
  | 'ubuntu_22_04'
  | 'debian_12'
  | 'rocky_9'
  | 'almalinux_9';

export type VpsInstallScope = 'panel_and_wings' | 'panel_only' | 'wings_only';

export type VpsExecutionMode = 'live_ssh' | 'prepare_bundle' | 'simulate';

export interface VpsNodeProvisionConfig {
  enabled: boolean;
  nodeName: string;
  locationShort: string;
  public: boolean;
  scheme: 'http' | 'https';
  behindProxy: boolean;
  fqdn: string;
  memoryMb: number;
  memoryOverallocate: number;
  diskMb: number;
  diskOverallocate: number;
  allocationIp: string;
  allocationPorts: string;
}

export interface VpsProvisionRequest {
  vpsLabel: string;
  ipAddress: string;
  sshPort: number;
  sshUser: string;
  authMethod: 'password' | 'private_key' | 'none';
  sshPassword?: string;
  sshPrivateKey?: string;
  machineType: VpsMachineType;
  installScope: VpsInstallScope;
  panelDomain?: string;
  enableSsl?: boolean;
  customScriptUrl?: string;
  clientEmail: string;
  clientUsername: string;
  executionMode: VpsExecutionMode;
  repairMode?: boolean;
  nodeOnlyMode?: boolean;
  nodeConfig?: VpsNodeProvisionConfig;
}

export interface PterodactylClientCredentials {
  panelUrl: string;
  loginEmail: string;
  username: string;
  temporaryPassword: string;
  wingsNodeFqdn: string;
  wingsDaemonPort: number;
  sftpHost: string;
  sftpPort: number;
  installScope: VpsInstallScope;
  adminNote: string;
  firstSteps: string[];
  nodeSetupSummary?: {
    nodeName: string;
    locationShort: string;
    scheme: 'http' | 'https';
    behindProxy: boolean;
    public: boolean;
    fqdn: string;
    memoryMb: number;
    memoryOverallocate: number;
    diskMb: number;
    diskOverallocate: number;
    allocationIp: string;
    allocationPorts: string;
    wingsConfigureCommandPreview: string;
  };
}

export interface VpsProvisionStep {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'warning' | 'error';
  detail: string;
}

export interface VpsProvisionJob {
  id: string;
  createdAt: string;
  completedAt?: string;
  vpsLabel: string;
  ipAddress: string;
  sshPort: number;
  sshUser: string;
  machineType: VpsMachineType;
  installScope: VpsInstallScope;
  executionMode: VpsExecutionMode;
  repairMode?: boolean;
  nodeOnlyMode?: boolean;
  status: 'running' | 'completed' | 'failed';
  steps: VpsProvisionStep[];
  logs: string[];
  installScript: string;
  clientCredentials?: PterodactylClientCredentials;
  errorMessage?: string;
}

export interface VpsProvisionProgressEvent {
  type: 'started' | 'step' | 'log' | 'complete' | 'error';
  jobId?: string;
  step?: VpsProvisionStep;
  logLine?: string;
  job?: VpsProvisionJob;
  error?: string;
}

export interface AdminAuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  configuredViaEnv: boolean;
  username: string;
  adminLabel: string;
  createdAt?: string;
  sessionExpiresAt?: number;
}

export type NexusApiScope =
  | 'vps:provision'
  | 'servers:manage'
  | 'support:assist'
  | 'events:write'
  | '*';

export interface NexusIntegration {
  id: string;
  name: string;
  allowedOrigin: string;
  scopes: NexusApiScope[];
  keyPrefix: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface NexusGatewayEvent {
  id: string;
  timestamp: string;
  integrationName: string;
  sourceDomain: string;
  eventType: 'help_request' | 'vps_install' | 'server_create' | 'telemetry';
  summary: string;
  status: 'resolved' | 'pending' | 'failed';
  responseSummary?: string;
  artifacts?: AiAssistantArtifact[];
  sources?: GroundingSource[];
}

export type AuditActorType = 'admin' | 'nexus' | 'api';

export type AuditCategory =
  | 'auth'
  | 'server'
  | 'pterodactyl'
  | 'vps'
  | 'gateway'
  | 'ai'
  | 'system';

export type AuditStatus = 'success' | 'warning' | 'error';

export interface NexusAuditLogEntry {
  id: string;
  timestamp: string;
  actorType: AuditActorType;
  actorName: string;
  category: AuditCategory;
  action: string;
  target?: string;
  status: AuditStatus;
  details?: string;
}

export interface PersonalSandboxSummary {
  username: string;
  serverId: string;
  serverName: string;
  allocation: string;
  powerState: PterodactylConnectionState['powerState'];
  memoryLimitMb: number;
  diskLimitMb: number;
  cpuLimitPct: number;
  fileCount: number;
  updatedAt: string;
  linkedBlueprintId?: string;
}

export type NexusMachineKind =
  | 'personal_sandbox'
  | 'vps_ssh'
  | 'pterodactyl_panel'
  | 'pterodactyl_server';

export interface NexusMachineRecord {
  id: string;
  label: string;
  kind: NexusMachineKind;
  hostOrUrl: string;
  osOrRuntime?: string;
  sshUser?: string;
  sshPort?: number;
  panelUrl?: string;
  serverId?: string;
  ownerUsername?: string;
  linkedProjectIds: string[];
  status: 'ready' | 'connected' | 'provisioned' | 'offline';
  source: 'personal_sandbox' | 'vps_provision' | 'project_panel' | 'manual';
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceInventoryResponse {
  personalSandbox: PersonalSandboxSummary;
  allSandboxes: PersonalSandboxSummary[];
  projects: ServerBlueprint[];
  fivemProjects?: FiveMBlueprint[];
  machines: NexusMachineRecord[];
}

export type ExternalNodeKind =
  | 'game_server'
  | 'vps_node'
  | 'web_app'
  | 'database'
  | 'other';

export interface ExternalTelemetryNode {
  id: string;
  name: string;
  kind: ExternalNodeKind;
  region?: string;
  host: string;
  status: 'online' | 'degraded' | 'offline' | 'maintenance';
  cpuPct?: number;
  ramUsedMb?: number;
  ramTotalMb?: number;
  diskUsedGb?: number;
  diskTotalGb?: number;
  bandwidthMbps?: number;
  uptimePct?: number;
  activePlayers?: number;
  maxPlayers?: number;
  tps?: number;
  clientName?: string;
  planName?: string;
  monthlyPrice?: number;
  updatedAt: string;
}

export interface ExternalBusinessMetrics {
  activeClients?: number;
  activeSubscriptions?: number;
  monthlyRevenue?: number;
  currency: string;
  pendingOrders?: number;
  openTickets?: number;
  churnRatePct?: number;
  sourceName?: string;
  updatedAt?: string;
}

export interface EnterpriseTelemetryStore {
  business: ExternalBusinessMetrics;
  nodes: ExternalTelemetryNode[];
  lastIngestedAt?: string;
  ingestCount: number;
}

export interface EnterpriseFleetRow {
  id: string;
  name: string;
  category:
    | 'minecraft_project'
    | 'fivem_project'
    | 'personal_sandbox'
    | 'vps_provision'
    | 'linked_ptero'
    | 'manual_machine'
    | 'external_node';
  categoryLabel: string;
  hostOrTarget: string;
  runtimeOrOs: string;
  status: 'online' | 'ready' | 'offline' | 'degraded' | 'error';
  ramMb?: number;
  ramUsedMb?: number;
  diskMb?: number;
  cpuPct?: number;
  playersLabel?: string;
  uptimePct?: number;
  source: string;
  updatedAt: string;
  blueprintId?: string;
}

export interface EnterpriseStatsBreakdownItem {
  label: string;
  count: number;
}

export interface EnterpriseStatsOverview {
  generatedAt: string;
  kpis: {
    totalManagedServers: number;
    onlineOrReadyCount: number;
    offlineOrErrorCount: number;
    totalBlueprints: number;
    linkedPteroProjects: number;
    totalAdminsWithSandbox: number;
    totalVpsProvisioned: number;
    totalVpsCompleted: number;
    totalVpsFailed: number;
    connectedDomains: number;
    totalAllocatedRamMb: number;
    totalAllocatedDiskMb: number;
    totalPackagesManaged: number;
    totalActivePlayers: number;
    gatewayRequestsTotal: number;
    gatewayResolvedPct: number;
    auditEventsTotal: number;
    auditWarningsOrErrors: number;
  };
  breakdowns: {
    byLoader: EnterpriseStatsBreakdownItem[];
    byMachineKind: EnterpriseStatsBreakdownItem[];
    byVpsOs: EnterpriseStatsBreakdownItem[];
    byGatewayEventType: EnterpriseStatsBreakdownItem[];
    byAuditCategory: EnterpriseStatsBreakdownItem[];
  };
  externalTelemetry: EnterpriseTelemetryStore;
  fleet: EnterpriseFleetRow[];
}

export type InstallableStackId =
  | 'docker_compose'
  | 'nginx_certbot'
  | 'mariadb_phpmyadmin'
  | 'postgresql_redis'
  | 'security_ufw_fail2ban'
  | 'nexus_telemetry_agent'
  | 'nodejs_pm2'
  | 'java_21_mc';

export interface StackCatalogItem {
  id: InstallableStackId;
  name: string;
  category: 'Conteneurs' | 'Web & SSL' | 'Bases de données' | 'Sécurité & Monitoring' | 'Runtimes';
  description: string;
  portsOpened: string[];
  defaultSelected?: boolean;
}

export interface StackInstallJob {
  id: string;
  createdAt: string;
  completedAt?: string;
  vpsLabel: string;
  ipAddress: string;
  sshPort: number;
  sshUser: string;
  machineType: VpsMachineType;
  executionMode: VpsExecutionMode;
  stacks: InstallableStackId[];
  domain?: string;
  status: 'running' | 'completed' | 'failed';
  steps: VpsProvisionStep[];
  logs: string[];
  installScript: string;
  summaryNote: string;
  errorMessage?: string;
}

export type CompletenessSeverity = 'critical' | 'warning' | 'info';

export interface CompletenessCheckItem {
  id: string;
  domain:
    | 'Sécurité & API'
    | 'Serveurs Minecraft'
    | 'Serveurs FiveM'
    | 'VPS & Machines'
    | 'Télémétrie Entreprise'
    | 'Service Client';
  title: string;
  detail: string;
  severity: CompletenessSeverity;
  missingFields: string[];
  targetTab: WorkspaceTab;
  blueprintId?: string;
  autoFixKey?: 'blueprint_files' | 'blueprint_jar' | 'fivem_files';
}

export interface CompletenessReport {
  checkedAt: string;
  scorePct: number;
  totalChecks: number;
  passedCount: number;
  missingCount: number;
  criticalCount: number;
  warningCount: number;
  items: CompletenessCheckItem[];
}

export type TicketPriority = 'urgente' | 'haute' | 'normale' | 'basse';
export type TicketStatus = 'nouveau' | 'en_cours' | 'attente_client' | 'resolu';
export type TicketCategory =
  | 'incident_technique'
  | 'minecraft_crash'
  | 'installation_vps'
  | 'facturation'
  | 'question_generale';

export interface SupportMessage {
  id: string;
  senderType: 'client' | 'admin' | 'nexus_ai';
  senderName: string;
  content: string;
  createdAt: string;
}

export interface SupportAiTriage {
  analyzedAt: string;
  suggestedPriority: TicketPriority;
  detectedCause: string;
  missingClientInfo: string[];
  recommendedInternalAction: string;
  draftReply: string;
  aiUnavailable?: boolean;
  retryable?: boolean;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  clientName: string;
  clientEmail: string;
  domainSource: string;
  serviceRef?: string;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  messages: SupportMessage[];
  aiTriage?: SupportAiTriage;
}

// ==========================================
// FiveM Server Suite Types
// ==========================================

export type FiveMFramework = 'qbox' | 'qbcore' | 'esx' | 'standalone';

export type FiveMResourceCategory =
  | 'framework'
  | 'library'
  | 'jobs'
  | 'vehicles'
  | 'mapping'
  | 'ui_hud'
  | 'anticheat'
  | 'admin';

export interface FiveMResource {
  id: string;
  slug: string;
  name: string;
  author: string;
  description: string;
  category: FiveMResourceCategory;
  frameworks: (FiveMFramework | 'all')[];
  repositoryUrl: string;
  downloadUrl: string;
  version: string;
  ensureName: string;
  targetDirectory: string;
  loadOrder: number;
  dependencies: string[];
  sqlRequired: boolean;
  isCore?: boolean;
  stars?: number;
  reason: string;
}

export interface FiveMArtifactInfo {
  channel: 'recommended' | 'latest';
  buildNumber: string;
  platform: 'linux';
  downloadUrl: string;
  notes: string;
}

export interface FiveMFallbackPreset {
  id: string;
  title: string;
  description: string;
  framework: FiveMFramework;
  gameBuild: string;
  maxPlayers: number;
  prompt: string;
}

export interface FiveMAnalyzeResponse {
  needsClarification: boolean;
  detectedIntent: string;
  suggestedFramework: FiveMFramework;
  suggestedGameBuild: string;
  suggestedMaxPlayers: number;
  questions: ClarifyingQuestion[];
  aiUnavailable?: boolean;
  fallbackMessage?: string;
  fallbackPresets?: FiveMFallbackPreset[];
}

export interface FiveMBlueprint {
  id: string;
  name: string;
  createdAt: string;
  prompt: string;
  summary: string;
  framework: FiveMFramework;
  gameBuild: string;
  maxPlayers: number;
  recommendedRamMb: number;
  onesync: 'on' | 'legacy' | 'off';
  locale: string;
  gamePort: number;
  txAdminPort: number;
  pterodactylEggPreset: string;
  artifact?: FiveMArtifactInfo;
  inspirations: ServerInspiration[];
  resources: FiveMResource[];
  startupVariables: Record<string, string>;
  files: ServerFileEntry[];
  groundingSources: GroundingSource[];
  compatibilityNotes?: string[];
  pterodactylBinding?: ProjectPterodactylBinding;
}

export interface FiveMBuildProgressEvent {
  type: 'progress' | 'complete' | 'ai_fallback' | 'error';
  phase?: 'intent' | 'inspirations' | 'resources' | 'dependencies' | 'files' | 'done';
  message?: string;
  detail?: string;
  blueprint?: FiveMBlueprint;
  fallbackPresets?: FiveMFallbackPreset[];
  error?: string;
}

export interface FiveMModifyResult {
  summary: string;
  changes: string[];
  blueprint: FiveMBlueprint;
}

export interface FiveMHealReport {
  diagnosis: string;
  copiedError?: string;
  rootCauseCategory:
    | 'license_key'
    | 'database_oxmysql'
    | 'missing_dependency'
    | 'ensure_order'
    | 'onesync_or_build'
    | 'config_typo'
    | 'healthy'
    | 'other';
  actionsTaken: string[];
  internetSources?: GroundingSource[];
  learnedFromMemory?: boolean;
  learnedSolutionId?: string;
  resolved: boolean;
  restarted: boolean;
  blueprint: FiveMBlueprint;
  integrityReport: IntegrityReport;
  files: VirtualFileInfo[];
  connection?: PterodactylConnectionState;
}

export type LearnedErrorDomain = 'vps_ptero' | 'minecraft' | 'fivem';

export interface LearnedErrorSolution {
  id: string;
  domain: LearnedErrorDomain;
  errorSignature: string;
  keywords: string[];
  sampleError: string;
  diagnosis: string;
  fixSummary: string;
  remediationCommands?: string[];
  configHints?: string[];
  sources?: GroundingSource[];
  timesApplied: number;
  timesSucceeded: number;
  createdAt: string;
  lastUsedAt: string;
}






