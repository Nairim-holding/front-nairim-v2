/**
 * Confere se os números, datas e referências citados na resposta existem nos
 * dados consultados. É um alerta ("confira na tabela"), não uma garantia: a
 * tabela exibida vem direto do banco e é a fonte da verdade.
 *
 * Camada: core (função pura).
 */
import { extractRefs } from './pseudonymizer';
import type { GroundingStatus } from './types';

export interface GroundingInput {
  /** Texto do modelo ainda com as referências (`[INQ-2]`). */
  answer: string;
  /** Resultados de ferramentas de toda a conversa (canal do modelo). */
  toolPayloads: unknown[];
  question: string;
  today: Date;
  toolCalledThisTurn: boolean;
  unknownRefs: string[];
}

export interface GroundingResult {
  status: GroundingStatus;
  issues: string[];
}

interface Claims {
  dates: string[];
  numbers: { text: string; value: number }[];
  abbreviations: string[];
}

const DATE_BR = /\b(\d{2})\/(\d{2})(?:\/(\d{4}))?(?!\d)/g;
const DATE_ISO = /\b(\d{4})-(\d{2})-(\d{2})/g;
const ABBREVIATION = /\d+(?:[.,]\d+)?\s?(?:mil\b|milhão|milhões|mi\b|bi\b|k\b)/gi;
const NUMBER = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g;

const toValue = (text: string) => Number(text.replace(/\./g, '').replace(',', '.'));
const cents = (value: number) => Math.round(Math.abs(value) * 100);

function extractClaims(source: string): Claims {
  let text = source;
  // Referências e marcadores de lista contêm dígitos que não são dados.
  for (const ref of extractRefs(text)) text = text.replaceAll(ref, ' ');
  text = text.replace(/^\s*\d{1,2}[.)]\s+/gm, ' ');

  const dates: string[] = [];
  text = text.replace(DATE_ISO, (_match, year, month, day) => {
    dates.push(`${day}/${month}/${year}`);
    return ' ';
  });
  text = text.replace(DATE_BR, (match, day: string, month: string, year: string | undefined) => {
    if (Number(day) < 1 || Number(day) > 31 || Number(month) < 1 || Number(month) > 12) return match;
    dates.push(year ? `${day}/${month}/${year}` : `${day}/${month}`);
    return ' ';
  });
  const abbreviations = [...text.matchAll(ABBREVIATION)].map((match) => match[0]);
  const numbers = [...text.matchAll(NUMBER)].map((match) => ({ text: match[0], value: toValue(match[0]) }));
  return { dates, numbers, abbreviations };
}

interface Allowed {
  dates: Set<string>;
  numbers: Set<number>;
}

function addAllowed(allowed: Allowed, value: unknown): void {
  if (typeof value === 'number') {
    allowed.numbers.add(cents(value));
  } else if (typeof value === 'string') {
    const claims = extractClaims(value);
    for (const date of claims.dates) {
      allowed.dates.add(date);
      allowed.dates.add(date.slice(0, 5));
      // "novembro de 2026", "dia 5": partes de uma data também são citáveis.
      for (const part of date.split('/')) allowed.numbers.add(cents(Number(part)));
    }
    for (const number of claims.numbers) allowed.numbers.add(cents(number.value));
  } else if (Array.isArray(value)) {
    allowed.numbers.add(cents(value.length));
    for (const item of value) addAllowed(allowed, item);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) addAllowed(allowed, item);
  }
}

export function checkGrounding(input: GroundingInput): GroundingResult {
  const claims = extractClaims(input.answer);
  const total = claims.dates.length + claims.numbers.length + claims.abbreviations.length;
  if (total === 0 && input.unknownRefs.length === 0) return { status: 'NOT_APPLICABLE', issues: [] };

  const allowed: Allowed = { dates: new Set(), numbers: new Set() };
  addAllowed(allowed, input.question);
  addAllowed(allowed, input.today.toISOString().slice(0, 10));
  // Sem consulta neste turno, só vale repetir a pergunta e a data de hoje.
  if (input.toolCalledThisTurn) addAllowed(allowed, input.toolPayloads);

  const issues = [
    ...claims.dates.filter((date) => !allowed.dates.has(date)),
    ...claims.numbers.filter((number) => !allowed.numbers.has(cents(number.value))).map((number) => number.text),
    ...claims.abbreviations,
    ...input.unknownRefs.map((ref) => `[${ref}]`),
  ];
  return { status: issues.length ? 'UNVERIFIED' : 'VERIFIED', issues: [...new Set(issues)].slice(0, 20) };
}
