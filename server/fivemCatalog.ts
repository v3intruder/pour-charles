import type {
  FiveMArtifactInfo,
  FiveMBlueprint,
  FiveMFallbackPreset,
  FiveMFramework,
  FiveMResource,
  FiveMResourceCategory,
  ServerFileEntry,
} from '../src/types/craftpilot.ts';

export const FIVEM_FALLBACK_PRESETS: FiveMFallbackPreset[] = [
  {
    id: 'fivem-qbox-rp',
    title: 'Serveur RP Moderne Qbox + Suite Overextended (ox)',
    description:
      'Base RP nouvelle génération ultra-optimisée avec qbx_core, ox_lib, ox_inventory, ox_target, pma-voice, illenium-appearance et métiers.',
    framework: 'qbox',
    gameBuild: '3258',
    maxPlayers: 128,
    prompt:
      'Serveur FiveM Roleplay moderne FR basé sur Qbox avec ox_inventory, ox_target, pma-voice, illenium-appearance, police, ambulance et concessionnaire.',
  },
  {
    id: 'fivem-esx-fr',
    title: 'Serveur RP Français ESX Legacy Complet',
    description:
      'Architecture RP classique francophone basée sur ESX Legacy, oxmysql, ox_lib, ox_inventory, sociétés, métiers et mapping optimisé.',
    framework: 'esx',
    gameBuild: '3095',
    maxPlayers: 128,
    prompt:
      'Serveur FiveM RP français ESX Legacy complet avec économie, sociétés, ox_inventory, pma-voice et mappings essentiels.',
  },
  {
    id: 'fivem-qbcore-rp',
    title: 'Serveur RP QBCore Classique',
    description:
      'Écosystème QBCore complet avec qb-core, qb-hud, qb-garages, ox_lib, oxmysql, pma-voice et scripts de vie civile.',
    framework: 'qbcore',
    gameBuild: '3258',
    maxPlayers: 96,
    prompt:
      'Serveur FiveM QBCore RP avec garages, HUD propre, pma-voice et gestion des véhicules.',
  },
  {
    id: 'fivem-freeroam-drift',
    title: 'Freeroam / Drift / Training Standalone',
    description:
      'Serveur libre haute fluidité sans base SQL lourde, équipé de vMenu, ox_lib, pma-voice, bob74_ipl et anti-cheat.',
    framework: 'standalone',
    gameBuild: '3258',
    maxPlayers: 64,
    prompt:
      'Serveur FiveM Freeroam & Drift standalone avec vMenu, IPL ouverts et protection anti-cheat.',
  },
];

