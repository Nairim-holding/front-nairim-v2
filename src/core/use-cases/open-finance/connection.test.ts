import { describe, expect, it, vi } from 'vitest';
import type { OpenFinanceProvider, OpenFinanceRepository } from '@/core/repositories/open-finance-repository';
import { OpenFinanceUseCases } from './connection';

const draft = { id: 'draft-pf', company_id: 'company', profile: 'PF' as const, item_id: null, account_id: null };

function setup(existing: object) {
  const repository = {
    find: vi.fn().mockResolvedValue(existing),
    create: vi.fn().mockResolvedValue({ ...draft, id: 'draft-pj', profile: 'PJ' }),
    remove: vi.fn().mockResolvedValue(true),
  };
  const provider = {
    getConnectorIds: vi.fn().mockResolvedValue([1]),
    createConnectToken: vi.fn().mockResolvedValue('token'),
  };
  const useCases = new OpenFinanceUseCases(
    repository as unknown as OpenFinanceRepository,
    provider as unknown as OpenFinanceProvider,
  );
  return { repository, useCases };
}

describe('troca de perfil do Open Finance', () => {
  it('refaz o rascunho sem autorização com o outro perfil', async () => {
    const { repository, useCases } = setup(draft);

    await useCases.start('company', 'PJ');

    expect(repository.remove).toHaveBeenCalledWith(draft);
    expect(repository.create).toHaveBeenCalledWith('company', 'PJ');
  });

  it('exige desconectar quando já existe autorização no provedor', async () => {
    const { repository, useCases } = setup({ ...draft, item_id: 'item' });

    await expect(useCases.start('company', 'PJ')).rejects.toThrow('Desconecte');
    expect(repository.remove).not.toHaveBeenCalled();
  });
});
