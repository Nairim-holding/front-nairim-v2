/**
 * Proteção de dados do chat (LGPD):
 *  - {@link RefRegistry}: nomes e IDs viram referências opacas (`[INQ-2]`) antes
 *    de ir ao modelo; a tela recebe o nome real de volta.
 *  - {@link maskPii}: remove CPF, CNPJ, RG, e-mail e telefone digitados.
 *  - {@link stripInvisible}: remove caracteres usados para esconder instruções.
 *
 * Camada: core (funções puras).
 */
import { isValidCNPJ, isValidCPF } from '@/shared/validators/br-documents';

// ─── Texto invisível ─────────────────────────────────────────────────────────

// Tags Unicode, largura zero, controles bidirecionais e de controle (menos \t \n \r).
const INVISIBLE = /[\u{E0000}-\u{E007F}​-‏‪-‮⁠-⁤⁦-⁯﻿\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, '');
}

/** Aplica {@link stripInvisible} a todas as strings de um valor JSON. */
export function sanitizeDeep<T>(value: T): T {
  if (typeof value === 'string') return stripInvisible(value) as T;
  if (Array.isArray(value)) return value.map((item) => sanitizeDeep(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeDeep(item)])) as T;
  }
  return value;
}

// ─── Referências opacas ──────────────────────────────────────────────────────

export type RefEntityType = 'property' | 'tenant' | 'owner' | 'lease' | 'center' | 'supplier' | 'agency' | 'card';

export interface EntityRef {
  ref: string;
  entityType: RefEntityType;
  entityId: string;
  label: string;
}

const PREFIX: Record<RefEntityType, string> = {
  property: 'IMV',
  tenant: 'INQ',
  owner: 'PRO',
  lease: 'LOC',
  center: 'CEN',
  supplier: 'FOR',
  agency: 'IMB',
  card: 'CAR',
};

const REF = '(?:IMV|IMB|INQ|PRO|LOC|CEN|FOR|CAR)-\\d{1,6}';
const REF_IN_TEXT = new RegExp(`\\[(${REF})\\]|\\b(${REF})\\b`, 'g');

/** Referências citadas num texto, sem colchetes. */
export function extractRefs(text: string): string[] {
  return [...text.matchAll(REF_IN_TEXT)].map((match) => match[1] ?? match[2]);
}

export class RefRegistry {
  private readonly byRef = new Map<string, EntityRef>();
  private readonly byEntity = new Map<string, EntityRef>();
  private readonly highest = new Map<string, number>();
  private readonly created: EntityRef[] = [];

  /** @param existing referências já gravadas desta conversa. */
  constructor(existing: EntityRef[] = []) {
    for (const entry of existing) this.index(entry);
  }

  private index(entry: EntityRef): void {
    this.byRef.set(entry.ref, entry);
    this.byEntity.set(`${entry.entityType}:${entry.entityId}`, entry);
    const [prefix, number] = entry.ref.split('-');
    this.highest.set(prefix, Math.max(this.highest.get(prefix) ?? 0, Number(number)));
  }

  /** Referência com colchetes para a entidade (reaproveita a já existente). */
  tag(entityType: RefEntityType, entityId: string, label: string): string {
    const existing = this.byEntity.get(`${entityType}:${entityId}`);
    if (existing) return `[${existing.ref}]`;
    const prefix = PREFIX[entityType];
    const entry: EntityRef = {
      ref: `${prefix}-${(this.highest.get(prefix) ?? 0) + 1}`,
      entityType,
      entityId,
      label: stripInvisible(label).slice(0, 200) || 'sem nome',
    };
    this.index(entry);
    this.created.push(entry);
    return `[${entry.ref}]`;
  }

  /** Aceita `[IMV-4]` ou `IMV-4`. Só resolve referências desta conversa. */
  resolve(ref: string): EntityRef | undefined {
    return this.byRef.get(ref.trim().replace(/^\[|\]$/g, '').toUpperCase());
  }

  /** Referências criadas desde a construção (para persistir). */
  get newRefs(): EntityRef[] {
    return this.created;
  }

  /** Troca as referências conhecidas pelos nomes reais; as demais ficam como estão. */
  reveal(text: string): string {
    return text.replace(REF_IN_TEXT, (match, bracketed: string | undefined, bare: string | undefined) =>
      this.byRef.get(bracketed ?? bare ?? '')?.label ?? match,
    );
  }