export const CURATED_FIVEM_RESOURCES: FiveMResource[] = [
  {
    id: 'oxmysql',
    slug: 'oxmysql',
    name: 'oxmysql',
    author: 'overextended',
    description:
      'Connecteur MySQL / MariaDB asynchrone haute performance indispensable pour Qbox, QBCore et ESX.',
    category: 'library',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/overextended/oxmysql',
    downloadUrl:
      'https://github.com/overextended/oxmysql/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'oxmysql',
    targetDirectory: '/resources/[ox]',
    loadOrder: 10,
    dependencies: [],
    sqlRequired: false,
    isCore: true,
    stars: 680,
    reason: 'Pont base de données MariaDB/MySQL asynchrone.',
  },
  {
    id: 'ox_lib',
    slug: 'ox_lib',
    name: 'ox_lib',
    author: 'overextended',
    description:
      'Bibliothèque UI, notifications, barres de progression, callbacks et utilitaires Lua pour FiveM.',
    category: 'library',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/overextended/ox_lib',
    downloadUrl:
      'https://github.com/overextended/ox_lib/archive/refs/heads/master.zip',
    version: 'master',
    ensureName: 'ox_lib',
    targetDirectory: '/resources/[ox]',
    loadOrder: 15,
    dependencies: [],
    sqlRequired: false,
    isCore: true,
    stars: 950,
    reason: 'Librairie centrale requise par la majorité des scripts modernes.',
  },
  {
    id: 'pma-voice',
    slug: 'pma-voice',
    name: 'pma-voice',
    author: 'AvarianKnight',
    description:
      'Système vocal natif Mumble FiveM avec radio, mégaphone, portée dynamique et faible latence.',
    category: 'library',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/AvarianKnight/pma-voice',
    downloadUrl:
      'https://github.com/AvarianKnight/pma-voice/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'pma-voice',
    targetDirectory: '/resources/[voice]',
    loadOrder: 20,
    dependencies: [],
    sqlRequired: false,
    isCore: true,
    stars: 640,
    reason: 'Chat vocal natif OneSync sans dépendance TeamSpeak.',
  },
  {
    id: 'PolyZone',
    slug: 'polyzone',
    name: 'PolyZone',
    author: 'mkafrin',
    description:
      'Gestion précise des zones 2D/3D (commissariat, garages, zones sûres) sur la carte GTA V.',
    category: 'library',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/mkafrin/PolyZone',
    downloadUrl:
      'https://github.com/mkafrin/PolyZone/archive/refs/heads/master.zip',
    version: 'master',
    ensureName: 'PolyZone',
    targetDirectory: '/resources/[standalone]',
    loadOrder: 22,
    dependencies: [],
    sqlRequired: false,
    stars: 410,
    reason: 'Zones polygonales utilisées par de nombreux jobs et scripts.',
  },
  {
    id: 'qbx_core',
    slug: 'qbx_core',
    name: 'qbx_core (Qbox Framework)',
    author: 'Qbox-project',
    description:
      'Framework Roleplay FiveM moderne, ultra-léger (0.01ms), remplaçant optimisé de QBCore avec support natif ox_lib.',
    category: 'framework',
    frameworks: ['qbox'],
    repositoryUrl: 'https://github.com/Qbox-project/qbx_core',
    downloadUrl:
      'https://github.com/Qbox-project/qbx_core/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qbx_core',
    targetDirectory: '/resources/[qbx]',
    loadOrder: 30,
    dependencies: ['oxmysql', 'ox_lib'],
    sqlRequired: true,
    isCore: true,
    stars: 520,
    reason: 'Cœur du framework Qbox RP.',
  },
  {
    id: 'qb-core',
    slug: 'qb-core',
    name: 'qb-core (QBCore Framework)',
    author: 'qbcore-framework',
    description:
      'Framework RP populaire pour FiveM offrant gestion des personnages, inventaire, métiers et économie.',
    category: 'framework',
    frameworks: ['qbcore'],
    repositoryUrl: 'https://github.com/qbcore-framework/qb-core',
    downloadUrl:
      'https://github.com/qbcore-framework/qb-core/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qb-core',
    targetDirectory: '/resources/[qb]',
    loadOrder: 30,
    dependencies: ['oxmysql'],
    sqlRequired: true,
    isCore: true,
    stars: 1100,
    reason: 'Cœur du framework QBCore RP.',
  },
  {
    id: 'es_extended',
    slug: 'es_extended',
    name: 'es_extended (ESX Legacy)',
    author: 'esx-framework',
    description:
      'Framework ESX Legacy maintenu pour les serveurs RP francophones avec gestion des comptes, emplois et groupes.',
    category: 'framework',
    frameworks: ['esx'],
    repositoryUrl: 'https://github.com/esx-framework/esx_core',
    downloadUrl:
      'https://github.com/esx-framework/esx_core/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'es_extended',
    targetDirectory: '/resources/[esx]',
    loadOrder: 30,
    dependencies: ['oxmysql', 'ox_lib'],
    sqlRequired: true,
    isCore: true,
    stars: 920,
    reason: 'Cœur du framework ESX Legacy.',
  },
  {
    id: 'ox_target',
    slug: 'ox_target',
    name: 'ox_target',
    author: 'overextended',
    description:
      'Système d’interaction "œil" (third-eye) fluide remplaçant les marqueurs lourds 3D.',
    category: 'library',
    frameworks: ['qbox', 'qbcore', 'esx', 'standalone'],
    repositoryUrl: 'https://github.com/overextended/ox_target',
    downloadUrl:
      'https://github.com/overextended/ox_target/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'ox_target',
    targetDirectory: '/resources/[ox]',
    loadOrder: 35,
    dependencies: ['ox_lib'],
    sqlRequired: false,
    stars: 530,
    reason: 'Interactions contextuelles propres à 0.00ms idle.',
  },
  {
    id: 'ox_inventory',
    slug: 'ox_inventory',
    name: 'ox_inventory',
    author: 'overextended',
    description:
      'Inventaire basé sur emplacements/poids avec coffres, boîtes à gants, shops, crafting et métadonnées d’armes.',
    category: 'ui_hud',
    frameworks: ['qbox', 'qbcore', 'esx'],
    repositoryUrl: 'https://github.com/overextended/ox_inventory',
    downloadUrl:
      'https://github.com/overextended/ox_inventory/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'ox_inventory',
    targetDirectory: '/resources/[ox]',
    loadOrder: 40,
    dependencies: ['oxmysql', 'ox_lib', 'ox_target'],
    sqlRequired: true,
    stars: 1050,
    reason: 'Inventaire complet moderne compatible Qbox, QBCore et ESX.',
  },
  {
    id: 'ox_doorlock',
    slug: 'ox_doorlock',
    name: 'ox_doorlock',
    author: 'overextended',
    description:
      'Verrouillage de portes pour commissariats, banques, entreprises et propriétés avec UI intégrée.',
    category: 'admin',
    frameworks: ['qbox', 'qbcore', 'esx'],
    repositoryUrl: 'https://github.com/overextended/ox_doorlock',
    downloadUrl:
      'https://github.com/overextended/ox_doorlock/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'ox_doorlock',
    targetDirectory: '/resources/[ox]',
    loadOrder: 50,
    dependencies: ['oxmysql', 'ox_lib'],
    sqlRequired: true,
    stars: 290,
    reason: 'Gestion des accès de portes par job ou badge.',
  },
  {
    id: 'ox_fuel',
    slug: 'ox_fuel',
    name: 'ox_fuel',
    author: 'overextended',
    description:
      'Système de carburant réaliste compatible véhicules électriques et stations-service interactives.',
    category: 'vehicles',
    frameworks: ['qbox', 'qbcore', 'esx'],
    repositoryUrl: 'https://github.com/overextended/ox_fuel',
    downloadUrl:
      'https://github.com/overextended/ox_fuel/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'ox_fuel',
    targetDirectory: '/resources/[ox]',
    loadOrder: 52,
    dependencies: ['ox_lib', 'ox_inventory'],
    sqlRequired: false,
    stars: 210,
    reason: 'Gestion essence/électrique légère.',
  },
  {
    id: 'illenium-appearance',
    slug: 'illenium-appearance',
    name: 'illenium-appearance',
    author: 'iLLeniumStudios',
    description:
      'Créateur de personnage, magasins de vêtements, coiffeurs et tatouages compatibles Qbox, QBCore et ESX.',
    category: 'ui_hud',
    frameworks: ['qbox', 'qbcore', 'esx'],
    repositoryUrl: 'https://github.com/iLLeniumStudios/illenium-appearance',
    downloadUrl:
      'https://github.com/iLLeniumStudios/illenium-appearance/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'illenium-appearance',
    targetDirectory: '/resources/[standalone]',
    loadOrder: 55,
    dependencies: ['oxmysql', 'ox_lib'],
    sqlRequired: true,
    stars: 480,
    reason: 'Personnalisation complète du personnage RP.',
  },
  {
    id: 'qbx_policejob',
    slug: 'qbx_policejob',
    name: 'qbx_policejob',
    author: 'Qbox-project',
    description:
      'Métier LSPD complet pour Qbox : casier, amendes, saisie véhicules, menottes et armurerie.',
    category: 'jobs',
    frameworks: ['qbox'],
    repositoryUrl: 'https://github.com/Qbox-project/qbx_policejob',
    downloadUrl:
      'https://github.com/Qbox-project/qbx_policejob/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qbx_policejob',
    targetDirectory: '/resources/[qbx]',
    loadOrder: 60,
    dependencies: ['qbx_core', 'ox_lib', 'ox_target'],
    sqlRequired: false,
    stars: 160,
    reason: 'Forces de l’ordre prêtes pour Qbox.',
  },
  {
    id: 'qbx_ambulancejob',
    slug: 'qbx_ambulancejob',
    name: 'qbx_ambulancejob',
    author: 'Qbox-project',
    description:
      'Système EMS / Médecins complet avec blessures localisées, brancards et réanimation.',
    category: 'jobs',
    frameworks: ['qbox'],
    repositoryUrl: 'https://github.com/Qbox-project/qbx_ambulancejob',
    downloadUrl:
      'https://github.com/Qbox-project/qbx_ambulancejob/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qbx_ambulancejob',
    targetDirectory: '/resources/[qbx]',
    loadOrder: 62,
    dependencies: ['qbx_core', 'ox_lib', 'ox_target'],
    sqlRequired: false,
    stars: 145,
    reason: 'Service médical EMS complet pour Qbox.',
  },
  {
    id: 'qbx_vehicleshop',
    slug: 'qbx_vehicleshop',
    name: 'qbx_vehicleshop',
    author: 'Qbox-project',
    description:
      'Concessionnaire automobile avec essais, financement et attribution des plaques.',
    category: 'vehicles',
    frameworks: ['qbox'],
    repositoryUrl: 'https://github.com/Qbox-project/qbx_vehicleshop',
    downloadUrl:
      'https://github.com/Qbox-project/qbx_vehicleshop/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qbx_vehicleshop',
    targetDirectory: '/resources/[qbx]',
    loadOrder: 64,
    dependencies: ['qbx_core', 'ox_lib', 'ox_target'],
    sqlRequired: true,
    stars: 120,
    reason: 'Concessionnaire RP complet pour Qbox.',
  },
  {
    id: 'qbx_garages',
    slug: 'qbx_garages',
    name: 'qbx_garages',
    author: 'Qbox-project',
    description:
      'Garages publics, fourrière et garages d’entreprises persistants en base de données.',
    category: 'vehicles',
    frameworks: ['qbox'],
    repositoryUrl: 'https://github.com/Qbox-project/qbx_garages',
    downloadUrl:
      'https://github.com/Qbox-project/qbx_garages/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qbx_garages',
    targetDirectory: '/resources/[qbx]',
    loadOrder: 65,
    dependencies: ['qbx_core', 'ox_lib', 'ox_target'],
    sqlRequired: true,
    stars: 135,
    reason: 'Gestion de garages et fourrière Qbox.',
  },
  {
    id: 'qb-hud',
    slug: 'qb-hud',
    name: 'qb-hud',
    author: 'qbcore-framework',
    description:
      'HUD minimaliste vitesse, ceinture, jauge santé/faim/soif et mini-carte pour QBCore.',
    category: 'ui_hud',
    frameworks: ['qbcore'],
    repositoryUrl: 'https://github.com/qbcore-framework/qb-hud',
    downloadUrl:
      'https://github.com/qbcore-framework/qb-hud/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qb-hud',
    targetDirectory: '/resources/[qb]',
    loadOrder: 65,
    dependencies: ['qb-core'],
    sqlRequired: false,
    stars: 260,
    reason: 'Interface joueur complète pour QBCore.',
  },
  {
    id: 'qb-garages',
    slug: 'qb-garages',
    name: 'qb-garages',
    author: 'qbcore-framework',
    description:
      'Garages personnels, fourrière et stationnement persistant pour QBCore.',
    category: 'vehicles',
    frameworks: ['qbcore'],
    repositoryUrl: 'https://github.com/qbcore-framework/qb-garages',
    downloadUrl:
      'https://github.com/qbcore-framework/qb-garages/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'qb-garages',
    targetDirectory: '/resources/[qb]',
    loadOrder: 66,
    dependencies: ['qb-core', 'PolyZone'],
    sqlRequired: true,
    stars: 240,
    reason: 'Garages natifs QBCore.',
  },
  {
    id: 'esx_society',
    slug: 'esx_society',
    name: 'esx_society',
    author: 'esx-framework',
    description:
      'Gestion des comptes d’entreprises, salaires et grades patrons pour ESX Legacy.',
    category: 'jobs',
    frameworks: ['esx'],
    repositoryUrl: 'https://github.com/esx-framework/esx_society',
    downloadUrl:
      'https://github.com/esx-framework/esx_society/archive/refs/heads/main.zip',
    version: 'main',
    ensureName: 'esx_society',
    targetDirectory: '/resources/[esx]',
    loadOrder: 60,
    dependencies: ['es_extended', 'oxmysql'],
    sqlRequired: true,
    stars: 190,
    reason: 'Coffres et gestion des employés pour ESX.',
  },
  {
    id: 'bob74_ipl',
    slug: 'bob74_ipl',
    name: 'bob74_ipl',
    author: 'Bob74',
    description:
      'Débloque tous les intérieurs officiels GTA Online / Cayo Perico / Casino sur votre carte FiveM.',
    category: 'mapping',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/Bob74/bob74_ipl',
    downloadUrl:
      'https://github.com/Bob74/bob74_ipl/archive/refs/heads/master.zip',
    version: 'master',
    ensureName: 'bob74_ipl',
    targetDirectory: '/resources/[maps]',
    loadOrder: 70,
    dependencies: [],
    sqlRequired: false,
    stars: 560,
    reason: 'Intérieurs IPL GTA V essentiels sans perte de FPS.',
  },
  {
    id: 'vMenu',
    slug: 'vmenu',
    name: 'vMenu',
    author: 'TomGrobbe',
    description:
      'Menu complet joueur & modération pour serveurs Freeroam, Drift, PvP et Sandbox FiveM.',
    category: 'admin',
    frameworks: ['standalone', 'all'],
    repositoryUrl: 'https://github.com/TomGrobbe/vMenu',
    downloadUrl:
      'https://github.com/TomGrobbe/vMenu/archive/refs/heads/master.zip',
    version: 'master',
    ensureName: 'vMenu',
    targetDirectory: '/resources/[standalone]',
    loadOrder: 72,
    dependencies: [],
    sqlRequired: false,
    stars: 920,
    reason: 'Menu Freeroam & administration permissions ACE.',
  },
  {
    id: 'screenshot-basic',
    slug: 'screenshot-basic',
    name: 'screenshot-basic',
    author: 'citizenfx',
    description:
      'Utilitaire officiel Cfx.re permettant aux scripts anti-cheat et téléphones RP de capturer l’écran.',
    category: 'anticheat',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/citizenfx/screenshot-basic',
    downloadUrl:
      'https://github.com/citizenfx/screenshot-basic/archive/refs/heads/master.zip',
    version: 'master',
    ensureName: 'screenshot-basic',
    targetDirectory: '/resources/[standalone]',
    loadOrder: 75,
    dependencies: [],
    sqlRequired: false,
    stars: 410,
    reason: 'Prérequis pour les journaux anti-cheat et photos en jeu.',
  },
  {
    id: 'Badger-Anticheat',
    slug: 'badger-anticheat',
    name: 'Badger-Anticheat',
    author: 'JaredScar',
    description:
      'Protection serveur open-source contre le spawn d’entités illicites, godmode, speedhack et explosions.',
    category: 'anticheat',
    frameworks: ['all'],
    repositoryUrl: 'https://github.com/JaredScar/Badger-Anticheat',
    downloadUrl:
      'https://github.com/JaredScar/Badger-Anticheat/archive/refs/heads/master.zip',
    version: 'master',
    ensureName: 'Badger-Anticheat',
    targetDirectory: '/resources/[standalone]',
    loadOrder: 80,
    dependencies: ['screenshot-basic'],
    sqlRequired: false,
    stars: 340,
    reason: 'Couche de sécurité anti-cheat configurable.',
  },
];

