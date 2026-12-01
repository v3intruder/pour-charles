import type { WorkspaceTab } from '../types/craftpilot';

export type CapabilityDomainId =
  | 'minecraft'
  | 'fivem'
  | 'vps_infra'
  | 'ai_support'
  | 'enterprise_stats'
  | 'security_admin';

export interface NexusCapabilityItem {
  id: string;
  domainId: CapabilityDomainId;
  title: string;
  targetTab: WorkspaceTab;
  actionLabel: string;
  sinceUpdateId: string;
  shortSummary: string;
  longDescription: string;
  concreteActions: string[];
  apiEndpoints?: string[];
}

export interface NexusCapabilityDomain {
  id: CapabilityDomainId;
  name: string;
  shortTagline: string;
  longOverview: string;
  defaultTab: WorkspaceTab;
}

export interface NexusUpdateEntry {
  id: string;
  editionNumber: number;
  date: string;
  title: string;
  shortSummary: string;
  longOverview: string;
  detailedChanges: {
    title: string;
    detail: string;
  }[];
  addedCapabilityIds: string[];
  highlightTab: WorkspaceTab;
  highlightLabel: string;
}

export const NEXUS_CAPABILITY_DOMAINS: NexusCapabilityDomain[] = [
  {
    id: 'minecraft',
    name: 'Serveurs Minecraft & Modpacks',
    shortTagline:
      'Conception IA, catalogue Modrinth, pack mods client .zip, correcteur de fautes et console Pterodactyl.',
    longOverview:
      'Nexus couvre le cycle complet d’un serveur Minecraft : analyse de la demande avec questions de clarification, recherche d’inspirations et compatibilité croisée des mods/plugins sur Modrinth (Fabric, NeoForge, Forge, Paper, Purpur, Vanilla), génération de server.properties, bukkit/spigot/paper configs et EULA, assemblage en 1 clic du pack .zip client pour les joueurs, téléchargement automatique du server.jar officiel, inspection et renommage des fautes de frappe sur les fichiers, puis déploiement Pterodactyl et auto-réparation des crashs.',
    defaultTab: 'architect',
  },
  {
    id: 'fivem',
    name: 'Serveurs FiveM (GTA V RP & Freeroam)',
    shortTagline:
      'Architecte Qbox/QBCore/ESX/Standalone, pack ressources .zip GitHub, server.cfg + SQL et auto-heal FXServer.',
    longOverview:
      'Nexus gère la création et la maintenance de serveurs GTA V FiveM de bout en bout : choix du framework (Qbox, QBCore, ESX Legacy, Standalone) et du Game Build (sv_enforceGameBuild), résolution topologique des dépendances (oxmysql, ox_lib, pma-voice, qbx_core, ox_inventory...) pour garantir l’ordre ensure sans erreur dans /resources.cfg, génération de /server.cfg, /permissions.cfg, /database.sql et /txadmin-recipe.yaml, téléchargement d’un Pack Ressources .zip prêt à glisser dans /resources, correction des fautes de frappe (/ressources/ → /resources/, fx_manifest.lua → fxmanifest.lua, servre.cfg → server.cfg) et auto-réparation des crashs (sv_licenseKey, oxmysql, exports manquants, OneSync).',
    defaultTab: 'fivem-architect',
  },
  {
    id: 'vps_infra',
    name: 'Infrastructure VPS, Pterodactyl & Stacks Linux',
    shortTagline:
      'Installation SSH automatisée de Pterodactyl Panel/Wings, Docker, Nginx+SSL, bases DB, Firewall et Sonde.',
    longOverview:
      'Nexus permet de provisionner un VPS vierge (Ubuntu 22.04/24.04, Debian 12, Rocky 9, AlmaLinux 9) en SSH direct ou par bundle/webhook : déploiement complet de Pterodactyl Panel, Wings ou les deux avec génération des identifiants client, ainsi que l’installation automatisée de 8 stacks prêtes pour la production (Docker & Compose, Nginx + Certbot HTTPS, MariaDB + phpMyAdmin, PostgreSQL + Redis, pare-feu UFW + Fail2Ban, Agent Sonde télémétrie Nexus, Node.js + PM2, Java 21 LTS). Chaque VPS provisionné est automatiquement indexé dans l’inventaire des machines.',
    defaultTab: 'ptero-provision',
  },
  {
    id: 'ai_support',
    name: 'Bot de Contrôle Nexus IA & Service Client (SAV)',
    shortTagline:
      'Copilote connecté à tout le parc + triage automatique des tickets clients, détection des manques et réponses IA.',
    longOverview:
      'Le Bot & Copilote de Contrôle Nexus connaît en permanence l’état réel de vos serveurs Minecraft et FiveM, vos VPS, vos tickets SAV ouverts et les résultats d’audit : il détecte les informations manquantes et propose des boutons d’action directs pour ouvrir ou réparer les écrans concernés, tout en générant des configurations et commandes prêtes à copier. En parallèle, le Service Client (SAV) centralise les tickets entrants (ou reçus depuis vos sites via API), lance un triage IA pour évaluer l’urgence, identifier les informations manquantes côté client et rédiger une réponse professionnelle.',
    defaultTab: 'assistant',
  },
  {
    id: 'enterprise_stats',
    name: 'Statistiques Entreprise, Télémétrie API & Inventaire',
    shortTagline:
      'Vue consolidée de l’activité d’hébergement, revenus/clients, passerelle API multi-domaines et liaison Ptero par projet.',
    longOverview:
      'Nexus regroupe la supervision technique et commerciale de l’entreprise : tableau complet du parc actuel (serveurs Minecraft, projets FiveM, VPS provisionnés, machines ajoutées, panels de test et sondes externes), capacité RAM/Disque allouée, répartition par moteur/OS, indicateurs commerciaux (clients actifs, abonnements, revenus mensuels, tickets, churn) alimentés manuellement ou par votre site/facturation via POST /api/nexus/v1/telemetry. La Passerelle API génère des clés par domaine (CORS + permissions granulaires), et chaque projet conserve ses accès API Pterodactyl chiffrés côté serveur.',
    defaultTab: 'stats',
  },
  {
    id: 'security_admin',
    name: 'Sécurité, Audit Complétude, Comptes & Journal .log',
    shortTagline:
      'Contrôle des manques avec auto-fix 1 clic, comptes admin isolés, sandbox personnel et historique .log complet.',
    longOverview:
      'Chaque administrateur authentifié (mots de passe hachés scrypt + jeton HMAC) dispose de son propre fichier de sauvegarde isolé (.data/sandboxes/<utilisateur>.json) pour ses tests de panel sans impacter les autres admins. Le module Contrôle & Informations Manquantes calcule un score réel sur l’ensemble de l’infrastructure et propose des corrections automatiques en 1 clic. Toutes les actions importantes effectuées par les administrateurs, par Nexus IA ou par l’API externe sont enregistrées en continu dans un journal exportable en fichier brut nexus-audit.log.',
    defaultTab: 'completeness',
  },
];