  unknownRefs(text: string): string[] {
    return extractRefs(text).filter((ref) => !this.byRef.has(ref));
  }
}

// ─── Troca durante o streaming ───────────────────────────────────────────────

// Fim de texto que ainda pode virar uma referência no próximo pedaço.
const PARTIAL_REF = /(?:\[?(?:I(?:M(?:V|B)?|N(?:Q)?)?|P(?:R(?:O)?)?|L(?:O(?:C)?)?|C(?:E(?:N)?)?|F(?:O(?:R)?)?)(?:-\d{0,6})?|\[)$/;

/**
 * Libera o texto do modelo aos poucos, sem partir uma referência ao meio, e
 * bloqueia a resposta se o marcador do prompt aparecer.
 */
export class StreamingRevealer {
  private buffer = '';
  private raw = '';
  blocked = false;

  constructor(
    private readonly reveal: (text: string) => string,
    private readonly canary: string,
  ) {}

  push(chunk: string): string {
    if (this.blocked) return '';
    this.raw += chunk;
    this.buffer += stripInvisible(chunk);
    if (this.raw.includes(this.canary)) {
      this.blocked = true;
      this.buffer = '';
      return '';
    }
    let cut = this.buffer.length;
    const partial = this.buffer.match(PARTIAL_REF);
    if (partial?.index !== undefined) cut = partial.index;
    // Segura também um começo do marcador.
    for (let size = Math.min(this.canary.length - 1, this.buffer.length); size >= 4; size--) {
      if (this.canary.startsWith(this.buffer.slice(-size))) {
        cut = Math.min(cut, this.buffer.length - size);
        break;
      }
    }
    const ready = this.buffer.slice(0, cut);
    this.buffer = this.buffer.slice(cut);
    return this.reveal(ready);
  }

  flush(): string {
    const rest = this.blocked ? '' : this.reveal(this.buffer);
    this.buffer = '';
    return rest;
  }
}

// ─── Dados pessoais digitados ────────────────────────────────────────────────

export interface MaskResult {
  text: string;
  /** Tipos removidos (para avisar o usuário). */
  removed: string[];
}

const NOT_IN_NUMBER_BEFORE = '(?<![\\d,./-])';
const NOT_IN_NUMBER_AFTER = '(?![\\d]|[,./]\\d)';
const bounded = (pattern: string) => new RegExp(NOT_IN_NUMBER_BEFORE + pattern + NOT_IN_NUMBER_AFTER, 'g');
const isYear = (value: string) => /^(19|20)\d{2}$/.test(value);

export function maskPii(input: string): MaskResult {
  const removed = new Set<string>();
  let text = stripInvisible(input);
  const swap = (pattern: RegExp, label: string, accept: (match: string) => boolean = () => true) => {
    text = text.replace(pattern, (match) => {
      if (!accept(match)) return match;
      removed.add(label);
      return `[${label} removido]`;
    });
  };

  swap(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, 'e-mail');
  swap(bounded('\\d{2}\\.\\d{3}\\.\\d{3}/\\d{4}-\\d{2}'), 'CNPJ');
  swap(bounded('\\d{14}'), 'CNPJ', isValidCNPJ);
  swap(bounded('\\d{3}\\.?\\d{3}\\.?\\d{3}-\\d{2}'), 'CPF');
  swap(bounded('\\d{11}'), 'CPF', isValidCPF);
  swap(bounded('\\d{1,2}\\.\\d{3}\\.\\d{3}-[\\dXx]'), 'RG');
  text = text.replace(/\b(rg\b[\s:nº.°]*)(\d{5,10}-?[\dXx]?)/gi, (_match, label: string) => {
    removed.add('RG');
    return `${label}[RG removido]`;
  });
  swap(/\(\d{2}\)\s?9?\d{4}[-\s.]?\d{4}(?!\d)/g, 'telefone');
  swap(/\+55[\s-]?\d{2}[\s-]?9?\d{4}[-\s]?\d{4}(?!\d)/g, 'telefone');
  swap(bounded('\\d{2}\\s9?\\d{4}-\\d{4}'), 'telefone');
  swap(bounded('[1-9]{2}9\\d{8}'), 'telefone');
  swap(bounded('9?\\d{4}-\\d{4}'), 'telefone', (match) => !match.split('-').every(isYear));

  return { text, removed: [...removed] };
}