function findResourceByIdOrEnsure(key: string): FiveMResource | undefined {
  const lower = key.toLowerCase();
  return CURATED_FIVEM_RESOURCES.find(
    (r) =>
      r.id.toLowerCase() === lower ||
      r.slug.toLowerCase() === lower ||
      r.ensureName.toLowerCase() === lower
  );
}

function inferCategoryFromGitHubRepo(
  name: string,
  desc: string
): FiveMResourceCategory {
  const txt = `${name} ${desc}`.toLowerCase();
  if (/(qbx_core|qb-core|es_extended|esx_core)/.test(txt)) return 'framework';
  if (/(ox_lib|oxmysql|voice|polyzone|library|lib)/.test(txt)) return 'library';
  if (/(police|ambulance|ems|mechanic|job|society|taxi)/.test(txt)) return 'jobs';
  if (/(vehicle|garage|car|fuel|dealership|shop)/.test(txt)) return 'vehicles';
  if (/(mlo|map|ipl|interior|ymap)/.test(txt)) return 'mapping';
  if (/(hud|inventory|ui|phone|appearance|notify)/.test(txt)) return 'ui_hud';
  if (/(anticheat|anti-cheat|ban|protect|guard)/.test(txt)) return 'anticheat';
  return 'admin';
}

export async function searchFiveMResources(params: {
  query?: string;
  category?: FiveMResourceCategory | 'all';
  framework?: FiveMFramework | 'all';
  includeGitHub?: boolean;
}): Promise<FiveMResource[]> {
  const q = (params.query ?? '').trim().toLowerCase();
  const cat = params.category ?? 'all';
  const fw = params.framework ?? 'all';

  let curated = CURATED_FIVEM_RESOURCES.filter((r) => {
    if (cat !== 'all' && r.category !== cat) return false;
    if (fw !== 'all' && !r.frameworks.includes('all') && !r.frameworks.includes(fw)) {
      return false;
    }
    if (!q) return true;
    return (
      r.name.toLowerCase().includes(q) ||
      r.ensureName.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.author.toLowerCase().includes(q)
    );
  });

  if (!params.includeGitHub || q.length < 2) {
    return curated;
  }

  try {
    const ghQuery = encodeURIComponent(`${q} topic:fivem`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://api.github.com/search/repositories?q=${ghQuery}&sort=stars&order=desc&per_page=10`,
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Nexus-FiveM-Catalog/1.0',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        items?: {
          id: number;
          name: string;
          full_name: string;
          html_url: string;
          description: string | null;
          default_branch: string;
          stargazers_count: number;
          owner?: { login?: string };
        }[];
      };
      const seenRepos = new Set(curated.map((c) => c.repositoryUrl.toLowerCase()));
      const extra: FiveMResource[] = [];

      for (const item of json.items ?? []) {
        if (seenRepos.has(item.html_url.toLowerCase())) continue;
        const cleanName = item.name.replace(/[^a-zA-Z0-9_-]/g, '');
        if (!cleanName) continue;
        const branch = item.default_branch || 'main';
        const inferredCat = inferCategoryFromGitHubRepo(
          item.name,
          item.description ?? ''
        );
        if (cat !== 'all' && inferredCat !== cat) continue;

        const lowerFull = `${item.name} ${item.description ?? ''}`.toLowerCase();
        const inferredFrameworks: (FiveMFramework | 'all')[] = [];
        if (lowerFull.includes('qbox') || lowerFull.includes('qbx'))
          inferredFrameworks.push('qbox');
        if (lowerFull.includes('qbcore') || lowerFull.includes('qb-'))
          inferredFrameworks.push('qbcore');
        if (lowerFull.includes('esx')) inferredFrameworks.push('esx');
        if (inferredFrameworks.length === 0) inferredFrameworks.push('all');

        const deps: string[] = [];
        if (lowerFull.includes('ox_lib')) deps.push('ox_lib');
        if (lowerFull.includes('oxmysql')) deps.push('oxmysql');

        extra.push({
          id: `gh-${item.id}`,
          slug: cleanName.toLowerCase(),
          name: item.name,
          author: item.owner?.login ?? 'github',
          description:
            item.description?.trim() ||
            `Ressource FiveM communautaire (${item.full_name}).`,
          category: inferredCat,
          frameworks: inferredFrameworks,
          repositoryUrl: item.html_url,
          downloadUrl: `${item.html_url}/archive/refs/heads/${encodeURIComponent(branch)}.zip`,
          version: branch,
          ensureName: cleanName,
          targetDirectory:
            inferredCat === 'mapping'
              ? '/resources/[maps]'
              : '/resources/[standalone]',
          loadOrder: 85,
          dependencies: deps,
          sqlRequired: lowerFull.includes('sql') || lowerFull.includes('oxmysql'),
          stars: item.stargazers_count,
          reason: `Trouvé sur GitHub (${item.stargazers_count}★).`,
        });
      }

      curated = [...curated, ...extra];
    }
  } catch {
    // Graceful fallback to curated catalog if GitHub rate-limits or offline
  }

  return curated;
}

