import type { OpenFinanceConnection, OpenFinanceConnectionView, OpenFinanceItem, OpenFinancePeriod, OpenFinanceProfile, OpenFinanceRefresh, OpenFinanceSettings, OpenFinanceSource } from '@/core/entities/open-finance';
import { OPEN_FINANCE_REFRESH_INTERVAL_MS } from '@/core/entities/open-finance';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/core/errors/domain-errors';
import type { OpenFinanceProvider, OpenFinanceRepository } from '@/core/repositories/open-finance-repository';

function verifyItem(connection: OpenFinanceConnection, item: OpenFinanceItem) {
  // O Meu Pluggy atende PF e PJ pelo mesmo conector e não informa o perfil.
  const profileMatches = item.connector.source === 'meu-pluggy' || item.connector.profile === connection.profile;
  if (item.clientUserId !== connection.id || !profileMatches) {
    throw new ForbiddenError('A conexão bancária não pertence a esta autorização de Open Finance.');
  }
}

function getItemState(item: OpenFinanceItem | null) {
  if (!item || (item.consentExpiresAt && Date.parse(item.consentExpiresAt) <= Date.now())) return 'reauthorize';
  if (item.status === 'LOGIN_ERROR' || (item.executionStatus && [
    'USER_AUTHORIZATION_REVOKED', 'USER_AUTHORIZATION_EXPIRED', 'USER_AUTHORIZATION_NOT_GRANTED',
  ].includes(item.executionStatus))) {
    return 'reauthorize';
  }
  return item.lastUpdatedAt || item.executionStatus === 'SUCCESS' || item.executionStatus === 'PARTIAL_SUCCESS'
    ? 'ready' : 'pending';
}

export class OpenFinanceUseCases {
  constructor(private readonly repository: OpenFinanceRepository, private readonly provider: OpenFinanceProvider) {}

  async getSettings(companyId: string): Promise<OpenFinanceSettings> {
    // Ambiente sem Pluggy pode nem ter as tabelas do Open Finance: não consulta o banco.
    if (!this.provider.isConfigured()) return { enabled: false, source: 'bank', connected: false };
    const [source, connection] = await Promise.all([this.repository.getSource(companyId), this.repository.find(companyId)]);
    return { enabled: true, source, connected: Boolean(connection?.item_id) };
  }

  async setSource(companyId: string, source: OpenFinanceSource): Promise<OpenFinanceSettings> {
    const current = await this.getSettings(companyId);
    if (!current.enabled) throw new ConflictError('O Open Finance ainda não foi configurado neste ambiente.');
    if (current.source === source) return current;
    if (current.connected) {
      throw new ConflictError('Desconecte a conta em Instituições Financeiras → Open Finance antes de trocar o modo.');
    }
    await this.repository.setSource(companyId, source);
    return { ...current, source };
  }

  async getConnection(companyId: string): Promise<{
    enabled: boolean; source: OpenFinanceSource; connection: OpenFinanceConnectionView | null;
  }> {
    if (!this.provider.isConfigured()) return { enabled: false, source: 'bank', connection: null };
    const [source, connection] = await Promise.all([this.repository.getSource(companyId), this.repository.find(companyId)]);
    if (!connection) return { enabled: true, source, connection: null };

    const view: OpenFinanceConnectionView = {
      profile: connection.profile,
      source,
      bankName: null,
      account: null,
      accounts: [],
      status: 'draft',
      nextAutoSyncAt: null,
    };
    if (!connection.item_id) return { enabled: true, source, connection: view };

    const item = await this.provider.getItem(connection.item_id);
    if (item) verifyItem(connection, item);
    view.bankName = item?.connector.name ?? null;
    view.source = item?.connector.source ?? source;
    view.nextAutoSyncAt = item?.nextAutoSyncAt ?? null;
    const state = getItemState(item);
    if (state !== 'ready') {
      view.status = state;
      return { enabled: true, source, connection: view };
    }

    const accounts = await this.provider.getAccounts(connection.item_id);
    if (connection.account_id) {
      view.account = accounts.find((account) => account.id === connection.account_id) ?? null;
      view.status = view.account ? 'connected' : 'reauthorize';
    } else {
      view.accounts = accounts;
      view.status = accounts.length ? 'select-account' : 'pending';
    }
    return { enabled: true, source, connection: view };
  }

  async start(companyId: string, profile: OpenFinanceProfile) {
    const source = await this.repository.getSource(companyId);
    let existing = await this.repository.find(companyId);
    if (existing?.item_id && existing.profile !== profile) {
      throw new ConflictError('Desconecte a autorização atual para trocar entre PF e PJ.');
    }

    const connectorIds = await this.provider.getConnectorIds(profile, source);
    if (connectorIds.length === 0) throw new ValidationError('Nenhum banco com extrato via Open Finance está disponível para este perfil.');
    // Rascunho sem autorização no provedor pode ser refeito com o outro perfil.
    if (existing && existing.profile !== profile) {
      if (!(await this.repository.remove(existing))) {
        throw new ConflictError('A conexão mudou durante a operação. Tente novamente.');
      }
      existing = null;
    }
    const connection = existing ?? await this.repository.create(companyId, profile);
    if (connection.item_id) {
      const item = await this.provider.getItem(connection.item_id);
      if (!item) throw new NotFoundError('A autorização foi removida no provedor. Desconecte-a para conectar novamente.');
      verifyItem(connection, item);
      if (item.connector.source === 'meu-pluggy') {
        throw new ConflictError('A autorização do Meu Pluggy não pode ser renovada por aqui. Desconecte e conecte novamente.');
      }
    }
    return { token: await this.provider.createConnectToken(connection), connectorIds, itemId: connection.item_id };
  }

