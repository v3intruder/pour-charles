import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client as SshClient } from 'ssh2';
import type {
  PterodactylClientCredentials,
  VpsExecutionMode,
  VpsInstallScope,
  VpsMachineType,
  VpsProvisionJob,
  VpsProvisionProgressEvent,
  VpsProvisionRequest,
  VpsProvisionStep,
} from '../src/types/craftpilot.ts';
import {
  validateExternalPanelUrl,
  validateVpsTargetHost,
  verifyBearerSecret,
} from './security.ts';
import {
  findMatchingLearnedSolutions,
  markLearnedSolutionOutcome,
  recordLearnedSolution,
  sanitizeRemediationCommands,
} from './errorMemory.ts';
import {
  diagnoseAndSolveVpsErrorWithAi,
  type VpsAutoSolvePlan,
} from './geminiArchitect.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const PROVISION_JOBS_FILE = path.join(DATA_DIR, 'provision-jobs.json');

// Ephemeral in-memory webhook token used only when NEXUS_PROVISION_API_KEY is unset in preview
const EPHEMERAL_PREVIEW_WEBHOOK_KEY = `nx_prev_${crypto.randomBytes(20).toString('hex')}`;

export function getWebhookKeyStatus(): {
  configuredInEnv: boolean;
  previewToken: string | null;
} {
  const envKey = process.env.NEXUS_PROVISION_API_KEY?.trim();
  if (envKey) {
    return {
      configuredInEnv: true,
      previewToken: null,
    };
  }
  return {
    configuredInEnv: false,
    previewToken: EPHEMERAL_PREVIEW_WEBHOOK_KEY,
  };
}

export function verifyWebhookAuthorization(
  authHeader: string | undefined
): boolean {
  const envKey = process.env.NEXUS_PROVISION_API_KEY?.trim();
  const expected = envKey || EPHEMERAL_PREVIEW_WEBHOOK_KEY;
  return verifyBearerSecret(authHeader, expected);
}

const VALID_MACHINE_TYPES: VpsMachineType[] = [
  'ubuntu_24_04',
  'ubuntu_22_04',
  'debian_12',
  'rocky_9',
  'almalinux_9',
];

const VALID_INSTALL_SCOPES: VpsInstallScope[] = [
  'panel_and_wings',
  'panel_only',
  'wings_only',
];

const VALID_EXECUTION_MODES: VpsExecutionMode[] = [
  'live_ssh',
  'prepare_bundle',
  'simulate',
];

const MACHINE_LABELS: Record<VpsMachineType, string> = {
  ubuntu_24_04: 'Ubuntu 24.04 LTS',
  ubuntu_22_04: 'Ubuntu 22.04 LTS',
  debian_12: 'Debian 12 (Bookworm)',
  rocky_9: 'Rocky Linux 9',
  almalinux_9: 'AlmaLinux 9',
};

function generateStrongPassword(length = 18): string {
  const chars =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#%^&*-_';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function shellSingleQuote(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
}

export async function validateAndNormalizeProvisionRequest(
  raw: Record<string, unknown>
): Promise<VpsProvisionRequest> {
  const executionModeRaw = String(raw.executionMode ?? 'simulate').trim();
  const executionMode = (
    VALID_EXECUTION_MODES.includes(executionModeRaw as VpsExecutionMode)
      ? executionModeRaw
      : 'simulate'
  ) as VpsExecutionMode;

  const machineTypeRaw = String(raw.machineType ?? 'ubuntu_24_04').trim();
  if (!VALID_MACHINE_TYPES.includes(machineTypeRaw as VpsMachineType)) {
    throw new Error('Type de machine Linux non supporté.');
  }
  const machineType = machineTypeRaw as VpsMachineType;

  const installScopeRaw = String(raw.installScope ?? 'panel_and_wings').trim();
  if (!VALID_INSTALL_SCOPES.includes(installScopeRaw as VpsInstallScope)) {
    throw new Error("Portée d'installation Pterodactyl invalide.");
  }
  const installScope = installScopeRaw as VpsInstallScope;

  const ipAddress = await validateVpsTargetHost(
    String(raw.ipAddress ?? ''),
    { allowTestPlaceholder: executionMode !== 'live_ssh' }
  );

  const sshPortNum = Number.parseInt(String(raw.sshPort ?? '22'), 10);
  if (Number.isNaN(sshPortNum) || sshPortNum < 1 || sshPortNum > 65535) {
    throw new Error('Port SSH invalide (doit être compris entre 1 et 65535).');
  }

  const sshUser = String(raw.sshUser ?? 'root').trim();
  if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(sshUser)) {
    throw new Error('Nom d’utilisateur SSH invalide.');
  }

  const authMethodRaw = String(raw.authMethod ?? 'password').trim();
  const authMethod = (
    ['password', 'private_key', 'none'].includes(authMethodRaw)
      ? authMethodRaw
      : 'password'
  ) as 'password' | 'private_key' | 'none';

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
      throw new Error(
        'Le mot de passe SSH est requis pour exécuter une installation en direct.'
      );
    }
    if (authMethod === 'private_key' && !sshPrivateKey) {
      throw new Error(
        'La clé privée SSH est requise pour exécuter une installation en direct.'
      );
    }
  }

  const clientEmail = String(raw.clientEmail ?? '').trim().toLowerCase();
  if (
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(clientEmail) ||
    clientEmail.length > 120
  ) {
    throw new Error('Adresse e-mail client invalide.');
  }

  const clientUsername = String(raw.clientUsername ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{2,24}$/.test(clientUsername)) {
    throw new Error(
      'Identifiant Pterodactyl client invalide (3-25 caractères alphanumériques).'
    );
  }

  let enableSsl = Boolean(raw.enableSsl);
  let normalizedPanelDomain: string | undefined;
  const panelInput = String(raw.panelDomain ?? '').trim();
  if (panelInput) {
    let parsedPanelUrl: URL;
    try {
      const withScheme = /^https?:\/\//i.test(panelInput)
        ? panelInput
        : `http://${panelInput}`;
      parsedPanelUrl = new URL(withScheme);
    } catch {
      throw new Error(
        'URL ou nom de domaine du panel invalide (ex: http://panel.client.fr ou http://IP).'
      );
    }
    if (parsedPanelUrl.protocol !== 'http:' && parsedPanelUrl.protocol !== 'https:') {
      throw new Error('Le site Pterodactyl doit utiliser HTTP ou HTTPS.');
    }
    const cleanHost = parsedPanelUrl.hostname.toLowerCase();
    if (
      !cleanHost ||
      cleanHost === 'localhost' ||
      cleanHost.endsWith('.localhost') ||
      cleanHost.endsWith('.local') ||
      cleanHost.endsWith('.internal') ||
      cleanHost.includes('..') ||
      !/^[a-z0-9.-]{3,253}$/.test(cleanHost)
    ) {
      throw new Error('Nom de domaine ou hôte du panel invalide.');
    }
    if (parsedPanelUrl.protocol === 'https:') {
      enableSsl = true;
    }
    normalizedPanelDomain = parsedPanelUrl.port
      ? `${cleanHost}:${parsedPanelUrl.port}`
      : cleanHost;
  }

  let customScriptUrl: string | undefined;
  const rawScriptUrl = String(raw.customScriptUrl ?? '').trim();
  if (rawScriptUrl) {
    const verifiedScriptUrl = await validateExternalPanelUrl(rawScriptUrl);
    customScriptUrl = verifiedScriptUrl.toString();
  }

  const vpsLabel =
    String(raw.vpsLabel ?? '').trim().slice(0, 80) ||
    `VPS ${MACHINE_LABELS[machineType]} (${ipAddress})`;

  const repairMode = Boolean(raw.repairMode);
  const nodeOnlyMode = Boolean(raw.nodeOnlyMode);

  const rawNode =
    raw.nodeConfig && typeof raw.nodeConfig === 'object'
      ? (raw.nodeConfig as Record<string, unknown>)
      : null;

  const nodeEnabled = nodeOnlyMode
    ? true
    : rawNode
      ? Boolean(rawNode.enabled)
      : installScope === 'panel_and_wings';

  const nodeName = String(rawNode?.nodeName ?? 'node 1').trim() || 'node 1';
  if (!/^[a-zA-Z0-9 _.-]{1,64}$/.test(nodeName)) {
    throw new Error('Nom de Node Pterodactyl invalide (1-64 caractères alphanumériques).');
  }

  const locationShort =
    String(rawNode?.locationShort ?? 'loc1').trim() || 'loc1';
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(locationShort)) {
    throw new Error('Identifiant de Location invalide (ex: loc1).');
  }

  const rawFqdn = String(rawNode?.fqdn ?? ipAddress).trim().toLowerCase();
  const nodeFqdn = rawFqdn || ipAddress;
  if (
    !nodeFqdn ||
    nodeFqdn.length > 253 ||
    !/^[a-z0-9.-]+$/.test(nodeFqdn)
  ) {
    throw new Error('FQDN / IP de la Node Pterodactyl invalide.');
  }

  const nodeScheme: 'http' | 'https' =
    rawNode?.scheme === 'https' ? 'https' : 'http';
  const nodePublic =
    rawNode?.public !== undefined ? Boolean(rawNode.public) : true;
  const nodeBehindProxy =
    rawNode?.behindProxy !== undefined ? Boolean(rawNode.behindProxy) : true;

  const memoryMb = Number.parseInt(String(rawNode?.memoryMb ?? '1000000'), 10);
  if (Number.isNaN(memoryMb) || memoryMb < 128 || memoryMb > 100000000) {
    throw new Error('Mémoire totale de la Node invalide (minimum 128 Mo).');
  }

  const memoryOverallocate = Number.parseInt(
    String(rawNode?.memoryOverallocate ?? '-1'),
    10
  );
  if (
    Number.isNaN(memoryOverallocate) ||
    memoryOverallocate < -1 ||
    memoryOverallocate > 1000
  ) {
    throw new Error('Memory Over-Allocation invalide (ex: -1 ou >= 0).');
  }

  const diskMb = Number.parseInt(String(rawNode?.diskMb ?? '1000000'), 10);
  if (Number.isNaN(diskMb) || diskMb < 128 || diskMb > 100000000) {
    throw new Error('Espace disque total de la Node invalide (minimum 128 Mo).');
  }

  const diskOverallocate = Number.parseInt(
    String(rawNode?.diskOverallocate ?? '-1'),
    10
  );
  if (
    Number.isNaN(diskOverallocate) ||
    diskOverallocate < -1 ||
    diskOverallocate > 1000
  ) {
    throw new Error('Disk Over-Allocation invalide (ex: -1 ou >= 0).');
  }

  const allocationIp =
    String(rawNode?.allocationIp ?? ipAddress).trim() || ipAddress;
  if (!/^[0-9a-fA-F:.]{3,64}$/.test(allocationIp)) {
    throw new Error('Adresse IP d’allocation de la Node invalide.');
  }

  const allocationPorts =
    String(rawNode?.allocationPorts ?? '30120-30220')
      .trim()
      .replace(/\s+/g, '') || '30120-30220';
  if (!/^\d{1,5}(-\d{1,5})?(,\d{1,5}(-\d{1,5})?)*$/.test(allocationPorts)) {
    throw new Error(
      'Format de ports d’allocation invalide (ex: 30120-30220 ou 25565,30120-30220).'
    );
  }
  let totalAllocPorts = 0;
  for (const seg of allocationPorts.split(',')) {
    const parts = seg.split('-').map((n) => Number.parseInt(n, 10));
    if (parts.some((p) => Number.isNaN(p) || p < 1024 || p > 65535)) {
      throw new Error(
        'Chaque port d’allocation doit être compris entre 1024 et 65535.'
      );
    }
    if (parts.length === 2) {
      const span = Math.abs(parts[1] - parts[0]) + 1;
      totalAllocPorts += span;
    } else {
      totalAllocPorts += 1;
    }
  }
  if (totalAllocPorts > 2000) {
    throw new Error(
      'Maximum 2000 ports d’allocation par opération automatique.'
    );
  }

  return {
    vpsLabel,
    ipAddress,
    sshPort: sshPortNum,
    sshUser,
    authMethod,
    sshPassword,
    sshPrivateKey,
    machineType,
    installScope,
    panelDomain: normalizedPanelDomain,
    enableSsl,
    customScriptUrl,
    clientEmail,
    clientUsername,
    executionMode,
    repairMode,
    nodeOnlyMode,
    nodeConfig: {
      enabled: nodeEnabled,
      nodeName,
      locationShort,
      public: nodePublic,
      scheme: nodeScheme,
      behindProxy: nodeBehindProxy,
      fqdn: nodeFqdn,
      memoryMb,
      memoryOverallocate,
      diskMb,
      diskOverallocate,
      allocationIp,
      allocationPorts,
    },
  };
}