export function sortFiveMResourcesForBoot(
  resources: FiveMResource[]
): FiveMResource[] {
  const byEnsure = new Map<string, FiveMResource>();
  for (const r of resources) {
    byEnsure.set(r.ensureName.toLowerCase(), r);
  }

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: FiveMResource[] = [];

  const sortedBase = Array.from(byEnsure.values()).sort(
    (a, b) => a.loadOrder - b.loadOrder || a.ensureName.localeCompare(b.ensureName)
  );

  function visit(res: FiveMResource) {
    const key = res.ensureName.toLowerCase();
    if (visited.has(key) || visiting.has(key)) return;
    visiting.add(key);

    for (const dep of res.dependencies) {
      const found = byEnsure.get(dep.toLowerCase());
      if (found) visit(found);
    }

    visiting.delete(key);
    visited.add(key);
    ordered.push(res);
  }

  for (const r of sortedBase) {
    visit(r);
  }

  return ordered;
}

export function resolveFiveMResourceWithDependencies(params: {
  resourceOrId: FiveMResource | string;
  framework: FiveMFramework;
}): {
  addedResources: FiveMResource[];
  compatibilityNotes: string[];
} {
  const target =
    typeof params.resourceOrId === 'string'
      ? findResourceByIdOrEnsure(params.resourceOrId)
      : params.resourceOrId;

  if (!target) {
    return {
      addedResources: [],
      compatibilityNotes: ['Ressource introuvable dans le catalogue FiveM.'],
    };
  }

  const notes: string[] = [];
  if (
    !target.frameworks.includes('all') &&
    !target.frameworks.includes(params.framework)
  ) {
    notes.push(
      `Attention : ${target.name} cible principalement ${target.frameworks.join(', ')} alors que votre serveur utilise ${params.framework}.`
    );
  }

  const collected = new Map<string, FiveMResource>();
  const queue: FiveMResource[] = [target];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const key = current.ensureName.toLowerCase();
    if (collected.has(key)) continue;
    collected.set(key, current);

    for (const depName of current.dependencies) {
      const depObj = findResourceByIdOrEnsure(depName);
      if (depObj && !collected.has(depObj.ensureName.toLowerCase())) {
        queue.push(depObj);
      }
    }
  }

  return {
    addedResources: sortFiveMResourcesForBoot(Array.from(collected.values())),
    compatibilityNotes: notes,
  };
}

