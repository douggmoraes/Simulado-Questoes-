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

function getClientIp(req: Request): string | null {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null
  );
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return base64UrlEncode(new Uint8Array(signature));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405);

  try {
    const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
    const sessionSecret = Deno.env.get("GRADING_SESSION_SECRET");
    const rateLimitPepper = Deno.env.get("GRADING_RATE_LIMIT_PEPPER");
    const allowedHostnames = (Deno.env.get("TURNSTILE_ALLOWED_HOSTNAMES") || "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);

    if (!turnstileSecret || !sessionSecret || !rateLimitPepper || !allowedHostnames.length) {
      console.error("Segredos ou domínios permitidos do Turnstile não configurados.");
      return jsonResponse({ error: "Proteção de segurança ainda não configurada." }, 503);
    }

    const body = await req.json();
    const turnstileToken = body?.turnstile_token;
    if (typeof turnstileToken !== "string" || turnstileToken.length < 10 || turnstileToken.length > 4096) {
      return jsonResponse({ error: "Validação anti-robô ausente ou inválida." }, 400);
    }

    const clientIp = getClientIp(req);
    const verifyBody = new URLSearchParams({ secret: turnstileSecret, response: turnstileToken });
    if (clientIp) verifyBody.set("remoteip", clientIp);

    const verifyResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: verifyBody,
    });
    if (!verifyResponse.ok) {
      return jsonResponse({ error: "Não foi possível validar a proteção anti-robô." }, 503);
    }

    const verification = await verifyResponse.json();
    if (verification.success !== true || verification.action !== "grade") {
      return jsonResponse({ error: "A verificação anti-robô não foi aprovada. Tente novamente." }, 403);
    }

    const hostname = String(verification.hostname || "").toLowerCase();
    if (!allowedHostnames.includes(hostname)) {
      console.warn("Hostname não permitido no Turnstile:", hostname);
      return jsonResponse({ error: "Origem não autorizada." }, 403);
    }

    if (!clientIp) {
      return jsonResponse({ error: "Não foi possível validar a origem da solicitação." }, 400);
    }

    const ipHash = await sha256(clientIp + ":" + rateLimitPepper);
    const expiresAt = Math.floor(Date.now() / 1000) + 30 * 60;
    const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify({
      exp: expiresAt,
      ip_hash: ipHash,
      nonce: crypto.randomUUID(),
    })));
    const signature = await signPayload(payload, sessionSecret);

    return jsonResponse({
      session_token: payload + "." + signature,
      expires_in: 1800,
    });
  } catch (error) {
    console.error("Erro ao criar sessão de correção:", error);
    return jsonResponse({ error: "Não foi possível iniciar a sessão de correção." }, 500);
  }
});
