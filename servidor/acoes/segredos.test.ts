import { expect, test } from 'vitest';
import { temCaraDeSegredo } from './segredos.ts';

test('nome com cara de segredo, em qualquer pasta e em qualquer caixa', () => {
  for (const f of ['.env', '.env.local', '.ENV', 'apps/api/.env.production', 'cert.pem', 'chaves/loja.key', 'credentials', 'credentials.json', 'config/Credentials.yml', 'minhas-credenciais.txt', 'id_rsa', 'id_rsa.pub', 'id_ed25519', 'loja.p12', '.npmrc', '.netrc', '.aws/config', 'secrets.yaml', 'service-account-prod.json', 'app.keystore']) {
    expect(temCaraDeSegredo(f), f).toBe(true);
  }
  for (const f of ['src/ambiente.ts', 'environment.ts', 'docs/chaves.md', 'monkey.ts', 'keyboard.tsx', 'src/credencial.ts', 'package.json', 'npmrc.md', 'secretaria.ts', 'pem.go']) expect(temCaraDeSegredo(f), f).toBe(false);
});