export async function resolveOfficialFiveMArtifact(
  channel: 'recommended' | 'latest' = 'recommended'
): Promise<FiveMArtifactInfo> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      'https://changelogs-live.fivem.net/api/changelog/versions/linux/server',
      {
        headers: { 'User-Agent': 'Nexus-FiveM-Architect/1.0' },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as {
        recommended?: string;
        recommended_download?: string;
        latest?: string;
        latest_download?: string;
      };
      const buildNumber =
        (channel === 'latest' ? data.latest : data.recommended) || '11999';
      const downloadUrl =
        (channel === 'latest'
          ? data.latest_download
          : data.recommended_download) ||
        'https://runtime.fivem.net/artifacts/fivem/build_proot_linux/master/11999-a0b5835f8a2c8a2c/fx.tar.xz';

      return {
        channel,
        buildNumber: String(buildNumber),
        platform: 'linux',
        downloadUrl,
        notes: `Artifact officiel Cfx.re Linux (${channel === 'latest' ? 'Dernier build' : 'Recommandé stable'}) résolu en direct.`,
      };
    }
  } catch {
    // Fallback to verified official recommended endpoint below
  }

  return {
    channel,
    buildNumber: channel === 'latest' ? 'latest' : 'recommended',
    platform: 'linux',
    downloadUrl:
      'https://runtime.fivem.net/artifacts/fivem/build_proot_linux/master/',
    notes:
      'Index officiel des artifacts Cfx.re Linux (Pterodactyl télécharge automatiquement la version recommandée).',
  };
}

