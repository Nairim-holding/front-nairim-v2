This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Ambiente independente iholding.com.br

O [guia de instalacao](deploy/iholding/README.md) descreve o novo ambiente vazio
na mesma VPS, com front, PostgreSQL, MongoDB de auditoria, MinIO, agendador,
backups e dominio/HTTPS. Use `docker-compose.iholding.yml` e `.env.iholding`,
separados da configuracao da Nairim.

## Site público

A página inicial mostra os imóveis de uma única empresa, definida no servidor. Um imóvel aparece quando:

- está **Disponível** no cadastro; e
- tem valor de aluguel, na aba **Alugar**, ou valor de venda, na aba **Comprar**.

Sem o valor, ele sai da aba e volta sozinho quando o valor for preenchido. O destaque do topo mostra os disponíveis que têm foto. Observações, número de registro e documentos nunca aparecem no site.

Detalhes: [vitrine pública](docs/plataforma/vitrine-publica/_index.md), [acesso aos arquivos](docs/plataforma/arquivos/_index.md), [backup automático](docs/plataforma/backups/_index.md) e [demais guias](docs/README.md).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
