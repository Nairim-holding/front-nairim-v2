/**
 * `valor_atualizado_imovel`: o que dá para dizer sobre o valor de venda de um
 * imóvel SÓ com dados do sistema — o valor de compra corrigido pela inflação
 * (índices do cadastro, sincronizados do Banco Central), o valor por m² e quanto
 * a própria carteira pagou por m² em imóveis do mesmo tipo. Não há anúncios nem
 * vendas da região no sistema: o preço de mercado vem do usuário (m²) ou de
 * anúncios pesquisados na internet, e a ferramenta apenas faz a conta. Com
 * anúncios, exige ao menos dois: um só não sustenta um valor.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { formatBRL, formatDateBR, formatPercentBR } from '@/core/ai/format';
import { groundedKey } from '@/core/ai/grounding';
import type { SourceRef } from '@/core/ai/types';
import { matchesOutcome } from './properties';
import { loadProperties, matchProperties, type PropertyRecord } from './property-data';
import {
  defineTool, enumOf, found, idFromRef, nothingFound, nullable, parameters, refArg, STRING, ToolInputError, type ToolContext,
} from './shared';

const INDEXES = ['IPCA', 'IGP-M', 'INPC'] as const;
const squareMeters = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} m²`;
const cents = (value: number) => Math.round(value * 100) / 100;
const monthLabel = (year: number, month: number) => `${String(month).padStart(2, '0')}/${year}`;
/** "IGP-M" e "IGPM" são o mesmo indexador no cadastro. */
const sameCode = (a: string, b: string) => a.replace(/[^a-z0-9]/gi, '').toUpperCase() === b.replace(/[^a-z0-9]/gi, '').toUpperCase();
const areaOf = (property: PropertyRecord) => property.areaTotal || property.areaBuilt || null;

interface Correction {
  factor: number;
  months: number;
  from: string;
  until: string;
  /** Meses sem valor publicado no meio do período (a correção ficaria menor que a real). */
  missing: number;
  /** Meses entre o último valor cadastrado e o mês atual. */
  lag: number;
}

/** Compõe as variações mensais dos meses seguintes ao da compra até o último publicado. */
async function correctionSince({ db, companyId, today }: ToolContext, code: string, purchase: Date): Promise<Correction | null> {
  const year = purchase.getUTCFullYear();
  const month = purchase.getUTCMonth() + 1;
  const indexes = await db.adjustmentIndex.findMany({
    where: { company_id: companyId, deleted_at: null },
    select: {
      code: true,
      values: {
        where: { deleted_at: null, OR: [{ reference_year: { gt: year } }, { reference_year: year, reference_month: { gt: month } }] },
        orderBy: [{ reference_year: 'asc' }, { reference_month: 'asc' }],
        select: { reference_year: true, reference_month: true, monthly_rate: true },
      },
    },
  });
  const values = indexes.find((index) => sameCode(index.code, code))?.values ?? [];
  if (!values.length) return null;
  const first = values[0];
  const last = values[values.length - 1];
  const expected = (last.reference_year - year) * 12 + (last.reference_month - month);
  return {
    factor: values.reduce((total, value) => total * (1 + Number(value.monthly_rate) / 100), 1),
    months: values.length,
    from: monthLabel(first.reference_year, first.reference_month),
    until: monthLabel(last.reference_year, last.reference_month),
    missing: Math.max(0, expected - values.length),
    lag: (today.getUTCFullYear() - last.reference_year) * 12 + (today.getUTCMonth() + 1 - last.reference_month),
  };
}