export function getDefaultResourcesForFramework(
  framework: FiveMFramework
): FiveMResource[] {
  const coreIds: Record<FiveMFramework, string[]> = {
    qbox: [
      'oxmysql',
      'ox_lib',
      'pma-voice',
      'qbx_core',
      'ox_target',
      'ox_inventory',
      'illenium-appearance',
      'qbx_policejob',
      'qbx_ambulancejob',
      'qbx_vehicleshop',
      'qbx_garages',
      'ox_doorlock',
      'bob74_ipl',
    ],
    qbcore: [
      'oxmysql',
      'ox_lib',
      'pma-voice',
      'PolyZone',
      'qb-core',
      'ox_target',
      'ox_inventory',
      'illenium-appearance',
      'qb-hud',
      'qb-garages',
      'bob74_ipl',
    ],
    esx: [
      'oxmysql',
      'ox_lib',
      'pma-voice',
      'es_extended',
      'ox_target',
      'ox_inventory',
      'illenium-appearance',
      'esx_society',
      'ox_doorlock',
      'bob74_ipl',
    ],
    standalone: [
      'ox_lib',
      'pma-voice',
      'vMenu',
      'bob74_ipl',
      'screenshot-basic',
      'Badger-Anticheat',
    ],
  };

  const list = coreIds[framework]
    .map((id) => findResourceByIdOrEnsure(id))
    .filter((r): r is FiveMResource => Boolean(r));

  return sortFiveMResourcesForBoot(list);
}

