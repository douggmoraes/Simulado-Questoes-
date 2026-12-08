import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function verifyGradingSession(
  token: string,
  secret: string,
  clientIp: string,
  pepper: string,
): Promise<boolean> {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const validSignature = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[1]),
      new TextEncoder().encode(parts[0]),
    );
    if (!validSignature) return false;

    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    if (typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000)) {
      return false;
    }

    const expectedIpHash = await sha256(clientIp + ":" + pepper);
    return payload.ip_hash === expectedIpHash;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const rateLimitPepper = Deno.env.get("GRADING_RATE_LIMIT_PEPPER");
    const sessionSecret = Deno.env.get("GRADING_SESSION_SECRET");

    if (!supabaseUrl || !serviceRoleKey || !rateLimitPepper || !sessionSecret) {
      console.error("Configuração obrigatória ausente na Edge Function.");
      return jsonResponse({ error: "Serviço de correção indisponível." }, 503);
    }

    const body = await req.json();
    const answers = body?.answers;

    if (!Array.isArray(answers) || answers.length < 1 || answers.length > 100) {
      return jsonResponse({ error: "Envie de 1 a 100 respostas por chamada." }, 400);
    }

    const cleanAnswers: Array<{ source_id: string; answer: string }> = [];
    const seen = new Set<string>();

    for (const item of answers) {
      if (
        !item ||
        typeof item.source_id !== "string" ||
        item.source_id.length < 1 ||
        item.source_id.length > 120 ||
        !["C", "E", "B"].includes(item.answer)
      ) {
        return jsonResponse({ error: "Há uma resposta em formato inválido." }, 400);
      }

      if (seen.has(item.source_id)) {
        return jsonResponse({ error: "A lista contém questões repetidas." }, 400);
      }

      seen.add(item.source_id);
      cleanAnswers.push({ source_id: item.source_id, answer: item.answer });
    }

    const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp =
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-real-ip") ||
      forwardedFor;

    if (!clientIp) {
      return jsonResponse({ error: "Não foi possível validar a origem da solicitação." }, 400);
    }

    const sessionToken = body?.session_token;
    if (
      typeof sessionToken !== "string" ||
      !(await verifyGradingSession(sessionToken, sessionSecret, clientIp, rateLimitPepper))
    ) {
      return jsonResponse({ error: "Sessão de segurança expirada ou inválida. Atualize a verificação e tente novamente." }, 403);
    }

    const bucketHash = await sha256(`${clientIp}:${rateLimitPepper}`);
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: allowed, error: quotaError } = await supabase.rpc(
      "consume_grading_quota",
      {
        p_bucket_hash: bucketHash,
        p_item_count: cleanAnswers.length,
      },
    );

    if (quotaError) {
      console.error("Falha ao verificar limite de correção:", quotaError.message);
      return jsonResponse({ error: "Não foi possível validar a solicitação." }, 503);
    }

    if (allowed !== true) {
      return jsonResponse(
        { error: "Limite temporário de correções atingido. Aguarde até 10 minutos e tente novamente." },
        429,
      );
    }

    const { data, error } = await supabase.rpc("grade_question_batch", {
      p_answers: cleanAnswers,
    });

    if (error) {
      console.error("Falha na correção:", error.message);
      return jsonResponse({ error: "Não foi possível corrigir as respostas." }, 500);
    }

    return jsonResponse({ results: data ?? [] });
  } catch (error) {
    console.error("Erro inesperado na Edge Function:", error);
    return jsonResponse({ error: "Ocorreu um erro ao processar a correção." }, 500);
  }
});
