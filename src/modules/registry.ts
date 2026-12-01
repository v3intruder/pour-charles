import type {
  ControlModuleCategory,
  WorkspaceTab,
} from '../types/craftpilot';

export interface ControlFolderDefinition {
  id: string;
  parentId?: string | null;
  name: string;
  description: string;
  category: ControlModuleCategory;
  isCustom?: boolean;
}

export interface ControlModuleDefinition {
  id: string;
  folderId: string;
  title: string;
  category: ControlModuleCategory;
  categoryLabel: string;
  summary: string;
  capabilities: string[];
  targetTab: WorkspaceTab;
  actionLabel: string;
  featured?: boolean;
  coreRequired?: boolean;
}

export interface PlannedModuleIdea {
  id: string;
  folderId: string;
  title: string;
  category: ControlModuleCategory;
  description: string;
  priority: 'Haute' | 'Normale' | 'Plus tard';
  createdAt: string;
}

export const DEFAULT_CONTROL_FOLDERS: ControlFolderDefinition[] = [
  {
    id: 'server-creation',
    parentId: null,
    name: 'Serveurs de Jeux',
    description:
      'Console Pterodactyl, auto-réparation en direct et sous-dossiers par jeu (Minecraft, FiveM GTA V).',
    category: 'minecraft',
  },
  {
    id: 'server-creation-minecraft',
    parentId: 'server-creation',
    name: 'Minecraft',
    description:
      'Création de serveurs et modpacks Minecraft : architecte IA, Modrinth, pack client .zip, fichiers et server.jar.',
    category: 'minecraft',
  },
  {
    id: 'server-creation-fivem',
    parentId: 'server-creation',
    name: 'FiveM',
    description:
      'Création de serveurs FiveM (GTA V) : architecte Qbox/ESX/QBCore, pack ressources GitHub .zip, server.cfg, SQL & console Pterodactyl/txAdmin.',
    category: 'fivem',
  },
  {
    id: 'ptero-automation',
    parentId: null,
    name: 'Infrastructure VPS & Pterodactyl',
    description:
      'Installation automatique de Pterodactyl Panel & Wings sur tout VPS client avec renvoi des accès.',
    category: 'infrastructure',
  },
  {
    id: 'ai-admin',
    parentId: null,
    name: 'IA, API & Domaines',
    description:
      'Atelier IA pour vos administrateurs et passerelle API pour connecter vos sites web, domaines et VPS.',
    category: 'assistant',
  },
  {
    id: 'extensions',
    parentId: null,
    name: 'Administration & Sécurité',
    description:
      'Compte administrateur, fichier journal (.log) et gestion des dossiers et capacités Nexus.',
    category: 'system',
  },
];

