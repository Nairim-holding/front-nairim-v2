/**
 * Termos que o administrador aceita para ligar o assistente na empresa.
 *
 * ⚠️ MINUTA: precisa de revisão jurídica/do encarregado antes de produção.
 * A versão identifica o texto aceito na ativação. Atualizações preservam o aceite original.
 *
 * Camada: shared (texto estático).
 */
export const AI_TERMS_VERSION = '2026-12-22';

/** A versão atual é exigida apenas para um novo aceite. Desativação sempre prevalece. */
export function isAiEnabled<T extends { enabled: boolean; terms_version: string | null }>(
  settings: T | null,
): settings is T & { enabled: true; terms_version: string } {
  return !!settings?.enabled && !!settings.terms_version?.trim();
}

export const AI_TERMS: { title: string; text: string }[] = [
  {
    title: 'O que o assistente faz',
    text: 'Responde perguntas sobre os dados da sua empresa no sistema e pode pesquisar na internet informações do mercado imobiliário. É somente leitura: não cria, altera, exclui nem envia nada. As respostas são geradas por inteligência artificial, podem conter erros e servem como referência: confira os valores na tela indicada como fonte.',
  },
  {
    title: 'Provedor de IA',
    text: 'O texto é processado pelo provedor do modelo escolhido por cada usuário em Configurações. O modelo padrão é da Hangzhou DeepSeek Artificial Intelligence Co., Ltd., com tratamento e armazenamento de dados na China. O administrador pode cadastrar modelos de outros provedores (por exemplo OpenAI, Google, OpenRouter ou Groq), que tratam os dados conforme a política de cada um, inclusive fora do Brasil. O provedor de cada modelo aparece na lista de modelos.',
  },
  {
    title: 'O que é enviado ao provedor',
    text: 'A pergunta digitada (com CPF, CNPJ, RG, e-mail e telefone removidos) e valores, datas, situações e categorias ligados a códigos. Nomes de inquilinos, proprietários, imobiliárias, fornecedores e imóveis cadastrados, documentos, contatos, endereços (salvo o bairro e a cidade, na pesquisa na internet) e descrições de lançamentos não são enviados: os nomes cadastrados que a pessoa digitar na pergunta são trocados por códigos antes do envio. Nomes e endereços que não estejam cadastrados, ou que a pessoa escreva de outra forma, podem ser enviados como digitados.',
  },
  {
    title: 'Pesquisa na internet',
    text: 'Quando a pergunta pede o que o sistema não tem (preços anunciados, índices, regras do mercado), o assistente envia uma consulta ao serviço de busca da DeepSeek (disponível apenas nos modelos da DeepSeek). Em perguntas sobre um imóvel, vão o bairro, a cidade e o estado dele; rua, número, nomes e documentos cadastrados não vão. Os resultados são páginas de terceiros, podem estar errados ou desatualizados, e anúncio mostra preço pedido, não preço de venda: não substituem a avaliação de um profissional.',
  },
  {
    title: 'Comando por voz',
    text: 'Quem usar o ditado por voz tem o áudio transcrito pelo próprio navegador, que pode enviá-lo ao serviço de reconhecimento de voz do fabricante (por exemplo, Google no Chrome e Microsoft no Edge). O sistema não recebe nem guarda o áudio: recebe só o texto transcrito, que segue as mesmas regras de envio acima. O ditado é opcional.',
  },
  {
    title: 'Agente no WhatsApp',
    text: 'É opcional: cada pessoa decide se conecta o próprio WhatsApp e pergunta na conversa com ela mesma. Tudo o que for escrito nessa conversa enquanto o número estiver conectado, inclusive anotações pessoais, é tratado como pergunta e segue as regras de envio acima. As demais conversas são descartadas sem serem abertas. As respostas, com nomes e valores, passam pelo WhatsApp (Meta) e ficam no aparelho e nos backups da pessoa, fora do controle do Nairim. A conexão usa o recurso de aparelhos conectados do WhatsApp, não a API oficial da Meta, e o WhatsApp pode desconectar ou bloquear o número.',
  },
  {
    title: 'Conversas guardadas',
    text: 'As conversas ficam no sistema por 90 dias e cada usuário pode apagar as suas a qualquer momento. A retenção no provedor segue a política dele.',
  },
  {
    title: 'Decisões',
    text: 'O assistente não toma decisões automatizadas que produzam efeito sobre inquilinos, proprietários ou outras pessoas.',
  },
  {
    title: 'Uso adequado',
    text: 'Não digite dados sensíveis nem dados pessoais desnecessários.',
  },
  {
    title: 'Responsabilidade da empresa',
    text: 'Como controladora dos dados, a empresa deve informar os titulares sobre o uso dos provedores que cadastrar como suboperadores e prever a transferência internacional nos seus documentos.',
  },
  {
    title: 'Direitos dos titulares',
    text: 'Pedidos de titulares seguem o canal do encarregado de dados da empresa.',
  },
];
