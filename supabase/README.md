# Integração do banco de questões com o Supabase

Esta branch prepara a migração do simulado para usar o banco do Supabase sem exigir cadastro para iniciar ou responder questões.

## O que já está preparado

- O HTML não contém mais o banco antigo com gabaritos embutidos.
- O site carrega os enunciados da tabela `questions` e os textos-base da tabela `question_passages`.
- O modo estudo solicita a correção de cada resposta ao servidor.
- O modo prova envia as respostas ao servidor ao finalizar.
- Os flashcards solicitam a resposta somente quando o cartão é virado.
- O visitante pode iniciar simulados sem login; a conta continua opcional para salvar histórico na nuvem.
- A tabela `question_answers` permanece sem permissão de leitura para `anon` e `authenticated`.

## Arquivos

- `migrations/20261208_secure_question_grading.sql`: cria a função interna de correção, acessível somente por `service_role`.
- `migrations/20261208_grading_rate_limit.sql`: limita inicialmente a correção a 1.200 itens a cada 10 minutos por endereço de origem.
- `migrations/20261208_link_question_passages.sql`: relaciona questões de interpretação aos dois textos-base importados.
- `functions/grade-questions/index.ts`: recebe as respostas, valida os dados, aplica o limite e chama a função interna.
- `config.toml`: permite chamadas sem login; a Edge Function é responsável pelas validações.

## Ainda não publicar

Esta é uma etapa de desenvolvimento. O limite por endereço é uma proteção básica, mas **a validação anti-bot com Cloudflare Turnstile ainda precisa ser adicionada** antes de abrir a correção publicamente. Sem essa camada, um robô ainda poderia automatizar chamadas respeitando ou distribuindo os limites.

Também é necessário testar no ambiente de desenvolvimento:
1. carregamento das 993 questões;
2. correção imediata no modo estudo;
3. correção em lote no modo prova;
4. itens deixados em branco;
5. textos-base associados às questões;
6. salvamento opcional do histórico para usuários logados;
7. flashcards e exportação de PDF.

## Implantação futura

Quando a etapa de testes estiver aprovada, a implantação exigirá o Supabase CLI instalado e autenticado.

1. Aplicar os arquivos SQL no SQL Editor do projeto Supabase, nesta ordem:
   - `migrations/20261208_secure_question_grading.sql`
   - `migrations/20261208_grading_rate_limit.sql`
   - `migrations/20261208_link_question_passages.sql`
2. Definir um segredo aleatório para o limite:
   `supabase secrets set GRADING_RATE_LIMIT_PEPPER="TROQUE-POR-UM-SEGREDO-ALEATORIO-LONGO" --project-ref wnvrpjqeecfayheopzqk`
3. Depois de implementar e configurar o Turnstile, publicar:
   `supabase functions deploy grade-questions --project-ref wnvrpjqeecfayheopzqk`

A chave `service_role` deve permanecer somente no ambiente do Supabase. Nunca a coloque no HTML, no GitHub ou no navegador.

A branch principal e o site publicado permanecem intactos.
