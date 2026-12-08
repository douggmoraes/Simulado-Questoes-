-- Limite básico de correções por endereço de origem.
-- A tabela e a função ficam inacessíveis ao navegador.

CREATE TABLE IF NOT EXISTS public.grading_rate_limits (
    bucket_hash text PRIMARY KEY,
    window_started_at timestamptz NOT NULL DEFAULT now(),
    item_count integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.grading_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.grading_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.consume_grading_quota(
    p_bucket_hash text,
    p_item_count integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    current_count integer;
BEGIN
    IF p_bucket_hash IS NULL OR length(p_bucket_hash) < 32
       OR p_item_count IS NULL OR p_item_count < 1 OR p_item_count > 100 THEN
        RETURN false;
    END IF;

    INSERT INTO public.grading_rate_limits (
        bucket_hash, window_started_at, item_count, updated_at
    )
    VALUES (p_bucket_hash, now(), p_item_count, now())
    ON CONFLICT (bucket_hash) DO UPDATE
    SET
        item_count = CASE
            WHEN public.grading_rate_limits.window_started_at < now() - interval '10 minutes'
                THEN EXCLUDED.item_count
            ELSE public.grading_rate_limits.item_count + EXCLUDED.item_count
        END,
        window_started_at = CASE
            WHEN public.grading_rate_limits.window_started_at < now() - interval '10 minutes'
                THEN now()
            ELSE public.grading_rate_limits.window_started_at
        END,
        updated_at = now()
    RETURNING item_count INTO current_count;

    RETURN current_count <= 1200;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_grading_quota(text, integer)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_grading_quota(text, integer)
TO service_role;

-- Limpeza periódica: registros antigos podem ser removidos manualmente
-- ou por uma tarefa agendada depois que o projeto entrar em produção.
