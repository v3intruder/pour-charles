import type {
  FiveMBlueprint,
  ServerBlueprint,
  WorkspaceTab,
} from '../types/craftpilot';
import type {
  ControlFolderDefinition,
  ControlModuleDefinition,
} from '../modules/registry';

export type SmartSearchItemKind = 'action' | 'module' | 'folder' | 'project';

export type SmartSearchSpecialAction =
  | 'new_minecraft_server'
  | 'new_fivem_server'
  | 'open_connect_modal';

export interface SmartSearchResult {
  id: string;
  kind: SmartSearchItemKind;
  kindLabel: string;
  title: string;
  subtitle: string;
  breadcrumb: string;
  score: number;
  matchReason: string;
  targetTab?: WorkspaceTab;
  targetFolderId?: string | null;
  blueprintId?: string;
  specialAction?: SmartSearchSpecialAction;
}

interface SearchCandidate {
  id: string;
  kind: SmartSearchItemKind;
  kindLabel: string;
  title: string;
  subtitle: string;
  breadcrumb: string;
  keywords: string[];
  intentGroups?: string[][];
  targetTab?: WorkspaceTab;
  targetFolderId?: string | null;
  blueprintId?: string;
  specialAction?: SmartSearchSpecialAction;
  priorityBoost?: number;
}

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`"_./\\-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(input: string): string[] {
  const norm = normalizeSearchText(input);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length > 0);
}

/**
 * Damerau-Levenshtein distance for typo-tolerant admin search
 */
function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        best = Math.min(best, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = best;
    }
  }
  return dp[m][n];
}

const SYNONYM_MAP: Record<string, string[]> = {
  mdp: ['mot', 'passe', 'password', 'compte', 'securite'],
  password: ['mot', 'passe', 'mdp', 'compte'],
  pass: ['passe', 'mdp', 'compte'],
  login: ['utilisateur', 'compte', 'connexion', 'admin'],
  user: ['utilisateur', 'compte', 'profil', 'admin'],
  username: ['utilisateur', 'nom', 'compte'],
  profil: ['compte', 'utilisateur', 'admin'],
  ptero: ['pterodactyl', 'panel', 'console'],
  pterodactil: ['pterodactyl'],
  pterodactyle: ['pterodactyl'],
  panel: ['pterodactyl', 'serveur', 'console'],
  panneau: ['panel', 'pterodactyl'],
  wings: ['pterodactyl', 'vps', 'noeud', 'node'],
  ssh: ['vps', 'machine', 'installation', 'pterodactyl'],
  vps: ['machine', 'ssh', 'hebergement', 'pterodactyl', 'installer'],
  stat: ['statistiques', 'stats', 'entreprise', 'parc', 'chiffre', 'revenus'],
  stats: ['statistiques', 'entreprise', 'parc', 'chiffres', 'revenus'],
  chiffre: ['statistiques', 'revenus', 'entreprise', 'clients'],
  chiffres: ['statistiques', 'revenus', 'entreprise', 'clients'],
  revenu: ['statistiques', 'entreprise', 'clients', 'facturation'],
  revenus: ['statistiques', 'entreprise', 'clients', 'facturation'],
  argent: ['revenus', 'statistiques', 'entreprise'],
  facturation: ['statistiques', 'revenus', 'entreprise', 'clients'],
  entreprise: ['statistiques', 'parc', 'api', 'domaines', 'clients'],
  parc: ['statistiques', 'machines', 'serveurs', 'inventaire'],
  cpu: ['statistiques', 'charge', 'ram', 'machines', 'console'],
  ram: ['statistiques', 'memoire', 'serveur', 'machines'],
  memoire: ['ram', 'statistiques', 'serveur'],
  bug: ['erreur', 'crash', 'reparer', 'diagnostic', 'console'],
  erreur: ['crash', 'reparer', 'diagnostic', 'console', 'logs'],
  crash: ['erreur', 'reparer', 'auto', 'diagnostic', 'console'],
  fix: ['reparer', 'corriger', 'erreur', 'crash'],
  reparer: ['auto', 'crash', 'console', 'faute', 'corriger'],
  faute: ['typo', 'renommer', 'fichier', 'corriger'],
  typo: ['faute', 'renommer', 'fichier', 'corriger'],
  ortographe: ['faute', 'typo', 'renommer', 'fichier'],
  orthographe: ['faute', 'typo', 'renommer', 'fichier'],
  renommer: ['faute', 'typo', 'fichier', 'dossier'],
  zip: ['archive', 'pack', 'client', 'mods', 'telecharger'],
  pack: ['zip', 'modpack', 'client', 'mods'],
  modpack: ['minecraft', 'architecte', 'modrinth', 'mods', 'zip'],
  mod: ['mods', 'modrinth', 'minecraft', 'zip'],
  mods: ['modrinth', 'minecraft', 'zip', 'pack', 'client'],
  plugin: ['plugins', 'paper', 'purpur', 'modrinth'],
  plugins: ['paper', 'purpur', 'modrinth'],
  cle: ['api', 'token', 'domaine', 'passerelle', 'site'],
  cles: ['api', 'token', 'domaine', 'passerelle', 'site'],
  key: ['cle', 'api', 'token'],
  token: ['cle', 'api', 'passerelle'],
  site: ['domaine', 'web', 'api', 'passerelle', 'webhook'],
  web: ['site', 'domaine', 'api', 'passerelle'],
  domaine: ['site', 'api', 'passerelle', 'cors'],
  webhook: ['api', 'vps', 'passerelle', 'site'],
  log: ['logs', 'journal', 'audit', 'historique', 'console'],
  logs: ['journal', 'audit', 'historique', 'console'],
  historique: ['logs', 'journal', 'audit'],
  trace: ['logs', 'journal', 'audit'],
  sandbox: ['test', 'personnel', 'panel', 'sauvegarde'],
  test: ['sandbox', 'personnel', 'panel', 'projets'],
  sauvegarde: ['test', 'personnel', 'sandbox', 'projets', 'api'],
  machine: ['machines', 'vps', 'inventaire', 'panel', 'serveur'],
  machines: ['vps', 'inventaire', 'panel', 'projets', 'parc'],
  inventaire: ['projets', 'machines', 'test'],
  projet: ['projets', 'machines', 'serveur', 'minecraft'],
  projets: ['machines', 'inventaire', 'serveurs'],
  ia: ['assistant', 'atelier', 'gemini', 'commande', 'config'],
  ai: ['ia', 'assistant', 'atelier', 'config'],
  config: ['fichier', 'yaml', 'json', 'properties', 'atelier'],
  dossier: ['dossiers', 'categorie', 'organiser', 'modules'],
  dossiers: ['categorie', 'categories', 'organiser', 'modules'],
  categorie: ['dossiers', 'organiser', 'modules'],
  categories: ['dossiers', 'organiser', 'modules'],
  nouveau: ['creer', 'serveur', 'minecraft'],
  creer: ['nouveau', 'serveur', 'minecraft', 'dossier'],
  sav: ['support', 'ticket', 'tickets', 'client', 'service', 'repondre'],
  ticket: ['tickets', 'sav', 'support', 'client', 'service', 'repondre'],
  tickets: ['ticket', 'sav', 'support', 'client', 'service', 'repondre'],
  support: ['sav', 'ticket', 'tickets', 'client', 'service', 'repondre'],
  client: ['support', 'sav', 'ticket', 'service', 'vps'],
  repondre: ['support', 'sav', 'ticket', 'client'],
  manque: ['manquant', 'manquantes', 'completude', 'audit', 'verifier', 'prerequis'],
  manquant: ['manque', 'manquantes', 'completude', 'audit', 'verifier', 'prerequis'],
  manquante: ['manquantes', 'manque', 'completude', 'audit', 'verifier'],
  manquantes: ['manque', 'completude', 'audit', 'verifier', 'prerequis'],
  completude: ['manquantes', 'audit', 'verifier', 'prerequis', 'controle'],
  prerequis: ['manquantes', 'completude', 'audit', 'verifier'],
  verifier: ['audit', 'completude', 'manquantes', 'controle'],
  controle: ['audit', 'completude', 'manquantes', 'bot', 'verifier'],
  docker: ['stacks', 'stack', 'vps', 'installer', 'compose'],
  nginx: ['stacks', 'stack', 'ssl', 'https', 'vps', 'certbot'],
  ssl: ['nginx', 'certbot', 'https', 'stacks', 'vps'],
  https: ['ssl', 'nginx', 'certbot', 'stacks', 'vps'],
  mariadb: ['stacks', 'base', 'mysql', 'phpmyadmin', 'vps'],
  mysql: ['mariadb', 'phpmyadmin', 'stacks', 'vps'],
  postgres: ['postgresql', 'redis', 'stacks', 'vps'],
  postgresql: ['postgres', 'redis', 'stacks', 'vps'],
  redis: ['postgresql', 'stacks', 'vps'],
  ufw: ['firewall', 'fail2ban', 'parefeu', 'securite', 'stacks', 'vps'],
  fail2ban: ['firewall', 'ufw', 'securite', 'stacks', 'vps'],
  firewall: ['ufw', 'fail2ban', 'securite', 'stacks', 'vps'],
  parefeu: ['firewall', 'ufw', 'fail2ban', 'securite', 'stacks', 'vps'],
  sonde: ['telemetrie', 'monitoring', 'agent', 'stacks', 'vps', 'stats'],
  monitoring: ['sonde', 'telemetrie', 'stats', 'vps'],
  node: ['nodejs', 'pm2', 'stacks', 'vps'],
  nodejs: ['node', 'pm2', 'stacks', 'vps'],
  pm2: ['nodejs', 'stacks', 'vps'],
  stack: ['stacks', 'docker', 'nginx', 'vps', 'installer'],
  stacks: ['stack', 'docker', 'nginx', 'mariadb', 'postgresql', 'ufw', 'vps', 'installer'],
  bot: ['ia', 'copilote', 'assistant', 'controle', 'nexus'],
  copilote: ['bot', 'ia', 'assistant', 'controle', 'nexus'],
  fivem: ['gta', 'gtav', 'rp', 'roleplay', 'qbox', 'qbcore', 'esx', 'cfx', 'txadmin'],
  gta: ['fivem', 'gtav', 'rp', 'roleplay', 'qbox', 'qbcore', 'esx'],
  gtav: ['fivem', 'gta', 'rp', 'roleplay'],
  rp: ['fivem', 'gta', 'roleplay', 'qbox', 'qbcore', 'esx'],
  roleplay: ['fivem', 'gta', 'rp', 'qbox', 'qbcore', 'esx'],
  qbox: ['fivem', 'qbx', 'qbcore', 'rp', 'framework'],
  qbx: ['qbox', 'fivem', 'framework'],
  qbcore: ['fivem', 'qbox', 'esx', 'framework'],
  esx: ['fivem', 'qbox', 'qbcore', 'framework'],
  cfx: ['fivem', 'txadmin', 'licensekey', 'server.cfg', 'onesync'],
  txadmin: ['fivem', 'cfx', 'recipe', 'console'],
  oxmysql: ['fivem', 'mysql', 'mariadb', 'sql', 'database', 'ox'],
  ox: ['fivem', 'oxmysql', 'ox_lib', 'ox_inventory', 'qbox'],
  onesync: ['fivem', 'cfx', 'slots', 'gamebuild'],
  ressource: ['ressources', 'fivem', 'script', 'mapping', 'fxmanifest'],
  ressources: ['ressource', 'fivem', 'script', 'mapping', 'fxmanifest', 'zip'],
  mapping: ['mlo', 'fivem', 'ressources'],
  mlo: ['mapping', 'fivem', 'ressources'],
  fxmanifest: ['fivem', 'ressource', 'faute', 'typo'],
  capacite: ['capacites', 'resume', 'long', 'detail', 'update', 'updates', 'changelog', 'faire', 'manuel'],
  capacites: ['capacite', 'resume', 'long', 'detail', 'update', 'updates', 'changelog', 'faire', 'manuel'],
  update: ['updates', 'maj', 'nouveaute', 'nouveautes', 'changelog', 'capacites', 'edition'],
  updates: ['update', 'maj', 'nouveaute', 'nouveautes', 'changelog', 'capacites'],
  maj: ['update', 'updates', 'nouveautes', 'changelog', 'capacites'],
  nouveaute: ['nouveautes', 'update', 'updates', 'changelog', 'capacites'],
  nouveautes: ['nouveaute', 'update', 'updates', 'changelog', 'capacites'],
  changelog: ['update', 'updates', 'capacites', 'nouveautes', 'historique'],
  resume: ['capacites', 'long', 'detail', 'documentation', 'manuel'],
  documentation: ['capacites', 'manuel', 'guide', 'resume', 'long'],
  guide: ['capacites', 'manuel', 'documentation', 'resume'],
  manuel: ['capacites', 'documentation', 'guide', 'resume', 'long'],
};

function expandQueryTokens(tokens: string[]): {
  primary: string[];
  expanded: string[];
} {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    const syns = SYNONYM_MAP[tok];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return {
    primary: tokens,
    expanded: Array.from(expanded),
  };
}

const DIRECT_ACTION_CANDIDATES: SearchCandidate[] = [
  {
    id: 'act-stats',
    kind: 'action',
    kindLabel: 'Bouton / Vue directe',
    title: 'Statistiques Entreprise & Parc Serveurs',
    subtitle:
      'Revenus, clients, charge RAM/CPU/Disque et tableau de tous les serveurs actuels.',
    breadcrumb: 'Statistiques Entreprise',
    keywords: [
      'statistiques',
      'stats',
      'entreprise',
      'hebergement',
      'parc',
      'serveurs',
      'actuels',
      'revenus',
      'mrr',
      'clients',
      'abonnements',
      'tickets',
      'ram',
      'cpu',
      'disque',
      'capacite',
      'joueurs',
      'tps',
      'telemetrie',
      'analytics',
    ],
    intentGroups: [
      ['statistiques', 'entreprise'],
      ['stats', 'parc'],
      ['revenus', 'clients'],
    ],
    targetTab: 'stats',
    priorityBoost: 12,
  },
  {
    id: 'act-new-mc',
    kind: 'action',
    kindLabel: 'Action rapide',
    title: 'Créer un nouveau serveur Minecraft',
    subtitle:
      'Lancer l’architecte pour concevoir un serveur Fabric, Paper, NeoForge ou modpack.',
    breadcrumb: 'Serveurs de Jeux > Minecraft > Architecte',
    keywords: [
      'creer',
      'nouveau',
      'serveur',
      'minecraft',
      'architecte',
      'fabric',
      'paper',
      'neoforge',
      'forge',
      'purpur',
      'modpack',
      'generer',
    ],
    intentGroups: [
      ['creer', 'serveur'],
      ['nouveau', 'minecraft'],
    ],
    targetTab: 'architect',
    specialAction: 'new_minecraft_server',
    priorityBoost: 10,
  },
  {
    id: 'act-client-zip',
    kind: 'action',
    kindLabel: 'Bouton direct',
    title: 'Télécharger le pack .zip client des mods',
    subtitle:
      'Bouton d’installation en 1 clic de tous les mods client pour les joueurs.',
    breadcrumb: 'Minecraft > Architecte > Export Pack Client .zip',
    keywords: [
      'telecharger',
      'zip',
      'pack',
      'client',
      'mods',
      'joueurs',
      'installer',
      'archive',
      'bouton',
    ],
    intentGroups: [
      ['zip', 'mods'],
      ['pack', 'client'],
      ['telecharger', 'mods'],
    ],
    targetTab: 'architect',
    priorityBoost: 11,
  },
  {
    id: 'act-connect-ptero',
    kind: 'action',
    kindLabel: 'Fenêtre directe',
    title: 'Connecter / changer de panel Pterodactyl (API)',
    subtitle:
      'Ouvrir la fenêtre de connexion URL + ID serveur + clé API Client ou revenir au test.',
    breadcrumb: 'Connexion Pterodactyl',
    keywords: [
      'connecter',
      'changer',
      'panel',
      'pterodactyl',
      'api',
      'client',
      'liaison',
      'url',
      'lier',
      'server',
    ],
    intentGroups: [
      ['connecter', 'pterodactyl'],
      ['changer', 'panel'],
      ['lier', 'panel'],
    ],
    specialAction: 'open_connect_modal',
    priorityBoost: 11,
  },
  {
    id: 'act-support-sav',
    kind: 'action',
    kindLabel: 'Service Client IA',
    title: 'Service Client, Tickets SAV & Réponses IA',
    subtitle:
      'Trier automatiquement les tickets clients, repérer les infos manquantes et générer des réponses avec Nexus IA.',
    breadcrumb: 'IA, API & Domaines > Service Client IA',
    keywords: [
      'support',
      'sav',
      'service',
      'client',
      'clients',
      'ticket',
      'tickets',
      'repondre',
      'reponse',
      'demande',
      'incident',
      'aide',
      'triage',
    ],
    intentGroups: [
      ['service', 'client'],
      ['ticket', 'sav'],
      ['repondre', 'client'],
    ],
    targetTab: 'support',
    priorityBoost: 13,
  },
  {
    id: 'act-completeness-audit',
    kind: 'action',
    kindLabel: 'Contrôle Global',
    title: 'Contrôle & Informations Manquantes (Score & Auto-Fix)',
    subtitle:
      'Détecter tout ce qui manque (sécurité, serveurs Minecraft, VPS, télémétrie, SAV) et réparer en 1 clic.',
    breadcrumb: 'Administration & Sécurité > Contrôle Infos Manquantes',
    keywords: [
      'manque',
      'manquant',
      'manquantes',
      'completude',
      'audit',
      'controle',
      'verifier',
      'prerequis',
      'oublie',
      'oubli',
      'autofix',
      'reparer',
      'diagnostic',
    ],
    intentGroups: [
      ['infos', 'manquantes'],
      ['informations', 'manquantes'],
      ['qui', 'manque'],
      ['audit', 'completude'],
    ],
    targetTab: 'completeness',
    priorityBoost: 13,
  },
  {
    id: 'act-vps-install',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Auto-Installer Pterodactyl & Stacks (Docker, Nginx, DB, Sonde)',
    subtitle:
      'Installer automatiquement Pterodactyl, Docker, Nginx+SSL, MariaDB, PostgreSQL, Firewall UFW/Fail2Ban, Node.js ou la Sonde Nexus sur un VPS.',
    breadcrumb: 'Infrastructure VPS & Pterodactyl > Auto-Installation VPS & Stacks',
    keywords: [
      'installer',
      'installation',
      'auto',
      'vps',
      'pterodactyl',
      'wings',
      'ssh',
      'ubuntu',
      'debian',
      'rocky',
      'almalinux',
      'client',
      'webhook',
      'provision',
      'docker',
      'compose',
      'nginx',
      'certbot',
      'ssl',
      'https',
      'mariadb',
      'mysql',
      'postgresql',
      'postgres',
      'redis',
      'ufw',
      'fail2ban',
      'firewall',
      'parefeu',
      'nodejs',
      'pm2',
      'java',
      'sonde',
      'stacks',
      'stack',
    ],
    intentGroups: [
      ['installer', 'vps'],
      ['pterodactyl', 'vps'],
      ['installer', 'docker'],
      ['installer', 'nginx'],
      ['installer', 'postgresql'],
      ['installer', 'stacks'],
      ['ssh', 'vps'],
      ['wings', 'vps'],
    ],
    targetTab: 'ptero-provision',
    priorityBoost: 12,
  },
  {
    id: 'act-console-heal',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Console Pterodactyl & Auto-Réparation Crash',
    subtitle:
      'Démarrer/arrêter, copier une erreur console et laisser Nexus réparer automatiquement.',
    breadcrumb: 'Serveurs de Jeux > Console & Auto-Réparation',
    keywords: [
      'console',
      'crash',
      'reparer',
      'auto',
      'diagnostic',
      'erreur',
      'deployer',
      'demarrer',
      'power',
      'sftp',
      'pterodactyl',
      'logs',
    ],
    intentGroups: [
      ['reparer', 'crash'],
      ['erreur', 'console'],
      ['deployer', 'pterodactyl'],
    ],
    targetTab: 'console',
    priorityBoost: 10,
  },
  {
    id: 'act-files-typo',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Fichiers, Configs & Correction des fautes de frappe',
    subtitle:
      'Analyser les fichiers inconnus d’un serveur, renommer les fautes et éditer server.properties.',
    breadcrumb: 'Minecraft > Fichiers, Configs & Typo',
    keywords: [
      'fichiers',
      'fichier',
      'config',
      'properties',
      'yaml',
      'json',
      'faute',
      'frappe',
      'typo',
      'renommer',
      'analyser',
      'inconnu',
      'eula',
      'dossier',
      'export',
    ],
    intentGroups: [
      ['faute', 'frappe'],
      ['renommer', 'fichier'],
      ['analyser', 'fichier'],
    ],
    targetTab: 'files',
    priorityBoost: 11,
  },
  {
    id: 'act-inventory',
    kind: 'action',
    kindLabel: 'Vue directe',
    title: 'Projets, Panel de Test Personnel & Machines',
    subtitle:
      'Voir tous les projets créés, votre fichier de test personnel admin, VPS et API Ptero enregistrées.',
    breadcrumb: 'Serveurs de Jeux > Projets, Tests & Machines',
    keywords: [
      'projets',
      'projet',
      'machines',
      'machine',
      'test',
      'personnel',
      'sandbox',
      'sauvegarde',
      'inventaire',
      'toutes',
      'acces',
      'lier',
      'ptero',
      'ajouter',
    ],
    intentGroups: [
      ['panel', 'test'],
      ['test', 'personnel'],
      ['projets', 'machines'],
      ['ajouter', 'machine'],
    ],
    targetTab: 'inventory',
    priorityBoost: 11,
  },
  {
    id: 'act-api-gateway',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Passerelle API Entreprise & Domaines connectés',
    subtitle:
      'Créer des clés API pour vos sites web, autoriser des domaines CORS et tester /api/nexus/v1.',
    breadcrumb: 'IA, API & Domaines > Passerelle API',
    keywords: [
      'api',
      'passerelle',
      'cle',
      'cles',
      'token',
      'domaine',
      'domaines',
      'site',
      'web',
      'cors',
      'connecter',
      'entreprise',
      'help',
      'webhook',
      'telemetrie',
    ],
    intentGroups: [
      ['cle', 'api'],
      ['connecter', 'site'],
      ['domaine', 'api'],
    ],
    targetTab: 'api-gateway',
    priorityBoost: 11,
  },
  {
    id: 'act-account',
    kind: 'action',
    kindLabel: 'Paramètres Admin',
    title: 'Compte Administrateur, Nom d’utilisateur & Mot de passe',
    subtitle:
      'Modifier votre nom d’utilisateur, libellé admin ou mot de passe maître Nexus.',
    breadcrumb: 'Administration & Sécurité > Mon compte',
    keywords: [
      'compte',
      'administrateur',
      'admin',
      'mot',
      'passe',
      'mdp',
      'password',
      'utilisateur',
      'username',
      'profil',
      'changer',
      'identifiant',
      'securite',
    ],
    intentGroups: [
      ['mot', 'passe'],
      ['nom', 'utilisateur'],
      ['compte', 'admin'],
    ],
    targetTab: 'account',
    priorityBoost: 11,
  },
  {
    id: 'act-audit-logs',
    kind: 'action',
    kindLabel: 'Journal .log',
    title: 'Journal d’activité & Fichier nexus-audit.log',
    subtitle:
      'Lire l’historique de chaque action Admin, Nexus IA et API ou télécharger le fichier .log.',
    breadcrumb: 'Administration & Sécurité > Logs',
    keywords: [
      'logs',
      'log',
      'audit',
      'journal',
      'historique',
      'activite',
      'telecharger',
      'exporter',
      'actions',
      'trace',
    ],
    intentGroups: [
      ['fichier', 'log'],
      ['journal', 'audit'],
    ],
    targetTab: 'audit-logs',
    priorityBoost: 10,
  },
  {
    id: 'act-catalog',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Catalogue Modrinth (Mods, Plugins, Modpacks, Datapacks)',
    subtitle:
      'Rechercher manuellement sur Modrinth et ajouter avec résolution automatique des dépendances.',
    breadcrumb: 'Minecraft > Catalogue Modrinth',
    keywords: [
      'modrinth',
      'catalogue',
      'mods',
      'mod',
      'plugins',
      'plugin',
      'datapack',
      'modpack',
      'dependances',
      'rechercher',
    ],
    intentGroups: [['catalogue', 'modrinth']],
    targetTab: 'catalog',
    priorityBoost: 9,
  },
  {
    id: 'act-assistant',
    kind: 'action',
    kindLabel: 'Bot & Copilote IA',
    title: 'Bot & Copilote de Contrôle Nexus IA',
    subtitle:
      'Discuter avec le Bot Nexus connecté à tout votre parc : il détecte les manques et propose des boutons d’action.',
    breadcrumb: 'IA, API & Domaines > Bot & Copilote IA',
    keywords: [
      'bot',
      'copilote',
      'atelier',
      'ia',
      'ai',
      'assistant',
      'commande',
      'commandes',
      'script',
      'config',
      'aide',
      'question',
      'gemini',
      'controle',
    ],
    intentGroups: [
      ['bot', 'ia'],
      ['copilote', 'nexus'],
      ['atelier', 'ia'],
      ['commande', 'ia'],
    ],
    targetTab: 'assistant',
    priorityBoost: 11,
  },
  {
    id: 'act-modules',
    kind: 'action',
    kindLabel: 'Organisation',
    title: 'Organiser les Dossiers, Catégories & Capacités Nexus',
    subtitle:
      'Créer de nouveaux dossiers/sous-dossiers et activer ou masquer des outils.',
    breadcrumb: 'Administration & Sécurité > Dossiers & Capacités',
    keywords: [
      'organiser',
      'dossiers',
      'dossier',
      'categories',
      'categorie',
      'modules',
      'capacites',
      'ajouter',
      'creer',
      'sous',
    ],
    intentGroups: [
      ['creer', 'dossier'],
      ['organiser', 'dossiers'],
    ],
    targetTab: 'modules',
    priorityBoost: 9,
  },
  {
    id: 'act-new-fivem',
    kind: 'action',
    kindLabel: 'Action rapide',
    title: 'Créer un nouveau serveur FiveM (GTA V RP)',
    subtitle:
      'Lancer l’architecte FiveM pour concevoir une base Qbox, QBCore, ESX ou Standalone.',
    breadcrumb: 'Serveurs de Jeux > FiveM > Architecte FiveM',
    keywords: [
      'creer',
      'nouveau',
      'serveur',
      'fivem',
      'gta',
      'gtav',
      'rp',
      'roleplay',
      'qbox',
      'qbcore',
      'esx',
      'standalone',
      'txadmin',
      'cfx',
    ],
    intentGroups: [
      ['creer', 'fivem'],
      ['nouveau', 'fivem'],
      ['serveur', 'fivem'],
      ['serveur', 'rp'],
    ],
    targetTab: 'fivem-architect',
    specialAction: 'new_fivem_server',
    priorityBoost: 12,
  },
  {
    id: 'act-fivem-resources-zip',
    kind: 'action',
    kindLabel: 'Bouton direct',
    title: 'Télécharger le Pack Ressources .zip FiveM',
    subtitle:
      'Installer en 1 clic toutes les ressources FiveM GitHub + database.sql + server.cfg.',
    breadcrumb: 'FiveM > Architecte FiveM > Pack Ressources .zip',
    keywords: [
      'telecharger',
      'zip',
      'pack',
      'ressources',
      'fivem',
      'scripts',
      'ox',
      'qbox',
      'esx',
      'installer',
    ],
    intentGroups: [
      ['zip', 'fivem'],
      ['pack', 'ressources'],
      ['telecharger', 'ressources'],
    ],
    targetTab: 'fivem-architect',
    priorityBoost: 11,
  },
  {
    id: 'act-fivem-catalog',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Catalogue Ressources FiveM (ox_lib, Qbox, ESX, GitHub)',
    subtitle:
      'Rechercher des ressources FiveM vérifiées ou sur GitHub et résoudre les dépendances.',
    breadcrumb: 'FiveM > Catalogue Ressources FiveM',
    keywords: [
      'catalogue',
      'fivem',
      'ressource',
      'ressources',
      'oxmysql',
      'ox',
      'github',
      'scripts',
      'mapping',
      'mlo',
      'jobs',
      'vehicules',
    ],
    intentGroups: [
      ['catalogue', 'fivem'],
      ['ressources', 'fivem'],
    ],
    targetTab: 'fivem-catalog',
    priorityBoost: 10,
  },
  {
    id: 'act-fivem-files-typo',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Fichiers FiveM (server.cfg, SQL) & Correction des fautes',
    subtitle:
      'Éditer server.cfg, resources.cfg, database.sql, txadmin-recipe.yaml et corriger les fautes (fx_manifest, servre.cfg).',
    breadcrumb: 'FiveM > Fichiers FiveM & Typo',
    keywords: [
      'fivem',
      'server',
      'cfg',
      'resources',
      'permissions',
      'database',
      'sql',
      'txadmin',
      'recipe',
      'fxmanifest',
      'faute',
      'typo',
      'renommer',
    ],
    intentGroups: [
      ['server', 'cfg'],
      ['fichiers', 'fivem'],
      ['faute', 'fivem'],
    ],
    targetTab: 'fivem-files',
    priorityBoost: 11,
  },
  {
    id: 'act-fivem-console-heal',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Console FiveM Pterodactyl & Auto-Réparation Crash',
    subtitle:
      'Déployer sur Pterodactyl, vérifier OneSync/txAdmin et réparer les erreurs sv_licenseKey ou oxmysql.',
    breadcrumb: 'FiveM > Console FiveM & Auto-Réparation',
    keywords: [
      'console',
      'fivem',
      'txadmin',
      'pterodactyl',
      'deployer',
      'crash',
      'reparer',
      'licensekey',
      'oxmysql',
      'onesync',
      'gamebuild',
    ],
    intentGroups: [
      ['console', 'fivem'],
      ['deployer', 'fivem'],
      ['crash', 'fivem'],
    ],
    targetTab: 'fivem-console',
    priorityBoost: 11,
  },
  {
    id: 'act-capabilities',
    kind: 'action',
    kindLabel: 'Outil direct',
    title: 'Capacités de Nexus & Journal des Mises à jour',
    subtitle:
      'Voir tout ce que Nexus sait faire en version résumée ou détaillée (en long), consulter chaque mise à jour et exporter en Markdown.',
    breadcrumb: 'Administration & Sécurité > Capacités & Mises à jour',
    keywords: [
      'capacite',
      'capacites',
      'resume',
      'long',
      'detail',
      'detaille',
      'update',
      'updates',
      'maj',
      'changelog',
      'nouveaute',
      'nouveautes',
      'manuel',
      'documentation',
      'guide',
      'faire',
    ],
    intentGroups: [
      ['capacites', 'nexus'],
      ['version', 'long'],
      ['mises', 'jour'],
    ],
    targetTab: 'capabilities',
    priorityBoost: 12,
  },
];

function scoreTokenAgainstWord(queryToken: string, candidateWord: string): number {
  if (!queryToken || !candidateWord) return 0;
  if (candidateWord === queryToken) return 1.0;
  if (candidateWord.startsWith(queryToken)) {
    return queryToken.length >= 2 ? 0.92 : 0.6;
  }
  if (queryToken.length >= 3 && candidateWord.includes(queryToken)) {
    return 0.8;
  }
  if (candidateWord.length >= 3 && queryToken.includes(candidateWord)) {
    return 0.72;
  }

  // Fuzzy similarity for typos on words >= 3 chars
  if (queryToken.length >= 3 && candidateWord.length >= 3) {
    const dist = damerauLevenshtein(queryToken, candidateWord);
    const maxLen = Math.max(queryToken.length, candidateWord.length);
    const maxAllowed = maxLen <= 4 ? 1 : maxLen <= 8 ? 2 : 3;
    if (dist <= maxAllowed) {
      return Math.max(0.45, 1 - dist / maxLen);
    }
  }
  return 0;
}

function evaluateCandidate(
  candidate: SearchCandidate,
  rawQueryNorm: string,
  primaryTokens: string[],
  expandedTokens: string[]
): { score: number; reason: string } {
  const titleNorm = normalizeSearchText(candidate.title);
  const subtitleNorm = normalizeSearchText(candidate.subtitle);
  const fullTextNorm = `${titleNorm} ${subtitleNorm} ${candidate.keywords.join(' ')}`;
  const wordSet = Array.from(
    new Set([
      ...tokenize(candidate.title),
      ...tokenize(candidate.subtitle),
      ...candidate.keywords.flatMap((k) => tokenize(k)),
    ])
  );

  let score = 0;
  let exactTitleMatch = false;
  let fuzzyUsed = false;
  const matchedLabels: string[] = [];

  // Exact or substring phrase match on title/subtitle
  if (titleNorm === rawQueryNorm) {
    score += 120;
    exactTitleMatch = true;
  } else if (titleNorm.includes(rawQueryNorm) && rawQueryNorm.length >= 3) {
    score += 72;
    exactTitleMatch = true;
  } else if (fullTextNorm.includes(rawQueryNorm) && rawQueryNorm.length >= 4) {
    score += 48;
  }

  // Score each primary token against candidate words
  let matchedPrimaryCount = 0;
  for (const token of primaryTokens) {
    let bestForToken = 0;
    let bestWord = '';
    for (const word of wordSet) {
      const s = scoreTokenAgainstWord(token, word);
      if (s > bestForToken) {
        bestForToken = s;
        bestWord = word;
      }
    }

    // Also try synonym expansion if direct token had weak match
    const syns = SYNONYM_MAP[token] ?? [];
    for (const syn of syns) {
      for (const word of wordSet) {
        const s = scoreTokenAgainstWord(syn, word) * 0.86;
        if (s > bestForToken) {
          bestForToken = s;
          bestWord = word;
        }
      }
    }

    if (bestForToken >= 0.45) {
      matchedPrimaryCount += 1;
      score += bestForToken * 28;
      if (bestForToken < 0.85 && bestWord !== token) {
        fuzzyUsed = true;
      }
      if (bestWord && matchedLabels.length < 3) {
        matchedLabels.push(bestWord);
      }
    }
  }

  // Coverage bonus: strongly reward candidates matching ALL user tokens
  if (primaryTokens.length > 0) {
    const coverage = matchedPrimaryCount / primaryTokens.length;
    score += coverage * 45;
    if (matchedPrimaryCount === primaryTokens.length && primaryTokens.length >= 2) {
      score += 24;
    }
  }

  // Intent pair bonus for multi-word disambiguation
  if (candidate.intentGroups) {
    for (const group of candidate.intentGroups) {
      const groupHits = group.filter((gWord) =>
        expandedTokens.some((qt) => scoreTokenAgainstWord(qt, gWord) >= 0.72)
      ).length;
      if (groupHits === group.length) {
        score += 36;
      } else if (groupHits > 0 && group.length > 1) {
        score += groupHits * 6;
      }
    }
  }

  // Slight tie-breaker priority boost
  if (score > 18 && candidate.priorityBoost) {
    score += candidate.priorityBoost;
  }

  let reason = 'Correspondance détectée';
  if (exactTitleMatch) {
    reason = 'Correspondance directe avec le titre';
  } else if (
    primaryTokens.length >= 2 &&
    matchedPrimaryCount === primaryTokens.length
  ) {
    reason = `Tous les mots-clés correspondent (${matchedLabels.join(' + ')})`;
  } else if (fuzzyUsed) {
    reason = `Terme proche détecté (${matchedLabels.join(', ')})`;
  } else if (matchedLabels.length > 0) {
    reason = `Mots-clés associés : ${matchedLabels.join(', ')}`;
  }

  return { score: Math.round(score), reason };
}

export function searchNexusSmart(params: {
  query: string;
  folders: ControlFolderDefinition[];
  modules: ControlModuleDefinition[];
  enabledModuleIds: string[];
  blueprints: ServerBlueprint[];
  fivemBlueprints?: FiveMBlueprint[];
  limit?: number;
}): SmartSearchResult[] {
  const rawNorm = normalizeSearchText(params.query);
  if (!rawNorm) return [];

  const primaryTokens = tokenize(params.query);
  const { expanded } = expandQueryTokens(primaryTokens);
  const enabledSet = new Set(params.enabledModuleIds);

  const candidates: SearchCandidate[] = [...DIRECT_ACTION_CANDIDATES];

  // Add folders (including custom admin folders)
  for (const folder of params.folders) {
    candidates.push({
      id: `folder-${folder.id}`,
      kind: 'folder',
      kindLabel: folder.parentId ? 'Sous-dossier' : 'Catégorie',
      title: `Dossier ${folder.name}`,
      subtitle: folder.description,
      breadcrumb: folder.parentId ? `Catégorie > ${folder.name}` : folder.name,
      keywords: [...tokenize(folder.name), ...tokenize(folder.description), 'dossier', 'categorie'],
      targetTab: 'hub',
      targetFolderId: folder.id,
      priorityBoost: 4,
    });
  }

  // Add enabled modules (deduplicated softly against actions by letting higher score win)
  for (const mod of params.modules) {
    if (!enabledSet.has(mod.id)) continue;
    candidates.push({
      id: `mod-${mod.id}`,
      kind: 'module',
      kindLabel: 'Outil Nexus',
      title: mod.title,
      subtitle: mod.summary,
      breadcrumb: mod.categoryLabel,
      keywords: [
        ...tokenize(mod.title),
        ...tokenize(mod.summary),
        ...mod.capabilities.flatMap((c) => tokenize(c)),
      ],
      targetTab: mod.targetTab,
      priorityBoost: 6,
    });
  }

  // Add user's created Minecraft projects
  for (const bp of params.blueprints) {
    candidates.push({
      id: `proj-${bp.id}`,
      kind: 'project',
      kindLabel: 'Projet Serveur',
      title: bp.name,
      subtitle: `${bp.loader} ${bp.mcVersion} · ${bp.packages.length} paquets · ${bp.summary}`,
      breadcrumb: `Projets > ${bp.name}`,
      keywords: [
        ...tokenize(bp.name),
        ...tokenize(bp.summary),
        bp.loader,
        bp.mcVersion,
        'serveur',
        'projet',
        'minecraft',
      ],
      targetTab: 'architect',
      blueprintId: bp.id,
      priorityBoost: 8,
    });
  }

  // Add user's created FiveM projects
  for (const fv of params.fivemBlueprints ?? []) {
    candidates.push({
      id: `proj-fivem-${fv.id}`,
      kind: 'project',
      kindLabel: 'Projet FiveM',
      title: fv.name,
      subtitle: `${fv.framework.toUpperCase()} b${fv.gameBuild} · ${fv.resources.length} ressources · ${fv.summary}`,
      breadcrumb: `Projets FiveM > ${fv.name}`,
      keywords: [
        ...tokenize(fv.name),
        ...tokenize(fv.summary),
        fv.framework,
        fv.gameBuild,
        'fivem',
        'gta',
        'rp',
        'serveur',
        'projet',
      ],
      targetTab: 'fivem-architect',
      blueprintId: fv.id,
      priorityBoost: 8,
    });
  }

  const scored: SmartSearchResult[] = [];
  for (const cand of candidates) {
    const { score, reason } = evaluateCandidate(
      cand,
      rawNorm,
      primaryTokens,
      expanded
    );
    if (score >= 28) {
      scored.push({
        id: cand.id,
        kind: cand.kind,
        kindLabel: cand.kindLabel,
        title: cand.title,
        subtitle: cand.subtitle,
        breadcrumb: cand.breadcrumb,
        score,
        matchReason: reason,
        targetTab: cand.targetTab,
        targetFolderId: cand.targetFolderId,
        blueprintId: cand.blueprintId,
        specialAction: cand.specialAction,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate results that navigate to the exact same destination (keep highest-scoring representation)
  const deduped: SmartSearchResult[] = [];
  const seenTargets = new Set<string>();
  for (const item of scored) {
    const targetKey = item.specialAction
      ? `special:${item.specialAction}`
      : item.blueprintId
        ? `bp:${item.blueprintId}`
        : item.targetFolderId
          ? `folder:${item.targetFolderId}`
          : `tab:${item.targetTab}`;
    if (seenTargets.has(targetKey)) continue;
    seenTargets.add(targetKey);
    deduped.push(item);
    if (deduped.length >= (params.limit ?? 6)) break;
  }

  return deduped;
}
