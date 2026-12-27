import 'server-only';
import { AwsClient } from 'aws4fetch';
import { WriteConflict, type Storage } from './storage.ts';

// Cloudflare R2 (ou outro serviço compatível com S3).
export const r2Configured = () => !!process.env.R2_BUCKET;

function connection() {
  const { R2_ENDPOINT, R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  const host = R2_ENDPOINT || (R2_ACCOUNT_ID && `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`);
  if (!host || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY)
    throw new Error('Faltam variáveis do Cloudflare R2: conta, bucket ou chaves de acesso.');
  return {
    client: new AwsClient({
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
      service: 's3',
      region: 'auto',
    }),
    base: `${host}/${R2_BUCKET}`,
  };
}

async function call(path: string, init: RequestInit = {}, accept: number[] = []): Promise<Response> {
  const { client, base } = connection();
  const response = await client.fetch(`${base}/${path}`, { ...init, cache: 'no-store' });
  if (response.ok || accept.includes(response.status)) return response;
  const detail = (await response.text()).slice(0, 300);
  throw new Error(`O armazenamento respondeu ${response.status} a ${init.method ?? 'GET'}: ${detail}`);
}

/** Endereço temporário para o navegador enviar um arquivo com tipo e tamanho exatos. */
export async function uploadUrl(path: string, type: string, size: number): Promise<string> {
  const { client, base } = connection();
  const signed = await client.sign(`${base}/${path}?X-Amz-Expires=900`, {
    method: 'PUT',
    headers: { 'Content-Type': type, 'Content-Length': String(size) },
    aws: { signQuery: true, allHeaders: true },
  });
  return signed.url;
}

const decode = (xml: string) =>
  xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml: string, name: string) => {
  const found = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`));
  return found ? decode(found[1]) : undefined;
};

export const r2: Storage = {
  kind: 'r2',
  async read(path) {
    const response = await call(path, {}, [404]);
    if (!response.ok || !response.body) return null;
    return {
      body: response.body,
      type: response.headers.get('content-type') ?? '',
      size: Number(response.headers.get('content-length')),
    };
  },
  async size(path) {
    const response = await call(path, { method: 'HEAD' }, [404]);
    return response.ok ? Number(response.headers.get('content-length')) : null;
  },
  async remove(paths) {
    for (let i = 0; i < paths.length; i += 20)
      await Promise.all(paths.slice(i, i + 20).map((path) => call(path, { method: 'DELETE' }, [404])));
  },
  async files(prefix) {
    const found: { path: string; uploadedAt: number }[] = [];
    let next: string | undefined;
    do {
      const query = new URLSearchParams({ 'list-type': '2', prefix });
      if (next) query.set('continuation-token', next);
      const xml = await (await call(`?${query}`)).text();
      for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g))
        found.push({ path: tag(item, 'Key') ?? '', uploadedAt: Date.parse(tag(item, 'LastModified') ?? '') });
      next = tag(xml, 'NextContinuationToken');
    } while (next);
    return found;
  },
  async readData(path) {
    const response = await call(path, {}, [404]);
    if (!response.ok) return null;
    return { data: new Uint8Array(await response.arrayBuffer()), tag: response.headers.get('etag') ?? '' };
  },
  async writeData(path, data, tag) {
    const response = await call(
      path,
      {
        method: 'PUT',
        body: data,
        headers: { 'Content-Type': 'application/octet-stream', ...(tag ? { 'If-Match': tag } : { 'If-None-Match': '*' }) },
      },
      [409, 412],
    );
    if (!response.ok) throw new WriteConflict();
  },
};