export const NEXUS_CAPABILITIES: NexusCapabilityItem[] = [
  // MINECRAFT
  {
    id: 'cap-mc-architect',
    domainId: 'minecraft',
    title: 'Architecte IA Modpacks & Serveurs Minecraft',
    targetTab: 'architect',
    actionLabel: 'Ouvrir l’architecte MC',
    sinceUpdateId: 'upd-01',
    shortSummary:
      'Génère un serveur Fabric, NeoForge, Forge, Paper ou Purpur complet depuis une description en français.',
    longDescription:
      'Analyse votre prompt, pose des questions ciblées si un choix technique manque (version, PvP, orientation), vérifie les inspirations et assemble automatiquement une liste compatible de mods/plugins via Modrinth avec bascule vers des modpacks pré-sélectionnés si le modèle IA est saturé. Inclut une barre de modification IA permettant d’ajouter, retirer ou ajuster le serveur après création.',
    concreteActions: [
      'Analyse d’intention & questions de clarification dynamiques',
      'Sélection automatique de la version Java (8, 17, 21) et RAM recommandée',
      'Modification conversationnelle post-génération de tout le serveur',
      'Bascule automatique vers des modpacks Modrinth populaires hors-quota IA',
    ],
    apiEndpoints: [
      'POST /api/ai/analyze',
      'POST /api/ai/build',
      'POST /api/ai/modify',
    ],
  },
  {
    id: 'cap-mc-client-zip',
    domainId: 'minecraft',
    title: 'Téléchargement 1-clic du Pack Mods Client (.zip)',
    targetTab: 'architect',
    actionLabel: 'Générer un pack client',
    sinceUpdateId: 'upd-03',
    shortSummary:
      'Assemble côté serveur une archive .zip contenant tous les mods client requis prêts pour les joueurs.',
    longDescription:
      'Résout tous les paquets marqués client ou serveur+client du blueprint Minecraft, télécharge les fichiers .jar authentiques depuis cdn.modrinth.com (domaine strictement autorisé), ajoute un guide d’installation joueur et sert une archive /mods/*.zip téléchargeable en un clic pour vos clients.',
    concreteActions: [
      'Filtrage automatique des mods requis côté joueur',
      'Téléchargement vérifié depuis cdn.modrinth.com avec guide README intégré',
      'Archive prête à extraire dans .minecraft/mods',
    ],
    apiEndpoints: ['POST /api/blueprint/client-mods-zip'],
  },
  {
    id: 'cap-mc-catalog',
    domainId: 'minecraft',
    title: 'Catalogue Modrinth & Résolution des Dépendances',
    targetTab: 'catalog',
    actionLabel: 'Explorer Modrinth',
    sinceUpdateId: 'upd-01',
    shortSummary:
      'Recherche directe Modrinth API v2 par type/loader/version avec installation automatique des dépendances.',
    longDescription:
      'Permet de chercher manuellement des mods, modpacks, plugins et datapacks sur Modrinth en filtrant par compatibilité exacte avec le serveur actif. À l’ajout, Nexus résout récursivement les dépendances obligatoires (ex: Fabric API, Cloth Config, Architectury) et les classe par côté (client/serveur).',
    concreteActions: [
      'Filtres par catégorie (mod, plugin, modpack, datapack) et compatibilité loader',
      'Détection automatique des bibliothèques requises manquantes',
      'Mise à jour immédiate de la configuration serveur associée',
    ],
    apiEndpoints: [
      'GET /api/modrinth/search',
      'POST /api/modrinth/resolve-add',
    ],
  },
  {
    id: 'cap-mc-files-typo',
    domainId: 'minecraft',
    title: 'Éditeur Configs Minecraft & Correcteur de Fautes de Frappe',
    targetTab: 'files',
    actionLabel: 'Inspecter les fichiers MC',
    sinceUpdateId: 'upd-03',
    shortSummary:
      'Analyse les fichiers inconnus, lit leur contenu réel et renomme automatiquement les fautes de frappe.',
    longDescription:
      'Permet d’éditer server.properties, eula.txt, bukkit.yml, paper-global.yml et scripts de démarrage, ou de modifier plusieurs configs à la fois via IA. L’inspecteur intelligent scanne chaque fichier inconnu, lit son contenu interne (ex: clés level-seed=, eula=true, manifeste fabric.mod.json) pour identifier son véritable rôle et renomme automatiquement les dossiers ou fichiers mal orthographiés (ex: /modz/ → /mods/, servr.properties → server.properties).',
    concreteActions: [
      'Analyse sémantique du contenu des fichiers inconnus ou mal nommés',
      'Renommage automatique des dossiers (/modz → /mods, /plugns → /plugins) et configs',
      'Export complet du serveur Minecraft en archive ZIP',
    ],
    apiEndpoints: ['POST /api/blueprint/inspect-files'],
  },
  {
    id: 'cap-mc-console',
    domainId: 'minecraft',
    title: 'Console Pterodactyl Minecraft, JAR Auto & Crash Auto-Heal',
    targetTab: 'console',
    actionLabel: 'Ouvrir console MC',
    sinceUpdateId: 'upd-01',
    shortSummary:
      'Déploie fichiers/mods/server.jar sur Pterodactyl ou sandbox et diagnostique/répare automatiquement les crashs.',
    longDescription:
      'Se connecte à une API Client Pterodactyl réelle (ou au panel de test personnel de l’admin connecté), crée les dossiers, téléverse les configurations, installe les mods et le server.jar officiel (PaperMC, Purpur, Fabric, NeoForge, Vanilla), vérifie l’intégrité complète avant démarrage et répare en un clic les crashs collés depuis la console (EULA absent, mauvaise version Java, JAR manquant, dépendance absente, conflit de port ou RAM).',
    concreteActions: [
      'Déploiement complet SFTP/API Client Pterodactyl en streaming temps réel',
      'Téléchargement automatique du binaire server.jar officiel',
      'Diagnostic & auto-réparation des logs d’erreur console avec redémarrage optionnel',
    ],
    apiEndpoints: [
      'POST /api/pterodactyl/deploy',
      'POST /api/pterodactyl/verify',
      'POST /api/pterodactyl/auto-heal',
    ],
  },

  // FIVEM
  {
    id: 'cap-fivem-architect',
    domainId: 'fivem',
    title: 'Architecte IA FiveM (Qbox, QBCore, ESX Legacy & Standalone)',
    targetTab: 'fivem-architect',
    actionLabel: 'Ouvrir l’architecte FiveM',
    sinceUpdateId: 'upd-08',
    shortSummary:
      'Conçoit un serveur GTA V RP ou Freeroam complet avec résolution topologique des dépendances et pack .zip.',
    longDescription:
      'Analyse vos besoins GTA V (RP sérieux, Semi-RP, Freeroam/Drift), recommande le meilleur framework (Qbox, QBCore, ESX Legacy ou Standalone) et le Game Build adapté (3095 Chop Shop, 3258 Bottom Dollar Bounties, 3407 Agents of Sabotage), trie automatiquement les ressources pour garantir que oxmysql, ox_lib, pma-voice et le core démarrent avant les jobs et inventaires, génère toutes les configurations (/server.cfg, /resources.cfg, /permissions.cfg, /database.sql, /txadmin-recipe.yaml) et permet d’ajuster tout le projet par IA ou via des presets de secours.',
    concreteActions: [
      'Choix guidé ou automatique du framework et sv_enforceGameBuild',
      'Ordre ensure topologique calculé sans erreur de dépendance',
      'Génération de /server.cfg, /resources.cfg, /permissions.cfg, /database.sql et /txadmin-recipe.yaml',
      'Téléchargement en 1 clic du Pack Ressources .zip depuis GitHub',
    ],
    apiEndpoints: [
      'POST /api/fivem/ai/analyze',
      'POST /api/fivem/ai/build',
      'POST /api/fivem/ai/modify',
      'POST /api/fivem/blueprint/resources-zip',
    ],
  },
  {
    id: 'cap-fivem-catalog',
    domainId: 'fivem',
    title: 'Catalogue Ressources FiveM & Recherche GitHub en direct',
    targetTab: 'fivem-catalog',
    actionLabel: 'Catalogue FiveM',
    sinceUpdateId: 'upd-08',
    shortSummary:
      'Scripts vérifiés (Overextended, Qbox, ESX, jobs, MLO, véhicules) + recherche GitHub topic:fivem.',
    longDescription:
      'Met à disposition un catalogue organisé par catégories (Frameworks, Bibliothèques, Métiers/Jobs, Véhicules/Concessionnaires, Mappings MLO, HUD/UI, AntiCheat, Administration) ainsi qu’une recherche en direct sur GitHub (topic:fivem) avec vérification de compatibilité framework et ajout en 1 clic accompagné des dépendances requises.',
    concreteActions: [
      'Filtre instantané par catégorie et compatibilité framework',
      'Recherche temps réel des dépôts GitHub topic:fivem',
      'Ajout automatique des dépendances (ex: ox_lib + oxmysql avant ox_inventory)',
    ],
    apiEndpoints: [
      'GET /api/fivem/catalog/search',
      'POST /api/fivem/catalog/resolve-add',
    ],
  },
  {
    id: 'cap-fivem-files-typo',
    domainId: 'fivem',
    title: 'Éditeur server.cfg / SQL FiveM & Inspecteur de Fautes',
    targetTab: 'fivem-files',
    actionLabel: 'Fichiers FiveM',
    sinceUpdateId: 'upd-08',
    shortSummary:
      'Édite server.cfg, SQL et recettes txAdmin tout en renommant les fautes (/ressources/, fx_manifest.lua).',
    longDescription:
      'Éditeur complet des fichiers FXServer avec modification assistée par IA et export ZIP complet. L’inspecteur FiveM analyse le contenu des fichiers inconnus ou mal nommés pour corriger automatiquement les erreurs fréquentes : /ressources/ → /resources/, /tx_data/ → /txData/, fx_manifest.lua → fxmanifest.lua, servre.cfg → server.cfg (détection endpoint_add_tcp / sv_licenseKey), ou régénération de /server.cfg s’il manque.',
    concreteActions: [
      'Édition et modification IA de server.cfg, permissions.cfg, database.sql',
      'Détection & renommage automatique des fautes de dossiers et fxmanifest.lua',
      'Signalement des anciens manifestes __resource.lua obsolètes',
    ],
    apiEndpoints: ['POST /api/fivem/blueprint/inspect-files'],
  },
  {
    id: 'cap-fivem-console',
    domainId: 'fivem',
    title: 'Console FiveM Pterodactyl, Variables Egg & Auto-Heal FXServer',
    targetTab: 'fivem-console',
    actionLabel: 'Console FiveM',
    sinceUpdateId: 'upd-08',
    shortSummary:
      'Déploie FXServer + variables Egg Pterodactyl, vérifie OneSync/dépendances et répare les crashs FiveM.',
    longDescription:
      'Déploie la structure complète sur le panel Pterodactyl lié au projet ou dans le panel de test personnel, injecte les variables d’environnement Egg (FIVEM_VERSION, MAX_PLAYERS, SV_ENFORCE_GAME_BUILD, ONESYNC_MODE, TXADMIN_ENABLE), vérifie l’intégrité complète (licenseKey, oxmysql, ordre ensure) et diagnostique automatiquement les erreurs collées depuis la console FXServer.',
    concreteActions: [
      'Injection des variables Startup Pterodactyl / txAdmin',
      'Vérification de la chaîne complète de dépendances entre ressources',
      'Auto-réparation ciblée (sv_licenseKey, connexion oxmysql, exports manquants, OneSync)',
    ],
    apiEndpoints: [
      'POST /api/fivem/pterodactyl/deploy',
      'POST /api/fivem/pterodactyl/verify',
      'POST /api/fivem/pterodactyl/auto-heal',
    ],
  },

  // VPS & INFRA
  {
    id: 'cap-vps-ptero-install',
    domainId: 'vps_infra',
    title: 'Auto-Installateur Pterodactyl Panel, Wings & Création Automatique de Node',
    targetTab: 'ptero-provision',
    actionLabel: 'Installer / Créer Node sur VPS',
    sinceUpdateId: 'upd-15',
    shortSummary:
      'Installe ou répare Pterodactyl Panel/Wings, crée automatiquement Location, Node, Allocations, génère le token Wings et redémarre wings.',
    longDescription:
      'Permet de provisionner un VPS neuf, de réparer un VPS existant ou de créer automatiquement une Node complète en SSH : déploiement du Panel HTTP/HTTPS et de Wings, nettoyage de toute page "Welcome to nginx!", création de la Location (ex: loc1), de la Node (ex: node 1, HTTP, Behind Proxy, Public, 1 000 000 RAM/Disque, Over-Allocation -1) et des Allocations (ex: plage 30120-30220) avec ouverture UFW/firewalld, génération du token Wings, exécution automatique de wings configure dans la console et systemctl restart wings.',
    concreteActions: [
      'Support Ubuntu 22.04/24.04, Debian 12, Rocky 9 et AlmaLinux 9 (idempotent)',
      'Nettoyage automatique de tout vhost "Welcome to nginx!" et détection dynamique PHP-FPM',
      'Création automatique Location + Node + Allocations (30120-30220) + Token + systemctl restart wings',
      'Vérification HTTP réelle locale + externe et bouton 1-clic Node seule sur VPS existant',
    ],
    apiEndpoints: [
      'POST /api/pterodactyl/provision/run',
      'POST /api/webhook/pterodactyl/install',
    ],
  },
  {
    id: 'cap-vps-stacks',
    domainId: 'vps_infra',
    title: 'Auto-Installateur 8 Stacks Linux & Sonde Télémétrie Nexus',
    targetTab: 'ptero-provision',
    actionLabel: 'Installer des stacks',
    sinceUpdateId: 'upd-07',
    shortSummary:
      'Déploie Docker, Nginx+SSL, MariaDB, PostgreSQL+Redis, UFW+Fail2Ban, Node.js/PM2, Java 21 et Sonde.',
    longDescription:
      'En plus de Pterodactyl, Nexus installe en 1 clic n’importe quelle combinaison parmi 8 stacks serveur indispensables : Docker & Docker Compose, Nginx + Certbot Let’s Encrypt, MariaDB + phpMyAdmin, PostgreSQL + Redis, pare-feu UFW + Fail2Ban, Agent Sonde Nexus (envoi périodique CPU/RAM/Disque vers /api/nexus/v1/telemetry), Node.js 22 + PM2 et OpenJDK 21 LTS.',
    concreteActions: [
      'Sélection multi-stacks avec ouverture de ports documentée',
      'Exécution SSH temps réel ou génération du script bash complet',
      'Déploiement de la Sonde Télémétrie pour alimenter les stats entreprise',
    ],
    apiEndpoints: [
      'POST /api/vps/stacks/install',
      'POST /api/nexus/v1/stacks/install',
    ],
  },

  // AI & SUPPORT
  {
    id: 'cap-bot-copilot',
    domainId: 'ai_support',
    title: 'Bot & Copilote de Contrôle Nexus IA (Temps réel)',
    targetTab: 'assistant',
    actionLabel: 'Ouvrir le Bot Nexus',
    sinceUpdateId: 'upd-07',
    shortSummary:
      'Assistant IA relié à tout votre parc qui détecte ce qu’il manque, répond avec contexte et propose des actions.',
    longDescription:
      'Conserve le fil de discussion et reçoit automatiquement la synthèse en direct de votre entreprise (nombre de serveurs Minecraft et FiveM, VPS actifs, alertes de complétude critiques, tickets SAV urgents). En cas de saturation temporaire du modèle IA (429/503), Nexus retente automatiquement côté serveur puis place la demande en file d’attente active côté client et la renvoie automatiquement jusqu’à prise en charge complète sans perdre le message.',
    concreteActions: [
      'Contexte live complet de tout le parc Minecraft, FiveM, VPS et SAV',
      'Détection proactive des éléments oubliés ou critiques',
      'Renvoi automatique continu en cas de saturation jusqu’à prise en charge',
      'Boutons d’action directe vers les écrans de résolution et scripts copiables',
    ],
    apiEndpoints: ['POST /api/ai/assistant'],
  },
  {
    id: 'cap-support-sav',
    domainId: 'ai_support',
    title: 'Service Client (SAV) & Triage Automatique IA',
    targetTab: 'support',
    actionLabel: 'Ouvrir le Service Client',
    sinceUpdateId: 'upd-07',
    shortSummary:
      'Centralise les tickets clients, trie les priorités par IA, repère les infos manquantes et rédige la réponse.',
    longDescription:
      'Regroupe les tickets créés en interne ou soumis automatiquement par vos sites vitrines/espace client via API. Pour chaque ticket, le triage IA détermine l’urgence (urgente, haute, normale, basse), identifie la cause probable, liste précisément les informations manquantes à demander au client (logs console, IP VPS, ID Pterodactyl, facture) et propose un brouillon de réponse modifiable avant envoi.',
    concreteActions: [
      'Gestion des statuts (nouveau, en cours, attente client, résolu) et fil de messages',
      'Triage IA en 1 clic + repérage des infos manquantes',
      'Réception directe de tickets externes depuis vos domaines autorisés',
    ],
    apiEndpoints: [
      'GET /api/support/tickets',
      'POST /api/support/tickets/:id/triage',
      'POST /api/nexus/v1/tickets',
    ],
  },

  // ENTERPRISE STATS & API
  {
    id: 'cap-enterprise-stats',
    domainId: 'enterprise_stats',
    title: 'Statistiques Entreprise & Parc Serveurs Consolidé',
    targetTab: 'stats',
    actionLabel: 'Voir les statistiques',
    sinceUpdateId: 'upd-06',
    shortSummary:
      'Tableaux de bord RAM/Disque/Joueurs, métriques commerciales et filtre unifié Minecraft / FiveM / VPS / Tests.',
    longDescription:
      'Consolide en une seule vue toute la santé de l’entreprise : nombre total de serveurs et machines (Minecraft, FiveM, VPS, machines manuelles, panels de test, nœuds externes), RAM et disque alloués, répartition par moteur/loader, taux de résolution API, clients actifs, abonnements, revenus mensuels et tickets. Permet la saisie manuelle rapide ou la synchronisation API automatisée et l’export JSON.',
    concreteActions: [
      'Filtrage du parc complet par catégorie (Minecraft, FiveM, VPS & Nœuds, Tests Admin)',
      'Saisie ou ingestion API des données commerciales (clients, MRR, churn, tickets)',
      'Export instantané des statistiques complètes au format JSON',
    ],
    apiEndpoints: [
      'GET /api/stats',
      'POST /api/stats/telemetry',
      'POST /api/nexus/v1/telemetry',
    ],
  },
  {
    id: 'cap-projects-machines',
    domainId: 'enterprise_stats',
    title: 'Inventaire Projets, Panels de Test & Liaison Ptero par Projet',
    targetTab: 'inventory',
    actionLabel: 'Projets & Machines',
    sinceUpdateId: 'upd-05',
    shortSummary:
      'Chaque projet (MC ou FiveM) sauvegarde sa propre API Pterodactyl chiffrée et liste toutes les machines accessibles.',
    longDescription:
      'Centralise tous les serveurs créés (Minecraft et FiveM), les VPS provisionnés, les panels externes ajoutés manuellement et le fichier de sauvegarde personnel de chaque compte administrateur. Chaque projet peut être lié de façon permanente à un panel Pterodactyl spécifique (URL, serverId, clé API client chiffrée AES côté serveur) afin de s’y reconnecter en 1 clic.',
    concreteActions: [
      'Liaison API Pterodactyl individuelle et chiffrée par projet Minecraft ou FiveM',
      'Registre unifié des VPS SSH, panels et serveurs accessibles par Nexus',
      'Activation ou réinitialisation du panel de test personnel de l’admin connecté',
    ],
    apiEndpoints: [
      'GET /api/inventory',
      'POST /api/blueprints/:id/pterodactyl-link',
      'POST /api/fivem/blueprints/:id/pterodactyl-link',
      'POST /api/machines',
    ],
  },
  {
    id: 'cap-api-gateway',
    domainId: 'enterprise_stats',
    title: 'Passerelle API Entreprise & Domaines Connectés',
    targetTab: 'api-gateway',
    actionLabel: 'Gérer la Passerelle API',
    sinceUpdateId: 'upd-04',
    shortSummary:
      'Clés API scopées par domaine (CORS dynamique) pour connecter vos sites, boutiques et agents à Nexus.',
    longDescription:
      'Créez des clés d’intégration associées à vos domaines web avec permissions granulaires (vps:provision, servers:manage, support:assist, events:write, *). Permet à vos sites externes de demander de l’aide IA (/api/nexus/v1/help), pousser des tickets SAV, remonter CPU/RAM/revenus ou lancer des installations VPS tout en gardant un journal en direct des appels.',
    concreteActions: [
      'Validation CORS automatique par origine autorisée',
      'Permissions ciblées et révocation instantanée des clés API',
      'Journal détaillé de chaque requête API reçue et traitée',
    ],
    apiEndpoints: [
      'POST /api/nexus/v1/help',
      'POST /api/nexus/v1/telemetry',
      'POST /api/nexus/v1/tickets',
      'POST /api/nexus/v1/vps/provision',
    ],
  },
  {
    id: 'cap-smart-search',
    domainId: 'enterprise_stats',
    title: 'Recherche Intelligente Multi-Intentions (Centre de Contrôle)',
    targetTab: 'hub',
    actionLabel: 'Centre de contrôle',
    sinceUpdateId: 'upd-05',
    shortSummary:
      'Comprend les fautes de frappe et synonymes ("mdp", "pack zip", "serv fivem", "installer docker") et ouvre la cible.',
    longDescription:
      'Barre de recherche rapide (raccourci clavier `/`) placée au-dessus des catégories dans le Centre de contrôle. Utilise la normalisation d’accents, un dictionnaire de synonymes métier (hébergement, Minecraft, FiveM, Pterodactyl, SAV, sécurité) et la distance de Damerau-Levenshtein pour classer actions rapides, pages, catégories et projets existants et ouvrir la meilleure correspondance avec Entrée.',
    concreteActions: [
      'Tolérance aux fautes de frappe et abréviations courantes',
      'Ouverture directe des écrans, modales ou projets correspondants',
      'Classement explicite avec justification de la correspondance détectée',
    ],
  },

  // SECURITY & ADMIN
  {
    id: 'cap-completeness-audit',
    domainId: 'security_admin',
    title: 'Contrôle Global & Détection des Informations Manquantes',
    targetTab: 'completeness',
    actionLabel: 'Contrôler les manques',
    sinceUpdateId: 'upd-07',
    shortSummary:
      'Scanne sécurité, serveurs MC & FiveM, VPS, télémétrie et SAV pour détecter tout oubli et réparer en 1 clic.',
    longDescription:
      'Exécute un audit en direct de toute votre installation Nexus : clés API ou domaines manquants, fichiers critiques absents ou non valides sur Minecraft (EULA, properties, JAR) et FiveM (/server.cfg, /resources.cfg, oxmysql, sv_licenseKey par défaut, OneSync), VPS en erreur, télémétrie commerciale non renseignée et tickets urgents sans triage. Calcule un score de complétude réel et offre un bouton "Corriger automatiquement" pour les réparations fichiers.',
    concreteActions: [
      'Score global de complétude calculé sur les contrôles réels',
      'Filtrage par sévérité (Critiques, Importants, Recommandés)',
      'Auto-fix en 1 clic pour fichiers Minecraft, JAR et fichiers FiveM',
    ],
    apiEndpoints: [
      'GET /api/completeness',
      'POST /api/completeness/autofix',
    ],
  },
  {
    id: 'cap-admin-account-sandbox',
    domainId: 'security_admin',
    title: 'Compte Administrateur, Auth Scrypt & Sandbox Personnel Isolé',
    targetTab: 'account',
    actionLabel: 'Gérer mon compte',
    sinceUpdateId: 'upd-02',
    shortSummary:
      'Gestion du nom d’utilisateur, mot de passe chiffré scrypt, révocation de sessions et sandbox personnel isolé.',
    longDescription:
      'Protège l’ensemble des routes d’administration via mot de passe maître salé/haché scrypt, jeton signé HMAC avec horodatage révocable lors du changement de mot de passe ou de la déconnexion globale, et limitation anti-brute-force. Chaque administrateur dispose de son propre panel de test isolé dans .data/sandboxes/<admin>.json.',
    concreteActions: [
      'Révocation immédiate de toutes les sessions actives (/api/admin/logout)',
      'Rotation automatique des jetons lors d’un changement de mot de passe',
      'Sauvegarde automatique isolée du panel de test par compte (permissions 0600)',
    ],
    apiEndpoints: [
      'GET /api/admin/status',
      'PATCH /api/admin/account',
      'POST /api/admin/change-password',
      'POST /api/admin/logout',
      'POST /api/sandbox/personal/reset',
    ],
  },
  {
    id: 'cap-security-hardening',
    domainId: 'security_admin',
    title: 'Bouclier Sécurité Infrastructure, SSRF & Archives .zip',
    targetTab: 'completeness',
    actionLabel: 'Vérifier la sécurité',
    sinceUpdateId: 'upd-11',
    shortSummary:
      'Protection anti-brute-force, confinement SSRF multi-redirections, contrôle Zip Slip/Zip Bomb et en-têtes HTTP.',
    longDescription:
      'Verrouille toutes les surfaces critiques : limitation de débit sur l’authentification, l’API externe et les webhooks ; vérification stricte de chaque saut de redirection HTTP et des URLs WebSocket Wings contre les réseaux privés ou métadonnées cloud ; isolation par administrateur des connexions Pterodactyl live ; plafonds Zip Slip / Zip Bomb sur les archives ressources ; liaison stricte de l’en-tête Origin sur la passerelle API et validation des schémas http(s) sur les liens externes.',
    concreteActions: [
      'Rate limiting sur /api/admin/login, passerelle /api/nexus/v1 et webhooks',
      'Confinement SSRF avec re-validation manuelle de toutes les redirections HTTP & WebSockets',
      'Protection Zip Slip / Zip Bomb (limites entrées, octets décompressés et chemins sûrs)',
      'Validation stricte de l’origine CORS liée à la clé API et en-têtes HTTP sécurisés',
    ],
  },
  {
    id: 'cap-audit-logs',
    domainId: 'security_admin',
    title: 'Journal d’Activité & Export Brut nexus-audit.log',
    targetTab: 'audit-logs',
    actionLabel: 'Ouvrir les logs',
    sinceUpdateId: 'upd-02',
    shortSummary:
      'Trace chaque action importante Admin, Nexus IA et API avec filtres et téléchargement direct en fichier .log.',
    longDescription:
      'Enregistre de façon persistante chaque événement clé (connexions, modifications de compte, créations/déploiements Minecraft et FiveM, auto-heal, installations VPS, appels passerelle API et réponses SAV) avec acteur, catégorie, cible et statut, et permet de filtrer ou télécharger à tout moment le fichier nexus-audit.log complet.',
    concreteActions: [
      'Traçabilité complète Admin, Nexus IA et API Externe',
      'Filtrage par acteur, catégorie et recherche texte',
      'Téléchargement direct au format .log standard',
    ],
    apiEndpoints: [
      'GET /api/audit-logs',
      'GET /api/audit-logs/download',
    ],
  },
  {
    id: 'cap-modules-folders',
    domainId: 'security_admin',
    title: 'Organisateur de Dossiers, Sous-dossiers & Capacités Nexus',
    targetTab: 'modules',
    actionLabel: 'Organiser Nexus',
    sinceUpdateId: 'upd-04',
    shortSummary:
      'Crée des dossiers personnalisés comme un explorateur et suit les prochaines évolutions prévues.',
    longDescription:
      'Permet de structurer l’explorateur Nexus en créant vos propres dossiers ou sous-dossiers, d’activer ou masquer les modules secondaires non essentiels et de consigner de nouvelles idées de fonctionnalités à développer prochainement.',
    concreteActions: [
      'Création de dossiers racines ou sous-dossiers par catégorie',
      'Activation/masquage des outils optionnels',
      'Liste évolutive des futures capacités à brancher',
    ],
  },
  {
    id: 'cap-error-memory',
    domainId: 'ai_support',
    title: 'Résolution Autonome d’Erreurs, Lecture Console & Mémoire Apprenante',
    targetTab: 'ptero-provision',
    actionLabel: 'Voir la mémoire apprise',
    sinceUpdateId: 'upd-13',
    shortSummary:
      'Lit la console lui-même, cherche les solutions avec l’IA et sur Internet jusqu’à résolution, et mémorise chaque correctif.',
    longDescription:
      'Dès qu’une erreur survient lors d’une installation Pterodactyl en SSH ou au démarrage d’un serveur Minecraft/FiveM, Nexus lit automatiquement les logs console (SSH stdout/stderr ou WebSocket Wings + /logs/latest.log), consulte d’abord sa base d’erreurs apprises (.data/learned-solutions.json), puis effectue une recherche IA + Internet (Google Search grounding) et applique des solutions variées en boucle (jusqu’à 8 tentatives) sans abandonner au premier échec. Chaque solution qui réussit est mémorisée et son score de fiabilité est mis à jour.',
    concreteActions: [
      'Lecture autonome de la console Wings/FXServer/Minecraft et des flux SSH',
      'Boucle persistante multi-tentatives jusqu’à démarrage ou installation propre',
      'Recherche Internet + IA croisée avec liste des tentatives déjà essayées',
      'Apprentissage continu avec compteur de réussite dans .data/learned-solutions.json',
    ],
    apiEndpoints: [
      'GET /api/pterodactyl/console/read',
      'POST /api/pterodactyl/boot-verify',
      'POST /api/fivem/pterodactyl/boot-verify',
      'GET /api/error-memory',
    ],
  },
];

