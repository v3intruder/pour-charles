import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  SupportAiTriage,
  SupportMessage,
  SupportTicket,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '../src/types/craftpilot.ts';
import {
  isGeminiTransientSaturationError,
  isGeminiUnavailableError,
  withGeminiRetry,
} from './geminiArchitect.ts';
import { listBlueprints } from './storage.ts';
import { listProvisionJobs } from './vpsProvisioner.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const TICKETS_FILE = path.join(DATA_DIR, 'support-tickets.json');
const MAX_TICKETS = 200;

const VALID_PRIORITIES: TicketPriority[] = ['urgente', 'haute', 'normale', 'basse'];
const VALID_STATUSES: TicketStatus[] = ['nouveau', 'en_cours', 'attente_client', 'resolu'];
const VALID_CATEGORIES: TicketCategory[] = [
  'incident_technique',
  'minecraft_crash',
  'installation_vps',
  'facturation',
  'question_generale',
];

function cleanText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function readTickets(): Promise<SupportTicket[]> {
  try {
    const raw = await fs.readFile(TICKETS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as SupportTicket[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeTickets(tickets: SupportTicket[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
  await fs.writeFile(
    TICKETS_FILE,
    JSON.stringify(tickets.slice(0, MAX_TICKETS), null, 2),
    { encoding: 'utf8', mode: 0o600 }
  );
}

export async function listSupportTickets(): Promise<SupportTicket[]> {
  const list = await readTickets();
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getSupportTicket(id: string): Promise<SupportTicket | null> {
  const list = await readTickets();
  return list.find((t) => t.id === id) ?? null;
}

export async function createSupportTicket(params: {
  clientName: string;
  clientEmail: string;
  domainSource?: string;
  serviceRef?: string;
  subject: string;
  message: string;
  category?: string;
  priority?: string;
}): Promise<SupportTicket> {
  const clientName = cleanText(params.clientName, 80);
  const clientEmail = cleanText(params.clientEmail, 120).toLowerCase();
  const subject = cleanText(params.subject, 160);
  const message = cleanText(params.message, 4000);

  if (clientName.length < 2) {
    throw new Error('Nom du client requis (2 caractères minimum).');
  }
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(clientEmail)) {
    throw new Error('Adresse e-mail client invalide.');
  }
  if (subject.length < 3) {
    throw new Error('Objet du ticket requis.');
  }
  if (message.length < 5) {
    throw new Error('Contenu du message client requis.');
  }

  const category: TicketCategory = VALID_CATEGORIES.includes(
    params.category as TicketCategory
  )
    ? (params.category as TicketCategory)
    : 'incident_technique';

  const priority: TicketPriority = VALID_PRIORITIES.includes(
    params.priority as TicketPriority
  )
    ? (params.priority as TicketPriority)
    : 'normale';

  const now = new Date().toISOString();
  const numSuffix = Math.floor(1000 + Math.random() * 9000);
  const initialMessage: SupportMessage = {
    id: `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    senderType: 'client',
    senderName: clientName,
    content: message,
    createdAt: now,
  };

  const ticket: SupportTicket = {
    id: `tkt-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    ticketNumber: `NX-${numSuffix}`,
    clientName,
    clientEmail,
    domainSource: cleanText(params.domainSource, 120) || 'Panel Interne',
    serviceRef: cleanText(params.serviceRef, 120) || undefined,
    subject,
    category,
    priority,
    status: 'nouveau',
    createdAt: now,
    updatedAt: now,
    messages: [initialMessage],
  };

  const list = await readTickets();
  list.unshift(ticket);
  await writeTickets(list);
  return ticket;
}

export async function addTicketReply(params: {
  ticketId: string;
  senderType: 'admin' | 'nexus_ai' | 'client';
  senderName: string;
  content: string;
  nextStatus?: TicketStatus;
}): Promise<SupportTicket> {
  const list = await readTickets();
  const idx = list.findIndex((t) => t.id === params.ticketId);
  if (idx < 0) {
    throw new Error('Ticket introuvable.');
  }
  const content = cleanText(params.content, 4000);
  if (content.length < 2) {
    throw new Error('Le message ne peut pas être vide.');
  }

  const now = new Date().toISOString();
  const msg: SupportMessage = {
    id: `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    senderType: params.senderType,
    senderName: cleanText(params.senderName, 80) || 'Support Nexus',
    content,
    createdAt: now,
  };

  const ticket = list[idx];
  ticket.messages.push(msg);
  ticket.updatedAt = now;
  if (params.nextStatus && VALID_STATUSES.includes(params.nextStatus)) {
    ticket.status = params.nextStatus;
  } else if (params.senderType !== 'client' && ticket.status === 'nouveau') {
    ticket.status = 'en_cours';
  }

  list[idx] = ticket;
  await writeTickets(list);
  return ticket;
}

export async function updateSupportTicketMeta(params: {
  ticketId: string;
  status?: TicketStatus;
  priority?: TicketPriority;
}): Promise<SupportTicket> {
  const list = await readTickets();
  const idx = list.findIndex((t) => t.id === params.ticketId);
  if (idx < 0) {
    throw new Error('Ticket introuvable.');
  }
  const ticket = list[idx];
  if (params.status && VALID_STATUSES.includes(params.status)) {
    ticket.status = params.status;
  }
  if (params.priority && VALID_PRIORITIES.includes(params.priority)) {
    ticket.priority = params.priority;
  }
  ticket.updatedAt = new Date().toISOString();
  list[idx] = ticket;
  await writeTickets(list);
  return ticket;
}

export async function deleteSupportTicket(id: string): Promise<void> {
  const list = await readTickets();
  await writeTickets(list.filter((t) => t.id !== id));
}

export async function triageTicketWithNexusAi(
  ticketId: string
): Promise<SupportTicket> {
  const list = await readTickets();
  const idx = list.findIndex((t) => t.id === ticketId);
  if (idx < 0) {
    throw new Error('Ticket introuvable.');
  }
  const ticket = list[idx];

  const [blueprints, jobs] = await Promise.all([
    listBlueprints(),
    listProvisionJobs(),
  ]);

  const contextLines = [
    `Projets Minecraft connus (${blueprints.length}) : ${blueprints
      .slice(0, 8)
      .map((b) => `${b.name} (${b.loader} ${b.mcVersion})`)
      .join(', ') || 'aucun'}`,
    `VPS provisionnés (${jobs.length}) : ${jobs
      .slice(0, 8)
      .map((j) => `${j.vpsLabel} [${j.ipAddress}] (${j.status})`)
      .join(', ') || 'aucun'}`,
  ].join('\n');

  const conversation = ticket.messages
    .map((m) => `[${m.senderType.toUpperCase()} - ${m.senderName}] : ${m.content}`)
    .join('\n\n');

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const unavailableTriage: SupportAiTriage = {
      analyzedAt: new Date().toISOString(),
      suggestedPriority: ticket.priority,
      detectedCause:
        'Analyse IA indisponible : la clé GEMINI_API_KEY n’est pas configurée sur le serveur.',
      missingClientInfo: [],
      recommendedInternalAction: 'Traiter le ticket manuellement.',
      draftReply: '',
      aiUnavailable: true,
    };
    ticket.aiTriage = unavailableTriage;
    list[idx] = ticket;
    await writeTickets(list);
    return ticket;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const { result: response } = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Tu es Nexus, l'IA experte du service client pour une entreprise d'hébergement de serveurs de jeux (Minecraft/Pterodactyl) et de VPS Linux.
Analyse ce ticket client :
- Numéro : ${ticket.ticketNumber}
- Client : ${ticket.clientName} (${ticket.clientEmail})
- Domaine d'origine : ${ticket.domainSource}
- Référence service fournie : ${ticket.serviceRef || 'NON PRÉCISÉE'}
- Catégorie : ${ticket.category}
- Priorité actuelle : ${ticket.priority}
- Objet : ${ticket.subject}

Contexte infrastructure de l'entreprise :
${contextLines}

Historique du ticket :
${conversation}

Ta mission :
1. Identifier la cause technique ou métier la plus probable ("detectedCause").
2. Lister précisément TOUTES les informations manquantes côté client pour résoudre plus vite ("missingClientInfo", ex: "Logs latest.log complets", "Adresse IP ou ID du serveur Pterodactyl", "Nom du domaine concerné", "Version Minecraft utilisée"). Si rien ne manque, retourne [].
3. Proposer la priorité optimale parmi: urgente, haute, normale, basse ("suggestedPriority").
4. Donner l'action technique interne exacte que l'administrateur doit faire dans Nexus ("recommendedInternalAction").
5. Rédiger un brouillon de réponse client poli, professionnel, clair et rassurant en français ("draftReply"), incluant les questions sur les infos manquantes s'il y en a.`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                suggestedPriority: { type: Type.STRING },
                detectedCause: { type: Type.STRING },
                missingClientInfo: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                recommendedInternalAction: { type: Type.STRING },
                draftReply: { type: Type.STRING },
              },
              required: [
                'suggestedPriority',
                'detectedCause',
                'missingClientInfo',
                'recommendedInternalAction',
                'draftReply',
              ],
            },
          },
        }),
      { maxAttempts: 3, baseDelayMs: 1000, maxDelayMs: 3000 }
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      suggestedPriority?: string;
      detectedCause?: string;
      missingClientInfo?: string[];
      recommendedInternalAction?: string;
      draftReply?: string;
    };

    const suggestedPriority = VALID_PRIORITIES.includes(
      parsed.suggestedPriority as TicketPriority
    )
      ? (parsed.suggestedPriority as TicketPriority)
      : ticket.priority;

    ticket.aiTriage = {
      analyzedAt: new Date().toISOString(),
      suggestedPriority,
      detectedCause: parsed.detectedCause?.trim() || 'Analyse effectuée.',
      missingClientInfo: Array.isArray(parsed.missingClientInfo)
        ? parsed.missingClientInfo.filter((x): x is string => typeof x === 'string')
        : [],
      recommendedInternalAction:
        parsed.recommendedInternalAction?.trim() ||
        'Vérifier la ressource concernée dans Nexus.',
      draftReply:
        parsed.draftReply?.trim() ||
        'Bonjour, nous analysons actuellement votre demande et revenons vers vous rapidement.',
    };
    ticket.priority = suggestedPriority;
    ticket.updatedAt = new Date().toISOString();

    list[idx] = ticket;
    await writeTickets(list);
    return ticket;
  } catch (err) {
    if (isGeminiUnavailableError(err)) {
      const retryable = isGeminiTransientSaturationError(err);
      ticket.aiTriage = {
        analyzedAt: new Date().toISOString(),
        suggestedPriority: ticket.priority,
        detectedCause: retryable
          ? 'Système IA temporairement saturé — renvoi automatique en cours.'
          : 'Analyse IA indisponible : vérifiez la clé GEMINI_API_KEY dans Settings > Secrets.',
        missingClientInfo: [],
        recommendedInternalAction: 'Consulter les logs ou la console manuellement.',
        draftReply: '',
        aiUnavailable: true,
        retryable,
      };
      list[idx] = ticket;
      await writeTickets(list);
      return ticket;
    }
    throw err;
  }
}
