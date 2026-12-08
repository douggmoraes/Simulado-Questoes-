# Integração do banco de questões com o Supabase

Esta pasta contém a primeira etapa do trabalho para manter o simulado gratuito sem expor a tabela de gabaritos ao navegador.

## Arquivos

- `migrations/20261208_secure_question_grading.sql`: cria a função interna de correção e mantém a tabela de gabaritos sem leitura pública.
- `migrations/20261208_grading_rate_limit.sql`: aplica limite de até 300 itens corrigidos por minuto por endereço de origem.
- `functions/grade-questions/index.ts`: Edge Function pública que recebe as respostas, aplica o limite e chama a correção com a chave de servidor.
- `config.toml`: desativa a validação JWT padrão para permitir visitantes sem conta; a função aplica seu próprio limite.

## Implantação (ainda não executar sem revisar a migração)

A implantação exige o Supabase CLI instalado e autenticado.

1. Aplicar os dois arquivos SQL no SQL Editor do projeto Supabase, nesta ordem:
   - `migrations/20261208_secure_question_grading.sql`
   - `migrations/20261208_grading_rate_limit.sql`
2. Definir um segredo aleatório para o limite de uso:
   `supabase secrets set GRADING_RATE_LIMIT_PEPPER="TROQUE-POR-UM-SEGREDO-ALEATORIO-LONGO" --project-ref wnvrpjqeecfayheopzqk`
3. Publicar a função:
   `supabase functions deploy grade-questions --project-ref wnvrpjqeecfayheopzqk`

A chave `service_role` deve permanecer somente no ambiente do Supabase. Nunca a coloque no HTML, no GitHub ou no navegador.

## Importante

A interface atual ainda contém o banco antigo no próprio HTML e ainda usa `q.answer` para várias telas. Portanto, esta etapa não deve ser publicada nem considerada a migração completa. O próximo trabalho é trocar o carregamento do banco no navegador, adaptar o fluxo de estudo e resultado para chamar a Edge Function e remover os gabaritos dos arquivos públicos. A branch principal do site permanece intacta.
