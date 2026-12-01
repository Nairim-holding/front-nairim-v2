'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Section from '@/components/layout/PageSection';
import { Plus, Trash2, Edit2, X, Search, Landmark, Link2 } from 'lucide-react';
import OpenFinanceConnectionDialog from '@/components/domain/financial/OpenFinance/OpenFinanceConnectionDialog';
import { openFinanceButtonClass } from '@/components/domain/financial/OpenFinance/OpenFinanceDialog';
import { usePermissions } from '@/contexts/PermissionsContext';
import { useMessageContext } from '@/contexts/MessageContext';
import { usePopupContext } from '@/contexts/PopupContext';
import DynamicFormManager from '@/components/form/DynamicForm';
import Toggle from '@/components/ui/Toggle';
import type { FormStep } from '@/types/types';
import { describeActionError } from '@/shared/actions/action-result';
import {
  listFinancialInstitutionsAction,
  deleteFinancialInstitutionAction,
  createFinancialInstitutionAction,
  updateFinancialInstitutionAction,
  getFinancialInstitutionByIdAction,
} from '@/server/actions/financial-institution';

// ─── Constantes ──────────────────────────────────────────────────────────────

type FormMode = 'IDLE' | 'CREATE' | 'EDIT';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const normalizeText = (text: string) =>
  text ? text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim() : '';

const isActiveFlag = (value: unknown): boolean =>
  value !== false && String(value) !== 'false';

// ─── Transformações do formulário (fora do componente — sem deps) ─────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const transformDataForLoad = (apiResponse: any) => {
  const data = apiResponse.data ?? apiResponse;
  if (!data) return {};
  return {
    name: data.name ?? '',
    bank_number: data.bank_number ?? '',
    agency_number: data.agency_number ?? '',
    account_number: data.account_number ?? '',
    is_active: isActiveFlag(data.is_active),
  };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const transformPayloadForSave = (data: any) => ({
  name: data.name,
  bank_number: data.bank_number || null,
  agency_number: data.agency_number || null,
  account_number: data.account_number || null,
  is_active: isActiveFlag(data.is_active),
});

// ─── Steps (fora do componente — sem deps dinâmicas) ─────────────────────────

const FORM_STEPS: FormStep[] = [
  {
    title: 'Dados da Instituição',
    icon: <Landmark size={20} />,
    fields: [
      { field: 'name',           label: 'Nome da Instituição', type: 'text',   required: true, autoFocus: true, className: 'col-span-full' },
      { field: 'bank_number',    label: 'Número do Banco',     type: 'text',   placeholder: 'Código do banco. Ex: 0748', maxLength: 20, validation: { maxLength: 20 } },
      { field: 'agency_number',  label: 'Agência',             type: 'text',   placeholder: 'Ex: 1234-X', maxLength: 20, validation: { maxLength: 20 } },
      { field: 'account_number', label: 'Número da Conta',     type: 'text',   placeholder: 'Ex: 12345-6', maxLength: 50, validation: { maxLength: 50 } },
      {
        field: 'is_active',
        label: 'Status',
        type: 'custom',
        defaultValue: true,
        className: 'col-span-full',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        render: (value: any, _: any, onChange: any) => {
          const isChecked = isActiveFlag(value);
          return (
            <div className="mt-2">
              <input type="hidden" name="is_active" value={String(isChecked)} />
              <Toggle
                checked={isChecked}
                onChange={(val) => onChange(Boolean(val))}
                label={isChecked ? 'Ativo' : 'Inativo'}
              />
            </div>
          );
        },
      },
    ],
  },
];

// ─── Componente ──────────────────────────────────────────────────────────────

