import models from '@/shared/data/table-transfer-models.json';

/**
 * Junta, em memória, a mesma leitura feita em mais de um banco. Só os relatórios
 * consolidados passam por aqui (super administrador escolhendo várias empresas).
 *
 * Reproduz o que o PostgreSQL faria com tudo num banco só: ordenação, limite,
 * distintos e somas. O que não dá para juntar com exatidão falha com uma
 * mensagem clara, em vez de devolver um número errado.
 */
type Row = Record<string, unknown>;
type Args = Row & { select?: Record<string, unknown> };

export interface ConsolidatedRead {
  args: Args;
  merge(parts: unknown[]): unknown;
}

const unsupported = (what: string): never => {
  throw new Error(`Relatório consolidado entre bancos não suporta ${what} (company-databases/merge-reads.ts).`);
};
const asList = <T>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
const isDecimal = (value: unknown): value is { plus(other: unknown): unknown; comparedTo(other: unknown): number } =>
  typeof (value as { comparedTo?: unknown } | null)?.comparedTo === 'function';

function compareValues(a: unknown, b: unknown): number {
  if (isDecimal(a)) return a.comparedTo(b);
  const [x, y] = [a, b].map((value) => (value instanceof Date ? value.getTime() : value)) as [string, string];
  return x < y ? -1 : x > y ? 1 : 0;
}

type SortKey = { read(row: Row): unknown; field?: string; descending: boolean; nullsFirst: boolean };
type ModelFields = Record<string, { fields: { name: string; values?: string[] }[] } | undefined>;

/** Lista fechada (enum) segue a ordem em que foi declarada, não a alfabética. */
function readField(model: string, field: string): SortKey['read'] {
  const values = (models as ModelFields)[model]?.fields.find((item) => item.name === field)?.values;
  return values ? (row) => (row[field] == null ? null : values.indexOf(row[field] as string)) : (row) => row[field];
}

/** `aggregates`: em `groupBy` a ordem também pode ser por `{ _sum: { amount: 'desc' } }`. */
function parseOrder(model: string, orderBy: unknown, aggregates = false): SortKey[] {
  return asList(orderBy as Row | Row[] | undefined).flatMap((entry) => Object.entries(entry)).map(([field, value]) => {
    if (aggregates && field.startsWith('_')) {
      const [[column, direction]] = Object.entries(value as Record<string, string>);
      return sortKey((row) => (row[field] as Row | undefined)?.[column], direction);
    }
    if (typeof value === 'string') return { ...sortKey(readField(model, field), value), field };
    const { sort, nulls } = value as { sort?: string; nulls?: 'first' | 'last' };
    if (typeof sort !== 'string' || field.startsWith('_')) return unsupported(`ordenar por "${field}"`);
    return { ...sortKey(readField(model, field), sort, nulls), field };
  });
}

function sortKey(read: SortKey['read'], direction: string, nulls?: 'first' | 'last'): SortKey {
  const descending = direction === 'desc';
  // Padrão do PostgreSQL: nulo é o maior valor.
  return { read, descending, nullsFirst: nulls ? nulls === 'first' : descending };
}

function sortRows(rows: Row[], order: SortKey[]): Row[] {
  if (!order.length) return rows;
  return [...rows].sort((left, right) => {
    for (const key of order) {
      const [a, b] = [key.read(left) ?? null, key.read(right) ?? null];
      if (a === null || b === null) {
        if (a === b) continue;
        return (a === null) === key.nullsFirst ? -1 : 1;
      }
      const result = compareValues(a, b);
      if (result) return key.descending ? -result : result;
    }
    return 0;
  });
}

const identity = (row: Row, fields: string[]) => JSON.stringify(fields.map((field) => row[field] ?? null));

