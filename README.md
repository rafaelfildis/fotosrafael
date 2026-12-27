# Minhas fotos

Galeria particular para guardar, organizar e rever fotos no computador e no celular.

- Envio por seleção, por pasta ou arrastando arquivos (JPG, PNG, WebP, GIF, AVIF e HEIC), com detecção de repetidas.
- Organização automática por mês, a partir da data gravada na foto.
- Álbuns, favoritas, legendas e busca por legenda, álbum, mês ou câmera.
- Lixeira com restauração; a exclusão definitiva exige confirmação.
- Acesso por senha. As fotos ficam em armazenamento privado e só são entregues a quem entrou.

## Hospedagem

A aplicação roda na Vercel, e as fotos ficam no Cloudflare R2, que inclui 10 GB gratuitos.

1. Na Cloudflare, ative o R2 e crie um bucket. Mantenha-o sem acesso público.
2. Nas configurações do bucket, inclua esta política de CORS, com o endereço da sua galeria:

   ```json
   [{ "AllowedOrigins": ["https://SEU-ENDERECO"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
   ```

3. Crie uma chave de API do R2 com permissão de leitura e gravação de objetos, restrita a esse bucket.
4. Na Vercel, importe este repositório e defina `APP_PASSWORD` (10 caracteres ou mais), `SESSION_SECRET` (32 ou mais), `STORAGE_LIMIT_MB` (sugestão: 9000), `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY`.
5. Publique novamente.

Os envios param ao atingir `STORAGE_LIMIT_MB`, para não gerar cobrança. Para trocar a senha, altere `APP_PASSWORD` e publique de novo. Todas as sessões abertas são encerradas.

Também é possível usar o Vercel Blob: conecte um armazenamento **privado** ao projeto e não defina `R2_BUCKET`. O plano gratuito dele inclui apenas 1 GB.

## Cópias reduzidas

Por padrão, a galeria envia cópias de até 2048 pixels em WebP. **Guarde os originais em outro lugar.** Desmarque "Enviar cópias reduzidas" para hospedar os arquivos originais.

## Desenvolvimento

```bash
npm install
cp .env.example .env.local   # preencha a senha e o segredo
npm run dev
```

Sem as variáveis do R2 ou do Blob, os arquivos ficam na pasta `.data`.

```bash
npm test            # regras do acervo
npm run typecheck
```

## Como funciona

- `lib/library.ts`: regras do acervo (fotos, álbuns, lixeira, busca).
- `lib/repository.ts`: leitura e gravação do índice `library.json.gz`, com repetição quando duas abas gravam ao mesmo tempo.
- `lib/r2.ts` e `lib/storage.ts`: acesso ao Cloudflare R2, ao Vercel Blob ou ao disco.
- `lib/client.ts`: leitura dos dados da foto e geração da miniatura no próprio aparelho, antes do envio direto ao armazenamento.