export const CONTROL_MODULES: ControlModuleDefinition[] = [
  {
    id: 'mc-console',
    folderId: 'server-creation',
    title: 'Console & Auto-Réparation Pterodactyl',
    category: 'infrastructure',
    categoryLabel: 'Serveurs de Jeux',
    summary:
      'Déployez sur votre panel Pterodactyl, surveillez les logs en direct et laissez Nexus corriger les erreurs et fautes de fichiers automatiquement.',
    capabilities: [
      'Déploiement SFTP / API Client Pterodactyl',
      'Analyse et renommage auto des fichiers mal nommés',
      'Diagnostic & auto-réparation des crashs console',
    ],
    targetTab: 'console',
    actionLabel: 'Ouvrir la console',
    coreRequired: true,
  },
  {
    id: 'nexus-inventory',
    folderId: 'server-creation',
    title: 'Projets, Tests & Machines',
    category: 'infrastructure',
    categoryLabel: 'Serveurs de Jeux',
    summary:
      'Retrouvez tous vos projets créés, votre panel de test personnel sauvegardé, toutes les machines accessibles par Nexus et les liens API Pterodactyl.',
    capabilities: [
      'Panel de test personnel par compte administrateur',
      'Vue globale de tous les projets & machines accessibles',
      'Sauvegarde chiffrée des accès API Pterodactyl par projet',
    ],
    targetTab: 'inventory',
    actionLabel: 'Voir Projets & Machines',
    coreRequired: true,
  },
  {
    id: 'mc-modpacks',
    folderId: 'server-creation-minecraft',
    title: 'Architecte Modpacks & Serveurs',
    category: 'minecraft',
    categoryLabel: 'Serveurs de Jeux > Minecraft',
    summary:
      'Décrivez un serveur Minecraft : Nexus sélectionne les mods ou modpacks compatibles sur Modrinth, génère les configs et prépare le .zip client.',
    capabilities: [
      'Vérification de compatibilité croisée des mods',
      'Pack .zip en 1 clic pour tous les mods joueurs',
      'Bascule Modrinth si le modèle IA est saturé',
    ],
    targetTab: 'architect',
    actionLabel: 'Ouvrir l’architecte',
    featured: true,
    coreRequired: true,
  },
  {
    id: 'mc-modrinth',
    folderId: 'server-creation-minecraft',
    title: 'Catalogue Modrinth & Dépendances',
    category: 'minecraft',
    categoryLabel: 'Serveurs de Jeux > Minecraft',
    summary:
      'Explorez manuellement mods, modpacks, plugins et datapacks sur Modrinth et ajoutez-les avec résolution automatique des dépendances.',
    capabilities: [
      'Filtres par loader et version Minecraft',
      'Tri serveur vs mods exclusivement client',
      'Ajout en un clic au serveur actif',
    ],
    targetTab: 'catalog',
    actionLabel: 'Explorer Modrinth',
  },
  {
    id: 'mc-files',
    folderId: 'server-creation-minecraft',
    title: 'Fichiers, Configs & Typo',
    category: 'infrastructure',
    categoryLabel: 'Serveurs de Jeux > Minecraft',
    summary:
      'Éditez vos configurations, analysez les fichiers inconnus pour corriger les fautes de frappe et exportez le serveur complet en archive ZIP.',
    capabilities: [
      'Édition directe server.properties & configs',
      'Analyse du contenu & renommage auto des fautes',
      'Exportation complète en archive ZIP',
    ],
    targetTab: 'files',
    actionLabel: 'Gérer les fichiers',
  },
  {
    id: 'fivem-architect',
    folderId: 'server-creation-fivem',
    title: 'Architecte FiveM & Frameworks',
    category: 'fivem',
    categoryLabel: 'Serveurs de Jeux > FiveM',
    summary:
      'Décrivez un serveur GTA V RP ou Freeroam : Nexus choisit Qbox, QBCore, ESX ou Standalone, résout ox_lib/oxmysql/pma-voice et génère server.cfg, SQL & pack .zip.',
    capabilities: [
      'Architecte Qbox, QBCore, ESX Legacy & Standalone',
      'Ordre ensure topologique sans erreur de dépendance',
      'Pack .zip complet de toutes les ressources GitHub en 1 clic',
    ],
    targetTab: 'fivem-architect',
    actionLabel: 'Ouvrir l’architecte FiveM',
    featured: true,
    coreRequired: true,
  },
  {
    id: 'fivem-catalog',
    folderId: 'server-creation-fivem',
    title: 'Catalogue Ressources FiveM',
    category: 'fivem',
    categoryLabel: 'Serveurs de Jeux > FiveM',
    summary:
      'Parcourez les scripts vérifiés Overextended, jobs, véhicules, mappings MLO, HUD et recherchez en direct sur GitHub avec ajout automatique des dépendances.',
    capabilities: [
      'Scripts vérifiés Qbox, QBCore, ESX & Standalone',
      'Recherche GitHub topic:fivem en direct',
      'Ajout en 1 clic avec tri ensure automatique',
    ],
    targetTab: 'fivem-catalog',
    actionLabel: 'Explorer les ressources',
    coreRequired: true,
  },
  {
    id: 'fivem-files',
    folderId: 'server-creation-fivem',
    title: 'Fichiers, server.cfg, SQL & Typo',
    category: 'fivem',
    categoryLabel: 'Serveurs de Jeux > FiveM',
    summary:
      'Éditez server.cfg, resources.cfg, permissions.cfg, database.sql et txadmin-recipe.yaml, corrigez les fautes de frappe et modifiez par IA.',
    capabilities: [
      'Édition directe server.cfg, resources.cfg & SQL MariaDB',
      'Inspecteur intelligent : corrige servre.cfg & /ressources/',
      'Exportation serveur complet en archive ZIP',
    ],
    targetTab: 'fivem-files',
    actionLabel: 'Gérer les fichiers FiveM',
    coreRequired: true,
  },
  {
    id: 'fivem-console',
    folderId: 'server-creation-fivem',
    title: 'Console FiveM, Pterodactyl & Crashs',
    category: 'fivem',
    categoryLabel: 'Serveurs de Jeux > FiveM',
    summary:
      'Déployez vos configs, variables Egg FiveM et ressources sur Pterodactyl ou votre panel de test, contrôlez l’intégrité et réparez les crashs FXServer.',
    capabilities: [
      'Déploiement FXServer + variables Egg txAdmin',
      'Contrôle intégrité & correction dépendances/ensure',
      'Auto-réparation crashs sv_licenseKey, oxmysql & OneSync',
    ],
    targetTab: 'fivem-console',
    actionLabel: 'Ouvrir console FiveM',
    coreRequired: true,
  },
  {
    id: 'ptero-auto-install',
    folderId: 'ptero-automation',
    title: 'Auto-Installation VPS, Pterodactyl & Stacks',
    category: 'infrastructure',
    categoryLabel: 'Infrastructure VPS & Pterodactyl',
    summary:
      'Installez automatiquement Pterodactyl, Docker, Nginx+SSL, MariaDB, PostgreSQL+Redis, Firewall UFW/Fail2Ban, Node.js, Java et la Sonde Nexus sur vos VPS.',
    capabilities: [
      'Pterodactyl Panel/Wings + 8 stacks Linux multi-OS',
      'Endpoint API/Webhook & /api/nexus/v1/stacks/install',
      'Sonde télémétrie temps réel vers vos stats Nexus',
    ],
    targetTab: 'ptero-provision',
    actionLabel: 'Ouvrir l’automatisation',
    coreRequired: true,
  },
  {
    id: 'ai-assistant',
    folderId: 'ai-admin',
    title: 'Bot & Copilote de Contrôle IA',
    category: 'assistant',
    categoryLabel: 'IA, API & Domaines',
    summary:
      'Pilotez Nexus par la voix/texte : le Bot analyse votre parc en temps réel, détecte les informations manquantes et propose des boutons d’action directs.',
    capabilities: [
      'Mémoire de conversation & contexte complet entreprise',
      'Détection auto des prérequis et infos manquantes',
      'Boutons d’exécution directe & scripts prêts à copier',
    ],
    targetTab: 'assistant',
    actionLabel: 'Parler au Bot Nexus',
    featured: true,
    coreRequired: true,
  },
  {
    id: 'nexus-support',
    folderId: 'ai-admin',
    title: 'Service Client & Tickets SAV IA',
    category: 'assistant',
    categoryLabel: 'IA, API & Domaines',
    summary:
      'Centralisez les demandes clients de vos sites, laissez Nexus IA trier les urgences, repérer les infos manquantes et rédiger les réponses.',
    capabilities: [
      'Triage automatique & brouillon de réponse Nexus IA',
      'Détection des infos manquantes (IP, logs, ID serveur)',
      'API externe POST /api/nexus/v1/tickets pour vos sites',
    ],
    targetTab: 'support',
    actionLabel: 'Ouvrir le Service Client',
    featured: true,
    coreRequired: true,
  },
  {
    id: 'nexus-api-gateway',
    folderId: 'ai-admin',
    title: 'Passerelle API & Domaines connectés',
    category: 'system',
    categoryLabel: 'IA, API & Domaines',
    summary:
      'Connectez vos sites web, domaines et VPS à l’API Nexus pour envoyer des données, déclencher des installations ou demander de l’aide IA.',
    capabilities: [
      'Clés API par domaine avec permissions ciblées',
      'Endpoint d’assistance (/api/nexus/v1/help)',
      'Journal temps réel des requêtes externes',
    ],
    targetTab: 'api-gateway',
    actionLabel: 'Gérer la passerelle API',
    coreRequired: true,
  },
  {
    id: 'nexus-stats',
    folderId: 'extensions',
    title: 'Statistiques Entreprise & Parc',
    category: 'system',
    categoryLabel: 'Administration & Sécurité',
    summary:
      'Vue globale de votre entreprise d’hébergement : parc serveurs actuel, capacité RAM/Disque, santé VPS/API et télémétrie site/facturation.',
    capabilities: [
      'KPI hébergement, capacité RAM/Disque & taux API',
      'Inventaire consolidé de tous les serveurs actuels',
      'Ingestion API (/api/nexus/v1/telemetry) pour données futures',
    ],
    targetTab: 'stats',
    actionLabel: 'Voir les statistiques',
    featured: true,
    coreRequired: true,
  },
  {
    id: 'nexus-completeness',
    folderId: 'extensions',
    title: 'Contrôle & Infos Manquantes',
    category: 'system',
    categoryLabel: 'Administration & Sécurité',
    summary:
      'Audite automatiquement vos projets, machines VPS, sécurité API, télémétrie et SAV pour révéler tout ce qui manque et réparer en 1 clic.',
    capabilities: [
      'Score global de complétude de l’infrastructure',
      'Réparation en 1 clic (EULA, properties, JAR manquants)',
      'Liens directs vers chaque écran à compléter',
    ],
    targetTab: 'completeness',
    actionLabel: 'Contrôler les manques',
    coreRequired: true,
  },
  {
    id: 'nexus-capabilities',
    folderId: 'extensions',
    title: 'Capacités & Mises à jour Nexus',
    category: 'system',
    categoryLabel: 'Administration & Sécurité',
    summary:
      'Consultez tout ce que Nexus sait faire (version résumée et version détaillée en long) ainsi que l’historique de chaque mise à jour.',
    capabilities: [
      'Version résumée de toutes les capacités actuelles',
      'Fiches détaillées en long + routes serveur',
      'Journal chronologique de chaque mise à jour + export .md',
    ],
    targetTab: 'capabilities',
    actionLabel: 'Voir les capacités',
    featured: true,
    coreRequired: true,
  },
  {
    id: 'nexus-audit-logs',
    folderId: 'extensions',
    title: 'Journal d’activité (.log)',
    category: 'system',
    categoryLabel: 'Administration & Sécurité',
    summary:
      'Consultez l’historique horodaté de chaque action importante effectuée par un admin, Nexus ou l’API externe, et téléchargez nexus-audit.log.',
    capabilities: [
      'Enregistrement Admin, Nexus IA et API',
      'Filtres par acteur, catégorie et recherche',
      'Exportation directe en fichier .log brut',
    ],
    targetTab: 'audit-logs',
    actionLabel: 'Ouvrir les logs',
    coreRequired: true,
  },
  {
    id: 'nexus-admin-account',
    folderId: 'extensions',
    title: 'Compte Administrateur & Sécurité',
    category: 'system',
    categoryLabel: 'Administration & Sécurité',
    summary:
      'Gérez votre nom d’utilisateur, votre libellé administrateur, le changement de mot de passe maître et le verrouillage du panel.',
    capabilities: [
      'Nom d’utilisateur & profil administrateur',
      'Changement de mot de passe chiffré scrypt',
      'Verrouillage instantané du panel',
    ],
    targetTab: 'account',
    actionLabel: 'Gérer mon compte',
    coreRequired: true,
  },
  {
    id: 'modules-manager',
    folderId: 'extensions',
    title: 'Dossiers & Capacités Nexus',
    category: 'system',
    categoryLabel: 'Administration & Sécurité',
    summary:
      'Créez de nouveaux dossiers ou sous-dossiers, personnalisez les outils visibles dans l’explorateur et notez les futures capacités à ajouter.',
    capabilities: [
      'Créer des dossiers ou sous-dossiers',
      'Masquer ou afficher les outils secondaires',
      'Suivi des prochaines capacités à brancher',
    ],
    targetTab: 'modules',
    actionLabel: 'Organiser Nexus',
    coreRequired: true,
  },
];

