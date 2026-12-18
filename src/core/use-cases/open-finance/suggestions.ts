import type { OpenFinanceMovement } from '@/core/entities/open-finance';
import { DAY_MS, type Candidate, type Catalog, type Classification, type HistoryEntry, type Option } from '@/core/entities/open-finance-reconciliation';

function words(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]{3,}/g) ?? [];
}

const generic = new Set('pix ted doc enviado enviada recebido recebida pagamento pagto transferencia credito debito compra boleto para por com via banco'.split(' '));
const vocabulary = new Set(('pix ted boleto tarifa tarifas pacote cesta mensalidade juros multa iof taxa taxas imposto impostos iptu irrf ' +
  'aluguel alugueis locacao recebimento receita repasse condominio comissao administracao imobiliaria agua esgoto luz energia eletrica ' +
  'telefone internet gas seguro seguros manutencao reparo reforma obra material servicos salario folha pro labore rendimento rendimentos ' +
  'aplicacao resgate investimento investimentos dividendos poupanca cartao fatura financiamento emprestimo estorno devolucao cashback ' +
  'bancaria bancarias bancarios banco transferencia transporte combustivel supermercado alimentacao limpeza despesas fixas variaveis').split(' '));

// Só valores do vocabulário fixo atravessam a fronteira com o provedor.
function tags(text: string) {
  return [...new Set(words(text).filter(word => vocabulary.has(word)))].slice(0, 8);
}

function similarity(source: string, target: string) {
  const a = new Set(words(source).filter(w => !generic.has(w)));
  const b = new Set(words(target).filter(w => !generic.has(w)));
  if (!a.size || !b.size) return 0;
  const common = [...a].filter(word => b.has(word)).length;
  return Math.round(200 * common / (a.size + b.size));
}

export function validClassification(data: Classification, options: Catalog) {
  return options.categories.some(c => c.id === data.category_id)
    && (data.subcategory_id === null || options.subcategories.some(s => s.id === data.subcategory_id && s.category_id === data.category_id))
    && (data.center_id === null || options.centers.some(c => c.id === data.center_id))
    && (data.supplier_id === null || options.suppliers.some(c => c.id === data.supplier_id));
}

function exactContact(description: string, suppliers: Option[]) {
  const text = ' ' + words(description).join(' ') + ' ';
  const matches = suppliers.filter(s => {
    const name = words(s.name);
    return name.length >= 2 && text.includes(' ' + name.join(' ') + ' ');
  });
  return matches.length === 1 ? matches[0].id : null;
}

export interface AiSignals {
  natureza: 'receita' | 'despesa';
  sinais: string[];
  candidatos: { dias: number; similaridade: number; pendente: boolean; sinais: string[] }[];
  categorias: { sinais: string[]; similaridade: number; historico: number }[];
}

export type Advisor = (signals: AiSignals) => Promise<{ candidato: number | null; categoria: number | null } | null>;

export async function suggest(movement: OpenFinanceMovement, candidates: Candidate[], catalog: Catalog, history: HistoryEntry[], advise: Advisor) {
  const compare = (description: string) => similarity(movement.description, description);
  const ranked = candidates.map(row => ({
    row, dias: (Date.parse(row.date) - Date.parse(movement.date)) / DAY_MS,
    similaridade: compare(row.description),
  })).sort((a, b) => (b.similaridade - a.similaridade) || (Math.abs(a.dias) - Math.abs(b.dias)));

  const similar = history.map(row => ({ row, score: compare(row.description) }))
    .filter(h => h.score >= 65).sort((a, b) => b.score - a.score);
  const categories = catalog.categories.map(category => {
    const previous = similar.filter(h => h.row.category_id === category.id);
    const children = catalog.subcategories.filter(s => s.category_id === category.id);
    const signals = tags([category.name, ...children.map(s => s.name)].join(' '));
    const score = Math.max(compare(category.name), previous[0]?.score ?? 0, ...children.map(s => compare(s.name)));
    return { category, previous, signals, score };
  }).sort((a, b) => b.score - a.score || b.previous.length - a.previous.length).slice(0, 60);

  const signals: AiSignals = {
    natureza: movement.amount > 0 ? 'receita' : 'despesa',
    sinais: tags(movement.description),
    candidatos: ranked.slice(0, 12).map(({ row, dias, similaridade }) => ({
      dias, similaridade, pendente: row.status === 'PENDING', sinais: tags(row.description),
    })),
    categorias: categories.map(c => ({ sinais: c.signals, similaridade: c.score, historico: c.previous.length })),
  };
  const answer = await advise(signals);
  const aiMatch = answer?.candidato != null && signals.candidatos[answer.candidato] ? ranked[answer.candidato] : null;
  const aiCategory = answer?.categoria != null ? categories[answer.categoria] : null;
  const best = categories[0];
  const local = best?.score >= 65 && best.score > (categories[1]?.score ?? 0) ? best : null;
  const chosen = aiCategory ?? local;
  const category_id = chosen?.category.id ?? '';
  const previous = chosen?.previous[0]?.row;
  const subs = catalog.subcategories.filter(s => s.category_id === category_id);
  const matchingSubs = subs.filter(s => compare(s.name) >= 65);
  const classification: Classification = {
    category_id,
    subcategory_id: subs.find(s => s.id === previous?.subcategory_id)?.id ?? (matchingSubs.length === 1 ? matchingSubs[0].id : null),
    center_id: catalog.centers.find(c => c.id === previous?.center_id)?.id ?? null,
    supplier_id: exactContact(movement.description, catalog.suppliers)
      ?? catalog.suppliers.find(s => s.id === previous?.supplier_id)?.id ?? null,
  };
  return {
    classification, ai: answer !== null, suggestedId: aiMatch?.row.id ?? null,
    candidates: ranked.map(item => item.row),
  };
}