function extractHostAndPort(hostWithOptionalPort: string): {
  host: string;
  port: string;
} {
  const idx = hostWithOptionalPort.lastIndexOf(':');
  if (idx > 0 && /^\d+$/.test(hostWithOptionalPort.slice(idx + 1))) {
    return {
      host: hostWithOptionalPort.slice(0, idx),
      port: hostWithOptionalPort.slice(idx + 1),
    };
  }
  return { host: hostWithOptionalPort, port: '80' };
}

export function buildPterodactylAutoInstallScript(
  req: VpsProvisionRequest,
  credentials: PterodactylClientCredentials
): string {
  const isRhel =
    req.machineType === 'rocky_9' || req.machineType === 'almalinux_9';
  const rawHost = req.panelDomain || req.ipAddress;
  const { host: hostOnly, port: httpPort } = extractHostAndPort(rawHost);
  const useHttps = Boolean(req.enableSsl && !netIsIpLiteral(hostOnly));
  const dbPass = generateStrongPassword(20);
  const installPanelFlag =
    req.installScope === 'panel_and_wings' || req.installScope === 'panel_only'
      ? '1'
      : '0';
  const installWingsFlag =
    req.installScope === 'panel_and_wings' || req.installScope === 'wings_only'
      ? '1'
      : '0';
  const customScript = req.customScriptUrl?.trim() || '';
  const repairModeFlag = req.repairMode ? '1' : '0';
  const nodeOnlyFlag = req.nodeOnlyMode ? '1' : '0';
  const nodeCfg = req.nodeConfig ?? {
    enabled: req.installScope === 'panel_and_wings',
    nodeName: 'node 1',
    locationShort: 'loc1',
    public: true,
    scheme: 'http' as const,
    behindProxy: true,
    fqdn: hostOnly,
    memoryMb: 1000000,
    memoryOverallocate: -1,
    diskMb: 1000000,
    diskOverallocate: -1,
    allocationIp: req.ipAddress,
    allocationPorts: '30120-30220',
  };
  const autoCreateNodeFlag = nodeCfg.enabled ? '1' : '0';

  return `#!/usr/bin/env bash
set -euo pipefail

# Script d'installation / réparation / création Node automatique généré par Nexus (${MACHINE_LABELS[req.machineType]})
export DEBIAN_FRONTEND=noninteractive
PANEL_HOST=${shellSingleQuote(hostOnly)}
PANEL_PORT=${shellSingleQuote(httpPort)}
PANEL_URL=${shellSingleQuote(credentials.panelUrl)}
ADMIN_EMAIL=${shellSingleQuote(credentials.loginEmail)}
ADMIN_USER=${shellSingleQuote(credentials.username)}
ADMIN_PASS=${shellSingleQuote(credentials.temporaryPassword)}
DB_PASSWORD=${shellSingleQuote(dbPass)}
INSTALL_PANEL=${shellSingleQuote(req.nodeOnlyMode ? '0' : installPanelFlag)}
INSTALL_WINGS=${shellSingleQuote(req.nodeOnlyMode ? '1' : installWingsFlag)}
ENABLE_SSL=${shellSingleQuote(useHttps ? '1' : '0')}
CUSTOM_SCRIPT_URL=${shellSingleQuote(customScript)}
REPAIR_MODE=${shellSingleQuote(repairModeFlag)}
NODE_ONLY_MODE=${shellSingleQuote(nodeOnlyFlag)}
AUTO_CREATE_NODE=${shellSingleQuote(autoCreateNodeFlag)}

NODE_NAME=${shellSingleQuote(nodeCfg.nodeName)}
NODE_LOCATION=${shellSingleQuote(nodeCfg.locationShort)}
NODE_PUBLIC=${shellSingleQuote(nodeCfg.public ? '1' : '0')}
NODE_SCHEME=${shellSingleQuote(nodeCfg.scheme)}
NODE_BEHIND_PROXY=${shellSingleQuote(nodeCfg.behindProxy ? '1' : '0')}
NODE_FQDN=${shellSingleQuote(nodeCfg.fqdn)}
NODE_MEMORY=${shellSingleQuote(String(nodeCfg.memoryMb))}
NODE_MEM_OVER=${shellSingleQuote(String(nodeCfg.memoryOverallocate))}
NODE_DISK=${shellSingleQuote(String(nodeCfg.diskMb))}
NODE_DISK_OVER=${shellSingleQuote(String(nodeCfg.diskOverallocate))}
ALLOC_IP=${shellSingleQuote(nodeCfg.allocationIp)}
ALLOC_PORTS=${shellSingleQuote(nodeCfg.allocationPorts)}

echo "[Nexus] Initialisation sur ${MACHINE_LABELS[req.machineType]} (\${PANEL_URL}, repair=\${REPAIR_MODE}, nodeOnly=\${NODE_ONLY_MODE})..."

if [ "\$(id -u)" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then
    echo "[Nexus] Élévation sudo activée..."
    SUDO="sudo -E"
  else
    echo "[ERREUR] Ce script doit être exécuté en root ou avec sudo." >&2
    exit 1
  fi
else
  SUDO=""
fi

# 1. Préparation système & utilitaires de base (ignorée si nodeOnlyMode et curl déjà présent)
if [ "\${NODE_ONLY_MODE}" != "1" ] || ! command -v curl >/dev/null 2>&1; then
${
  isRhel
    ? `\${SUDO} dnf -y install epel-release || true
\${SUDO} dnf -y install curl tar unzip git policycoreutils-python-utils ca-certificates`
    : `\${SUDO} apt-get update -y
\${SUDO} apt-get install -y curl tar unzip git ca-certificates lsb-release gnupg apt-transport-https software-properties-common`
}
fi

# 2. Exécution d'un script HTTP/HTTPS personnalisé si fourni (hors mode réparation / node seule)
if [ -n "\${CUSTOM_SCRIPT_URL}" ] && [ "\${REPAIR_MODE}" != "1" ] && [ "\${NODE_ONLY_MODE}" != "1" ]; then
  echo "[Nexus] Téléchargement et exécution du script personnalisé (\${CUSTOM_SCRIPT_URL})..."
  TMP_CUSTOM="/tmp/nexus-custom-ptero.sh"
  curl -fsSL --max-time 60 "\${CUSTOM_SCRIPT_URL}" -o "\${TMP_CUSTOM}"
  chmod +x "\${TMP_CUSTOM}"
  export ASSUME_SSL="\${ENABLE_SSL}"
  export CONFIGURE_LETSENCRYPT="\${ENABLE_SSL}"
  export FQDN="\${PANEL_HOST}"
  export PANEL_URL="\${PANEL_URL}"
  export ADMIN_EMAIL="\${ADMIN_EMAIL}"
  export ADMIN_USER="\${ADMIN_USER}"
  export ADMIN_PASS="\${ADMIN_PASS}"
  export DB_PASSWORD="\${DB_PASSWORD}"
  export INSTALL_PANEL="\${INSTALL_PANEL}"
  export INSTALL_WINGS="\${INSTALL_WINGS}"
  \${SUDO} bash "\${TMP_CUSTOM}"
  rm -f "\${TMP_CUSTOM}"
fi

# 3. Installation & configuration idempotente complète du Panel Web Pterodactyl (site HTTP/HTTPS)
if [ "\${INSTALL_PANEL}" = "1" ]; then
  # 3A. Libération du port 80 (arrêt Apache/httpd) et vérification des paquets Nginx/PHP/MariaDB/Redis
  \${SUDO} systemctl stop apache2 2>/dev/null || \${SUDO} systemctl stop httpd 2>/dev/null || true
  \${SUDO} systemctl disable apache2 2>/dev/null || \${SUDO} systemctl disable httpd 2>/dev/null || true

  if ! command -v nginx >/dev/null 2>&1 || ! command -v php >/dev/null 2>&1 || ! command -v mariadb >/dev/null 2>&1; then
    echo "[Nexus] Installation des dépendances Web/PHP/MariaDB/Redis/Nginx pour Pterodactyl Panel..."
${
  isRhel
    ? `    \${SUDO} dnf -y install https://rpms.remirepo.net/enterprise/remi-release-9.rpm || true
    \${SUDO} dnf module reset php -y || true
    \${SUDO} dnf module enable php:remi-8.3 -y || true
    \${SUDO} dnf -y install php php-common php-fpm php-cli php-json php-mysqlnd php-gd php-mbstring php-pdo php-zip php-xml php-bcmath nginx mariadb-server redis`
    : `    OS_ID="\$(. /etc/os-release && echo "\$ID")"
    if [ "\${OS_ID}" = "ubuntu" ]; then
      \${SUDO} env LC_ALL=C.UTF-8 add-apt-repository -y ppa:ondrej/php || true
    else
      curl -sSLo /tmp/debsuryorg-archive-keyring.deb https://packages.sury.org/debsuryorg-archive-keyring.deb || true
      \${SUDO} dpkg -i /tmp/debsuryorg-archive-keyring.deb || true
      rm -f /tmp/debsuryorg-archive-keyring.deb
      CODENAME="\$(lsb_release -sc)"
      echo "deb [signed-by=/usr/share/keyrings/deb.sury.org-php.gpg] https://packages.sury.org/php/ \${CODENAME} main" | \${SUDO} tee /etc/apt/sources.list.d/php.list >/dev/null || true
    fi
    \${SUDO} apt-get update -y
    \${SUDO} apt-get install -y php8.3 php8.3-common php8.3-cli php8.3-gd php8.3-mysql php8.3-mbstring php8.3-bcmath php8.3-xml php8.3-fpm php8.3-curl php8.3-zip mariadb-server nginx redis-server`
}
  fi

  # S'assurer que MariaDB, Redis et PHP-FPM sont bien démarrés
  \${SUDO} systemctl enable --now mariadb 2>/dev/null || \${SUDO} systemctl enable --now mysql 2>/dev/null || true
  \${SUDO} systemctl enable --now redis-server 2>/dev/null || \${SUDO} systemctl enable --now redis 2>/dev/null || true

  # Détecter l'utilisateur réel d'exécution Nginx (www-data sur Debian/Ubuntu, nginx sur RHEL/nginx.org)
  WEB_USER=""
  if [ -f /etc/nginx/nginx.conf ]; then
    WEB_USER="\$(grep -E '^[[:space:]]*user[[:space:]]+' /etc/nginx/nginx.conf | head -n1 | awk '{print \$2}' | tr -d ';')"
  fi
  if [ -z "\${WEB_USER}" ] || ! id -u "\${WEB_USER}" >/dev/null 2>&1; then
    if id -u www-data >/dev/null 2>&1; then
      WEB_USER="www-data"
    elif id -u nginx >/dev/null 2>&1; then
      WEB_USER="nginx"
    else
      WEB_USER="root"
    fi
  fi

  # Détecter / démarrer PHP-FPM et adapter le propriétaire du pool si besoin
  PHP_FPM_SVC=""
  for svc in php8.3-fpm php8.4-fpm php8.2-fpm php8.1-fpm php-fpm; do
    if systemctl list-unit-files "\${svc}.service" 2>/dev/null | grep -q "\${svc}"; then
      PHP_FPM_SVC="\${svc}"
      break
    fi
  done
  if [ -z "\${PHP_FPM_SVC}" ]; then
    echo "[Nexus] PHP-FPM absent, installation automatique..."
${
  isRhel
    ? `    \${SUDO} dnf -y install php-fpm`
    : `    \${SUDO} apt-get install -y php8.3-fpm || \${SUDO} apt-get install -y php-fpm`
}
    for svc in php8.3-fpm php8.4-fpm php8.2-fpm php8.1-fpm php-fpm; do
      if systemctl list-unit-files "\${svc}.service" 2>/dev/null | grep -q "\${svc}"; then
        PHP_FPM_SVC="\${svc}"
        break
      fi
    done
  fi

  if [ -f /etc/php-fpm.d/www.conf ] && [ "\${WEB_USER}" = "nginx" ]; then
    \${SUDO} sed -i 's/^user = apache/user = nginx/' /etc/php-fpm.d/www.conf || true
    \${SUDO} sed -i 's/^group = apache/group = nginx/' /etc/php-fpm.d/www.conf || true
    \${SUDO} sed -i 's/^listen.owner = .*/listen.owner = nginx/' /etc/php-fpm.d/www.conf || true
    \${SUDO} sed -i 's/^listen.group = .*/listen.group = nginx/' /etc/php-fpm.d/www.conf || true
  fi
  for pool_conf in /etc/php/*/fpm/pool.d/www.conf; do
    if [ -f "\${pool_conf}" ] && [ "\${WEB_USER}" != "www-data" ]; then
      \${SUDO} sed -i "s/^listen.owner = .*/listen.owner = \${WEB_USER}/" "\${pool_conf}" || true
      \${SUDO} sed -i "s/^listen.group = .*/listen.group = \${WEB_USER}/" "\${pool_conf}" || true
    fi
  done

  if [ -n "\${PHP_FPM_SVC}" ]; then
    \${SUDO} systemctl enable --now "\${PHP_FPM_SVC}" || true
    \${SUDO} systemctl restart "\${PHP_FPM_SVC}" || true
  fi

  PHP_SOCK=""
  for sock in /run/php/php8.3-fpm.sock /run/php/php8.4-fpm.sock /run/php/php8.2-fpm.sock /run/php/php8.1-fpm.sock /run/php-fpm/www.sock /run/php/php-fpm.sock; do
    if [ -S "\${sock}" ]; then
      PHP_SOCK="\${sock}"
      break
    fi
  done
  if [ -z "\${PHP_SOCK}" ]; then
    PHP_SOCK="\$(ls /run/php/*.sock /run/php-fpm/*.sock 2>/dev/null | head -n1 || true)"
  fi
  if [ -n "\${PHP_SOCK}" ]; then
    FASTCGI_PASS_TARGET="unix:\${PHP_SOCK}"
  else
    FASTCGI_PASS_TARGET="127.0.0.1:9000"
  fi
  echo "[Nexus] Utilisateur Web=\${WEB_USER}, PHP-FPM=\${PHP_FPM_SVC:-auto}, FastCGI=\${FASTCGI_PASS_TARGET}"

  # 3B. Fichiers Pterodactyl Panel & Composer
  if [ ! -f "/var/www/pterodactyl/artisan" ]; then
    echo "[Nexus] Téléchargement de l'archive officielle Pterodactyl Panel..."
    \${SUDO} mkdir -p /var/www/pterodactyl
    \${SUDO} curl -fsSL https://github.com/pterodactyl/panel/releases/latest/download/panel.tar.gz -o /tmp/panel.tar.gz
    \${SUDO} tar -xzvf /tmp/panel.tar.gz -C /var/www/pterodactyl >/dev/null
    rm -f /tmp/panel.tar.gz
  fi

  cd /var/www/pterodactyl
  if [ ! -f ".env" ] && [ -f ".env.example" ]; then
    \${SUDO} cp .env.example .env
  fi
  \${SUDO} chmod -R 755 storage/* bootstrap/cache/ || true

  if [ ! -f "/var/www/pterodactyl/vendor/autoload.php" ]; then
    if ! command -v composer >/dev/null 2>&1 && [ ! -x "/usr/local/bin/composer" ]; then
      echo "[Nexus] Installation de Composer..."
      curl -fsSL https://getcomposer.org/installer | \${SUDO} php -- --install-dir=/usr/local/bin --filename=composer
    fi
    COMPOSER_BIN="\$(command -v composer || echo /usr/local/bin/composer)"
    if [ ! -x "\${COMPOSER_BIN}" ]; then
      echo "[ERREUR_COMPOSER] Binaire Composer introuvable après installation (\${COMPOSER_BIN})." >&2
      exit 1
    fi
    echo "[Nexus] Installation des paquets PHP Composer (peut prendre 1-2 min)..."
    \${SUDO} env COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_MEMORY_LIMIT=-1 "\${COMPOSER_BIN}" install --no-dev --optimize-autoloader --no-interaction
  fi

  # 3C. MariaDB, .env & Migrations SQL (non-destructif si déjà opérationnel)
  DB_ALREADY_READY="0"
  if grep -qE '^APP_KEY=base64:' /var/www/pterodactyl/.env 2>/dev/null; then
    if \${SUDO} php /var/www/pterodactyl/artisan migrate:status >/dev/null 2>&1; then
      DB_ALREADY_READY="1"
    fi
  fi

  if [ "\${DB_ALREADY_READY}" = "0" ]; then
    echo "[Nexus] Configuration MariaDB (base panel + utilisateur pterodactyl)..."
    \${SUDO} mariadb -e "CREATE DATABASE IF NOT EXISTS panel;"
    \${SUDO} mariadb -e "CREATE USER IF NOT EXISTS 'pterodactyl'@'127.0.0.1' IDENTIFIED BY '\${DB_PASSWORD}';"
    \${SUDO} mariadb -e "ALTER USER 'pterodactyl'@'127.0.0.1' IDENTIFIED BY '\${DB_PASSWORD}';"
    \${SUDO} mariadb -e "GRANT ALL PRIVILEGES ON panel.* TO 'pterodactyl'@'127.0.0.1' WITH GRANT OPTION;"
    \${SUDO} mariadb -e "FLUSH PRIVILEGES;"

    echo "[Nexus] Initialisation de la clé d'application et de l'URL du site (\${PANEL_URL})..."
    if ! grep -qE '^APP_KEY=base64:' /var/www/pterodactyl/.env 2>/dev/null; then
      \${SUDO} php artisan key:generate --force
    fi
    \${SUDO} php artisan p:environment:setup -n \\
      --author="\${ADMIN_EMAIL}" \\
      --url="\${PANEL_URL}" \\
      --timezone="Europe/Paris" \\
      --cache="redis" \\
      --session="redis" \\
      --queue="redis" \\
      --redis-host="127.0.0.1" \\
      --redis-port="6379" \\
      --settings-ui=true

    \${SUDO} php artisan p:environment:database \\
      --host="127.0.0.1" \\
      --port="3306" \\
      --database="panel" \\
      --username="pterodactyl" \\
      --password="\${DB_PASSWORD}"

    echo "[Nexus] Migration SQL et amorçage initial..."
    \${SUDO} php artisan migrate --seed --force
  else
    echo "[Nexus] Base de données & APP_KEY Pterodactyl déjà opérationnelles — conservation intacte."
    CURRENT_APP_URL="\$(grep -E '^APP_URL=' /var/www/pterodactyl/.env | head -n1 | cut -d= -f2- | tr -d '"' | tr -d "'")"
    if [ -z "\${CURRENT_APP_URL}" ] || [ "\${CURRENT_APP_URL}" = "http://localhost" ] || [ "\${CURRENT_APP_URL}" = "http://pterodactyl.test" ]; then
      \${SUDO} sed -i "s|^APP_URL=.*|APP_URL=\${PANEL_URL}|" /var/www/pterodactyl/.env
    fi
  fi

  \${SUDO} php artisan config:clear >/dev/null 2>&1 || true
  \${SUDO} php artisan view:clear >/dev/null 2>&1 || true

  # 3D. Configuration Nginx & suppression TOTALE de tout site par défaut "Welcome to nginx!"
  echo "[Nexus] Nettoyage des sites Nginx par défaut et configuration du vhost \${PANEL_URL}..."
  \${SUDO} rm -f /etc/nginx/sites-enabled/default /etc/nginx/sites-enabled/000-default* /etc/nginx/conf.d/default.conf /etc/nginx/conf.d/example_ssl.conf || true

  # Retirer default_server de tout autre fichier vhost concurrent
  for vhost_file in /etc/nginx/conf.d/*.conf /etc/nginx/sites-enabled/*; do
    if [ -e "\${vhost_file}" ] && [ "\$(basename "\${vhost_file}")" != "pterodactyl.conf" ]; then
      \${SUDO} sed -i 's/\\bdefault_server\\b//g' "\${vhost_file}" || true
    fi
  done

  # Supprimer un éventuel bloc server { ... } inline dans /etc/nginx/nginx.conf (fréquent sur Rocky/AlmaLinux/nginx.org)
  if [ -f /etc/nginx/nginx.conf ] && grep -qE '^[[:space:]]*server[[:space:]]*\\{' /etc/nginx/nginx.conf; then
    echo "[Nexus] Neutralisation du bloc server par défaut dans /etc/nginx/nginx.conf..."
    \${SUDO} cp -n /etc/nginx/nginx.conf /etc/nginx/nginx.conf.nexus.bak || true
    cat <<'AWKEOF' > /tmp/nexus-clean-nginx.awk
BEGIN { in_srv=0; depth=0 }
{
  if (in_srv == 0 && $0 ~ /^[[:space:]]*server[[:space:]]*\\{/) {
    in_srv = 1
    depth = 0
  }
  if (in_srv == 1) {
    line = $0
    o = gsub(/\\{/, "{", line)
    c = gsub(/\\}/, "}", line)
    depth += o - c
    if (depth <= 0) { in_srv = 0 }
    next
  }
  print $0
}
AWKEOF
    awk -f /tmp/nexus-clean-nginx.awk /etc/nginx/nginx.conf > /tmp/nginx.conf.nexus.clean
    \${SUDO} mv /tmp/nginx.conf.nexus.clean /etc/nginx/nginx.conf
    rm -f /tmp/nexus-clean-nginx.awk
  fi

  # Déterminer exactement quel dossier /etc/nginx/nginx.conf inclut réellement
  if [ -f /etc/nginx/nginx.conf ] && grep -qE "include[[:space:]]+.*sites-enabled" /etc/nginx/nginx.conf && [ -d "/etc/nginx/sites-available" ] && [ -d "/etc/nginx/sites-enabled" ]; then
    NGINX_CONF="/etc/nginx/sites-available/pterodactyl.conf"
    NGINX_USE_SYMLINK="1"
    \${SUDO} rm -f /etc/nginx/conf.d/pterodactyl.conf || true
  else
    \${SUDO} mkdir -p /etc/nginx/conf.d
    NGINX_CONF="/etc/nginx/conf.d/pterodactyl.conf"
    NGINX_USE_SYMLINK="0"
    \${SUDO} rm -f /etc/nginx/sites-enabled/pterodactyl.conf || true
  fi

  IPV6_LISTEN_LINE=""
  if [ -f /proc/net/if_inet6 ] && [ "\$(cat /proc/sys/net/ipv6/conf/all/disable_ipv6 2>/dev/null || echo 1)" = "0" ]; then
    IPV6_LISTEN_LINE="    listen [::]:\${PANEL_PORT} default_server;"
  fi

  \${SUDO} tee "\${NGINX_CONF}" >/dev/null <<EOF
server {
    listen \${PANEL_PORT} default_server;
\${IPV6_LISTEN_LINE}
    server_name \${PANEL_HOST} _;

    root /var/www/pterodactyl/public;
    index index.php;

    access_log /var/log/nginx/pterodactyl.app-access.log;
    error_log  /var/log/nginx/pterodactyl.app-error.log error;

    client_max_body_size 100m;
    client_body_timeout 120s;
    sendfile off;

    location / {
        try_files \\\$uri \\\$uri/ /index.php?\\\$query_string;
    }

    location ~ \\.php\$ {
        fastcgi_split_path_info ^(.+\\.php)(/.+)\$;
        fastcgi_pass \${FASTCGI_PASS_TARGET};
        fastcgi_index index.php;
        include fastcgi_params;
        fastcgi_param PHP_VALUE "upload_max_filesize = 100M \\n post_max_size=100M";
        fastcgi_param SCRIPT_FILENAME \\\$document_root\\\$fastcgi_script_name;
        fastcgi_param HTTP_PROXY "";
        fastcgi_intercept_errors off;
        fastcgi_buffer_size 16k;
        fastcgi_buffers 4 16k;
        fastcgi_connect_timeout 300;
        fastcgi_send_timeout 300;
        fastcgi_read_timeout 300;
    }

    location ~ /\\.ht {
        deny all;
    }
}
EOF

  if [ "\${NGINX_USE_SYMLINK}" = "1" ]; then
    \${SUDO} ln -sf "\${NGINX_CONF}" /etc/nginx/sites-enabled/pterodactyl.conf
  fi

  # Repli automatique si l'hôte n'autorise pas le bind IPv6 [::]
  if ! \${SUDO} nginx -t >/dev/null 2>&1; then
    \${SUDO} sed -i '/listen \\[::\\]/d' "\${NGINX_CONF}" || true
  fi

  \${SUDO} chown -R "\${WEB_USER}:\${WEB_USER}" /var/www/pterodactyl
  \${SUDO} chmod -R 755 /var/www/pterodactyl/storage /var/www/pterodactyl/bootstrap/cache

  echo "[Nexus] Configuration du worker pteroq.service et tâches planifiées..."
  PHP_BIN="\$(command -v php || echo /usr/bin/php)"
  \${SUDO} tee /etc/systemd/system/pteroq.service >/dev/null <<EOF
[Unit]
Description=Pterodactyl Queue Worker
After=redis-server.service redis.service

[Service]
User=\${WEB_USER}
Group=\${WEB_USER}
Restart=always
ExecStart=\${PHP_BIN} /var/www/pterodactyl/artisan queue:work --queue=high,standard,low --sleep=3 --tries=3
StartLimitInterval=180
StartLimitBurst=30
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF

  (crontab -l 2>/dev/null | grep -v "pterodactyl/artisan schedule:run"; echo "* * * * * \${PHP_BIN} /var/www/pterodactyl/artisan schedule:run >> /dev/null 2>&1") | \${SUDO} crontab - || true
  \${SUDO} systemctl daemon-reload
  \${SUDO} systemctl enable --now pteroq.service
  \${SUDO} systemctl enable nginx || true
  \${SUDO} nginx -t && \${SUDO} systemctl restart nginx

  # Ouverture du pare-feu HTTP/HTTPS si UFW ou firewalld est actif
  if command -v ufw >/dev/null 2>&1 && \${SUDO} ufw status 2>/dev/null | grep -qi "Status: active"; then
    \${SUDO} ufw allow "\${PANEL_PORT}/tcp" >/dev/null 2>&1 || true
    \${SUDO} ufw allow 443/tcp >/dev/null 2>&1 || true
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && \${SUDO} systemctl is-active --quiet firewalld; then
    \${SUDO} firewall-cmd --permanent --add-port="\${PANEL_PORT}/tcp" >/dev/null 2>&1 || true
    \${SUDO} firewall-cmd --permanent --add-service=http >/dev/null 2>&1 || true
    \${SUDO} firewall-cmd --permanent --add-service=https >/dev/null 2>&1 || true
    \${SUDO} firewall-cmd --reload >/dev/null 2>&1 || true
  fi

  if [ "\${ENABLE_SSL}" = "1" ]; then
    echo "[Nexus] Activation HTTPS Let's Encrypt pour \${PANEL_HOST}..."
${
  isRhel
    ? `    \${SUDO} dnf -y install certbot python3-certbot-nginx || true`
    : `    \${SUDO} apt-get install -y certbot python3-certbot-nginx || true`
}
    \${SUDO} certbot --nginx -d "\${PANEL_HOST}" --non-interactive --agree-tos -m "\${ADMIN_EMAIL}" --redirect || echo "[AVERTISSEMENT] Certbot SSL échoué (le site reste accessible en HTTP)."
  fi
fi

if [ "\${INSTALL_PANEL}" = "1" ] && [ -f "/var/www/pterodactyl/artisan" ]; then
  if [ "\${REPAIR_MODE}" != "1" ]; then
    echo "[Nexus] Création / mise à jour du compte administrateur client..."
    cd /var/www/pterodactyl
    \${SUDO} php artisan p:user:make \\
      --email="\${ADMIN_EMAIL}" \\
      --username="\${ADMIN_USER}" \\
      --name-first="Client" \\
      --name-last="Nexus" \\
      --password="\${ADMIN_PASS}" \\
      --admin=1 || true
  else
    echo "[Nexus] Mode réparation : comptes administrateur existants préservés."
  fi
fi

# 4. Installation automatique du démon Wings + Docker CE
if [ "\${INSTALL_WINGS}" = "1" ]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "[Nexus] Installation de Docker CE pour Wings..."
    curl -fsSL https://get.docker.com | \${SUDO} sh
    \${SUDO} systemctl enable --now docker
  fi

  if [ ! -f "/usr/local/bin/wings" ]; then
    echo "[Nexus] Téléchargement de Pterodactyl Wings..."
    ARCH="\$(uname -m)"
    if [ "\${ARCH}" = "x86_64" ]; then WINGS_ARCH="amd64"; else WINGS_ARCH="arm64"; fi
    \${SUDO} mkdir -p /etc/pterodactyl
    \${SUDO} curl -fsSL -o /usr/local/bin/wings "https://github.com/pterodactyl/wings/releases/latest/download/wings_linux_\${WINGS_ARCH}"
    \${SUDO} chmod u+x /usr/local/bin/wings
  fi

  \${SUDO} tee /etc/systemd/system/wings.service >/dev/null <<'EOF'
[Unit]
Description=Pterodactyl Wings Daemon
After=docker.service
Requires=docker.service
PartOf=docker.service

[Service]
User=root
WorkingDirectory=/etc/pterodactyl
LimitNOFILE=4096
PIDFile=/var/run/wings/daemon.pid
ExecStart=/usr/local/bin/wings
Restart=on-failure
StartLimitInterval=180
StartLimitBurst=30
RestartSec=5s

[Install]
WantedBy=multi-user.target
EOF
  \${SUDO} systemctl daemon-reload
  \${SUDO} systemctl enable wings.service
  if [ -f "/etc/pterodactyl/config.yml" ]; then
    \${SUDO} systemctl restart wings || true
  elif [ "\${AUTO_CREATE_NODE}" != "1" ]; then
    echo "[Nexus] Wings installé (/usr/local/bin/wings). Copiez le config.yml depuis votre Panel > Nodes pour le démarrer."
  fi
fi

# 4B. Création automatique Location + Node + Allocations + Génération Token + wings configure + systemctl restart wings
if [ "\${AUTO_CREATE_NODE}" = "1" ]; then
  if [ ! -f "/var/www/pterodactyl/artisan" ]; then
    echo "[ERREUR_NODE_PANEL_ABSENT] Impossible de créer la Node automatiquement : /var/www/pterodactyl/artisan est introuvable sur ce VPS." >&2
    exit 1
  fi
  echo "[Nexus] Création automatique Location (\${NODE_LOCATION}), Node '\${NODE_NAME}' (\${NODE_SCHEME}, behind_proxy=\${NODE_BEHIND_PROXY}, FQDN=\${NODE_FQDN}, RAM=\${NODE_MEMORY}, Disk=\${NODE_DISK}) & Allocations (\${ALLOC_IP} : \${ALLOC_PORTS})..."

  cat <<'PHPEOF' > /tmp/nexus-setup-node.php
<?php
require '/var/www/pterodactyl/vendor/autoload.php';
$app = require '/var/www/pterodactyl/bootstrap/app.php';
$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
$kernel->bootstrap();

use Illuminate\\Support\\Facades\\Crypt;
use Illuminate\\Support\\Facades\\DB;
use Pterodactyl\\Models\\Location;
use Pterodactyl\\Models\\Node;
use Pterodactyl\\Models\\Allocation;
use Pterodactyl\\Models\\User;
use Pterodactyl\\Models\\ApiKey;
use Pterodactyl\\Services\\Nodes\\NodeCreationService;
use Pterodactyl\\Services\\Api\\KeyCreationService;

$locShort = getenv('NEXUS_NODE_LOCATION') ?: 'loc1';
$nodeName = getenv('NEXUS_NODE_NAME') ?: 'node 1';
$isPublic = (getenv('NEXUS_NODE_PUBLIC') === '1');
$scheme = (getenv('NEXUS_NODE_SCHEME') === 'https') ? 'https' : 'http';
$behindProxy = (getenv('NEXUS_NODE_BEHIND_PROXY') === '1');
$fqdn = getenv('NEXUS_NODE_FQDN');
$memory = (int) (getenv('NEXUS_NODE_MEMORY') ?: 1000000);
$memOver = (int) (getenv('NEXUS_NODE_MEM_OVER') !== false ? getenv('NEXUS_NODE_MEM_OVER') : -1);
$disk = (int) (getenv('NEXUS_NODE_DISK') ?: 1000000);
$diskOver = (int) (getenv('NEXUS_NODE_DISK_OVER') !== false ? getenv('NEXUS_NODE_DISK_OVER') : -1);
$allocIp = getenv('NEXUS_ALLOC_IP');
$allocPortsSpec = getenv('NEXUS_ALLOC_PORTS') ?: '30120-30220';

$location = Location::firstOrCreate(
    ['short' => $locShort],
    ['long' => 'Location ' . $locShort]
);

$node = Node::where('fqdn', $fqdn)->orWhere('name', $nodeName)->first();
if (!$node) {
    $nodeService = $app->make(NodeCreationService::class);
    $node = $nodeService->handle([
        'name' => $nodeName,
        'location_id' => $location->id,
        'public' => $isPublic,
        'fqdn' => $fqdn,
        'scheme' => $scheme,
        'behind_proxy' => $behindProxy,
        'maintenance_mode' => false,
        'memory' => $memory,
        'memory_overallocate' => $memOver,
        'disk' => $disk,
        'disk_overallocate' => $diskOver,
        'upload_size' => 100,
        'daemonListen' => 8080,
        'daemonSFTP' => 2022,
        'daemonBase' => '/var/lib/pterodactyl/volumes',
    ]);
} else {
    $node->name = $nodeName;
    $node->location_id = $location->id;
    $node->public = $isPublic;
    $node->fqdn = $fqdn;
    $node->scheme = $scheme;
    $node->behind_proxy = $behindProxy;
    $node->memory = $memory;
    $node->memory_overallocate = $memOver;
    $node->disk = $disk;
    $node->disk_overallocate = $diskOver;
    $node->save();
}

$ports = [];
foreach (explode(',', $allocPortsSpec) as $part) {
    $part = trim($part);
    if ($part === '') continue;
    if (strpos($part, '-') !== false) {
        [$start, $end] = array_map('intval', explode('-', $part, 2));
        if ($start > $end) { $tmp = $start; $start = $end; $end = $tmp; }
        for ($p = $start; $p <= $end && count($ports) < 2000; $p++) {
            if ($p >= 1024 && $p <= 65535) $ports[] = $p;
        }
    } else {
        $p = (int) $part;
        if ($p >= 1024 && $p <= 65535) $ports[] = $p;
    }
}
$ports = array_values(array_unique($ports));
$createdCount = 0;
DB::transaction(function () use ($node, $allocIp, $ports, &$createdCount) {
    foreach ($ports as $p) {
        $alloc = Allocation::firstOrCreate([
            'node_id' => $node->id,
            'ip' => $allocIp,
            'port' => $p,
        ]);
        if ($alloc->wasRecentlyCreated) $createdCount++;
    }
});

$admin = User::where('root_admin', 1)->first() ?: User::first();
$rawToken = '';
if ($admin) {
    try {
        $keyService = $app->make(KeyCreationService::class);
        $keyModel = $keyService->setKeyType(ApiKey::TYPE_APPLICATION)->handle(
            ['user_id' => $admin->id, 'memo' => 'Nexus Auto-Wings Node ' . $node->id, 'allowed_ips' => []],
            ['r_nodes' => 3]
        );
        try {
            $dec = Crypt::decrypt($keyModel->token);
        } catch (\\Throwable $e) {
            $dec = Crypt::decryptString($keyModel->token);
        }
        $rawToken = $keyModel->identifier . $dec;
    } catch (\\Throwable $e) {
        $rawToken = '';
    }
}

$yaml = method_exists($node, 'getConfigurationAsYaml') ? $node->getConfigurationAsYaml() : '';
file_put_contents('/tmp/nexus-wings-fallback.yml', $yaml);

echo json_encode([
    'node_id' => $node->id,
    'location_id' => $location->id,
    'location_short' => $location->short,
    'node_name' => $node->name,
    'allocations_total' => count($ports),
    'allocations_created' => $createdCount,
    'token' => $rawToken,
]);
PHPEOF

  NODE_JSON="\$( \${SUDO} env \\
    NEXUS_NODE_LOCATION="\${NODE_LOCATION}" \\
    NEXUS_NODE_NAME="\${NODE_NAME}" \\
    NEXUS_NODE_PUBLIC="\${NODE_PUBLIC}" \\
    NEXUS_NODE_SCHEME="\${NODE_SCHEME}" \\
    NEXUS_NODE_BEHIND_PROXY="\${NODE_BEHIND_PROXY}" \\
    NEXUS_NODE_FQDN="\${NODE_FQDN}" \\
    NEXUS_NODE_MEMORY="\${NODE_MEMORY}" \\
    NEXUS_NODE_MEM_OVER="\${NODE_MEM_OVER}" \\
    NEXUS_NODE_DISK="\${NODE_DISK}" \\
    NEXUS_NODE_DISK_OVER="\${NODE_DISK_OVER}" \\
    NEXUS_ALLOC_IP="\${ALLOC_IP}" \\
    NEXUS_ALLOC_PORTS="\${ALLOC_PORTS}" \\
    php /tmp/nexus-setup-node.php )"
  NODE_ID="\$(printf '%s' "\${NODE_JSON}" | php -r '$s=stream_get_contents(STDIN); if(preg_match("/\\{.*\\}/s",$s,$m)){$d=json_decode($m[0],true); echo $d["node_id"]??"";}')"
  WINGS_TOKEN="\$(printf '%s' "\${NODE_JSON}" | php -r '$s=stream_get_contents(STDIN); if(preg_match("/\\{.*\\}/s",$s,$m)){$d=json_decode($m[0],true); echo $d["token"]??"";}')"
  ALLOC_TOTAL="\$(printf '%s' "\${NODE_JSON}" | php -r '$s=stream_get_contents(STDIN); if(preg_match("/\\{.*\\}/s",$s,$m)){$d=json_decode($m[0],true); echo $d["allocations_total"]??0;}')"
  ALLOC_CREATED="\$(printf '%s' "\${NODE_JSON}" | php -r '$s=stream_get_contents(STDIN); if(preg_match("/\\{.*\\}/s",$s,$m)){$d=json_decode($m[0],true); echo $d["allocations_created"]??0;}')"

  if [ -z "\${NODE_ID}" ]; then
    echo "[ERREUR_NODE_CREATE] Échec de création de la Node Pterodactyl : \${NODE_JSON}" >&2
    rm -f /tmp/nexus-setup-node.php /tmp/nexus-wings-fallback.yml
    exit 1
  fi

  echo "[Nexus] Location '\${NODE_LOCATION}' et Node '\${NODE_NAME}' (ID=\${NODE_ID}) prêtes. Allocations : \${ALLOC_TOTAL} ports (\${ALLOC_CREATED} créés) sur \${ALLOC_IP}."

  \${SUDO} mkdir -p /etc/pterodactyl
  CONFIGURED_VIA_CLI="0"
  if [ -n "\${WINGS_TOKEN}" ] && [ -x "/usr/local/bin/wings" ]; then
    echo "[Nexus] Exécution de la commande wings configure (--panel-url \${PANEL_URL} --node \${NODE_ID} --token [GENERE])..."
    if (cd /etc/pterodactyl && \${SUDO} /usr/local/bin/wings configure --panel-url "\${PANEL_URL}" --token "\${WINGS_TOKEN}" --node "\${NODE_ID}" --override); then
      CONFIGURED_VIA_CLI="1"
    fi
  fi

  if [ "\${CONFIGURED_VIA_CLI}" != "1" ] && [ -s "/tmp/nexus-wings-fallback.yml" ]; then
    echo "[Nexus] Application directe du fichier /etc/pterodactyl/config.yml généré depuis le Panel..."
    \${SUDO} cp /tmp/nexus-wings-fallback.yml /etc/pterodactyl/config.yml
    \${SUDO} chmod 0600 /etc/pterodactyl/config.yml
  fi

  rm -f /tmp/nexus-setup-node.php /tmp/nexus-wings-fallback.yml

  if [ ! -s "/etc/pterodactyl/config.yml" ]; then
    echo "[ERREUR_WINGS_CONFIG] /etc/pterodactyl/config.yml est absent ou vide après la configuration de la Node." >&2
    exit 1
  fi

  # Ouverture UFW / firewalld pour Wings (8080, 2022) et la plage de ports allouée
  if command -v ufw >/dev/null 2>&1 && \${SUDO} ufw status 2>/dev/null | grep -qi "Status: active"; then
    \${SUDO} ufw allow 8080/tcp >/dev/null 2>&1 || true
    \${SUDO} ufw allow 2022/tcp >/dev/null 2>&1 || true
    for seg in \$(echo "\${ALLOC_PORTS}" | tr ',' ' '); do
      UFW_SEG="\$(echo "\${seg}" | tr '-' ':')"
      \${SUDO} ufw allow "\${UFW_SEG}/tcp" >/dev/null 2>&1 || true
      \${SUDO} ufw allow "\${UFW_SEG}/udp" >/dev/null 2>&1 || true
    done
  fi
  if command -v firewall-cmd >/dev/null 2>&1 && \${SUDO} systemctl is-active --quiet firewalld; then
    \${SUDO} firewall-cmd --permanent --add-port=8080/tcp >/dev/null 2>&1 || true
    \${SUDO} firewall-cmd --permanent --add-port=2022/tcp >/dev/null 2>&1 || true
    for seg in \$(echo "\${ALLOC_PORTS}" | tr ',' ' '); do
      \${SUDO} firewall-cmd --permanent --add-port="\${seg}/tcp" >/dev/null 2>&1 || true
      \${SUDO} firewall-cmd --permanent --add-port="\${seg}/udp" >/dev/null 2>&1 || true
    done
    \${SUDO} firewall-cmd --reload >/dev/null 2>&1 || true
  fi

  echo "[Nexus] Redémarrage de Wings (systemctl restart wings)..."
  \${SUDO} systemctl daemon-reload
  \${SUDO} systemctl enable wings || true
  \${SUDO} systemctl restart wings
  sleep 2
  if \${SUDO} systemctl is-active --quiet wings; then
    echo "[Nexus] Wings redémarré et ACTIF sur Node ID=\${NODE_ID} (\${NODE_NAME})."
  else
    echo "[AVERTISSEMENT] Wings configuré mais service inactif ; logs récents :" >&2
    \${SUDO} journalctl -u wings -n 25 --no-pager 1>&2 2>/dev/null || true
  fi
fi

# 5. Vérification finale des composants ET test HTTP réel du Panel Web (anti-"Welcome to nginx!")
if [ "\${INSTALL_PANEL}" = "1" ]; then
  if [ ! -f "/var/www/pterodactyl/artisan" ]; then
    echo "[ERREUR] Le Panel Pterodactyl n'a pas été trouvé dans /var/www/pterodactyl après l'installation." >&2
    exit 1
  fi

  echo "[Nexus] Test HTTP réel du Panel sur http://127.0.0.1:\${PANEL_PORT}/ (Host: \${PANEL_HOST})..."
  HTTP_CHECK_FILE="/tmp/nexus-ptero-http-check.html"
  rm -f "\${HTTP_CHECK_FILE}"
  HTTP_CODE="\$(curl -sS -o "\${HTTP_CHECK_FILE}" -w "%{http_code}" -L --max-time 15 -H "Host: \${PANEL_HOST}" "http://127.0.0.1:\${PANEL_PORT}/" || echo "000")"
  echo "[Nexus] Code HTTP local du Panel : \${HTTP_CODE}"

  if grep -qiE "Welcome to nginx|If you see this page, the nginx web server is successfully installed|Test Page for.*HTTP Server|Apache2.*Default Page" "\${HTTP_CHECK_FILE}" 2>/dev/null; then
    echo "[ERREUR_NGINX_DEFAULT] Nginx sert toujours la page par défaut 'Welcome to nginx!' au lieu du Panel Pterodactyl !" >&2
    echo "--- Fichiers sites-enabled & conf.d ---" >&2
    ls -la /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 1>&2 2>&1 || true
    echo "--- Directives actives nginx -T ---" >&2
    \${SUDO} nginx -T 2>/dev/null | grep -E "^(# configuration file|.*listen |.*server_name |.*root |.*fastcgi_pass)" | head -n 80 >&2 || true
    rm -f "\${HTTP_CHECK_FILE}"
    exit 1
  fi

  if grep -q "<?php" "\${HTTP_CHECK_FILE}" 2>/dev/null; then
    echo "[ERREUR_PHP_FPM_RAW] Nginx renvoie du code PHP brut au lieu de l'exécuter via PHP-FPM !" >&2
    ls -la /run/php* /run/php-fpm* 1>&2 2>&1 || true
    rm -f "\${HTTP_CHECK_FILE}"
    exit 1
  fi

  case "\${HTTP_CODE}" in
    200|301|302|303|307|308)
      if [ "\${HTTP_CODE}" = "200" ] && ! grep -qiE "pterodactyl|csrf-token|SiteConfiguration|id=\"app\"" "\${HTTP_CHECK_FILE}" 2>/dev/null; then
        echo "[ERREUR_NGINX_DEFAULT] HTTP 200 reçu mais la page ne correspond pas au Panel Pterodactyl (probable vhost/index par défaut)." >&2
        head -c 500 "\${HTTP_CHECK_FILE}" >&2 || true
        echo "" >&2
        ls -la /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 1>&2 2>&1 || true
        rm -f "\${HTTP_CHECK_FILE}"
        exit 1
      fi
      echo "[Nexus] Vérification HTTP Panel validée (HTTP \${HTTP_CODE}, page Pterodactyl active)."
      ;;
    *)
      echo "[ERREUR_HTTP_PANEL] Le Panel Pterodactyl a répondu avec un statut invalide (HTTP \${HTTP_CODE})." >&2
      \${SUDO} tail -n 30 /var/log/nginx/pterodactyl.app-error.log /var/log/nginx/error.log 1>&2 2>/dev/null || true
      \${SUDO} tail -n 30 /var/www/pterodactyl/storage/logs/laravel.log 1>&2 2>/dev/null || true
      rm -f "\${HTTP_CHECK_FILE}"
      exit 1
      ;;
  esac
  rm -f "\${HTTP_CHECK_FILE}"
fi

if [ "\${INSTALL_WINGS}" = "1" ] && [ ! -x "/usr/local/bin/wings" ]; then
  echo "[ERREUR] Le binaire Wings n'a pas été trouvé dans /usr/local/bin/wings après l'installation." >&2
  exit 1
fi

echo "[Nexus] Opération terminée avec succès ! Site Pterodactyl vérifié et prêt sur : \${PANEL_URL}"
`;
}

function netIsIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

function buildCredentials(req: VpsProvisionRequest): PterodactylClientCredentials {
  const rawHost = req.panelDomain || req.ipAddress;
  const { host: hostOnly } = extractHostAndPort(rawHost);
  const useHttps = Boolean(req.enableSsl && !netIsIpLiteral(hostOnly));
  const panelUrl = `${useHttps ? 'https' : 'http'}://${rawHost}`;
  const temporaryPassword =
    req.repairMode || req.nodeOnlyMode
      ? '(Comptes existants conservés)'
      : generateStrongPassword(18);
  const nodeCfg = req.nodeConfig;
  const nodeSetupSummary =
    nodeCfg && nodeCfg.enabled
      ? {
          nodeName: nodeCfg.nodeName,
          locationShort: nodeCfg.locationShort,
          scheme: nodeCfg.scheme,
          behindProxy: nodeCfg.behindProxy,
          public: nodeCfg.public,
          fqdn: nodeCfg.fqdn,
          memoryMb: nodeCfg.memoryMb,
          memoryOverallocate: nodeCfg.memoryOverallocate,
          diskMb: nodeCfg.diskMb,
          diskOverallocate: nodeCfg.diskOverallocate,
          allocationIp: nodeCfg.allocationIp,
          allocationPorts: nodeCfg.allocationPorts,
          wingsConfigureCommandPreview: `cd /etc/pterodactyl && sudo wings configure --panel-url ${panelUrl} --token <AUTO_GENERATED_TOKEN> --node <NODE_ID> --override && sudo systemctl restart wings`,
        }
      : undefined;

  return {
    panelUrl,
    loginEmail: req.clientEmail,
    username: req.clientUsername,
    temporaryPassword,
    wingsNodeFqdn: nodeCfg?.fqdn || hostOnly,
    wingsDaemonPort: 8080,
    sftpHost: req.ipAddress,
    sftpPort: 2022,
    installScope: req.installScope,
    adminNote: req.nodeOnlyMode
      ? `Node '${nodeCfg?.nodeName ?? 'node 1'}' (${nodeCfg?.locationShort ?? 'loc1'}), allocations (${nodeCfg?.allocationIp ?? req.ipAddress} : ${nodeCfg?.allocationPorts ?? '30120-30220'}), token Wings et systemctl restart wings exécutés automatiquement.`
      : req.repairMode
        ? 'VPS réparé et vérifié en HTTP : Nginx (suppression page par défaut), PHP-FPM, permissions et services Pterodactyl sont actifs.'
        : req.installScope === 'panel_and_wings'
          ? `Panel web + démon Wings${nodeSetupSummary ? ` + Node '${nodeSetupSummary.nodeName}' & allocations (${nodeSetupSummary.allocationPorts})` : ''} configurés automatiquement sur la même machine.`
          : req.installScope === 'panel_only'
            ? 'Panel web installé. Pensez à relier un nœud Wings distant dans Administration > Nodes.'
            : 'Démon Wings installé. Copiez le token de configuration depuis votre Panel principal.',
    firstSteps: req.nodeOnlyMode
      ? [
          `Vérifiez dans ${panelUrl}/admin/nodes que la Node "${nodeCfg?.nodeName ?? 'node 1'}" apparaît en ligne (cœur vert).`,
          `Ports alloués sur ${nodeCfg?.allocationIp ?? req.ipAddress} : ${nodeCfg?.allocationPorts ?? '30120-30220'}.`,
          'La commande wings configure avec token généré et systemctl restart wings ont déjà été exécutés sur le VPS.',
        ]
      : req.repairMode
        ? [
            `Actualisez ou ouvrez le site ${panelUrl} dans votre navigateur (Ctrl+F5 si votre navigateur avait mis en cache "Welcome to nginx!").`,
            'Connectez-vous avec votre compte administrateur Pterodactyl existant.',
            `Pour envoyer des fichiers en SFTP, utilisez ${req.ipAddress} sur le port 2022.`,
          ]
        : [
            `Ouvrez le site ${panelUrl} dans votre navigateur.`,
            `Connectez-vous avec l’adresse ${req.clientEmail} (ou l’identifiant ${req.clientUsername}) et le mot de passe temporaire ci-contre.`,
            'Modifiez immédiatement votre mot de passe dans Account > Password.',
            `Pour envoyer des fichiers en SFTP, utilisez ${req.ipAddress} sur le port 2022 avec votre identifiant Pterodactyl.`,
          ],
    nodeSetupSummary,
  };
}

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
}

