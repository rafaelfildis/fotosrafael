export const bytes = (n: number) => {
  const mb = n / 1024 / 1024;
  if (mb >= 1024) return `${(mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
  if (mb >= 1) return `${mb.toLocaleString('pt-BR', { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
  return `${Math.ceil(n / 1024)} KB`;
};

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
export const photosLabel = (n: number) => plural(n, 'foto', 'fotos');
