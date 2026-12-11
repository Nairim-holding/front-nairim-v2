/**
 * Termos que o administrador aceita para ligar o assistente na empresa.
 *
 * ⚠️ MINUTA: precisa de revisão jurídica/do encarregado antes de produção.
 * Ao mudar o texto, mude a versão: cada empresa terá de aceitar de novo.
 *
 * Camada: shared (texto estático).
 */
export const AI_TERMS_VERSION = '2026-12-11';

export const AI_TERMS: { title: string; text: string }[] = [
  {
    title: 'O que o assistente faz',
    text: 'Responde perguntas sobre os dados da sua empresa no Nairim. É somente leitura: não cria, altera, exclui nem envia nada. As respostas são geradas por inteligência artificial, podem conter erros e servem como referência: confira os valores na tela indicada como fonte.',
  },
  {
    title: 'Provedor de IA',
    text: 'O texto é processado pela Hangzhou DeepSeek Artificial Intelligence Co., Ltd., com tratamento e armazenamento de dados na China.',
  },
  {
    title: 'O que é enviado ao provedor',
    text: 'A pergunta digitada (com CPF, CNPJ, RG, e-mail e telefone removidos) e valores, datas, situações e categorias ligados a códigos. Nomes de inquilinos, proprietários e imóveis cadastrados, documentos, contatos, endereços e descrições de lançamentos não são enviados. Nomes que a própria pessoa digitar na pergunta são enviados.',
  },
  {
    title: 'Conversas guardadas',
    text: 'As conversas ficam no Nairim por 90 dias e cada usuário pode apagar as suas a qualquer momento. A retenção no provedor segue a política dele.',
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
    text: 'Como controladora dos dados, a empresa deve informar os titulares sobre o uso deste suboperador e prever a transferência internacional nos seus documentos.',
  },
  {
    title: 'Direitos dos titulares',
    text: 'Pedidos de titulares seguem o canal do encarregado de dados da empresa.',
  },
];