function planRows(model: string, args: Args): ConsolidatedRead {
  const { take, skip = 0 } = args as { take?: number; skip?: number };
  if (args.cursor !== undefined || (take !== undefined && take < 0)) unsupported('paginação por cursor');
  const order = parseOrder(model, args.orderBy);
  const distinct = asList(args.distinct as string | string[] | undefined);
  const needed = [...order.map((key) => key.field as string), ...distinct];
  if (args.omit && needed.some((field) => (args.omit as Row)[field])) unsupported('omitir um campo usado na ordenação');
  const added = args.select ? [...new Set(needed.filter((field) => !args.select?.[field]))] : [];

  return {
    args: {
      ...args, skip: undefined, take: take === undefined ? undefined : skip + take,
      ...(added.length ? { select: { ...args.select, ...Object.fromEntries(added.map((field) => [field, true])) } } : {}),
    },
    merge(parts) {
      let rows = sortRows((parts as Row[][]).flat(), order);
      if (distinct.length) {
        const seen = new Set<string>();
        rows = rows.filter((row) => { const key = identity(row, distinct); return !seen.has(key) && seen.add(key); });
      }
      rows = rows.slice(skip, take === undefined ? undefined : skip + take);
      return added.length ? rows.map((row) => Object.fromEntries(Object.entries(row).filter(([field]) => !added.includes(field)))) : rows;
    },
  };
}

function addValues(a: unknown, b: unknown): unknown {
  if (a === null || a === undefined) return b ?? null;
  if (b === null || b === undefined) return a;
  return isDecimal(a) ? a.plus(b) : typeof a === 'bigint' ? a + BigInt(b as bigint) : (a as number) + (b as number);
}
const pick = (sign: 1 | -1) => (a: unknown, b: unknown) =>
  (a ?? null) === null ? b ?? null : (b ?? null) === null ? a : Math.sign(compareValues(a, b)) === sign ? b : a;
const COMBINE: Record<string, (a: unknown, b: unknown) => unknown> = { _sum: addValues, _count: addValues, _min: pick(1), _max: pick(-1) };

/** Soma dois resultados de `aggregate`/`groupBy`, campo a campo. */
function combineAggregates(a: Row, b: Row): Row {
  return Object.fromEntries(Object.entries(a).map(([name, value]) => {
    const combine = COMBINE[name];
    if (!combine) return [name, value];
    if (value === null || typeof value !== 'object') return [name, combine(value, b[name])];
    return [name, Object.fromEntries(Object.entries(value as Row).map(([field, total]) => [field, combine(total, (b[name] as Row)[field])]))];
  }));
}

function planAggregate(args: Args): ConsolidatedRead {
  if (args._avg) unsupported('média');
  if (args.take !== undefined || args.skip !== undefined || args.cursor !== undefined) unsupported('agregação com limite');
  return { args, merge: (parts) => (parts as Row[]).reduce(combineAggregates) };
}

function planGroups(model: string, args: Args): ConsolidatedRead {
  if (args._avg || args.having) unsupported('média ou filtro sobre grupos');
  const { take, skip = 0 } = args as { take?: number; skip?: number };
  const by = asList(args.by as string | string[]);
  const order = parseOrder(model, args.orderBy, true);
  return {
    args: { ...args, take: undefined, skip: undefined },
    merge(parts) {
      const groups = new Map<string, Row>();
      for (const row of (parts as Row[][]).flat()) {
        const key = identity(row, by);
        const current = groups.get(key);
        groups.set(key, current ? combineAggregates(current, row) : row);
      }
      return sortRows([...groups.values()], order).slice(skip, take === undefined ? undefined : skip + take);
    },
  };
}

export function planConsolidatedRead(model: string, operation: string, args: Args = {}): ConsolidatedRead {
  switch (operation) {
    case 'findMany': return planRows(model, args);
    case 'findFirst':
    case 'findUnique': {
      if (args.skip) unsupported('findFirst com salto');
      const plan = planRows(model, { ...args, take: undefined });
      return { args: plan.args, merge: (parts) => (plan.merge(parts.map((part) => (part ? [part] : []))) as Row[])[0] ?? null };
    }
    case 'count':
      return {
        args: args.take !== undefined || args.skip !== undefined ? unsupported('contagem com limite') : args,
        merge: (parts) => typeof parts[0] === 'number' ? (parts as number[]).reduce((sum, n) => sum + n, 0)
          : (parts as Row[]).reduce((a, b) => Object.fromEntries(Object.entries(a).map(([field, n]) => [field, addValues(n, b[field])]))),
      };
    case 'aggregate': return planAggregate(args);
    case 'groupBy': return planGroups(model, args);
    default: return unsupported(`a operação ${operation}`);
  }
}
