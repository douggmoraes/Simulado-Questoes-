# Integração do banco de questões com o Supabase

Esta branch prepara a migração do simulado para usar o banco do Supabase sem exigir cadastro para iniciar ou responder questões.

## O que já está preparado

- O HTML não contém mais o banco antigo com gabaritos embutidos.
- O site carrega os enunciados da tabela `questions` e os textos-base da tabela `question_passages`.
- O modo estudo solicita a correção de cada resposta ao servidor.
- O modo prova envia as respostas ao servidor ao finalizar.
- Os flashcards solicitam a resposta somente quando o cartão é virado.
- PDFs comentados solicitam as respostas ao servidor (até 100 questões por exportação).
- O visitante pode iniciar simulados sem login; a conta continua opcional para salvar histórico na nuvem.
- A tabela `question_answers` permanece sem permissão de leitura para `anon` e `authenticated`.
- A correção exige uma sessão assinada pelo servidor, emitida após validação do Cloudflare Turnstile.
- A sessão de correção fica vinculada ao endereço de origem e expira em 30 minutos.

## Arquivos

- `migrations/20261208_secure_question_grading.sql`: cria a função interna de correção, acessível somente por `service_role`.
- `migrations/20261208_grading_rate_limit.sql`: limita inicialmente a correção a 1.200 itens a cada 10 minutos por endereço de origem.
- `migrations/20261208_link_question_passages.sql`: relaciona questões de interpretação aos dois textos-base importados.
- `functions/create-grading-session/index.ts`: valida o token Turnstile e emite uma sessão temporária assinada.
- `functions/grade-questions/index.ts`: exige a sessão assinada, aplica o limite e chama a função interna.
- `config.toml`: permite chamadas sem login; as Edge Functions fazem as validações necessárias.

## Configuração do Cloudflare Turnstile

1. Crie um widget Turnstile no painel da Cloudflare.
2. Cadastre os domínios autorizados. Para começar, inclua:
   - `simulado-concurso-phi.vercel.app`
   - `localhost` (somente se for testar localmente)
3. Copie a **Site Key** (chave pública). Ela será colocada no arquivo `index.html), na constante `TURNSTILE_SITE_KEY`, substituindo `COLE_A_CHAVE_PUBLICA_DO_TURNSTILE_AQUI`.
4. Guarde a **Secret Key** (chave secreta). Não a envie por mensagem e não a coloque no GitHub, HTML ou navegador. Ela será cadastrada diretamente nos segredos do Supabase.

## Implantação futura

Ainda não executar. A implantação só deve acontecer depois de revisar e testar a branch.

Quando chegar a hora, no SQL Editor do projeto Supabase, executar nesta ordem:

1. `migrations/20261208_secure_question_grading.sql`
2. `migrations/20261208_grading_rate_limit.sql`
3. `migrations/20261208_link_question_passages.sql`

Depois, configurar os segredos no Supabase. Exemplo de comando (substitua os valores localmente, sem compartilhá-los):

```bash
supabase secrets set \
  TURNSTILE_SECRET_KEY="SUA_SECRET_KEY" \
  GRADING_SESSION_SECRET="UM_SEGREDO_ALEATORIO_LONGO" \
  GRADING_RATE_LIMIT_PEPPER="OUTRO_SEGREDO_ALEATORIO_LONGO" \
  TURNSTILE_ALLOWED_HOSTNAMES="simulado-concurso-phi.vercel.app,localhost" \
  --project-ref wnvrpjqeecfayheopzqk
```

Publicar as duas funções:

```bash
supabase functions deploy create-grading-session --project-ref wnvrpjqeecfayheopzqk
supabase functions deploy grade-questions --project-ref wnvrpjqeecfayheopzqk
```

A chave `service_role` deve permanecer somente no ambiente do Supabase. Nunca a coloque no HTML, no GitHub ou no navegador.

## Testes obrigatórios antes da publicação

1. Carregamento das 993 questões.
2. Correção imediata no modo estudo.
3. Correção em lote no modo prova, inclusive na bateria de 120 questões.
4. Maratona com todas as questões disponíveis.
5. Itens deixados em branco.
6. Textos-base associados às questões.
7. Salvamento opcional do histórico para usuários logados.
8. Flashcards e exportação de PDF comentado.
9. Recusa de correções sem sessão Turnstile válida.
10. Bloqueio ao exceder a cota por endereço de origem.

A branch principal e o site publicado permanecem intactos.