export const NEXUS_UPDATES: NexusUpdateEntry[] = [
  {
    id: 'upd-15',
    editionNumber: 15,
    date: '2026-11-29',
    title: 'Création Automatique de Node Pterodactyl, Allocations, Token Wings & systemctl restart wings',
    shortSummary:
      'L’onglet Configuration & Automatisation crée désormais automatiquement la Location, la Node, les Allocations, génère le token Wings, exécute wings configure et redémarre wings.',
    longOverview:
      'En plus de l’installation du Panel et de Wings, Nexus automatise intégralement l’étape Node & Allocations dans l’onglet Config : création de la Location (loc1 par défaut), création ou mise à jour de la Node (node 1, mode Public, Use HTTP connection, Behind Proxy, FQDN pré-rempli, 1 000 000 MB RAM/Disque, Over-Allocation -1), ajout idempotent des allocations (IP + plage 30120-30220 par défaut) avec ouverture automatique des ports UFW/firewalld, génération du token Application API Wings, exécution directe de wings configure dans la console (avec repli /etc/pterodactyl/config.yml garanti) puis systemctl restart wings. Un bouton dédié permet aussi de lancer uniquement cette étape sur un VPS déjà installé.',
    detailedChanges: [
      {
        title: 'Location, Node & Over-Allocation automatisés dans l’onglet Config',
        detail:
          'Pré-remplissage instantané (node 1, loc1, Public, HTTP, Behind Proxy, 1 000 000 RAM/Disk, -1 Over-Allocation) synchronisé avec l’IP du VPS.',
      },
      {
        title: 'Allocations par plage de ports & ouverture pare-feu (30120-30220)',
        detail:
          'Ajout en transaction SQL des ports choisis sur l’IP allouée et ouverture automatique TCP/UDP sur UFW ou firewalld.',
      },
      {
        title: 'Génération Token Wings + wings configure + systemctl restart wings',
        detail:
          'Génère le token, configure /etc/pterodactyl/config.yml en console (sans fuite de secret dans les journaux) et redémarre le démon wings avec vérification active et diagnostic IA dédié en cas d’échec.',
      },
    ],
    addedCapabilityIds: ['cap-vps-ptero-install', 'cap-error-memory'],
    highlightTab: 'ptero-provision',
    highlightLabel: 'Créer une Node sur VPS',
  },
  {
    id: 'upd-14',
    editionNumber: 14,
    date: '2026-11-29',
    title: 'Bouclier Anti-"Welcome to nginx!", Vérification HTTP Réelle & Réparation VPS 1-Clic',
    shortSummary:
      'Élimination permanente de la page par défaut "Welcome to nginx!" lors des installations Pterodactyl, test HTTP réel automatique et bouton de réparation sur VPS existant.',
    longOverview:
      'Auparavant, si /var/www/pterodactyl/artisan existait déjà ou si Nginx utilisait /etc/nginx/conf.d/default.conf ou un bloc server inline dans nginx.conf (fréquent sur Ubuntu mainline, Debian ou Rocky/AlmaLinux), le site web affichait "Welcome to nginx!" malgré un code de sortie 0. Désormais, la configuration Nginx, la détection dynamique du socket PHP-FPM, la suppression de tous les blocs default_server concurrents et l’ouverture UFW/firewalld s’exécutent de façon idempotente à chaque passage. Une double vérification HTTP (locale sur le VPS + externe sur l’URL du Panel) rejette toute page "Welcome to nginx!", erreur 502 ou code PHP brut et déclenche immédiatement la boucle autonome IA + Internet + Mémoire Nexus.',
    detailedChanges: [
      {
        title: 'Suppression totale de toutes les sources "Welcome to nginx!"',
        detail:
          'Arrêt d’Apache/httpd, suppression de sites-enabled/default et conf.d/default.conf, neutralisation des blocs server inline dans nginx.conf et placement intelligent selon le dossier réellement inclus.',
      },
      {
        title: 'Double vérification HTTP réelle du Panel Web avant validation',
        detail:
          'Nexus interroge réellement http://127.0.0.1 et l’URL publique : toute page par défaut Nginx, 502 Bad Gateway ou erreur 500 déclenche automatiquement l’auto-réparation IA + Web et l’apprentissage.',
      },
      {
        title: 'Bouton "Vérifier & Réparer Panel / Nginx existant"',
        detail:
          'Répare en 1 clic un VPS déjà installé sans écraser la base MariaDB ni les comptes existants tout en corrigeant Nginx, PHP-FPM et les droits Laravel.',
      },
    ],
    addedCapabilityIds: ['cap-vps-ptero-install', 'cap-error-memory'],
    highlightTab: 'ptero-provision',
    highlightLabel: 'Réparer ou installer sur VPS',
  },
  {
    id: 'upd-13',
    editionNumber: 13,
    date: '2026-11-29',
    title: 'Résolution Autonome Continue d’Erreurs, Lecture Console & Mémoire Apprenante',
    shortSummary:
      'Nexus lit lui-même la console SSH/Pterodactyl/FiveM, n’abandonne plus tant qu’une solution n’est pas trouvée (IA + recherche Internet en boucle) et apprend de chaque erreur résolue.',
    longOverview:
      'Lorsqu’une erreur survient durant l’installation automatique Pterodactyl sur VPS ou lors du démarrage d’un serveur Minecraft ou FiveM, Nexus n’attend plus que l’administrateur copie les logs : il lit directement la console (flux SSH, WebSocket Wings ou latest.log), consulte sa mémoire persistante des erreurs apprises, recherche la cause sur Internet via Google Search + IA, applique les correctifs (commandes SSH filtrées en sécurité, paquets, server.cfg, resources.cfg, Java, server.jar) et réessaie jusqu’à 8 cycles différents tant que l’installation ou le démarrage n’est pas sain. Chaque correctif validé est mémorisé dans .data/learned-solutions.json avec compteur de succès.',
    detailedChanges: [
      {
        title: 'Lecture autonome des consoles SSH, Minecraft & FiveM',
        detail:
          'Nouveau lecteur live Wings/log GET /api/pterodactyl/console/read et capture automatique de la console SSH sur chaque échec.',
      },
      {
        title: 'Boucle persistante IA + Internet (jusqu’à 8 tentatives distinctes)',
        detail:
          'Dépannage continu sur VPS Pterodactyl, Minecraft (/api/pterodactyl/boot-verify) et FiveM (/api/fivem/pterodactyl/boot-verify) sans jamais répéter un correctif qui a échoué.',
      },
      {
        title: 'Mémoire apprenante auto-améliorée (.data/learned-solutions.json)',
        detail:
          'Sauvegarde des signatures d’erreurs, diagnostics, commandes sûres et sources Web, avec réutilisation prioritaire et suivi réussite/échec visible dans l’onglet VPS.',
      },
    ],
    addedCapabilityIds: ['cap-error-memory'],
    highlightTab: 'ptero-provision',
    highlightLabel: 'Ouvrir Installation VPS & Mémoire',
  },
  {
    id: 'upd-12',
    editionNumber: 12,
    date: '2026-11-29',
    title: 'Installation Automatique Réelle Pterodactyl (Panel Site HTTP & Wings)',
    shortSummary:
      'Correction complète du script d’installation SSH Pterodactyl : déploiement non-interactif complet (PHP 8.3, MariaDB, Redis, Nginx HTTP, Panel & Wings) avec URL HTTP et script HTTP/HTTPS personnalisable.',
    longOverview:
      'Auparavant, l’installateur téléchargeait le script interactif sans l’exécuter automatiquement et forçait HTTPS sur les domaines. Nexus déploie désormais automatiquement en SSH (sans aucune question bloquante) l’ensemble complet Pterodactyl Panel (panel.tar.gz officiel, PHP 8.3, Composer, MariaDB, Redis, pteroq.service, création automatique de l’administrateur client via php artisan) et/ou Wings + Docker CE, en servant le site web directement sur http:// par défaut (ou https:// si Certbot SSL est demandé) et en acceptant un script ptero HTTP/HTTPS personnalisé.',
    detailedChanges: [
      {
        title: 'Installation réelle non-interactive de Pterodactyl Panel & Wings',
        detail:
          'Exécute toute la pile PHP 8.3, MariaDB, Redis, Nginx, Composer, migrations SQL, compte admin client et démon Docker/Wings sans blocage TUI.',
      },
      {
        title: 'Support natif des sites HTTP (http://) & URL script HTTP/HTTPS',
        detail:
          'Accepte les URLs http://panel.exemple.fr ou IP directe par défaut, ajoute une option explicite HTTPS Let’s Encrypt et permet d’indiquer une URL de script ptero HTTP/HTTPS vérifiée.',
      },
      {
        title: 'Mode SSH réel par défaut & keepalives longue durée',
        detail:
          'L’interface active directement l’installation SSH réelle avec keepalives SSH et délai SSE illimité pendant les installations apt/composer.',
      },
    ],
    addedCapabilityIds: ['cap-vps-ptero-install'],
    highlightTab: 'ptero-provision',
    highlightLabel: 'Installer Pterodactyl sur VPS',
  },
  {
    id: 'upd-11',
    editionNumber: 11,
    date: '2026-11-29',
    title: 'Bouclier Sécurité Maximale & Fiabilisation Création FiveM',
    shortSummary:
      'Durcissement complet de l’authentification, des sessions, des téléchargements .zip et des appels réseau, et résolution complète du bug "invalid json" sur la création de serveur FiveM.',
    longOverview:
      'Cette mise à jour sécurise l’ensemble de la chaîne d’administration et corrige la création IA FiveM de bout en bout. Côté sécurité : limitation anti-brute-force, révocation globale des sessions (/api/admin/logout et changement de mot de passe), politique stricte de mots de passe, non-divulgation d’identité avant connexion, isolation des connexions Pterodactyl par admin, vérification manuelle des redirections HTTP/WebSocket contre les accès réseau privés, limites Zip Slip/Zip Bomb, liaison stricte Origin-clé sur /api/nexus/v1/*, droits restreints sur .data (0700/0600) et validation des liens externes http(s). Côté FiveM : parsing JSON résilient sur les réponses IA avec reprise automatique, émission garantie de l’événement final SSE complete, et réponses JSON propres sur toutes les routes /api.',
    detailedChanges: [
      {
        title: 'Authentification, Sessions Révocables & Anti Brute-Force',
        detail:
          'Rate limiting glissant, vérification stricte du nom d’utilisateur, révocation de tous les jetons existants sur déconnexion globale ou changement de mot de passe, et blocage des mots de passe faibles.',
      },
      {
        title: 'Protection SSRF, Redirections, Wings WebSocket & Zip Bomb',
        detail:
          'Chaque URL distante et chaque redirection HTTP est re-validée contre les hôtes locaux/privés avant lecture, les archives GitHub bloquent la traversée de chemins et plafonnent la taille décompressée.',
      },
      {
        title: 'Résolution complète du bug "invalid json" sur FiveM',
        detail:
          'Extraction JSON IA tolérante aux blocs Markdown avec bascule déterministe, ajout de l’événement final complete manquant sur /api/fivem/ai/build et garantie de réponses JSON sur toute erreur /api.',
      },
    ],
    addedCapabilityIds: ['cap-security-hardening', 'cap-fivem-architect'],
    highlightTab: 'fivem-architect',
    highlightLabel: 'Créer un serveur FiveM',
  },
  {
    id: 'upd-10',
    editionNumber: 10,
    date: '2026-11-28',
    title: 'Renvoi automatique continu du Bot & Copilote en cas de saturation',
    shortSummary:
      'Le Bot & Copilote Nexus et le Triage IA SAV renvoient automatiquement la demande de l’administrateur jusqu’à ce que le système puisse la prendre en charge.',
    longOverview:
      'Lorsqu’un pic de charge ou une saturation temporaire survient sur le modèle IA, Nexus n’abandonne plus la demande avec un simple message de saturation : une double boucle de reprise automatique (backoff exponentiel côté serveur puis file d’attente active avec compteur en direct côté navigateur) renvoie la même demande jusqu’à obtenir la réponse complète, tout en laissant un bouton pour forcer un renvoi immédiat ou annuler.',
    detailedChanges: [
      {
        title: 'Reprise automatique côté serveur (withGeminiRetry)',
        detail:
          'Jusqu’à 4 tentatives immédiates avec backoff progressif sur les erreurs transitoires (429, 503, UNAVAILABLE, surcharge réseau) sans interrompre la requête.',
      },
      {
        title: 'File d’attente active côté Bot & Copilote',
        detail:
          'Si le système reste saturé, l’interface conserve la demande et la renvoie automatiquement toutes les quelques secondes jusqu’à prise en charge, avec bouton Renvoyer maintenant et Annuler.',
      },
      {
        title: 'Journal d’audit propre & Triage SAV résilient',
        detail:
          'Le triage IA des tickets clients bénéficie également de la reprise automatique et le journal nexus-audit.log évite les doublons lors des renvois.',
      },
    ],
    addedCapabilityIds: ['cap-bot-copilot', 'cap-support-sav'],
    highlightTab: 'assistant',
    highlightLabel: 'Tester le Bot Nexus',
  },
  {
    id: 'upd-09',
    editionNumber: 9,
    date: '2026-11-28',
    title: 'Registre des Capacités & Journal des Mises à jour Nexus',
    shortSummary:
      'Ajout d’un espace central regroupant tout ce que Nexus sait faire en version résumée et en version détaillée, ainsi que l’historique complet de chaque mise à jour.',
    longOverview:
      'Cette mise à jour crée une documentation vivante intégrée directement dans Nexus : vous pouvez basculer instantanément entre la vue résumée de toutes les capacités actuelles, la fiche longue détaillée de chaque outil et la chronologie complète des mises à jour. Un export Markdown (.md) et la copie rapide du résumé permettent aussi de partager facilement la liste des capacités.',
    detailedChanges: [
      {
        title: 'Vue Résumée de tout ce que Nexus sait faire',
        detail:
          'Synthèse structurée par grand pôle (Minecraft, FiveM, Infrastructure VPS, Bot IA & SAV, Statistiques & API, Sécurité & Admin) avec accès direct en 1 clic vers chaque outil.',
      },
      {
        title: 'Version Détaillée (en long) par capacité',
        detail:
          'Description complète du fonctionnement interne, liste des actions concrètes couvertes et endpoints API associés pour chaque capacité.',
      },
      {
        title: 'Journal chronologique des Mises à jour',
        detail:
          'Chaque update présente son résumé court et sa version longue détaillée afin de suivre exactement ce qui a été ajouté à chaque étape.',
      },
      {
        title: 'Export Markdown & Copie instantanée',
        detail:
          'Téléchargement du manuel complet des capacités et updates en .md ou copie directe du résumé dans le presse-papiers.',
      },
    ],
    addedCapabilityIds: [],
    highlightTab: 'capabilities',
    highlightLabel: 'Explorer le registre complet',
  },
  {
    id: 'upd-08',
    editionNumber: 8,
    date: '2026-11-28',
    title: 'Suite Complète Serveurs FiveM (GTA V)',
    shortSummary:
      'Ajout d’un nouveau jeu complet dans Serveurs de Jeux > FiveM : Architecte Qbox/QBCore/ESX/Standalone, Pack Ressources .zip, Catalogue GitHub, Inspecteur de fautes & Auto-Heal FXServer.',
    longOverview:
      'Nexus gère désormais GTA V FiveM avec la même profondeur que Minecraft. L’architecte sélectionne ou configure le framework (Qbox, QBCore, ESX Legacy, Standalone) et le Game Build, calcule automatiquement l’ordre de démarrage ensure sans casser les dépendances (oxmysql → ox_lib → pma-voice → core → jobs), génère server.cfg, resources.cfg, permissions.cfg, database.sql et txadmin-recipe.yaml, télécharge toutes les ressources GitHub en 1 Pack .zip, corrige les fautes de frappe (/ressources/, fx_manifest.lua, servre.cfg) et diagnostique les crashs FXServer.',
    detailedChanges: [
      {
        title: 'Architecte FiveM & Pack Ressources .zip en 1 clic',
        detail:
          'Création guidée ou par presets avec tri topologique ensure et téléchargement groupé des ressources depuis GitHub.',
      },
      {
        title: 'Catalogue Ressources vérifiées & recherche GitHub',
        detail:
          'Suite Overextended, frameworks, métiers, mappings MLO, véhicules et recherche directe topic:fivem avec dépendances automatiques.',
      },
      {
        title: 'Inspecteur de fichiers FiveM & Auto-Heal console',
        detail:
          'Correction auto de /ressources/ → /resources/, fx_manifest.lua → fxmanifest.lua, et réparation ciblée de sv_licenseKey, oxmysql ou exports manquants.',
      },
      {
        title: 'Intégration globale Parc, Audit, Inventaire & Recherche',
        detail:
          'Les projets FiveM apparaissent dans les Statistiques Entreprise (filtre FiveM dédié), l’Audit de Complétude, Projets & Machines (liaison API Ptero) et la Recherche Intelligente.',
      },
    ],
    addedCapabilityIds: [
      'cap-fivem-architect',
      'cap-fivem-catalog',
      'cap-fivem-files-typo',
      'cap-fivem-console',
    ],
    highlightTab: 'fivem-architect',
    highlightLabel: 'Ouvrir l’Architecte FiveM',
  },
  {
    id: 'upd-07',
    editionNumber: 7,
    date: '2026-11-28',
    title: 'Super-Bot Contrôle Nexus, Service Client IA, Stacks VPS & Audit Complétude',
    shortSummary:
      'Transformation de Nexus en copilote complet d’hébergeur : Service Client IA (SAV), Contrôle des informations manquantes avec auto-fix, installation de 8 stacks Linux sur VPS et Bot connecté à tout le parc.',
    longOverview:
      'Cette mise à jour dote Nexus de véritables capacités opérationnelles multi-métiers pour gérer une entreprise d’hébergement : le Service Client centralise et trie les tickets par IA en repérant les informations manquantes côté client ; l’Auto-Installateur VPS ajoute 8 stacks Linux (Docker, Nginx+SSL, MariaDB, PostgreSQL+Redis, UFW+Fail2Ban, Sonde Nexus, Node.js+PM2, Java 21) ; l’Audit de Complétude calcule un score sur tout le système et corrige en 1 clic les configurations manquantes ; enfin, le Bot Nexus reçoit tout le contexte entreprise en direct et propose des boutons d’action immédiate.',
    detailedChanges: [
      {
        title: 'Service Client (SAV) & Triage IA',
        detail:
          'Réception des tickets internes ou via /api/nexus/v1/tickets, détection des infos manquantes (IP, logs, ID), tri de priorité et rédaction de réponses.',
      },
      {
        title: 'Contrôle & Informations Manquantes + Auto-Fix',
        detail:
          'Inspection transversale Sécurité, Serveurs, VPS, Télémétrie et SAV avec bouton Corriger automatiquement sur les fichiers ou binaires.',
      },
      {
        title: '8 Stacks Linux & Sonde Télémétrie VPS',
        detail:
          'Déploiement SSH/script de Docker, Nginx+Certbot, bases de données, pare-feu et agent de remontée métrique.',
      },
      {
        title: 'Bot Contrôle Temps Réel avec boutons d’action',
        detail:
          'Le copilote détecte automatiquement les manques du parc et propose des raccourcis cliquables pour agir tout de suite.',
      },
    ],
    addedCapabilityIds: [
      'cap-vps-stacks',
      'cap-bot-copilot',
      'cap-support-sav',
      'cap-completeness-audit',
    ],
    highlightTab: 'completeness',
    highlightLabel: 'Ouvrir l’Audit Complétude',
  },
  {
    id: 'upd-06',
    editionNumber: 6,
    date: '2026-11-27',
    title: 'Statistiques Entreprise & Télémétrie Temps Réel',
    shortSummary:
      'Tableau de bord consolidé de l’entreprise d’hébergement : parc complet des serveurs actuels, RAM/Disque, santé passerelle API et endpoint de télémétrie pour données futures.',
    longOverview:
      'Regroupe dans une vue dédiée tous les serveurs actuels (Minecraft, VPS, machines ajoutées, panels de test, nœuds externes), calcule la capacité totale allouée et expose POST /api/nexus/v1/telemetry ainsi qu’une saisie manuelle pour suivre clients actifs, abonnements, revenus mensuels et tickets support.',
    detailedChanges: [
      {
        title: 'KPI Entreprise & Parc Consolidé',
        detail:
          'Nombre de serveurs en ligne, RAM/Disque cumulés, santé API/Audit et répartition par moteurs et OS.',
      },
      {
        title: 'Ingestion Télémétrie Future (/api/nexus/v1/telemetry)',
        detail:
          'Permet à votre boutique, espace client ou sondes VPS d’envoyer leurs chiffres commerciaux et CPU/RAM/joueurs en direct.',
      },
    ],
    addedCapabilityIds: ['cap-enterprise-stats'],
    highlightTab: 'stats',
    highlightLabel: 'Voir les Statistiques',
  },
  {
    id: 'upd-05',
    editionNumber: 5,
    date: '2026-11-27',
    title: 'Sauvegardes Admin, Projets/Machines, Liaison Ptero & Recherche Intelligente',
    shortSummary:
      'Panel de test isolé par compte admin, inventaire global des projets et machines avec API Ptero chiffrée par projet, et barre de recherche intelligente au-dessus des catégories.',
    longOverview:
      'Chaque administrateur dispose désormais de sa sauvegarde personnelle de test (.data/sandboxes/<admin>.json), chaque projet enregistre sa propre liaison API Pterodactyl chiffrée côté serveur, l’inventaire liste toutes les machines accessibles par Nexus, et la recherche intelligente (tolérante aux fautes et synonymes) ouvre directement le bon écran ou bouton.',
    detailedChanges: [
      {
        title: 'Panels de test isolés par compte admin',
        detail:
          'Chaque compte conserve ses fichiers, variables Egg et état d’alimentation indépendamment des autres admins.',
      },
      {
        title: 'Projets liés individuellement à leur panel Pterodactyl',
        detail:
          'URL, identifiant serveur et clé API Client chiffrée sauvegardés directement sur chaque projet avec reconnexion en 1 clic.',
      },
      {
        title: 'Recherche Intelligente Nexus (raccourci /)',
        detail:
          'Détecte l’intention même avec des fautes ou abréviations ("mdp", "installer ptero vps", "zip mods") et classe les meilleurs résultats.',
      },
    ],
    addedCapabilityIds: ['cap-projects-machines', 'cap-smart-search'],
    highlightTab: 'inventory',
    highlightLabel: 'Ouvrir Projets & Machines',
  },
  {
    id: 'upd-04',
    editionNumber: 4,
    date: '2026-11-26',
    title: 'Réorganisation Intuitive, Auto-Install VPS Pterodactyl & Passerelle API',
    shortSummary:
      'Nouvelle arborescence de dossiers plus logique, auto-installateur Pterodactyl Panel/Wings par SSH et passerelle API pour connecter vos sites web et domaines.',
    longOverview:
      'Refonte complète de la navigation par dossiers thématiques (Serveurs de Jeux, Infrastructure VPS & Pterodactyl, IA/API/Domaines, Administration & Sécurité), ajout du provisionnement automatique de Pterodactyl sur VPS client et ouverture de la Passerelle API avec clés par domaine.',
    detailedChanges: [
      {
        title: 'Explorateur par dossiers & sous-dossiers',
        detail:
          'Suppression des écrans encombrants au profit d’une navigation intuitive et personnalisable.',
      },
      {
        title: 'Provisionnement VPS Pterodactyl Panel & Wings',
        detail:
          'Installation automatisée multi-OS avec retour des identifiants client finaux.',
      },
      {
        title: 'Passerelle API Multi-Domaines',
        detail:
          'Clés scopées, règles CORS par origine et journal des requêtes externes.',
      },
    ],
    addedCapabilityIds: [
      'cap-vps-ptero-install',
      'cap-api-gateway',
      'cap-modules-folders',
    ],
    highlightTab: 'ptero-provision',
    highlightLabel: 'Voir Auto-Install VPS',
  },
  {
    id: 'upd-03',
    editionNumber: 3,
    date: '2026-11-25',
    title: 'Correcteur Intelligent de Fautes de Frappe & Pack Mods Client .zip',
    shortSummary:
      'Inspection sémantique des fichiers inconnus avec renommage automatique des fautes, et téléchargement en 1 clic d’un .zip regroupant tous les mods client.',
    longOverview:
      'Lors de la création ou vérification d’un serveur Minecraft, Nexus analyse désormais le contenu des fichiers non reconnus pour deviner leur rôle exact et renommer automatiquement dossiers et fichiers mal orthographiés. Côté joueurs, un bouton unique assemble et télécharge tous les mods client dans une archive .zip.',
    detailedChanges: [
      {
        title: 'Analyse de contenu & renommage des fautes de frappe',
        detail:
          'Corrige /modz → /mods, /plugns → /plugins, servr.properties → server.properties ou fabric.mod.json déplacés.',
      },
      {
        title: 'Bouton Pack .zip client des mods',
        detail:
          'Archive prête à distribuer aux joueurs avec uniquement les mods nécessaires côté client.',
      },
    ],
    addedCapabilityIds: ['cap-mc-client-zip', 'cap-mc-files-typo'],
    highlightTab: 'files',
    highlightLabel: 'Tester l’inspecteur Fichiers',
  },
  {
    id: 'upd-02',
    editionNumber: 2,
    date: '2026-11-24',
    title: 'Authentification Corrigée, Profil Compte Admin & Journal .log',
    shortSummary:
      'Correction majeure de la vérification du nom d’utilisateur/mot de passe, affichage du compte connecté et création du fichier journal d’activité nexus-audit.log.',
    longOverview:
      'Fiabilisation complète de l’authentification administrateur (normalisation du nom d’utilisateur et gestion propre des hachages scrypt), ajout de la gestion de compte (changement d’identifiant et mot de passe, verrouillage) et mise en place du fichier journal persistant traçant toutes les actions Admin, Nexus et API.',
    detailedChanges: [
      {
        title: 'Correction authentification Admin',
        detail:
          'Résolution du blocage lors de la saisie du bon couple utilisateur/mot de passe et normalisation des identifiants.',
      },
      {
        title: 'Vue Compte Admin & Journal nexus-audit.log',
        detail:
          'Affichage permanent du compte dans la barre latérale, gestion des identifiants et téléchargement brut du fichier .log.',
      },
    ],
    addedCapabilityIds: ['cap-admin-account-sandbox', 'cap-audit-logs'],
    highlightTab: 'audit-logs',
    highlightLabel: 'Consulter le fichier .log',
  },
  {
    id: 'upd-01',
    editionNumber: 1,
    date: '2026-11-23',
    title: 'Noyau Nexus : Architecte Minecraft, Modrinth & Console Pterodactyl',
    shortSummary:
      'Lancement du socle initial : Architecte IA Minecraft, catalogue Modrinth avec dépendances, installation server.jar et console Pterodactyl avec auto-réparation.',
    longOverview:
      'Première version complète du moteur Minecraft de Nexus intégrant la génération de blueprints IA, la vérification de compatibilité sur Modrinth API v2, l’édition de configurations, le déploiement Pterodactyl réel ou sandbox et la réparation automatique des crashs serveur.',
    detailedChanges: [
      {
        title: 'Architecte IA & Catalogue Modrinth',
        detail:
          'Support Fabric, NeoForge, Forge, Paper, Purpur et Vanilla avec résolution automatique des dépendances.',
      },
      {
        title: 'Console Pterodactyl & Auto-Heal Minecraft',
        detail:
          'Déploiement des fichiers, téléchargement du server.jar officiel et diagnostic automatique des erreurs console.',
      },
    ],
    addedCapabilityIds: [
      'cap-mc-architect',
      'cap-mc-catalog',
      'cap-mc-console',
    ],
    highlightTab: 'architect',
    highlightLabel: 'Ouvrir l’Architecte MC',
  },
];

