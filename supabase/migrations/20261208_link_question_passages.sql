-- Relaciona os itens que fazem referência explícita aos textos de apoio
-- com os registros correspondentes em question_passages.

UPDATE public.questions AS q
SET passage_id = p.id
FROM public.question_passages AS p
WHERE p.source_id = 'TXT-01'
  AND q.subject = 'PORTUGUES'
  AND q.topic = 'Compreensão e Interpretação de Textos'
  AND (
      COALESCE(q.context, '') ILIKE '%Texto I%'
      OR COALESCE(q.statement, '') ILIKE '%Texto I%'
  );

UPDATE public.questions AS q
SET passage_id = p.id
FROM public.question_passages AS p
WHERE p.source_id = 'TXT-02'
  AND q.subject = 'PORTUGUES'
  AND q.topic = 'Tipologia Textual e Coesão'
  AND (
      COALESCE(q.context, '') ILIKE '%Texto II%'
      OR COALESCE(q.statement, '') ILIKE '%Texto II%'
  );