export function generateFiveMServerFiles(params: {
  name: string;
  summary: string;
  framework: FiveMFramework;
  gameBuild: string;
  maxPlayers: number;
  onesync: 'on' | 'legacy' | 'off';
  locale: string;
  gamePort: number;
  txAdminPort: number;
  resources: FiveMResource[];
  artifact?: FiveMArtifactInfo;
}): ServerFileEntry[] {
  const ordered = sortFiveMResourcesForBoot(params.resources);
  const needsSql =
    params.framework !== 'standalone' || ordered.some((r) => r.sqlRequired);

  const ensureLines = ordered.map(
    (r) => `ensure ${r.ensureName} # [${r.category}] ${r.targetDirectory}`
  );

  const serverCfg = [
    `# Configuration principale FiveM générée par Nexus`,
    `# Projet : ${params.name} (${params.framework.toUpperCase()})`,
    ``,
    `endpoint_add_tcp "0.0.0.0:${params.gamePort}"`,
    `endpoint_add_udp "0.0.0.0:${params.gamePort}"`,
    ``,
    `sv_maxclients ${params.maxPlayers}`,
    `set steam_webApiKey "CHANGEZ_MOI_STEAM_WEB_API_KEY"`,
    `sv_licenseKey "CHANGEZ_MOI_CFX_LICENSE_KEY"`,
    ``,
    `# OneSync & Build GTA V`,
    `set onesync ${params.onesync}`,
    `sv_enforceGameBuild ${params.gameBuild}`,
    `sv_scriptHookAllowed 0`,
    ``,
    `# Identité visible dans la liste Cfx.re`,
    `sets sv_projectName "${params.name}"`,
    `sets sv_projectDesc "${params.summary.replace(/"/g, "'").slice(0, 140)}"`,
    `sets tags "roleplay, ${params.framework}, ${params.locale}, nexus"`,
    `sets locale "${params.locale === 'fr' ? 'fr-FR' : 'en-US'}"`,
    `sv_hostname "${params.name} | ${params.framework.toUpperCase()}"`,
    ``,
    ...(needsSql
      ? [
          `# Base de données MariaDB / oxmysql`,
          `set mysql_connection_string "mysql://fivem:CHANGEZ_MOI_MDP_SQL@127.0.0.1:3306/fivem_rp?charset=utf8mb4"`,
          `set mysql_slow_query_warning 150`,
          ``,
        ]
      : []),
    `# Configuration Overextended / Vocal`,
    `setr ox:locale "${params.locale}"`,
    `setr voice_useNativeAudio true`,
    `setr voice_useSendingRangeOnly true`,
    `setr voice_defaultCycle "GRAVE"`,
    `setr voice_enableRadioAnim 1`,
    ``,
    `# Permissions ACE & Liste modulaire des ressources`,
    `exec permissions.cfg`,
    `exec resources.cfg`,
    ``,
  ].join('\n');

  const resourcesCfg = [
    `# Ordre de démarrage calculé automatiquement par Nexus (dépendances d'abord)`,
    `ensure mapmanager`,
    `ensure chat`,
    `ensure spawnmanager`,
    `ensure sessionmanager`,
    `ensure basic-gamemode`,
    `ensure hardcap`,
    ``,
    ...ensureLines,
    ``,
  ].join('\n');

  const permissionsCfg = [
    `# Groupes et permissions ACE FiveM & txAdmin`,
    `add_ace group.admin command allow`,
    `add_ace group.admin command.quit deny`,
    `add_ace group.admin ox_lib.admin allow`,
    `add_ace group.admin vMenu.Everything allow`,
    ``,
    `# Remplacez par votre identifiant Cfx.re ou Steam hex`,
    `# add_principal identifier.fivem:123456 group.admin`,
    `# add_principal identifier.license:abc123... group.admin`,
    ``,
  ].join('\n');

  const databaseSql = [
    `-- Script d'initialisation MariaDB pour ${params.name} (${params.framework})`,
    `CREATE DATABASE IF NOT EXISTS \`fivem_rp\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
    `USE \`fivem_rp\`;`,
    ``,
    `-- Utilisateur SQL dédié recommandé :`,
    `-- CREATE USER IF NOT EXISTS 'fivem'@'127.0.0.1' IDENTIFIED BY 'MOT_DE_PASSE_FORT';`,
    `-- GRANT ALL PRIVILEGES ON \`fivem_rp\`.* TO 'fivem'@'127.0.0.1';`,
    `-- FLUSH PRIVILEGES;`,
    ``,
    `-- Note : Les tables spécifiques (${ordered.filter((r) => r.sqlRequired).map((r) => r.ensureName).join(', ') || 'aucune'}) s'exécutent via leurs fichiers .sql inclus dans chaque ressource.`,
    ``,
  ].join('\n');

  const txAdminRecipe = [
    `$engine: 3`,
    `name: "${params.name}"`,
    `version: "1.0.0"`,
    `author: "Nexus Architect"`,
    `description: "${params.summary.replace(/"/g, "'")}"`,
    ``,
    `tasks:`,
    `  - action: download_github`,
    `    src: https://github.com/citizenfx/cfx-server-data`,
    `    subpath: resources`,
    `    dest: ./resources/[cfx-default]`,
    ...ordered.map(
      (r) =>
        `  - action: download_github\n    src: ${r.repositoryUrl}\n    ref: ${r.version}\n    dest: .${r.targetDirectory}/${r.ensureName}`
    ),
    ``,
  ].join('\n');

  const startSh = [
    `#!/usr/bin/env bash`,
    `set -euo pipefail`,
    `# Lancement serveur FXServer Linux + txAdmin`,
    `./alpine/opt/cfx-server/ld-musl-x86_64.so.1 \\`,
    `  --library-path "./alpine/usr/lib/v8/:./alpine/lib/:./alpine/usr/lib/" \\`,
    `  ./alpine/opt/cfx-server/FXServer +set citizen_dir ./alpine/opt/cfx-server/citizen/ +exec server.cfg`,
    ``,
  ].join('\n');

  const readme = [
    `# Guide de déploiement FiveM — ${params.name}`,
    ``,
    `- Framework : **${params.framework.toUpperCase()}**`,
    `- Game Build : **${params.gameBuild}** · OneSync : **${params.onesync}** · Slots : **${params.maxPlayers}**`,
    `- Ports requis : **${params.gamePort} TCP/UDP** (Jeu) · **${params.txAdminPort} TCP** (txAdmin)`,
    params.artifact
      ? `- Artifact FXServer Linux : Build **${params.artifact.buildNumber}** (${params.artifact.downloadUrl})`
      : `- Artifact FXServer Linux : Recommandé Cfx.re`,
    ``,
    `## Étapes avant démarrage`,
    `1. Renseignez votre clé Cfx.re Portal dans \`/server.cfg\` (\`sv_licenseKey\`).`,
    ...(needsSql
      ? [
          `2. Importez \`/database.sql\` dans MariaDB et mettez à jour \`mysql_connection_string\` dans \`/server.cfg\`.`,
        ]
      : []),
    `3. Téléchargez le **Pack Ressources .zip** depuis Nexus et extrayez-le dans le dossier \`resources/\` du serveur.`,
    `4. Démarrez avec \`./start-fivem.sh\` ou via Pterodactyl / txAdmin.`,
    ``,
  ].join('\n');

  return [
    {
      path: '/server.cfg',
      content: serverCfg,
      description: 'Configuration principale FXServer (ports, OneSync, SQL, clé Cfx.re)',
      language: 'properties',
    },
    {
      path: '/resources.cfg',
      content: resourcesCfg,
      description: 'Liste ordonnée des ressources (ensure)',
      language: 'properties',
    },
    {
      path: '/permissions.cfg',
      content: permissionsCfg,
      description: 'Droits ACE administrateurs & modération',
      language: 'properties',
    },
    {
      path: '/database.sql',
      content: databaseSql,
      description: 'Initialisation base MariaDB / oxmysql',
      language: 'text',
    },
    {
      path: '/txadmin-recipe.yaml',
      content: txAdminRecipe,
      description: 'Recette txAdmin prête à importer',
      language: 'yaml',
    },
    {
      path: '/start-fivem.sh',
      content: startSh,
      description: 'Script de démarrage Linux FXServer',
      language: 'bash',
    },
    {
      path: '/readme-nexus-fivem.md',
      content: readme,
      description: 'Guide d’installation FiveM généré par Nexus',
      language: 'markdown',
    },
  ];
}
