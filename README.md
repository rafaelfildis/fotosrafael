# Minhas fotos

Galeria particular para guardar, organizar e rever fotos no computador e no celular.

- Envio por seleção ou arrastando arquivos (JPG, PNG, WebP, GIF, AVIF e HEIC), com detecção de repetidas.
- Organização automática por mês, a partir da data gravada na foto.
- Álbuns, favoritas, legendas e busca por legenda, álbum, mês ou câmera.
- Lixeira com restauração; a exclusão definitiva exige confirmação.
- Acesso por senha. As fotos ficam em armazenamento privado e só são entregues a quem entrou.

## Hospedagem na Vercel

1. Importe este repositório na Vercel.
2. Crie um armazenamento **Blob** com acesso **privado** e conecte-o ao projeto.
3. Defina as variáveis `APP_PASSWORD` (10 caracteres ou mais), `SESSION_SECRET` (32 ou mais) e, se quiser, `STORAGE_LIMIT_MB`.
4. Publique novamente.

Para trocar a senha, altere `APP_PASSWORD` e publique de novo. Todas as sessões abertas são encerradas.

O limite padrão é de 900 MB porque o plano gratuito da Vercel inclui 1 GB e suspende o acesso ao Blob por 30 dias quando a cota é ultrapassada.

## Desenvolvimento

```bash
npm install
cp .env.example .env.local   # preencha a senha e o segredo
npm run dev
```

Sem as variáveis do Blob, os arquivos ficam na pasta `.data`.

```bash
npm test            # regras do acervo
npm run typecheck
```

## Como funciona

- `lib/library.ts`: regras do acervo (fotos, álbuns, lixeira, busca).
- `lib/repository.ts`: leitura e gravação do índice `library.json`, com repetição quando duas abas gravam ao mesmo tempo.
- `lib/storage.ts`: acesso ao Vercel Blob ou ao disco. Outro provedor pode ser incluído aqui e em `app/api/upload`.
- `lib/client.ts`: leitura dos dados da foto e geração da miniatura no próprio aparelho, antes do envio direto ao armazenamento.