export const DEFAULT_PLANNED_IDEAS: PlannedModuleIdea[] = [
  {
    id: 'idea-backups-schedule',
    folderId: 'server-creation',
    title: 'Planificateur de Sauvegardes & Redémarrages',
    category: 'infrastructure',
    description:
      'Créer et ajuster automatiquement les tâches cron Pterodactyl, sauvegardes avant mise à jour et alertes de charge RAM.',
    priority: 'Normale',
    createdAt: '2026-11-27',
  },
  {
    id: 'idea-db-admin',
    folderId: 'ptero-automation',
    title: 'Provisionnement Bases MySQL / PostgreSQL',
    category: 'infrastructure',
    description:
      'Créer automatiquement les bases de données associées sur le VPS ou panel et injecter les identifiants dans les serveurs.',
    priority: 'Normale',
    createdAt: '2026-11-27',
  },
  {
    id: 'idea-discord-bot',
    folderId: 'ai-admin',
    title: 'Contrôleur Bot Discord & Webhooks',
    category: 'assistant',
    description:
      'Permettre à Nexus de configurer des webhooks, salons de statut serveur, tickets support et alertes Discord.',
    priority: 'Haute',
    createdAt: '2026-11-27',
  },
];

const ENABLED_MODULES_KEY = 'nexus_enabled_modules_v1';
const PLANNED_IDEAS_KEY = 'nexus_planned_ideas_v1';
const CUSTOM_FOLDERS_KEY = 'nexus_custom_folders_v1';