export default function InstituicoesFinanceirasPage() {
  const { showMessage } = useMessageContext();
  const { showPopup } = usePopupContext();

  const [isLoading, setIsLoading] = useState(true);
  const [institutions, setInstitutions] = useState<any[]>([]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [search, setSearch] = useState('');
  const [formMode, setFormMode] = useState<FormMode>('IDLE');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showOpenFinance, setShowOpenFinance] = useState(false);
  const { can } = usePermissions();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('openFinance') !== '1') return;
    const frame = requestAnimationFrame(() => setShowOpenFinance(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  // ─── Data fetching ──────────────────────────────────────────────────────────

  const fetchInstitutions = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await listFinancialInstitutionsAction({ limit: 100 });
      if (!result.ok) throw new Error(result.error);
      setInstitutions(result.data?.data ?? []);
    } catch {
      showMessage('Erro ao carregar as instituições financeiras.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [showMessage]);

  useEffect(() => {
    fetchInstitutions();
  }, [fetchInstitutions]);

  // ─── Computed values ────────────────────────────────────────────────────────

  const displayedInstitutions = useMemo(() => {
    const term = normalizeText(search);
    return institutions
      .filter((i) => !i.deleted_at)
      .filter((i) =>
        normalizeText(i.name).includes(term) ||
        normalizeText(i.bank_number ?? '').includes(term) ||
        normalizeText(i.agency_number ?? '').includes(term) ||
        normalizeText(i.account_number ?? '').includes(term),
      )
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [institutions, search]);

  // ─── Actions ────────────────────────────────────────────────────────────────

  const openForm = (mode: FormMode, id: string | null = null) => {
    setSelectedId(id);
    setFormMode(mode);
  };

  const closeForm = useCallback(() => {
    setFormMode('IDLE');
    setSelectedId(null);
    fetchInstitutions();
  }, [fetchInstitutions]);

  const handleDelete = useCallback(
    (id: string, name: string) => {
      showPopup(
        'Excluir Instituição',
        `Tem certeza que deseja excluir "${name}"?`,
        async () => {
          try {
            const res = await deleteFinancialInstitutionAction(id);
            if (!res.ok) {
              throw new Error(res.error || 'Erro ao excluir Instituição.');
            }
            showMessage('Excluída com sucesso!', 'success');
            if (selectedId === id) closeForm();
            await fetchInstitutions();
          } catch (err) {
            showMessage(err instanceof Error ? err.message : 'Erro ao excluir.', 'error');
          }
        },
        () => {},
      );
    },
    [showPopup, showMessage, selectedId, closeForm, fetchInstitutions],
  );

  // ─── Render ──────────────────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <Section title="Gerenciar Instituições Financeiras">
        <div className="flex justify-center items-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand" />
        </div>
      </Section>
    );
  }

  return (
    <Section title="Gerenciar Instituições Financeiras" action={
      <button type="button" className={openFinanceButtonClass} onClick={() => setShowOpenFinance(true)}>
        <Link2 size={16} /> Open Finance
      </button>
    }>
      <div className="bg-surface p-6 rounded-xl shadow-sm border border-ui-border w-full">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Lista de instituições */}
          <div className="lg:col-span-1 flex flex-col border border-ui-border rounded-xl bg-surface-subtle overflow-hidden h-[calc(100vh-180px)] min-h-[600px]">
            <div className="bg-surface p-3 border-b border-ui-border">
              <div className="flex justify-between items-center mb-3 px-1">
                <h3 className="font-bold text-content text-[15px]">Instituições</h3>
                <button
                  onClick={() => openForm('CREATE')}
                  className="p-1 hover:bg-brand/10 text-brand rounded-md transition-colors"
                  title="Nova Instituição"
                >
                  <Plus size={18} />
                </button>
              </div>

              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-content-muted" />
                <input
                  type="text"
                  placeholder="Buscar por nome ou conta..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-[13px] bg-surface-subtle border border-ui-border rounded-lg outline-none focus:border-brand transition-colors"
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1 p-2">
              {displayedInstitutions.length === 0 ? (
                <p className="text-[13px] text-content-muted text-center mt-10">Nenhuma instituição encontrada.</p>
              ) : (
                displayedInstitutions.map((inst) => (
                  <div
                    key={inst.id}
                    onClick={() => openForm('EDIT', inst.id)}
                    className={`group flex justify-between items-center px-3 py-2.5 cursor-pointer rounded-lg mb-1 transition-colors ${
                      selectedId === inst.id
                        ? 'bg-brand/10 text-brand border border-brand/20'
                        : 'hover:bg-ui-border-soft text-content-secondary border border-transparent'
                    }`}
                  >
                    <div className="flex flex-col overflow-hidden w-full">
                      <span className={`truncate text-[14px] font-medium ${inst.is_active === false ? 'opacity-60 line-through text-content-muted' : ''}`}>
                        {inst.name}
                      </span>
                      {(inst.bank_number || inst.agency_number || inst.account_number) && (
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          {inst.bank_number    && <span className="text-[10px] font-medium bg-surface border border-ui-border px-1.5 py-0.5 rounded text-content-secondary">Bco: {inst.bank_number}</span>}
                          {inst.agency_number  && <span className="text-[10px] font-medium bg-surface border border-ui-border px-1.5 py-0.5 rounded text-content-secondary">Ag: {inst.agency_number}</span>}
                          {inst.account_number && <span className="text-[10px] font-medium bg-surface border border-ui-border px-1.5 py-0.5 rounded text-content-secondary">Cc: {inst.account_number}</span>}
                        </div>
                      )}
                    </div>

                    <div className={`flex items-center gap-1 flex-shrink-0 ml-2 transition-opacity ${selectedId === inst.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                      <button
                        onClick={(e) => { e.stopPropagation(); openForm('EDIT', inst.id); }}
                        className="p-1 hover:bg-brand/20 rounded text-brand"
                        title="Editar"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDelete(inst.id, inst.name); }}
                        className="p-1 hover:bg-red-100 rounded text-state-error"
                        title="Excluir"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Formulário */}
          <div className="lg:col-span-2 flex flex-col h-[calc(100vh-180px)] min-h-[600px] overflow-y-auto relative rounded-xl border border-ui-border bg-surface">
            {formMode === 'IDLE' ? (
              <div className="flex items-center justify-center h-full border border-dashed border-ui-border rounded-xl bg-surface-subtle text-content-muted p-6 text-center m-4">
                <p className="text-[15px]">
                  Selecione uma instituição na lista ao lado para editar seus detalhes ou clique em{' '}
                  <strong>+</strong> para criar uma nova.
                </p>
              </div>
            ) : (
              <div className="relative p-2">
                <button
                  onClick={closeForm}
                  className="absolute top-6 right-6 z-20 p-1.5 bg-surface-subtle rounded-full text-content-muted hover:text-content hover:bg-ui-border transition-colors shadow-sm"
                  title="Fechar Formulário"
                >
                  <X size={18} />
                </button>

                <DynamicFormManager
                  key={`${formMode}-${selectedId}`}
                  resource="financial-institution"
                  title="Instituição Financeira"
                  basePath=""
                  mode={formMode === 'CREATE' ? 'create' : 'edit'}
                  id={selectedId ?? undefined}
                  draftKey={formMode === 'CREATE' ? 'form:financial-institution:create' : undefined}
                  steps={FORM_STEPS}
                  transformData={transformDataForLoad}
                  transformResponse={transformPayloadForSave}
                  fetchResource={getFinancialInstitutionByIdAction}
                  onSubmit={async (values) => {
                    const payload = transformPayloadForSave(values);
                    if (formMode === 'CREATE') {
                      const result = await createFinancialInstitutionAction(payload);
                      if (!result.ok) throw new Error(describeActionError(result, 'Erro ao criar Instituição.'));
                      return result.data;
                    }
                    if (!selectedId) throw new Error('ID é obrigatório');
                    const result = await updateFinancialInstitutionAction(selectedId, payload);
                    if (!result.ok) throw new Error(describeActionError(result, 'Erro ao atualizar Instituição.'));
                    return result.data;
                  }}
                  onSubmitSuccess={() => {
                    showMessage(`Instituição ${formMode === 'CREATE' ? 'criada' : 'atualizada'} com sucesso!`, 'success');
                    closeForm();
                  }}
                />
              </div>
            )}
          </div>

        </div>
      </div>
      {showOpenFinance && (
        <OpenFinanceConnectionDialog canEdit={can('financial-institutions', 'edit')} onClose={() => setShowOpenFinance(false)} />
      )}
    </Section>
  );
}