export const propertyValuationTool = defineTool({
  name: 'valor_atualizado_imovel',
  description: 'Referência de VALOR DE VENDA de um imóvel com dados do sistema: valor de compra corrigido pela inflação (IPCA, IGP-M ou INPC), valor por m² e quanto a carteira pagou por m² em imóveis do mesmo tipo. Use para "quanto vale", "valor de venda", "valor atualizado", "preço de mercado" ou "quanto pedir" por um imóvel. Depois de pesquisar na internet, passe em anuncios os comparáveis (preço e área, ao menos dois) para receber a faixa de valor. Se o usuário informar o m² da região, passe em preco_m2.',
  parameters: parameters({
    imovel_ref: nullable(STRING, 'Referência como IMV-4, se já conhecida'),
    busca: nullable(STRING, 'Trecho do endereço ou nome. Use quando não houver referência'),
    indice: nullable(enumOf(...INDEXES), 'null = IPCA'),
    preco_m2: nullable({ type: 'number' }, 'Valor do m² em reais INFORMADO PELO USUÁRIO; nunca preencha de memória'),
    anuncios: nullable({
      type: 'array', minItems: 2, maxItems: 8,
      items: parameters({ preco: { type: 'number' }, area_m2: { type: 'number' } }),
    }, 'Anúncios comparáveis da pesquisa (mesmo tipo e porte parecido), com os números como vieram'),
  }),
  schema: z.object({
    imovel_ref: refArg,
    busca: z.string().trim().min(2).max(80).nullish(),
    indice: z.enum(INDEXES).nullish(),
    preco_m2: z.number().positive().max(1_000_000).nullish(),
    anuncios: z.array(z.object({ preco: z.number().positive(), area_m2: z.number().positive() }).strict())
      .min(2, 'Informe ao menos dois anúncios: um só não sustenta um valor.').max(8).nullish(),
  }).strict().refine((args) => Boolean(args.imovel_ref || args.busca), { message: 'Informe a referência do imóvel ou um trecho do endereço.' }),
  resources: ['properties'],
  progress: 'Atualizando o valor do imóvel',
  async execute(args, context) {
    const { db, companyId, refs, grounded } = context;
    if (args.preco_m2 && !grounded.has(groundedKey(args.preco_m2))) {
      throw new ToolInputError('O valor do m² precisa vir do usuário. Não preencha de memória.');
    }
    if (args.anuncios?.some((ad) => !grounded.has(groundedKey(ad.preco)) || !grounded.has(groundedKey(ad.area_m2)))) {
      throw new ToolInputError('Use preço e área exatamente como aparecem nos anúncios pesquisados ou informados pelo usuário.');
    }

    const all = await loadProperties(context);
    const propertyId = idFromRef(refs, args.imovel_ref, 'property');
    let record: PropertyRecord | undefined;
    if (propertyId) {
      record = all.find((item) => item.id === propertyId);
    } else {
      const term = args.busca ?? '';
      const matches = matchProperties(all, term);
      const lookup: SourceRef = { module: 'Imóveis', label: `Cadastro de imóveis com "${term}" no nome ou endereço`, href: '/dashboard/imoveis' };
      if (matches.length > 1) return matchesOutcome(matches, lookup, context);
      record = matches[0];
      if (!record) return nothingFound(lookup);
    }
    if (!record) return nothingFound({ module: 'Imóveis', label: 'Imóvel indicado', href: '/dashboard/imoveis' });

    const code = args.indice ?? 'IPCA';
    const area = areaOf(record);
    const purchase = record.purchaseValue && record.purchaseValue > 0 ? record.purchaseValue : null;
    const correction = purchase && record.purchaseDate ? await correctionSince(context, code, record.purchaseDate) : null;
    const corrected = purchase && correction ? cents(purchase * correction.factor) : null;

    // O que a própria carteira pagou por m² em imóveis do mesmo tipo (não é preço de mercado).
    const sameType = await db.property.findMany({
      where: { company_id: companyId, deleted_at: null, type: { properties: { some: { id: record.id } } } },
      select: { id: true, type: { select: { description: true } } },
    });
    const typeIds = new Set(sameType.map((item) => item.id));
    const prices = all
      .filter((item) => item.id !== record.id && typeIds.has(item.id) && item.purchaseValue && areaOf(item))
      .map((item) => item.purchaseValue! / areaOf(item)!)
      .sort((a, b) => a - b);

    const warnings = ['Isto não é avaliação de mercado: o sistema não guarda anúncios nem vendas da região.'];
    if (!purchase) warnings.push('O imóvel não tem valor de compra cadastrado.');
    else if (!record.purchaseDate) warnings.push('O imóvel não tem data de compra cadastrada: não dá para corrigir o valor.');
    else if (!correction) warnings.push(`Não há valores do ${code} cadastrados depois da compra: não dá para corrigir o valor.`);
    if (correction?.missing) warnings.push(`Faltam ${correction.missing} mês(es) do ${code} no período: a correção está incompleta.`);
    // O índice do mês sai no mês seguinte: mais de dois de atraso é falta de sincronização.
    if (correction && correction.lag > 2) {
      warnings.push(`O ${code} está atualizado só até ${correction.until}: a correção não inclui os meses seguintes. Sincronize em Índices de Reajuste.`);
    }
    if (!area) warnings.push('O imóvel não tem área cadastrada.');

    const simulated = args.preco_m2 && area ? cents(args.preco_m2 * area) : null;
    // Faixa pelos anúncios: m² de cada um aplicado à área deste imóvel.
    const ads = (args.anuncios ?? []).map((ad) => ({ ...ad, perMeter: ad.preco / ad.area_m2 })).sort((a, b) => a.perMeter - b.perMeter);
    const middle = Math.floor(ads.length / 2);
    const range = ads.length && area ? {
      low: cents(ads[0].perMeter * area),
      median: cents((ads.length % 2 ? ads[middle].perMeter : (ads[middle - 1].perMeter + ads[middle].perMeter) / 2) * area),
      high: cents(ads[ads.length - 1].perMeter * area),
      wide: ads[ads.length - 1].perMeter > ads[0].perMeter * 2,
    } : null;

    // As diferenças vêm prontas para o modelo não fazer a conta.
    const against = (base: number | null) => (simulated && base ? formatPercentBR(cents((simulated / base - 1) * 100)) : null);
    const source: SourceRef = {
      module: 'Imóveis',
      label: correction ? `Valor de compra do cadastro corrigido pelo ${code} até ${correction.until}` : 'Cadastro do imóvel',
      href: '/dashboard/imoveis',
    };

    return found({
      source,
      total: 1,
      rowCount: 1,
      data: {
        imovel: refs.tag('property', record.id, record.title),
        tipo: sameType[0]?.type?.description ?? null,
        area_formatada: area ? squareMeters(area) : null,
        data_da_compra: record.purchaseDate ? formatDateBR(record.purchaseDate) : null,
        valor_de_compra_formatado: purchase ? formatBRL(purchase) : null,
        preco_m2_na_compra_formatado: purchase && area ? formatBRL(cents(purchase / area)) : null,
        valor_venal_formatado: record.assessedValue ? formatBRL(record.assessedValue) : null,
        correcao: correction && corrected ? {
          indice: code,
          periodo: `${correction.from} a ${correction.until}`,
          meses: correction.months,
          variacao_formatado: formatPercentBR(cents((correction.factor - 1) * 100)),
          valor_corrigido_formatado: formatBRL(corrected),
          preco_m2_corrigido_formatado: area ? formatBRL(cents(corrected / area)) : null,
        } : null,
        carteira_mesmo_tipo: prices.length ? {
          imoveis: prices.length,
          preco_m2_de_compra_minimo_formatado: formatBRL(cents(prices[0])),
          preco_m2_de_compra_maximo_formatado: formatBRL(cents(prices[prices.length - 1])),
        } : null,
        simulacao_com_m2_de_mercado: simulated ? {
          preco_m2_formatado: formatBRL(args.preco_m2!),
          valor_estimado_formatado: formatBRL(simulated),
          diferenca_sobre_a_compra_formatado: against(purchase),
          diferenca_sobre_o_valor_corrigido_formatado: against(corrected),
        } : null,
        comparacao_com_anuncios: range ? {
          anuncios: ads.map((ad) => ({
            preco_formatado: formatBRL(ad.preco),
            area_formatada: squareMeters(ad.area_m2),
            preco_m2_formatado: formatBRL(cents(ad.perMeter)),
          })),
          valor_para_este_imovel_minimo_formatado: formatBRL(range.low),
          valor_para_este_imovel_mediana_formatado: formatBRL(range.median),
          valor_para_este_imovel_maximo_formatado: formatBRL(range.high),
          anuncios_divergem_demais: range.wide,
        } : null,
        aviso: warnings.join(' '),
      },
      block: {
        kind: 'metrics',
        title: 'Valor de referência do imóvel',
        metrics: [
          ...(purchase ? [{ label: 'Valor de compra', value: purchase, format: 'currency' as const }] : []),
          ...(corrected ? [{ label: `Corrigido pelo ${code} até ${correction!.until}`, value: corrected, format: 'currency' as const }] : []),
          ...(corrected && area ? [{ label: 'Por m² (corrigido)', value: cents(corrected / area), format: 'currency' as const }] : []),
          ...(area ? [{ label: 'Área (m²)', value: area, format: 'number' as const }] : []),
          ...(simulated ? [{ label: 'Simulação com o m² de mercado', value: simulated, format: 'currency' as const }] : []),
          ...(range ? [
            { label: 'Pelos anúncios: menor', value: range.low, format: 'currency' as const },
            { label: 'Pelos anúncios: maior', value: range.high, format: 'currency' as const },
          ] : []),
        ],
      },
    });
  },
});