function migrateLegacyFolderId(folderId?: string | null): string | null {
  if (!folderId) return null;
  if (folderId === 'api-gateway-folder') return 'ai-admin';
  return folderId;
}

export function getFolderBreadcrumbChain(
  folders: ControlFolderDefinition[],
  folderId: string | null
): ControlFolderDefinition[] {
  const chain: ControlFolderDefinition[] = [];
  let cursor = migrateLegacyFolderId(folderId);
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const found = folders.find((f) => f.id === cursor);
    if (!found) break;
    chain.unshift(found);
    cursor = found.parentId ?? null;
  }
  return chain;
}

export function loadEnabledModuleIds(): string[] {
  try {
    const raw =
      localStorage.getItem(ENABLED_MODULES_KEY) ??
      localStorage.getItem('craftpilot_enabled_modules_v1');
    if (!raw) return CONTROL_MODULES.map((m) => m.id);
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const validIds = new Set(CONTROL_MODULES.map((m) => m.id));
      const requiredIds = CONTROL_MODULES.filter((m) => m.coreRequired).map(
        (m) => m.id
      );
      return Array.from(
        new Set([
          ...requiredIds,
          ...parsed.filter(
            (id): id is string => typeof id === 'string' && validIds.has(id)
          ),
        ])
      );
    }
  } catch {
    // Fallback to all modules enabled
  }
  return CONTROL_MODULES.map((m) => m.id);
}

