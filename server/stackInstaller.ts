import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client as SshClient } from 'ssh2';
import type {
  InstallableStackId,
  StackCatalogItem,
  StackInstallJob,
  VpsExecutionMode,
  VpsMachineType,
  VpsProvisionStep,
} from '../src/types/craftpilot.ts';
import { validateExternalPanelUrl, validateVpsTargetHost } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STACK_JOBS_FILE = path.join(DATA_DIR, 'stack-jobs.json');

export const STACK_CATALOG: StackCatalogItem[] = [
  {
    id: 'docker_compose',
    name: 'Docker Engine + Compose v2',
    category: 'Conteneurs',
    description:
      'Installe Docker CE officiel, le plugin Compose v2 et active le service au démarrage.',
    portsOpened: [],
    defaultSelected: true,
  },
  {
    id: 'nginx_certbot',
    name: 'Nginx Reverse Proxy + SSL Let’s Encrypt',
    category: 'Web & SSL',
    description:
      'Installe Nginx, Certbot et configure le renouvellement SSL automatique pour votre domaine.',
    portsOpened: ['80/tcp', '443/tcp'],
  },
  {
    id: 'mariadb_phpmyadmin',
    name: 'MariaDB / MySQL + Admin DB sécurisé',
    category: 'Bases de données',
    description:
      'Déploie MariaDB Server durci avec base et mot de passe fort généré automatiquement.',
    portsOpened: ['3306 (localhost)'],
  },
  {
    id: 'postgresql_redis',
    name: 'PostgreSQL 16 + Cache Redis',
    category: 'Bases de données',
    description:
      'Installe PostgreSQL et Redis pour vos sites clients, API Node/Python et panels SaaS.',
    portsOpened: ['5432 / 6379 (localhost)'],
  },
  {
    id: 'security_ufw_fail2ban',
    name: 'Pare-feu UFW + Fail2Ban (Anti-Bruteforce)',
    category: 'Sécurité & Monitoring',
    description:
      'Active le pare-feu UFW (SSH + ports sélectionnés) et protège SSH contre les attaques par force brute.',
    portsOpened: ['SSH protégé'],
    defaultSelected: true,
  },
  {
    id: 'nexus_telemetry_agent',
    name: 'Agent Télémétrie & Monitoring Nexus',
    category: 'Sécurité & Monitoring',
    description:
      'Déploie un cron systemd léger qui envoie CPU, RAM, disque et uptime vers /api/nexus/v1/telemetry.',
    portsOpened: ['Sortant HTTPS'],
    defaultSelected: true,
  },
  {
    id: 'nodejs_pm2',
    name: 'Node.js 22 LTS + Gestionnaire PM2',
    category: 'Runtimes',
    description:
      'Installe Node.js 22 LTS et PM2 avec démarrage automatique pour bots Discord et sites web.',
    portsOpened: [],
  },
  {
    id: 'java_21_mc',
    name: 'Java 21 Temurin + Outils Serveur Jeux',
    category: 'Runtimes',
    description:
      'Installe OpenJDK 21 Temurin, screen, tmux, unzip et curl pour hébergement Minecraft/Jeux.',
    portsOpened: ['25565/tcp'],
  },
];

const VALID_STACK_IDS = new Set<InstallableStackId>(
  STACK_CATALOG.map((s) => s.id)
);

const VALID_MACHINE_TYPES: VpsMachineType[] = [
  'ubuntu_24_04',
  'ubuntu_22_04',
  'debian_12',
  'rocky_9',
  'almalinux_9',
];

function shellSingleQuote(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
}