export async function listProvisionJobs(): Promise<VpsProvisionJob[]> {
  try {
    const raw = await fs.readFile(PROVISION_JOBS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as VpsProvisionJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveProvisionJob(
  job: VpsProvisionJob
): Promise<VpsProvisionJob> {
  await ensureDataDir();
  const existing = await listProvisionJobs();
  const idx = existing.findIndex((j) => j.id === job.id);
  if (idx >= 0) {
    existing[idx] = job;
  } else {
    existing.unshift(job);
  }
  await fs.writeFile(
    PROVISION_JOBS_FILE,
    JSON.stringify(existing.slice(0, 30), null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
  return job;
}

export async function deleteProvisionJob(id: string): Promise<void> {
  await ensureDataDir();
  const existing = await listProvisionJobs();
  const next = existing.filter((j) => j.id !== id);
  await fs.writeFile(
    PROVISION_JOBS_FILE,
    JSON.stringify(next, null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}

function redactSecret(text: string, secrets: (string | undefined)[]): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 4) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out;
}

const activeProvisionControllers = new Map<
  string,
  { abortController: AbortController; killRemote?: () => void }
>();

export function cancelVpsProvisioning(jobId: string): {
  cancelled: boolean;
  message: string;
} {
  const entry = activeProvisionControllers.get(jobId);
  if (!entry) {
    return {
      cancelled: false,
      message: 'Aucune installation active trouvée pour cet identifiant.',
    };
  }
  try {
    entry.killRemote?.();
  } catch {
    // Best-effort remote kill
  }
  if (!entry.abortController.signal.aborted) {
    entry.abortController.abort(
      new Error('Installation arrêtée manuellement par l’administrateur (Kill).')
    );
  }
  return {
    cancelled: true,
    message: 'Signal d’arrêt (Kill) envoyé à l’installation VPS.',
  };
}

function getAbortReasonMessage(signal?: AbortSignal): string {
  if (!signal?.aborted) {
    return 'Installation arrêtée manuellement par l’administrateur (Kill).';
  }
  if (signal.reason instanceof Error && signal.reason.message) {
    return signal.reason.message;
  }
  if (typeof signal.reason === 'string' && signal.reason.trim()) {
    return signal.reason;
  }
  return 'Installation arrêtée manuellement par l’administrateur (Kill).';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error(getAbortReasonMessage(signal));
  }
}

function normalizeSshRemediationCommand(cmd: string): string {
  // Fix "sudo VAR=VAL cmd" or "${SUDO} VAR=VAL cmd" -> "... env VAR=VAL cmd"
  let out = cmd.trim();
  out = out.replace(
    /^(\$\{?SUDO\}?|sudo(?:\s+-E)?)\s+((?:[A-Z_][A-Z0-9_]*=[^\s]+\s+)+)(.+)$/gm,
    '$1 env $2$3'
  );
  return out;
}

function computeErrorFingerprint(lines: string[], errMsg: string): string {
  const relevant = lines
    .filter(
      (l) =>
        /\[STDERR\]|\[ERREUR|\[Diagnostic\]|command not found|exit|failed|error/i.test(
          l
        ) && !l.includes('[SSH] Connecté')
    )
    .slice(-6)
    .join('\n')
    .trim();
  const base = (relevant || errMsg)
    .toLowerCase()
    .replace(/\bline\s+\d+\b/g, 'line N')
    .replace(/\s+/g, ' ')
    .slice(-400);
  return base;
}

async function runSshScript(params: {
  req: VpsProvisionRequest;
  scriptContent: string;
  onLog: (line: string) => void;
  signal?: AbortSignal;
  executionTimeoutMs?: number;
  registerKillHook?: (fn: (() => void) | undefined) => void;
}): Promise<void> {
  const {
    req,
    scriptContent,
    onLog,
    signal,
    executionTimeoutMs = 15 * 60 * 1000,
    registerKillHook,
  } = params;
  throwIfAborted(signal);
  const secretsToRedact = [req.sshPassword, req.sshPrivateKey];

  await new Promise<void>((resolve, reject) => {
    const conn = new SshClient();
    let settled = false;
    let activeStream: {
      close: () => void;
      signal?: (sig: string) => void;
    } | null = null;
    let execTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (execTimer) {
        clearTimeout(execTimer);
        execTimer = null;
      }
      signal?.removeEventListener('abort', onAbort);
      registerKillHook?.(undefined);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const finishResolve = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const killActiveSsh = (reasonMessage: string) => {
      try {
        activeStream?.signal?.('KILL');
      } catch {
        // Ignore if channel does not support signals
      }
      try {
        activeStream?.close();
      } catch {
        // Ignore
      }
      // Best-effort remote process cleanup before closing socket
      try {
        conn.exec(
          'pkill -KILL -f "/tmp/nexus-ptero-install.sh" 2>/dev/null || true; rm -f /tmp/nexus-ptero-install.sh',
          () => {
            try {
              conn.end();
              conn.destroy();
            } catch {
              // Ignore
            }
          }
        );
      } catch {
        try {
          conn.end();
          conn.destroy();
        } catch {
          // Ignore
        }
      }
      setTimeout(() => {
        try {
          conn.destroy();
        } catch {
          // Ignore
        }
      }, 600);
      finishReject(new Error(reasonMessage));
    };

    const onAbort = () => {
      onLog('[Kill] Arrêt forcé de la session SSH et du script distant...');
      killActiveSsh(getAbortReasonMessage(signal));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    registerKillHook?.(() => {
      killActiveSsh('Installation arrêtée manuellement par l’administrateur (Kill).');
    });

    const connectTimeout = setTimeout(() => {
      try {
        conn.end();
        conn.destroy();
      } catch {
        // Ignore
      }
      finishReject(new Error('Délai de connexion SSH dépassé (timeout 25s).'));
    }, 25000);

    conn
      .on('ready', () => {
        clearTimeout(connectTimeout);
        if (signal?.aborted) {
          killActiveSsh(getAbortReasonMessage(signal));
          return;
        }
        onLog(
          `[SSH] Connecté à ${req.sshUser}@${req.ipAddress}:${req.sshPort}. Envoi du script Nexus...`
        );

        execTimer = setTimeout(() => {
          onLog(
            `[Timeout SSH] Durée maximale d’exécution dépassée (${Math.round(executionTimeoutMs / 1000)}s) — arrêt du script.`
          );
          killActiveSsh(
            `Délai d’exécution SSH dépassé (${Math.round(executionTimeoutMs / 1000)}s).`
          );
        }, executionTimeoutMs);

        const encoded = Buffer.from(scriptContent, 'utf8').toString('base64');
        // Fixed static command wrapper with base64 payload — zero unescaped user interpolation
        const remoteCommand = `printf '%s' '${encoded}' | base64 -d > /tmp/nexus-ptero-install.sh && chmod +x /tmp/nexus-ptero-install.sh && bash /tmp/nexus-ptero-install.sh; EXIT_CODE=$?; rm -f /tmp/nexus-ptero-install.sh; exit $EXIT_CODE`;

        conn.exec(remoteCommand, (err, stream) => {
          if (err) {
            conn.end();
            finishReject(err);
            return;
          }
          activeStream = stream;

          let stdoutBuffer = '';
          let stderrBuffer = '';

          stream
            .on('close', (code: number) => {
              if (stdoutBuffer.trim()) {
                onLog(redactSecret(stdoutBuffer.trim(), secretsToRedact));
              }
              if (stderrBuffer.trim()) {
                onLog(
                  `[STDERR] ${redactSecret(stderrBuffer.trim(), secretsToRedact)}`
                );
              }
              conn.end();
              if (signal?.aborted) {
                finishReject(new Error(getAbortReasonMessage(signal)));
                return;
              }
              if (code === 0) {
                finishResolve();
              } else {
                finishReject(
                  new Error(
                    `Le script d’installation Pterodactyl s’est terminé avec le code ${code}.`
                  )
                );
              }
            })
            .on('data', (chunk: Buffer) => {
              stdoutBuffer += chunk.toString('utf8');
              const lines = stdoutBuffer.split('\n');
              stdoutBuffer = lines.pop() ?? '';
              for (const l of lines) {
                if (l.trim()) {
                  onLog(redactSecret(l, secretsToRedact));
                }
              }
            });

          stream.stderr.on('data', (chunk: Buffer) => {
            stderrBuffer += chunk.toString('utf8');
            const lines = stderrBuffer.split('\n');
            stderrBuffer = lines.pop() ?? '';
            for (const l of lines) {
              if (l.trim()) {
                onLog(`[STDERR] ${redactSecret(l, secretsToRedact)}`);
              }
            }
          });
        });
      })
      .on('error', (err) => {
        clearTimeout(connectTimeout);
        finishReject(
          new Error(
            `Échec connexion SSH vers ${req.ipAddress}:${req.sshPort} — ${err.message}`
          )
        );
      })
      .connect({
        host: req.ipAddress,
        port: req.sshPort,
        username: req.sshUser,
        password:
          req.authMethod === 'password' ? req.sshPassword : undefined,
        privateKey:
          req.authMethod === 'private_key' ? req.sshPrivateKey : undefined,
        readyTimeout: 20000,
        keepaliveInterval: 15000,
        keepaliveCountMax: 24,
      });
  });
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new Error(getAbortReasonMessage(signal)));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error(getAbortReasonMessage(signal)));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function verifyExternalPanelHttp(
  panelUrl: string,
  onLog: (line: string) => void
): Promise<void> {
  try {
    const res = await fetch(panelUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.text().catch(() => '');
    const lowerBody = body.toLowerCase();

    if (
      lowerBody.includes('welcome to nginx') ||
      lowerBody.includes('if you see this page, the nginx web server') ||
      lowerBody.includes('test page for') ||
      lowerBody.includes('apache2 ubuntu default page')
    ) {
      throw new Error(
        `[ERREUR_NGINX_DEFAULT] [ERREUR_HTTP_EXTERNE] Le site public ${panelUrl} affiche encore la page par défaut "Welcome to nginx!" (HTTP ${res.status}).`
      );
    }

    if (body.includes('<?php')) {
      throw new Error(
        `[ERREUR_PHP_FPM_RAW] [ERREUR_HTTP_EXTERNE] Le site public ${panelUrl} renvoie du code PHP brut au lieu du Panel.`
      );
    }

    if (res.status >= 400) {
      throw new Error(
        `[ERREUR_HTTP_PANEL] [ERREUR_HTTP_EXTERNE] Le site public ${panelUrl} a répondu avec l’erreur HTTP ${res.status}.`
      );
    }

    onLog(
      `[Vérification HTTP Externe] OK — ${panelUrl} sert bien le Panel Pterodactyl (HTTP ${res.status}).`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('[ERREUR_NGINX_DEFAULT]') ||
      msg.includes('[ERREUR_PHP_FPM_RAW]') ||
      msg.includes('[ERREUR_HTTP_PANEL]') ||
      msg.includes('[ERREUR_HTTP_EXTERNE]')
    ) {
      throw err;
    }
    if (/ECONNREFUSED/i.test(msg)) {
      throw new Error(
        `[ERREUR_HTTP_EXTERNE] Connexion refusée (ECONNREFUSED) depuis l'extérieur sur ${panelUrl} — vérifiez le pare-feu UFW/firewalld et l'écoute Nginx.`
      );
    }
    onLog(
      `[Vérification HTTP Externe] Contrôle local VPS validé ; test externe non concluant depuis cet environnement (${msg}).`
    );
  }
}

export async function runVpsProvisioning(params: {
  rawRequest: Record<string, unknown>;
  onEvent?: (ev: VpsProvisionProgressEvent) => void;
  signal?: AbortSignal;
}): Promise<VpsProvisionJob> {
  const req = await validateAndNormalizeProvisionRequest(params.rawRequest);
  const credentials = buildCredentials(req);
  const installScript = buildPterodactylAutoInstallScript(req, credentials);

  const steps: VpsProvisionStep[] = [
    {
      id: 'validate',
      label: 'Validation de la requête & sécurité réseau',
      status: 'pending',
      detail: `Cible ${req.ipAddress}:${req.sshPort} (${MACHINE_LABELS[req.machineType]})`,
    },
    {
      id: 'prepare',
      label: req.nodeOnlyMode
        ? 'Préparation Node, Location, Allocations & Token Wings'
        : req.repairMode
          ? 'Préparation du diagnostic & réparation autonome'
          : 'Génération des scripts & accès Pterodactyl',
      status: 'pending',
      detail: req.nodeOnlyMode
        ? `Node "${req.nodeConfig?.nodeName ?? 'node 1'}" (${req.nodeConfig?.locationShort ?? 'loc1'}) · Ports ${req.nodeConfig?.allocationPorts ?? '30120-30220'}`
        : req.repairMode
          ? `Cible ${credentials.panelUrl} · Vérification Nginx/PHP/Panel`
          : `Compte ${req.clientEmail} · Portée ${req.installScope}`,
    },
    {
      id: 'install',
      label:
        req.executionMode === 'live_ssh'
          ? req.nodeOnlyMode
            ? 'Création Node, Token wings configure & systemctl restart wings'
            : req.repairMode
              ? 'Connexion SSH, réparation Nginx/Panel & test HTTP réel'
              : 'Connexion SSH et installation sur le VPS'
          : req.executionMode === 'prepare_bundle'
            ? 'Préparation du script autonome multi-OS'
            : 'Simulation de l’installation automatisée',
      status: 'pending',
      detail: req.nodeOnlyMode
        ? `FQDN ${req.nodeConfig?.fqdn ?? req.ipAddress} · RAM ${req.nodeConfig?.memoryMb ?? 1000000} · Disk ${req.nodeConfig?.diskMb ?? 1000000}`
        : 'Panel web, PHP/Nginx, MariaDB, Wings & Node',
    },
    {
      id: 'return',
      label: 'Génération du paquet de connexion client',
      status: 'pending',
      detail: `URL ${credentials.panelUrl} · SFTP ${credentials.sftpHost}:${credentials.sftpPort}`,
    },
  ];

  const job: VpsProvisionJob = {
    id: `vps-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: new Date().toISOString(),
    vpsLabel: req.vpsLabel,
    ipAddress: req.ipAddress,
    sshPort: req.sshPort,
    sshUser: req.sshUser,
    machineType: req.machineType,
    installScope: req.installScope,
    executionMode: req.executionMode,
    repairMode: req.repairMode,
    nodeOnlyMode: req.nodeOnlyMode,
    status: 'running',
    steps,
    logs: [],
    installScript,
  };

  const abortController = new AbortController();
  const controllerEntry: {
    abortController: AbortController;
    killRemote?: () => void;
  } = { abortController };
  activeProvisionControllers.set(job.id, controllerEntry);

  const onExternalAbort = () => {
    controllerEntry.killRemote?.();
    if (!abortController.signal.aborted) {
      abortController.abort(params.signal?.reason);
    }
  };
  if (params.signal) {
    if (params.signal.aborted) {
      onExternalAbort();
    } else {
      params.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const emitStep = (
    id: string,
    status: VpsProvisionStep['status'],
    detail?: string
  ) => {
    const step = job.steps.find((s) => s.id === id);
    if (step) {
      step.status = status;
      if (detail) step.detail = detail;
      params.onEvent?.({ type: 'step', jobId: job.id, step: { ...step } });
    }
  };

  const emitLog = (line: string) => {
    job.logs.push(line);
    params.onEvent?.({ type: 'log', jobId: job.id, logLine: line });
  };

  try {
    await saveProvisionJob(job);
    params.onEvent?.({ type: 'started', jobId: job.id, job });
    throwIfAborted(abortController.signal);

    emitStep('validate', 'running');
    emitLog(
      `[Nexus] Requête reçue pour ${req.vpsLabel} (${req.sshUser}@${req.ipAddress}:${req.sshPort}, OS=${MACHINE_LABELS[req.machineType]}).`
    );
    emitStep('validate', 'completed');

    emitStep('prepare', 'running');
    emitLog(
      `[Nexus] Identifiants générés pour le client ${req.clientEmail} (${req.clientUsername}).`
    );
    emitStep('prepare', 'completed');

    throwIfAborted(abortController.signal);
    emitStep('install', 'running');

    if (req.executionMode === 'live_ssh') {
      const MAX_AUTO_HEAL_ATTEMPTS = 4;
      let sshConsoleLines: string[] = [];
      let sshWasConnected = false;
      const previousAttempts: string[] = [];
      const usedLearnedIds = new Set<string>();
      const executedFixSignatures = new Set<string>();
      let lastErrorFingerprint = '';
      let sameErrorStreak = 0;
      let attemptedEmptyFix = false;
      let lastAppliedLearnedId: string | null = null;
      let lastSolvePlan: VpsAutoSolvePlan | null = null;
      let lastConsoleExcerpt = '';
      let installSucceeded = false;

      const captureSshLog = (line: string) => {
        if (line.includes('[SSH] Connecté')) {
          sshWasConnected = true;
        }
        sshConsoleLines.push(line);
        if (sshConsoleLines.length > 400) {
          sshConsoleLines = sshConsoleLines.slice(-300);
        }
        emitLog(line);
      };

      for (let attempt = 1; attempt <= MAX_AUTO_HEAL_ATTEMPTS; attempt++) {
        throwIfAborted(abortController.signal);
        sshWasConnected = false;
        sshConsoleLines = [];
        emitStep(
          'install',
          'running',
          attempt === 1
            ? 'Connexion SSH et installation sur le VPS...'
            : `Tentative ${attempt}/${MAX_AUTO_HEAL_ATTEMPTS} après auto-résolution IA + Web...`
        );

        try {
          await runSshScript({
            req,
            scriptContent: installScript,
            onLog: captureSshLog,
            signal: abortController.signal,
            executionTimeoutMs: 15 * 60 * 1000,
            registerKillHook: (fn) => {
              controllerEntry.killRemote = fn;
            },
          });
          throwIfAborted(abortController.signal);
          if (req.installScope !== 'wings_only' && !req.nodeOnlyMode) {
            await verifyExternalPanelHttp(credentials.panelUrl, captureSshLog);
          }
          installSucceeded = true;

          if (lastAppliedLearnedId) {
            await markLearnedSolutionOutcome(lastAppliedLearnedId, true);
            emitLog(
              `[Mémoire Nexus] Correctif appris validé avec succès sur le VPS (taux de réussite mis à jour).`
            );
          } else if (lastSolvePlan) {
            await recordLearnedSolution({
              domain: 'vps_ptero',
              errorSignature: lastSolvePlan.errorSignature,
              sampleError: lastConsoleExcerpt,
              diagnosis: lastSolvePlan.diagnosis,
              fixSummary: lastSolvePlan.explanation,
              remediationCommands: lastSolvePlan.remediationCommands,
              sources: lastSolvePlan.internetSources,
              succeeded: true,
            });
            emitLog(
              `[Mémoire Nexus] Nouvelle solution enregistrée pour "${lastSolvePlan.errorSignature}" afin d'éviter cette erreur à l'avenir.`
            );
          }
          break;
        } catch (sshErr) {
          throwIfAborted(abortController.signal);

          const errMsg =
            sshErr instanceof Error ? sshErr.message : String(sshErr);

          if (!sshConsoleLines.some((l) => l.includes(errMsg))) {
            captureSshLog(`[Diagnostic] ${errMsg}`);
          }

          if (lastAppliedLearnedId) {
            await markLearnedSolutionOutcome(lastAppliedLearnedId, false);
            lastAppliedLearnedId = null;
          }

          if (!sshWasConnected && attempt >= 2) {
            throw sshErr;
          }

          if (attempt >= MAX_AUTO_HEAL_ATTEMPTS) {
            throw sshErr;
          }

          const fingerprint = computeErrorFingerprint(sshConsoleLines, errMsg);
          if (fingerprint && fingerprint === lastErrorFingerprint) {
            sameErrorStreak += 1;
          } else {
            lastErrorFingerprint = fingerprint;
            sameErrorStreak = 1;
          }

          if (sameErrorStreak >= 2) {
            emitLog(
              `[Auto-Résolution Nexus] La même erreur persiste après réparation (${sameErrorStreak} fois de suite) — arrêt de la boucle auto-fix pour éviter toute boucle infinie.`
            );
            throw sshErr;
          }

          const consoleExcerpt =
            sshConsoleLines.slice(-120).join('\n').trim() || errMsg;
          lastConsoleExcerpt = consoleExcerpt;

          emitLog(
            `[Auto-Résolution Nexus] Échec détecté (tentative ${attempt}/${MAX_AUTO_HEAL_ATTEMPTS}). Lecture autonome de la console (${sshConsoleLines.length} lignes) et recherche de solution...`
          );

          const learnedMatches = await findMatchingLearnedSolutions(
            'vps_ptero',
            consoleExcerpt,
            4
          );
          const unusedLearned = learnedMatches.find(
            (m) =>
              !usedLearnedIds.has(m.solution.id) &&
              sanitizeRemediationCommands(m.solution.remediationCommands ?? [])
                .length > 0
          );

          let commandsToRun: string[] = [];
          let remedySummary = '';

          if (unusedLearned) {
            const sol = unusedLearned.solution;
            usedLearnedIds.add(sol.id);
            lastAppliedLearnedId = sol.id;
            lastSolvePlan = null;
            commandsToRun = sanitizeRemediationCommands(
              sol.remediationCommands ?? []
            ).map(normalizeSshRemediationCommand);
            remedySummary = `${sol.diagnosis} (${sol.fixSummary})`;
            emitLog(
              `[Mémoire Nexus] Solution apprise reconnue : "${sol.errorSignature}" (réussie ${sol.timesSucceeded} fois) — application automatique...`
            );
            for (const src of sol.sources ?? []) {
              emitLog(`[Source Internet mémorisée] ${src.title} — ${src.uri}`);
            }
          } else {
            const learnedHints = learnedMatches.map(
              (m) =>
                `${m.solution.errorSignature}: ${m.solution.fixSummary}`
            );
            const plan = await diagnoseAndSolveVpsErrorWithAi({
              machineType: req.machineType,
              installScope: req.installScope,
              panelUrl: credentials.panelUrl,
              consoleOutput: consoleExcerpt,
              attemptNumber: attempt,
              learnedHints,
              previousAttempts,
            });
            throwIfAborted(abortController.signal);
            lastSolvePlan = plan;
            commandsToRun = sanitizeRemediationCommands(
              plan.remediationCommands
            ).map(normalizeSshRemediationCommand);
            remedySummary = `${plan.diagnosis} => ${plan.explanation}`;
            emitLog(`[Diagnostic IA & Internet] ${plan.diagnosis}`);
            emitLog(`[Solution proposée] ${plan.explanation}`);
            for (const src of plan.internetSources) {
              emitLog(`[Source Internet] ${src.title} — ${src.uri}`);
            }
          }

          previousAttempts.push(
            `${remedySummary} | Cmds: ${commandsToRun.join(' ; ')}`
          );

          if (!sshWasConnected) {
            emitLog(
              `[Auto-Résolution Nexus] Connexion SSH instable, nouvelle tentative dans 2s...`
            );
            await sleep(2000, abortController.signal);
            continue;
          }

          if (commandsToRun.length > 0) {
            const fixSignature = commandsToRun.join('\n');
            if (executedFixSignatures.has(fixSignature)) {
              emitLog(
                `[Auto-Résolution Nexus] Les mêmes commandes de réparation ont déjà été exécutées sans succès — arrêt de l’auto-fix.`
              );
              throw sshErr;
            }
            executedFixSignatures.add(fixSignature);

            const fixScript = [
              '#!/usr/bin/env bash',
              'set +e',
              'export DEBIAN_FRONTEND=noninteractive',
              'export COMPOSER_ALLOW_SUPERUSER=1',
              'export COMPOSER_MEMORY_LIMIT=-1',
              'if [ "$(id -u)" -ne 0 ]; then SUDO="sudo -E"; else SUDO=""; fi',
              'echo "[Nexus Auto-Fix] Exécution des commandes de réparation..."',
              ...commandsToRun.map((cmd) => cmd),
              'exit 0',
            ].join('\n');

            emitLog(
              `[Auto-Fix SSH] Exécution de ${commandsToRun.length} commande(s) corrective(s) sur le VPS...`
            );
            await runSshScript({
              req,
              scriptContent: fixScript,
              onLog: captureSshLog,
              signal: abortController.signal,
              executionTimeoutMs: 4 * 60 * 1000,
              registerKillHook: (fn) => {
                controllerEntry.killRemote = fn;
              },
            }).catch((fixErr) => {
              throwIfAborted(abortController.signal);
              emitLog(
                `[Avertissement Auto-Fix] ${
                  fixErr instanceof Error ? fixErr.message : String(fixErr)
                }`
              );
            });
          } else {
            if (attemptedEmptyFix) {
              emitLog(
                `[Auto-Résolution Nexus] Aucune commande de réparation applicable — arrêt de l’auto-fix.`
              );
              throw sshErr;
            }
            attemptedEmptyFix = true;
            emitLog(
              `[Auto-Résolution Nexus] Aucune commande shell sûre générée, dernière tentative directe...`
            );
          }

          await sleep(1500, abortController.signal);
        }
      }

      if (!installSucceeded) {
        throw new Error(
          `Échec de l'installation Pterodactyl après ${MAX_AUTO_HEAL_ATTEMPTS} tentatives d'auto-résolution.`
        );
      }

      emitStep(
        'install',
        'completed',
        'Installation SSH réussie sur le VPS.'
      );
    } else if (req.executionMode === 'prepare_bundle') {
      emitLog(
        `[Nexus] Script d’installation autonome généré (${installScript.length} octets) pour ${MACHINE_LABELS[req.machineType]}.`
      );
      emitStep(
        'install',
        'completed',
        'Script prêt à être exécuté sur le VPS client.'
      );
    } else {
      const simLines = [
        `[Nexus Sim] Vérification du système ${MACHINE_LABELS[req.machineType]}... OK`,
        '[Nexus Sim] Installation Docker CE, MariaDB, Redis, PHP 8.3 et Nginx...',
        `[Nexus Sim] Déploiement Pterodactyl (${req.installScope}) sur ${credentials.panelUrl}...`,
        `[Nexus Sim] Création de l’utilisateur admin client ${req.clientUsername} (${req.clientEmail})...`,
        `[Nexus Sim] Ouverture SFTP ${req.ipAddress}:2022 et démon Wings :8080... OK`,
      ];
      for (const line of simLines) {
        throwIfAborted(abortController.signal);
        emitLog(line);
        await sleep(220, abortController.signal);
      }
      emitStep(
        'install',
        'completed',
        'Simulation complète validée (prête pour SSH réel).'
      );
    }

    emitStep('return', 'running');
    job.clientCredentials = credentials;
    job.status = 'completed';
    job.completedAt = new Date().toISOString();
    emitLog(
      `[Nexus] Installation terminée. Identifiants prêts pour ${credentials.panelUrl}.`
    );
    emitStep('return', 'completed');

    await saveProvisionJob(job);
    params.onEvent?.({ type: 'complete', jobId: job.id, job });
    return job;
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Erreur lors de l’installation automatisée sur le VPS.';
    job.status = 'failed';
    job.errorMessage = msg;
    job.completedAt = new Date().toISOString();
    emitStep('install', 'error', msg);
    emitLog(`[ERREUR] ${msg}`);
    await saveProvisionJob(job);
    params.onEvent?.({ type: 'error', jobId: job.id, error: msg, job });
    throw err;
  } finally {
    params.signal?.removeEventListener('abort', onExternalAbort);
    activeProvisionControllers.delete(job.id);
  }
}
