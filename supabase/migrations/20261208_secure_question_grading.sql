-- Correção de questões sem expor a tabela question_answers ao navegador.
-- O visitante continua podendo usar o simulado sem criar conta.
-- Somente a Edge Function (service_role) pode chamar esta função interna.
-- A Edge Function deve validar proteção anti-bot e aplicar limite por IP/sessão.

CREATE OR REPLACE FUNCTION public.grade_question_batch(p_answers jsonb)
RETURNS TABLE (
    source_id text,
    selected_answer text,
    correct_answer text,
    is_correct boolean,
    explanation text,
    concept text,
    tip text,
    legal_basis text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF jsonb_typeof(p_answers) <> 'array' THEN
        RAISE EXCEPTION 'Formato de respostas inválido.';
    END IF;

    IF jsonb_array_length(p_answers) > 100 THEN
        RAISE EXCEPTION 'O limite é de 100 respostas por chamada.';
    END IF;

    RETURN QUERY
    SELECT
        q.source_id,
        submitted.answer,
        qa.correct_answer,
        submitted.answer = qa.correct_answer,
        qa.explanation,
        COALESCE(qa.concept, q.concept),
        COALESCE(qa.tip, q.tip),
        COALESCE(qa.legal_basis, q.legal_basis)
    FROM jsonb_to_recordset(p_answers)
        AS submitted(source_id text, answer text)
    INNER JOIN public.questions AS q
        ON q.source_id = submitted.source_id
    INNER JOIN public.question_answers AS qa
        ON qa.question_id = q.id
    WHERE submitted.answer IN ('C', 'E', 'B');
END;
$$;

REVOKE ALL ON FUNCTION public.grade_question_batch(jsonb)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.grade_question_batch(jsonb)
TO service_role;

-- A tabela de gabaritos nunca deve ser consultável pelo navegador.
REVOKE ALL ON TABLE public.question_answers FROM PUBLIC, anon, authenticated;
