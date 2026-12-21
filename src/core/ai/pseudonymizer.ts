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

export type RefEntityType = 'property' | 'tenant' | 'owner' | 'lease' | 'center' | 'supplier' | 'agency' | 'card' | 'institution';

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
  institution: 'CTA',
};

const REF = '(?:IMV|IMB|INQ|PRO|LOC|CEN|FOR|CAR|CTA)-\\d{1,6}';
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

// ─── Nomes cadastrados digitados na pergunta ─────────────────────────────────

export interface NameEntry {
  entityType: RefEntityType;
  entityId: string;
  /** Nome como aparece no cadastro. */
  label: string;
}

/** Palavras comuns em nomes de imóveis e empresas: sozinhas não identificam ninguém. */
const GENERIC_WORDS = new Set([
  'ltda', 'eireli', 'imobiliaria', 'imoveis', 'imovel', 'empresa', 'casa', 'casas', 'apartamento', 'edificio', 'residencial',
  'comercial', 'sala', 'salas', 'terreno', 'loja', 'galpao', 'administradora', 'servicos', 'comercio', 'construcoes',
  'holding', 'grupo', 'participacoes', 'empreendimentos', 'condominio', 'sobrado', 'cobertura', 'chacara', 'fazenda',
  'sitio', 'predio', 'conjunto', 'bloco', 'torre', 'centro', 'santa', 'santo', 'sao', 'dona', 'junior', 'filho', 'neto',
  'locacao', 'locacoes', 'aluguel', 'alugueis', 'arrendamento', 'arrendamentos', 'alugueres',
  'sociedade', 'associacao', 'investimentos', 'negocios', 'incorporadora', 'corretora', 'gestao', 'patrimonial',
]);

const MIN_TOKEN = 4;

/** Minúsculas e sem acentos, guardando de que posição do original cada letra veio. */
function fold(text: string): { folded: string; origin: number[] } {
  let folded = '';
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    const plain = char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let i = 0; i < plain.length; i++) origin.push(index);
    folded += plain;
    index += char.length;
  }
  origin.push(index);
  return { folded, origin };
}

const WORD = /[\p{L}\p{N}]+/gu;

function wordsOf(folded: string): { word: string; start: number; end: number }[] {
  return [...folded.matchAll(WORD)].map((match) => ({ word: match[0], start: match.index!, end: match.index! + match[0].length }));
}

/**
 * Troca por referência (`[INQ-3]`) os nomes cadastrados que a pessoa digitou na
 * pergunta, para que o provedor não os receba. Casa o nome completo e, nos
 * demais casos, uma palavra que identifica um único cadastro (ex.: o sobrenome).
 * Ignora acento e maiúsculas. Quem chama só passa as entidades que o usuário
 * pode ver, para a referência nunca revelar mais do que ele já tem acesso.
 */
export function pseudonymizeNames(text: string, entries: NameEntry[], refs: RefRegistry): string {
  if (!entries.length || !text.trim()) return text;

  const phrases = new Map<string, NameEntry>();
  const tokenOwners = new Map<string, Set<string>>();
  const tokenEntry = new Map<string, NameEntry>();
  let longest = 1;
  for (const entry of entries) {
    const words = wordsOf(fold(entry.label).folded).map((item) => item.word);
    if (!words.length) continue;
    const key = words.join(' ');
    if (words.length === 1 && GENERIC_WORDS.has(key)) continue;
    if (!phrases.has(key)) phrases.set(key, entry);
    longest = Math.max(longest, words.length);
    for (const word of new Set(words)) {
      if (word.length < MIN_TOKEN || GENERIC_WORDS.has(word) || !/\p{L}/u.test(word)) continue;
      const owners = tokenOwners.get(word) ?? new Set<string>();
      owners.add(`${entry.entityType}:${entry.entityId}`);
      tokenOwners.set(word, owners);
      tokenEntry.set(word, entry);
    }
  }

  const { folded, origin } = fold(text);
  const words = wordsOf(folded);
  const pieces: string[] = [];
  let copied = 0;
  for (let i = 0; i < words.length; ) {
    let hit: { entry: NameEntry; last: number } | null = null;
    for (let size = Math.min(longest, words.length - i); size >= 1 && !hit; size--) {
      const entry = phrases.get(words.slice(i, i + size).map((item) => item.word).join(' '));
      if (entry) hit = { entry, last: i + size - 1 };
    }
    if (!hit) {
      const word = words[i].word;
      if (tokenOwners.get(word)?.size === 1) hit = { entry: tokenEntry.get(word)!, last: i };
    }
    if (!hit) { i++; continue; }
    const from = origin[words[i].start];
    const to = origin[words[hit.last].end];
    pieces.push(text.slice(copied, from), refs.tag(hit.entry.entityType, hit.entry.entityId, hit.entry.label));
    copied = to;
    i = hit.last + 1;
  }
  pieces.push(text.slice(copied));
  return pieces.join('');
}
