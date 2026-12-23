'use client';

import { useState } from 'react';
import { Database, Loader2 } from 'lucide-react';
import { useMessageContext, usePopupContext } from '@/contexts';
import { moveCompanyDatabaseAction } from '@/server/actions/company';
import { describeActionError } from '@/shared/actions/action-result';

interface Props {
  companyId: string;
  companyName: string;
  hasOwnDatabase: boolean;
  onMoved: () => void;
}

/** Onde estão os dados da empresa e, para as antigas, a mudança para um banco só delas. */
export default function CompanyDatabaseCard({ companyId, companyName, hasOwnDatabase, onMoved }: Props) {
  const { showMessage } = useMessageContext();
  const { showPopup } = usePopupContext();
  const [moving, setMoving] = useState(false);

  async function move() {
    setMoving(true);
    try {
      const result = await moveCompanyDatabaseAction(companyId);
      if (!result.ok) throw new Error(describeActionError(result));
      showMessage(`Banco criado: ${result.data.records.toLocaleString('pt-BR')} registros copiados e conferidos.`, 'success');
      onMoved();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : 'Não foi possível criar o banco próprio.', 'error');
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="bg-surface border border-ui-border rounded-xl p-5 flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-content">Banco de Dados</h2>
        <p className="text-sm text-content-muted">
          {hasOwnDatabase
            ? 'Os dados desta empresa ficam em um banco só dela.'
            : 'Os dados desta empresa ainda estão no banco central, junto com os de outras empresas.'}
        </p>
      </div>
      {!hasOwnDatabase && (
        <button
          type="button"
          disabled={moving}
          onClick={() => showPopup(
            'Criar banco próprio',
            `Os dados de ${companyName} serão copiados e conferidos em um banco só dela. Isso costuma levar poucos segundos. Enquanto isso, dá para consultar, mas não para salvar nada nesta empresa. Se algo falhar, tudo continua como está.`,
            () => void move(),
            () => {},
          )}
          className="self-start inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-50"
        >
          {moving ? <Loader2 size={16} className="animate-spin" /> : <Database size={16} />}
          {moving ? 'Copiando os dados...' : 'Criar banco próprio'}
        </button>
      )}
    </div>
  );
}