export function saveEnabledModuleIds(ids: string[]): void {
  try {
    localStorage.setItem(ENABLED_MODULES_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomFolders(): ControlFolderDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return (parsed as ControlFolderDefinition[]).map((f) => ({
        ...f,
        parentId: migrateLegacyFolderId(f.parentId),
      }));
    }
  } catch {
    // Fallback empty
  }
  return [];
}

export function saveCustomFolders(folders: ControlFolderDefinition[]): void {
  try {
    localStorage.setItem(CUSTOM_FOLDERS_KEY, JSON.stringify(folders));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPlannedIdeas(): PlannedModuleIdea[] {
  try {
    const raw =
      localStorage.getItem(PLANNED_IDEAS_KEY) ??
      localStorage.getItem('craftpilot_planned_ideas_v1');
    if (!raw) return DEFAULT_PLANNED_IDEAS;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return (parsed as Partial<PlannedModuleIdea>[]).map((item, idx) => ({
        id: item.id ?? `idea-${idx}`,
        folderId: migrateLegacyFolderId(item.folderId) ?? 'extensions',
        title: item.title ?? 'Nouveau module',
        category: item.category ?? 'assistant',
        description: item.description ?? '',
        priority: item.priority ?? 'Normale',
        createdAt: item.createdAt ?? '2026-11-27',
      }));
    }
  } catch {
    // Fallback to seeded ideas
  }
  return DEFAULT_PLANNED_IDEAS;
}

export function savePlannedIdeas(ideas: PlannedModuleIdea[]): void {
  try {
    localStorage.setItem(PLANNED_IDEAS_KEY, JSON.stringify(ideas));
  } catch {
    // Ignore storage quota errors
  }
}