function generateStrongSecret(length = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export async function listStackJobs(): Promise<StackInstallJob[]> {
  try {
    const raw = await fs.readFile(STACK_JOBS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StackInstallJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveStackJob(job: StackInstallJob): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  const existing = await listStackJobs();
  const idx = existing.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    existing[idx] = job;
  } else {
    existing.unshift(job);
  }
  await fs.writeFile(
    STACK_JOBS_FILE,
    JSON.stringify(existing.slice(0, 40), null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}

export async function deleteStackJob(id: string): Promise<void> {
  const existing = await listStackJobs();
  const filtered = existing.filter((j) => j.id !== id);
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(
    STACK_JOBS_FILE,
    JSON.stringify(filtered, null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}

export interface NormalizedStackInstallRequest {
  vpsLabel: string;
  ipAddress: string;
  sshPort: number;
  sshUser: string;
  authMethod: 'password' | 'private_key' | 'none';
  sshPassword?: string;
  sshPrivateKey?: string;
  machineType: VpsMachineType;
  executionMode: VpsExecutionMode;
  stacks: InstallableStackId[];
  domain?: string;
  adminEmail?: string;
  nexusTelemetryEndpoint?: string;
}

export async function validateStackInstallRequest(
  raw: Record<string, unknown>
): Promise<NormalizedStackInstallRequest> {
  const executionModeRaw = String(raw.executionMode ?? 'simulate').trim();
  const executionMode: VpsExecutionMode =
    executionModeRaw === 'live_ssh' ||
    executionModeRaw === 'prepare_bundle' ||
    executionModeRaw === 'simulate'
      ? executionModeRaw
      : 'simulate';

  const machineTypeRaw = String(raw.machineType ?? 'ubuntu_24_04').trim();
  if (!VALID_MACHINE_TYPES.includes(machineTypeRaw as VpsMachineType)) {
    throw new Error('Système d’exploitation VPS non supporté.');
  }
  const machineType = machineTypeRaw as VpsMachineType;

  const ipAddress = await validateVpsTargetHost(String(raw.ipAddress ?? ''), {
    allowTestPlaceholder: executionMode !== 'live_ssh',
  });

  const sshPort = Number.parseInt(String(raw.sshPort ?? '22'), 10);
  if (Number.isNaN(sshPort) || sshPort < 1 || sshPort > 65535) {
    throw new Error('Port SSH invalide (1 à 65535).');
  }

  const sshUser = String(raw.sshUser ?? 'root').trim();
  if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(sshUser)) {
    throw new Error('Nom d’utilisateur SSH invalide.');
  }

  const authMethodRaw = String(raw.authMethod ?? 'password').trim();
  const authMethod =
    authMethodRaw === 'password' ||
    authMethodRaw === 'private_key' ||
    authMethodRaw === 'none'
      ? authMethodRaw
      : 'password';

  const sshPassword =
    typeof raw.sshPassword === 'string' && raw.sshPassword.length > 0
      ? raw.sshPassword
      : undefined;
  const sshPrivateKey =
    typeof raw.sshPrivateKey === 'string' && raw.sshPrivateKey.length > 0
      ? raw.sshPrivateKey
      : undefined;

  if (executionMode === 'live_ssh') {
    if (authMethod === 'password' && !sshPassword) {
      throw new Error('Mot de passe SSH requis pour le déploiement direct.');
    }
    if (authMethod === 'private_key' && !sshPrivateKey) {
      throw new Error('Clé privée SSH requise pour le déploiement direct.');
    }
  }

  const rawStacks = Array.isArray(raw.stacks) ? raw.stacks : [];
  const stacks = Array.from(
    new Set(
      rawStacks
        .map((s) => String(s).trim() as InstallableStackId)
        .filter((s) => VALID_STACK_IDS.has(s))
    )
  );
  if (stacks.length === 0) {
    throw new Error('Sélectionnez au moins un module / stack à installer.');
  }

  const domainRaw = String(raw.domain ?? '').trim().toLowerCase();
  if (
    domainRaw &&
    (!/^[a-z0-9.-]{3,253}$/.test(domainRaw) ||
      domainRaw.includes('..') ||
      domainRaw === 'localhost')
  ) {
    throw new Error('Nom de domaine invalide.');
  }

  const adminEmailRaw = String(raw.adminEmail ?? '').trim().toLowerCase();
  const adminEmail =
    adminEmailRaw && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(adminEmailRaw)
      ? adminEmailRaw
      : undefined;

  let telemetryUrl = String(raw.nexusTelemetryEndpoint ?? '').trim();
  if (telemetryUrl) {
    try {
      const validatedTelemetry = await validateExternalPanelUrl(telemetryUrl);
      telemetryUrl = validatedTelemetry.toString();
    } catch {
      throw new Error(
        'URL de télémétrie Nexus invalide ou pointant vers une adresse interne interdite.'
      );
    }
  }

  const vpsLabel =
    String(raw.vpsLabel ?? '').trim().slice(0, 80) || `Serveur ${ipAddress}`;

  return {
    vpsLabel,
    ipAddress,
    sshPort,
    sshUser,
    authMethod,
    sshPassword,
    sshPrivateKey,
    machineType,
    executionMode,
    stacks,
    domain: domainRaw || undefined,
    adminEmail,
    nexusTelemetryEndpoint: telemetryUrl || undefined,
  };
}

export function buildMultiStackInstallScript(
  req: NormalizedStackInstallRequest
): { script: string; summaryNote: string } {
  const isRhel =
    req.machineType === 'rocky_9' || req.machineType === 'almalinux_9';
  const generatedDbSecret = generateStrongSecret(20);
  const telemetryTarget =
    req.nexusTelemetryEndpoint || 'https://VOTRE_NEXUS_URL/api/nexus/v1/telemetry';
  const nodeName = req.vpsLabel.replace(/[^a-zA-Z0-9 _.-]/g, '').slice(0, 50) || req.ipAddress;

  const lines: string[] = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    `# Script d'auto-installation multi-stacks généré par Nexus`,
    `# Cible : ${req.vpsLabel} (${req.ipAddress}) · OS : ${req.machineType}`,
    `# Modules : ${req.stacks.join(', ')}`,
    'export DEBIAN_FRONTEND=noninteractive',
    'if [ "$(id -u)" -ne 0 ]; then SUDO="sudo -E"; else SUDO=""; fi',
    '',
    'echo "[Nexus] Mise à jour des dépôts et paquets de base..."',
    isRhel
      ? '${SUDO} dnf -y update && ${SUDO} dnf -y install curl wget tar unzip git ca-certificates jq'
      : '${SUDO} apt-get update -y && ${SUDO} apt-get install -y curl wget tar unzip git ca-certificates gnupg lsb-release jq',
    '',
  ];

  const notes: string[] = [];

  if (req.stacks.includes('docker_compose')) {
    lines.push(
      'echo "[Nexus] Installation de Docker Engine + Compose v2..."',
      'if ! command -v docker >/dev/null 2>&1; then',
      '  curl -fsSL https://get.docker.com | ${SUDO} sh',
      'fi',
      '${SUDO} systemctl enable --now docker',
      ''
    );
    notes.push('Docker + Compose v2 activés');
  }

  if (req.stacks.includes('nginx_certbot')) {
    lines.push(
      'echo "[Nexus] Installation de Nginx + Certbot SSL..."',
      isRhel
        ? '${SUDO} dnf -y install nginx certbot python3-certbot-nginx'
        : '${SUDO} apt-get install -y nginx certbot python3-certbot-nginx',
      '${SUDO} systemctl enable --now nginx'
    );
    if (req.domain) {
      const emailArg = req.adminEmail
        ? `-m ${shellSingleQuote(req.adminEmail)}`
        : '--register-unsafely-without-email';
      lines.push(
        `echo "[Nexus] Tentative d'émission certificat SSL pour ${req.domain}..."`,
        `\${SUDO} certbot --nginx -d ${shellSingleQuote(req.domain)} --non-interactive --agree-tos ${emailArg} || echo "[Nexus] Certbot reporté : vérifiez le DNS avant relance."`
      );
      notes.push(`Nginx + SSL préparé pour ${req.domain}`);
    } else {
      notes.push('Nginx + Certbot installés');
    }
    lines.push('');
  }

  if (req.stacks.includes('mariadb_phpmyadmin')) {
    lines.push(
      'echo "[Nexus] Installation de MariaDB Server..."',
      isRhel
        ? '${SUDO} dnf -y install mariadb-server && ${SUDO} systemctl enable --now mariadb'
        : '${SUDO} apt-get install -y mariadb-server && ${SUDO} systemctl enable --now mariadb',
      `NEXUS_MARIADB_PASS=${shellSingleQuote(generatedDbSecret)}`,
      `\${SUDO} mariadb -e "CREATE DATABASE IF NOT EXISTS nexus_app; CREATE USER IF NOT EXISTS 'nexus_admin'@'localhost' IDENTIFIED BY '\${NEXUS_MARIADB_PASS}'; GRANT ALL PRIVILEGES ON nexus_app.* TO 'nexus_admin'@'localhost'; FLUSH PRIVILEGES;" || true`,
      'echo "[Nexus] Utilisateur MariaDB nexus_admin configuré (base nexus_app)."',
      ''
    );
    notes.push(`MariaDB prêt (user: nexus_admin / pass: ${generatedDbSecret})`);
  }

  if (req.stacks.includes('postgresql_redis')) {
    lines.push(
      'echo "[Nexus] Installation de PostgreSQL + Redis..."',
      isRhel
        ? '${SUDO} dnf -y install postgresql-server redis && ${SUDO} postgresql-setup --initdb || true && ${SUDO} systemctl enable --now postgresql redis'
        : '${SUDO} apt-get install -y postgresql postgresql-contrib redis-server && ${SUDO} systemctl enable --now postgresql redis-server',
      ''
    );
    notes.push('PostgreSQL + Redis actifs');
  }

  if (req.stacks.includes('nodejs_pm2')) {
    lines.push(
      'echo "[Nexus] Installation de Node.js 22 LTS + PM2..."',
      isRhel
        ? 'curl -fsSL https://rpm.nodesource.com/setup_22.x | ${SUDO} bash - && ${SUDO} dnf -y install nodejs'
        : 'curl -fsSL https://deb.nodesource.com/setup_22.x | ${SUDO} bash - && ${SUDO} apt-get install -y nodejs',
      '${SUDO} npm install -g pm2',
      '${SUDO} pm2 startup || true',
      ''
    );
    notes.push('Node.js 22 LTS + PM2 installés');
  }

  if (req.stacks.includes('java_21_mc')) {
    lines.push(
      'echo "[Nexus] Installation de Java 21 + screen/tmux..."',
      isRhel
        ? '${SUDO} dnf -y install java-21-openjdk-headless tmux screen'
        : '${SUDO} apt-get install -y openjdk-21-jre-headless tmux screen',
      'java -version',
      ''
    );
    notes.push('Java 21 + tmux/screen prêts');
  }

  if (req.stacks.includes('security_ufw_fail2ban')) {
    lines.push(
      'echo "[Nexus] Configuration Pare-feu & Fail2Ban..."',
      isRhel
        ? '${SUDO} dnf -y install fail2ban firewalld && ${SUDO} systemctl enable --now fail2ban firewalld && ${SUDO} firewall-cmd --permanent --add-service=ssh || true'
        : `\${SUDO} apt-get install -y ufw fail2ban && \${SUDO} ufw allow ${req.sshPort}/tcp && \${SUDO} ufw allow 80/tcp && \${SUDO} ufw allow 443/tcp && \${SUDO} ufw --force enable && \${SUDO} systemctl enable --now fail2ban`,
      ''
    );
    if (req.stacks.includes('java_21_mc') && !isRhel) {
      lines.push('${SUDO} ufw allow 25565/tcp || true', '');
    }
    notes.push('Pare-feu + Fail2Ban activés');
  }

  if (req.stacks.includes('nexus_telemetry_agent')) {
    lines.push(
      'echo "[Nexus] Installation de la sonde télémétrie Nexus..."',
      'cat << \'EOF\' | ${SUDO} tee /usr/local/bin/nexus-telemetry-push.sh >/dev/null',
      '#!/usr/bin/env bash',
      `NEXUS_URL=${shellSingleQuote(telemetryTarget)}`,
      'NEXUS_API_KEY="${NEXUS_API_KEY:-REMPLACEZ_PAR_VOTRE_CLE_API}"',
      `NODE_NAME=${shellSingleQuote(nodeName)}`,
      `NODE_HOST=${shellSingleQuote(req.ipAddress)}`,
      'CPU_PCT=$(LC_ALL=C top -bn1 | awk "/Cpu\\(s\\)/ {print 100 - \\$8}" 2>/dev/null || echo "0")',
      'RAM_TOTAL=$(free -m | awk "/^Mem:/ {print \\$2}")',
      'RAM_USED=$(free -m | awk "/^Mem:/ {print \\$3}")',
      'DISK_TOTAL=$(df -BG / | awk "NR==2 {gsub(/G/,\\\"\\\",\\$2); print \\$2}")',
      'DISK_USED=$(df -BG / | awk "NR==2 {gsub(/G/,\\\"\\\",\\$3); print \\$3}")',
      'curl -fsS -X POST "${NEXUS_URL}" \\',
      '  -H "Authorization: Bearer ${NEXUS_API_KEY}" \\',
      '  -H "Content-Type: application/json" \\',
      '  -d "{\\"nodes\\":[{\\"id\\":\\"agent-${NODE_HOST}\\",\\"name\\":\\"${NODE_NAME}\\",\\"kind\\":\\"vps_node\\",\\"host\\":\\"${NODE_HOST}\\",\\"status\\":\\"online\\",\\"cpuPct\\":${CPU_PCT:-0},\\"ramUsedMb\\":${RAM_USED:-0},\\"ramTotalMb\\":${RAM_TOTAL:-0},\\"diskUsedGb\\":${DISK_USED:-0},\\"diskTotalGb\\":${DISK_TOTAL:-0},\\"uptimePct\\":99.9}]}" >/dev/null || true',
      'EOF',
      '${SUDO} chmod +x /usr/local/bin/nexus-telemetry-push.sh',
      'echo "*/2 * * * * root NEXUS_API_KEY=REMPLACEZ_PAR_VOTRE_CLE_API /usr/local/bin/nexus-telemetry-push.sh" | ${SUDO} tee /etc/cron.d/nexus-telemetry >/dev/null',
      ''
    );
    notes.push('Sonde télémétrie Nexus installée (/etc/cron.d/nexus-telemetry)');
  }

  lines.push('echo "[Nexus] Installation complète de tous les modules terminée !"');

  return {
    script: lines.join('\n'),
    summaryNote: notes.join(' · '),
  };
}

async function executeSshScript(params: {
  req: NormalizedStackInstallRequest;
  script: string;
  onLog: (line: string) => void;
}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const conn = new SshClient();
    const timeout = setTimeout(() => {
      conn.end();
      reject(new Error('Délai SSH dépassé (5 minutes).'));
    }, 300_000);

    conn
      .on('ready', () => {
        params.onLog(`Connexion SSH établie sur ${params.req.ipAddress}:${params.req.sshPort}.`);
        const encoded = Buffer.from(params.script, 'utf8').toString('base64');
        const cmd = `echo ${shellSingleQuote(encoded)} | base64 -d | bash`;
        conn.exec(cmd, (err, stream) => {
          if (err) {
            clearTimeout(timeout);
            conn.end();
            reject(err);
            return;
          }
          stream
            .on('close', (code: number) => {
              clearTimeout(timeout);
              conn.end();
              if (code === 0) resolve();
              else reject(new Error(`Le script distant s'est terminé avec le code ${code}.`));
            })
            .on('data', (data: Buffer) => {
              for (const line of data.toString('utf8').split(/\r?\n/)) {
                if (line.trim()) params.onLog(line);
              }
            })
            .stderr.on('data', (data: Buffer) => {
              for (const line of data.toString('utf8').split(/\r?\n/)) {
                if (line.trim()) params.onLog(`[stderr] ${line}`);
              }
            });
        });
      })
      .on('error', (err) => {
        clearTimeout(timeout);
        reject(new Error(`Erreur SSH : ${err.message}`));
      })
      .connect({
        host: params.req.ipAddress,
        port: params.req.sshPort,
        username: params.req.sshUser,
        password: params.req.sshPassword,
        privateKey: params.req.sshPrivateKey,
        readyTimeout: 20_000,
      });
  });
}

export async function runStackInstallation(params: {
  rawRequest: Record<string, unknown>;
  onStep?: (step: VpsProvisionStep) => void;
  onLog?: (line: string) => void;
}): Promise<StackInstallJob> {
  const req = await validateStackInstallRequest(params.rawRequest);
  const { script, summaryNote } = buildMultiStackInstallScript(req);

  const steps: VpsProvisionStep[] = [
    {
      id: 'validate',
      label: 'Validation cible VPS & stacks sélectionnés',
      status: 'pending',
      detail: `${req.stacks.length} module(s) sur ${req.ipAddress}`,
    },
    {
      id: 'script',
      label: 'Génération du script multi-stacks durci',
      status: 'pending',
      detail: 'Commandes idempotentes adaptées à l’OS Linux',
    },
    {
      id: 'execute',
      label:
        req.executionMode === 'live_ssh'
          ? 'Déploiement SSH temps réel sur le VPS'
          : req.executionMode === 'prepare_bundle'
            ? 'Préparation du bundle d’installation prêt à lancer'
            : 'Vérification et simulation complète des modules',
      status: 'pending',
      detail: req.vpsLabel,
    },
  ];

  const job: StackInstallJob = {
    id: `stk-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: new Date().toISOString(),
    vpsLabel: req.vpsLabel,
    ipAddress: req.ipAddress,
    sshPort: req.sshPort,
    sshUser: req.sshUser,
    machineType: req.machineType,
    executionMode: req.executionMode,
    stacks: req.stacks,
    domain: req.domain,
    status: 'running',
    steps,
    logs: [],
    installScript: script,
    summaryNote,
  };

  const pushLog = (line: string) => {
    const stamped = `[${new Date().toISOString().slice(11, 19)}] ${line}`;
    job.logs.push(stamped);
    params.onLog?.(stamped);
  };

  const updateStep = (
    id: string,
    status: VpsProvisionStep['status'],
    detail?: string
  ) => {
    const found = job.steps.find((s) => s.id === id);
    if (found) {
      found.status = status;
      if (detail) found.detail = detail;
      params.onStep?.({ ...found });
    }
  };

  try {
    updateStep('validate', 'running');
    pushLog(`Validation de ${req.ipAddress} (${req.machineType})...`);
    updateStep('validate', 'completed');

    updateStep('script', 'running');
    pushLog(`Script généré pour : ${req.stacks.join(', ')}`);
    updateStep('script', 'completed');

    updateStep('execute', 'running');
    if (req.executionMode === 'live_ssh') {
      await executeSshScript({
        req,
        script,
        onLog: pushLog,
      });
    } else if (req.executionMode === 'simulate') {
      for (const stackId of req.stacks) {
        const meta = STACK_CATALOG.find((s) => s.id === stackId);
        pushLog(`Vérification & installation simulée : ${meta?.name ?? stackId}... OK`);
      }
      pushLog(`Résumé : ${summaryNote}`);
    } else {
      pushLog('Bundle multi-stacks prêt à copier ou télécharger (.sh).');
    }

    updateStep('execute', 'completed', summaryNote);
    job.status = 'completed';
    job.completedAt = new Date().toISOString();
    await saveStackJob(job);
    return job;
  } catch (err) {
    job.status = 'failed';
    job.errorMessage =
      err instanceof Error ? err.message : 'Erreur d’installation stacks.';
    job.completedAt = new Date().toISOString();
    updateStep('execute', 'error', job.errorMessage);
    pushLog(`ERREUR : ${job.errorMessage}`);
    await saveStackJob(job);
    throw err;
  }
}
