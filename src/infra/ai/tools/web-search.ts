/**
 * `pesquisar_na_internet`: o que o sistema não tem (preços anunciados na região,
 * índices, leis do mercado imobiliário). Só busca: o modelo não abre páginas.
 *
 * O que sai para a busca é a consulta escrita pelo modelo mais, quando é sobre um
 * imóvel, o bairro e a cidade dele — nunca rua, número, códigos do cadastro ou
 * dados pessoais. O que volta é texto de terceiros: vai limpo e marcado como tal.
 *
 * Camada: infra.
 */
import { z } from 'zod';
import { formatDateBR } from '@/core/ai/format';
import { maskPii } from '@/core/ai/pseudonymizer';
import type { SourceRef } from '@/core/ai/types';
import {
  defineTool, enumOf, found, idFromRef, nothingFound, nullable, parameters, refArg, STRING, ToolInputError, type ToolContext,
} from './shared';

/** Limite da Search API. */
const MAX_QUERY = 128;
const MAX_RESULTS = 6;
/** US$ 0,75 por mil buscas com resultado (preço da DeepSeek em 13/12/2026). */
const SEARCH_COST_MICROS = 750;
const CODE = /\b(IMV|INQ|PRO|LOC|CEN|FOR|IMB|CAR|CTA)-\d+\b/i;
const SCOPES = ['bairro', 'cidade'] as const;

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Texto de página: sem telefones e e-mails de terceiros e sem colchetes, que imitariam referências. */
function clean(value: string, limit: number): string {
  return maskPii(value).text.replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function siteOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

async function locate({ db, companyId }: ToolContext, propertyId: string) {
  const property = await db.property.findFirst({
    where: { id: propertyId, company_id: companyId, deleted_at: null },
    select: { addresses: { where: { deleted_at: null }, take: 1, select: { address: { select: { street: true, district: true, city: true, state: true } } } } },
  });
  return property?.addresses[0]?.address ?? null;
}

export const webSearchTool = defineTool({
  name: 'pesquisar_na_internet',
  description: 'Pesquisa na internet o que o sistema NÃO tem: preço de imóveis anunciados na região (venda ou aluguel), valor do m², índices, leis e regras do mercado imobiliário. Não serve para dados da empresa. Escreva a consulta em palavras, sem códigos, nomes de pessoas, rua ou número. Para a região de um imóvel do cadastro, passe imovel_ref: a cidade (ou o bairro) entra na consulta sozinha.',
  parameters: parameters({
    consulta: { ...STRING, description: 'O que buscar, ex.: "terreno à venda preço m²"' },
    imovel_ref: nullable(STRING, 'Referência como IMV-4, para buscar na região desse imóvel'),
    abrangencia: nullable(enumOf(...SCOPES), 'Com imovel_ref: null = cidade inteira'),
  }),
  schema: z.object({
    consulta: z.string().trim().min(3).max(200),
    imovel_ref: refArg,
    abrangencia: z.enum(SCOPES).nullish(),
  }).strict(),
  resources: [],
  needsWeb: true,
  progress: 'Pesquisando na internet',
  async execute(args, context) {
    if (CODE.test(args.consulta)) {
      throw new ToolInputError('A consulta não pode ter códigos do cadastro. Descreva em palavras; para a região de um imóvel, passe imovel_ref.');
    }
    if (maskPii(args.consulta).removed.length) throw new ToolInputError('Não pesquise documentos, e-mails ou telefones.');

    let query = args.consulta;
    let place: string | null = null;
    const propertyId = idFromRef(context.refs, args.imovel_ref, 'property');
    if (propertyId) {
      if (!context.can('properties')) throw new ToolInputError('O usuário não tem acesso a Imóveis: pesquise informando a cidade em palavras.');
      const address = await locate(context, propertyId);
      if (!address?.city) throw new ToolInputError('O imóvel não tem cidade cadastrada. Pergunte a cidade ao usuário.');
      // A rua pode ter vindo na pergunta: não segue para a busca.
      if (address.street) query = query.replace(new RegExp(`${escape(address.street)}(\\s*,?\\s*\\d+)?`, 'gi'), '');
      const district = args.abrangencia === 'bairro' && address.district ? `${address.district}, ` : '';
      place = `${district}${address.city}/${address.state}`;
    }
    const suffix = place ? ` ${place}` : '';
    query = `${query.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY - suffix.length)}${suffix}`.trim();

    const results = (await context.web!.search(query))
      .flatMap((item) => {
        const site = siteOf(item.url);
        return site ? [{ ...item, site }] : [];
      })
      .slice(0, MAX_RESULTS);
    const source: SourceRef = { module: 'Internet', label: `Pesquisa por "${query}"` };
    if (!results.length) return nothingFound(source, place ? `Nada encontrado para ${place}. Tente a cidade inteira ou outras palavras.` : undefined);

    const outcome = found({
      source,
      total: results.length,
      rowCount: results.length,
      data: {
        origem: 'internet (não são dados do sistema)',
        local_pesquisado: place,
        resultados: results.map((item) => ({
          site: item.site,
          titulo: clean(item.title, 150),
          resumo: clean(item.summary, 700),
          publicado_em: item.date && !Number.isNaN(Date.parse(item.date)) ? formatDateBR(new Date(item.date)) : null,
        })),
        aviso: 'Páginas de terceiros: podem estar erradas ou desatualizadas. Anúncio mostra preço pedido, não preço de venda.',
      },
      block: {
        kind: 'table',
        title: 'Páginas encontradas na internet',
        columns: [
          { key: 'titulo', label: 'Página', format: 'text' },
          { key: 'url', label: 'Abrir', format: 'link' },
        ],
        rows: results.map((item, index) => ({ id: `web-${index}`, cells: { titulo: clean(item.title, 150) || item.site, url: item.url } })),
        total: results.length,
        truncated: false,
      },
    });
    return { ...outcome, costMicros: SEARCH_COST_MICROS };
  },
});
