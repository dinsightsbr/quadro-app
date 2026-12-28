// Nome de arquivo com cara de segredo. A passagem de um assunto faz commit e push de tudo o que está na pasta: um arquivo
// destes, novo e fora do git, iria para o remoto e ficaria na história dele. Só o nome é olhado, nunca o conteúdo.

const NOMES = [
  /^\.env/,
  /\.(?:pem|key|p12|pfx|p8|ppk|jks|keystore|kdbx|mobileprovision)$/,
  /^credentials/,
  /credenciais/,
  /^id_(?:rsa|dsa|ecdsa|ed25519)/,
  /^\.(?:npmrc|netrc|pgpass|pypirc|git-credentials|htpasswd)$/,
  /^secrets?\.(?:json|ya?ml|toml|env|txt)$/,
  /^service[-_]?account.*\.json$/,
];
const PASTAS = new Set(['.ssh', '.aws', '.gnupg', '.kube']);

/** `caminho`: relativo ao repositório, com `/`. */
export function temCaraDeSegredo(caminho: string): boolean {
  const partes = caminho.toLowerCase().split('/').filter(Boolean);
  return partes.some((p) => PASTAS.has(p)) || partes.some((p) => NOMES.some((n) => n.test(p)));
}