  async attach(companyId: string, itemId: string) {
    const connection = await this.requireConnection(companyId);
    if (connection.item_id === itemId) return null;
    if (connection.item_id) throw new ConflictError('Já existe uma autorização de Open Finance para esta empresa.');

    const item = await this.provider.getItem(itemId);
    if (!item || item.id !== itemId) throw new NotFoundError('Autorização bancária não encontrada.');
    verifyItem(connection, item);
    if (item.connector.source !== await this.repository.getSource(companyId)) {
      throw new ConflictError('Esta autorização é de outro modo do Open Finance. Confira o modo escolhido em Configurações.');
    }
    if (!(await this.repository.attachItem(connection, itemId))) {
      const current = await this.repository.find(companyId);
      if (current?.id !== connection.id || current.item_id !== itemId) {
        throw new ConflictError('A conexão mudou durante a autorização. Atualize a página.');
      }
    }
    return null;
  }

  async selectAccount(companyId: string, accountId: string) {
    const connection = await this.requireConnection(companyId);
    if (!connection.item_id) throw new ConflictError('Conclua a autorização bancária primeiro.');
    if (connection.account_id === accountId) return null;
    if (connection.account_id) throw new ConflictError('Já existe uma conta vinculada para esta empresa.');

    const item = await this.provider.getItem(connection.item_id);
    if (!item || getItemState(item) !== 'ready') throw new ConflictError('Aguarde o banco concluir a autorização.');
    verifyItem(connection, item);
    const accounts = await this.provider.getAccounts(connection.item_id);
    if (!accounts.some((account) => account.id === accountId)) {
      throw new ValidationError('Selecione uma conta bancária da autorização atual.');
    }
    if (!(await this.repository.selectAccount(connection, accountId))) {
      const current = await this.repository.find(companyId);
      if (current?.id !== connection.id || current.account_id !== accountId) {
        throw new ConflictError('A conexão mudou durante o vínculo. Atualize a página.');
      }
    }
    return null;
  }

  async getStatement(companyId: string, period: OpenFinancePeriod) {
    if (!this.provider.isConfigured()) return { status: 'disabled' as const };
    const connection = await this.repository.find(companyId);
    if (!connection?.item_id || !connection.account_id) return { status: 'not-connected' as const };

    const item = await this.provider.getItem(connection.item_id);
    if (item) verifyItem(connection, item);
    if (!item) return { status: 'reauthorize' as const };
    const state = getItemState(item);
    if (state !== 'ready') return { status: state } as const;

    const statement = await this.provider.getMovements(connection.account_id, period, item.lastUpdatedAt);
    return { status: 'ready' as const, ...statement, bankName: item.connector.name, source: item.connector.source, lastUpdatedAt: item.lastUpdatedAt };
  }

  /** Pede ao banco os movimentos novos. O andamento é lido em `getRefresh`. */
  async refresh(companyId: string): Promise<OpenFinanceRefresh> {
    const { itemId, item } = await this.requireLinkedItem(companyId);
    const lastUpdatedAt = item?.lastUpdatedAt ?? null;
    if (!item || getItemState(item) === 'reauthorize') return { status: 'reauthorize', lastUpdatedAt };
    if (item.connector.source === 'meu-pluggy') return { status: 'automatic', lastUpdatedAt };
    if (item.status === 'UPDATING') return { status: 'updating', lastUpdatedAt };
    if (lastUpdatedAt && Date.now() - Date.parse(lastUpdatedAt) < OPEN_FINANCE_REFRESH_INTERVAL_MS) return { status: 'recent', lastUpdatedAt };
    await this.provider.updateItem(itemId);
    return { status: 'updating', lastUpdatedAt };
  }

  async getRefresh(companyId: string): Promise<OpenFinanceRefresh> {
    const { item } = await this.requireLinkedItem(companyId);
    const lastUpdatedAt = item?.lastUpdatedAt ?? null;
    if (!item || getItemState(item) === 'reauthorize') return { status: 'reauthorize', lastUpdatedAt };
    if (item.status === 'UPDATING') return { status: 'updating', lastUpdatedAt };
    return { status: item.status === 'UPDATED' ? 'updated' : 'failed', lastUpdatedAt };
  }

  async disconnect(companyId: string) {
    const connection = await this.repository.find(companyId);
    if (!connection) return null;
    if (connection.item_id) {
      const item = await this.provider.getItem(connection.item_id);
      if (item) {
        verifyItem(connection, item);
        await this.provider.deleteItem(connection.item_id);
      }
    }
    if (!(await this.repository.remove(connection))) {
      const current = await this.repository.find(companyId);
      if (current?.id === connection.id) throw new ConflictError('A conexão mudou durante a operação. Tente novamente.');
    }
    return null;
  }

  private async requireLinkedItem(companyId: string) {
    const connection = await this.requireConnection(companyId);
    if (!connection.item_id || !connection.account_id) throw new ConflictError('Conclua o vínculo da conta bancária primeiro.');
    const item = await this.provider.getItem(connection.item_id);
    if (item) verifyItem(connection, item);
    return { itemId: connection.item_id, item };
  }

  private async requireConnection(companyId: string) {
    const connection = await this.repository.find(companyId);
    if (!connection) throw new NotFoundError('Inicie a conexão de Open Finance primeiro.');
    return connection;
  }
}