export function buildCapabilitiesMarkdownExport(
  mode: 'summary' | 'full'
): string {
  const lines: string[] = [];
  lines.push('# Nexus — Référentiel des Capacités & Mises à jour');
  lines.push('');

  if (mode === 'summary') {
    lines.push('## Version résumée de tout ce que Nexus sait faire');
    lines.push('');
    for (const domain of NEXUS_CAPABILITY_DOMAINS) {
      lines.push(`### ${domain.name}`);
      lines.push(`> ${domain.shortTagline}`);
      const items = NEXUS_CAPABILITIES.filter((c) => c.domainId === domain.id);
      for (const item of items) {
        lines.push(`- **${item.title}** : ${item.shortSummary}`);
      }
      lines.push('');
    }
  } else {
    lines.push('## Version détaillée (en long) de toutes les capacités');
    lines.push('');
    for (const domain of NEXUS_CAPABILITY_DOMAINS) {
      lines.push(`### ${domain.name}`);
      lines.push(domain.longOverview);
      lines.push('');
      const items = NEXUS_CAPABILITIES.filter((c) => c.domainId === domain.id);
      for (const item of items) {
        lines.push(`#### ${item.title}`);
        lines.push(item.longDescription);
        for (const act of item.concreteActions) {
          lines.push(`- ${act}`);
        }
        if (item.apiEndpoints && item.apiEndpoints.length > 0) {
          lines.push(`- API : \`${item.apiEndpoints.join('`, `')}\``);
        }
        lines.push('');
      }
    }
  }

  lines.push('---');
  lines.push('');
  lines.push('## Historique complet des mises à jour');
  lines.push('');
  for (const upd of NEXUS_UPDATES) {
    lines.push(`### Édition ${upd.editionNumber} · ${upd.date} — ${upd.title}`);
    lines.push(`**Résumé :** ${upd.shortSummary}`);
    lines.push('');
    lines.push(`**Détails complets :** ${upd.longOverview}`);
    lines.push('');
    for (const ch of upd.detailedChanges) {
      lines.push(`- **${ch.title}** : ${ch.detail}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
